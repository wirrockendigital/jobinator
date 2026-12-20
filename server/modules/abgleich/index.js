// Sync between a hub (the Docker app) and its devices (the desktop app). A device pairs once with a code, gets a token
// and the hub's secret.key, then pushes its own changes and pulls the others. The hub only ever answers.
//
// POST /sync { schema, device, since, rows: [{ table, row }] } → { rows, seq, more }   (whole rows, deleted ones too)
// PUT /files/:id  stages the bytes; they take effect when a `files` row with their sha256 is accepted.
// GET /files/:id[?sha256=]  the bytes, or those of a version that lost a conflict.
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { copyFileSync, existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createTable, SCHEMA_VERSION } from '../../db.js';
import { getSettings, httpError } from '../../records.js';
import { createSecrets, replaceKey } from '../../secrets.js';
import { BUILT_IN } from '../studio/index.js';

export const id = 'abgleich';
// Turning it off would hide "disconnect", and the switch itself is synced.
export const alwaysOn = true;
const DEVICES = 'abgleich_devices';
const CONFLICTS = 'abgleich_conflicts';
const PUSH_ROWS = 200;
const PULL_ROWS = 500;
// Bytes per file (tests lower it). Larger ones stay where they are; their row still syncs.
export const limits = { file: 200 * 1024 * 1024 };
const SYNC_LIMIT = 50 * 1024 * 1024;
const CODE_MS = 10 * 60 * 1000;
const PREFIX = '/api/v1/abgleich';

// Tables that stay on their instance; every other table with an updated_at column is synced.
const OWN_TABLES = new Set(['account', 'api_keys', 'gespraeche_shares', DEVICES]);
// Poll state of background services, written past the change log (db.prepare UPDATE in the module): stays local.
const LOCAL_COLUMNS = {
  automation_hooks: ['last_seq', 'last_status', 'last_sent_at', 'last_error', 'failures', 'failed_at'],
  dav_settings: ['last_sync_at', 'last_error'],
  links_shlink: ['last_poll_at', 'last_error'],
  postfach_accounts: ['uid_validity', 'last_uid', 'last_check_at', 'last_error'],
};
const SEALED = /_sealed$|_hash$|^totp_/;

export function migrate(db) {
  createTable(db, DEVICES, ['name', 'device', 'token_hash', 'last_sync_at']);
  createTable(db, CONFLICTS, ['entity', 'entity_id', 'label', 'lost']);
}

const sha256 = (data) => createHash('sha256').update(data).digest('hex');
const isUuid = (s) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(s);
const str = (maxLength, minLength = 1) => ({ type: 'string', minLength, maxLength });
const object = (properties) => ({ type: 'object', additionalProperties: false, required: Object.keys(properties), properties });
/** Same content apart from the timestamps and the local columns. */
const same = (table, a, b) => Object.keys(a).every((k) => k === 'created_at' || k === 'updated_at'
  || LOCAL_COLUMNS[table]?.includes(k) || !(k in b) || a[k] === b[k]);

export function routes(app, ctx) {
  const { db, store, modules, dataDir, files } = ctx;
  const tags = [id];
  const human = { config: { sessionOnly: true }, schema: { tags } };
  const own = db.prepare("SELECT value FROM meta WHERE key = 'device'").get().value;
  const filesDir = path.join(dataDir, 'files');

  // ---- tables and rows ----
  const columns = new Map(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()
    .map(({ name }) => [name, db.prepare(`PRAGMA table_info(${name})`).all().map((c) => c.name)])
    .filter(([name, cols]) => !OWN_TABLES.has(name) && cols.includes('updated_at')));
  const rowOf = (table, rowId) => db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(rowId);
  const stays = (table, row) => table === 'settings' && row.key === 'app_url';
  const wire = (table, row) => Object.fromEntries(Object.entries(row).filter(([k]) => !LOCAL_COLUMNS[table]?.includes(k)));

  /** A row from the other side: column names end up in SQL and file ids in paths. */
  function checked({ table, row } = {}) {
    const known = columns.get(table);
    const ok = known && row && typeof row.id === 'string' && typeof row.updated_at === 'string' && typeof row.created_at === 'string'
      && Object.entries(row).every(([k, v]) => known.includes(k) && (v === null || ['string', 'number'].includes(typeof v)))
      && (table !== 'files' || (isUuid(row.id) && /^[0-9a-f]{64}$/.test(row.sha256)));
    if (!ok) throw httpError(400, 'invalid row');
    return { table, row: wire(table, row) };
  }

  /** Distinct synced records in `changes`, oldest first. `seq`: everything up to here is covered. */
  function changedSince(since, where, device, limit = Infinity) {
    const found = new Map();
    let seq = since, more = false;
    for (const change of db.prepare(`SELECT seq, entity, entity_id FROM changes WHERE seq > ? AND device ${where} ? ORDER BY seq`).iterate(since, device)) {
      const key = `${change.entity} ${change.entity_id}`;
      if (columns.has(change.entity) && !found.has(key)) {
        if (found.size >= limit) { more = true; break; }
        found.set(key, change);
      }
      seq = change.seq;
    }
    const rows = [...found.values()].flatMap(({ entity, entity_id }) => {
      const row = rowOf(entity, entity_id);
      return row && !stays(entity, row) ? [{ table: entity, row: wire(entity, row) }] : [];
    });
    return { rows, seq, more, keys: found };
  }

  // ---- file bytes ----
  const fileOf = (fileId, suffix = '') => path.join(filesDir, fileId + suffix);
  const bytesAt = (file) => (existsSync(file) ? readFileSync(file) : null);
  const hasSha = (file, sha) => { const bytes = bytesAt(file); return Boolean(bytes) && sha256(bytes) === sha; };
  function writeBytes(file, bytes) {
    writeFileSync(`${file}.part`, bytes, { mode: 0o600 });
    renameSync(`${file}.part`, file);
  }

  // ---- hub ----
  /** Keeps the losing version (without sealed columns), and for a file its bytes. */
  function keepLost(table, row) {
    const lost = JSON.stringify(Object.fromEntries(Object.entries(row).filter(([k]) => !SEALED.test(k) && !LOCAL_COLUMNS[table]?.includes(k))));
    if (store.list(CONFLICTS, { entity: table, entity_id: row.id }).some((c) => c.lost === lost)) return; // a repeated request
    const label = row.title ?? row.name ?? row.subject ?? row.label ?? row.statement ?? row.key ?? null;
    store.insert(CONFLICTS, { entity: table, entity_id: row.id, label: label === null ? null : String(label).slice(0, 200), lost });
  }

  function accept({ table, row }, device, since) {
    const local = rowOf(table, row.id);
    const isFile = table === 'files';
    const staged = isFile && fileOf(row.id, '.in');
    if (stays(table, row)) return;
    if (local && !same(table, row, local)) {
      // only a change the device had not seen is a conflict; otherwise its version is simply the newer one, whatever its clock says
      const concurrent = db.prepare('SELECT 1 FROM changes WHERE entity = ? AND entity_id = ? AND seq > ? AND device != ? LIMIT 1')
        .get(table, row.id, since, device);
      if (concurrent && !(row.updated_at > local.updated_at)) {
        if (isFile && hasSha(staged, row.sha256)) renameSync(staged, fileOf(row.id, `.${row.sha256}`));
        return keepLost(table, row);
      }
      if (concurrent) {
        if (isFile && local.sha256 !== row.sha256 && existsSync(fileOf(row.id))) copyFileSync(fileOf(row.id), fileOf(row.id, `.${local.sha256}`));
        keepLost(table, local);
      }
    } else if (local) return;
    store.put(table, row, device);
    if (isFile && hasSha(staged, row.sha256)) renameSync(staged, fileOf(row.id));
    // two instances may each have created the same setting: the newer one stays
    if (table === 'settings' && !row.deleted_at) {
      const [, ...older] = store.list('settings', { key: row.key }).sort((a, b) => b.updated_at.localeCompare(a.updated_at));
      for (const { id: rowId } of older) store.remove('settings', rowId);
    }
  }

  let pairing; // shortcut: the open pairing code lives in memory, a restart forgets it
  const clientState = () => {
    const row = db.prepare("SELECT value FROM meta WHERE key = 'abgleich'").get();
    return row && JSON.parse(row.value);
  };
  const writeState = (state) => db.prepare("INSERT OR REPLACE INTO meta VALUES ('abgleich', ?)").run(JSON.stringify(state));
  const enabledHub = () => !clientState() && getSettings(store, modules).modules.abgleich;

  const paired = async (request, reply) => {
    if (!enabledHub()) return reply.code(404).send({ error: 'not a hub' });
    const token = request.headers['x-jobinator-device'];
    request.peer = typeof token === 'string' && store.list(DEVICES, { token_hash: sha256(token) })[0];
    if (!request.peer) return reply.code(401).send({ error: 'unauthorized' });
  };
  // The token is checked before the body is read.
  const peer = { config: { public: true }, onRequest: paired };

  app.post('/pair', { config: { public: true }, schema: { tags, body: object({ code: str(20), name: str(200) }) } }, (request, reply) => {
    if (!enabledHub()) return reply.code(404).send({ error: 'not a hub' });
    const open = pairing && Date.parse(pairing.expires_at) > Date.now();
    if (!open || !timingSafeEqual(Buffer.from(sha256(request.body.code)), Buffer.from(sha256(pairing.code)))) {
      if (open && ++pairing.failed >= 5) pairing = undefined;
      return reply.code(401).send({ error: 'wrong code' });
    }
    pairing = undefined;
    createSecrets(dataDir); // makes sure the key exists
    const token = randomBytes(32).toString('base64url');
    store.insert(DEVICES, { name: request.body.name, token_hash: sha256(token) });
    return { token, key: readFileSync(path.join(dataDir, 'secret.key')).toString('base64'), hub: own, schema: SCHEMA_VERSION };
  });

  app.post('/sync', { ...peer, bodyLimit: SYNC_LIMIT, schema: { tags } }, (request, reply) => {
    const { schema, device, since, rows } = request.body ?? {};
    if (schema !== SCHEMA_VERSION) return reply.code(409).send({ error: 'schema', hub: SCHEMA_VERSION });
    if (typeof device !== 'string' || !device || device === own || !Number.isInteger(since) || !Array.isArray(rows)) throw httpError(400, 'invalid request');
    const incoming = rows.map(checked);
    return store.tx(() => {
      // a hub put back from a backup is behind what the device has seen: deliver everything again
      const from = since > (db.prepare('SELECT max(seq) AS seq FROM changes').get().seq ?? 0) ? 0 : since;
      for (const item of incoming) {
        accept(item, device, since);
        if (item.table === 'files') rmSync(fileOf(item.row.id, '.in'), { force: true }); // staged bytes are used up or refused
      }
      db.prepare(`UPDATE ${DEVICES} SET device = ?, last_sync_at = ? WHERE id = ?`).run(device, new Date().toISOString(), request.peer.id);
      const { keys, ...answer } = changedSince(from, '!=', device, PULL_ROWS);
      return answer;
    });
  });

  const fileParams = { type: 'object', properties: { id: { type: 'string', pattern: '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' } } };
  app.register(async (scope) => {
    scope.addContentTypeParser('application/octet-stream', { parseAs: 'buffer' }, (request, body, done) => done(null, body));
    scope.put('/files/:id', { ...peer, bodyLimit: limits.file, schema: { tags, params: fileParams } }, (request, reply) => {
      if (!Buffer.isBuffer(request.body)) throw httpError(400, 'empty body');
      // staged beside the file: nothing is overwritten until the row is accepted
      writeBytes(fileOf(request.params.id, '.in'), request.body);
      return reply.code(204).send();
    });
  });
  app.get('/files/:id', { ...peer, schema: { tags, params: fileParams, querystring: { type: 'object', properties: { sha256: { type: 'string', pattern: '^[0-9a-f]{64}$' } } } } }, (request, reply) => {
    const { id: fileId } = request.params;
    const old = request.query.sha256 && fileOf(fileId, `.${request.query.sha256}`);
    const file = old && existsSync(old) ? old : rowOf('files', fileId) && fileOf(fileId);
    const bytes = file && bytesAt(file);
    if (!bytes) return reply.code(404).send({ error: 'not found' });
    return reply.type('application/octet-stream').send(bytes);
  });

  // ---- device ----
  /** A request to the hub. Errors carry a short fixed code. */
  async function hub(url, pathname, { method = 'GET', token, json, bytes } = {}) {
    const { origin } = new URL(url);
    let response;
    try {
      response = await ctx.fetch(`${url}${PREFIX}${pathname}`, {
        method,
        body: json ? JSON.stringify(json) : bytes,
        limit: Math.max(limits.file, SYNC_LIMIT),
        trustedOrigin: origin, // typed in by the user, usually on the home network
        checkUrl: (next) => { if (new URL(next).origin !== origin) throw new Error('redirect'); },
        headers: {
          ...(token && { 'x-jobinator-device': token }),
          ...(json && { 'content-type': 'application/json' }),
          ...(bytes && { 'content-type': 'application/octet-stream', 'content-length': String(bytes.length) }),
        },
      });
    } catch {
      throw Object.assign(new Error('unreachable'), { code: 'HUB' });
    }
    if (response.status >= 200 && response.status < 300) return response;
    let body = {};
    try { body = JSON.parse(response.text()); } catch { /* not our hub */ }
    const message = body.error === 'schema' ? 'schema' : response.status === 401 ? 'unauthorized' : `HTTP ${response.status}`;
    throw Object.assign(new Error(message), { code: 'HUB', status: response.status, hubSchema: body.hub });
  }

  let closing = false;

  /** Saves progress, unless the device was disconnected meanwhile. */
  function save(state, patch) {
    if (closing || clientState()?.token !== state.token) throw Object.assign(new Error('disconnected'), { code: 'HUB' });
    writeState(Object.assign(state, patch));
  }

  async function syncOnce() {
    const state = clientState();
    if (!state) return;
    try {
      const token = createSecrets(dataDir).open(Buffer.from(state.token, 'base64')).toString('utf8');
      let refused; // a file the hub did not take
      for (;;) {
        const pending = changedSince(state.push, '=', own);
        let answer;
        for (let from = 0; ; from += PUSH_ROWS) {
          const rows = pending.rows.slice(from, from + PUSH_ROWS);
          for (const { table, row } of rows) {
            const bytes = table === 'files' && !row.deleted_at && bytesAt(fileOf(row.id));
            if (!bytes || bytes.length > limits.file) continue;
            try {
              await hub(state.url, `/files/${row.id}`, { method: 'PUT', token, bytes });
            } catch (error) {
              if (error.status !== 413) throw error;
              refused = row.name;
            }
          }
          const response = await hub(state.url, '/sync', { method: 'POST', token, json: { schema: SCHEMA_VERSION, device: own, since: state.pull, rows } });
          answer = JSON.parse(response.text());
          // lower than asked: the hub was restored and answers from the start, so the next batch asks from there too
          save(state, answer.seq < state.pull ? { pull: 0 } : {});
          // what comes back before everything is pushed is asked for again with the last batch
          if (from + PUSH_ROWS >= pending.rows.length) break;
        }
        save(state, { push: pending.seq });

        const incoming = answer.rows.map(checked).filter(({ table, row }) => !stays(table, row));
        const changedHere = () => changedSince(state.push, '=', own).keys;
        const busy = changedHere();
        const wanted = new Map(); // bytes first, so a row never points at a missing file
        for (const { table, row } of incoming) {
          if (table !== 'files' || row.deleted_at || row.size > limits.file || busy.has(`files ${row.id}`) || hasSha(fileOf(row.id), row.sha256)) continue;
          try {
            const bytes = (await hub(state.url, `/files/${row.id}`, { token })).body;
            if (sha256(bytes) === row.sha256) wanted.set(row.id, bytes);
          } catch (error) {
            if (error.status !== 404) throw error; // the hub has no bytes either
          }
        }
        save(state, {});
        let skipped = false;
        store.tx(() => {
          const changed = changedHere(); // edited here meanwhile: push first, the hub decides
          for (const { table, row } of incoming) {
            if (changed.has(`${table} ${row.id}`)) { skipped = true; continue; }
            if (wanted.has(row.id) && table === 'files') writeBytes(fileOf(row.id), wanted.get(row.id));
            store.put(table, row, state.hub);
          }
        });
        if (!skipped) save(state, { pull: answer.seq });
        if (!skipped && !answer.more) break;
      }
      const large = db.prepare('SELECT name FROM files WHERE deleted_at IS NULL AND size > ? LIMIT 1').get(limits.file)?.name ?? refused;
      save(state, { last_sync_at: new Date().toISOString(), last_error: large === undefined ? null : `file too large: ${large}` });
    } catch (error) {
      const message = error.code === 'HUB' ? error.message : 'sync failed';
      if (error.code !== 'HUB') app.log.error(error);
      if (!closing && clientState()?.token === state.token) writeState({ ...state, last_error: message });
      throw new Error(message);
    }
  }

  // One run at a time; a caller always gets a run that started after its call.
  let running = Promise.resolve();
  let busy = 0;
  function sync() {
    busy++;
    const next = running.then(syncOnce).finally(() => { busy--; });
    running = next.catch(() => {});
    return next;
  }
  ctx.sync = sync;

  // ---- pairing, on the device ----
  /** Rows a fresh install makes by itself (the built-in templates such as "Sand"): they do not count as data and give way to the hub's. */
  const seeded = () => db.prepare(`SELECT t.id, t.file_id FROM studio_templates t JOIN files f ON f.id = t.file_id
    WHERE t.family IN (${BUILT_IN.map(() => '?').join(', ')}) AND t.deleted_at IS NULL AND t.updated_at = t.created_at AND f.deleted_at IS NULL AND f.updated_at = f.created_at`).all(...BUILT_IN);

  function isEmpty() {
    const ignore = new Set(seeded().flatMap((t) => [t.id, t.file_id]));
    return !store.list(DEVICES).length && [...columns.keys()].filter((table) => table !== 'settings')
      .every((table) => db.prepare(`SELECT id FROM ${table}`).all().every((row) => ignore.has(row.id)));
  }

  let connecting = false;
  // the hub this device was paired with before: it may pair with it again, data and all
  const former = () => JSON.parse(db.prepare("SELECT value FROM meta WHERE key = 'abgleich_former'").get()?.value ?? 'null');

  async function connect(url, code, name) {
    if (clientState() || (!former() && !isEmpty())) throw httpError(409, 'not empty');
    const answer = JSON.parse((await hub(url, '/pair', { method: 'POST', json: { code, name } })).text());
    const before = former();
    if (before && answer.hub === before.hub && typeof answer.token === 'string') {
      // carries on where it stopped: what changed on either side since then is synced, a change on both is a conflict
      writeState({ url, token: createSecrets(dataDir).seal(Buffer.from(answer.token)).toString('base64'), hub: answer.hub,
        pull: before.pull, push: before.push, last_sync_at: null, last_error: null });
      return;
    }
    if (answer.schema !== SCHEMA_VERSION) throw Object.assign(new Error('schema'), { code: 'HUB', hubSchema: answer.schema });
    const key = Buffer.from(String(answer.key), 'base64');
    if (key.length !== 32 || typeof answer.token !== 'string' || typeof answer.hub !== 'string') throw Object.assign(new Error('unreachable'), { code: 'HUB' });
    if (!isEmpty()) throw httpError(409, 'not empty');
    replaceKey(dataDir, key);
    store.tx(() => {
      for (const { id: rowId, file_id } of seeded()) {
        db.prepare('DELETE FROM studio_templates WHERE id = ?').run(rowId);
        db.prepare('DELETE FROM files WHERE id = ?').run(file_id);
        rmSync(fileOf(file_id), { force: true });
      }
      // studio.builtin stays: without it a restart before the first sync would seed the templates again
      db.prepare("DELETE FROM settings WHERE key IS NULL OR key NOT IN ('app_url', 'studio.sand_added', 'studio.builtin')").run();
      db.exec('DELETE FROM changes');
      writeState({ url, token: createSecrets(dataDir).seal(Buffer.from(answer.token)).toString('base64'), hub: answer.hub,
        pull: 0, push: 0, last_sync_at: null, last_error: null });
    });
  }

  // ---- routes for the signed-in person ----
  function status() {
    const state = clientState();
    const devices = store.list(DEVICES).length;
    return {
      role: state ? 'client' : devices ? 'hub' : 'alone',
      hub_url: state?.url ?? null,
      last_sync_at: state?.last_sync_at ?? null,
      last_error: state?.last_error ?? null,
      conflicts: store.list(CONFLICTS).length,
      devices,
    };
  }
  const found = (table, rowId) => {
    const row = store.get(table, rowId);
    if (!row) throw httpError(404, 'not found');
    return row;
  };

  app.get('/status', human, status);

  app.post('/code', human, (request, reply) => {
    if (clientState()) return reply.code(409).send({ error: 'client' });
    pairing = { code: String(randomInt(1e8)).padStart(8, '0'), expires_at: new Date(Date.now() + CODE_MS).toISOString(), failed: 0 };
    return { code: pairing.code, expires_at: pairing.expires_at };
  });

  app.get('/devices', human, () => store.list(DEVICES).map(({ id: rowId, name, created_at, last_sync_at }) => ({ id: rowId, name, created_at, last_sync_at })));
  app.delete('/devices/:id', human, (request, reply) => {
    store.tx(() => {
      const device = found(DEVICES, request.params.id);
      store.update(DEVICES, device.id, { token_hash: null });
      store.remove(DEVICES, device.id);
    });
    return reply.code(204).send();
  });

  app.post('/connect', { ...human, schema: { tags, body: object({ url: str(500), code: str(20), name: str(200) }) } }, async (request, reply) => {
    const url = URL.parse(request.body.url.trim());
    if (!['http:', 'https:'].includes(url?.protocol) || url.username || url.password || url.search || url.hash) {
      return reply.code(400).send({ error: 'invalid url' });
    }
    // pairing hands over the key for all credentials: never in the clear across a network
    if (url.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) return reply.code(400).send({ error: 'https needed' });
    if (connecting) return reply.code(409).send({ error: 'busy' });
    connecting = true;
    try {
      await connect(`${url.origin}${url.pathname.replace(/\/+$/, '')}`, request.body.code.trim(), request.body.name);
    } catch (error) {
      if (error.message === 'not empty') return reply.code(409).send({ error: error.message });
      if (error.code !== 'HUB') throw error;
      if (error.message === 'schema') return reply.code(409).send({ error: 'schema', hub: error.hubSchema });
      return reply.code(502).send({ error: error.status === 401 ? 'wrong code' : error.message });
    } finally {
      connecting = false;
    }
    await sync().catch(() => {}); // paired either way; the error is in the status
    return status();
  });

  app.post('/now', human, async () => {
    await sync().catch(() => {});
    return status();
  });

  app.post('/disconnect', human, () => {
    const state = clientState();
    if (state) db.prepare("INSERT OR REPLACE INTO meta VALUES ('abgleich_former', ?)").run(JSON.stringify({ hub: state.hub, pull: state.pull, push: state.push }));
    db.prepare("DELETE FROM meta WHERE key = 'abgleich'").run();
    return status();
  });

  app.get('/conflicts', human, () => store.list(CONFLICTS).reverse().map(({ id: rowId, entity, entity_id, label, lost, created_at }) =>
    ({ id: rowId, entity, entity_id, label, lost: JSON.parse(lost), created_at })));

  app.post('/conflicts/:id/restore', human, async (request, reply) => {
    const conflict = found(CONFLICTS, request.params.id);
    const current = columns.has(conflict.entity) && rowOf(conflict.entity, conflict.entity_id);
    if (!current) return reply.code(409).send({ error: 'gone' });
    let lost;
    try { // the kept version came by sync: check it like any row from the other side
      lost = checked({ table: conflict.entity, row: JSON.parse(conflict.lost) }).row;
      if (lost.id !== conflict.entity_id) throw new Error('other record');
    } catch {
      return reply.code(409).send({ error: 'invalid' });
    }
    if (conflict.entity === 'files' && !lost.deleted_at && !hasSha(fileOf(current.id), lost.sha256)) {
      let bytes = bytesAt(fileOf(current.id, `.${lost.sha256}`));
      const state = clientState();
      if (!bytes && state) {
        const token = createSecrets(dataDir).open(Buffer.from(state.token, 'base64')).toString('utf8');
        bytes = (await hub(state.url, `/files/${current.id}?sha256=${lost.sha256}`, { token }).catch(() => null))?.body;
      }
      if (!bytes || sha256(bytes) !== lost.sha256) return reply.code(409).send({ error: 'file content gone' });
      writeBytes(fileOf(current.id), bytes);
    }
    store.tx(() => {
      const row = rowOf(conflict.entity, conflict.entity_id);
      store.put(conflict.entity, { ...row, ...lost, created_at: row.created_at, updated_at: new Date().toISOString() }, own);
      store.remove(CONFLICTS, conflict.id);
    });
    return reply.code(204).send();
  });

  app.delete('/conflicts/:id', human, (request, reply) => {
    if (!store.remove(CONFLICTS, request.params.id)) throw httpError(404, 'not found');
    return reply.code(204).send();
  });

  const timer = process.env.NODE_TEST_CONTEXT ? null : setInterval(() => {
    if (!busy && !closing && clientState()) sync().catch(() => {}); // the error is kept for the status
  }, 30_000);
  timer?.unref();
  app.addHook('onClose', async () => {
    closing = true;
    if (timer) clearInterval(timer);
    await running;
  });
}
