import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { signedIn } from './helpers.js';

const URL_ = 'http://192.168.1.10:5678/webhook/jobinator';
const ALL = ['application.created', 'application.status', 'appointment.saved', 'job.found', 'link.clicked'];

async function setup(t) {
  const sent = [];
  const receiver = { status: 200 };
  const ctx = await signedIn(t, {
    fetch: async (url, options) => {
      sent.push({ url, ...options, message: JSON.parse(options.body) });
      return { status: receiver.status, headers: {}, url, text: () => '' };
    },
  });
  const ok = async (method, url, payload) => {
    const res = await ctx.call(method, `/api/v1${url}`, payload);
    assert.ok(res.status < 300, `${method} ${url}: ${res.status} ${JSON.stringify(res.body)}`);
    return res.body;
  };
  const hook = (events = ALL, extra = {}) => ok('POST', '/automation/hooks', { name: 'n8n', url: URL_, events, ...extra });
  const run = () => ok('POST', '/automation/run');
  return { ...ctx, sent, receiver, ok, hook, run };
}

async function application({ ok }) {
  const company = await ok('POST', '/companies', { name: 'Muster Solar GmbH' });
  return { company, app: await ok('POST', '/applications', { company_id: company.id }) };
}

test('the secret is shown once, never listed or logged; API keys cannot manage webhooks', async (t) => {
  const s = await setup(t);
  const created = await s.hook();
  assert.match(created.secret, /^[0-9a-f]{64}$/);
  const list = await s.ok('GET', '/automation/hooks');
  assert.deepEqual(Object.keys(list[0]).filter((k) => k.includes('secret')), []);
  const db = new DatabaseSync(join(s.dataDir, 'jobinator.sqlite'), { readOnly: true });
  t.after(() => db.close());
  const logged = db.prepare('SELECT data FROM changes').all().map((r) => r.data).join('');
  assert.ok(!logged.includes(created.secret) && !logged.includes('secret_sealed'));
  assert.ok(!JSON.stringify(db.prepare('SELECT * FROM automation_hooks').all()).includes(created.secret));

  const { key } = await s.ok('POST', '/keys', { name: 'Agent' });
  const auth = { authorization: `Bearer ${key}` };
  const as = (method, url, payload) => s.call(method, `/api/v1/automation${url}`, payload, auth);
  assert.equal((await as('GET', '/hooks')).status, 200);
  for (const [method, url, payload] of [['POST', '/hooks', { name: 'x', url: URL_, events: ALL }],
    ['PATCH', `/hooks/${created.id}`, { active: false }], ['DELETE', `/hooks/${created.id}`], ['POST', `/hooks/${created.id}/test`], ['POST', '/run']]) {
    assert.equal((await as(method, url, payload)).status, 403, `${method} ${url}`);
  }
  for (const bad of [{ url: 'ftp://example.org' }, { url: 'https://user:pw@example.org' }, { url: 'nix' }, { events: [] }, { events: ['mail.sent'] }]) {
    const res = await s.call('POST', '/api/v1/automation/hooks', { name: 'x', url: URL_, events: ALL, ...bad });
    assert.equal(res.status, 400, JSON.stringify(bad));
  }
});

test('subscribed events arrive in order with small payloads and a valid signature; no backlog, no repeats', async (t) => {
  const s = await setup(t);
  const { company, app } = await application(s); // before the webhook exists
  const { secret } = await s.hook();
  const other = await s.ok('POST', '/automation/hooks', { name: 'nur Jobs', url: 'https://example.org/hook', events: ['job.found'] });
  await s.run();
  assert.equal(s.sent.length, 0);

  const second = await s.ok('POST', '/applications', { company_id: company.id });
  await s.ok('PATCH', `/applications/${app.id}`, { status: 'sent' });
  await s.ok('PATCH', `/applications/${app.id}`, { notes: 'geheimer Volltext' });
  await s.ok('POST', '/tasks', { title: 'keine Aufgabe für n8n' });
  const gone = await s.ok('POST', '/tasks', { title: 'abgesagt', kind: 'appointment', due_at: '2027-01-04T09:00' });
  await s.call('DELETE', `/api/v1/tasks/${gone.id}`);
  const meeting = await s.ok('POST', '/tasks', { application_id: app.id, title: 'Gespräch', kind: 'appointment', due_at: '2027-01-05T10:00' });
  await s.run();
  assert.deepEqual(s.sent.map((r) => [r.message.event, r.message.data]), [
    ['application.created', { id: second.id, company_id: company.id, job_id: null, status: 'new' }],
    ['application.status', { application_id: app.id, from: 'new', to: 'sent' }],
    ['appointment.saved', { id: meeting.id, application_id: app.id, due_at: '2027-01-05T10:00' }],
    ['application.status', { application_id: app.id, from: 'sent', to: 'interview' }], // the appointment moved it on
  ]);
  for (const request of s.sent) {
    assert.equal(request.url, URL_);
    assert.equal(request.method, 'POST');
    assert.equal(request.trustedOrigin, 'http://192.168.1.10:5678');
    assert.equal(request.headers['x-jobinator-event'], request.message.event);
    assert.equal(request.headers['x-jobinator-delivery'], String(request.message.id));
    assert.equal(request.headers['x-jobinator-signature'], `sha256=${createHmac('sha256', secret).update(request.body).digest('hex')}`);
  }
  await s.run();
  assert.equal(s.sent.length, 4);
  assert.ok(other.secret !== secret);
});

test('job.found and link.clicked are read from the other modules’ tables', async (t) => {
  const s = await setup(t);
  await s.hook();
  const db = new DatabaseSync(join(s.dataDir, 'jobinator.sqlite'));
  t.after(() => db.close());
  const { createStore } = await import('../server/db.js');
  const store = createStore(db);
  const find = store.insert('radar_finds', { title: 'Beratung', company_name: 'Muster Solar GmbH' });
  const visit = store.insert('links_visits', { link_id: 'l1', application_id: 'a1', at: '2027-01-05T10:00:00.000Z', place: 'Bonn' });
  await s.run();
  assert.deepEqual(s.sent.map((r) => r.message.data), [
    { id: find.id, title: 'Beratung', company_name: 'Muster Solar GmbH' },
    { id: visit.id, link_id: 'l1', application_id: 'a1', at: '2027-01-05T10:00:00.000Z' },
  ]);
});

test('a failing receiver keeps the pointer, pauses after ten failures and gets the event later', async (t) => {
  const s = await setup(t);
  const { id } = await s.hook();
  await application(s);
  s.receiver.status = 500;
  for (let i = 0; i < 12; i++) await s.run();
  assert.equal(s.sent.length, 10);
  assert.equal(new Set(s.sent.map((r) => r.message.id)).size, 1);
  let [hook] = await s.ok('GET', '/automation/hooks');
  assert.equal(hook.last_error, 'HTTP 500');
  assert.equal(hook.last_sent_at, null);

  s.receiver.status = 204;
  await s.ok('PATCH', `/automation/hooks/${id}`, { name: 'wieder da' }); // a change ends the pause
  await s.run();
  assert.equal(s.sent.length, 11);
  assert.equal(s.sent[10].message.id, s.sent[0].message.id);
  [hook] = await s.ok('GET', '/automation/hooks');
  assert.equal(hook.last_error, null);
  assert.ok(hook.last_sent_at);
});

test('switched off or module disabled: nothing is sent; ping and delete work', async (t) => {
  const s = await setup(t);
  const { id } = await s.hook();
  await s.ok('PATCH', `/automation/hooks/${id}`, { active: false });
  await application(s);
  await s.run();
  assert.equal(s.sent.length, 0);

  assert.deepEqual(await s.ok('POST', `/automation/hooks/${id}/test`), { ok: true, status: 200, error: null });
  assert.equal(s.sent[0].message.event, 'ping');

  await s.ok('PUT', '/modules/automation', { enabled: false });
  for (const [method, url] of [['GET', '/hooks'], ['POST', '/run']]) {
    assert.equal((await s.call(method, `/api/v1/automation${url}`)).status, 404);
  }
  await s.ok('PUT', '/modules/automation', { enabled: true });
  assert.equal((await s.call('DELETE', `/api/v1/automation/hooks/${id}`)).status, 204);
  assert.deepEqual(await s.ok('GET', '/automation/hooks'), []);
});

test('the n8n example is valid JSON without a secret', () => {
  const text = readFileSync(new URL('../docs/n8n/jobinator-beispiel.json', import.meta.url), 'utf8');
  const workflow = JSON.parse(text);
  const names = new Set(workflow.nodes.map((n) => n.name));
  for (const [from, { main }] of Object.entries(workflow.connections)) {
    for (const link of [from, ...main.flat().map((l) => l.node)]) assert.ok(names.has(link), link);
  }
  assert.ok(workflow.nodes.every((n) => !n.credentials));
  assert.doesNotMatch(text, /[0-9a-f]{32}|jbn_|Bearer /i);
  for (const [url] of text.matchAll(/https?:\/\/[^/"]+/g)) assert.equal(url, 'https://jobinator.example.org');
});

// The n8n Code nodes run as async functions; execute them with the real Jobinator signature.
test('the n8n signature check accepts a Jobinator request and rejects a changed one', async () => {
  const { nodes } = JSON.parse(readFileSync(new URL('../docs/n8n/jobinator-beispiel.json', import.meta.url), 'utf8'));
  const AsyncFunction = (async () => {}).constructor;
  const codeOf = (name) => nodes.find((n) => n.name === name).parameters.jsCode;
  const code = (name, json, raw) => new AsyncFunction('$input', codeOf(name))
    .call({ helpers: { getBinaryDataBuffer: async () => Buffer.from(raw) } }, { first: () => ({ json }) });
  const body = JSON.stringify({ id: 1, event: 'application.status', data: { to: 'sent', from: 'ready' }, at: 'jetzt – ü' });
  const hmac = createHmac('sha256', 'geheim').update(body).digest('hex');
  const [{ json }] = await code('Rohtext lesen', { headers: { 'x-jobinator-signature': `sha256=${hmac}` } }, body);
  const expected = createHmac('sha256', 'geheim').update(json.raw).digest('hex');
  assert.deepEqual((await code('Signatur pruefen', { ...json, expected }))[0].json, JSON.parse(body));
  await assert.rejects(code('Signatur pruefen', { ...json, expected: 'falsch' }), /Signatur/);
});
