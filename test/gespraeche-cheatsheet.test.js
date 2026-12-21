import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { signedIn } from './helpers.js';

async function setup(t, { appUrl = 'https://jobs.example.org' } = {}) {
  const ctx = await signedIn(t, { ai: { async complete() { return '## Firma\nText'; } } });
  const { call } = ctx;
  const post = async (url, body) => (await call('POST', `/api/v1/${url}`, body)).body;
  if (appUrl) await call('PATCH', '/api/v1/settings', { app_url: appUrl });
  const company = await post('companies', { name: 'Muster Solar GmbH' });
  const job = await post('jobs', { company_id: company.id, title: 'Monteur' });
  const application = await post('applications', { company_id: company.id, job_id: job.id });
  const meeting = (due_at) => post('tasks', { application_id: application.id, title: 'Gespräch', kind: 'appointment', due_at });
  const sheet = (id) => call('GET', `/api/v1/gespraeche/meetings/${id}/cheatsheet`);
  const share = (id, headers) => call('POST', `/api/v1/gespraeche/meetings/${id}/share`, undefined, headers);
  const page = (url) => ctx.app.inject({ url: new URL(url).pathname }); // no cookie: it is public
  return { ...ctx, company, meeting, sheet, share, page };
}
const at = (ms) => new Date(ms).toISOString().slice(0, 16);

test('cheatsheet: stored data only; only accepted facts of known topics', async (t) => {
  const { call, meeting, sheet, company, dataDir } = await setup(t);
  const m = await meeting('2099-03-01T10:00');
  await call('PUT', `/api/v1/gespraeche/meetings/${m.id}`, { mode: 'video', people: 'Frau Muster', notes: 'Notiz', prep: '## Fragen\n- eins' });
  const first = (await sheet(m.id)).body;
  assert.deepEqual([first.meeting.mode, first.meeting.people, first.job, first.notes, first.facts], ['video', 'Frau Muster', { title: 'Monteur', company: 'Muster Solar GmbH' }, 'Notiz', []]);
  assert.match(first.prep, /Fragen/);

  const db = new DatabaseSync(path.join(dataDir, 'jobinator.sqlite'));
  // the recherche module (10a) creates the table; with no facts the sheet above had none
  const add = db.prepare("INSERT INTO recherche_facts (id, created_at, updated_at, company_id, topic, text, source_url, source_kind, fetched_at, confidence, status) VALUES (?, ?, ?, ?, ?, ?, ?, 'web', ?, 'high', ?)");
  ['accepted', 'accepted', 'accepted', 'accepted', 'suggested', 'rejected'].forEach((status, n) => add.run(`f${n}`, `2026-01-0${n + 1}`, `2026-01-0${n + 1}`, company.id, 'culture', `Fakt ${n}`, 'https://example.com/q', `2026-01-0${n + 1}`, status));
  add.run('x', '2026-01-01', '2026-01-01', company.id, 'unknown_topic', 'Fremd', null, '2026-01-01', 'accepted');
  db.close();
  assert.deepEqual((await sheet(m.id)).body.facts.map((f) => f.text), ['Fakt 0', 'Fakt 1', 'Fakt 2']);
  assert.equal((await sheet('nope')).status, 404);
});

test('share: link works, expires, revoked, replaced; needs app_url and a person, not an API key', async (t) => {
  const { call, clock, meeting, share, page } = await setup(t);
  const m = await meeting(at(Date.now() + 3600e3));
  const a = (await share(m.id)).body;
  assert.match(a.url, /^https:\/\/jobs\.example\.org\/api\/v1\/gespraeche\/s\/[\w-]{43}$/);
  assert.match(a.qr, /^data:image\/png/);
  const open = await page(a.url);
  assert.equal(open.statusCode, 200);
  assert.deepEqual([open.headers['content-security-policy'], open.headers['cache-control'], open.headers['x-robots-tag'], open.headers['referrer-policy']],
    ["default-src 'none'; style-src 'unsafe-inline'", 'no-store', 'noindex', 'no-referrer']);

  const b = (await share(m.id)).body; // a new link replaces the old one
  assert.equal((await page(a.url)).statusCode, 404);
  assert.equal((await page(b.url)).statusCode, 200);
  assert.equal((await call('DELETE', `/api/v1/gespraeche/meetings/${m.id}/share`)).status, 204);
  assert.equal((await page(b.url)).statusCode, 404);

  const c = (await share(m.id)).body;
  clock.ms += 4 * 3600e3; // past appointment + 2 h
  assert.equal((await page(c.url)).statusCode, 404);
  assert.equal((await page(c.url.replace(/.$/, 'x'))).statusCode, 404);

  const key = (await call('POST', '/api/v1/keys', { name: 'agent' })).body.key;
  assert.equal((await share(m.id, { authorization: `Bearer ${key}` })).status, 403);
});

test('share: without app_url 409; a bare date lasts 4 hours', async (t) => {
  const none = await setup(t, { appUrl: '' });
  const refused = await none.share((await none.meeting('2099-01-01')).id);
  assert.deepEqual([refused.status, refused.body.message], [409, 'app_url_missing']);
  const { clock, meeting, share, page } = await setup(t);
  const link = (await share((await meeting('2099-01-01')).id)).body;
  assert.equal((await page(link.url)).statusCode, 200);
  clock.ms += 3.9 * 3600e3;
  assert.equal((await page(link.url)).statusCode, 200);
  clock.ms += 0.2 * 3600e3;
  assert.equal((await page(link.url)).statusCode, 404);
});

test('public page escapes notes and preparation; the share table is not synced', async (t) => {
  const { call, meeting, share, page } = await setup(t);
  const m = await meeting(at(Date.now() + 3600e3));
  await call('PUT', `/api/v1/gespraeche/meetings/${m.id}`, { notes: '<script>alert(1)</script>', prep: '## <img src=x onerror=alert(2)>\n"quote" & <b>' });
  const html = (await page((await share(m.id)).body.url)).body;
  assert.ok(!/<script|<img|<b>/.test(html.replace(/<b>[^<]*<\/b>/g, '')));
  assert.match(html, /&#60;script&#62;/);
  assert.match(html, /&#60;img src=x onerror=alert\(2\)&#62;/);
  const text = (await import('node:fs')).readFileSync(new URL('../server/modules/abgleich/index.js', import.meta.url), 'utf8');
  assert.match(text, /OWN_TABLES = new Set\(\[[^\]]*'gespraeche_shares'/);
});

test('cheatsheet: carries the salary and start wishes when they are stored', async (t) => {
  const { call, meeting, sheet } = await setup(t);
  const m = await meeting('2099-03-01T10:00');
  assert.deepEqual(Object.values((await sheet(m.id)).body.wishes).filter(Boolean), []);
  await call('PUT', '/api/v1/radar/wishes', { salary_target: 54000, available_from: '2027-03-01', text: 'privat' });
  const { wishes } = (await sheet(m.id)).body;
  assert.deepEqual(wishes, { salary_target: 54000, available_from: '2027-03-01', notice_period: '' });
});
