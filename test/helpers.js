import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { buildApp } from '../server/app.js';
import { totp, stepAt } from '../server/totp.js';

export const PASSWORD = 'fiktives-passwort-1';
export const CODE = 'test-setup-code';

/** An app on a fresh data folder with a controllable clock, cleaned up after the test. */
/** @param {{ ai?: import('../server/ai.js').Ai, wordcraftDir?: string, mail?: object, fetch?: Function, browser?: object }} [options] */
export async function start(t, dataDir, { ai, wordcraftDir, mail, fetch, browser, search } = {}) {
  if (!dataDir) {
    dataDir = mkdtempSync(path.join(tmpdir(), 'jobinator-'));
    t.after(() => rmSync(dataDir, { recursive: true, force: true }));
  }
  const clock = { ms: Date.now() };
  const app = await buildApp({ dataDir, setupCode: CODE, now: () => clock.ms, print() {}, ai, wordcraftDir, mail, fetch, browser, search });
  t.after(() => app.close().catch(() => {}));
  return { app, clock, dataDir };
}

export const code = (secret, clock) => totp(secret, stepAt(clock.ms));

/** Set the account up; returns the TOTP secret, the session cookie and a request function. */
export async function signedIn(t, options) {
  const ctx = await start(t, undefined, options);
  const { app, clock } = ctx;
  const setup = await app.inject({ method: 'POST', url: '/api/v1/auth/setup', payload: { code: CODE, password: PASSWORD } });
  const { secret } = setup.json();
  const confirm = await app.inject({ method: 'POST', url: '/api/v1/auth/setup/confirm', payload: { code: CODE, totp: code(secret, clock) } });
  const cookies = { jobinator_session: confirm.cookies[0].value };
  clock.ms += 30000; // a TOTP code works only once
  const call = async (method, url, payload, headers) => {
    const res = await app.inject({ method, url, payload, headers, cookies: headers?.authorization ? {} : cookies });
    return { status: res.statusCode, body: res.body ? res.json() : null };
  };
  return { ...ctx, secret, cookies, call };
}
