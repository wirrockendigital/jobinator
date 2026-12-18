import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../server/db.js';
import { signedIn } from './helpers.js';

const PASSWORD = 'fiktives-nas-passwort';
const NAS = 'https://192.168.1.10:5001';
const CAL = `${NAS}/caldav/erika/`;
const reply = (status, body = '', headers = {}) => ({ status, headers, text: () => body });
const multistatus = (...entries) => reply(207, `<?xml version="1.0"?><D:multistatus xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">${entries.join('')}</D:multistatus>`);
const entry = (href, props) => `<D:response><D:href>${href}</D:href><D:propstat><D:prop>${props}</D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>`;
const collection = (href, name, type, components = '') => entry(href, `<D:resourcetype><D:collection/><${type}/></D:resourcetype><D:displayname>${name}</D:displayname>${components}`);
const comps = (...names) => `<C:supported-calendar-component-set>${names.map((n) => `<C:comp name="${n}"/>`).join('')}</C:supported-calendar-component-set>`;

/** A Synology-like stand-in: discovery answers, every call recorded. */
function nas() {
  const stub = { calls: [], status: 0 };
  stub.fetch = async (url, options) => {
    const { method, body = '' } = options;
    stub.calls.push({ url, method, body, options });
    if (stub.status) return reply(stub.status);
    if (method === 'PUT') return reply(201, '', { etag: '"1"' });
    if (method === 'DELETE') return reply(204);
    if (body.includes('current-user-principal')) return multistatus(entry('/', '<D:current-user-principal><D:href>/principals/erika/</D:href></D:current-user-principal>'));
    if (body.includes('<c:calendar-home-set/>')) return multistatus(entry('/principals/erika/', '<C:calendar-home-set><D:href>/caldav/erika/</D:href></C:calendar-home-set>'));
    if (body.includes('<a:addressbook-home-set/>')) return multistatus(entry('/principals/erika/', '<C:addressbook-home-set><D:href>/carddav/erika/</D:href></C:addressbook-home-set>'));
    if (url.includes('/carddav/')) return multistatus(collection('/carddav/erika/', 'Home', 'D:principal'), collection('/carddav/erika/jobs/', 'Jobinator &amp; Co', 'C:addressbook'));
    return multistatus(collection('/caldav/erika/', 'Home', 'D:principal'),
      collection('/caldav/erika/termine/', 'Termine', 'C:calendar', comps('VEVENT')),
      collection('/caldav/erika/aufgaben/', 'Aufgaben', 'C:calendar', comps('VTODO')));
  };
  return stub;
}

async function setup(t) {
  const stub = nas();
  const ctx = await signedIn(t, { fetch: stub.fetch });
  const post = async (url, body) => (await ctx.call('POST', `/api/v1/${url}`, body)).body;
  const dav = (method, url, payload, headers) => ctx.call(method, `/api/v1/dav${url}`, payload, headers);
  const writes = () => stub.calls.filter((c) => c.method === 'PUT' || c.method === 'DELETE');
  const sync = async () => { const from = writes().length; const res = await dav('POST', '/sync'); return { ...res, writes: writes().slice(from) }; };
  const connect = (extra) => dav('PUT', '/settings', { url: CAL, username: 'erika', password: PASSWORD,
    event_url: `${NAS}/caldav/erika/termine/`, task_url: `${NAS}/caldav/erika/aufgaben/`, task_vtodo: true, book_url: `${NAS}/carddav/erika/jobs/`, ...extra });
  return { ...ctx, stub, post, dav, writes, sync, connect };
}

test('connecting finds calendars and address books; the password stays secret', async (t) => {
  const { stub, dav, call, dataDir } = await setup(t);
  assert.equal((await dav('POST', '/connect', { kind: 'caldav' })).status, 409);
  const saved = (await dav('PUT', '/settings', { url: CAL.slice(0, -1), username: 'erika', password: PASSWORD })).body;
  assert.equal(saved.url, CAL);
  assert.equal(saved.card_default, `${NAS}/carddav/erika/`);
  assert.ok(!JSON.stringify(saved).includes(PASSWORD));
  assert.deepEqual((await dav('POST', '/connect', { kind: 'caldav' })).body, [
    { url: `${NAS}/caldav/erika/termine/`, name: 'Termine', events: true, todos: false },
    { url: `${NAS}/caldav/erika/aufgaben/`, name: 'Aufgaben', events: false, todos: true }]);
  assert.deepEqual((await dav('POST', '/connect', { kind: 'carddav' })).body, [{ url: `${NAS}/carddav/erika/jobs/`, name: 'Jobinator & Co' }]);
  for (const c of stub.calls) {
    assert.equal(c.options.trustedOrigin, NAS);
    assert.equal(c.options.headers.authorization, `Basic ${Buffer.from(`erika:${PASSWORD}`).toString('base64')}`);
  }
  // a collection on another server must not get the password
  assert.equal((await dav('PUT', '/settings', { event_url: 'https://example.net/cal/' })).status, 400);
  assert.equal((await dav('PUT', '/settings', { url: 'ftp://example.org/' })).status, 400);
  // an address book on another server never gets the NAS sign-in
  assert.equal((await dav('PUT', '/settings', { card_url: 'https://contacts.example.net/carddav/' })).status, 200);
  assert.equal((await dav('POST', '/connect', { kind: 'carddav' })).status, 409);
  assert.equal((await dav('PUT', '/settings', { card_url: '' })).status, 200);

  const db = openDb(dataDir);
  t.after(() => db.close());
  const log = JSON.stringify(db.prepare('SELECT * FROM changes').all());
  assert.ok(!log.includes(PASSWORD) && !log.includes('password_sealed'));

  const key = (await call('POST', '/api/v1/keys', { name: 'agent' })).body.key;
  for (const [method, url] of [['PUT', '/settings'], ['POST', '/connect'], ['POST', '/sync']]) {
    assert.equal((await dav(method, url, {}, { authorization: `Bearer ${key}` })).status, 403, url);
  }
  // a new server gets neither the old password nor the old choices
  const moved = (await dav('PUT', '/settings', { url: 'https://other.example.net/caldav/erika/' })).body;
  assert.deepEqual([moved.has_password, moved.event_url], [false, '']);
  // an empty address switches it off
  const off = (await dav('PUT', '/settings', { url: '' })).body;
  assert.deepEqual([off.url, off.has_password], ['', false]);
});

test('only differences are written; deleted records are deleted; files say what they should', async (t) => {
  const { post, call, sync, connect, stub, dataDir } = await setup(t);
  const company = await post('companies', { name: 'Muster Solar GmbH' });
  const application = await post('applications', { company_id: company.id, follow_up_at: '2027-01-11' });
  const meeting = await post('tasks', { title: 'Vorstellungsgespräch', kind: 'appointment', due_at: '2027-01-12T14:30', application_id: application.id });
  const task = await post('tasks', { title: 'Zeugnis anfordern', due_at: '2027-01-13' });
  const contact = await post('contacts', { company_id: company.id, name: 'Erika Beispiel', role: 'Leitung; Personal', email: 'erika@example.org', phone: '+49 30 1234',
    notes: `Zeile eins, mit Komma\nZeile zwei ${'ü'.repeat(60)}` });
  await call('PUT', `/api/v1/gespraeche/meetings/${meeting.id}`, { place: 'Raum 1, Hauptstr. 2', people: 'Frau Beispiel' });
  await call('PATCH', '/api/v1/settings', { app_url: 'https://jobs.example.org/' });
  await connect();

  const first = await sync();
  assert.equal(first.body.last_error, null);
  assert.ok(first.body.last_sync_at);
  const put = Object.fromEntries(first.writes.map((c) => [c.url.slice(NAS.length), c.body]));
  assert.deepEqual(Object.keys(put).sort(), [`/caldav/erika/aufgaben/${application.id}.ics`, `/caldav/erika/aufgaben/${task.id}.ics`,
    `/caldav/erika/termine/${meeting.id}.ics`, `/carddav/erika/jobs/${contact.id}.vcf`].sort());

  const event = put[`/caldav/erika/termine/${meeting.id}.ics`].replace(/\r\n /g, '');
  assert.ok(event.includes(`UID:${meeting.id}@jobinator`));
  assert.ok(event.includes('BEGIN:VTIMEZONE') && event.includes('DTSTART;TZID=Europe/Berlin:20270112T143000'));
  assert.ok(event.includes('TRIGGER:-P1D') && event.includes('TRIGGER:-PT1H'));
  assert.ok(event.includes('LOCATION:Raum 1\\, Hauptstr. 2'));
  assert.ok(event.includes(`https://jobs.example.org/#/application/${application.id}`) && event.includes('Frau Beispiel'));
  const todo = put[`/caldav/erika/aufgaben/${task.id}.ics`];
  assert.ok(todo.includes('BEGIN:VTODO') && todo.includes('DUE;VALUE=DATE:20270113'));
  assert.ok(todo.includes('TRIGGER;VALUE=DATE-TIME:20270113T070000Z'), 'at 8 o\'clock in Berlin');
  assert.ok(put[`/caldav/erika/aufgaben/${application.id}.ics`].includes('SUMMARY:Wiedervorlage: Muster Solar GmbH'));

  const card = put[`/carddav/erika/jobs/${contact.id}.vcf`];
  assert.ok(!/[^\r]\n/.test(card), 'CRLF only');
  assert.ok(card.split('\r\n').every((l) => Buffer.byteLength(l) <= 75), 'folded');
  const unfolded = card.replace(/\r\n /g, '');
  for (const line of ['VERSION:3.0', `UID:${contact.id}@jobinator`, 'FN:Erika Beispiel', 'N:Beispiel;Erika;;;', 'ORG:Muster Solar GmbH',
    'TITLE:Leitung\\; Personal', 'EMAIL;TYPE=INTERNET:erika@example.org', 'TEL:+49 30 1234', 'CATEGORIES:Jobinator']) {
    assert.ok(unfolded.includes(`\r\n${line}\r\n`), line);
  }
  assert.ok(unfolded.includes('NOTE:Zeile eins\\, mit Komma\\nZeile zwei'));

  assert.equal((await sync()).writes.length, 0, 'unchanged');

  await call('PATCH', `/api/v1/tasks/${task.id}`, { due_at: '2027-07-14' });
  const changed = await sync();
  assert.deepEqual(changed.writes.map((c) => c.method), ['PUT']);
  assert.ok(changed.writes[0].body.includes('20270714T060000Z'), 'summer time');

  await call('DELETE', `/api/v1/tasks/${task.id}`);
  await call('DELETE', `/api/v1/contacts/${contact.id}`);
  assert.deepEqual((await sync()).writes.map((c) => [c.method, c.url.split('/').pop()]).sort(),
    [['DELETE', `${contact.id}.vcf`], ['DELETE', `${task.id}.ics`]].sort());

  // switched off: deleted; a task done long ago too
  await call('PUT', '/api/v1/dav/settings', { send_followups: false });
  assert.deepEqual((await sync()).writes.map((c) => c.method), ['DELETE']);
  await call('PATCH', `/api/v1/tasks/${meeting.id}`, { done: true });
  assert.ok(!(await sync()).writes[0].body.includes('VALARM'));
  const db = openDb(dataDir);
  t.after(() => db.close());
  db.prepare("UPDATE tasks SET updated_at = '2000-01-01T00:00:00.000Z' WHERE id = ?").run(meeting.id);
  assert.deepEqual((await sync()).writes.map((c) => c.method), ['DELETE']);
  assert.equal(stub.status, 0);
});

test('a calendar without VTODO gets whole-day events; 401 is reported; a paired device does nothing', async (t) => {
  const { post, sync, connect, stub, dataDir } = await setup(t);
  const task = await post('tasks', { title: 'Nachfragen', due_at: '2027-01-13T10:00' });
  await connect({ task_vtodo: false });
  stub.status = 401;
  const refused = await sync();
  assert.equal(refused.body.last_error, 'davAuth');
  assert.equal(refused.body.last_sync_at, null);
  stub.status = 0;
  const ok = await sync();
  assert.equal(ok.body.last_error, null);
  const [{ body, url }] = ok.writes;
  assert.ok(url.endsWith(`/aufgaben/${task.id}.ics`));
  assert.ok(body.includes('BEGIN:VEVENT') && body.includes('DTSTART;VALUE=DATE:20270113') && !body.includes('VTODO') && !body.includes('DURATION'));

  const db = openDb(dataDir);
  t.after(() => db.close());
  db.prepare("INSERT INTO meta VALUES ('abgleich', '{}')").run();
  await post('tasks', { title: 'Noch eine', due_at: '2027-02-01' });
  const calls = stub.calls.length;
  await sync();
  assert.equal(stub.calls.length, calls);
});
