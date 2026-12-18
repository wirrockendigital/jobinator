import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Fastify from 'fastify';
import { createStore, openDb } from '../server/db.js';
import { detect, siteJobs, baJobs } from '../server/modules/quellen/feeds.js';
import { alert } from '../server/modules/quellen/alerts.js';
import { migrate, routes } from '../server/modules/quellen/index.js';
import { signedIn } from './helpers.js';

const response = (body, status = 200) => ({ status, text: () => typeof body === 'string' ? body : JSON.stringify(body) });
const greenhouse = 'https://boards.greenhouse.io/muster';
const listing = (...ids) => ({ jobs: ids.map((id) => ({ id, title: 'Beratung' })) });
const failAi = { complete: async () => assert.fail('Unexpected AI fallback') };

async function sources(t, fetch, ai = failAi) {
  const dir = mkdtempSync(join(tmpdir(), 'jobinator-quellen-'));
  const db = openDb(dir);
  migrate(db);
  const store = createStore(db), bus = new EventEmitter(), app = Fastify();
  const events = [];
  for (const name of ['job.found', 'job.removed']) bus.on(name, (job) => events.push([name, job.source_ref]));
  routes(app, { store, bus, fetch, ai, primary: () => true });
  t.after(async () => { await app.close(); db.close(); rmSync(dir, { recursive: true }); });
  const call = (method, url, payload) => app.inject({ method, url, payload });
  const create = async (type, payload) => {
    const reply = await call('POST', `/${type}`, payload);
    assert.equal(reply.statusCode, 201, reply.body);
    return reply.json();
  };
  const run = (type, row) => call('POST', `/${type}/${row.id}/run`);
  return { app, store, bus, events, call, create, run };
}

test('career URL detection uses exact ATS hosts and rejects job portals', () => {
  for (const [url, kind, token] of [
    ['https://muster.jobs.personio.com', 'personio', 'muster'], ['https://muster.jobs.personio.de', 'personio', 'muster'],
    [greenhouse, 'greenhouse', 'muster'], ['https://job-boards.greenhouse.io/muster', 'greenhouse', 'muster'],
    ['https://jobs.lever.co/muster/42', 'lever', 'muster'], ['https://jobs.smartrecruiters.com/muster', 'smartrecruiters', 'muster'],
    ['https://muster.recruitee.com', 'recruitee', 'muster'], ['https://example.org/careers', 'jsonld', 'example.org'],
    ['https://jobs.lever.co.example.org/muster', 'jsonld', 'jobs.lever.co.example.org'],
  ]) assert.deepEqual(detect(url), { kind, token });
  for (const url of ['https://www.linkedin.com./jobs', 'https://www.stepstone.de', 'https://www.xing.com/jobs', 'https://de.indeed.com',
    'https://indeed.co.uk/jobs', 'https://user:pass@example.org', 'ftp://example.org']) assert.throws(() => detect(url), /sourceInvalidUrl/);
});

test('all supported career feeds use the correct endpoint and normalize fields', async () => {
  const samples = {
    personio: ['https://muster.jobs.personio.de/xml', '<positions><position><id>42</id><name>Beratung</name><office>Bonn</office><subcompany>Muster Solar GmbH</subcompany><jobDescriptions><jobDescription><name>Aufgaben</name><value><![CDATA[<p>A &amp; B</p>]]></value></jobDescription></jobDescriptions></position></positions>', { company_name: 'Muster Solar GmbH', description: 'A & B', url: 'https://muster.jobs.personio.com/job/42' }],
    greenhouse: ['https://boards-api.greenhouse.io/v1/boards/muster/jobs?content=true', { jobs: [{ id: 42, title: 'Beratung', location: { name: 'Bonn' }, absolute_url: 'https://example.org/42', content: '&lt;p&gt;A &amp;amp; B&lt;/p&gt;' }] }, { description: 'A & B', url: 'https://example.org/42' }],
    lever: ['https://api.lever.co/v0/postings/muster?mode=json', [{ id: '42', text: 'Beratung', categories: { location: 'Bonn' }, hostedUrl: 'https://example.org/42', workplaceType: 'hybrid', descriptionPlain: 'A & B' }], { remote: 'hybrid', description: 'A & B', url: 'https://example.org/42' }],
    smartrecruiters: ['https://api.smartrecruiters.com/v1/companies/muster/postings', { content: [{ id: '42', name: 'Beratung', location: { city: 'Bonn', remote: true }, releasedDate: '2026-01-03' }] }, { remote: 'remote', posted_at: '2026-01-03', url: 'https://jobs.smartrecruiters.com/muster/42' }],
    recruitee: ['https://muster.recruitee.com/api/offers/', { offers: [{ id: 42, title: 'Beratung', location: 'Bonn', description: '<p>A &amp; B</p>', careers_url: 'https://example.org/42' }] }, { description: 'A & B', url: 'https://example.org/42' }],
    jsonld: ['https://example.org/careers', '<script type="application/ld+json">{"@type":"Organization"}</script><script type=application/ld+json>[{"@graph":[{"@type":["JobPosting"],"identifier":{"value":42},"title":"Beratung","url":"/42","description":"<p>A &amp; B</p>","jobLocation":[{"address":{"addressLocality":"Bonn"}}],"hiringOrganization":{"name":"Muster Solar GmbH"}}]}]</script>', { company_name: 'Muster Solar GmbH', description: 'A & B', url: 'https://example.org/42' }],
  };
  for (const [kind, [endpoint, body, expected]] of Object.entries(samples)) {
    const fetch = async (url) => {
      if (url.endsWith('/robots.txt')) return response('', 404); // none: everything allowed
      assert.equal(url, endpoint); return response(body);
    };
    const url = kind === 'personio' ? 'https://muster.jobs.personio.com' : 'https://example.org/careers';
    const jobs = await siteJobs({ fetch }, { kind, token: 'muster', url });
    assert.equal(jobs.length, 1);
    assert.equal(jobs[0].title, 'Beratung');
    assert.equal(jobs[0].location, 'Bonn');
    assert.equal(jobs[0].source_ref, `${kind}:muster:42`);
    for (const [key, value] of Object.entries(expected)) assert.equal(jobs[0][key], value, `${kind} ${key}`);
  }
});

test('truncated XML, malformed JSON-LD and partial HTTP responses fail closed', async () => {
  for (const [url, body] of [
    ['https://muster.jobs.personio.de/', '<positions><position><id>42</id><name>Beratung</name></positions>'],
    ['https://example.org/careers', '<script type="application/ld+json">{"@graph":[]}</script><script type="application/ld+json">{'],
    ['https://example.org/careers', '<script type="application/ld+json">{"@type":"Organization"}</script>'],
  ]) await assert.rejects(siteJobs({ fetch: async () => response(body) }, { ...detect(url), url }));
  await assert.rejects(siteJobs({ fetch: async () => response(listing(), 206) }, { ...detect(greenhouse), url: greenhouse }), /206/);
});

test('SmartRecruiters reads pages in order and rejects missing or repeated records', async () => {
  const url = 'https://jobs.smartrecruiters.com/muster';
  const site = { ...detect(url), url };
  const endpoint = 'https://api.smartrecruiters.com/v1/companies/muster/postings';
  const mock = (second) => async (target) => {
    assert.ok([endpoint, `${endpoint}?offset=1`].includes(target));
    return response({ totalFound: 2, content: target === endpoint ? [{ id: '1', name: 'Beispiel A' }] : second });
  };
  const jobs = await siteJobs({ fetch: mock([{ id: '2', name: 'Beispiel B' }]) }, site);
  assert.deepEqual(jobs.map((job) => job.title), ['Beispiel A', 'Beispiel B']);
  await assert.rejects(siteJobs({ fetch: mock([]) }, site), /sourceIncompleteListing/);
  await assert.rejects(siteJobs({ fetch: mock([{ id: '1', name: 'Beispiel A' }]) }, site), /sourceIncompleteListing/);
});

test('BA uses one page with the public API key and maps the search and job fields', async () => {
  let calls = 0;
  const [job] = await baJobs({ fetch: async (target, options) => {
    calls++;
    const url = new URL(target);
    assert.equal(url.origin + url.pathname, 'https://rest.arbeitsagentur.de/jobboerse/jobsuche-service/pc/v6/jobs');
    assert.deepEqual(Object.fromEntries(url.searchParams), { was: 'IT', wo: 'Bonn', umkreis: '25', size: '50', page: '1', veroeffentlichtseit: '7' });
    assert.equal(options.headers['X-API-Key'], 'jobboerse-jobsuche');
    assert.throws(() => options.checkUrl('https://example.org'), /sourceInvalidUrl/);
    return response({ stellenangebote: [{ refnr: '123', titel: 'Beratung', arbeitgeber: 'Muster Solar GmbH', arbeitsort: { plz: '53111', ort: 'Bonn' }, aktuelleVeroeffentlichungsdatum: '2026-01-04' }] });
  } }, { was: 'IT', wo: 'Bonn', umkreis: 25 });
  assert.equal(calls, 1);
  assert.deepEqual(job, { source: 'ba', source_ref: 'ba:123', title: 'Beratung', company_name: 'Muster Solar GmbH',
    location: '53111 Bonn', posted_at: '2026-01-04', url: 'https://www.arbeitsagentur.de/jobsuche/jobdetail/123' });
});

test('portal alerts use fixture titles, company and place, and remove tracking', async () => {
  const expected = {
    linkedin: ['linkedin:123', 'Beratung & Planung', 'https://www.linkedin.com/jobs/view/123'],
    indeed: ['indeed:abc', 'Beratung', 'https://de.indeed.com/viewjob?jk=abc'],
    stepstone: ['stepstone:123', 'Beratung', 'https://www.stepstone.de/stellenangebote--berater-123-inline.html'],
    xing: ['xing:123', 'Beratung', 'https://www.xing.com/jobs/berater-123'],
  };
  for (const [portal, [source_ref, title, url]] of Object.entries(expected)) {
    const jobs = [], bus = new EventEmitter();
    let claimed;
    bus.on('job.found', (job) => jobs.push(job));
    await alert({ bus, ai: failAi }, { mail: { from_addr: `alerts@${portal}.${portal === 'stepstone' ? 'de' : 'com'}` },
      raw: readFileSync(new URL(`./fixtures/quellen/${portal}.eml`, import.meta.url)), claim: (name) => { claimed = name; } });
    assert.equal(claimed, 'alert');
    assert.equal(jobs.length, portal === 'linkedin' ? 2 : 1);
    assert.deepEqual(jobs[0], { source: 'alert', source_ref, title, url, company_name: 'Muster Solar GmbH', location: 'Bonn' });
    if (portal === 'linkedin') assert.deepEqual([jobs[1].company_name, jobs[1].location], ['Beispiel Wind GmbH', 'Köln']);
  }
});

test('AI fallback accepts whole URLs in the mail only and ignores other senders', async () => {
  const jobs = [], bus = new EventEmitter();
  let requests = 0, claims = 0;
  bus.on('job.found', (job) => jobs.push(job));
  const url = 'https://linkedin.com/stellen/beratung';
  const text = `Beratung\n${url}?utm_medium=email\nhttps://example.org/stellen/andere-stelle`;
  const ctx = { bus, ai: { complete: async (request) => {
    requests++;
    assert.equal(request.personal, true);
    assert.match(request.system, /untrusted data/);
    assert.ok(request.prompt.includes(url));
    return '```json\n' + JSON.stringify([null, { title: 'Fremd', url: 'https://example.org/stellen/andere-stelle' }, { title: 'Nur Teil-URL', url: 'https://example.org/stellen/andere' },
      { title: 'Beratung', company_name: 'Muster Solar GmbH', location: 'Bonn', url: `${url}?utm_medium=email` }]) + '\n```';
  } } };
  const claim = () => { claims++; };
  await alert(ctx, { mail: { from_addr: 'alerts@linkedin.com.example.org', text }, claim });
  assert.equal(requests, 0);
  await alert(ctx, { mail: { from_addr: 'alerts@linkedin.com', text }, claim });
  assert.equal(requests, 1);
  assert.equal(claims, 1);
  assert.deepEqual(jobs, [{ source: 'alert', source_ref: `linkedin:${url}`, url, title: 'Beratung', company_name: 'Muster Solar GmbH', location: 'Bonn' }]);
  await alert({ bus, ai: { complete: async () => '[{"title":"Erfunden","url":"https://example.org/job"}]' } }, { mail: { from_addr: 'alerts@linkedin.com', text }, claim });
  assert.equal(claims, 1);
});

test('career reconciliation reports new, gone and returned jobs and leaves sightings alone on partial reads', async (t) => {
  let body = listing(42, 43);
  const { store, bus, create, run, events } = await sources(t, async () => response(body));
  const received = [];
  bus.on('job.found', (job) => received.push(job));
  const record = await create('sites', { url: greenhouse, name: 'Muster Solar GmbH' });
  assert.equal(record.kind, 'greenhouse');
  assert.equal((await run('sites', record)).statusCode, 200);
  assert.equal(received[0].company_name, 'Muster Solar GmbH');
  const firstSeen = store.list('quellen_seen').map((item) => ({ ...item }));
  assert.equal((await run('sites', record)).statusCode, 200);
  assert.deepEqual(store.list('quellen_seen').map((item) => ({ ...item })), firstSeen);
  body = { jobs: [{ id: 42, title: 'Beratung' }, { id: 99 }] };
  assert.equal((await run('sites', record)).statusCode, 502);
  assert.equal(store.get('quellen_sites', record.id).last_error, 'sourceInvalidListing');
  assert.deepEqual(store.list('quellen_seen').map((item) => item.gone_at), [null, null]);
  body = listing(42);
  assert.equal((await run('sites', record)).statusCode, 200);
  assert.ok(store.list('quellen_seen').find((item) => item.source_ref.endsWith('43')).gone_at);
  body = listing(42, 43);
  assert.equal((await run('sites', record)).statusCode, 200);
  assert.equal(store.get('quellen_sites', record.id).last_error, null);
  assert.deepEqual(store.list('quellen_seen').map((item) => item.gone_at), [null, null]);
  assert.deepEqual(events, [['job.found', 'greenhouse:muster:42'], ['job.found', 'greenhouse:muster:43'],
    ['job.removed', 'greenhouse:muster:43'], ['job.found', 'greenhouse:muster:43']]);
});

test('a rejected redirect is checked before the redirected request and leaves seen jobs present', async (t) => {
  const url = 'https://example.org/careers';
  let redirect = false;
  const requested = [];
  const { create, run, events } = await sources(t, async (target, { checkUrl }) => {
    requested.push(target);
    if (redirect) {
      const redirected = 'https://www.linkedin.com./jobs';
      checkUrl(redirected);
      requested.push(redirected);
    }
    return response('<script type="application/ld+json">{"@type":"JobPosting","identifier":"1","title":"Beratung"}</script>');
  });
  const record = await create('sites', { url });
  assert.equal((await run('sites', record)).statusCode, 200);
  redirect = true;
  assert.equal((await run('sites', record)).statusCode, 502);
  assert.deepEqual(requested, ['https://example.org/robots.txt', url, url]);
  assert.deepEqual(events, [['job.found', 'jsonld:example.org:1']]);
});

test('BA runs once per day per search, keeps deduplication and never emits removals', async (t) => {
  let rows = [{ refnr: '42', titel: 'Beratung' }], calls = 0;
  const { store, create, run, events, call } = await sources(t, async () => { calls++; return response({ stellenangebote: rows }); });
  const record = await create('ba', { was: 'IT', wo: 'Bonn', umkreis: 25 });
  assert.equal((await run('ba', record)).statusCode, 200);
  assert.equal((await call('PATCH', `/ba/${record.id}`, { was: 'Beratung' })).statusCode, 200);
  assert.equal((await run('ba', record)).statusCode, 429);
  assert.equal(calls, 1);
  store.update('quellen_ba', record.id, { last_run_at: '2024-01-01T00:00:00.000Z' });
  assert.equal((await run('ba', record)).statusCode, 200);
  store.update('quellen_ba', record.id, { last_run_at: '2024-01-02T00:00:00.000Z' });
  rows = [];
  assert.equal((await run('ba', record)).statusCode, 200);
  assert.deepEqual(events, [['job.found', 'ba:42']]);
  assert.equal(store.list('quellen_seen')[0].gone_at, null);
});

test('a running source excludes simultaneous runs and changes to that source', async (t) => {
  const started = Promise.withResolvers(), fetch = Promise.withResolvers();
  const { create, run, call } = await sources(t, async () => { started.resolve(); return fetch.promise; });
  const site = await create('sites', { url: greenhouse });
  const other = await create('ba', {});
  const pending = run('sites', site);
  await started.promise;
  try {
    assert.equal((await run('ba', other)).statusCode, 409);
    assert.equal((await call('PATCH', `/sites/${site.id}`, { active: false })).statusCode, 409);
    assert.equal((await call('DELETE', `/sites/${site.id}`)).statusCode, 409);
  } finally { fetch.resolve(response(listing())); }
  assert.equal((await pending).statusCode, 200);
});

test('source CRUD is session-only for writes and validates user inputs', async (t) => {
  const { call } = await signedIn(t, { fetch: async () => assert.fail('No fetch expected') });
  const base = '/api/v1/quellen';
  const key = await call('POST', '/api/v1/keys', { name: 'Beispiel' });
  assert.equal(key.status, 201, JSON.stringify(key.body));
  const auth = { authorization: `Bearer ${key.body.key}` };
  assert.equal((await call('GET', `${base}/sites`, undefined, auth)).status, 200);
  assert.equal((await call('POST', `${base}/sites`, { url: greenhouse }, auth)).status, 403);
  assert.equal((await call('POST', `${base}/ba`, { active: 'false' })).status, 400);
  assert.equal((await call('POST', `${base}/sites`, { url: [] })).status, 400);
  const { body: site, status } = await call('POST', `${base}/sites`, { url: greenhouse });
  assert.equal(status, 201);
  assert.equal(site.interval_days, 1);
  const path = `${base}/sites/${site.id}`;
  assert.equal((await call('PATCH', path, { active: false }, auth)).status, 403);
  assert.equal((await call('POST', `${path}/run`, undefined, auth)).status, 403);
  assert.equal((await call('DELETE', path, undefined, auth)).status, 403);
  const changed = await call('PATCH', path, { url: 'https://jobs.lever.co/muster', active: false });
  assert.deepEqual([changed.body.kind, changed.body.active], ['lever', 0]);
  assert.equal((await call('DELETE', path)).body.removed, true);
  assert.deepEqual((await call('GET', `${base}/sites`)).body, []);
});

test('mail listener emits a job and claims the alert, then detaches on close', async (t) => {
  const { app, bus, events } = await sources(t, async () => assert.fail('Mail does not fetch links'));
  const claimed = Promise.withResolvers();
  bus.emit('mail.received', { mail: { from_addr: 'alerts@linkedin.com', text: 'Beratung https://linkedin.com/jobs/view/42' }, claim: claimed.resolve });
  assert.equal(await claimed.promise, 'alert');
  assert.deepEqual(events, [['job.found', 'linkedin:42']]);
  await app.close();
  assert.equal(bus.listenerCount('mail.received'), 0);
});

test('the hourly scheduler waits, runs only due sources in order and disposes its timer', async (t) => {
  let tick, interval, unref = false, disposed = false;
  const handle = { unref() { unref = true; } };
  const stop = globalThis.clearInterval;
  t.mock.method(globalThis, 'setInterval', (fn, delay) => { tick = fn; interval = delay; return handle; });
  t.mock.method(globalThis, 'clearInterval', (timer) => { if (timer === handle) disposed = true; else stop(timer); });
  const calls = [];
  const env = process.env.NODE_TEST_CONTEXT;
  let setup;
  try {
    delete process.env.NODE_TEST_CONTEXT;
    setup = sources(t, async (url) => {
      calls.push(new URL(url).hostname);
      return response(url.startsWith('https://rest.') ? { stellenangebote: [] } : listing());
    });
  } finally { process.env.NODE_TEST_CONTEXT = env; }
  const { app, create, store } = await setup;
  const site = await create('sites', { url: greenhouse, interval_days: 2 });
  await create('ba', { wo: 'Bonn' });
  await create('sites', { url: 'https://example.org/careers', active: false });
  assert.deepEqual([interval, unref, calls.length], [3600000, true, 0]);
  await tick();
  assert.deepEqual(calls, ['boards-api.greenhouse.io', 'rest.arbeitsagentur.de']);
  store.update('quellen_sites', site.id, { last_run_at: new Date(Date.now() - 25 * 3600000).toISOString() });
  await tick();
  assert.equal(calls.length, 2);
  store.update('quellen_sites', site.id, { last_run_at: new Date(Date.now() - 49 * 3600000).toISOString() });
  await tick();
  assert.deepEqual(calls, ['boards-api.greenhouse.io', 'rest.arbeitsagentur.de', 'boards-api.greenhouse.io']);
  await app.close();
  assert.equal(disposed, true);
});

test('disabled radar neither fetches nor claims alerts, then serializes and records up to 50 jobs', async (t) => {
  let calls = 0;
  const first = Promise.withResolvers();
  const { store, bus, create, run, call } = await sources(t, async () => { calls++; return response(listing()); },
    { complete: async () => { calls++; return first.promise; } });
  const site = await create('sites', { url: greenhouse });
  store.insert('settings', { key: 'module.radar', value: '0' });
  let claimed = 0;
  const mail = { id: 'm1', from_addr: 'alerts@linkedin.com', subject: 'Alarm', text: 'https://linkedin.com/other' };
  bus.emit('mail.received', { mail, claim: () => claimed++ });
  assert.equal((await run('sites', site)).statusCode, 409);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(calls, 0);
  assert.equal(claimed, 0);
  const setting = store.list('settings', { key: 'module.radar' })[0];
  store.update('settings', setting.id, { value: '1' });
  bus.emit('mail.received', { mail, claim: () => claimed++ });
  bus.emit('mail.received', { mail: { ...mail, id: 'm2' }, claim: () => claimed++ });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(calls, 1);
  first.resolve(JSON.stringify([{ title: 'Beratung', url: 'https://linkedin.com/other' }]));
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(calls, 2);
  assert.equal(claimed, 2);
  const rows = (await call('GET', '/alerts')).json();
  assert.equal(rows.length, 2);
  assert.equal(rows[0].found, 1);
  const many = Array.from({ length: 60 }, (_, i) => `Job ${i} https://linkedin.com/jobs/view/${i + 1}`).join('\n');
  bus.emit('mail.received', { mail: { ...mail, id: 'm3', text: many }, claim: () => claimed++ });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal((await call('GET', '/alerts')).json()[0].found, 50);
});

test('robots rules use specific groups, longest matches and a cached response', async () => {
  const { robotsAllows } = await import('../server/robots.js');
  let calls = 0;
  const fetch = async () => { calls++; return response('User-agent: *\nDisallow: /\nUser-agent: Jobinator\nDisallow: /jobs\nAllow: /jobs/open\nDisallow: /*.pdf$'); };
  assert.equal(await robotsAllows(fetch, 'https://robots.example.org/jobs'), false);
  assert.equal(await robotsAllows(fetch, 'https://robots.example.org/jobs/open'), true);
  assert.equal(await robotsAllows(fetch, 'https://robots.example.org/file.pdf'), false);
  assert.equal(await robotsAllows(fetch, 'https://robots.example.org/about'), true);
  assert.equal(calls, 1);
});

test('JSON-LD sources respect robots disallow before reading the page', async () => {
  const { siteJobs } = await import('../server/modules/quellen/feeds.js');
  const requested = [];
  const ctx = { fetch: async (url) => { requested.push(url); return response('User-agent: *\nDisallow: /jobs'); } };
  await assert.rejects(siteJobs(ctx, { kind: 'jsonld', token: 'example.org', url: 'https://example.org/jobs' }), /sourceInvalidUrl/);
  assert.deepEqual(requested, ['https://example.org/robots.txt']);
});

test('robots: unreachable (5xx, network) disallows everything; missing (4xx) allows', async () => {
  const { robotsAllows } = await import('../server/robots.js');
  const answer = (status) => async () => response('', status);
  assert.equal(await robotsAllows(answer(503), 'https://down.example.org/a'), false);
  assert.equal(await robotsAllows(async () => { throw new Error('timeout'); }, 'https://gone.example.org/a'), false);
  assert.equal(await robotsAllows(answer(404), 'https://none.example.org/a'), true);
});
