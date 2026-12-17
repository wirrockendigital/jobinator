import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Fastify from 'fastify';
import { openDb, createStore } from '../server/db.js';
import { migrate, routes, id } from '../server/modules/initiativ/index.js';
import { signedIn } from './helpers.js';

test('target events reuse companies and merge open targets and contacts', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'jobinator-initiativ-'));
  const db = openDb(dir); migrate(db);
  const store = createStore(db), bus = new EventEmitter(), app = Fastify();
  routes(app, { store, bus, modules: [{ id }] }); await app.ready();
  t.after(async () => { await app.close(); db.close(); rmSync(dir, { recursive: true, force: true }); });
  const company = store.insert('companies', { name: 'Muster Solar', website: 'https://example.org' });
  const event = { name: 'Muster Solar GmbH', website: 'https://www.example.org/team', address: 'Musterstraße 1', reason: 'Passt',
    occasions: [{ text: 'Projekt', url: 'https://example.org/projekt' }], sources: ['https://example.org'],
    contacts: [{ name: 'Erika Beispiel', role: 'Personal', url: 'https://example.org/team' }] };
  bus.emit('target.taken', event); bus.emit('target.taken', event);
  assert.doesNotThrow(() => bus.emit('target.taken', null));
  assert.equal(store.list('companies').length, 1);
  assert.equal(store.get('companies', company.id).address, 'Musterstraße 1');
  assert.equal(store.list('contacts').length, 1);
  assert.equal(store.list('contacts')[0].notes, 'Quelle: https://example.org/team');
  const targets = (await app.inject('/targets')).json();
  assert.equal(targets.length, 1); assert.equal(targets[0].company_name, 'Muster Solar');
  assert.deepEqual(targets[0].occasions, event.occasions);
  assert.deepEqual(targets[0].sources, event.sources);
});

test('manual targets validate contacts and create a human-only application', async (t) => {
  const { call } = await signedIn(t, { mail: {} });
  const base = '/api/v1/initiativ/targets';
  const target = await call('POST', base, { name: 'Muster Solar', website: 'https://example.org', reason: 'Interessant' });
  assert.equal(target.status, 201);
  const other = (await call('POST', '/api/v1/companies', { name: 'Beispiel GmbH' })).body;
  const foreign = (await call('POST', '/api/v1/contacts', { company_id: other.id, name: 'Erika Beispiel' })).body;
  const url = `${base}/${target.body.id}`;
  assert.equal((await call('PATCH', url, { contact_id: foreign.id })).status, 400);
  const contact = (await call('POST', '/api/v1/contacts', { company_id: target.body.company_id, name: 'Erika Beispiel', role: 'Personal' })).body;
  assert.equal((await call('PATCH', url, { contact_id: contact.id, notes: 'Notiz' })).status, 200);
  const key = (await call('POST', '/api/v1/keys', { name: 'Test' })).body.key;
  assert.equal((await call('POST', `${url}/apply`, undefined, { authorization: `Bearer ${key}` })).status, 403);
  const applied = await call('POST', `${url}/apply`);
  assert.equal(applied.status, 200); assert.equal(applied.body.status, 'applied');
  const application = (await call('GET', `/api/v1/applications/${applied.body.application_id}`)).body;
  assert.equal(application.job_id, null); assert.equal(application.source, 'initiativ');
  assert.match(application.notes, /Interessant/); assert.match(application.notes, /Erika Beispiel/);
  assert.equal((await call('POST', `${url}/apply`)).status, 409);
  assert.equal((await call('DELETE', url, undefined, { authorization: `Bearer ${key}` })).status, 403);
  assert.equal((await call('DELETE', url)).status, 204);
  assert.equal((await call('GET', `/api/v1/companies/${target.body.company_id}`)).status, 200);
});

test('deleting a company also deletes its target', async (t) => {
  const { call } = await signedIn(t, { mail: {} });
  const target = (await call('POST', '/api/v1/initiativ/targets', { name: 'Beispiel GmbH' })).body;
  assert.equal((await call('DELETE', `/api/v1/companies/${target.company_id}`)).status, 204);
  assert.deepEqual((await call('GET', '/api/v1/initiativ/targets')).body, []);
});
