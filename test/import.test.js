import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { signedIn } from './helpers.js';
import { parseCsv } from '../server/modules/verwaltung/import.js';

const csv = (text) => Buffer.from(text);
const XLSX = readFileSync(new URL('./fixtures/bewerbungen.xlsx', import.meta.url));

test('csv: delimiter by the first line, quotes, line breaks, Windows-1252', () => {
  assert.deepEqual(parseCsv(csv('Firma;Notiz\r\n"Muster; GmbH";"sagt ""hallo""\nzweite Zeile"\r\n\r\nBeispiel AG;')), [{
    data: [['Firma', 'Notiz'], ['Muster; GmbH', 'sagt "hallo"\nzweite Zeile'], ['Beispiel AG', null]],
  }]);
  assert.deepEqual(parseCsv(csv('\uFEFFa,b\n1,2'))[0].data, [['a', 'b'], ['1', '2']]);
  assert.deepEqual(parseCsv(Buffer.from([0x46, 0x69, 0x72, 0x6d, 0x61, 0x3b, 0x4d, 0xe4, 0x72]))[0].data, [['Firma', 'Mär']]);
});

test('import: preview writes nothing, then the real import and a repeat', async (t) => {
  const { call } = await signedIn(t);
  const file = csv('Unternehmen;Tätigkeit;Beworben am;Stand;Kürzel\nNordlicht Test GmbH;Disponent;02.12.2026;Gesendet;NL-1\nElbtal Test AG;Leiter;irgendwann;Absage;EL-2\n;Ohne Firma;;;\n');
  const post = (query, body = file) => fetch0(call, query, body);

  const dry = await post('?dry_run=true');
  assert.equal(dry.status, 200);
  assert.deepEqual([dry.body.created, dry.body.duplicates, dry.body.skipped, dry.body.dateUnclear], [2, 0, [4], 1]);
  assert.deepEqual(dry.body.preview.map((r) => r.hint), ['new', 'date_unclear', 'no_company']);
  assert.deepEqual(dry.body.columns.map((c) => [c.field, c.recognized]), [['company', true], ['title', true], ['applied', true], ['status', true], ['note', false]]);
  assert.equal(dry.body.columns[0].example, 'Nordlicht Test GmbH');
  assert.equal((await call('GET', '/api/v1/applications')).body.length, 0);

  const real = await post('');
  assert.deepEqual([real.body.created, real.body.duplicates, real.body.skipped], [2, 0, [4]]);
  const apps = (await call('GET', '/api/v1/applications')).body;
  assert.equal(apps.length, 2);
  assert.match(apps.find((a) => a.company_name === 'Elbtal Test AG').notes, /irgendwann/);
  const again = await post('?dry_run=true');
  assert.deepEqual(again.body.preview.map((r) => r.hint), ['duplicate', 'duplicate', 'no_company']);
  assert.equal((await post('')).body.created, 0);
});

test('import: the user assigns columns', async (t) => {
  const { call } = await signedIn(t);
  const file = csv('Wer;Was;Kürzel\nZielfirma Test GmbH;Planer;ZZ-9\n');
  const none = await fetch0(call, '?dry_run=true', file);
  assert.deepEqual(none.body.preview.map((r) => r.hint), ['no_company']);
  const map = encodeURIComponent(JSON.stringify({ 0: 'company', 1: 'title', 2: 'skip' }));
  const dry = await fetch0(call, `?dry_run=true&map=${map}`, file);
  assert.deepEqual(dry.body.preview.map((r) => [r.company, r.title, r.hint]), [['Zielfirma Test GmbH', 'Planer', 'new']]);
  await fetch0(call, `?map=${map}`, file);
  const [made] = (await call('GET', '/api/v1/applications')).body;
  assert.equal(made.company_name, 'Zielfirma Test GmbH');
  assert.ok(!made.notes?.includes('ZZ-9'), 'a left out column is not kept');
});

test('import: a recognized header takes precedence over a title row', async (t) => {
  const { call } = await signedIn(t);
  const file = csv('Meine Bewerbungen\nWer;Stelle;Status\nMuster GmbH;Entwickler;Neu');
  const map = encodeURIComponent(JSON.stringify({ 0: 'company' }));
  const result = await fetch0(call, `?dry_run=true&map=${map}`, file);
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.preview.map((r) => [r.company, r.title]), [['Muster GmbH', 'Entwickler']]);
});

test('import: an unclosed CSV quote is rejected without writes', async (t) => {
  const { call } = await signedIn(t);
  assert.equal((await fetch0(call, '', csv('Firma;Stelle\n"Muster;Entwickler\nAndere;Tester'))).status, 400);
  assert.equal((await call('GET', '/api/v1/applications')).body.length, 0);
});

test('import: unreadable and invalid input, xlsx still works', async (t) => {
  const { call } = await signedIn(t);
  assert.equal((await fetch0(call, '', Buffer.from('PKnot a zip'))).status, 400);
  assert.equal((await fetch0(call, '', Buffer.alloc(0))).status, 400);
  assert.equal((await fetch0(call, `?map=${encodeURIComponent('{"0":"nonsense"}')}`, csv('Firma\nX Test'))).status, 400);
  assert.equal((await fetch0(call, '?map=%7B', csv('Firma\nX Test'))).status, 400);
  assert.equal((await fetch0(call, `?map=${encodeURIComponent('{"__proto__":"company"}')}`, csv('Firma\nX Test'))).status, 400);
  const dry = await fetch0(call, '?dry_run=true', XLSX);
  assert.ok(dry.body.created >= 3 && dry.body.columns.some((c) => c.field === 'company'));
});

const fetch0 = (call, query, body) => call('POST', `/api/v1/verwaltung/import${query}`, body, { 'content-type': 'application/octet-stream' });
