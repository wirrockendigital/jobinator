import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { signedIn } from './helpers.js';
import { readFileSync, statSync } from 'node:fs';
import { profileForAi, placeholders, signaturePng } from '../server/modules/stimme/index.js';
import { createStore, openDb } from '../server/db.js';
import { createFiles } from '../server/files.js';

const segment = (marker, text) => {
  const head = Buffer.from([0xff, marker, 0, 0]);
  head.writeUInt16BE(text.length + 2, 2);
  return Buffer.concat([head, Buffer.from(text)]);
};
// The smallest thing the server takes for a JPEG: header segments, then image data.
const jpeg = (extra = '') => Buffer.concat([Buffer.from([0xff, 0xd8]), segment(0xe0, 'JFIF\0'), segment(0xe1, `Exif\0\0GPS-Geheim${extra}`), Buffer.from([0xff, 0xda, 0, 2, 1, 2, 0xff, 0xd9])]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

test('profile and evidence round trip, logged; helpers for studio', async (t) => {
  const { call, dataDir } = await signedIn(t);
  const profile = { name: 'Erika Musterfrau', city: 'Musterstadt', address: 'Musterweg 1', phone: '0000 123', birth_date: '1990-04-03', usp: 'Ich räume Abläufe auf.', signoff: 'Freundliche Grüße', roles: [{ name: 'Prozesse', focus: 'Automatisierung' }], visibility: { birth_date: 'cv' } };
  assert.equal((await call('PUT', '/api/v1/stimme/profile', profile)).status, 200);
  assert.deepEqual((await call('GET', '/api/v1/stimme/profile')).body.roles, profile.roles);
  assert.equal((await call('PUT', '/api/v1/stimme/profile', { unknown: 'x' })).status, 400);

  const made = await call('POST', '/api/v1/stimme/evidence', { statement: 'Hat den Shop der Musterwerk GmbH betreut', source: 'Zeugnis' });
  assert.equal(made.status, 201);
  assert.equal((await call('PATCH', `/api/v1/stimme/evidence/${made.body.id}`, { source: 'Arbeitszeugnis' })).body.source, 'Arbeitszeugnis');
  assert.equal((await call('POST', '/api/v1/stimme/evidence', { statement: 'x', file_id: 'nope' })).status, 400);
  assert.equal((await call('GET', '/api/v1/stimme/evidence')).body.length, 1);

  const db = openDb(dataDir);
  t.after(() => db.close());
  const store = createStore(db);
  const text = profileForAi(store);
  assert.match(text, /Musterwerk GmbH betreut \(source: Arbeitszeugnis\)/);
  assert.match(text, /Prozesse: Automatisierung/);
  assert.doesNotMatch(text, /Musterweg|0000 123|1990/, 'contact and birth data stay local');
  const values = placeholders(store);
  assert.equal(values.Name, 'Erika Musterfrau');
  assert.equal(values.Ort, 'Musterstadt');
  assert.equal(values.Geburtsdatum, '03.04.1990');
  assert.equal(values.Grussformel, 'Freundliche Grüße');
  assert.match(values.Datum, /^\d\d\.\d\d\.\d{4}$/);

  await call('PUT', '/api/v1/stimme/profile', { visibility: { phone: 'private', city: 'private', birth_date: 'private' } });
  const hidden = placeholders(store);
  assert.deepEqual([hidden.Telefon, hidden.Ort, hidden.Geburtsdatum], ['', '', ''], 'private details never fill a template');
  assert.equal(hidden.Adresse, 'Musterweg 1');

  assert.equal((await call('DELETE', `/api/v1/stimme/evidence/${made.body.id}`)).status, 204);
  const log = db.prepare("SELECT entity, op FROM changes WHERE entity LIKE 'stimme%' ORDER BY seq").all().map((c) => `${c.entity} ${c.op}`);
  assert.deepEqual(log, ['stimme_profile insert', 'stimme_evidence insert', 'stimme_evidence update', 'stimme_profile update', 'stimme_evidence delete']);
});

test('photos: metadata removed, default switches; signature set, replaced, removed', async (t) => {
  const { app, call, cookies, dataDir } = await signedIn(t);
  const send = (method, url, payload, type) => app.inject({ method, url, payload, cookies, headers: { 'content-type': type } });
  const first = await send('POST', '/api/v1/stimme/photos', jpeg(), 'image/jpeg');
  assert.equal(first.statusCode, 201);
  const second = await send('POST', '/api/v1/stimme/photos', jpeg(), 'image/jpeg');
  const [a, b] = second.json();
  assert.deepEqual([a.default, b.default], [true, false]);
  const stored = (await app.inject({ url: `/api/v1/files/${a.id}`, cookies })).rawPayload;
  assert.ok(stored.length && !stored.includes('GPS-Geheim') && stored.includes('JFIF'));
  assert.equal((await send('POST', '/api/v1/stimme/photos', PNG, 'image/jpeg')).statusCode, 400);

  assert.deepEqual((await call('PUT', '/api/v1/stimme/photos/default', { id: b.id })).body.map((p) => p.default), [false, true]);
  assert.deepEqual((await call('DELETE', `/api/v1/stimme/photos/${b.id}`)).body.map((p) => [p.id, p.default]), [[a.id, true]]);
  assert.equal((await call('PUT', '/api/v1/stimme/photos/default', { id: b.id })).status, 404);

  assert.equal((await call('GET', '/api/v1/stimme/signature')).body.id, null);
  const set = await send('PUT', '/api/v1/stimme/signature', PNG, 'image/png');
  assert.equal(set.statusCode, 200);
  assert.equal((await call('GET', '/api/v1/stimme/signature')).body.id, set.json().id);
  assert.equal((await call('PUT', '/api/v1/stimme/photos/default', { id: set.json().id })).status, 404, 'a signature is no photo');
  assert.equal((await send('PUT', '/api/v1/stimme/signature', jpeg(), 'image/png')).statusCode, 400);

  // encrypted on disk, readable only through the session route and the helper for studio
  const sigId = set.json().id;
  const onDisk = readFileSync(path.join(dataDir, 'files', sigId));
  assert.ok(!onDisk.includes(PNG.subarray(1, 4)) && onDisk.length > PNG.length, 'no PNG on disk');
  assert.equal(statSync(path.join(dataDir, 'secret.key')).mode & 0o777, 0o600);
  const image = await app.inject({ url: '/api/v1/stimme/signature/image', cookies });
  assert.equal(image.headers['content-type'], 'image/png');
  assert.deepEqual(image.rawPayload, PNG);
  const db = openDb(dataDir);
  t.after(() => db.close());
  const store = createStore(db);
  assert.deepEqual(signaturePng({ store, files: createFiles(db, store, dataDir), dataDir }), PNG);
  assert.ok(!JSON.stringify(db.prepare('SELECT * FROM changes').all()).includes(readFileSync(path.join(dataDir, 'secret.key'), 'hex')));

  // API keys (agents, MCP) never get photo or signature, not even through /api/v1/files
  const key = (await call('POST', '/api/v1/keys', { name: 'Testgerät' })).body.key;
  const asAgent = (method, url, payload, type = 'application/json') => app.inject({ method, url, payload, headers: { 'content-type': type, authorization: `Bearer ${key}` } });
  assert.equal((await asAgent('PUT', '/api/v1/stimme/signature', PNG, 'image/png')).statusCode, 403);
  assert.equal((await asAgent('GET', '/api/v1/stimme/signature/image')).statusCode, 403);
  assert.equal((await asAgent('GET', `/api/v1/files/${sigId}`)).statusCode, 403);
  assert.equal((await asAgent('GET', `/api/v1/files/${a.id}`)).statusCode, 403);
  assert.equal((await asAgent('DELETE', `/api/v1/files/${a.id}`)).statusCode, 403);
  assert.equal((await asAgent('DELETE', `/api/v1/files/${sigId}`)).statusCode, 403);
  assert.equal((await asAgent('POST', '/api/v1/stimme/photos', jpeg(), 'image/jpeg')).statusCode, 403);
  assert.equal((await asAgent('PUT', '/api/v1/stimme/photos/default', { id: a.id })).statusCode, 403);
  assert.equal((await asAgent('GET', '/api/v1/stimme/photos')).statusCode, 403);
  assert.equal((await asAgent('GET', '/api/v1/stimme/signature')).statusCode, 403);
  assert.deepEqual((await asAgent('GET', '/api/v1/files')).json(), []);
  assert.deepEqual((await asAgent('GET', '/api/v1/files?kind=photo')).json(), []);
  assert.equal((await app.inject({ url: `/api/v1/files/${a.id}`, cookies })).statusCode, 200, 'the browser still sees it');

  assert.equal((await call('DELETE', '/api/v1/stimme/signature')).body.id, null);
  assert.equal((await app.inject({ url: '/api/v1/stimme/signature/image', cookies })).statusCode, 404);

  assert.ok(db.prepare("SELECT COUNT(*) n FROM changes WHERE entity = 'files'").get().n >= 3);
});

test('needs a login, is documented, and can be switched off', async (t) => {
  const { app, call } = await signedIn(t);
  for (const url of ['profile', 'evidence', 'photos', 'signature', 'signature/image']) {
    assert.equal((await app.inject(`/api/v1/stimme/${url}`)).statusCode, 401, url);
  }
  const paths = Object.keys((await call('GET', '/api/openapi.json')).body.paths);
  assert.ok(paths.includes('/api/v1/stimme/profile') && paths.includes('/api/v1/ai/test'));
  await call('PUT', '/api/v1/modules/stimme', { enabled: false });
  assert.equal((await call('GET', '/api/v1/stimme/profile')).status, 404);
});
