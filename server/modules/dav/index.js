// Calendar and contacts, one way: Jobinator → a CalDAV calendar and a CardDAV address book (e.g. Synology).
// Every few minutes the wanted files are compared with what was last written (dav_items); only differences travel.
import { createHash } from 'node:crypto';
import { createTable } from '../../db.js';
import { getSettings, httpError } from '../../records.js';
import { createSecrets } from '../../secrets.js';
import { discover, request } from './client.js';
import { desired } from './content.js';

export const id = 'dav';
const INTERVAL = 5 * 60 * 1000;
const SETTINGS = 'dav_settings';
const FLAGS = ['send_events', 'send_tasks', 'send_followups', 'send_contacts'];

export function migrate(db) {
  createTable(db, SETTINGS, ['url', 'username', 'password_sealed', 'card_url', 'card_username', 'card_password_sealed',
    'event_url', 'task_url', 'task_vtodo', 'book_url', ...FLAGS, 'last_sync_at', 'last_error']);
  // what this instance has written; no updated_at on purpose: it never travels to another device
  db.exec('CREATE TABLE IF NOT EXISTS dav_items (id TEXT PRIMARY KEY, href TEXT NOT NULL, etag TEXT, hash TEXT NOT NULL)');
}

const str = (maxLength) => ({ type: 'string', maxLength });
const bool = { type: 'boolean' };
const object = (properties) => ({ type: 'object', additionalProperties: false, properties });
const originOf = (url) => { try { return new URL(url).origin; } catch { return null; } };

/** A typed-in server address: http(s), no user in it, with a trailing slash. */
function address(value) {
  let url;
  try { url = new URL(value.trim()); } catch { throw httpError(400, 'davInvalidUrl'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw httpError(400, 'davInvalidUrl');
  return url.href.replace(/\/?$/, '/');
}

// Synology serves both beside each other
const cardUrlOf = (row) => row?.card_url || (row?.url?.includes('/caldav/') ? row.url.replace('/caldav/', '/carddav/') : '');

export function routes(app, { db, store, dataDir, modules, fetch, primary }) {
  const schema = { tags: [id] };
  const human = { config: { sessionOnly: true }, schema };
  const settings = () => store.list(SETTINGS)[0];
  const enabled = () => getSettings(store, modules).modules.dav;
  let running, closing = false;

  const view = (row = {}) => ({
    url: row.url ?? '', username: row.username ?? '', has_password: Boolean(row.password_sealed),
    card_url: row.card_url ?? '', card_default: cardUrlOf({ url: row.url }), card_username: row.card_username ?? '', has_card_password: Boolean(row.card_password_sealed),
    event_url: row.event_url ?? '', task_url: row.task_url ?? '', book_url: row.book_url ?? '',
    ...Object.fromEntries(FLAGS.map((f) => [f, row[f] !== 0])),
    last_sync_at: row.last_sync_at ?? null, last_error: row.last_error ?? null,
  });

  /** The connection for 'caldav' or 'carddav', or null when it is not set up. */
  function connection(row, kind) {
    const card = kind === 'carddav';
    const url = card ? cardUrlOf(row) : row?.url;
    // the main sign-in only goes to its own server
    const shared = !card || (!!row?.url && originOf(url) === originOf(row.url));
    const sealed = (card && row?.card_password_sealed) || (shared ? row?.password_sealed : null);
    const username = (card && row?.card_username) || (shared ? row?.username : null);
    if (!url || !sealed || !username) return null;
    const password = createSecrets(dataDir).open(Buffer.from(sealed, 'base64')).toString('utf8');
    return { url, fetch, origin: originOf(url), username, password };
  }

  const forget = (itemId) => db.prepare('DELETE FROM dav_items WHERE id = ?').run(itemId);

  async function run(row) {
    const wanted = desired(db, row, getSettings(store, modules).app_url);
    const known = new Map(db.prepare('SELECT * FROM dav_items').all().map((k) => [k.id, k]));
    const connections = [connection(row, 'caldav'), connection(row, 'carddav')].filter(Boolean);
    const connectionFor = (href) => connections.find((c) => c.origin === originOf(href));
    let failure = null;
    // one failed file does not stop the others; a refused login or a dead server does
    const attempt = async (work) => {
      if (closing) return false;
      try { await work(); } catch (error) {
        failure = error.statusCode ? error.message : 'davFailed';
        return !['davAuth', 'davUnreachable', 'davCertificate'].includes(failure);
      }
      return true;
    };
    async function remove(old) {
      const conn = connectionFor(old.href);
      if (conn) { // another server now: the password never goes to the old one
        const { status } = await request(conn, old.href, { method: 'DELETE' });
        if (status >= 300 && status !== 404 && status !== 410) throw httpError(502, `HTTP ${status}`);
      }
      forget(old.id);
    }
    async function write(item, hash) {
      const old = known.get(item.id);
      if (old && old.href !== item.url) await remove(old); // another calendar was chosen
      const conn = connectionFor(item.url);
      if (!conn) return;
      const response = await request(conn, item.url, { method: 'PUT', body: item.body,
        headers: { 'content-type': `${item.type === 'VCARD' ? 'text/vcard' : 'text/calendar'}; charset=utf-8` } });
      if (response.status >= 300) throw httpError(502, `HTTP ${response.status}`);
      db.prepare('INSERT OR REPLACE INTO dav_items (id, href, etag, hash) VALUES (?, ?, ?, ?)')
        .run(item.id, item.url, response.headers.etag ?? null, hash);
    }

    const keep = new Set(wanted.map((w) => w.id));
    let go = true;
    for (const old of known.values()) {
      if (go && !keep.has(old.id)) go = await attempt(() => remove(old));
    }
    // shortcut: a file deleted in the calendar itself comes back only when its record changes; add a PROPFIND comparison if that bites.
    for (const item of wanted) {
      const hash = createHash('sha256').update(item.body).digest('hex');
      const old = known.get(item.id);
      if (go && (old?.hash !== hash || old.href !== item.url)) go = await attempt(() => write(item, hash));
    }
    if (closing) return;
    // status only: past the change log
    if (failure) db.prepare(`UPDATE ${SETTINGS} SET last_error = ? WHERE id = ?`).run(failure, row.id);
    else db.prepare(`UPDATE ${SETTINGS} SET last_error = NULL, last_sync_at = ? WHERE id = ?`).run(new Date().toISOString(), row.id);
  }

  // never two runs at once; a paired device leaves the work to its hub
  async function sync() {
    const row = settings();
    if (!primary() || !row?.password_sealed || (!row.event_url && !row.task_url && !row.book_url)) return;
    await (running ??= run(row).finally(() => { running = undefined; }));
  }

  const timer = process.env.NODE_TEST_CONTEXT ? null : setInterval(() => {
    if (!closing && enabled()) sync().catch(() => {});
  }, INTERVAL);
  timer?.unref();
  app.addHook('onClose', async () => {
    closing = true;
    if (timer) clearInterval(timer);
    await running?.catch(() => {});
  });

  app.get('/settings', { schema }, () => view(settings()));

  app.put('/settings', { ...human, schema: { ...schema, body: object({
    url: str(2048), username: str(200), password: str(500), card_url: str(2048), card_username: str(200), card_password: str(500),
    event_url: str(2048), task_url: str(2048), task_vtodo: bool, book_url: str(2048), ...Object.fromEntries(FLAGS.map((f) => [f, bool])) }) } },
  (request) => {
    const { password, card_password, ...data } = request.body;
    return store.tx(() => {
      const row = settings();
      const seal = (value) => createSecrets(dataDir).seal(Buffer.from(value)).toString('base64');
      // an empty address switches the calendar off and forgets the password
      if (data.url === '') Object.assign(data, { password_sealed: null, event_url: '', task_url: '' });
      else if (data.url !== undefined) data.url = address(data.url);
      if (data.card_url) data.card_url = address(data.card_url);
      // a password belongs to the address it was given for: a new server without a new one drops it
      if (row?.url && data.url && originOf(data.url) !== originOf(row.url)) {
        Object.assign(data, { password_sealed: null, card_password_sealed: null, event_url: '', task_url: '', book_url: '' });
      }
      const cardBefore = cardUrlOf(row);
      const cardAfter = cardUrlOf({ ...row, ...data });
      if (cardBefore && originOf(cardAfter) !== originOf(cardBefore)) {
        Object.assign(data, { card_password_sealed: null, book_url: '' });
      }
      if (password) data.password_sealed = seal(password);
      if (card_password) data.card_password_sealed = seal(card_password);
      // chosen collections must be on the server the password is for
      const next = { ...row, ...data };
      for (const [key, url] of [['event_url', next.url], ['task_url', next.url], ['book_url', cardUrlOf(next)]]) {
        if (data[key] && originOf(data[key]) !== originOf(url)) throw httpError(400, 'davForeign');
      }
      data.last_error = null;
      return view(row ? store.update(SETTINGS, row.id, data) : store.insert(SETTINGS, data));
    });
  });

  app.post('/connect', { ...human, schema: { ...schema, body: object({ kind: { enum: ['caldav', 'carddav'] } }) } }, async (request) => {
    const { kind } = request.body;
    const conn = connection(settings(), kind);
    if (!conn) throw httpError(409, 'davNotConfigured');
    return discover(conn, conn.url, kind);
  });

  app.post('/sync', { ...human, schema: { ...schema, summary: 'Write changes to the calendar and address book now' } }, async () => {
    await sync();
    return view(settings());
  });
}
