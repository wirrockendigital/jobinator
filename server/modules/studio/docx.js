// Small .docx handling over the zip: placeholders {{Name}} (also when Word split them across runs),
// font names, the {{Foto}} image and the signature image. No Word library: the XML is edited as text.
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { Parser } from 'saxen';
import { httpError } from '../../records.js';

const T = /<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g;
const NAME = /\{\{([\p{L}\d_]+)\}\}/gu;
const TEXT_PARTS = /^word\/(document|header\d*|footer\d*)\.xml$/;
// Never filled from data: the signature is a human action, the photo is an image.
const NOT_TEXT = new Set(['Unterschrift', 'Foto']);
const BLANK_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

export function open(bytes) {
  const sizes = new Map();
  let total = 0;
  const mb = 1024 * 1024;
  const zip = unzipSync(new Uint8Array(bytes), {
    filter({ name, originalSize, size, compression }) {
      if (/^(?:[a-z]:|\/)|\\|(?:^|\/)\.\.(?:\/|$)/i.test(name) || name === '__proto__') throw new Error('unsafe ZIP path');
      if (!Number.isSafeInteger(originalSize) || originalSize < 0 || (!compression && size !== originalSize)
          || sizes.size >= 1024 || originalSize > 16 * mb || (total += originalSize) > 64 * mb) throw new Error('invalid ZIP size');
      if (sizes.has(name)) throw new Error('duplicate ZIP entry');
      sizes.set(name, originalSize);
      return true;
    },
  });
  for (const [name, size] of sizes) if (zip[name].length !== size) throw new Error('invalid ZIP size');
  return zip;
}
export const save = (zip) => Buffer.from(zipSync(zip, { level: 6 }));
const read = (zip, name) => (zip[name] ? strFromU8(zip[name]) : null);
const REQUIRED_XML = {
  '[Content_Types].xml': 'Types',
  '_rels/.rels': 'Relationships',
  'word/document.xml': 'document',
};

export function check(bytes, template = false) {
  let zip;
  try { zip = open(bytes); } catch { throw httpError(400, 'invalid DOCX archive'); }
  for (const [part, expected] of Object.entries(REQUIRED_XML)) {
    let root;
    try { new Parser().on('openTag', (tag) => { root ??= tag.split(':').at(-1); }).parse(read(zip, part) ?? ''); }
    catch { throw httpError(400, 'invalid DOCX XML'); }
    if (root !== expected) throw httpError(400, 'not a .docx file');
  }
  if (template && zip['word/media/jobinator-unterschrift.png']) throw httpError(409, 'signed documents cannot become templates');
}
/** Plain text of a .docx, one line per paragraph (for reading a CV or certificate, never for editing). */
export function docxText(bytes) {
  const xml = read(open(bytes), 'word/document.xml') ?? '';
  return xml.split('</w:p>').map((p) => [...p.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:br\b[^>]*>/g)].map((m) => m[1] ?? '\n').join('')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&')).filter(Boolean).join('\n');
}
const write = (zip, name, xml) => { zip[name] = strToU8(xml); };
const textParts = (zip) => Object.keys(zip).filter((n) => TEXT_PARTS.test(n));
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * Replaces {{Name}} in one XML part. values[name] is a string, or an array whose items fill the
 * occurrences in order. A missing value keeps the visible placeholder.
 */
export function fillXml(xml, values, counters = {}) {
  const nodes = [...xml.matchAll(T)];
  const texts = nodes.map((n) => n[1]);
  const starts = [];
  let joined = '';
  for (const text of texts) { starts.push(joined.length); joined += text; }
  const at = (pos) => { let i = 0; while (i + 1 < starts.length && starts[i + 1] <= pos) i++; return i; };

  const edits = [];
  for (const m of joined.matchAll(NAME)) {
    const value = values[m[1]];
    const n = counters[m[1]] = (counters[m[1]] ?? 0) + 1;
    const v = Array.isArray(value) ? value[n - 1] : value;
    if (v === undefined || v === null || v === '') continue;
    // a line break inside the value becomes a Word line break in the same run
    const rep = esc(v).split('\n').join('</w:t><w:br/><w:t xml:space="preserve">');
    edits.push({ s: m.index, e: m.index + m[0].length, rep });
  }
  if (!edits.length) return xml;
  const changed = new Set();
  for (const { s, e, rep } of edits.reverse()) {
    const a = at(s), b = at(e - 1);
    if (a === b) texts[a] = texts[a].slice(0, s - starts[a]) + rep + texts[a].slice(e - starts[a]);
    else {
      texts[a] = texts[a].slice(0, s - starts[a]) + rep;
      for (let i = a + 1; i < b; i++) texts[i] = '';
      texts[b] = texts[b].slice(e - starts[b]);
    }
    for (let i = a; i <= b; i++) changed.add(i);
  }
  let i = -1;
  return xml.replace(T, (full) => (changed.has(++i) ? `<w:t xml:space="preserve">${texts[i]}</w:t>` : full));
}

const plainText = (xml) => [...xml.matchAll(T)].map((n) => n[1]).join('');

/** Names of the text placeholders still in the document, in order of first appearance. */
export function placeholders(zip) {
  const names = new Set();
  for (const part of textParts(zip)) for (const m of plainText(read(zip, part)).matchAll(NAME)) names.add(m[1]);
  return [...names];
}

/** Text placeholders that still need a value (signature and photo are not counted). */
export const missing = (zip) => placeholders(zip).filter((n) => !NOT_TEXT.has(n));

export function fillText(zip, values) {
  const counters = {};
  for (const part of textParts(zip)) write(zip, part, fillXml(read(zip, part), values, counters));
  return zip;
}

const EMPTY = '\u0002', FULL = '\u0003', END = '\u0004', GONE = '\u0005', GONE_ROW = '\u0006'; // markers while filling, gone before saving
const innermost = (tag) => new RegExp(`<w:${tag}(?:\\s[^>]*[^/])?>(?:(?!<w:${tag}[\\s>])[\\s\\S])*?</w:${tag}>`, 'g'); // one with none of its kind inside
const INNER_P = innermost('p'), INNER_TR = innermost('tr'), INNER_TBL = innermost('tbl');
const SECTION = /(<w:p(?:\s[^>]*[^/])?>(?:(?!<w:p[\s>])[\s\S])*?<\/w:p>)(?:\s*\u0005)+\s*(<w:p(?:\s[^>]*)?\/>|<w:p(?:\s[^>]*[^/])?>(?:(?!<w:p[\s>])[\s\S])*?<\/w:p>|(?=<\/w:(?:tc|txbxContent)>))/g;
const BLANK_AFTER_GONE = /^(?:\s*\u0005)+\s*(<w:p(?:\s[^>]*)?\/>|<w:p(?:\s[^>]*[^/])?>(?:(?!<w:p[\s>])[\s\S])*?<\/w:p>)/;
const textOf = (x) => [...x.matchAll(T)].map((m) => m[1]).join('').replace(/[\u0002-\u0006]/g, '').trim();
const allEmpty = (x) => x.includes(EMPTY) && !x.includes(FULL);
const pinned = (x) => /<w:(?:drawing|pict|object|sectPr)\b|<mc:AlternateContent/.test(x); // pictures, shapes and section settings stay
// a cell, text box, header or footer must end with a paragraph
const last = (all, after) => /^[\s\u0005]*<\/w:(?:tc|txbxContent|hdr|ftr)>/.test(all.slice(after));
const drop = (x, at, all) => (last(all, at + x.length) ? `${GONE}<w:p/>` : GONE);

/** In a line of several values, the words and signs that joined an empty value go with it ("Geboren 1.1.1990 in ⟨leer⟩" → "Geboren 1.1.1990"). */
function dropJoins(p) {
  const nodes = [...p.matchAll(T)];
  const joined = nodes.map((n) => n[1]).join('');
  const owner = nodes.flatMap((n, i) => Array(n[1].length).fill(i));
  const values = [...joined.matchAll(/\u0003[^\u0004]*\u0004|\u0002/g)].map((m) => ({ s: m.index, e: m.index + m[0].length, full: m[0] !== EMPTY }));
  const cut = new Set();
  // between two values the text stays only after a kept value that has another kept value after it; the text before the first and after the last value stays
  for (let j = 1; j < values.length; j++) {
    if (values[j - 1].full && values.slice(j).some((v) => v.full)) continue;
    for (let k = values[j - 1].e; k < values[j].s; k++) cut.add(k);
  }
  const lastFull = values.findLastIndex((v) => v.full);
  if (lastFull < values.length - 1) for (let k = values[lastFull].e; k < values.at(-1).s; k++) cut.add(k);
  if (!cut.size) return p;
  const texts = nodes.map(() => '');
  for (let k = 0; k < joined.length; k++) if (!cut.has(k)) texts[owner[k]] += joined[k];
  let i = -1;
  return p.replace(T, (full) => (texts[++i] === nodes[i][1] ? full : `<w:t xml:space="preserve">${texts[i]}</w:t>`));
}

/**
 * Fills every placeholder (values as in fillText) and leaves out what stays empty, for a finished look without gaps:
 * paragraphs, table rows and tables whose placeholders all stay empty; then a heading with nothing left under it (and its blank line);
 * then blank lines that only removed content stood between, but one; then a table row left blank, with the fixed-height band right above it
 * (a page's head). Joining words of an empty value go too.
 */
export function fillCompact(zip, values, prepare) {
  const counts = {};
  for (const part of textParts(zip)) for (const m of plainText(read(zip, part)).matchAll(NAME)) counts[m[1]] = (counts[m[1]] ?? 0) + 1;
  const mark = (v) => (v ? FULL + v + END : EMPTY);
  fillText(zip, Object.fromEntries(Object.entries(counts).map(([n, c]) => [n, Array.isArray(values[n]) ? Array.from({ length: c }, (_, i) => mark(values[n][i])) : mark(values[n])])));
  for (const part of textParts(zip)) {
    let xml = read(zip, part);
    if (prepare) xml = xml.replace(INNER_P, prepare);
    xml = xml
      .replace(INNER_P, (p) => (p.includes(EMPTY) && p.includes(FULL) ? dropJoins(p) : p))
      // the last row of a table stays for now: the table goes as a whole below when it is all empty
      .replace(INNER_TR, (tr, at, all) => (allEmpty(tr) && !pinned(tr) && !/^[\s\u0005]*<\/w:tbl>/.test(all.slice(at + tr.length)) ? GONE : tr))
      .replace(INNER_TBL, (tbl, at, all) => (allEmpty(tbl) && !pinned(tbl) ? drop(tbl, at, all) : tbl))
      .replace(INNER_P, (p, at, all) => (allEmpty(p) && !pinned(p) ? drop(p, at, all) : p))
      .replace(SECTION, (whole, head, blank, at, all) => {
        const heading = textOf(head) && !/[\u0002\u0003]/.test(head) && !pinned(head);
        if (!heading || (blank && (textOf(blank) || pinned(blank)))) return whole;
        return drop(whole, at, all);
      })
      // blank lines that only removed content stood between: one is enough
      .replace(INNER_P, (p, at, all) => {
        const next = BLANK_AFTER_GONE.exec(all.slice(at + p.length))?.[1];
        return next && !textOf(p) && !pinned(p) && !textOf(next) && !pinned(next) ? GONE : p;
      })
      .replace(INNER_TR, (tr, at, all) => (tr.includes(GONE) && !textOf(tr) && !pinned(tr) && !/<\/w:tblGrid>\s*$/.test(all.slice(0, at)) ? GONE_ROW : tr))
      .replace(new RegExp(`${INNER_TR.source}(?=\\s*${GONE_ROW})`, 'g'), (tr, at, all) => (tr.includes('w:hRule="exact"') && !/<\/w:tblGrid>\s*$/.test(all.slice(0, at)) ? '' : tr));
    write(zip, part, xml.replace(/[\u0002-\u0006]/g, ''));
  }
  return zip;
}

/** Puts FULL…END around the ranges of a paragraph's joined text (they may span runs). */
function keep(p, ranges) {
  let at = 0;
  return p.replace(T, (full, text) => {
    let out = '';
    for (let i = 0; i < text.length; i++, at++) out += (ranges.some(([s]) => s === at) ? FULL : '') + text[i] + (ranges.some(([, e]) => e === at + 1) ? END : '');
    return out === text ? full : `<w:t xml:space="preserve">${out}</w:t>`;
  });
}

/**
 * fillCompact() for a document that is already filled (and perhaps edited), for the PDF: leaves out its open placeholders.
 * A line only goes if it holds nothing but what the template has there; known values count as values, so their joining words go.
 * In a line somebody wrote in, only the placeholders go.
 */
export function compactFilled(zip, template, values) {
  if (!missing(zip).length) return zip;
  const known = Object.values(values).flat().filter((v) => String(v ?? '').trim()).map(esc).sort((a, b) => b.length - a.length);
  const bare = (s) => known.reduce((x, v) => x.replaceAll(v, ''), s.replace(NAME, '').replaceAll(EMPTY, '')).replace(/\s+/g, '');
  const statics = new Set(['', ...(template ? textParts(template) : []).flatMap((part) => (read(template, part).match(INNER_P) ?? []).map((p) => bare(plainText(p))))]);
  return fillCompact(zip, {}, (p) => {
    if (!p.includes(EMPTY)) return p;
    const text = plainText(p);
    const ranges = [];
    if (statics.has(bare(text))) {
      for (const v of known) {
        for (let s = text.indexOf(v); s >= 0; s = text.indexOf(v, s + v.length)) {
          if (!ranges.some(([a, b]) => s < b && s + v.length > a)) ranges.push([s, s + v.length]);
        }
      }
    } else for (const m of text.matchAll(/[^\u0002]+/g)) ranges.push([m.index, m.index + m[0].length]);
    return keep(p, ranges);
  });
}

/** Sand templates come with fonts the browser editor and LibreOffice lack: name the free twins instead. */
export function prepareTemplate(zip) {
  for (const name of Object.keys(zip)) {
    if (!/\.xml$/.test(name) || !name.startsWith('word/')) continue;
    let xml = read(zip, name).replaceAll('"Georgia"', '"Gelasio"').replaceAll('"Helvetica Light"', '"Roboto Light"');
    // hyperlinks without any text: invisible, but they trip up editors
    xml = xml.replace(/<w:hyperlink\b[^>]*>(?:(?!<\/w:hyperlink>)[\s\S])*<\/w:hyperlink>/g, (h) => (plainText(h).trim() ? h : ''));
    write(zip, name, xml);
  }
  return zip;
}

const CONTENT = { png: 'image/png', jpeg: 'image/jpeg' };
function addMedia(zip, target, bytes, ext) {
  zip[`word/${target}`] = new Uint8Array(bytes);
  const types = read(zip, '[Content_Types].xml');
  if (!types.includes(`Extension="${ext}"`)) write(zip, '[Content_Types].xml', types.replace(/(<Types[^>]*>)/, `$1<Default Extension="${ext}" ContentType="${CONTENT[ext]}"/>`));
}
export const imageExt = (mime) => ({ 'image/png': 'png', 'image/jpeg': 'jpeg', 'image/jpg': 'jpeg' })[mime];

/**
 * Swaps the picture whose name or description is {{Foto}} (in the main text) for the photo,
 * or for an empty frame when photo is null.
 */
// shortcut: only the main text is searched, not headers; add their rels when a template puts the photo there.
export function setPhoto(zip, photo) {
  const xml = read(zip, 'word/document.xml');
  const drawing = xml.match(/<w:drawing>(?:(?!<\/w:drawing>)[\s\S])*?<wp:docPr\b[^>]*\{\{Foto\}\}[\s\S]*?<\/w:drawing>/);
  const rid = drawing?.[0].match(/r:embed="([^"]+)"/)?.[1];
  if (!rid) return false;
  if (!/^rId\d+$/.test(rid)) throw Object.assign(new Error('invalid photo relationship'), { statusCode: 400 });
  const relsName = 'word/_rels/document.xml.rels';
  const ext = photo ? imageExt(photo.mime) : 'png';
  if (!ext) throw Object.assign(new Error('photo must be PNG or JPEG'), { statusCode: 415 });
  const target = `media/jobinator-foto.${ext}`;
  addMedia(zip, target, photo ? photo.bytes : BLANK_PNG, ext);
  const rels = read(zip, relsName).replace(new RegExp(`(<Relationship\\b[^>]*Id="${rid}"[^>]*Target=")[^"]*(")`), `$1${target}$2`)
    .replace(new RegExp(`(<Relationship\\b[^>]*Target=")[^"]*("[^>]*Id="${rid}")`), `$1${target}$2`);
  write(zip, relsName, rels);
  return true;
}

const pngSize = (b) => (b.subarray(1, 4).toString() === 'PNG' ? { w: b.readUInt32BE(16), h: b.readUInt32BE(20) } : null);

/** Puts the signature PNG where {{Unterschrift}} stands in the main text. Returns false if there is no such placeholder. */
export function insertSignature(zip, png, widthCm = 4.5) {
  const size = pngSize(png);
  if (!size) throw Object.assign(new Error('signature must be a PNG'), { statusCode: 415 });
  const marker = '\u0001SIG\u0001';
  const before = read(zip, 'word/document.xml');
  const xml = fillXml(before, { Unterschrift: marker });
  if (xml === before) return false;
  const cx = Math.round(widthCm * 360000), cy = Math.round((cx * size.h) / size.w);
  const rid = 'rIdJobinatorSig';
  const pic = `<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="9001" name="Unterschrift"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>`;
  const drawing = `<w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="9001" name="Unterschrift"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">${pic}</a:graphicData></a:graphic></wp:inline></w:drawing>`;
  write(zip, 'word/document.xml', xml.replaceAll(marker, `</w:t>${drawing}<w:t xml:space="preserve">`));
  addMedia(zip, 'media/jobinator-unterschrift.png', png, 'png');
  const relsName = 'word/_rels/document.xml.rels';
  let rels = read(zip, relsName).replace(new RegExp(`<Relationship\\b[^>]*Id="${rid}"[^>]*/>`), '');
  rels = rels.replace('</Relationships>', `<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/jobinator-unterschrift.png"/></Relationships>`);
  write(zip, relsName, rels);
  return true;
}

/** For the PDF only: an unsigned {{Unterschrift}} becomes empty space (the PDF can be signed instead). */
export const blankSignature = (zip) => {
  write(zip, 'word/document.xml', fillXml(read(zip, 'word/document.xml'), { Unterschrift: ' ' }));
  return zip;
};
