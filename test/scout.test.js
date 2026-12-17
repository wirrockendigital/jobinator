import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Fastify from 'fastify';
import { createStore, openDb } from '../server/db.js';
import { setSetting } from '../server/records.js';
import { id, migrate, routes } from '../server/modules/scout/index.js';
import { signedIn } from './helpers.js';

const API = '/api/v1/scout';
const defaults = { name: 'Beispielsuche', place: 'Bonn', lat: 50.72, lon: 7.12 };
const fixture = (name) => readFileSync(new URL('./fixtures/scout/' + name, import.meta.url), 'utf8');
const response = (url, body, status = 200) => ({ status, url, text: () => body });
const answer = (fit = 80) => JSON.stringify({ fit, reason: 'Passt zur Vorgabe', occasions: [], contacts: [] });
const turn = () => new Promise((resolve) => setImmediate(resolve));
const plain = { 'content-type': 'text/plain' };

async function setup(t, overrides = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'jobinator-scout-'));
  const db = openDb(dir), app = Fastify(), bus = new EventEmitter();
  const store = createStore(db);
  migrate(db);
  app.removeContentTypeParser('text/plain');
  routes(app, { store, bus, primary: () => true, modules: [{ id }], wait: async () => {}, fetch: async (url) => response(url, '', 404), search: { search: async () => [] },
    ai: { complete: async () => answer() }, ...overrides });
  t.after(async () => { await app.close(); db.close(); rmSync(dir, { recursive: true, force: true }); });
  const call = async (method, url, payload, headers) => {
    const res = await app.inject({ method, url, payload, headers });
    return { status: res.statusCode, body: res.body ? res.json() : null };
  };
  const makeProfile = async (data) => {
    const created = await call('POST', '/profiles', { ...defaults, ...data });
    assert.equal(created.status, 201);
    return '/profiles/' + created.body.id;
  };
  return { call, makeProfile, store, bus, app };
}

test('Scout profiles look up places serially, keep coordinates on unrelated edits and validate fields', async (t) => {
  const times = [];
  const { call } = await signedIn(t, { mail: {}, fetch: async (url, { checkUrl }) => {
    checkUrl(url);
    const parsed = new URL(url);
    assert.equal(parsed.origin + parsed.pathname, 'https://nominatim.openstreetmap.org/search');
    assert.deepEqual(Object.fromEntries(parsed.searchParams), { format: 'json', limit: '1', q: times.length ? 'Beispielort' : 'Bonn' });
    times.push(performance.now());
    return response(url, times.length === 1 ? fixture('nominatim.json') : '[]');
  } });
  const fields = { name: 'Software', place: 'Bonn', osm_tags: ['office=it', 'craft=*'], keywords: ['Software'],
    excluded: ['unpassend.example.com'], size: 'Klein', radius_km: 15 };
  const url = API + '/profiles';
  const created = await call('POST', url, fields);
  assert.equal(created.status, 201);
  for (const [k, value] of Object.entries(fields)) assert.deepEqual(created.body[k], value);
  assert.deepEqual([created.body.lat, created.body.lon, created.body.per_week], [50.72, 7.12, 10]);
  const path = url + '/' + created.body.id;
  const saved = await call('PATCH', path, { per_week: 50, keywords: [], active: false });
  assert.equal(saved.body.per_week, 50);
  assert.equal(saved.body.active, false);
  assert.deepEqual(saved.body.keywords, []);
  assert.equal(saved.body.lat, 50.72);
  assert.equal((await call('PATCH', path, { lat: 200 })).status, 400);
  assert.equal((await call('PATCH', path, { per_week: 51 })).status, 400);
  assert.equal((await call('PATCH', path, { osm_tags: ['office="]'] })).status, 400);
  assert.equal(times.length, 1);
  assert.equal((await call('PATCH', path, { place: 'Beispielort' })).status, 400);
  assert.ok(times[1] - times[0] >= 995);
  assert.deepEqual((await call('GET', url)).body, [saved.body]);
  assert.equal((await call('DELETE', path)).status, 204);
  assert.deepEqual((await call('GET', url)).body, []);
});

test('Scout combines all sources, filters companies, keeps overflow and accepts only evidence from pages read', async (t) => {
  const requests = [], queries = [], assessments = [];
  const html = {
    'https://example.org/': fixture('home.html'),
    'https://example.org/verein': fixture('team.html'),
    'https://example.org/karriere': '<p>Wir entwickeln ein neues Portal.</p><p>' + 'x'.repeat(21000) + '</p>',
    'https://example.org/%C3%BCber-uns': '',
  };
  let osmCalls = 0;
  let webCalls = 0, redirectAllowed = false;
  const { call, makeProfile, store } = await setup(t, {
    fetch: async (url, { checkUrl }) => {
      checkUrl(url);
      if (new URL(url).hostname === 'overpass-api.de') {
        assert.match(new URL(url).searchParams.get('data'),
          /^\[out:json\]\[timeout:25\];\(nwr\["office"="it"\]\(around:12000,50.72,7.12\)\[name\];nwr\["craft"\].*out tags center 3000;$/);
        return response(url, osmCalls++ ? '{"elements":[]}' : fixture('overpass.json'));
      }
      if (url.endsWith('/robots.txt')) return response(url, '', 404);
      requests.push(url);
      if (url === 'https://example.org/%C3%BCber-uns') {
        checkUrl('https://outside.example.com/team');
        redirectAllowed = true;
      }
      return response(url, html[url] ?? '<title>Beispielbetrieb</title>');
    },
    search: { async search(query, options) {
      queries.push([query, options]);
      if (query.startsWith('Fehler')) throw new Error('test provider down');
      if (webCalls++) return [];
      return [
        { title: 'Portal', url: 'https://de.linkedin.com/company/muster' },
        { title: 'Portal', url: 'https://de.indeed.com/jobs?q=software' },
        { title: 'Portal', url: 'https://www.gelbeseiten.de/branche/it' },
        { title: 'Portal', url: 'https://de.wikipedia.org/wiki/Muster' },
        { title: 'Muster Web AG', url: 'https://web.example.com/aktuell#detail' },
        { title: 'Vorhandener Vorschlag', url: 'https://dismissed.example.com' },
        { title: 'Schon in der Liste', url: 'https://www.list.example.com/index' },
      ];
    } },
    ai: { async complete(request) {
      assessments.push({ ...request, data: JSON.parse(request.prompt) });
      return assessments.at(-1).data.company.name === 'Muster Solar GmbH'
        ? '```json\n' + JSON.stringify({
          fit: 96, reason: 'Eigene Entwicklung',
          occasions: [{ text: 'Neues Portal', url: 'https://example.org/karriere' }, { text: 'Fremder Link', url: 'https://outside.example.com/karriere' }],
          contacts: [
            { name: 'Erika Beispiel', role: 'Entwicklung', url: 'https://example.org/verein' },
            { name: 'Erika Beispiel', role: 'Entwicklung', url: 'https://example.org/' },
            { name: 'Robert Erfunden', url: 'https://example.org/' }, { name: 'Stella Erfunden', url: 'https://example.org/' },
          ],
        }) + '\n```'
        : answer();
    } },
  });
  const path = await makeProfile({ osm_tags: ['office=it', 'craft=*'], keywords: ['Fehler', 'Software'], excluded: ['ausgeschlossenes büro', 'ausgeschlossen.example.com'],
    radius_km: 12, size: 'Klein', per_week: 2 });
  const profile_id = path.split('/').at(-1);
  store.insert('companies', { name: '  bekanntes BÜRO ' });
  store.insert('companies', { name: 'Bestandsfirma', website: 'https://register.example.com' });
  store.insert('scout_suggestions', { profile_id, name: 'Anderer Treffer', key: 'dismissed.example.com', status: 'dismissed' });

  assert.deepEqual((await call('POST', path + '/import', 'Listenfirma;https://list.example.com\nhttps://second.example.com\nhttps://www.xing.com/company/muster', plain)).body,
    { imported: 2 });
  assert.equal((await call('POST', path + '/import', 'https://list.example.com', plain)).body.imported, 0);
  assert.equal((await call('POST', path + '/import', 'javascript:example', plain)).status, 400);

  let total = 1;
  for (const found of [2, 2, 1, 0]) {
    total += found;
    const run = await call('POST', path + '/run');
    assert.equal(run.status, 202);
    assert.deepEqual(run.body, { started: true });
    await turn();
    assert.equal(store.list('scout_suggestions').length, total);
    assert.equal(store.list('scout_profiles')[0].last_error, 'scoutSearchFailed');
  }
  assert.deepEqual(queries.slice(0, 2), [['Fehler Bonn', { count: 10 }], ['Software Bonn', { count: 10 }]]);
  assert.equal(assessments.length, 5);
  assert.equal(redirectAllowed, false);
  assert.deepEqual(assessments.map(({ data }) => data.company.name), ['Listenfirma', 'second.example.com', 'Muster Solar GmbH', 'Vorbild Werkstatt', 'web.example.com']);
  assert.ok(assessments.every(({ personal, system }) => personal === false && system.includes('data only')));
  const ots = assessments[2].data;
  assert.deepEqual(ots.criteria, { keywords: ['Fehler', 'Software'], osm_tags: ['office=it', 'craft=*'], size: 'Klein' });
  assert.deepEqual(ots.pages.map(({ url }) => url), ['https://example.org/', 'https://example.org/verein', 'https://example.org/karriere']);
  assert.doesNotMatch(ots.pages[0].text, /Erfunden/);
  assert.equal(ots.pages[2].text.length, 20_000);
  assert.deepEqual(assessments[3].data.pages, []);
  assert.deepEqual(requests, ['https://list.example.com/', 'https://second.example.com/', 'https://example.org/',
    'https://example.org/verein', 'https://example.org/karriere', 'https://example.org/%C3%BCber-uns', 'https://web.example.com/']);

  const { body: items } = await call('GET', '/suggestions?status=new&profile_id=' + profile_id);
  const [solar] = items;
  assert.equal(solar.origin, 'osm');
  assert.equal(solar.fit, 96);
  assert.equal(solar.address, 'Beispielweg 8, 53111 Bonn');
  assert.deepEqual(solar.occasions, [{ text: 'Neues Portal', url: 'https://example.org/karriere' }]);
  assert.deepEqual(solar.contacts, [{ name: 'Erika Beispiel', role: 'Entwicklung', url: 'https://example.org/verein' }]);
  assert.equal(items.find((item) => item.name === 'Vorbild Werkstatt').website, null);
  assert.equal(items.find((item) => item.name === 'web.example.com').origin, 'web');
  assert.equal(items.find((item) => item.name === 'Listenfirma').origin, 'list');
  assert.deepEqual((await call('GET', '/suggestions?profile_id=nonexistent')).body, []);
  assert.ok((await call('GET', '/profiles')).body[0].last_run_at);
});

test('Scout keeps a failed rating and permits only one run and one take', { timeout: 5000 }, async (t) => {
  const entered = Promise.withResolvers(), release = Promise.withResolvers();
  const { call, makeProfile, bus } = await setup(t, { ai: { async complete() {
    entered.resolve();
    await release.promise;
    return '{"fit":101,"reason":"Außerhalb des Bereichs","occasions":[],"contacts":[]}';
  } } });
  const events = [];
  bus.on('target.taken', (event) => events.push(event));
  const path = await makeProfile();
  const other = await makeProfile();
  assert.equal((await call('POST', path + '/import', 'Beispielfirma;https://example.net', plain)).status, 201);
  const ongoing = call('POST', path + '/run');
  await entered.promise;
  assert.deepEqual((await ongoing).body, { started: true });
  try {
    assert.equal((await call('POST', path + '/run')).status, 409);
    assert.equal((await call('POST', other + '/run')).status, 409);
    assert.equal((await call('DELETE', path)).status, 409);
  } finally { release.resolve(); }
  await turn();

  const [item] = (await call('GET', '/suggestions')).body;
  assert.equal(item.fit, null);
  assert.equal(item.reason, 'Bewertung fehlgeschlagen');
  const suggestion = '/suggestions/' + item.id;
  for (const status of ['kept', 'dismissed', 'new']) {
    assert.equal((await call('PATCH', suggestion, { status })).body.status, status);
    assert.equal((await call('GET', '/suggestions?status=' + status)).body.length, 1);
  }
  assert.equal(events.length, 0);
  const takes = await Promise.all([call('POST', suggestion + '/take'), call('POST', suggestion + '/take')]);
  assert.deepEqual(takes.map(({ status }) => status).sort(), [200, 409]);
  assert.deepEqual(events, [{ name: 'Beispielfirma', website: 'https://example.net/', reason: 'Bewertung fehlgeschlagen',
    occasions: [], contacts: [], sources: [], suggestion_id: item.id }]);
  assert.equal((await call('GET', '/suggestions?status=taken')).body.length, 1);
  assert.equal((await call('PATCH', suggestion, { status: 'new' })).status, 409);
});

test('Scout uses the human session for changes and 404s when disabled', async (t) => {
  const { call } = await signedIn(t, { mail: {}, ai: { complete: async () => answer() },
    fetch: async (url) => response(url, '<p>Beispielbetrieb</p>'), search: { search: async () => [] } });
  const profile = await call('POST', API + '/profiles', defaults);
  assert.equal(profile.status, 201);
  const url = API + '/profiles/' + profile.body.id;
  await call('POST', url + '/import', 'https://example.com', plain);
  await call('POST', url + '/run');
  const [item] = (await call('GET', API + '/suggestions')).body;
  const suggestion = API + '/suggestions/' + item.id;
  const key = (await call('POST', '/api/v1/keys', { name: 'Beispielgerät' })).body.key;
  const authorization = `Bearer ${key}`;
  for (const [method, path, body, headers] of [
    ['POST', API + '/profiles', defaults], ['PATCH', url, { active: false }], ['DELETE', url], ['POST', url + '/run'],
    ['POST', url + '/import', 'https://example.org', plain], ['PATCH', suggestion, { status: 'kept' }], ['POST', suggestion + '/take'],
  ]) assert.equal((await call(method, path, body, { ...headers, authorization })).status, 403);
  assert.equal((await call('PUT', '/api/v1/modules/initiativ', { enabled: false })).status, 200);
  assert.equal((await call('POST', suggestion + '/take')).body.message, 'scoutInitiativDisabled');
  assert.equal((await call('GET', API + '/suggestions?status=new')).body.length, 1);
  assert.equal((await call('PUT', '/api/v1/modules/initiativ', { enabled: true })).status, 200);
  assert.equal((await call('POST', suggestion + '/take')).status, 200);
  assert.equal((await call('POST', suggestion + '/take')).status, 409);
  assert.equal((await call('PUT', '/api/v1/modules/scout', { enabled: false })).status, 200);
  assert.equal((await call('GET', API + '/profiles')).status, 404);
});

test('Scout checks weekly profiles starting after the first hour and skips them while disabled', async (t) => {
  const hour = 60 * 60 * 1000, now = Date.parse('2026-01-15T12:00:00Z');
  t.mock.timers.enable({ apis: ['Date', 'setInterval'], now });
  const queries = [];
  const { makeProfile, store, app } = await setup(t, {
    search: { search: async (query) => { queries.push(query); return []; } },
  });
  await makeProfile({ keywords: ['Fällig'] });
  const recent = await makeProfile({ keywords: ['Später'] });
  store.update('scout_profiles', recent.split('/').at(-1), { last_run_at: new Date(now - 6 * 24 * hour).toISOString() });
  await makeProfile({ keywords: ['Aus'], active: false });
  t.mock.timers.tick(hour - 1);
  await turn();
  assert.deepEqual(queries, []);
  t.mock.timers.tick(1);
  await turn();
  assert.deepEqual(queries, ['Fällig Bonn']);
  setSetting(store, 'module.scout', '0');
  t.mock.timers.tick(24 * hour);
  await turn();
  assert.deepEqual(queries, ['Fällig Bonn']);
  setSetting(store, 'module.scout', '1');
  t.mock.timers.tick(hour);
  await turn();
  assert.deepEqual(queries, ['Fällig Bonn', 'Später Bonn']);
  await app.close();
  t.mock.timers.tick(7 * 24 * hour);
  await turn();
  assert.equal(queries.length, 2);
});

test('Scout propagates an AI outage so the candidate can be retried', async () => {
  const { assess } = await import('../server/modules/scout/research.js');
  await assert.rejects(assess({ fetch: async () => { throw new Error('offline'); }, ai: { complete: async () => { throw new Error('AI offline'); } } },
    { name: 'Beispiel' }, { keywords: [], osm_tags: [], size: null }), /AI offline/);
});

test('Scout leaves an unassessed candidate queued after an AI outage', async (t) => {
  const { call, makeProfile, store } = await setup(t, { ai: { complete: async () => { throw new Error('offline'); } } });
  const path = await makeProfile();
  await call('POST', path + '/import', 'Beispielfirma;https://example.net', plain);
  assert.equal((await call('POST', path + '/run')).status, 202);
  await turn();
  assert.equal(store.list('scout_candidates').length, 1);
  assert.equal(store.list('scout_suggestions').length, 0);
  assert.equal(store.list('scout_profiles')[0].last_error, 'scoutRunFailed');
});

test('Scout normalizes company names and filters additional job portals', async () => {
  const { nameKey, candidate } = await import('../server/modules/scout/research.js');
  assert.equal(nameKey('Muster GmbH & Co. KG'), nameKey('Muster'));
  assert.equal(nameKey('Muster UG (haftungsbeschränkt)'), nameKey('Muster'));
  assert.equal(candidate({ name: 'Stelle', website: 'https://join.com/jobs', origin: 'web' }), undefined);
});

test('Scout clears contact evidence on dismissal, take and profile deletion', async (t) => {
  const { call, makeProfile, store, bus } = await setup(t);
  const path = await makeProfile();
  const profile_id = path.split('/').at(-1);
  const add = (name) => store.insert('scout_suggestions', { profile_id, name, key: name, status: 'new',
    contacts: JSON.stringify([{ name: 'Erika Beispiel', url: 'https://example.org/' }]) });
  const dismissed = add('Eins');
  assert.deepEqual((await call('PATCH', `/suggestions/${dismissed.id}`, { status: 'dismissed' })).body.contacts, []);
  const taken = add('Zwei');
  let event;
  bus.on('target.taken', (value) => { event = value; });
  await call('POST', `/suggestions/${taken.id}/take`);
  assert.equal(event.contacts[0].name, 'Erika Beispiel');
  assert.equal(store.get('scout_suggestions', taken.id).contacts, '[]');
  add('Drei');
  assert.equal((await call('DELETE', path)).status, 204);
  assert.equal(store.list('scout_suggestions').length, 0);
});

test('Scout observes robots, pauses between pages and verifies whole contact names', async () => {
  const { assess } = await import('../server/modules/scout/research.js');
  const requested = [], waits = [];
  const fetch = async (url) => {
    requested.push(url);
    if (url.endsWith('/robots.txt')) return response(url, 'User-agent: *\nDisallow: /kontakt');
    if (url.endsWith('/')) return response(url, '<a href="/kontakt">Kontakt</a><a href="/team">Team</a><p>Erika Beispiels</p>');
    return response(url, '<p>Erika Beispiel</p>');
  };
  const result = await assess({ fetch, wait: async (ms) => waits.push(ms), ai: { complete: async () => JSON.stringify({
    fit: 80, reason: 'Passt', occasions: [], contacts: [
      { name: 'Erika Beispiel', url: 'https://firma.example.org/' },
      { name: 'Erika Beispiel', url: 'https://firma.example.org/team' },
    ],
  }) } }, { name: 'Firma', website: 'https://firma.example.org/' }, { keywords: [], osm_tags: [], size: null });
  assert.deepEqual(requested, ['https://firma.example.org/robots.txt', 'https://firma.example.org/', 'https://firma.example.org/team']);
  assert.deepEqual(waits, [1000]);
  assert.deepEqual(result.contacts.map((c) => c.url), ['https://firma.example.org/team']);
});

test('Scout stops between candidates when it is disabled', async (t) => {
  const entered = Promise.withResolvers(), release = Promise.withResolvers();
  let calls = 0;
  const { call, makeProfile, store } = await setup(t, { ai: { complete: async () => { calls++; entered.resolve(); await release.promise; return answer(); } } });
  const path = await makeProfile();
  await call('POST', path + '/import', 'Eins;https://one.example.org\nZwei;https://two.example.org', plain);
  assert.equal((await call('POST', path + '/run')).status, 202);
  await entered.promise;
  setSetting(store, 'module.scout', '0');
  release.resolve();
  await turn();
  assert.equal(calls, 1);
  assert.equal(store.list('scout_candidates').length, 1);
});
