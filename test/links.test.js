import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../server/db.js';
import { signedIn } from './helpers.js';

const KEY = 'fiktiver-shlink-schluessel';
const BASE = 'http://192.168.1.10:8080';
const PHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const DESKTOP = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
const reply = (body, status = 200) => ({ status, headers: {}, text: () => JSON.stringify(body) });
const visit = (date, extra) => ({ date, userAgent: PHONE, referer: '', potentialBot: false,
  visitLocation: { countryName: 'Deutschland', cityName: 'Bonn' }, ...extra });

/** A Shlink stand-in: visit pages newest first, every call recorded. */
function shlink() {
  const stub = { calls: [], pages: [], status: 200 };
  stub.fetch = async (url, options) => {
    stub.calls.push({ url: new URL(url), options });
    if (stub.status !== 200) return reply({ detail: KEY }, stub.status);
    if (options.method === 'POST') return reply({ shortUrl: 'https://s.example.org/abc12', shortCode: 'abc12', domain: null });
    const page = Number(new URL(url).searchParams.get('page') ?? 1);
    return reply({ visits: { data: stub.pages[page - 1] ?? [], pagination: { currentPage: page, pagesCount: stub.pages.length } } });
  };
  return stub;
}

async function setup(t) {
  const stub = shlink();
  const ctx = await signedIn(t, { fetch: stub.fetch });
  const company = (await ctx.call('POST', '/api/v1/companies', { name: 'Muster Solar GmbH' })).body;
  const application = (await ctx.call('POST', '/api/v1/applications', { company_id: company.id })).body;
  const api = (method, url, payload, headers) => ctx.call(method, `/api/v1/links${url}`, payload, headers);
  const connect = () => api('PUT', '/settings', { url: `${BASE}/`, key: KEY });
  const create = (extra) => api('POST', '/links', { application_id: application.id, target_url: 'https://example.com/cv', label: 'Lebenslauf', ...extra });
  return { ...ctx, stub, application, api, connect, create };
}

test('settings and links: the key stays secret, humans only, Shlink is called as documented', async (t) => {
  const { stub, api, connect, create, call, dataDir } = await setup(t);
  assert.equal((await create()).status, 409);
  const saved = await connect();
  assert.deepEqual(saved.body, { url: BASE, domain: '', has_key: true, last_poll_at: null, last_error: null });
  assert.equal((await api('PUT', '/settings', { url: BASE, domain: 's.example.org' })).body.has_key, true); // key kept
  assert.equal((await api('PUT', '/settings', { url: 'ftp://example.org' })).status, 400);
  assert.ok(!JSON.stringify((await api('GET', '/settings')).body).includes(KEY));
  const db = openDb(dataDir);
  t.after(() => db.close());
  assert.ok(!JSON.stringify(db.prepare('SELECT * FROM changes').all()).includes(KEY));
  assert.ok(!db.prepare("SELECT data FROM changes WHERE entity = 'links_shlink'").all().some((c) => c.data.includes('secret_sealed')));

  const key = (await call('POST', '/api/v1/keys', { name: 'agent' })).body.key;
  const agent = { authorization: `Bearer ${key}` };
  for (const [method, url] of [['PUT', '/settings'], ['POST', '/settings/test'], ['POST', '/poll'], ['DELETE', '/links/x']]) {
    assert.equal((await api(method, url, method === 'PUT' ? { url: BASE } : undefined, agent)).status, 403, url);
  }
  assert.equal((await create({ target_url: 'javascript:alert(1)' })).status, 400);

  const created = await create();
  assert.equal(created.status, 201);
  assert.equal(created.body.short_url, 'https://s.example.org/abc12');
  const { url, options } = stub.calls.at(-1);
  assert.equal(url.href, `${BASE}/rest/v3/short-urls`);
  assert.equal(options.headers['x-api-key'], KEY);
  assert.equal(options.trustedOrigin, BASE);
  assert.throws(() => options.checkUrl('https://example.net/'));
  assert.deepEqual(JSON.parse(options.body), { longUrl: 'https://example.com/cv', tags: ['jobinator'], crawlable: false,
    domain: 's.example.org', title: 'Lebenslauf' });
  assert.equal((await api('PATCH', `/links/${created.body.id}`, { label: 'CV' }, agent)).body.label, 'CV');

  assert.deepEqual((await api('POST', '/settings/test')).body, { ok: true });
  stub.status = 401;
  assert.deepEqual((await api('POST', '/settings/test')).body, { ok: false, error: 'HTTP 401' });

  const calls = stub.calls.length;
  assert.equal((await api('DELETE', `/links/${created.body.id}`)).status, 200);
  assert.equal(stub.calls.length, calls); // Shlink keeps the link
  assert.deepEqual((await api('GET', '/links')).body, []);

  // a new address must not receive the old key
  assert.equal((await api('PUT', '/settings', { url: 'https://other.example.net' })).body.has_key, false);

  await call('PUT', '/api/v1/modules/links', { enabled: false });
  assert.equal((await api('GET', '/links')).status, 404);
});

test('polling stores clicks once, without bots, and writes the history; errors never name the key', async (t) => {
  const { stub, api, connect, create, call, application, dataDir } = await setup(t);
  await connect();
  const link = (await create()).body;
  stub.pages = [
    [visit('2026-12-17T10:00:00+01:00', { userAgent: DESKTOP, visitLocation: null }), visit('2026-12-17T09:30:00+01:00', { potentialBot: true })],
    [visit('2026-12-17T09:00:00+01:00')],
  ];
  const first = await api('POST', '/poll');
  assert.equal(first.body.added, 2);
  assert.ok(first.body.last_poll_at);
  const query = stub.calls.at(-1).url.searchParams;
  assert.equal(query.get('excludeBots'), 'true');
  assert.equal(query.get('startDate'), link.created_at);
  assert.equal(query.get('page'), '2');

  assert.equal((await api('POST', '/poll')).body.added, 0);
  assert.equal(stub.calls.at(-1).url.searchParams.get('startDate'), '2026-12-17T09:00:00.000Z');
  // Shlink may add the place later: still the same click
  stub.pages = [[visit('2026-12-17T10:00:00+01:00', { userAgent: DESKTOP })]];
  assert.equal((await api('POST', '/poll')).body.added, 0);
  const [row] = (await api('GET', `/links?application_id=${application.id}`)).body;
  assert.equal(row.visits, 2);
  assert.equal(row.last_visit_at, '2026-12-17T09:00:00.000Z');
  const visits = (await api('GET', `/links/${link.id}/visits`)).body;
  assert.deepEqual(visits.map((v) => [v.place, v.browser, v.device]), [['', 'Chrome', 'Computer'], ['Bonn, Deutschland', 'Safari', 'Handy']]);
  assert.ok(!JSON.stringify(visits).includes('Mozilla'));
  const events = (await call('GET', `/api/v1/events?application_id=${application.id}`)).body.filter((e) => e.type === 'link_click');
  assert.deepEqual(events.map((e) => e.text).sort(), ['Lebenslauf · Bonn, Deutschland · Safari, Handy', 'Lebenslauf · Chrome, Computer']);

  stub.status = 500;
  const failed = await api('POST', '/poll');
  assert.equal(failed.body.last_error, 'HTTP 500');
  assert.equal(failed.body.last_poll_at !== null, true);
  assert.ok(!JSON.stringify(failed.body).includes(KEY));
  stub.status = 404; // a link deleted in Shlink is skipped, not an error
  assert.equal((await api('POST', '/poll')).body.last_error, null);
  stub.status = 200;
  assert.equal((await api('POST', '/poll')).body.last_error, null);
  const db = openDb(dataDir);
  t.after(() => db.close());
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM changes WHERE entity = 'links_shlink'").get().n, 1); // polls stay out of the change log
});
