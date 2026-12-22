import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildApp } from '../server/app.js';
import { start, signedIn, code, PASSWORD, CODE } from './helpers.js';
import { totp, base32, unbase32 } from '../server/totp.js';

test('TOTP matches the RFC 6238 test vectors', () => {
  const secret = base32(Buffer.from('12345678901234567890'));
  assert.equal(unbase32(secret).toString(), '12345678901234567890');
  assert.equal(totp(secret, Math.floor(59 / 30), 8), '94287082');
  assert.equal(totp(secret, Math.floor(1111111109 / 30), 8), '07081804');
});

test('setup needs the setup code and confirms 2FA', async (t) => {
  const { app, clock } = await start(t);
  const post = (url, payload) => app.inject({ method: 'POST', url, payload });
  assert.equal((await app.inject('/api/v1/auth/status')).json().setup_required, true);
  assert.equal((await app.inject('/api/v1/auth/status')).json().min_password, 10);
  assert.equal((await post('/api/v1/auth/setup', { code: 'wrong', password: PASSWORD })).statusCode, 401);
  const setup = await post('/api/v1/auth/setup', { code: CODE, password: PASSWORD });
  assert.match(setup.json().otpauth_url, /^otpauth:\/\/totp\//);
  assert.match(setup.json().qr, /^data:image\/png/);
  assert.equal((await app.inject('/api/v1/auth/status')).json().setup_required, true, 'not before the code is confirmed');
  const confirm = await post('/api/v1/auth/setup/confirm', { code: CODE, totp: code(setup.json().secret, clock) });
  assert.equal(confirm.statusCode, 200);
  const [cookie] = confirm.cookies;
  assert.equal(cookie.httpOnly, true);
  assert.equal(cookie.sameSite, 'Strict');
  assert.equal(cookie.secure, undefined);
  assert.equal((await post('/api/v1/auth/setup', { code: CODE, password: PASSWORD })).statusCode, 409);
});

test('the generated setup code is private and removed after confirmation', async (t) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'jobinator-setup-'));
  const logs = [];
  const clock = { ms: Date.now() };
  const app = await buildApp({ dataDir, setupCode: null, print: (line) => logs.push(line), now: () => clock.ms });
  t.after(async () => { await app.close(); rmSync(dataDir, { recursive: true, force: true }); });
  const file = join(dataDir, 'setup-code');
  const generated = readFileSync(file, 'utf8');
  assert.match(generated, /^[0-9a-f]{16}$/);
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.ok(logs.every((line) => !line.includes(generated)));
  const setup = await app.inject({ method: 'POST', url: '/api/v1/auth/setup', payload: { code: generated, password: PASSWORD } });
  assert.equal(setup.statusCode, 200);
  const confirm = await app.inject({ method: 'POST', url: '/api/v1/auth/setup/confirm', payload: { code: generated, totp: code(setup.json().secret, clock) } });
  assert.equal(confirm.statusCode, 200);
  assert.equal(existsSync(file), false);
});

test('login needs the password and the TOTP code; the cookie is Secure behind https', async (t) => {
  const { app, clock, secret, call } = await signedIn(t);
  assert.equal((await call('PATCH', '/api/v1/settings', { app_url: 'https://jobs.example.org' })).status, 200);
  const login = (password, totpCode) => app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { password, totp: totpCode } });
  assert.equal((await login('wrong-password', code(secret, clock))).statusCode, 401);
  assert.equal((await login(PASSWORD, '000000')).statusCode, 401);
  const ok = await login(PASSWORD, code(secret, clock));
  assert.equal(ok.statusCode, 200);
  assert.equal(ok.cookies[0].secure, true);
  assert.equal((await login(PASSWORD, code(secret, clock))).statusCode, 401, 'a code works once');
});

test('five failures lock for 15 minutes', async (t) => {
  const { app, clock, secret } = await signedIn(t);
  const login = (password) => app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { password, totp: code(secret, clock) } });
  for (let i = 0; i < 5; i++) assert.equal((await login('wrong-password')).statusCode, 401);
  assert.equal((await login(PASSWORD)).statusCode, 429);
  const other = await app.inject({ method: 'POST', url: '/api/v1/auth/login', remoteAddress: '10.0.0.9', payload: { password: PASSWORD, totp: code(secret, clock) } });
  assert.notEqual(other.statusCode, 429, 'another address is not locked');
  clock.ms += 15 * 60 * 1000 + 1;
  assert.equal((await login(PASSWORD)).statusCode, 200);
});

test('nothing is reachable without login', async (t) => {
  const { app } = await signedIn(t);
  const urls = ['/api/v1/applications', '/api/v1/companies', '/api/v1/settings', '/api/v1/modules', '/api/v1/keys',
    '/api/v1/verwaltung/today', '/api/openapi.json', '/%61pi/v1/applications'];
  for (const url of urls) assert.equal((await app.inject(url)).statusCode, 401, url);
  const send = await app.inject({ method: 'POST', url: '/api/v1/postfach/applications/x/send' });
  assert.equal(send.statusCode, 401);
});

test('API keys: create, use, revoke; sending is for humans only', async (t) => {
  const { app, call } = await signedIn(t);
  const created = await call('POST', '/api/v1/keys', { name: 'Testgerät' });
  assert.equal(created.status, 201);
  const auth = { authorization: `Bearer ${created.body.key}` };
  assert.equal((await call('GET', '/api/v1/applications', undefined, auth)).status, 200);
  const listed = (await call('GET', '/api/v1/keys')).body;
  assert.ok(!JSON.stringify(listed).includes(created.body.key));
  assert.equal((await call('GET', '/api/v1/keys', undefined, auth)).status, 403, 'keys cannot manage keys');
  assert.equal((await call('POST', '/api/v1/keys', { name: 'x' }, auth)).status, 403);
  assert.equal((await call('POST', '/api/v1/auth/totp/enroll', { password: PASSWORD }, auth)).status, 403);
  assert.equal((await call('POST', '/api/v1/editor/wordcraft', {}, auth)).status, 403, 'only a person installs the editor');

  const company = (await call('POST', '/api/v1/companies', { name: 'Musterwerk GmbH' }, auth)).body;
  const application = (await call('POST', '/api/v1/applications', { company_id: company.id }, auth)).body;
  for (const [method, url, body] of [['POST', '/api/v1/applications', { company_id: company.id, status: 'sent' }],
    ['PATCH', `/api/v1/applications/${application.id}`, { status: 'sent' }]]) {
    assert.deepEqual(await call(method, url, body, auth), { status: 403, body: { error: 'human_only' } }, `${method} ${url}`);
  }
  assert.equal((await call('PATCH', `/api/v1/applications/${application.id}`, { status: 'sent' })).status, 200, 'a person may');
  assert.notEqual((await call('POST', '/api/v1/verwaltung/import?dry_run=true', undefined, auth)).status, 403, 'a key may import (the person confirms the preview)');
  const confirmed = await call('PATCH', `/api/v1/applications/${application.id}?user_confirmed=true`, { status: 'sent' }, auth);
  assert.equal(confirmed.status, 200, 'a key may mark it sent when the person said so');
  const sendUrl = `/api/v1/postfach/applications/${application.id}/send`;
  const byKey = await call('POST', sendUrl, undefined, auth);
  assert.deepEqual([byKey.status, byKey.body], [403, { error: 'human_only' }]);
  const byHuman = await call('POST', sendUrl);
  assert.equal(byHuman.status, 400, 'the session passes the guard and reaches validation');

  assert.equal((await call('DELETE', `/api/v1/keys/${created.body.id}`)).status, 204);
  assert.equal((await call('GET', '/api/v1/applications', undefined, auth)).status, 401);
  assert.equal((await app.inject({ url: '/api/v1/applications', headers: { authorization: 'Bearer nonsense' } })).statusCode, 401);
});

test('2FA can be re-enrolled with the password', async (t) => {
  const { clock, secret, call } = await signedIn(t);
  assert.equal((await call('POST', '/api/v1/auth/totp/enroll', { password: 'wrong-password' })).status, 401);
  const next = (await call('POST', '/api/v1/auth/totp/enroll', { password: PASSWORD })).body.secret;
  assert.notEqual(next, secret);
  assert.equal((await call('POST', '/api/v1/auth/totp/confirm', { totp: code(next, clock) })).status, 200);
  clock.ms += 30000;
  assert.equal((await call('POST', '/api/v1/auth/login', { password: PASSWORD, totp: code(next, clock) })).status, 200);
});

test('secrets never reach the change log', async (t) => {
  const { dataDir, secret, call } = await signedIn(t);
  await call('POST', '/api/v1/keys', { name: 'x' });
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(`${dataDir}/jobinator.sqlite`);
  const log = JSON.stringify(db.prepare('SELECT data FROM changes').all());
  db.close();
  assert.ok(!log.includes(secret));
  assert.doesNotMatch(log, /password_hash|totp_secret|key_hash/);
});

test('app QR code: only for an https address, only with a session', async (t) => {
  const { app, call } = await signedIn(t);
  const qr = async () => (await call('GET', '/api/v1/auth/app-qr')).body.qr;
  await call('PATCH', '/api/v1/settings', { app_url: 'http://192.168.1.10:8743' });
  assert.equal(await qr(), null);
  await call('PATCH', '/api/v1/settings', { app_url: 'https://jobs.example.org' });
  assert.match(await qr(), /^data:image\/png;base64,/);
  const key = (await call('POST', '/api/v1/keys', { name: 'agent' })).body.key;
  assert.equal((await call('GET', '/api/v1/auth/app-qr', undefined, { authorization: `Bearer ${key}` })).status, 403);
  assert.equal((await app.inject({ url: '/api/v1/auth/app-qr' })).statusCode, 401);
});
