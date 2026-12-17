import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSearch } from '../server/search.js';
import { signedIn } from './helpers.js';

const store = (settings) => ({ list: (_table, { key }) => key in settings ? [{ value: settings[key] }] : [] });
const response = (body, status = 200) => ({ status, text: () => body });
const result = JSON.stringify({ results: [{ title: 'Job', url: 'https://example.org/job', content: 'Text' }, { title: 'Double', url: 'https://example.org/job' }, { url: 'file:///etc/passwd' }] });

test('search uses SearXNG, validates and deduplicates results', async () => {
  const calls = [];
  const search = createSearch({ store: store({ 'search.searxng_url': 'http://192.168.1.10:8080', 'search.duckduckgo': '1' }), fetch: async (...args) => { calls.push(args); return response(result); } });
  assert.deepEqual(await search.search('Jobs', { count: 30 }), [{ title: 'Job', url: 'https://example.org/job', snippet: 'Text', provider: 'searxng' }]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][1].trustedOrigin, 'http://192.168.1.10:8080');
  assert.equal(new URL(calls[0][0]).searchParams.get('format'), 'json');
});

test('empty results are valid and do not trigger fallback', async () => {
  let calls = 0;
  const search = createSearch({ store: store({ 'search.searxng_url': 'https://example.org', 'search.duckduckgo': '1' }), fetch: async () => { calls++; return response('{"results":[]}'); } });
  assert.deepEqual(await search.search('x'), []);
  assert.equal(calls, 1);
});

test('fallback on failure unwraps DuckDuckGo links and reads snippets', async () => {
  const calls = [];
  const html = '<div class="result"><a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.org%2Fjob">A &amp; B</a><div class="result__snippet">A <b>job</b></div></div>';
  const search = createSearch({ store: store({ 'search.searxng_url': 'https://example.org', 'search.duckduckgo': '1' }), fetch: async (url) => { calls.push(url); return calls.length === 1 ? response('', 500) : response(html); } });
  assert.deepEqual(await search.search('x'), [{ title: 'A & B', url: 'https://example.org/job', snippet: 'A job', provider: 'duckduckgo' }]);
  assert.equal(calls.length, 2);
});

test('configuration and provider failures have distinct codes', async () => {
  const fetch = async () => { throw new Error('offline'); };
  await assert.rejects(createSearch({ store: store({}), fetch }).search('x'), { code: 'SEARCH_NOT_CONFIGURED' });
  let calls = 0;
  await assert.rejects(createSearch({ store: store({ 'search.searxng_url': 'https://example.org' }), fetch: async () => { calls++; throw Error('offline'); } }).search('x'), { code: 'SEARCH_FAILED' });
  assert.equal(calls, 1);
});

test('settings normalize URLs and changes and test search require a session', async (t) => {
  const { call } = await signedIn(t, { fetch: async () => response(result) });
  assert.deepEqual((await call('GET', '/api/v1/search/settings')).body, { searxng_url: '', duckduckgo: false });
  assert.deepEqual((await call('PUT', '/api/v1/search/settings', { searxng_url: 'HTTP://192.168.1.10:8080/searchbase///', duckduckgo: true })).body, { searxng_url: 'http://192.168.1.10:8080/searchbase', duckduckgo: true });
  assert.equal((await call('PUT', '/api/v1/search/settings', { searxng_url: 'file:///etc/passwd' })).status, 400);
  assert.equal((await call('POST', '/api/v1/search/test', { query: 'x' })).body.results.length, 1);
  const key = (await call('POST', '/api/v1/keys', { name: 'Test' })).body.key;
  const headers = { authorization: `Bearer ${key}` };
  assert.equal((await call('PUT', '/api/v1/search/settings', { duckduckgo: false }, headers)).status, 403);
  assert.equal((await call('POST', '/api/v1/search/test', { query: 'x' }, headers)).status, 403);
});

test('search rejects an HTTP 202 blocking page', async () => {
  const search = createSearch({ store: store({ 'search.duckduckgo': '1' }), fetch: async () => response('blocked', 202) });
  await assert.rejects(search.search('x'), { code: 'SEARCH_FAILED' });
});

test('trusted requests do not reuse their HTTP connection', async (t) => {
  const http = await import('node:http');
  const { safeFetch } = await import('../server/fetch.js');
  const sockets = new Set();
  const server = http.createServer((request, reply) => { sockets.add(request.socket); reply.end('ok'); });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const origin = `http://127.0.0.1:${server.address().port}`;
  await safeFetch(origin, { trustedOrigin: origin });
  await safeFetch(origin, { trustedOrigin: origin });
  assert.equal(sockets.size, 2);
});
