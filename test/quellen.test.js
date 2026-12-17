import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { detect, siteJobs, baJobs } from '../server/modules/quellen/feeds.js';
import { alert } from '../server/modules/quellen/alerts.js';
import { signedIn } from './helpers.js';

const response = (body, status = 200) => ({ status, text: () => typeof body === 'string' ? body : JSON.stringify(body) });
test('career URL detection uses exact hosts', () => {
  for (const [url, kind] of [['https://muster.jobs.personio.com', 'personio'], ['https://job-boards.greenhouse.io/muster', 'greenhouse'], ['https://jobs.lever.co/muster', 'lever'], ['https://jobs.smartrecruiters.com/muster', 'smartrecruiters'], ['https://muster.recruitee.com', 'recruitee'], ['https://example.org/careers', 'jsonld'], ['https://jobs.lever.co.example.org/muster', 'jsonld']]) assert.equal(detect(url).kind, kind);
});
test('all supported career feeds yield normalized jobs', async () => {
  const samples = {
    personio: '<positions><position><id>42</id><name>Beratung</name><office>Bonn</office></position></positions>',
    greenhouse: { jobs: [{ id: 42, title: 'Beratung', location: { name: 'Bonn' }, absolute_url: 'https://example.org/42' }] },
    lever: [{ id: '42', text: 'Beratung', categories: { location: 'Bonn' } }],
    smartrecruiters: { content: [{ id: '42', name: 'Beratung', location: { city: 'Bonn' } }] },
    recruitee: { offers: [{ id: 42, title: 'Beratung', location: 'Bonn' }] },
    jsonld: '<script type="application/ld+json">{"@graph":[{"@type":"JobPosting","identifier":{"value":"42"},"title":"Beratung"}]}</script>',
  };
  for (const [kind, body] of Object.entries(samples)) {
    const jobs = await siteJobs({ fetch: async () => response(body) }, { kind, token: 'muster', url: 'https://example.org/' });
    assert.equal(jobs[0].title, 'Beratung'); assert.equal(jobs[0].source_ref, `${kind}:muster:42`);
  }
  await assert.rejects(siteJobs({ fetch: async () => response({}) }, { kind: 'greenhouse', token: 'muster' }));
});
test('BA uses one page and public API key', async () => {
  const jobs = await baJobs({ fetch: async (url, opts) => {
    assert.equal(opts.headers['X-API-Key'], 'jobboerse-jobsuche');
    assert.equal(new URL(url).searchParams.get('page'), '1');
    return response({ stellenangebote: [{ refnr: '123', titel: 'Beratung', arbeitgeber: 'Muster Solar GmbH', arbeitsort: { ort: 'Bonn' } }] });
  } }, { was: 'IT', wo: 'Bonn', umkreis: 25 });
  assert.equal(jobs[0].source_ref, 'ba:123');
});
test('portal alerts match links, ignore strangers and reject invented AI links', async () => {
  const links = { linkedin: 'https://www.linkedin.com/jobs/view/123?trk=a', indeed: 'https://de.indeed.com/viewjob?jk=abc&from=x', stepstone: 'https://www.stepstone.de/stellenangebote--berater-123-inline.html?x=1', xing: 'https://www.xing.com/jobs/berater-123?x=1' };
  for (const portal of Object.keys(links)) {
    const bus = new EventEmitter(), jobs = []; bus.on('job.found', (job) => jobs.push(job));
    let claimed = '';
    await alert({ bus, ai: { complete: async () => '[]' } }, { mail: { from_addr: `alerts@${portal}.${portal === 'stepstone' ? 'de' : 'com'}` }, raw: readFileSync(new URL(`./fixtures/quellen/${portal}.eml`, import.meta.url)), claim: (name) => { claimed = name; } });
    assert.equal(claimed, 'alert'); assert.equal(jobs.length, 1); assert.equal(jobs[0].title, 'Beratung'); assert.ok(!jobs[0].url.includes('trk='));
  }
  let claimed = false; const bus = new EventEmitter();
  const ctx = { bus, ai: { complete: async () => JSON.stringify([{ title: 'Frei erfunden', url: 'https://example.org/job' }]) } };
  await alert(ctx, { mail: { from_addr: 'alerts@linkedin.com', text: 'Keine Stelle' }, claim: () => { claimed = true; } });
  await alert(ctx, { mail: { from_addr: 'alerts@example.org' }, claim: () => { claimed = true; } });
  assert.equal(claimed, false);
});
test('site runs keep missing jobs on failed fetch and report return', async (t) => {
  let body = { jobs: [{ id: 42, title: 'Beratung' }] };
  const { call, dataDir } = await signedIn(t, { fetch: async () => response(body) });
  const created = await call('POST', '/api/v1/quellen/sites', { url: 'https://boards.greenhouse.io/muster' });
  assert.equal(created.status, 201);
  const path = `/api/v1/quellen/sites/${created.body.id}/run`;
  assert.equal((await call('POST', path)).status, 200);
  const db = new DatabaseSync(`${dataDir}/jobinator.sqlite`);
  const gone = () => db.prepare('SELECT gone_at FROM quellen_seen').get().gone_at;
  assert.equal(gone(), null);
  body = {}; assert.equal((await call('POST', path)).status, 500); assert.equal(gone(), null);
  body = { jobs: [] }; assert.equal((await call('POST', path)).status, 200); assert.ok(gone());
  body = { jobs: [{ id: 42, title: 'Beratung' }] }; assert.equal((await call('POST', path)).status, 200); assert.equal(gone(), null);
  db.close();
});

test('career events announce new, removed and returned jobs, never removal after a failed fetch', async () => {
  const { routes } = await import('../server/modules/quellen/index.js');
  const handlers = {}, hooks = [];
  const app = { get: (path, fn) => { handlers[`GET ${path}`] = fn; },
    post: (path, opts, fn) => { handlers[`POST ${path}`] = fn; },
    patch: (path, opts, fn) => { handlers[`PATCH ${path}`] = fn; },
    delete: (path, opts, fn) => { handlers[`DELETE ${path}`] = fn; }, addHook: (_, fn) => hooks.push(fn) };
  const tables = { quellen_sites: [{ id: 's', kind: 'greenhouse', token: 'muster', active: 1 }], quellen_seen: [], settings: [] };
  const store = { list: (table, where = {}) => (tables[table] || []).filter((row) => Object.entries(where).every(([k, v]) => row[k] === v)),
    get: (table, id) => tables[table]?.find((row) => row.id === id),
    insert: (table, data) => { const row = { id: String(tables[table].length + 1), ...data }; tables[table].push(row); return row; },
    update: (table, id, data) => Object.assign(tables[table].find((row) => row.id === id), data) };
  let body = { jobs: [{ id: 1, title: 'Beratung' }] };
  const bus = new EventEmitter(), events = [];
  for (const name of ['job.found', 'job.removed']) bus.on(name, (job) => events.push([name, job.source_ref]));
  routes(app, { store, bus, fetch: async () => response(body) });
  const run = () => handlers['POST /sites/:id/run']({ params: { id: 's' } });
  try {
    await run(); body = {}; await assert.rejects(run());
    assert.deepEqual(events, [['job.found', 'greenhouse:muster:1']]);
    body = { jobs: [] }; await run(); body = { jobs: [{ id: 1, title: 'Beratung' }] }; await run();
    assert.deepEqual(events, [['job.found', 'greenhouse:muster:1'], ['job.removed', 'greenhouse:muster:1'], ['job.found', 'greenhouse:muster:1']]);
  } finally { hooks.forEach((hook) => hook()); }
});
