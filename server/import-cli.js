import { readFile } from 'node:fs/promises';
import { openDb, createStore, defaultDataDir } from './db.js';
import { migrate } from './modules/verwaltung/index.js';
import { importXlsx } from './modules/verwaltung/import.js';

const file = process.argv[2];
if (!file) {
  console.error('usage: npm run import -- <file.xlsx>');
  process.exit(1);
}
const db = openDb(defaultDataDir());
migrate(db);
const { created, duplicates, skipped } = await importXlsx(createStore(db), await readFile(file));
db.close();
console.log(`Imported ${created}, already there ${duplicates}, skipped (no company) ${skipped.length}${skipped.length ? `: rows ${skipped.join(', ')}` : ''}`);
