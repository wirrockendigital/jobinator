import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { signedIn } from './helpers.js';
import { STATUSES } from '../server/entities.js';

const SERVER = new URL('../mcp/server.mjs', import.meta.url).pathname;
const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

test('MCP server refuses plain http to other hosts and a malformed key, without echoing the key', async (t) => {
  const tryWith = async (env) => {
    const client = new Client({ name: 'test', version: '1.0.0' });
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [SERVER], env, stderr: 'ignore' }));
    t.after(() => client.close());
    return client.callTool({ name: 'list_applications', arguments: {} });
  };
  const http = await tryWith({ JOBINATOR_URL: 'http://example.com', JOBINATOR_API_KEY: 'jbn_fiktiv' });
  assert.ok(http.isError);
  assert.match(http.content[0].text, /must be https/);
  const broken = await tryWith({ JOBINATOR_URL: 'http://127.0.0.1:9', JOBINATOR_API_KEY: 'jbn_fiktiv\nZWEITE' });
  assert.ok(broken.isError);
  assert.doesNotMatch(broken.content[0].text, /jbn_fiktiv|ZWEITE/);
});

test('MCP server works against a running app and cannot send', async (t) => {
  const { app, call } = await signedIn(t);
  const url = await app.listen({ port: 0, host: '127.0.0.1' });
  const { body: { key } } = await call('POST', '/api/v1/keys', { name: 'MCP-Test' });

  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: [SERVER], env: { JOBINATOR_URL: url, JOBINATOR_API_KEY: key }, stderr: 'ignore',
  }));
  t.after(() => client.close());
  const tool = async (name, args = {}) => {
    const res = await client.callTool({ name, arguments: args });
    assert.ok(!res.isError, res.content[0].text);
    return JSON.parse(res.content[0].text);
  };

  const { tools } = await client.listTools();
  assert.deepEqual(tools.filter((x) => /send/i.test(x.name)), []);
  assert.deepEqual(tools.find((x) => x.name === 'update_application').inputSchema.properties.status.enum, STATUSES);

  const company = await tool('create_company', { name: 'Musterwerk GmbH' });
  const created = await tool('create_application', { company_id: company.id, source: 'Website' });
  assert.equal((await tool('get_application', { id: created.id })).company_name, 'Musterwerk GmbH');

  await tool('update_application', { id: created.id, status: 'interview', follow_up_at: '2027-01-15' });
  const changed = await tool('get_application', { id: created.id });
  assert.equal(changed.status, 'interview');
  assert.equal(changed.follow_up_at, '2027-01-15');
  await tool('mark_application_sent', { id: created.id, applied_at: '2026-12-01' });
  assert.equal((await tool('get_application', { id: created.id })).status, 'sent');
  assert.deepEqual((await tool('list_follow_ups')).map((a) => a.id), [created.id]);

  const send = await client.callTool({ name: 'send_application', arguments: { id: created.id } });
  assert.equal(send.isError, true);
  assert.match(send.content[0].text, /not found/);

  const direct = await fetch(`${url}/api/v1/postfach/applications/${created.id}/send`, { method: 'POST', headers: { authorization: `Bearer ${key}` } });
  assert.equal(direct.status, 403);
  assert.deepEqual(await direct.json(), { error: 'human_only' });
});

test('the Hydor plugin ships the same server', () => {
  assert.equal(read('../hydor-plugin/server.mjs'), read('../mcp/server.mjs'), 'copy mcp/server.mjs to hydor-plugin/server.mjs');
});
