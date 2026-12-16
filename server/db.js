import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { mkdirSync, chmodSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { ENTITIES } from './entities.js';

export const defaultDataDir = () =>
  process.env.JOBINATOR_DATA ||
  (process.platform === 'darwin' ? path.join(homedir(), 'Library/Application Support/Jobinator') : path.resolve('data'));

// Never copied into the change log.
const SECRET = new Set(['password_hash', 'totp_secret', 'totp_pending', 'key_hash']);

/** Creates a synced table (id, timestamps, soft delete) if missing. */
// shortcut: no schema migrations yet, add PRAGMA user_version steps with the first column change.
export function createTable(db, table, columns) {
  db.exec(`CREATE TABLE IF NOT EXISTS ${table} (id TEXT PRIMARY KEY, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT, ${columns.join(', ')})`);
}

export function openDb(dataDir) {
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const file = path.join(dataDir, 'jobinator.sqlite');
  const db = new DatabaseSync(file);
  chmodSync(file, 0o600);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS changes (seq INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, entity_id TEXT NOT NULL, op TEXT NOT NULL, data TEXT NOT NULL, at TEXT NOT NULL, device TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, expires_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS throttle (id INTEGER PRIMARY KEY CHECK (id = 1), failed INTEGER NOT NULL, locked_until INTEGER NOT NULL);
    INSERT OR IGNORE INTO throttle VALUES (1, 0, 0);
  `);
  db.prepare('INSERT OR IGNORE INTO meta VALUES (?, ?)').run('device', randomUUID());
  for (const [table, { fields }] of Object.entries(ENTITIES)) createTable(db, table, Object.keys(fields));
  createTable(db, 'settings', ['key', 'value']);
  createTable(db, 'account', ['password_hash', 'totp_secret', 'totp_pending', 'totp_step', 'confirmed']);
  createTable(db, 'api_keys', ['name', 'prefix', 'key_hash', 'last_used_at']);
  return db;
}

/** The only way records are written: every write also lands in `changes`. */
export function createStore(db) {
  const device = db.prepare("SELECT value FROM meta WHERE key = 'device'").get().value;
  let inTx = false;

  function tx(fn) {
    if (inTx) return fn();
    db.exec('BEGIN IMMEDIATE');
    inTx = true;
    try {
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    } finally {
      inTx = false;
    }
  }

  const bind = (v) => (v === undefined ? null : typeof v === 'boolean' ? Number(v) : v);
  const log = (entity, entityId, op, data, at) => {
    const visible = Object.fromEntries(Object.entries(data).filter(([k]) => !SECRET.has(k)));
    db.prepare('INSERT INTO changes (entity, entity_id, op, data, at, device) VALUES (?, ?, ?, ?, ?, ?)')
      .run(entity, entityId, op, JSON.stringify(visible), at, device);
  };

  const store = {
    tx,
    get: (table, id) => db.prepare(`SELECT * FROM ${table} WHERE id = ? AND deleted_at IS NULL`).get(id),
    list(table, where = {}) {
      const keys = Object.keys(where);
      const sql = `SELECT * FROM ${table} WHERE deleted_at IS NULL${keys.map((k) => ` AND ${k} IS ?`).join('')} ORDER BY created_at, rowid`;
      return db.prepare(sql).all(...keys.map((k) => bind(where[k])));
    },
    insert: (table, data) => tx(() => {
      const at = new Date().toISOString();
      const row = { id: randomUUID(), created_at: at, updated_at: at, ...data };
      const keys = Object.keys(row);
      db.prepare(`INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`).run(...keys.map((k) => bind(row[k])));
      log(table, row.id, 'insert', data, at);
      return store.get(table, row.id);
    }),
    update: (table, id, patch) => tx(() => {
      const old = store.get(table, id);
      if (!old) return undefined;
      const changed = Object.fromEntries(Object.entries(patch).filter(([k, v]) => v !== undefined && bind(v) !== old[k]));
      const keys = Object.keys(changed);
      if (!keys.length) return old;
      const at = new Date().toISOString();
      db.prepare(`UPDATE ${table} SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`).run(...keys.map((k) => bind(changed[k])), at, id);
      log(table, id, 'update', changed, at);
      return store.get(table, id);
    }),
    remove: (table, id) => tx(() => {
      if (!store.get(table, id)) return false;
      const at = new Date().toISOString();
      db.prepare(`UPDATE ${table} SET deleted_at = ?, updated_at = ? WHERE id = ?`).run(at, at, id);
      log(table, id, 'delete', { deleted_at: at }, at);
      return true;
    }),
  };
  return store;
}
