// Import of an old applications spreadsheet, columns found by their header names.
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

const STATUS_WORDS = {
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

function findTable(sheets) {
  for (const { data } of sheets) {
    for (let i = 0; i < Math.min(data.length, 30); i++) {
      const columns = Array.from(data[i], parseHeader);
      if (columns.some((c) => c.field === 'company') && columns.filter((c) => c.field).length >= 2) {
        return { columns, rows: data.slice(i + 1), first: i + 2 };
      }
    }
  }
  throw httpError(400, 'no header row with a company column found');
}

function asDate(value) {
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

export async function importXlsx(store, buffer) {
  const sheets = await readXlsxFile(buffer).catch(() => { throw httpError(400, 'not a readable .xlsx file'); });
  const { columns, rows, first } = findTable(sheets);
  const result = { created: 0, duplicates: 0, skipped: [] };
  const seen = new Map();

  store.tx(() => {
    const companies = new Map(store.list('companies').map((c) => [c.name.toLowerCase(), c]));
    rows.forEach((row, index) => {
      const cells = [...row];
      while (cells.length && cells.at(-1) == null) cells.pop();
      if (!cells.length) return;
      const data = mapRow(columns, cells);
      if (!data.company) return result.skipped.push(first + index);

      // shortcut: the key is the row's content, so a row edited in the sheet imports as a new application.
      const hash = createHash('sha256').update(JSON.stringify(cells)).digest('hex');
      seen.set(hash, (seen.get(hash) ?? 0) + 1);
      const key = `${hash}#${seen.get(hash)}`;
      if (store.list('verwaltung_imports', { key }).length) return result.duplicates++;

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
  return result;
}
