import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { start, signedIn } from './helpers.js';
import { today } from '../server/records.js';
import { since } from '../server/modules/verwaltung/report.js';

const changes = (dataDir, id) => {
  const db = new DatabaseSync(`${dataDir}/jobinator.sqlite`);
  const rows = db.prepare('SELECT op, data, device, at FROM changes WHERE entity_id = ? ORDER BY seq').all(id);
  db.close();
  return rows.map((r) => ({ ...r, data: JSON.parse(r.data) }));
};
const application = async (call, extra) => {
  const company = (await call('POST', '/api/v1/companies', { name: 'Musterwerk GmbH' })).body;
  const res = await call('POST', '/api/v1/applications', { company_id: company.id, ...extra });
  return { company, app: res.body };
};

test('CRUD writes insert, update and delete to the change log', async (t) => {
  const { dataDir, call } = await signedIn(t);
  const samples = { companies: { name: 'Musterwerk GmbH' } };
  const company = (await call('POST', '/api/v1/companies', samples.companies)).body;
  const app = (await call('POST', '/api/v1/applications', { company_id: company.id })).body;
  Object.assign(samples, {
    contacts: { company_id: company.id, name: 'Erika Musterfrau' },
    jobs: { company_id: company.id, title: 'Support' },
    applications: { company_id: company.id },
    events: { application_id: app.id, text: 'Notiz' },
    tasks: { title: 'Anrufen', application_id: app.id },
    documents: { name: 'Lebenslauf.pdf' },
  });
  for (const [table, data] of Object.entries(samples)) {
    const made = await call('POST', `/api/v1/${table}`, data);
    assert.equal(made.status, 201, table);
    const { id, created_at, updated_at } = made.body;
    assert.match(id, /^[0-9a-f-]{36}$/);
    assert.ok(created_at && updated_at);
    const field = table === 'events' ? 'text' : table === 'jobs' ? 'title' : ['companies', 'contacts', 'tasks', 'documents'].includes(table) ? (table === 'tasks' ? 'title' : 'name') : 'notes';
    assert.equal((await call('PATCH', `/api/v1/${table}/${id}`, { [field]: 'Geändert' })).body[field], 'Geändert', table);
    assert.ok((await call('GET', `/api/v1/${table}`)).body.some((r) => r.id === id));
    assert.equal((await call('DELETE', `/api/v1/${table}/${id}`)).status, 204, table);
    assert.equal((await call('GET', `/api/v1/${table}/${id}`)).status, 404);
    const log = changes(dataDir, id);
    assert.deepEqual(log.map((c) => c.op), ['insert', 'update', 'delete'], table);
    assert.deepEqual(log[1].data, { [field]: 'Geändert' });
    assert.ok(log[0].device && log[0].at);
  }
});

test('input is validated and references are checked', async (t) => {
  const { call } = await signedIn(t);
  const { company, app } = await application(call);
  const other = (await call('POST', '/api/v1/companies', { name: 'Demo Digital KG' })).body;
  const job = (await call('POST', '/api/v1/jobs', { company_id: other.id, title: 'x' })).body;
  for (const bad of [{ status: 'nonsense' }, { follow_up_at: 'morgen' }, { job_id: job.id }, { company_id: 'missing' }, { import_key: 'x' }]) {
    assert.equal((await call('PATCH', `/api/v1/applications/${app.id}`, bad)).status, 400, JSON.stringify(bad));
  }
  assert.equal((await call('POST', '/api/v1/companies', {})).status, 400);
  assert.equal((await call('DELETE', `/api/v1/companies/${company.id}`)).status, 409, 'still in use');
});

test('a status change writes a history event, Wiedervorlage can be set and cleared', async (t) => {
  const { call } = await signedIn(t);
  const { app } = await application(call);
  const changed = await call('PATCH', `/api/v1/applications/${app.id}`, { status: 'sent' });
  assert.match(changed.body.applied_at, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(changed.body.follow_up_at, today(7), 'sent without a follow-up date: a week from now');
  const events = (await call('GET', `/api/v1/events?application_id=${app.id}`)).body;
  assert.deepEqual(events.map((e) => [e.type, e.from_status, e.to_status]), [['status', null, 'new'], ['status', 'new', 'sent']]);

  assert.equal((await call('PATCH', `/api/v1/applications/${app.id}`, { follow_up_at: '2000-01-02' })).body.follow_up_at, '2000-01-02');
  assert.equal((await call('GET', '/api/v1/verwaltung/today')).body.followups.length, 1);
  assert.equal((await call('GET', '/api/v1/verwaltung/calendar?from=2000-01-01&to=2000-01-31')).body.length, 1);
  assert.equal((await call('GET', '/api/v1/verwaltung/evidence')).body.length, 1);
  const sums = (await call('GET', '/api/v1/verwaltung/stats')).body;
  assert.deepEqual([sums.total, sums.by_status, sums.sent, sums.answered], [1, { sent: 1 }, 1, 0]);
  assert.equal((await call('PATCH', `/api/v1/applications/${app.id}`, { follow_up_at: null })).body.follow_up_at, null);
  assert.equal((await call('GET', '/api/v1/verwaltung/followups')).body.length, 0);
});

test('status, import, settings and modules land in the change log', async (t) => {
  const { app, cookies, call, dataDir } = await signedIn(t);
  const { app: made } = await application(call);
  await call('PATCH', `/api/v1/applications/${made.id}`, { status: 'sent', follow_up_at: '2000-01-02' });
  await call('PATCH', '/api/v1/settings', { language: 'en' });
  await call('PUT', '/api/v1/modules/verwaltung', { enabled: false });
  await call('PUT', '/api/v1/modules/verwaltung', { enabled: true });
  await app.inject({
    method: 'POST', url: '/api/v1/verwaltung/import', cookies,
    payload: readFileSync(new URL('./fixtures/bewerbungen.xlsx', import.meta.url)),
    headers: { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
  });
  assert.deepEqual(changes(dataDir, made.id).map((c) => c.data.status).filter(Boolean), ['new', 'sent']);
  assert.ok(changes(dataDir, made.id).some((c) => c.data.follow_up_at === '2000-01-02'));
  const db = new DatabaseSync(`${dataDir}/jobinator.sqlite`);
  const count = (entity) => db.prepare('SELECT count(*) AS n FROM changes WHERE entity = ?').get(entity).n;
  const settings = db.prepare("SELECT data FROM changes WHERE entity = 'settings'").all().map((r) => r.data).join(' ');
  const logged = count('applications');
  db.close();
  assert.match(settings, /"en"/);
  assert.match(settings, /verwaltung/);
  assert.ok(logged >= 6, 'imported applications are logged');
});

test('a disabled module answers 404', async (t) => {
  const { call } = await signedIn(t);
  assert.deepEqual((await call('GET', '/api/v1/modules')).body.find((m) => m.id === 'verwaltung'), { id: 'verwaltung', enabled: true });
  await call('PUT', '/api/v1/modules/verwaltung', { enabled: false });
  assert.equal((await call('GET', '/api/v1/verwaltung/today')).status, 404);
  assert.equal((await call('GET', '/api/v1/applications')).status, 200);
  await call('PUT', '/api/v1/modules/verwaltung', { enabled: true });
  assert.equal((await call('GET', '/api/v1/verwaltung/today')).status, 200);
});

test('the OpenAPI document lists the application routes and the send route', async (t) => {
  const { call } = await signedIn(t);
  const { paths } = (await call('GET', '/api/openapi.json')).body;
  const keys = Object.keys(paths);
  assert.ok(keys.some((k) => /^\/api\/v1\/applications\/?$/.test(k)));
  assert.ok(paths['/api/v1/applications/{id}'].patch);
  assert.ok(paths['/api/v1/postfach/applications/{id}/send'].post);
  assert.equal(paths['/api/v1/applications/{id}/send'], undefined);
  for (const k of ['/api/v1/settings', '/api/v1/modules/{id}', '/api/v1/verwaltung/import']) assert.ok(paths[k], k);
});

test('importing the fictional spreadsheet twice adds nothing twice', async (t) => {
  const { app, cookies, call } = await signedIn(t);
  const payload = readFileSync(new URL('./fixtures/bewerbungen.xlsx', import.meta.url));
  const upload = async () => (await app.inject({
    method: 'POST', url: '/api/v1/verwaltung/import', cookies, payload,
    headers: { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
  })).json();
  assert.deepEqual(await upload(), { created: 4, duplicates: 0, skipped: [9], dateUnclear: 0 });
  assert.deepEqual(await upload(), { created: 0, duplicates: 4, skipped: [9], dateUnclear: 0 });
  const recent = (await call('GET', '/api/v1/verwaltung/today')).body.recent;
  assert.equal(recent.length, 1);
  assert.equal(recent[0].type, 'import');
  assert.equal(recent[0].imported_count, 4);

  const apps = (await call('GET', '/api/v1/applications')).body;
  assert.deepEqual(apps.map((a) => [a.company_name, a.status, a.applied_at, a.source]), [
    ['Musterwerk GmbH', 'rejected', '2026-01-05', 'Internet'],
    ['Beispiel Logistik AG', 'sent', '2026-02-01', 'Initiativ'],
    ['Musterwerk GmbH', 'new', null, 'Zeitung'],
    ['Demo Digital KG', 'new', null, null],
  ]);
  assert.equal(apps[0].job_title, 'Automatisierung');
  assert.match(apps[0].notes, /Stelle schon vergeben/);
  assert.match(apps[0].notes, /Bewerbung: online/);
  assert.match(apps[0].notes, /Spalte 14: Extra ohne Kopf/);
  assert.match(apps[1].notes, /Stand: offen/);
  assert.match(apps[1].notes, /1\. Termin: telefonisch Ende März/);
  assert.match(apps[3].notes, /Stand: liegt beim Chef/);
  assert.equal((await call('GET', '/api/v1/companies')).body.length, 3);
  assert.equal((await call('GET', '/api/v1/contacts')).body.length, 2);
  assert.deepEqual((await call('GET', '/api/v1/tasks')).body.map((x) => [x.kind, x.due_at]), [['appointment', '2026-01-20']]);

  const bad = await app.inject({ method: 'POST', url: '/api/v1/verwaltung/import', cookies, payload: Buffer.from('nope'), headers: { 'content-type': 'application/octet-stream' } });
  assert.equal(bad.statusCode, 400);
});

test('files: upload, read back, list by kind, soft delete; never without login', async (t) => {
  const { app, cookies, call } = await signedIn(t);
  const up = await app.inject({ method: 'POST', url: '/api/v1/files?name=Zeugnis%20Muster.pdf&kind=attachment', cookies, payload: Buffer.from('%PDF-1.4 fiktiv'), headers: { 'content-type': 'application/pdf' } });
  assert.equal(up.statusCode, 201);
  const { id, size, mime } = up.json();
  assert.deepEqual([size, mime], [15, 'application/pdf']);
  const got = await app.inject({ url: `/api/v1/files/${id}`, cookies });
  assert.equal(got.body, '%PDF-1.4 fiktiv');
  assert.equal(got.headers['content-type'], 'application/pdf');
  assert.equal((await app.inject(`/api/v1/files/${id}`)).statusCode, 401);
  assert.equal((await call('GET', '/api/v1/files?kind=attachment')).body.length, 1);
  assert.equal((await call('DELETE', `/api/v1/files/${id}`)).status, 204);
  assert.equal((await app.inject({ url: `/api/v1/files/${id}`, cookies })).statusCode, 404);
});

test('files: HTML is only a download, photos and signatures cannot come in through the generic upload', async (t) => {
  const { app, cookies } = await signedIn(t);
  const up = (url, type) => app.inject({ method: 'POST', url, cookies, payload: Buffer.from('<script>alert(1)</script>'), headers: { 'content-type': type } });
  const html = (await up('/api/v1/files?name=x.html', 'text/html')).json();
  const got = await app.inject({ url: `/api/v1/files/${html.id}`, cookies });
  assert.equal(got.headers['content-type'], 'application/octet-stream');
  assert.match(got.headers['content-disposition'], /^attachment/);
  for (const kind of ['photo', 'signature', 'mail']) assert.equal((await up(`/api/v1/files?name=x.jpg&kind=${kind}`, 'image/jpeg')).statusCode, 400, kind);
});

test('a dead job_profile_id does not block a status change', async (t) => {
  const { dataDir, call } = await signedIn(t);
  const { app } = await application(call);
  const db = new DatabaseSync(`${dataDir}/jobinator.sqlite`);
  db.prepare('UPDATE applications SET job_profile_id = ? WHERE id = ?').run('gone', app.id);
  db.close();
  assert.equal((await call('PATCH', `/api/v1/applications/${app.id}`, { status: 'interesting' })).status, 200);
  assert.equal((await call('PATCH', `/api/v1/applications/${app.id}`, { job_profile_id: 'gone' })).status, 400); // a new bad link is still refused
});

test('reports count from the status history and the evidence list comes as a PDF', async (t) => {
  const { app, cookies, call } = await signedIn(t);
  const { company } = await application(call);
  const make = async (status, extra) => {
    const a = (await call('POST', '/api/v1/applications', { company_id: company.id, ...extra })).body;
    for (const s of status) await call('PATCH', `/api/v1/applications/${a.id}`, { status: s });
    return a;
  };
  await make(['sent', 'interview', 'rejected'], { source: 'Portal' }); // rejected after an interview: still a conversation, and an answer
  await make(['sent'], { source: 'Portal' });
  await make(['sent', 'interview', 'accepted']);
  await make([]); // only created
  const s = (await call('GET', '/api/v1/verwaltung/stats?range=30')).body;
  assert.deepEqual([s.total, s.sent, s.answered, s.interviews, s.accepted], [5, 3, 2, 2, 1]); // 5 = four made here and the one from application()
  assert.deepEqual(s.by_source.find((x) => x.name === 'Portal'), { id: 'Portal', name: 'Portal', total: 2, answered: 1 });
  assert.equal((await call('GET', '/api/v1/verwaltung/stats?range=week')).status, 400);
  assert.equal((await call('GET', '/api/v1/verwaltung/evidence?range=30')).body.length, 3);
  const pdf = await app.inject({ method: 'GET', url: '/api/v1/verwaltung/evidence.pdf?range=30', cookies });
  assert.equal(pdf.statusCode, 200);
  assert.equal(pdf.headers['content-type'], 'application/pdf');
  assert.equal(pdf.rawPayload.subarray(0, 5).toString(), '%PDF-');
});

test('a deadline and its place show in the calendar', async (t) => {
  const { call } = await signedIn(t);
  await call('POST', '/api/v1/tasks', { title: 'Zeugnis nachreichen', kind: 'deadline', due_at: '2030-05-03', location: 'per Mail', notes: 'bis 12 Uhr' });
  const [entry] = (await call('GET', '/api/v1/verwaltung/calendar?from=2030-05-01&to=2030-05-31')).body;
  assert.deepEqual([entry.type, entry.location, entry.notes], ['deadline', 'per Mail', 'bis 12 Uhr']);
});

test('report periods include 30 days and clamp three months to the last day', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2025, 4, 31, 12) });
  assert.equal(since('30'), '2025-05-02');
  assert.equal(since('3m'), '2025-02-28');
  t.mock.timers.setTime(new Date(2024, 4, 31, 12).getTime());
  assert.equal(since('3m'), '2024-02-29');
});
