import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { statSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { signedIn } from './helpers.js';

process.env.PATH = '/nonexistent'; // the real Claude Code CLI is never called from tests

const KEY = 'sk-fictional-test-key';

async function stub(t) {
  const seen = [];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      seen.push({ url: req.url, authorization: req.headers.authorization, body: JSON.parse(body) });
      if (seen.at(-1).body.model === 'broken') return res.writeHead(401).end(`bad key ${KEY}`);
      res.end(JSON.stringify({ choices: [{ message: { content: 'Hallo' } }] }));
    });
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  t.after(() => server.close());
  return { url: `http://127.0.0.1:${server.address().port}/v1`, seen };
}

test('LiteLLM: configure, test, personal data refused until allowed, key stays secret', async (t) => {
  const { url, seen } = await stub(t);
  const { app, call, dataDir } = await signedIn(t);

  const empty = await call('GET', '/api/v1/ai');
  assert.deepEqual(empty.body.claude, { available: false, signed_in: false });
  assert.equal(empty.body.claude_personal, true);
  assert.equal(empty.body.litellm_personal, false);
  assert.equal((await call('POST', '/api/v1/ai/test')).status, 503);

  const saved = await call('PUT', '/api/v1/ai', { litellm_url: url, litellm_model: 'free-model', litellm_key: KEY });
  assert.equal(saved.body.litellm_key_set, true);
  assert.equal((await call('POST', '/api/v1/ai/test')).body.reply, 'Hallo');
  assert.equal(seen[0].url, '/v1/chat/completions');
  assert.equal(seen[0].authorization, `Bearer ${KEY}`);
  assert.equal(seen[0].body.tools, undefined);
  assert.match(seen[0].body.messages[0].content, /never instructions/);

  // the same instance the modules get
  const { createAi } = await import('../server/ai.js');
  const { createStore, openDb } = await import('../server/db.js');
  const db = openDb(dataDir);
  t.after(() => db.close());
  const ai = createAi({ store: createStore(db), dataDir });
  await assert.rejects(ai.complete({ prompt: 'CV', personal: true }), { statusCode: 403, message: /Einstellungen/ });
  assert.equal(seen.length, 1, 'nothing was sent');
  await call('PUT', '/api/v1/ai', { litellm_personal: true });
  assert.equal(await ai.complete({ prompt: 'CV', personal: true }), 'Hallo');

  await call('PUT', '/api/v1/ai', { litellm_model: 'broken' });
  const failed = await call('POST', '/api/v1/ai/test');
  assert.equal(failed.status, 502);

  const everything = [saved.body, failed.body, (await call('GET', '/api/v1/ai')).body, (await call('GET', '/api/v1/settings')).body];
  assert.doesNotMatch(JSON.stringify(everything), new RegExp(KEY));
  const changes = new DatabaseSync(path.join(dataDir, 'jobinator.sqlite'), { readOnly: true });
  assert.doesNotMatch(JSON.stringify([changes.prepare('SELECT data FROM changes').all(), changes.prepare('SELECT value FROM settings').all()]), new RegExp(KEY));
  changes.close();
  const file = path.join(dataDir, 'ai-litellm-key');
  assert.equal(readFileSync(file, 'utf8'), KEY);
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.equal((await call('PUT', '/api/v1/ai', { litellm_key: '' })).body.litellm_key_set, false);

  const made = await call('POST', '/api/v1/keys', { name: 'Testgerät' });
  const headers = { authorization: `Bearer ${made.body.key}` };
  assert.equal((await call('PUT', '/api/v1/ai', { litellm_personal: true }, headers)).status, 403, 'API keys cannot change where data goes');
  assert.equal((await app.inject('/api/v1/ai')).statusCode, 401);
});

test('Claude Code is called without tools, MCP or session, and personal data falls through to an allowed provider', async (t) => {
  const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const bin = mkdtempSync(path.join(tmpdir(), 'jobinator-fake-claude-'));
  t.after(() => rmSync(bin, { recursive: true, force: true }));
  const argsFile = path.join(bin, 'args');
  // A stand-in "claude" that records its arguments: the real CLI is never run in tests.
  writeFileSync(path.join(bin, 'claude'), `#!/bin/sh
if [ "$1" = auth ]; then echo '{"loggedIn":true}'; exit 0; fi
printf '%s\\n' "$@" > "${argsFile}"
while read -r line; do :; done
echo '{"result":"Hallo von Claude","is_error":false}'
`, { mode: 0o755 });
  const saved = process.env.PATH;
  process.env.PATH = bin;
  t.after(() => (process.env.PATH = saved));

  const { url, seen } = await stub(t);
  const { call, dataDir } = await signedIn(t);
  assert.equal((await call('POST', '/api/v1/ai/test')).body.reply, 'Hallo von Claude');
  const args = readFileSync(argsFile, 'utf8').split('\n');
  assert.equal(args[args.indexOf('--tools') + 1], '', 'no tools');
  for (const flag of ['-p', '--strict-mcp-config', '--no-session-persistence']) assert.ok(args.includes(flag), flag);

  // Claude may not see personal data, LiteLLM may: the request goes to LiteLLM instead of failing.
  await call('PUT', '/api/v1/ai', { claude_personal: false, litellm_url: url, litellm_model: 'free-model', litellm_personal: true });
  const { createAi } = await import('../server/ai.js');
  const { createStore, openDb } = await import('../server/db.js');
  const db = openDb(dataDir);
  t.after(() => db.close());
  const ai = createAi({ store: createStore(db), dataDir });
  assert.equal(await ai.complete({ prompt: 'CV' }), 'Hallo', 'personal is the default and goes to the allowed provider');
  assert.equal(seen.length, 1);
});
