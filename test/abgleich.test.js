import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { signedIn } from './helpers.js';
import { createStore, SCHEMA_VERSION } from '../server/db.js';
import { createFiles } from '../server/files.js';
import { createSecrets } from '../server/secrets.js';

const HUB = 'https://192.168.1.10:8743';
const API = '/api/v1/abgleich';

const mail = {
  smtp: () => ({ async sendMail() { return {}; } }),
  imap: () => ({ async connect() {}, async append() {}, async logout() {} }),
};

async function instance(t, options) {
  const ctx = await signedIn(t, { mail, ...options });
  const db = new DatabaseSync(join(ctx.dataDir, 'jobinator.sqlite'));
  db.exec('PRAGMA busy_timeout = 5000');
  const store = createStore(db);
  const files = createFiles(db, store, ctx.dataDir);
  t.after(() => db.close());
  return { ...ctx, db, store, files, abgleich: (method, url, body, headers) => ctx.call(method, `${API}${url}`, body, headers) };
}

/** A hub and a device whose fetch goes straight into the hub. */
async function two(t) {
  const hub = await instance(t);
  const net = { down: false, log: [] };
  const fetch = async (url, { method = 'GET', headers, body, checkUrl }) => {
    checkUrl?.(url);
    if (net.down) throw new Error('offline');
    const res = await hub.app.inject({ method, url: url.slice(HUB.length), headers, payload: body });
    net.log.push({ method, url, body, status: res.statusCode, response: res.rawPayload });
    return { status: res.statusCode, headers: res.headers, body: res.rawPayload, text: () => res.payload };
  };
  const device = await instance(t, { fetch });
  const pair = async () => {
    const { code } = (await hub.abgleich('POST', '/code')).body;
    return device.abgleich('POST', '/connect', { url: `${HUB}/`, code, name: 'Testrechner' });
  };
  const sync = async () => (await device.abgleich('POST', '/now')).body;
  return { hub, device, net, pair, sync };
}

const company = async (side, name) => (await side.call('POST', '/api/v1/companies', { name })).body;
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const sent = (net) => net.log.filter((r) => r.method === 'POST' && r.url.endsWith('/sync'))
  .map((r) => ({ up: JSON.parse(r.body).rows.length, down: JSON.parse(r.response).rows.length }));

test('pairing: wrong and used codes, five tries, a device with data, another schema', async (t) => {
  const { hub, device, net } = await two(t);
  const pair = (code) => hub.app.inject({ method: 'POST', url: `${API}/pair`, payload: { code, name: 'x' } });
  assert.equal((await pair('00000000')).statusCode, 401); // no code open
  let { code } = (await hub.abgleich('POST', '/code')).body;
  assert.equal((await pair('nope')).statusCode, 401);
  const first = await pair(code);
  assert.equal(first.statusCode, 200);
  assert.equal(first.json().schema, SCHEMA_VERSION);
  assert.equal((await pair(code)).statusCode, 401); // once only
  ({ code } = (await hub.abgleich('POST', '/code')).body);
  for (let i = 0; i < 5; i++) await pair('nope');
  assert.equal((await pair(code)).statusCode, 401); // used up

  const plain = await device.abgleich('POST', '/connect', { url: 'http://192.168.1.10:8743', code: 'nope', name: 'Testrechner' });
  assert.equal(plain.status, 400);
  const wrong = await device.abgleich('POST', '/connect', { url: HUB, code: 'nope', name: 'Testrechner' });
  assert.deepEqual([wrong.status, wrong.body], [502, { error: 'wrong code' }]);
  net.down = true;
  assert.equal((await device.abgleich('POST', '/connect', { url: HUB, code, name: 'Testrechner' })).status, 502);
  net.down = false;

  const old = await hub.app.inject({ method: 'POST', url: `${API}/sync`, headers: { 'x-jobinator-device': first.json().token },
    payload: { schema: SCHEMA_VERSION + 1, device: 'd', since: 0, rows: [] } });
  assert.deepEqual([old.statusCode, old.json()], [409, { error: 'schema', hub: SCHEMA_VERSION }]);
  // only real tables and columns
  for (const rows of [[{ table: 'account', row: { id: 'a', created_at: 'x', updated_at: 'x' } }],
    [{ table: 'companies', row: { id: 'a', created_at: 'x', updated_at: 'x', 'name) --': 'x' } }],
    [{ table: 'files', row: { id: '../secret.key', created_at: 'x', updated_at: 'x', sha256: sha('') } }]]) {
    const res = await hub.app.inject({ method: 'POST', url: `${API}/sync`, headers: { 'x-jobinator-device': first.json().token },
      payload: { schema: SCHEMA_VERSION, device: 'd', since: 0, rows } });
    assert.equal(res.statusCode, 400);
  }

  await company(device, 'Muster Solar GmbH');
  ({ code } = (await hub.abgleich('POST', '/code')).body);
  const full = await device.abgleich('POST', '/connect', { url: HUB, code, name: 'Testrechner' });
  assert.deepEqual([full.status, full.body.error], [409, 'not empty']);
  assert.equal((await device.abgleich('GET', '/status')).body.role, 'alone');

  const key = (await hub.call('POST', '/api/v1/keys', { name: 'agent' })).body.key;
  assert.equal((await hub.abgleich('POST', '/code', undefined, { authorization: `Bearer ${key}` })).status, 403);
});

test('both directions: records, sealed columns, file bytes, deletions, no echo, local columns stay', async (t) => {
  const { hub, device, net, pair, sync } = await two(t);
  const solar = await company(hub, 'Muster Solar GmbH');
  const application = (await hub.call('POST', '/api/v1/applications', { company_id: solar.id })).body;
  const account = hub.store.insert('postfach_accounts', { address: 'erika@example.com',
    password_sealed: createSecrets(hub.dataDir).seal(Buffer.from('erfundenes-app-passwort')).toString('base64') });
  const hubFile = hub.files.put(Buffer.from('vom Server'), { name: 'a.pdf', mime: 'application/pdf' });
  await hub.call('PATCH', '/api/v1/settings', { app_url: 'https://hub.example.org', language: 'en' });
  await device.call('PATCH', '/api/v1/settings', { app_url: 'http://192.168.1.10:9999' });
  const hook = hub.store.insert('automation_hooks', { name: 'n8n', url: 'https://example.org/h', events: '[]', active: true, last_seq: 7 });

  const status = (await pair()).body;
  assert.deepEqual([status.role, status.hub_url, status.last_error], ['client', HUB, null]);
  assert.equal((await hub.abgleich('GET', '/status')).body.role, 'hub');
  assert.equal((await device.call('GET', `/api/v1/applications/${application.id}`)).body.company_name, 'Muster Solar GmbH');
  const sealed = device.store.get('postfach_accounts', account.id).password_sealed;
  assert.equal(createSecrets(device.dataDir).open(Buffer.from(sealed, 'base64')).toString(), 'erfundenes-app-passwort');
  assert.equal(sha(device.files.read(hubFile.id)), hubFile.sha256);
  const settings = (await device.call('GET', '/api/v1/settings')).body;
  assert.deepEqual([settings.app_url, settings.language], ['http://192.168.1.10:9999', 'en']);
  assert.equal(device.store.get('automation_hooks', hook.id).last_seq, null);
  // the templates every install seeds are the hub's, not doubled
  assert.equal(device.store.list('studio_templates').length, hub.store.list('studio_templates').length);
  assert.ok(!hub.db.prepare('SELECT data FROM changes').all().some((c) => c.data.includes('token_hash')));

  const mine = await company(device, 'Beispiel AG');
  const deviceFile = device.files.put(Buffer.from('vom Gerät'), { name: 'b.pdf', mime: 'application/pdf' });
  await device.call('DELETE', `/api/v1/applications/${application.id}`);
  assert.equal((await sync()).last_error, null);
  assert.equal(hub.store.get('companies', mine.id).name, 'Beispiel AG');
  assert.equal(readFileSync(join(hub.dataDir, 'files', deviceFile.id), 'utf8'), 'vom Gerät');
  assert.equal((await hub.call('GET', `/api/v1/applications/${application.id}`)).status, 404);
  assert.equal(hub.store.get('automation_hooks', hook.id).last_seq, 7);

  net.log.length = 0;
  await sync();
  assert.deepEqual(sent(net), [{ up: 0, down: 0 }]);
  assert.deepEqual((await device.abgleich('GET', '/conflicts')).body, []);

  await hub.call('DELETE', `/api/v1/companies/${mine.id}`);
  await sync();
  assert.equal(device.store.get('companies', mine.id), undefined);

  // on its own again, a hook that came by sync starts without a backlog
  await device.abgleich('POST', '/disconnect');
  await device.call('POST', '/api/v1/automation/run');
  assert.ok(device.store.get('automation_hooks', hook.id).last_seq > 0);
});

test('more rows than one request holds', async (t) => {
  const { hub, device, pair, sync } = await two(t);
  hub.store.tx(() => { for (let i = 0; i < 520; i++) hub.store.insert('companies', { name: `Hub ${i}` }); });
  await pair();
  assert.equal(device.store.list('companies').length, 520);
  device.store.tx(() => { for (let i = 0; i < 230; i++) device.store.insert('companies', { name: `Gerät ${i}` }); });
  assert.equal((await sync()).last_error, null);
  assert.equal(hub.store.list('companies').length, 750);
});

test('conflicts: the newer version wins, the other one can be restored, also a file', async (t) => {
  const { hub, device, pair, sync } = await two(t);
  const solar = await company(hub, 'Muster Solar GmbH');
  const file = hub.files.put(Buffer.from('eins'), { name: 'a.pdf', mime: 'application/pdf' });
  await pair();
  const wait = () => new Promise((resolve) => setTimeout(resolve, 5));

  await device.call('PATCH', `/api/v1/companies/${solar.id}`, { notes: 'vom Gerät' });
  await wait();
  await hub.call('PATCH', `/api/v1/companies/${solar.id}`, { notes: 'vom Server' });
  device.files.replace(file.id, Buffer.from('zwei vom Gerät'));
  await sync();
  assert.equal(hub.store.get('companies', solar.id).notes, 'vom Server');
  assert.equal(device.store.get('companies', solar.id).notes, 'vom Server');
  const conflicts = (await device.abgleich('GET', '/conflicts')).body;
  assert.equal(conflicts.length, 1); // the file changed on one side only
  assert.deepEqual([conflicts[0].entity, conflicts[0].label, conflicts[0].lost.notes], ['companies', 'Muster Solar GmbH', 'vom Gerät']);
  assert.equal(hub.files.read(file.id).toString(), 'zwei vom Gerät');

  assert.equal((await device.abgleich('POST', `/conflicts/${conflicts[0].id}/restore`)).status, 204);
  await sync();
  assert.equal(hub.store.get('companies', solar.id).notes, 'vom Gerät');
  assert.deepEqual((await hub.abgleich('GET', '/conflicts')).body, []);

  // both change the file: the device's newer bytes win, the hub's can be brought back from the device
  hub.files.replace(file.id, Buffer.from('drei vom Server'));
  await wait();
  device.files.replace(file.id, Buffer.from('vier vom Gerät'));
  await sync();
  assert.equal(hub.files.read(file.id).toString(), 'vier vom Gerät');
  const [lost] = (await device.abgleich('GET', '/conflicts')).body;
  assert.equal(lost.entity, 'files');
  assert.equal((await device.abgleich('POST', `/conflicts/${lost.id}/restore`)).status, 204);
  await sync();
  assert.equal(hub.files.read(file.id).toString(), 'drei vom Server');
  assert.equal(device.files.read(file.id).toString(), 'drei vom Server');

  // the hub deletes after the device edited: deleted wins, restoring brings it back
  const gone = await company(hub, 'Beispiel AG');
  await sync();
  await device.call('PATCH', `/api/v1/companies/${gone.id}`, { notes: 'noch da' });
  await wait();
  await hub.call('DELETE', `/api/v1/companies/${gone.id}`);
  await sync();
  const [deleted] = (await hub.abgleich('GET', '/conflicts')).body;
  assert.equal((await hub.abgleich('POST', `/conflicts/${deleted.id}/restore`)).status, 204);
  await sync();
  assert.equal(device.store.get('companies', gone.id).notes, 'noch da');
});

test('a removed device, a paired device is not primary, and sending needs the hub', async (t) => {
  const { hub, device, net, pair, sync } = await two(t);
  const solar = await company(hub, 'Muster Solar GmbH');
  const application = (await hub.call('POST', '/api/v1/applications', { company_id: solar.id })).body;
  await pair();
  const primary = () => !device.db.prepare("SELECT 1 FROM meta WHERE key = 'abgleich'").get();
  assert.equal(primary(), false);

  const account = (await device.call('POST', '/api/v1/postfach/accounts', { address: 'erika@example.com', password: 'erfunden-123',
    smtp_host: 'smtp.example.com', smtp_port: 587, imap_host: 'imap.example.com', imap_port: 993 })).body;
  const file = device.files.put(Buffer.from('%PDF-1.4'), { name: 'm.pdf', mime: 'application/pdf', kind: 'mappe' });
  const mappe = device.store.insert('studio_mappen', { application_id: application.id, file_id: file.id, parts: '[]', missing: '[]', pages: 1, size: 8, final: false });
  const send = (extra) => device.call('POST', `/api/v1/postfach/applications/${application.id}/send`,
    { account_id: account.id, to: 'jobs@example.org', subject: 'Bewerbung', text: 'Hallo', mappe_id: mappe.id, ...extra });

  net.down = true;
  assert.deepEqual(await send(), { status: 409, body: { error: 'sync failed' } });
  assert.equal((await send({ offline_ok: true })).status, 201);
  assert.equal((await sync()).last_error, 'unreachable');
  net.down = false;
  assert.equal((await sync()).last_error, null);
  assert.equal(hub.store.list('postfach_mails').length, 1);
  assert.deepEqual(await send(), { status: 409, body: { error: 'already_sent' } });

  const [listed] = (await hub.abgleich('GET', '/devices')).body;
  assert.equal(listed.name, 'Testrechner');
  assert.ok(listed.last_sync_at && !('token_hash' in listed));
  assert.equal((await hub.abgleich('DELETE', `/devices/${listed.id}`)).status, 204);
  assert.equal((await sync()).last_error, 'unauthorized');
  assert.equal(net.log.at(-1).status, 401);
  assert.equal((await device.abgleich('POST', '/disconnect')).body.role, 'alone');
  assert.equal(primary(), true);

  // the same hub takes it back with its data; what changed meanwhile on either side syncs, without conflicts
  const here = await company(device, 'Beispiel Werk KG');
  const there = await company(hub, 'Beispiel Bau GmbH');
  assert.equal((await pair()).status, 200);
  assert.equal((await sync()).last_error, null);
  assert.ok(hub.store.get('companies', here.id) && device.store.get('companies', there.id));
  assert.equal(hub.store.list('abgleich_conflicts').length, 0);
});
