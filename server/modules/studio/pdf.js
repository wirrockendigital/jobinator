// PDFs: .docx -> PDF with wordcraft-cli (WordCraft, local), everything else with pdf-lib.
import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, symlinkSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument, StandardFonts, rgb, breakTextIntoLines } from 'pdf-lib';
import { extractText, getDocumentProxy } from 'unpdf';

const A4 = [595.28, 841.89];
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const MAC_CLI = '/Applications/WordCraft.app/Contents/MacOS/wordcraft-cli';
const FONTS = fileURLToPath(new URL('../../../fonts', import.meta.url));

/** The converter: WORDCRAFT_CLI (the Mac app sets it to its own copy), else WordCraft.app, else wordcraft-cli on PATH (Docker). */
export function pdfCli() {
  const cli = process.env.WORDCRAFT_CLI || (existsSync(MAC_CLI) ? MAC_CLI : 'wordcraft-cli');
  const version = () => new Promise((resolve, reject) => execFile(cli, ['--version'], { timeout: 10000 },
    (err, out) => (err ? reject(err) : resolve(out.trim().split(' ').at(-1)))));
  return { cli, builtIn: cli !== MAC_CLI, version };
}

export async function docxToPdf(bytes) {
  const { cli } = pdfCli();
  // The CLI reads fonts only from the system font folders, so it gets a HOME whose font folders are ours.
  const home = mkdtempSync(join(tmpdir(), 'jobinator-pdf-'));
  try {
    mkdirSync(join(home, 'Library'));
    symlinkSync(FONTS, join(home, 'Library', 'Fonts'));
    symlinkSync(FONTS, join(home, '.fonts'));
    writeFileSync(join(home, 'in.docx'), bytes);
    await new Promise((resolve, reject) => execFile(cli, ['convert', 'in.docx', 'out.pdf'], { cwd: home, env: { PATH: process.env.PATH, HOME: home }, timeout: 120000 },
      (err) => err ? reject(err.code === 'ENOENT' ? fail(503, 'PDF converter not found (install WordCraft or set WORDCRAFT_CLI)') : fail(502, 'PDF converter failed')) : resolve()));
    return readFileSync(join(home, 'out.pdf'));
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}

/** Every page of a .docx as PNG (the CV preview). Same CLI and font folders as docxToPdf. */
export async function docxToPngs(bytes, scale = 1.5) {
  const cli = process.env.WORDCRAFT_CLI || (existsSync(MAC_CLI) ? MAC_CLI : 'wordcraft-cli');
  const home = mkdtempSync(join(tmpdir(), 'jobinator-png-'));
  const run = (args) => new Promise((resolve, reject) => execFile(cli, args, { cwd: home, env: { PATH: process.env.PATH, HOME: home }, timeout: 60000 },
    (err, stdout) => err ? reject(err.code === 'ENOENT' ? fail(503, 'PDF converter not found (install WordCraft or set WORDCRAFT_CLI)') : fail(502, 'PDF converter failed')) : resolve(stdout)));
  try {
    mkdirSync(join(home, 'Library'));
    symlinkSync(FONTS, join(home, 'Library', 'Fonts'));
    symlinkSync(FONTS, join(home, '.fonts'));
    writeFileSync(join(home, 'in.docx'), bytes);
    let pages;
    try { pages = Math.min(10, JSON.parse(await run(['info', 'in.docx'])).pages); } catch (e) { throw e.statusCode ? e : fail(502, 'PDF converter failed'); }
    const out = [];
    for (let n = 1; n <= pages; n++) {
      await run(['render', 'in.docx', `p${n}.png`, '--page', String(n), '--scale', String(scale)]);
      out.push(readFileSync(join(home, `p${n}.png`)));
    }
    return out;
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}

/** A scan or phone photo (PNG or JPEG) as a one-page A4 PDF. */
// shortcut: no HEIC; the browser or the phone has to send JPEG or PNG.
export async function imageToPdf(bytes, mime) {
  const doc = await PDFDocument.create();
  const image = mime === 'image/png' ? await doc.embedPng(bytes) : mime === 'image/jpeg' ? await doc.embedJpg(bytes) : null;
  if (!image) throw fail(415, 'only PDF, PNG or JPEG');
  const page = doc.addPage(A4);
  const margin = 28;
  const scale = Math.min((A4[0] - 2 * margin) / image.width, (A4[1] - 2 * margin) / image.height);
  const w = image.width * scale, h = image.height * scale;
  page.drawImage(image, { x: (A4[0] - w) / 2, y: (A4[1] - h) / 2, width: w, height: h });
  return Buffer.from(await doc.save());
}

export async function merge(pdfs) {
  const out = await PDFDocument.create();
  for (const bytes of pdfs) {
    const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
    for (const page of await out.copyPages(src, src.getPageIndices())) out.addPage(page);
  }
  return Buffer.from(await out.save());
}

export const pageCount = async (bytes) => (await PDFDocument.load(bytes, { ignoreEncryption: true })).getPageCount();

// The standard fonts only know WinAnsi; anything else would throw.
const winAnsi = (s) => String(s ?? '').replace(/[^\x20-\x7E -ÿ–—„“”‚‘’€…•]/g, '?');

/** A simple text page (overview or cover sheet): lines of [text, size, bold]. */
async function textPage(lines) {
  const doc = await PDFDocument.create();
  const [regular, bold] = [await doc.embedFont(StandardFonts.Helvetica), await doc.embedFont(StandardFonts.HelveticaBold)];
  let page = doc.addPage(A4);
  let y = A4[1] - 72;
  for (const [text, size = 11, isBold = false, color = 0] of lines) {
    const font = isBold ? bold : regular;
    const wrapped = breakTextIntoLines(winAnsi(text), [' '], A4[0] - 128, (line) => font.widthOfTextAtSize(line, size));
    for (const line of wrapped.length ? wrapped : ['']) {
      if (y < 72) { page = doc.addPage(A4); y = A4[1] - 72; }
      page.drawText(line, { x: 64, y, size, font, color: rgb(color, color, color) });
      y -= size * 1.6;
    }
  }
  return Buffer.from(await doc.save());
}

/** Certificates as one PDF, optionally behind an overview page (title, provider, date). */
export async function certificates(items, { overview = true } = {}) {
  const parts = items.map((c) => c.bytes);
  if (overview) {
    const lines = [['Zertifikate', 20, true], ['', 8]];
    for (const c of items) lines.push([c.title, 12, true], [[c.provider, c.date && c.date.split('-').reverse().join('.'), c.duration].filter(Boolean).join(' · '), 10, false, 0.35], ['', 6]);
    parts.unshift(await textPage(lines));
  }
  return merge(parts);
}

export const coverSheet = ({ name, job, company, contact = [] }) => textPage([
  ['', 11], ['', 11], ['', 11], ['Bewerbung', 28, true], ['', 6],
  [job ? `als ${job}` : '', 16], [company ? `bei ${company}` : '', 16], ['', 40],
  [name ?? '', 13, true], ...contact.map((c) => [c, 11, false, 0.3]),
]);

/** Places a PNG on a page. x, y, width are fractions of the page, y from the top. */
export async function stampImage(bytes, png, { page = 1, x, y, width }) {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const p = doc.getPage(page - 1);
  if (!p) throw fail(400, 'no such page');
  const image = await doc.embedPng(png);
  const { width: pw, height: ph } = p.getSize();
  const w = width * pw, h = (w * image.height) / image.width;
  p.drawImage(image, { x: x * pw, y: ph - y * ph - h, width: w, height: h });
  return Buffer.from(await doc.save());
}

const PROVIDERS = ['Udemy', 'LinkedIn Learning', 'Coursera', 'edX', 'Udacity', 'IHK', 'HWK', 'TÜV', 'DEKRA', 'Google', 'Microsoft', 'AWS', 'Amazon Web Services', 'Cisco', 'SAP', 'Scrum.org', 'PMI', 'Goethe-Institut', 'VHS', 'Volkshochschule'];
const MONTHS = { jan: 1, feb: 2, mar: 3, mär: 3, apr: 4, may: 5, mai: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, okt: 10, nov: 11, dec: 12, dez: 12 };
const iso = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

function findDate(text) {
  let m = text.match(/\b(\d{1,2})\.\s?(\d{1,2})\.\s?(\d{4})\b/);
  if (m) return iso(m[3], m[2], m[1]);
  m = text.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (m) return iso(m[1], m[2], m[3]);
  m = text.match(/\b([A-Za-zä]{3})[a-zä]*\.?\s+(\d{1,2}),?\s+(\d{4})\b/); // "March 12, 2025"
  if (m && MONTHS[m[1].toLowerCase()]) return iso(m[3], MONTHS[m[1].toLowerCase()], m[2]);
  m = text.match(/\b(\d{1,2})\.?\s+([A-Za-zä]{3})[a-zä]*\.?\s+(\d{4})\b/); // "12. März 2025", "12 Mar 2025"
  if (m && MONTHS[m[2].toLowerCase()]) return iso(m[3], MONTHS[m[2].toLowerCase()], m[1]);
  return null;
}

/** Best guess of title, provider, date and duration from a certificate's text. The user corrects it afterwards. */
export function guessCertificate(text) {
  const provider = PROVIDERS.find((p) => text.toLowerCase().includes(p.toLowerCase())) ?? null;
  const duration = text.match(/\b(\d+(?:[.,]\d+)?\s*(?:total hours|hours|Stunden|Std\.|h))(?=\W|$)/i)?.[1] ?? null;
  const date = findDate(text);
  const generic = /certif|zertifi|completion|bescheinig|teilnahme|this is to|hiermit|successfully|erfolgreich|instructor|dozent|^\W*$/i;
  const lines = text.split('\n').map((l) => l.trim()).filter((l) => l.length > 3 && !generic.test(l)
    && !(provider && l.toLowerCase().includes(provider.toLowerCase())) && !findDate(l) && !(duration && l.includes(duration)));
  const title = lines.sort((a, b) => b.length - a.length)[0] ?? null;
  return { title, provider, date, duration };
}

export async function pdfText(bytes) {
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  try {
    return (await extractText(pdf, { mergePages: true })).text;
  } finally {
    await pdf.loadingTask.destroy();
  }
}
