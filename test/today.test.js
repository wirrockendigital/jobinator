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
