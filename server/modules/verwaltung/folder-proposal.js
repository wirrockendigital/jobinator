// Turns the result of scanFolder into a proposal of what importing the folder would create.
// Pure: nothing is saved; the person confirms in the app.
import path from 'node:path';
import { importFile, asDate, STATUS_WORDS } from './import.js';

const ATTACHMENTS = new Set(['cv', 'cover_letter', 'certificate', 'certificate_employment', 'reference', 'work_sample']);
const FOLDER_KINDS = new Set(['mail', 'summary', 'cover_letter']);
const LEGAL = /\b(gmbh|mbh|ag|kg|ug|se|ohg|gbr|e\.?\s?v|co|inc|ltd)\b\.?/gi;
const ALL_ROWS = { dryRun: true, previewRows: Infinity };
// importFile only reads the store in a dry run; this one has nothing in it, so nothing counts as already imported.
const EMPTY_STORE = { tx: (fn) => fn(), list: () => [] };

/** Same company in any spelling: no case, no legal form, no punctuation. */
const key = (name) => String(name).toLowerCase().replace(LEGAL, ' ').replace(/[^\p{L}\p{N}]+/gu, '');
const fieldOf = (text, label) => text.match(new RegExp(`^\\s*[-*]?\\s*\\**${label}\\**\\s*:\\s*\\**\\s*(.+?)\\s*$`, 'im'))?.[1];
const cells = (line) => line.split('|').slice(1, -1).map((c) => c.trim());

/** Companies and applications named in a markdown file: a table with a company column, or a 'Firma:' card. */
function readSummary(file) {
  const lines = file.text.split(/\r?\n/);
  const found = [];
  const head = lines.findIndex((l, i) => l.includes('|') && /^\s*\|?[\s:|-]+\|?\s*$/.test(lines[i + 1] ?? '') && /firma|unternehmen|company/i.test(l));
  if (head >= 0) {
    const names = cells(lines[head]).map((c) => c.toLowerCase());
    const col = (re) => names.findIndex((n) => re.test(n));
    const [company, title, status, date] = [/firma|unternehmen|company/, /stelle|position|titel|job/, /status|stand/, /datum|date|beworben/].map(col);
    for (const line of lines.slice(head + 2)) {
      if (!line.includes('|')) break;
      const row = cells(line);
      if (row[company]) found.push({ company: row[company], title: row[title], status: row[status], date: row[date] });
    }
  } else {
    const heading = /^steckbrief/i.test(path.basename(file.path)) ? file.text.match(/^#\s+(.+)$/m)?.[1].replace(/^steckbrief\s*[-–:]?\s*/i, '') : undefined;
    const company = fieldOf(file.text, 'Firma') ?? fieldOf(file.text, 'Unternehmen') ?? heading;
    if (company) found.push({ company, title: fieldOf(file.text, 'Stelle'), status: fieldOf(file.text, 'Status'), date: fieldOf(file.text, 'Datum') });
  }
  return found;
}

const senderDomain = (text) => text.match(/^from:.*?@([\w.-]+)/im)?.[1].toLowerCase();

export async function proposeFromFolder(scan, { readFile }) {
  const companies = new Map(); // key -> { name, source: Set }
  const applications = [];
  const used = new Set();
  const addCompany = (name, source) => {
    const k = key(name);
    if (!k) return null;
    const found = companies.get(k) ?? { name: name.trim(), source: new Set() };
    found.source.add(source);
    companies.set(k, found);
    return found;
  };
  const addApplication = (name, { title, status, applied_at }, source) => {
    const company = addCompany(name, source);
    if (!company) return;
    const clean = { title: title || null, status: STATUS_WORDS[String(status ?? '').toLowerCase()], applied_at: applied_at ? asDate(applied_at) : null };
    const same = applications.find((a) => key(a.company) === key(name) && (!a.title || !clean.title || a.title.toLowerCase() === clean.title.toLowerCase()));
    if (!same) return applications.push({ company: company.name, ...clean, status: clean.status ?? null, source_paths: [source] });
    same.title ??= clean.title;
    same.status ??= clean.status ?? null;
    same.applied_at ??= clean.applied_at;
    if (!same.source_paths.includes(source)) same.source_paths.push(source);
  };
  const ofKind = (...kinds) => scan.files.filter((f) => kinds.includes(f.kind));

  for (const file of ofKind('applications_sheet')) {
    try {
      const { preview } = await importFile(EMPTY_STORE, await readFile(file.path), ALL_ROWS);
      for (const row of preview) if (row.company) addApplication(row.company, { title: row.title, status: row.status, applied_at: row.applied }, file.path);
      used.add(file.path);
    } catch { /* not readable as a table: stays unassigned */ }
  }
  for (const file of ofKind('summary')) {
    for (const row of readSummary(file)) {
      addApplication(row.company, { title: row.title, status: row.status, applied_at: row.date }, file.path);
      used.add(file.path);
    }
  }
  // A folder with a summary or a letter is a company folder, named like the company. One with only mails is too,
  // unless a mail in it names another known company (then it is a collection of mails, not one company's folder).
  const named = (file) => key(`${path.basename(file.path)} ${file.text}`);
  const known = [...companies.keys()].filter((k) => k.length >= 3);
  const files = ofKind(...FOLDER_KINDS);
  for (const dir of new Set(files.map((f) => path.dirname(f.path)))) {
    const own = files.filter((f) => path.dirname(f.path) === dir);
    const mixed = own.every((f) => f.kind === 'mail') && own.some((f) => known.some((k) => named(f).includes(k) && k !== key(path.basename(dir))));
    if (dir !== '.' && !mixed) addCompany(path.basename(dir), dir);
  }

  const folderCompany = (file) => {
    for (let dir = path.dirname(file.path); dir !== '.'; dir = path.dirname(dir)) {
      const found = companies.get(key(path.basename(dir)));
      if (found) return found.name;
    }
    return null;
  };

  const mails = ofKind('mail').map((file) => {
    used.add(file.path);
    const folder = folderCompany(file);
    if (folder) return { path: file.path, company: folder, reason: 'folder' };
    const domain = senderDomain(file.text)?.split('.').slice(0, -1).join('');
    const bySender = domain && [...companies.values()].find((c) => key(c.name).length >= 3 && domain.replace(/[^a-z0-9]/g, '') === key(c.name));
    if (bySender) return { path: file.path, company: bySender.name, reason: 'sender-domain' };
    const haystack = key(`${path.basename(file.path)} ${file.text}`);
    const byName = [...companies.entries()].filter(([k]) => k.length >= 3 && haystack.includes(k)); // several hits: leave it to the person
    return byName.length === 1 ? { path: file.path, company: byName[0][1].name, reason: 'name' } : { path: file.path, company: null, reason: null };
  });

  const attachments = ofKind(...ATTACHMENTS).map((file) => {
    used.add(file.path);
    return { path: file.path, kind: file.kind, company: folderCompany(file) };
  });

  return {
    companies: [...companies.values()].map((c) => ({ name: c.name, source: [...c.source] })),
    applications,
    mails,
    attachments,
    unassigned: scan.files.filter((f) => !used.has(f.path)).map((f) => f.path),
  };
}
