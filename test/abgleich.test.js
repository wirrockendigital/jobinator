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
import { limits } from '../server/modules/abgleich/index.js';
import { fetchAccount } from '../server/modules/postfach/read.js';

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
  return { ...ctx, mail, db, store, files, abgleich: (method, url, body, headers) => ctx.call(method, `${API}${url}`, body, headers) };
}

/** A hub and a device whose fetch goes straight into the hub. */
async function two(t) {
  const hub = await instance(t);
  const net = { down: false, noSync: false, log: [] };
  const fetch = async (url, { method = 'GET', headers, body, checkUrl }) => {
    checkUrl?.(url);
    if (net.down || (net.noSync && url.endsWith('/sync'))) throw new Error('offline');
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

test('schema 10 syncs the structured profile, versions, own texts and learning decisions', async (t) => {
  const { hub, device, pair, sync } = await two(t);
  const api = '/api/v1/stimme';
  const changed = await hub.call('PUT', `${api}/profile`, { name: 'Rika Finkenstern', usp: 'Ich mache Abläufe übersichtlich.',
    usp_doc: { principles: ['Erst zuhören.'] }, visibility: { usp: 'private' }, voice: { rules: { no_retell: false } },
    version: { kind: 'usp', changes: ['Kernsatz und Grundsatz'] } });
  assert.equal(changed.status, 200);
  const rule = hub.store.insert('stimme_learn', { kind: 'never', yes: 'Bestleistung', no: '', status: 'open' });
  assert.equal((await pair()).status, 200);
  assert.deepEqual((await device.call('GET', `${api}/profile`)).body, changed.body);
  assert.deepEqual((await device.call('GET', `${api}/versions?kind=usp`)).body[0].changes, ['Kernsatz und Grundsatz']);

  const text = await device.call('POST', `${api}/texts`, { title: 'Brief an Finkenwerk', text: 'Der Ablauf ist jetzt einfacher.' });
  assert.equal(text.status, 201);
  assert.equal((await device.call('POST', `${api}/learn/${rule.id}/resolve`, { as: 'rule' })).status, 200);
  assert.equal((await sync()).last_error, null);
  assert.equal(hub.store.get('stimme_texts', text.body.id).text, 'Der Ablauf ist jetzt einfacher.');
  assert.equal(hub.store.get('stimme_learn', rule.id).status, 'rule');
  assert.deepEqual((await hub.call('GET', `${api}/profile`)).body.voice.never, ['Bestleistung']);
  assert.equal((await hub.call('GET', `${api}/versions?kind=voice`)).body.length, 1);
  assert.equal((await hub.call('GET', `${api}/profile`)).body.visibility.usp, 'private');
  await device.call('DELETE', `${api}/texts/${text.body.id}`);
  assert.equal((await sync()).last_error, null);
  assert.equal(hub.store.get('stimme_texts', text.body.id), undefined);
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

test('mail read state stays local: fetching on the hub does not conflict with a new password on the device', async (t) => {
  const { hub, device, pair, sync } = await two(t);
  const account = hub.store.insert('postfach_accounts', { address: 'erika@example.com', imap_host: 'imap.example.com', read_folder: 'INBOX',
    password_sealed: createSecrets(hub.dataDir).seal(Buffer.from('erfunden-alt')).toString('base64') });
  await pair();
  const password = createSecrets(device.dataDir).seal(Buffer.from('erfunden-neu')).toString('base64');
  device.store.update('postfach_accounts', account.id, { password_sealed: password });
  await new Promise((resolve) => setTimeout(resolve, 5));
  const imap = () => ({ async connect() {}, async mailboxOpen() { return { uidValidity: 7n, uidNext: 1 }; }, async logout() {} });
  await fetchAccount({ db: hub.db, store: hub.store, dataDir: hub.dataDir, mail: { imap } }, hub.store.get('postfach_accounts', account.id));
  assert.equal(hub.store.get('postfach_accounts', account.id).uid_validity, '7');
  assert.equal((await sync()).last_error, null);
  assert.equal(hub.store.list('abgleich_conflicts').length, 0);
  assert.equal(hub.store.get('postfach_accounts', account.id).password_sealed, password);
  assert.equal(device.store.get('postfach_accounts', account.id).password_sealed, password);
  assert.deepEqual([hub.store.get('postfach_accounts', account.id).uid_validity, device.store.get('postfach_accounts', account.id).uid_validity], ['7', null]);

  // a folder changed on the device starts from the beginning on the hub
  device.store.update('postfach_accounts', account.id, { read_folder: 'Bewerbungen' });
  await sync();
  const { read_folder, uid_validity, last_uid } = hub.store.get('postfach_accounts', account.id);
  assert.deepEqual({ read_folder, uid_validity, last_uid }, { read_folder: 'Bewerbungen', uid_validity: null, last_uid: 0 });
});

test('a file that is too large is left out, its row and everything else sync', async (t) => {
  const limit = limits.file;
  t.after(() => { limits.file = limit; });
  limits.file = 10; // the hub refuses more than this
  const { hub, device, pair, sync } = await two(t);
  await pair();
  limits.file = limit;
  const put = (bytes, name) => device.files.put(Buffer.from(bytes), { name, mime: 'application/pdf' });
  const refused = put('mehr als zehn Byte', 'abgelehnt.pdf');
  const first = await sync();
  assert.equal(first.last_error, 'file too large: abgelehnt.pdf');
  assert.ok(first.last_sync_at && hub.store.get('files', refused.id));

  limits.file = 10; // now the device does not even try
  put('noch mehr als zehn Byte', 'gross.pdf');
  const mine = await company(device, 'Beispiel AG');
  assert.match((await sync()).last_error, /^file too large: /);
  assert.ok(hub.store.get('companies', mine.id));

  const there = hub.files.put(Buffer.from('auch vom Server zu groß'), { name: 'server.pdf', mime: 'application/pdf' });
  assert.match((await sync()).last_error, /^file too large: /);
  assert.ok(device.store.get('files', there.id));
  assert.throws(() => device.files.read(there.id), { code: 'ENOENT' });
});

test('a hub put back from a backup delivers everything again', async (t) => {
  const { hub, device, pair, sync } = await two(t);
  await company(hub, 'Muster Solar GmbH');
  await pair();
  // the backup's change log is shorter than what the device has seen
  hub.db.exec("DELETE FROM changes; DELETE FROM sqlite_sequence WHERE name = 'changes'");
  const after = await company(hub, 'Beispiel Bau GmbH');
  assert.equal((await sync()).last_error, null);
  assert.equal(device.store.get('companies', after.id)?.name, 'Beispiel Bau GmbH');
});

test('restoring a broken version is refused, pairing keeps the seed marker, the module stays on', async (t) => {
  const { hub, device, net, pair } = await two(t);
  const solar = await company(hub, 'Muster Solar GmbH');
  for (const lost of ['{"nope": 1}', 'kein JSON', JSON.stringify({ ...hub.store.get('companies', solar.id), 'name) --': 'x' })]) {
    const conflict = hub.store.insert('abgleich_conflicts', { entity: 'companies', entity_id: solar.id, lost });
    const res = await hub.abgleich('POST', `/conflicts/${conflict.id}/restore`);
    assert.deepEqual([res.status, res.body], [409, { error: 'invalid' }]);
  }

  net.noSync = true;
  assert.equal((await pair()).body.last_error, 'unreachable');
  assert.equal(device.store.list('settings', { key: 'studio.builtin' }).length, 1);

  const off = await hub.call('PUT', '/api/v1/modules/abgleich', { enabled: false });
  assert.equal(off.status, 409);
  hub.store.insert('settings', { key: 'module.abgleich', value: '0' }); // e.g. left over from before
  assert.equal((await hub.call('GET', '/api/v1/settings')).body.modules.abgleich, true);
});
