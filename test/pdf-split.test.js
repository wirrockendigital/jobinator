import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import { proposeSplit, splitPdf } from '../server/modules/verwaltung/pdf-split.js';
import { signedIn } from './helpers.js';

async function pdfWithPages(texts) {
  const pdf = await PDFDocument.create();
  for (const text of texts) {
    const page = pdf.addPage();
    if (text) page.drawText(text, { x: 50, y: 700, size: 12, lineHeight: 20 });
  }
  return Buffer.from(await pdf.save());
}

const sample = () => pdfWithPages([
  'Lebenslauf', 'Weitere Stationen', 'Arbeitszeugnis Musterwerk GmbH',
  'Weitere Leistungen\nWir wünschen ihr weiterhin viel Erfolg', 'Zertifikat Projektmanagement', '',
]);

test('PDF vorschlagen und ohne Änderung des Originals teilen', async () => {
  const original = await sample();
  const copy = Buffer.from(original);
  const proposal = await proposeSplit(original);
  assert.equal(proposal.pages, 6);
  assert.deepEqual(proposal.parts, [
    { from: 1, to: 2, kind: 'cv', title: 'Lebenslauf', confidence: 'high' },
    { from: 3, to: 4, kind: 'certificate_employment', title: 'Arbeitszeugnis Musterwerk GmbH', confidence: 'high' },
    { from: 5, to: 6, kind: 'certificate', title: 'Zertifikat Projektmanagement', confidence: 'low' },
  ]);
  const parts = await splitPdf(original, proposal.parts);
  const counts = await Promise.all(parts.map(async (part) => (await PDFDocument.load(part)).getPageCount()));
  assert.deepEqual(counts, [2, 2, 2]);
  assert.equal(counts.reduce((sum, n) => sum + n, 0), proposal.pages);
  assert.deepEqual(original, copy);
});

test('Schlussformel und Datumskopf sowie unbekannte erste Seite', async () => {
  const pdf = await pdfWithPages(['Unbekannt\nMit freundlichen Grüßen', 'Musterstadt, 12.12.2026\nText']);
  const { parts } = await proposeSplit(pdf);
  assert.deepEqual(parts.map(({ from, to, kind, confidence }) => ({ from, to, kind, confidence })), [
    { from: 1, to: 1, kind: 'other', confidence: 'low' },
    { from: 2, to: 2, kind: 'other', confidence: 'low' },
  ]);
});

test('ungültige Bereiche und Nicht-PDF werden mit 400 abgelehnt', async () => {
  const pdf = await sample();
  for (const ranges of [[{ from: 0, to: 1 }], [{ from: 1, to: 7 }], [{ from: 2, to: 1 }], [{ from: 1, to: 2 }, { from: 2, to: 3 }], [{ from: 1.5, to: 2 }], null]) {
    await assert.rejects(splitPdf(pdf, ranges), { statusCode: 400 });
  }
  await assert.rejects(splitPdf(Buffer.from('kein PDF'), [{ from: 1, to: 1 }]), { statusCode: 400 });
  await assert.rejects(proposeSplit(Buffer.from('kein PDF')), { statusCode: 400 });
});

test('Route liest rohes PDF und lehnt ungültige Daten ab', async (t) => {
  const { call } = await signedIn(t);
  const post = (body) => call('POST', '/api/v1/verwaltung/pdf-split/propose', body, { 'content-type': 'application/pdf' });
  const response = await post(await sample());
  assert.equal(response.status, 200);
  assert.equal(response.body.pages, 6);
  assert.equal(response.body.parts.length, 3);
  assert.equal((await post(Buffer.from('kein PDF'))).status, 400);
});
