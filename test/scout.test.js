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
  routes(app, { store, bus, modules: [{ id }], fetch: async (url) => response(url, '', 404), search: { search: async () => [] },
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
          /^\[out:json\]\[timeout:25\];\(nwr\["office"="it"\]\(around:12000,50.72,7.12\)\[name\];nwr\["craft"\].*out tags center 300;$/);
        return response(url, osmCalls++ ? '{"elements":[]}' : fixture('overpass.json'));
      }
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

  for (const found of [2, 2, 1, 0]) {
    const run = await call('POST', path + '/run');
    assert.equal(run.status, 200);
    assert.deepEqual(run.body, { found, last_error: 'scoutSearchFailed' });
  }
  assert.deepEqual(queries.slice(0, 2), [['Fehler Bonn', { count: 10 }], ['Software Bonn', { count: 10 }]]);
  assert.equal(assessments.length, 5);
  assert.equal(redirectAllowed, false);
  assert.deepEqual(assessments.map(({ data }) => data.company.name), ['Listenfirma', 'second.example.com', 'Muster Solar GmbH', 'Vorbild Werkstatt', 'Muster Web AG']);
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
  assert.equal(items.find((item) => item.name === 'Muster Web AG').origin, 'web');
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
  try {
    assert.equal((await call('POST', path + '/run')).status, 409);
    assert.equal((await call('POST', other + '/run')).status, 409);
    assert.equal((await call('DELETE', path)).status, 409);
  } finally { release.resolve(); }
  assert.deepEqual((await ongoing).body, { found: 1, last_error: 'scoutRatingFailed' });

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
