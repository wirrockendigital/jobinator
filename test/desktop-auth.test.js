import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildApp } from '../server/app.js';
import { start, CODE, PASSWORD } from './helpers.js';

const TOKEN = 'fiktiver-desktop-token-0123456789abcdef';

async function desktop(t, desktopToken = TOKEN) {
  const dataDir = mkdtempSync(join(tmpdir(), 'jobinator-desktop-'));
  t.after(() => rmSync(dataDir, { recursive: true, force: true }));
  const app = await buildApp({ dataDir, desktopToken, setupCode: null, print() {} });
  t.after(() => app.close());
  return { app, dataDir };
}

test('desktop token: signs the window in without password; setup is closed', async (t) => {
  const { app, dataDir } = await desktop(t);
  assert.equal(existsSync(join(dataDir, 'setup-code')), false);
  const status = (await app.inject('/api/v1/auth/status')).json();
  assert.deepEqual([status.setup_required, status.authenticated, status.desktop], [false, false, true]);

  const ok = await app.inject(`/api/v1/auth/desktop?token=${TOKEN}`);
  assert.equal(ok.statusCode, 302);
  assert.equal(ok.headers.location, '/');
  const [cookie] = ok.cookies;
  assert.equal(cookie.httpOnly, true);
  assert.equal(cookie.sameSite, 'Strict');
  assert.equal(cookie.secure, undefined);
  const cookies = { jobinator_session: cookie.value };
  assert.equal((await app.inject({ url: '/api/v1/settings', cookies })).statusCode, 200);

  const post = (url, payload) => app.inject({ method: 'POST', url, payload, cookies });
  assert.equal((await post('/api/v1/auth/setup', { code: CODE, password: PASSWORD })).statusCode, 409);
  assert.equal((await post('/api/v1/auth/setup/confirm', { code: CODE, totp: '000000' })).statusCode, 409);
  assert.equal((await post('/api/v1/auth/totp/enroll', { password: PASSWORD })).statusCode, 409);
});

test('desktop token: a wrong one is refused and locks after five tries', async (t) => {
  const { app } = await desktop(t);
  for (const url of ['/api/v1/auth/desktop', '/api/v1/auth/desktop?token=a&token=b', ...Array(3).fill(`/api/v1/auth/desktop?token=${TOKEN}x`)]) {
    const res = await app.inject(url);
    assert.equal(res.statusCode, 401);
    assert.equal(res.cookies.length, 0);
  }
  assert.equal((await app.inject(`/api/v1/auth/desktop?token=${TOKEN}`)).statusCode, 429);
});

test('without the variable there is no desktop sign-in; a short token stops the start', async (t) => {
  const { app } = await start(t);
  assert.equal((await app.inject(`/api/v1/auth/desktop?token=${TOKEN}`)).statusCode, 404);
  const status = (await app.inject('/api/v1/auth/status')).json();
  assert.equal(status.setup_required, true);
  assert.equal('desktop' in status, false);
  await assert.rejects(desktop(t, 'short'), /32 characters/);
});
