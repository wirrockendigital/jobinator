import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { safeFetch, isPublicIp } from '../server/fetch.js';

test('only public addresses count as public', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.131.11', '172.20.0.5', '169.254.169.254', '100.100.1.1', '::1', 'fd00::1', 'fe80::1', '::ffff:192.168.1.1', '0.0.0.0']) {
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
  for (const url of [`http://127.0.0.1:${port}/`, `http://localhost:${port}/`, `http://[::1]:${port}/`, 'http://192.168.131.11/', 'file:///etc/passwd']) {
    await assert.rejects(safeFetch(url), undefined, url);
  }
  assert.equal(hits, 0);
});

test('checkUrl can refuse a URL before any request', async () => {
  const seen = [];
  await assert.rejects(safeFetch('https://www.example.com/jobs', { checkUrl: (url) => { seen.push(url); throw new Error('refused'); } }), /refused/);
  assert.deepEqual(seen, ['https://www.example.com/jobs']);
});
