import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { signedIn } from './helpers.js';
import { scanFolder } from '../server/modules/verwaltung/folder-scan.js';
import { proposeFromFolder } from '../server/modules/verwaltung/folder-proposal.js';

/** A made-up folder: a table, two company folders, an overview and a folder of papers. */
function makeFolder(t) {
  const base = mkdtempSync(path.join(tmpdir(), 'jobinator-proposal-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const root = path.join(base, 'Mappe');
  const put = (rel, data) => { mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); writeFileSync(path.join(root, rel), data); };
  put('Bewerbungen.csv', 'Firma;Stelle;Beworben am;Stand\nMuster GmbH;Disponentin;02.12.2026;Gesendet\nBeispiel AG;Leiterin Lager;03.12.2026;Absage\nNordlicht Test GmbH;Planer;;\n');
  put('Muster GmbH/antwort.eml', 'From: personal@muster.example\nSubject: Ihre Bewerbung\n\nDanke.');
  put('Muster GmbH/STECKBRIEF.md', '# Steckbrief Muster GmbH\n\nFirma: Muster GmbH\nStelle: Disponentin\nStatus: Gesendet\nDatum: 02.12.2026\n');
  put('Beispiel AG/rueckfrage.eml', 'From: jobs@beispiel.example\nSubject: Rückfrage\n\nHallo.');
  put('Beispiel AG/STECKBRIEF.md', 'Firma: beispiel ag\nStelle: Leiterin Lager\nStatus: Absage\n');
  put('UEBERSICHT.md', '# Übersicht\n\n| Firma | Stelle | Status |\n|---|---|---|\n| Muster | Disponentin | gesendet |\n| Nordlicht Test | Planer | Gespräch |\n');
  put('Papiere/zeugnis_a.pdf', 'x');
  put('Papiere/zertifikat_b.pdf', 'x');
  put('lose/mail-nordlicht-test.eml', 'From: x@irgendwo.example\nSubject: Termin\n\nHallo.');
  put('lose/wirr.eml', 'From: x@irgendwo.example\nSubject: Hallo\n\nHallo.');
  put('lose/blob.dat', 'nichts');
  return { base, root };
}

const propose = async (root) => proposeFromFolder(await scanFolder(root), { readFile: (rel) => readFileSync(path.join(root, rel)) });

test('proposeFromFolder: companies once, mails and attachments assigned, nothing else', async (t) => {
  const { root } = makeFolder(t);
  const result = await propose(root);

  assert.deepEqual(result.companies.map((c) => c.name).sort(), ['Beispiel AG', 'Muster GmbH', 'Nordlicht Test GmbH']);
  const muster = result.companies.find((c) => c.name === 'Muster GmbH');
  assert.deepEqual(muster.source.sort(), ['Bewerbungen.csv', 'Muster GmbH', 'Muster GmbH/STECKBRIEF.md', 'UEBERSICHT.md']);

  assert.equal(result.applications.length, 3);
  const app = (name) => result.applications.find((a) => a.company === name);
  assert.deepEqual([app('Muster GmbH').title, app('Muster GmbH').status, app('Muster GmbH').applied_at], ['Disponentin', 'sent', '2026-12-02']);
  assert.equal(app('Beispiel AG').status, 'rejected');
  assert.equal(app('Nordlicht Test GmbH').status, 'new');
  assert.ok(app('Muster GmbH').source_paths.includes('Muster GmbH/STECKBRIEF.md'));

  const mail = (p) => result.mails.find((m) => m.path === p);
  assert.deepEqual(mail('Muster GmbH/antwort.eml'), { path: 'Muster GmbH/antwort.eml', company: 'Muster GmbH', reason: 'folder' });
  assert.equal(mail('Beispiel AG/rueckfrage.eml').company, 'Beispiel AG');
  assert.deepEqual([mail('lose/mail-nordlicht-test.eml').company, mail('lose/mail-nordlicht-test.eml').reason], ['Nordlicht Test GmbH', 'name']);
  assert.equal(mail('lose/wirr.eml').company, null);

  assert.deepEqual(result.attachments.map((a) => [a.path, a.kind, a.company]).sort(),
    [['Papiere/zertifikat_b.pdf', 'certificate', null], ['Papiere/zeugnis_a.pdf', 'certificate_employment', null]]);
  assert.deepEqual(result.unassigned, ['lose/blob.dat']);
});

test('POST /folder-proposal: proposes sent, saves nothing, refuses paths outside the import root', async (t) => {
  const { call } = await signedIn(t);
  const { base, root } = makeFolder(t);
  const keep = process.env.JOBINATOR_IMPORT_ROOT;
  t.after(() => { if (keep === undefined) delete process.env.JOBINATOR_IMPORT_ROOT; else process.env.JOBINATOR_IMPORT_ROOT = keep; });
  const post = (p) => call('POST', '/api/v1/verwaltung/folder-proposal', { path: p });
  const counts = async () => JSON.stringify(await Promise.all(['applications', 'companies', 'jobs', 'contacts'].map(async (n) => (await call('GET', `/api/v1/${n}`)).body.length)));

  delete process.env.JOBINATOR_IMPORT_ROOT;
  assert.equal((await post(root)).status, 400);
  process.env.JOBINATOR_IMPORT_ROOT = root;
  for (const p of ['..', '../', base, tmpdir(), 'gibt-es-nicht']) assert.equal((await post(p)).status, 400, p);

  const before = await counts();
  const res = await post('.');
  assert.equal(res.status, 200);
  assert.equal(res.body.applications.find((a) => a.company === 'Muster GmbH').status, 'sent');
  assert.equal(res.body.companies.length, 3);
  assert.equal(await counts(), before);
  assert.equal((await post('.')).status, 200); // repeating changes nothing either
  assert.equal(await counts(), before);
});
