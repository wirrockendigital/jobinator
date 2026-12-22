import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { zipSync, strToU8 } from 'fflate';
import { signedIn } from './helpers.js';
import { scanFolder } from '../server/modules/verwaltung/folder-scan.js';

async function pdf(text) {
  const doc = await PDFDocument.create();
  doc.addPage().drawText(text, { x: 40, y: 700, font: await doc.embedFont(StandardFonts.Helvetica), size: 12 });
  return Buffer.from(await doc.save());
}
const docx = (text) => Buffer.from(zipSync({ 'word/document.xml': strToU8(`<w:document><w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:body></w:document>`) }));

/** A made-up folder with unusual names, plus things that must be ignored. */
async function makeFolder(t) {
  const base = mkdtempSync(path.join(tmpdir(), 'jobinator-scan-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const root = path.join(base, 'Mappe');
  const put = (rel, data) => { mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); writeFileSync(path.join(root, rel), data); };
  put('Papiere/Zeugs/zeugnis_firma_a.pdf', await pdf('Arbeitszeugnis Beispiel GmbH'));
  put('Lebenslauf final v7.docx', docx('Erika Muster, Lebenslauf'));
  put('Bewerbungen.csv', 'Firma;Stelle\nBeispiel AG;Disponentin\n');
  put('notiz.eml', 'From: erika@example.invalid\nSubject: Hallo\n\nDanke.');
  put('Zertifikate/kurs2.pdf', await pdf('Teilnahme'));
  put('Zeugnisse/2019/scan.pdf', await pdf('x')); // the folder level above the parent counts
  put('UEBERSICHT.md', '# Steckbrief');
  put('misc/foto.png', 'x');
  put('misc/text1.txt', 'Sehr geehrte Frau Beispiel, ich bewerbe mich.');
  put('misc/blob.dat', 'nichts');
  put('node_modules/x.pdf', 'x');
  put('_archiv/alt.pdf', 'x');
  put('.versteckt/lebenslauf.pdf', 'x');
  put('a/b/c/d/e/f/g/tief_lebenslauf.pdf', 'x'); // deeper than 6 levels
  symlinkSync(tmpdir(), path.join(root, 'link-nach-aussen'));
  symlinkSync(path.join(root, 'notiz.eml'), path.join(root, 'link.eml'));
  return { base, root };
}

test('scanFolder: kinds by words, unclear files stay unassigned, ignored places are skipped', async (t) => {
  const { root } = await makeFolder(t);
  const result = await scanFolder(root);
  const kind = Object.fromEntries(result.files.map((f) => [f.path, f.kind]));
  assert.deepEqual(kind, {
    'Bewerbungen.csv': 'applications_sheet',
    'Lebenslauf final v7.docx': 'cv',
    'Papiere/Zeugs/zeugnis_firma_a.pdf': 'certificate_employment',
    'UEBERSICHT.md': 'summary',
    'Zertifikate/kurs2.pdf': 'certificate',
    'Zeugnisse/2019/scan.pdf': 'certificate_employment',
    'misc/blob.dat': 'other',
    'misc/foto.png': 'other',
    'misc/text1.txt': 'cover_letter', // from the salutation in the text only
    'notiz.eml': 'mail',
  });
  const text = result.files.find((f) => f.path.endsWith('text1.txt'));
  assert.equal(text.confidence, 'low');
  assert.match(result.files.find((f) => f.ext === '.docx').text, /Erika Muster/);
  assert.match(result.files.find((f) => f.ext === '.pdf').text, /Arbeitszeugnis/);
  assert.deepEqual(result.unassigned, ['misc/blob.dat', 'misc/foto.png']);
  assert.equal(result.counts.other, 2);
});

test('scanFolder: classify only for unsure files; a failing classify does not throw', async (t) => {
  const { root } = await makeFolder(t);
  const asked = [];
  const ok = await scanFolder(root, { classify: async (f) => { asked.push(f.path); return f.path.endsWith('blob.dat') ? { kind: 'reference' } : { kind: 'nonsense' }; } });
  assert.deepEqual(asked.sort(), ['misc/blob.dat', 'misc/foto.png', 'misc/text1.txt']);
  assert.equal(ok.files.find((f) => f.path === 'misc/blob.dat').kind, 'reference');
  assert.equal(ok.files.find((f) => f.path === 'misc/foto.png').kind, 'other');
  const broken = await scanFolder(root, { classify: async () => { throw new Error('offline'); } });
  assert.deepEqual(broken.unassigned, ['misc/blob.dat', 'misc/foto.png']);
});

test('POST /folder-scan: needs the import root, refuses paths outside it', async (t) => {
  const { call } = await signedIn(t);
  const { base, root } = await makeFolder(t);
  const keep = process.env.JOBINATOR_IMPORT_ROOT;
  t.after(() => { if (keep === undefined) delete process.env.JOBINATOR_IMPORT_ROOT; else process.env.JOBINATOR_IMPORT_ROOT = keep; });
  const scan = (p) => call('POST', '/api/v1/verwaltung/folder-scan', { path: p });

  delete process.env.JOBINATOR_IMPORT_ROOT;
  assert.equal((await scan(root)).status, 400);
  process.env.JOBINATOR_IMPORT_ROOT = root;
  for (const p of ['..', '../', base, tmpdir(), 'link-nach-aussen', 'gibt-es-nicht']) assert.equal((await scan(p)).status, 400, p);
  const res = await scan('Papiere');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.files.map((f) => f.path), ['Zeugs/zeugnis_firma_a.pdf']);
  const all = await scan('.'); // no AI configured: the rules alone answer
  assert.equal(all.status, 200);
  assert.equal(all.body.counts.cv, 1);
});
