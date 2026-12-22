// Import of an old applications table (.xlsx or .csv), columns found by their header names or assigned by the user.
import { createHash } from 'node:crypto';
import readXlsxFile from 'read-excel-file/node';
import { createRecord, today, httpError } from '../../records.js';
import { STATUSES } from '../../entities.js';

// Order matters: the first pattern that fits a header wins.
const COLUMNS = [
  ['email', /e-?mail/],
  ['company', /firma|unternehmen|arbeitgeber|company/],
  ['title', /tätigkeit|funktion|stelle|position|job/],
  ['channel', /^bewerbung|bewerbungsweg/],
  ['appointment', /termin/],
  ['applied', /datum|beworben|date/],
  ['address', /straße|anschrift|adresse|^ort|address/],
  ['contact', /kontakt|ansprech|contact/],
  ['phone', /telefon|phone/],
  ['source', /quelle|source/],
  ['status', /stand|status/],
  ['notes', /ergebnis|bemerkung|notiz|note/],
];

export const STATUS_WORDS = {
  absage: 'rejected', zusage: 'accepted', offen: 'sent', verfolgen: 'sent', 'noch nicht': 'new',
  neu: 'new', interessant: 'interesting', 'in arbeit': 'in_progress', bereit: 'ready', gesendet: 'sent', antwort: 'reply',
  gespräch: 'interview', angebot: 'offer', verworfen: 'discarded', ...Object.fromEntries(STATUSES.map((s) => [s, s])),
};
// Words that say exactly what the status code says; any other wording is also kept in the notes.
const EXACT = new Set(['absage', 'zusage', 'neu', 'gesendet', 'antwort', 'gespräch', 'angebot', 'interessant', 'in arbeit', 'bereit', 'verworfen']);

const flat = (s) => String(s).replace(/\s+/g, ' ').trim();

/** A header like "Stand\n1 = Absage\n2 = Zusage" has a name and a legend for the numbers in its cells. */
function parseHeader(cell, index) {
  const header = cell == null ? '' : String(cell);
  const [label] = header.split(/\b\d\s*=/);
  const name = flat(label).replace(/[\s/-]+$/, '') || `Spalte ${index + 1}`;
  const legend = Object.fromEntries([...header.matchAll(/\b(\d)\s*=\s*([^\n\d=]+)/g)].map((m) => [m[1], m[2].trim()]));
  const key = name.toLowerCase().replace(/- /g, '');
  return { name, legend, field: cell == null ? undefined : COLUMNS.find(([, re]) => re.test(key))?.[0] };
}

/** The header row: the first with a company column, else the first with two known columns, else the first filled row. */
function findTable(sheets) {
  let fallback;
  let recognized;
  for (const { data } of sheets) {
    for (let i = 0; i < Math.min(data.length, 30); i++) {
      const columns = Array.from(data[i], parseHeader);
      const known = columns.filter((c) => c.field).length;
      const found = { columns, rows: data.slice(i + 1), first: i + 2 };
      if (columns.some((c) => c.field === 'company') && known >= 2) return found;
      if (known >= 2) recognized ??= found;
      else if (data[i].some((c) => c != null && String(c).trim() !== '')) fallback ??= found;
    }
  }
  if (!recognized && !fallback) throw httpError(400, 'not a readable table');
  return recognized ?? fallback;
}

/** Text of a .csv: UTF-8, else Windows-1252 (what German Excel writes). Delimiter ; , or tab by the first line; quotes may hold the delimiter and line breaks. */
export function parseCsv(buffer) {
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(buffer); } catch { text = new TextDecoder('windows-1252').decode(buffer); }
  text = text.replace(/^\uFEFF/, '');
  const head = text.split(/\r?\n/, 1)[0].replace(/"[^"]*"/g, '');
  const sep = [';', ',', '\t'].map((c) => [c, head.split(c).length]).sort((a, b) => b[1] - a[1])[0][0];
  const data = [];
  let row = [], cell = '', quoted = false;
  const endCell = () => { row.push(cell.trim() === '' ? null : cell.trim()); cell = ''; };
  const endRow = () => { endCell(); if (row.some((c) => c != null)) data.push(row); row = []; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') cell += text[i++];
      else quoted = false;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === sep) endCell();
    else if (c === '\n') endRow();
    else if (c !== '\r') cell += c;
  }
  if (quoted) throw httpError(400, 'unclosed CSV quote');
  endRow();
  return [{ data }];
}

const isXlsx = (buffer) => buffer[0] === 0x50 && buffer[1] === 0x4b; // a zip file starts with "PK"

export function asDate(value) {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  const m = String(value).match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
  const iso = m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : String(value);
  const d = new Date(`${iso}T00:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) && !Number.isNaN(d.getTime()) && d.toISOString().startsWith(iso) ? iso : null;
}

/** One sheet row -> the fields of an application and what hangs on it. */
function mapRow(columns, row) {
  const out = { notes: [], appointments: [] };
  row.forEach((value, i) => {
    if (value == null || String(value).trim() === '') return;
    const column = columns[i] ?? parseHeader(null, i);
    const shown = value instanceof Date ? asDate(value) : column.legend[String(value)] ?? String(value).trim();
    const note = () => out.notes.push(`${column.name}: ${shown}`);
    const { field } = column;
    if (field === 'skip') return;
    if (field === 'applied' && !asDate(value)) out.dateUnclear = true;
    if (field === 'applied' && asDate(value)) out.applied = asDate(value);
    else if (field === 'appointment' && asDate(value)) out.appointments.push({ title: column.name, due_at: asDate(value) });
    else if (field === 'status') {
      const word = flat(shown).toLowerCase();
      out.status = STATUS_WORDS[word];
      if (!EXACT.has(word)) note();
    } else if (field === 'notes') out.notes.push(shown);
    else if (['company', 'title', 'address', 'email', 'contact', 'phone', 'source'].includes(field) && !out[field]) out[field] = shown;
    else note();
  });
  out.status ??= 'new';
  // not sent yet: the date is only the day it was noted down
  if (out.status === 'new' && out.applied) out.notes.push(`Datum: ${out.applied}`), delete out.applied;
  return out;
}

const FIELDS = new Set(COLUMNS.map(([f]) => f).concat('skip', 'note'));
const PREVIEW_ROWS = 6;
const example = (rows, i) => {
  const v = rows.map((r) => r[i]).find((x) => x != null && String(x).trim() !== '');
  return v instanceof Date ? asDate(v) : v == null ? '' : String(v).trim().slice(0, 60);
};

/**
 * Imports a table (.xlsx or .csv). `map` {columnIndex: field} overrides the detected columns ('note' = into the notes, 'skip' = leave out).
 * With `dryRun` nothing is written; the result then also lists the columns and the first rows with what would happen to them.
 */
export async function importFile(store, buffer, { map = {}, dryRun = false, previewRows = PREVIEW_ROWS } = {}) {
  if (!buffer.length) throw httpError(400, 'empty body');
  const sheets = isXlsx(buffer) ? await readXlsxFile(buffer).catch(() => { throw httpError(400, 'not a readable table'); }) : parseCsv(buffer);
  const { columns, rows, first } = findTable(sheets);
  if (!rows.length) throw httpError(400, 'not a readable table'); // a header and nothing below it
  for (const [i, field] of Object.entries(map)) {
    if (!/^\d+$/.test(i) || !FIELDS.has(field) || !columns[i]) throw httpError(400, 'invalid column mapping');
    columns[i] = { ...columns[i], field: field === 'note' ? undefined : field, chosen: true };
  }
  const result = { created: 0, duplicates: 0, skipped: [], dateUnclear: 0 };
  const preview = [];
  const seen = new Map();

  store.tx(() => {
    const companies = new Map(store.list('companies').map((c) => [c.name.toLowerCase(), c]));
    rows.forEach((row, index) => {
      const cells = [...row];
      while (cells.length && cells.at(-1) == null) cells.pop();
      if (!cells.length) return;
      const data = mapRow(columns, cells);
      const show = (hint) => preview.length < previewRows && preview.push({ company: data.company ?? '', title: data.title ?? '', applied: data.applied ?? '', status: data.status, hint });
      if (!data.company) return show('no_company'), result.skipped.push(first + index);

      // shortcut: the key is the row's content, so a row edited in the sheet imports as a new application.
      const hash = createHash('sha256').update(JSON.stringify(cells)).digest('hex');
      seen.set(hash, (seen.get(hash) ?? 0) + 1);
      const key = `${hash}#${seen.get(hash)}`;
      if (store.list('verwaltung_imports', { key }).length) return show('duplicate'), result.duplicates++;
      show(data.dateUnclear ? 'date_unclear' : 'new');
      if (data.dateUnclear) result.dateUnclear++;
      if (dryRun) return result.created++;

      let company = companies.get(data.company.toLowerCase());
      if (!company) {
        company = createRecord(store, 'companies', { name: data.company, address: data.address });
        companies.set(data.company.toLowerCase(), company);
      } else if (data.address && data.address !== company.address) {
        data.notes.push(`Anschrift: ${data.address}`);
      }
      if (data.contact || data.email || data.phone) {
        const contact = { company_id: company.id, name: data.contact ?? data.email ?? data.phone, email: data.email ?? null, phone: data.phone ?? null };
        const known = store.list('contacts', { company_id: company.id, name: contact.name, email: contact.email, phone: contact.phone });
        if (!known.length) createRecord(store, 'contacts', contact);
      }
      const job = data.title && createRecord(store, 'jobs', { company_id: company.id, title: data.title });
      const application = createRecord(store, 'applications', {
        company_id: company.id, job_id: job?.id, status: data.status, source: data.source,
        applied_at: data.applied ?? null, notes: data.notes.join('\n') || null,
      });
      for (const a of data.appointments) {
        createRecord(store, 'tasks', { ...a, application_id: application.id, kind: 'appointment', done: a.due_at < today() });
      }
      store.insert('verwaltung_imports', { key, application_id: application.id });
      result.created++;
    });
  });
  if (!dryRun) return result;
  // channel has no field of its own and a remark column goes there anyway: both show as "into the notes"
  return {
    ...result, preview,
    columns: columns.map((c, i) => ({ index: i, name: c.name, field: c.field && c.field !== 'channel' && c.field !== 'notes' ? c.field : 'note', recognized: Boolean(c.field) || Boolean(c.chosen), example: example(rows, i) })).filter((c) => c.recognized || c.example),
  };
}
