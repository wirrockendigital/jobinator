import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import http from 'node:http';
import { safeFetch, isPublicIp } from '../server/fetch.js';

test('only public addresses count as public', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.1.10', '172.20.0.5', '169.254.169.254', '100.100.1.1', '0.0.0.0',
    '::1', 'fd00::1', 'fe80::1', '::ffff:192.168.1.1', '::ffff:c0a8:101', '::192.168.1.1', '2002:c0a8:101::1', '64:ff9b:1::1', 'feff::1']) {
    assert.equal(isPublicIp(ip), false, ip);
  }
  for (const ip of ['1.1.1.1', '109.91.219.105', '2606:4700:4700::1111']) assert.equal(isPublicIp(ip), true, ip);
});

test('a page on this computer or the home network is never fetched, by name, by address or by redirect', async (t) => {
  let hits = 0;
  const server = http.createServer((req, res) => { hits++; res.end('secret'); }).listen(0, '127.0.0.1');
  t.after(() => server.close());
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  for (const url of [`http://127.0.0.1:${port}/`, `http://localhost:${port}/`, `http://[::1]:${port}/`, 'http://192.168.1.10/', 'file:///etc/passwd']) {
    await assert.rejects(safeFetch(url), undefined, url);
  }
  assert.equal(hits, 0);
});

test('checkUrl can refuse a URL before any request', async () => {
  const seen = [];
  await assert.rejects(safeFetch('https://www.example.com/jobs', { checkUrl: (url) => { seen.push(url); throw new Error('refused'); } }), /refused/);
  assert.deepEqual(seen, ['https://www.example.com/jobs']);
});

test('a request hits the total deadline even without an inactivity timeout', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const request = new EventEmitter();
  request.end = () => {};
  request.destroy = t.mock.fn((error) => {
    request.emit('error', error);
    request.emit('close');
  });
  t.mock.method(http, 'request', () => request);
  const failure = assert.rejects(safeFetch('http://example.org/'), /^Error: timeout$/);
  t.mock.timers.tick(59_999);
  assert.equal(request.destroy.mock.callCount(), 0);
  t.mock.timers.tick(1);
  assert.equal(request.destroy.mock.callCount(), 1);
  await failure;
});

test('trusted origin permits only that origin, including on redirects', async (t) => {
  let otherHits = 0;
  const other = http.createServer((_req, res) => { otherHits++; res.end('secret'); }).listen(0, '127.0.0.1');
  t.after(() => other.close());
  await new Promise((resolve) => other.once('listening', resolve));
  const server = http.createServer((req, res) => {
    if (req.url === '/redirect') { res.writeHead(302, { location: `http://127.0.0.1:${other.address().port}/` }); res.end(); }
    else res.end('ok');
  }).listen(0, '127.0.0.1');
  t.after(() => server.close());
  await new Promise((resolve) => server.once('listening', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  await assert.rejects(safeFetch(origin), { code: 'ENOTPUBLIC' });
  assert.equal((await safeFetch(origin, { trustedOrigin: origin })).text(), 'ok');
  await assert.rejects(safeFetch(`${origin}/redirect`, { trustedOrigin: origin }), { code: 'ENOTPUBLIC' });
  assert.equal(otherHits, 0);
});

test('a POST sends its body once and returns a redirect instead of following it', async (t) => {
  const seen = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => { seen.push([req.method, req.url, body]); res.writeHead(302, { location: '/elsewhere' }); res.end(); });
  }).listen(0, '127.0.0.1');
  t.after(() => server.close());
  await new Promise((resolve) => server.once('listening', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const res = await safeFetch(`${origin}/hook`, { trustedOrigin: origin, method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"a":1}' });
  assert.equal(res.status, 302);
  assert.deepEqual(seen, [['POST', '/hook', '{"a":1}']]);
});
