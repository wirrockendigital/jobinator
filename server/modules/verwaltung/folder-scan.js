// Reads a folder of application documents of any layout and proposes a kind for every file.
// Nothing is saved or changed: the result is only a proposal.
import { lstat, readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { pdfText } from '../studio/pdf.js';
import { docxText } from '../studio/docx.js';

export const KINDS = ['cv', 'cover_letter', 'certificate_employment', 'certificate', 'reference', 'work_sample',
  'applications_sheet', 'mail', 'summary', 'voice_usp', 'other'];
const MAX_DEPTH = 6;
const MAX_FILES = 2000;
const MAX_SIZE = 50 * 1024 * 1024;
const TEXT_LENGTH = 3000;
const SKIP = new Set(['node_modules', '_archiv']);
const TEXT_EXT = new Set(['.md', '.txt', '.csv', '.eml']);

// First match wins; the order matters (a reference letter is not an employment reference).
const RULES = [
  ['reference', /referenz|empfehlung|reference letter|recommendation/i],
  ['certificate_employment', /(?<!schul|abitur)zeugnis|employment (certificate|reference)|work reference/i],
  ['certificate', /zertifikat|certificate|bescheinigung|urkunde|diplom|(schul|abitur)zeugnis|teilnahme/i],
  ['cover_letter', /anschreiben|cover.?letter|bewerbungsschreiben|motivationsschreiben|sehr geehrte|dear (sir|madam|hiring)/i],
  ['cv', /lebenslauf|curriculum|\bcv\b|r[eé]sum[eé]/i],
  ['work_sample', /arbeitsprobe|portfolio|work.?sample|projekt/i],
  ['voice_usp', /schreibstimme|writing.?voice|alleinstellung|\busp\b|st(ä|ae)rken/i],
];
const SHEET = /bewerb|applica|firma|unternehmen|company/i;

/** { kind, confidence }: a hit in the file name or in a folder below the root (dir, all levels) is sure, a hit in the start of the text or no hit is not. */
function guess({ ext, name, dir, text }) {
  if (ext === '.eml' || (TEXT_EXT.has(ext) && /whatsapp|chat/i.test(name))) return { kind: 'mail', confidence: 'high' };
  if (['.md', '.txt'].includes(ext) && /^(uebersicht|übersicht|steckbrief)/i.test(name)) return { kind: 'summary', confidence: 'high' };
  const rules = ['.xlsx', '.csv'].includes(ext) ? [['applications_sheet', SHEET]] : RULES;
  for (const [source, confidence] of [[name, 'high'], [dir, 'high'], [text.slice(0, 300), 'low']]) {
    const hit = rules.find(([, re]) => re.test(source));
    if (hit) return { kind: hit[0], confidence };
  }
  return { kind: 'other', confidence: 'low' };
}

async function readText(file, ext) {
  try {
    const bytes = await readFile(file);
    const text = ext === '.pdf' ? await pdfText(bytes) : ext === '.docx' ? docxText(bytes) : TEXT_EXT.has(ext) ? bytes.toString('utf8') : '';
    return text.trim().slice(0, TEXT_LENGTH);
  } catch { return ''; }
}

/**
 * @param {string} root
 * @param {{ classify?: (file: { path: string, hints: object, text: string }) => Promise<{ kind: string } | null> }} [options]
 *   classify is asked only for files the word rules are unsure about; if it fails the file keeps the rules' answer.
 */
export async function scanFolder(root, { classify } = {}) {
  const files = [];
  const walk = async (dir, depth) => {
    const entries = (await readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (files.length >= MAX_FILES || entry.isSymbolicLink() || entry.name.startsWith('.') || SKIP.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (depth < MAX_DEPTH) await walk(full, depth + 1);
      } else if (entry.isFile()) {
        const { size } = await lstat(full);
        if (size > MAX_SIZE) continue;
        const ext = path.extname(entry.name).toLowerCase();
        const file = { path: path.relative(root, full), ext, size, hints: { folder: path.basename(dir), name: path.basename(entry.name, path.extname(entry.name)) } };
        const text = await readText(full, ext);
        const found = guess({ ext, name: file.hints.name, dir: path.dirname(file.path), text });
        if (found.confidence === 'low' && classify) {
          try {
            const answer = await classify({ path: file.path, hints: file.hints, text });
            if (KINDS.includes(answer?.kind)) found.kind = answer.kind;
          } catch { /* the rules' answer stays */ }
        }
        files.push({ ...file, ...found, text });
      }
    }
  };
  await walk(root, 0);
  const counts = {};
  for (const f of files) counts[f.kind] = (counts[f.kind] ?? 0) + 1;
  return { root, files, unassigned: files.filter((f) => f.kind === 'other').map((f) => f.path), counts };
}
