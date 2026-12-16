// Copies database, uploaded files and key files safely while the app runs: npm run backup [-- <folder>]
import { DatabaseSync, backup } from 'node:sqlite';
import { mkdirSync, chmodSync, existsSync, cpSync, copyFileSync } from 'node:fs';
import path from 'node:path';
import { defaultDataDir } from './db.js';

const dataDir = defaultDataDir();
const target = process.argv[2] || path.join(dataDir, 'backups');
const dest = path.join(target, `jobinator-${new Date().toISOString().replace(/[:.]/g, '-')}`);
mkdirSync(dest, { recursive: true, mode: 0o700 });

const dbFile = path.join(dest, 'jobinator.sqlite');
const db = new DatabaseSync(path.join(dataDir, 'jobinator.sqlite'));
try {
  await backup(db, dbFile);
} finally {
  db.close();
}
chmodSync(dbFile, 0o600);

const filesDir = path.join(dataDir, 'files');
if (existsSync(filesDir)) cpSync(filesDir, path.join(dest, 'files'), { recursive: true });

for (const name of ['secret.key', 'ai-litellm-key']) {
  const src = path.join(dataDir, name);
  if (!existsSync(src)) continue;
  const out = path.join(dest, name);
  copyFileSync(src, out);
  chmodSync(out, 0o600);
}

console.log(dest);
