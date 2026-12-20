import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import http from 'node:http';
import { signedIn } from './helpers.js';
import { publicUrl } from '../server/modules/browser/playwright.js';
import { createBrowserProxy } from '../server/modules/browser/proxy.js';

test('public URL check rejects mixed, private, broken and portal targets', async () => {
  const resolve = async (host) => host === 'mixed.example' ? [{ address: '8.8.8.8' }, { address: '127.0.0.1' }] : [{ address: '8.8.8.8' }];
  assert.equal(await publicUrl('https://public.example', resolve), true);
  for (const url of ['http://127.0.0.1', 'http://[::1]', 'file:///etc/passwd', 'broken', 'https://mixed.example', 'https://www.linkedin.com/jobs', 'https://lnkd.in', 'https://indeed.de', 'https://stepstone.de', 'https://xing.com']) assert.equal(await publicUrl(url, resolve), false, url);
  assert.equal(await publicUrl('https://missing.example', async () => { throw Error('missing'); }), false);
});

test('browser proxy rejects internal targets, portals and other ports without contacting the local server', async (t) => {
  let hits = 0;
  const local = http.createServer((request, reply) => { hits++; reply.end(); });
  local.on('connect', (request, socket) => { hits++; socket.destroy(); });
  const proxy = createBrowserProxy();
  await Promise.all([once(local.listen(0, '127.0.0.1'), 'listening'), once(proxy.listen(0, '127.0.0.1'), 'listening')]);
  t.after(() => Promise.all([local, proxy].map((server) => new Promise((resolve) => server.close(resolve)))));

  const send = (method, path) => new Promise((resolve, reject) => {
    const request = http.request({ hostname: '127.0.0.1', port: proxy.address().port, method, path, agent: false });
    request.on('response', (response) => { response.resume(); resolve(response.statusCode); });
    request.on('connect', (response, socket) => { socket.destroy(); resolve(response.statusCode); });
    request.on('error', reject);
    request.end();
  });
  for (const [method, target] of [
    ['CONNECT', `127.0.0.1:${local.address().port}`],
    ['CONNECT', '127.0.0.1:80'],
    ['CONNECT', 'localhost:443'],
    ['CONNECT', 'www.linkedin.com.:443'],
    ['CONNECT', 'example.org:22'],
    ['GET', `http://127.0.0.1:${local.address().port}/`],
    ['GET', 'http://localhost/'],
    ['GET', 'http://lnkd.in/'],
    ['GET', 'http://example.org:22/'],
    ['GET', 'https://example.org/'],
  ]) assert.equal(await send(method, target), 403, `${method} ${target}`);
  assert.equal(hits, 0);
});

test('parse maps data handed over by the bookmarklet, without a browser and without storing', async (t) => {
  const { call } = await signedIn(t);
  const parse = (extra) => call('POST', '/api/v1/browser/parse', { url: 'https://example.org/job', title: 'Seite', text: 'Markiert', jobPostings: [], ...extra });
  const full = await parse({ jobPostings: [{ '@type': 'JobPosting', title: 'Entwickler', hiringOrganization: { name: 'Muster Solar GmbH' }, datePosted: '2026-12-01', employmentType: ['FULL_TIME', 'PART_TIME'],
    baseSalary: { currency: 'EUR', value: { minValue: 50000, maxValue: 60000, unitText: 'YEAR' } }, description: '<p>Dach &amp; Fach</p><ul><li>Solar</li></ul>' }] });
  assert.equal(full.status, 200);
  assert.deepEqual(full.body, { title: 'Entwickler', company_name: 'Muster Solar GmbH', location: '', remote: '', description: 'Dach & Fach\nSolar', salary: '50000–60000 EUR / YEAR', posted_at: '2026-12-01', employment: 'FULL_TIME PART_TIME', found: true });
  const bare = await parse();
  assert.equal(bare.body.title, 'Seite');
  assert.equal(bare.body.found, false);
  assert.equal(bare.body.description, 'Markiert');
  assert.equal((await parse({ jobPostings: [{ '@type': 'JobPosting' }] })).body.description, 'Markiert');
  assert.equal((await parse({ text: 'x'.repeat(20001) })).status, 400);
  assert.deepEqual((await call('GET', '/api/v1/radar/finds')).body, []);
});

test('the bookmark hands the page data over to the Jobinator window only', async () => {
  const { bookmarklet } = await import('../web/src/modules/browser/bookmarklet.js');
  const origin = 'https://jobs.example.org';
  const href = bookmarklet(origin);
  assert.ok(href.startsWith('javascript:') && !/[#]/.test(href.slice(11)));
  const job = { '@type': 'JobPosting', title: 'Prozessautomatisierung 100% #1', hiringOrganization: { name: 'Muster Solar GmbH' } };
  const listeners = [];
  const sent = [];
  const opened = { postMessage: (data, to) => sent.push([data, to]) };
  let openedUrl;
  const page = {
    location: { href: 'https://example.com/stelle?a=1#top' },
    document: { title: 'Stelle', querySelectorAll: () => [{ textContent: JSON.stringify({ '@graph': [job] }) }, { textContent: '{kaputt' }] },
    getSelection: () => 'markiert',
    open: (url) => { openedUrl = url; return opened; },
    addEventListener: (_type, fn) => listeners.push(fn),
    removeEventListener: () => {},
    setTimeout: () => {},
    URLSearchParams,
  };
  const { runInNewContext } = await import('node:vm');
  runInNewContext(decodeURIComponent(href.slice('javascript:'.length)), page);
  assert.ok(openedUrl.startsWith(`${origin}/#/bookmark/?`));
  listeners[0]({ source: {}, data: 'jobinator-ready' }); // another window: ignored
  listeners[0]({ source: opened, data: 'something else' });
  assert.equal(sent.length, 0);
  listeners[0]({ source: opened, data: 'jobinator-ready' });
  assert.deepEqual(JSON.parse(JSON.stringify(sent)), [[{ url: 'https://example.com/stelle?a=1#top', title: 'Stelle', text: 'markiert', jobPostings: [job] }, origin]]);
});
