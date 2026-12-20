import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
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

test('open and take suggest a job, save its snapshot and emit job.found for a human', async (t) => {
  let calls = 0;
  const browser = { async capture(url) { calls++; return { url, title: 'Seite', text: 'Text', png: Buffer.from('png'), jobPostings: [{ '@graph': [{ '@type': 'JobPosting', title: 'Entwickler', hiringOrganization: { name: 'Muster Solar GmbH' }, jobLocation: { address: { addressLocality: 'Bonn' } }, jobLocationType: 'TELECOMMUTE', description: '<p>Hallo</p>' }] }] }; } };
  const { call, app, cookies } = await signedIn(t, { browser });
  for (const url of ['http://127.0.0.1', 'file:///etc/passwd', 'not a url']) assert.equal((await call('POST', '/api/v1/browser/open', { url })).status, 400);
  assert.equal(calls, 0);
  const opened = await call('POST', '/api/v1/browser/open', { url: 'https://8.8.8.8/job' });
  assert.equal(opened.status, 200);
  assert.deepEqual(opened.body.suggestion, { title: 'Entwickler', company_name: 'Muster Solar GmbH', location: 'Bonn', remote: 'remote', description: 'Hallo' });
  assert.equal(opened.body.screenshot, 'data:image/png;base64,cG5n');
  const key = (await call('POST', '/api/v1/keys', { name: 'Test' })).body.key;
  const body = { capture_id: opened.body.capture_id, ...opened.body.suggestion };
  assert.equal((await call('POST', '/api/v1/browser/take', body, { authorization: `Bearer ${key}` })).status, 403);
  assert.equal((await call('POST', '/api/v1/browser/take', { ...body, capture_id: 'missing' })).status, 404);
  let found;
  const original = EventEmitter.prototype.emit;
  EventEmitter.prototype.emit = function (name, ...args) { if (name === 'job.found') this.once(name, (job) => { found = job; }); return original.call(this, name, ...args); };
  let taken;
  try { taken = await call('POST', '/api/v1/browser/take', body); } finally { EventEmitter.prototype.emit = original; }
  assert.equal(taken.status, 200);
  assert.equal((await call('POST', '/api/v1/browser/take', body)).status, 404);
  assert.equal(found.source, 'browser');
  assert.equal(found.source_ref, 'https://8.8.8.8/job');
  assert.equal(found.snapshot_file_id, taken.body.snapshot_file_id);
  const file = await app.inject({ url: `/api/v1/files/${found.snapshot_file_id}`, cookies });
  assert.equal(file.statusCode, 200);
  assert.equal(file.body, 'png');
  const meta = await call('GET', `/api/v1/files/${found.snapshot_file_id}/meta`);
  assert.equal(meta.body.kind, 'snapshot');
  const next = await call('POST', '/api/v1/browser/open', { url: 'https://8.8.8.8/job' });
  for (let i = 0; i < 5; i++) await call('POST', '/api/v1/browser/open', { url: 'https://8.8.8.8/job' });
  assert.equal((await call('POST', '/api/v1/browser/take', { ...body, capture_id: next.body.capture_id })).status, 404);
});

test('without a browser the service returns 503', async (t) => {
  const { call } = await signedIn(t);
  assert.equal((await call('POST', '/api/v1/browser/open', { url: 'https://8.8.8.8' })).status, 503);
});

test('with Radar disabled taking a browser suggestion leaves the snapshot unsaved', async (t) => {
  const browser = { async capture(url) { return { url, title: 'Seite', text: '', png: Buffer.from('png'), jobPostings: [] }; } };
  const { call } = await signedIn(t, { browser });
  const opened = await call('POST', '/api/v1/browser/open', { url: 'https://8.8.8.8/job' });
  assert.equal(opened.status, 200);
  const take = () => call('POST', '/api/v1/browser/take', { capture_id: opened.body.capture_id, ...opened.body.suggestion });
  assert.equal((await call('PUT', '/api/v1/modules/radar', { enabled: false })).status, 200);
  assert.deepEqual(await take(), { status: 409, body: { error: 'radar_disabled' } });
  assert.deepEqual((await call('GET', '/api/v1/files?kind=snapshot')).body, []);
  assert.equal((await call('PUT', '/api/v1/modules/radar', { enabled: true })).status, 200);
  assert.equal((await take()).status, 200);
});

test('a page without JobPosting suggests its text as description', async (t) => {
  const browser = { async capture(url) { return { url, title: 'S'.repeat(501), text: 'x'.repeat(31000), png: Buffer.from('png'), jobPostings: [] }; } };
  const { call } = await signedIn(t, { browser });
  const opened = await call('POST', '/api/v1/browser/open', { url: 'https://8.8.8.8/job' });
  assert.equal(opened.body.suggestion.title, 'S'.repeat(500));
  assert.equal(opened.body.suggestion.description, 'x'.repeat(30000));
});

test('long JobPosting titles and company names fit the take schema', async (t) => {
  const title = 'S'.repeat(500);
  const company = 'F'.repeat(500);
  const browser = { async capture(url) { return { url, title: 'Seite', text: '', png: Buffer.from('png'),
    jobPostings: [{ '@type': 'JobPosting', title: title + 'x', hiringOrganization: { name: company + 'x' } }] }; } };
  const { call } = await signedIn(t, { browser });
  const opened = await call('POST', '/api/v1/browser/open', { url: 'https://8.8.8.8/job' });
  assert.equal(opened.status, 200);
  assert.equal(opened.body.suggestion.title, title);
  assert.equal(opened.body.suggestion.company_name, company);
  assert.equal((await call('POST', '/api/v1/browser/take', { capture_id: opened.body.capture_id, ...opened.body.suggestion })).status, 200);
});

test('parse maps data handed over by the bookmarklet, without a browser and without storing', async (t) => {
  const { call } = await signedIn(t);
  const parse = (extra) => call('POST', '/api/v1/browser/parse', { url: 'https://example.org/job', title: 'Seite', text: 'Markiert', jobPostings: [], ...extra });
  const full = await parse({ jobPostings: [{ '@type': 'JobPosting', title: 'Entwickler', hiringOrganization: { name: 'Muster Solar GmbH' }, datePosted: '2026-12-01',
    baseSalary: { currency: 'EUR', value: { minValue: 50000, maxValue: 60000, unitText: 'YEAR' } }, description: '<p>Dach &amp; Fach</p><ul><li>Solar</li></ul>' }] });
  assert.equal(full.status, 200);
  assert.deepEqual(full.body, { title: 'Entwickler', company_name: 'Muster Solar GmbH', location: '', remote: '', description: 'Dach & Fach\nSolar', salary: '50000–60000 EUR / YEAR', posted_at: '2026-12-01', found: true });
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
