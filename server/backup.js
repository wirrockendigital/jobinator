// Copies the database safely while the app runs: npm run backup [-- <folder>]
import { DatabaseSync, backup } from 'node:sqlite';
import { mkdirSync, chmodSync } from 'node:fs';
import path from 'node:path';
import { defaultDataDir } from './db.js';

const dataDir = defaultDataDir();
const target = process.argv[2] || path.join(dataDir, 'backups');
mkdirSync(target, { recursive: true, mode: 0o700 });
const file = path.join(target, `jobinator-${new Date().toISOString().replace(/[:.]/g, '-')}.sqlite`);
const db = new DatabaseSync(path.join(dataDir, 'jobinator.sqlite'));
await backup(db, file);
chmodSync(file, 0o600);
db.close();
console.log(file);
