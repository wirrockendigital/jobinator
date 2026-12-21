import { test } from 'node:test';
import assert from 'node:assert/strict';
import { signedIn } from './helpers.js';
import { today } from '../server/records.js';

const daysAgo = (n) => new Date(Date.now() - n * 86400000).toLocaleDateString('sv');

test('today: only rows with something to do, disabled modules left out; appointments move the status forward', async (t) => {
  const { call } = await signedIn(t);
  const post = async (table, body) => (await call('POST', `/api/v1/${table}`, body)).body;
  const get = async () => (await call('GET', '/api/v1/verwaltung/today')).body;
  const rows = async () => Object.fromEntries((await get()).rows.map((r) => [r.key, r.count]));

  let data = await get();
  assert.deepEqual(data.rows, []);
  assert.deepEqual(data.setup.map((s) => [s.key, s.done]), [['profile', false], ['mail', false], ['first', false]]);

  const company = await post('companies', { name: 'Muster Solar GmbH' });
  const application = (extra) => post('applications', { company_id: company.id, ...extra });
  await application({ status: 'ready', follow_up_at: daysAgo(1) }); // not sent: nothing to follow up
  await application({ status: 'sent', applied_at: daysAgo(20) }); // silent for 14 days
  await application({ status: 'sent', applied_at: daysAgo(20), follow_up_at: '2099-01-01' }); // postponed
  await application({ status: 'rejected', follow_up_at: daysAgo(1) });
  const working = await application({ status: 'in_progress' });
  await post('tasks', { application_id: working.id, title: 'Anrufen', due_at: today() });
  await post('tasks', { title: 'erledigt', due_at: today(), done: true });
  assert.deepEqual(await rows(), { ready: 1, drafts: 1, due: 1, followup: 1 });

  await post('tasks', { application_id: working.id, title: 'Gespräch', kind: 'appointment', due_at: `${daysAgo(-3)}T10:00` });
  assert.equal((await call('GET', `/api/v1/applications/${working.id}`)).body.status, 'interview');
  assert.equal((await rows()).meetings, 1);
  await call('PUT', '/api/v1/modules/gespraeche', { enabled: false });
  assert.equal((await rows()).meetings, undefined);

  for (const status of ['offer', 'accepted', 'discarded']) {
    const { id } = await application({ status });
    await post('tasks', { application_id: id, title: 'Gespräch', kind: 'appointment', due_at: '2099-01-01T10:00' });
    assert.equal((await call('GET', `/api/v1/applications/${id}`)).body.status, status);
  }
  data = await get();
  assert.equal(data.by_status.sent, 2);
  assert.equal(data.recent.filter((e) => e.application_id === working.id).length, 1);
  assert.ok(data.recent.find((e) => e.application_id === working.id).entries >= 2);
});

test('today: "how did it go" for past interviews without an outcome, and the order of rows', async (t) => {
  const { call } = await signedIn(t);
  const post = async (table, body) => (await call('POST', `/api/v1/${table}`, body)).body;
  const get = async () => (await call('GET', '/api/v1/verwaltung/today')).body;
  const company = await post('companies', { name: 'Muster Solar GmbH' });
  const application = (extra) => post('applications', { company_id: company.id, ...extra });
  const talk = (a, extra) => post('tasks', { application_id: a.id, title: 'Gespräch', kind: 'appointment', ...extra });

  const open = await application({ status: 'in_progress' });
  const noted = await application({ status: 'in_progress' });
  const offered = await application({ status: 'in_progress' });
  const later = await application({ status: 'in_progress' });
  await talk(open, { due_at: `${daysAgo(2)}T10:00` }); // no outcome yet
  await talk(noted, { due_at: `${daysAgo(2)}T10:00`, notes: 'lief gut' });
  await talk(offered, { due_at: `${daysAgo(2)}T10:00` });
  await call('PATCH', `/api/v1/applications/${offered.id}`, { status: 'offer' });
  await talk(later, { due_at: '2099-01-01T10:00' });
  await application({ status: 'ready' });
  let rows = (await get()).rows;
  assert.deepEqual(rows.find((r) => r.key === 'review').items.map((i) => i.id), [open.id]);
  assert.deepEqual(rows.map((r) => r.key), ['ready', 'review']); // "ready" outranks "how did it go"

  await post('tasks', { application_id: open.id, title: 'Gespräch', kind: 'appointment', due_at: `${today()}T23:59` }); // tonight
  rows = (await get()).rows;
  assert.equal(rows[0].key, 'meetings'); // an interview today comes first
  await talk(noted, { due_at: `${today()}T00:00` }); // earlier today: over, so no longer "prepare"
  rows = (await get()).rows;
  assert.equal(rows.find((r) => r.key === 'meetings').items.some((i) => i.id === noted.id), false);
  assert.ok(rows.find((r) => r.key === 'review').items.some((i) => i.id === noted.id));
  const done = await call('PATCH', `/api/v1/tasks/${(await call('GET', '/api/v1/tasks')).body.find((x) => x.application_id === open.id && x.due_at.startsWith(daysAgo(2))).id}`, { done: true });
  assert.equal(done.status, 200);
  assert.equal((await get()).rows.find((r) => r.key === 'review').items.some((i) => i.id === open.id), false); // ticked off: recorded
});

test('today: a recorded result clears the reminder and due deadlines appear', async (t) => {
  const { call } = await signedIn(t);
  const company = (await call('POST', '/api/v1/companies', { name: 'Beispiel' })).body;
  const application = (await call('POST', '/api/v1/applications', { company_id: company.id })).body;
  const meeting = (await call('POST', '/api/v1/tasks', { application_id: application.id, title: 'Gespräch', kind: 'appointment', due_at: daysAgo(2) })).body;
  await call('POST', '/api/v1/tasks', { title: 'Frist', kind: 'deadline', due_at: today() });
  await call('POST', '/api/v1/tasks', { title: 'Später', kind: 'deadline', due_at: today(1) });
  const rows = async () => (await call('GET', '/api/v1/verwaltung/today')).body.rows;
  assert.equal((await rows()).find((r) => r.key === 'review').count, 1);
  assert.equal((await rows()).find((r) => r.key === 'due').count, 1);
  assert.equal((await call('PUT', `/api/v1/gespraeche/meetings/${meeting.id}`, { result: 'Gut gelaufen' })).status, 200);
  assert.equal((await rows()).some((r) => r.key === 'review'), false);
});
