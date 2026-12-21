import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import QRCode from 'qrcode';
import { newSecret, verifyTotp } from './totp.js';
import { getSettings, httpError } from './records.js';

const COOKIE = 'jobinator_session';
const SESSION_MS = 7 * 24 * 3600 * 1000;
const LOCK_MS = 15 * 60 * 1000;
const MAX_FAILED = 5;
const MIN_PASSWORD = 10;

const sha256 = (s) => createHash('sha256').update(s).digest('hex');
const same = (a, b) => timingSafeEqual(Buffer.from(sha256(a)), Buffer.from(sha256(b)));
// shortcut: scryptSync blocks the server for some ms, which also rules out parallel guessing; fine for one user.
const hashPassword = (password, salt = randomBytes(16).toString('hex')) => `${salt}:${scryptSync(password, salt, 64).toString('hex')}`;
const checkPassword = (password, stored) => same(hashPassword(password, stored.split(':')[0]), stored);

const str = (minLength = 1) => ({ type: 'string', minLength, maxLength: 200 });
const body = (properties) => ({ type: 'object', required: Object.keys(properties), additionalProperties: false, properties });

/** `desktopToken`: the desktop app signs its own window in with it, there is no password there (docs/desktop.md). */
export function createAuth({ db, store, now, desktopToken }) {
  if (desktopToken && desktopToken.length < 32) throw new Error('JOBINATOR_DESKTOP_TOKEN needs at least 32 characters');
  const account = () => store.list('account')[0];
  const setupRequired = () => !account()?.confirmed;

  // Failed attempts count per client address, so a stranger cannot lock the owner out.
  // shortcut: kept in memory, a restart forgets them.
  const throttle = new Map();
  const checkLock = (ip) => {
    if ((throttle.get(ip)?.until ?? 0) > now()) throw httpError(429, 'locked');
  };
  const fail = (ip, message) => {
    const failed = (throttle.get(ip)?.failed ?? 0) + 1;
    throttle.set(ip, failed >= MAX_FAILED ? { failed: 0, until: now() + LOCK_MS } : { failed, until: 0 });
    throw httpError(401, message);
  };
  const succeed = (ip) => throttle.delete(ip);

  function startSession(reply, lasts = SESSION_MS, secure = getSettings(store, []).app_url.startsWith('https')) {
    const token = randomBytes(32).toString('base64url');
    db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now());
    db.prepare('INSERT INTO sessions VALUES (?, ?)').run(sha256(token), now() + lasts);
    reply.setCookie(COOKIE, token, { path: '/', httpOnly: true, sameSite: 'strict', maxAge: lasts / 1000, secure });
  }

  /** @returns {'session'|'key'|null} */
  function identify(request) {
    const header = request.headers.authorization;
    if (header) {
      const key = header.startsWith('Bearer ') && store.list('api_keys', { key_hash: sha256(header.slice(7)) })[0];
      if (!key) return null;
      // once a day is enough, and keeps the change log small
      const day = new Date(now()).toISOString().slice(0, 10);
      if (key.last_used_at !== day) store.update('api_keys', key.id, { last_used_at: day });
      return 'key';
    }
    const token = request.cookies[COOKIE];
    const session = token && db.prepare('SELECT 1 FROM sessions WHERE token_hash = ? AND expires_at > ?').get(sha256(token), now());
    return session ? 'session' : null;
  }

  async function enrollment(secret) {
    const url = `otpauth://totp/Jobinator?secret=${secret}&issuer=Jobinator`;
    return { secret, otpauth_url: url, qr: await QRCode.toDataURL(url) };
  }

  function routes(app, setupCode, finishSetup) {
    const open = { config: { public: true } };
    const sessionOnly = { config: { sessionOnly: true } };
    const checkSetup = (ip, code) => {
      if (desktopToken || !setupRequired()) throw httpError(409, 'already set up');
      checkLock(ip);
      if (!same(code, setupCode)) fail(ip, 'wrong setup code');
    };

    app.get('/api/v1/auth/status', open, (request) => ({
      setup_required: !desktopToken && setupRequired(),
      min_password: MIN_PASSWORD,
      authenticated: identify(request) !== null,
      language: getSettings(store, []).language,
      ...(desktopToken && { desktop: true }),
    }));

    app.get('/api/v1/auth/desktop', { ...open, schema: { hide: true } }, (request, reply) => {
      if (!desktopToken) throw httpError(404, 'not found');
      checkLock(request.ip);
      if (!same(String(request.query.token), desktopToken)) fail(request.ip, 'wrong token');
      succeed(request.ip);
      // The window stays open for days and has no login to fall back to; each start of the app signs in anew.
      // Plain http on 127.0.0.1, so never a Secure cookie.
      startSession(reply, 365 * 24 * 3600 * 1000, false);
      return reply.redirect('/');
    });

    app.post('/api/v1/auth/setup', { ...open, schema: { body: body({ code: str(), password: str(MIN_PASSWORD) }) } }, async (request) => {
      checkSetup(request.ip, request.body.code);
      const secret = newSecret();
      const data = { password_hash: hashPassword(request.body.password), totp_secret: secret, confirmed: false };
      if (account()) store.update('account', account().id, data);
      else store.insert('account', data);
      return enrollment(secret);
    });

    app.post('/api/v1/auth/setup/confirm', { ...open, schema: { body: body({ code: str(), totp: str() }) } }, (request, reply) => {
      checkSetup(request.ip, request.body.code);
      const user = account();
      const step = user && verifyTotp(user.totp_secret, request.body.totp, now());
      if (!step) fail(request.ip, 'wrong code');
      store.update('account', user.id, { confirmed: true, totp_step: step });
      finishSetup();
      succeed(request.ip);
      startSession(reply);
      return { ok: true };
    });

    app.post('/api/v1/auth/login', { ...open, schema: { body: body({ password: str(), totp: str() }) } }, (request, reply) => {
      if (setupRequired()) throw httpError(409, 'setup required');
      checkLock(request.ip);
      const user = account();
      const passwordOk = checkPassword(request.body.password, user.password_hash);
      const step = verifyTotp(user.totp_secret, request.body.totp, now(), Number(user.totp_step));
      if (!passwordOk || !step) fail(request.ip, 'wrong password or code');
      store.update('account', user.id, { totp_step: step });
      succeed(request.ip);
      startSession(reply);
      return { ok: true };
    });

    app.post('/api/v1/auth/logout', sessionOnly, (request, reply) => {
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(request.cookies[COOKIE]));
      reply.clearCookie(COOKIE, { path: '/' });
      return { ok: true };
    });

    // Re-enrolling 2FA: the old secret stays valid until the new one is confirmed.
    app.post('/api/v1/auth/totp/enroll', { ...sessionOnly, schema: { body: body({ password: str() }) } }, async (request) => {
      if (desktopToken) throw httpError(409, 'no password in the desktop app');
      checkLock(request.ip);
      if (!checkPassword(request.body.password, account().password_hash)) fail(request.ip, 'wrong password');
      const secret = newSecret();
      store.update('account', account().id, { totp_pending: secret });
      return enrollment(secret);
    });

    app.post('/api/v1/auth/totp/confirm', { ...sessionOnly, schema: { body: body({ totp: str() }) } }, (request) => {
      checkLock(request.ip);
      const user = account();
      const step = user.totp_pending && verifyTotp(user.totp_pending, request.body.totp, now());
      if (!step) fail(request.ip, 'wrong code');
      store.update('account', user.id, { totp_secret: user.totp_pending, totp_pending: null, totp_step: step });
      db.prepare('DELETE FROM sessions WHERE token_hash != ?').run(sha256(request.cookies[COOKIE]));
      succeed(request.ip);
      return { ok: true };
    });

    // QR code of the app address, to open it on a phone; only for https, which a home screen app needs
    app.get('/api/v1/auth/app-qr', sessionOnly, async () => {
      const url = getSettings(store, []).app_url;
      return { qr: url.startsWith('https://') ? await QRCode.toDataURL(url) : null };
    });

    const view = ({ id, name, prefix, created_at, last_used_at }) => ({ id, name, prefix, created_at, last_used_at });
    app.get('/api/v1/keys', sessionOnly, () => store.list('api_keys').map(view));
    app.post('/api/v1/keys', { ...sessionOnly, schema: { body: body({ name: str() }) } }, (request, reply) => {
      const key = `jbn_${randomBytes(32).toString('base64url')}`;
      const row = store.insert('api_keys', { name: request.body.name, prefix: key.slice(0, 8), key_hash: sha256(key) });
      reply.code(201);
      return { ...view(row), key }; // shown this once only
    });
    app.delete('/api/v1/keys/:id', sessionOnly, (request, reply) => {
      if (!store.remove('api_keys', request.params.id)) throw httpError(404, 'not found');
      return reply.code(204).send();
    });
  }

  return { identify, routes, setupRequired };
}
