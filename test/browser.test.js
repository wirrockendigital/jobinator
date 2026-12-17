import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { signedIn } from './helpers.js';
import { publicUrl } from '../server/modules/browser/playwright.js';

test('public URL check rejects mixed, private, broken and portal targets', async () => {
  const resolve = async (host) => host === 'mixed.example' ? [{ address: '8.8.8.8' }, { address: '127.0.0.1' }] : [{ address: '8.8.8.8' }];
  assert.equal(await publicUrl('https://public.example', resolve), true);
  for (const url of ['http://127.0.0.1', 'http://[::1]', 'file:///etc/passwd', 'broken', 'https://mixed.example', 'https://www.linkedin.com/jobs', 'https://indeed.de', 'https://stepstone.de', 'https://xing.com']) assert.equal(await publicUrl(url, resolve), false, url);
  assert.equal(await publicUrl('https://missing.example', async () => { throw Error('missing'); }), false);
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


test('a page without JobPosting suggests its text as description', async (t) => {
  const browser = { async capture(url) { return { url, title: 'Seite', text: 'x'.repeat(31000), png: Buffer.from('png'), jobPostings: [] }; } };
  const { call } = await signedIn(t, { browser });
  const opened = await call('POST', '/api/v1/browser/open', { url: 'https://8.8.8.8/job' });
  assert.equal(opened.body.suggestion.title, 'Seite');
  assert.equal(opened.body.suggestion.description, 'x'.repeat(30000));
});
