import { test } from 'node:test';
import assert from 'node:assert/strict';
import { signedIn } from './helpers.js';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStore, openDb } from '../server/db.js';
import { addFacts } from '../server/modules/recherche/facts.js';
import { migrate } from '../server/modules/recherche/index.js';

const API = '/api/v1/recherche';
const SITE = 'https://muster-solar.example.com';
const html = (body) => `<html><body>${body}</body></html>`;
const PAGES = {
  [`${SITE}/`]: html('<a href="/ueber-uns">Über uns</a> <a href="/karriere">Karriere</a> <a href="/impressum">Impressum</a> <a href="https://www.kununu.com/de/muster-solar">Bewertungen</a> <a href="/shop">Shop</a>'),
  [`${SITE}/ueber-uns`]: html('<p>Muster Solar baut Solaranlagen seit 2010.</p>'),
  [`${SITE}/impressum`]: html('<p>Muster Solar GmbH, Amtsgericht Beispielstadt HRB 1</p>'),
};
const jobs = { berufe: '{"_embedded":{"berufSucheList":[{"id":15260,"kurzBezeichnungNeutral":"Softwareentwickler/in"}]}}',
  detail: '{"kldb2010":"B 43414"}',
  atlas: JSON.stringify([{ region: { id: 27 }, entgelt: 5000, entgeltQ25: 4200, entgeltQ75: 6100, besetzung: 100 }, { region: { id: 27 }, entgelt: 3000, besetzung: 5 }]) };

function stubs({ aiAnswer, ...extra } = {}) {
  const seen = { urls: [], queries: [], prompts: [] };
  const fetch = async (url) => {
    seen.urls.push(url);
    const u = new URL(url);
    const body = u.pathname === '/robots.txt' ? 'User-agent: *\nDisallow: /karriere'
      : u.host === 'rest.arbeitsagentur.de' ? (u.pathname.endsWith('/berufe') ? jobs.berufe : u.pathname.includes('/berufe/') ? jobs.detail : jobs.atlas)
        : PAGES[url];
    return { status: body === undefined ? 404 : 200, url, headers: { 'content-type': 'text/html' }, text: () => body ?? '' };
  };
  const search = { search: async (query) => {
    seen.queries.push(query);
    return query.includes('Gehalt') ? [{ title: 'Gehalt Softwareentwickler', url: 'https://www.example.org/gehalt', snippet: 'Im Schnitt 4.800 € im Monat' }]
      : [{ title: 'Benefits bei Muster Solar', url: 'https://www.example.org/benefits', snippet: 'Jobrad und 30 Urlaubstage' }];
  } };
  const ai = { complete: async ({ personal, prompt }) => {
    if (personal) return JSON.stringify({ score: 90, reason: 'passt' });
    seen.prompts.push(prompt);
    return typeof aiAnswer === 'function' ? aiAnswer() : aiAnswer ?? JSON.stringify({
      facts: [{ topic: 'benefits', text: 'Jobrad, 30 Urlaubstage', source: 4, confidence: 'medium' }, { topic: 'profile', text: 'Seit 2010 am Markt', source: 2, confidence: 'high' },
        { topic: 'bogus', text: 'x', source: 1, confidence: 'high' }, { topic: 'press', text: 'ohne Quelle', source: 99, confidence: 'high' }, 'kaputt'],
      salary: { min: 4500, max: 5200, text: 'Etwa 4.500–5.200 € im Monat', sources: [5] } });
  } };
  return { seen, options: { fetch, search, ai, mail: {}, ...extra } };
}

async function world(t, options) {
  const s = stubs(options);
  const ctx = await signedIn(t, s.options);
  const { call } = ctx;
  const company = (await call('POST', '/api/v1/companies', { name: 'Muster Solar GmbH', website: SITE + '/' })).body;
  const job = (await call('POST', '/api/v1/jobs', { company_id: company.id, title: 'Softwareentwickler (m/w/d)', location: 'Köln' })).body;
  const application = (await call('POST', '/api/v1/applications', { company_id: company.id, job_id: job.id })).body;
  return { ...ctx, ...s, company, application };
}

test('a run stores sourced suggestions, skips portals and robots-disallowed pages, drops broken AI parts, keeps accepted facts', async (t) => {
  const { call, seen, company, application, dataDir } = await world(t);
  // the profile of the user holds a name; no query or prompt may contain it
  await call('PUT', '/api/v1/stimme/profile', { name: 'Erika Mustername', usp: 'Ich räume auf.' });
  const run = await call('POST', `${API}/companies/${company.id}/run`, { application_id: application.id });
  assert.equal(run.status, 200);
  const by = (topic) => run.body.filter((f) => f.topic === topic);
  assert.deepEqual(by('benefits').map((f) => [f.text, f.source_kind, f.source_url]), [['Jobrad, 30 Urlaubstage', 'search', 'https://www.example.org/benefits']]);
  assert.equal(by('profile')[0].source_kind, 'web');
  assert.equal(run.body.filter((f) => ['press', 'bogus'].includes(f.topic)).length, 0);
  assert.ok(run.body.every((f) => f.status === 'suggested' && f.fetched_at && f.confidence));
  const salary = by('salary');
  const atlas = salary.find((f) => f.source_kind === 'entgeltatlas');
  assert.deepEqual(atlas.data, { median: 5000, q1: 4200, q3: 6100, unit: 'month', region: 'Köln', kldb: '43414' });
  assert.equal(atlas.confidence, 'high');
  assert.equal(atlas.application_id, application.id);
  assert.ok(salary.some((f) => f.source_kind === 'search' && f.confidence === 'low'));
  const guess = salary.find((f) => f.source_kind === 'ai');
  assert.deepEqual([guess.data, guess.confidence], [{ min: 4500, max: 5200 }, 'medium']);

  assert.ok(!seen.urls.some((u) => u.includes('kununu')), 'portals are never opened');
  assert.ok(!seen.urls.includes(`${SITE}/karriere`), 'robots.txt disallows it');
  assert.ok(seen.urls.includes(`${SITE}/ueber-uns`));
  assert.ok(seen.urls.filter((u) => !u.includes('arbeitsagentur')).length <= 6);
  for (const text of [...seen.queries, ...seen.prompts]) assert.ok(!/Erika|Mustername/.test(text), text);
  assert.ok(seen.queries.every((q) => q.includes('"Muster Solar GmbH"')));

  // accept one, run again: it stays, old suggestions are replaced rather than doubled
  const keep = by('profile')[0];
  assert.equal((await call('PATCH', `${API}/facts/${keep.id}`, { status: 'accepted' })).body.status, 'accepted');
  const again = await call('POST', `${API}/companies/${company.id}/run`, { application_id: application.id });
  const all = (await call('GET', `${API}/companies/${company.id}/facts`)).body;
  assert.equal(all.length, again.body.length + 1);
  assert.equal(all.filter((f) => f.status === 'accepted').length, 1);
  // what the person took over in the AI browser is no part of a research run: it stays
  const [portal] = addFacts(createStore(openDb(dataDir)), company.id, [{ topic: 'reviews', text: 'kununu 3,9', source_kind: 'portal', confidence: 'medium' }]);
  await call('POST', `${API}/companies/${company.id}/run`, { application_id: application.id });
  assert.ok((await call('GET', `${API}/companies/${company.id}/facts`)).body.some((f) => f.id === portal.id));

  assert.equal((await call('PUT', '/api/v1/radar/wishes', { salary_target: 5500 })).status, 200);
  const jobProfile = (await call('POST', '/api/v1/radar/profiles', { name: 'Beispiel', salary_min: 4000 })).body;
  assert.equal((await call('PATCH', `/api/v1/applications/${application.id}`, { job_profile_id: jobProfile.id })).status, 200);
  const pay = (await call('GET', `/api/v1/recherche/applications/${application.id}/salary`)).body;
  assert.deepEqual(pay.wish, { min: 4000, max: 5500 });
  assert.equal(pay.facts.length, 3);
  assert.ok(pay.facts.every((f) => f.topic === 'salary' && f.application_id === application.id));
});

test('no website and no hits: 200 with an empty list; a second run at once is refused; a broken AI answer keeps the rest', async (t) => {
  const { call, company } = await world(t, { search: { search: async () => { await new Promise((r) => setTimeout(r, 50)); return []; } }, fetch: async (url) => ({ status: 404, url, headers: {}, text: () => '' }), ai: { complete: async () => 'kein JSON' } });
  const run = await call('POST', `${API}/companies/${company.id}/run`);
  assert.deepEqual([run.status, run.body], [200, []]);
  const slow = await Promise.all([call('POST', `${API}/companies/${company.id}/run`), call('POST', `${API}/companies/${company.id}/run`)]);
  assert.deepEqual(slow.map((r) => r.status).sort(), [200, 409]);
});

test('only a person accepts facts; addFacts checks its input', async (t) => {
  const { call, company } = await world(t);
  const dir = mkdtempSync(join(tmpdir(), 'jobinator-recherche-'));
  const db = openDb(dir);
  t.after(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });
  migrate(db);
  const store = createStore(db);
  const added = addFacts(store, 'c1', [{ topic: 'press', text: 'x'.repeat(3000), source_kind: 'human', confidence: 'low' },
    { topic: 'nope', text: 'y', source_kind: 'web', confidence: 'low' }, { topic: 'press', text: 'z', source_kind: 'web', confidence: 'sure' }]);
  assert.equal(added.length, 1);
  assert.deepEqual([added[0].text.length, added[0].status], [2000, 'suggested']);
  const [fact] = (await call('POST', `${API}/companies/${company.id}/run`)).body;
  assert.equal(fact.status, 'suggested');
  const key = (await call('POST', '/api/v1/keys', { name: 'Agent' })).body.key;
  const agent = await call('PATCH', `${API}/facts/${fact.id}`, { status: 'accepted' }, { authorization: `Bearer ${key}` });
  assert.ok([401, 403].includes(agent.status));
  assert.equal((await call('PUT', `${API}/settings`, { trigger: 'score' }, { authorization: `Bearer ${key}` })).status, 403);
  assert.equal((await call('GET', `${API}/companies/${company.id}/facts`)).body[0].status, 'suggested');
  assert.equal((await call('PATCH', `${API}/facts/${fact.id}`, { status: 'accepted', text: 'Neu' })).body.text, 'Neu');
  assert.equal((await call('PATCH', `${API}/facts/${fact.id}`, { status: 'sent' })).status, 400);
});

test('trigger "score": a scored radar find with a known company starts a run, once', async (t) => {
  const { call, company, seen } = await world(t);
  assert.equal((await call('GET', `${API}/settings`)).body.trigger, 'button');
  assert.equal((await call('PUT', `${API}/settings`, { trigger: 'score', min_score: 70 })).status, 200);
  await call('POST', '/api/v1/radar/profiles', { name: 'Suche', keywords: ['Softwareentwickler'] });
  await call('POST', '/api/v1/radar/finds', { title: 'Softwareentwickler (m/w/d)', company_name: 'Muster Solar GmbH', location: 'Köln', description: 'Softwareentwickler gesucht' });
  for (let i = 0; i < 100 && !(await call('GET', `${API}/companies/${company.id}/facts`)).body.length; i++) await new Promise((r) => setTimeout(r, 100));
  const facts = (await call('GET', `${API}/companies/${company.id}/facts`)).body;
  assert.ok(facts.length > 0);
  assert.ok(facts.some((f) => f.topic === 'benefits'));
  const runs = seen.prompts.length;
  await call('POST', '/api/v1/radar/finds', { title: 'Softwareentwickler Senior', company_name: 'Muster Solar GmbH', description: 'Softwareentwickler' });
  await new Promise((r) => setTimeout(r, 500));
  assert.equal(seen.prompts.length, runs, 'a company already researched is not researched again');
});

test('entgelt: region with ae/oe/ue spellings, Frankfurt (Oder) is not Frankfurt am Main, rows without quartiles do not count', async () => {
  const { entgelt } = await import('../server/modules/recherche/entgelt.js');
  const asked = [];
  const fetch = async (url) => {
    asked.push(url);
    const body = url.includes('/bnet/') ? (url.includes('suchwoerter') ? { _embedded: { berufSucheList: [{ id: 7 }] } } : [{ kldb2010: 'B 43114' }])
      : [{ region: { id: Number(/r=(\d+)/.exec(url)[1]) }, entgelt: 5000, entgeltQ25: -1, entgeltQ75: 6000, besetzung: 9 },
        { region: { id: Number(/r=(\d+)/.exec(url)[1]) }, entgelt: 4800, entgeltQ25: 4000, entgeltQ75: 5600, besetzung: 1 }];
    return { status: 200, text: () => JSON.stringify(body) };
  };
  assert.equal((await entgelt(fetch, 'Systemadministrator', 'Koeln')).region, 'Köln');
  assert.notEqual((await entgelt(fetch, 'Systemadministrator', 'Frankfurt (Oder)')).region, 'Frankfurt am Main');
  assert.equal((await entgelt(fetch, 'Systemadministrator', 'Sachsen Anhalt')).region, 'Sachsen-Anhalt');
  assert.deepEqual(await entgelt(fetch, 'Systemadministrator', 'Muenchen'), { median: 4800, q1: 4000, q3: 5600, region: 'München', kldb: '43114' });
});

