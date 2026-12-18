import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createTable } from '../server/db.js';

test('createTable adds columns an older table lacks and keeps its rows', () => {
  const db = new DatabaseSync(':memory:');
  createTable(db, 'things', ['name']);
  db.prepare("INSERT INTO things (id, created_at, updated_at, name) VALUES ('a', 'x', 'x', 'Erika')").run();
  createTable(db, 'things', ['name', 'mobile']);
  createTable(db, 'things', ['name', 'mobile']); // twice is fine
  assert.deepEqual({ ...db.prepare('SELECT name, mobile FROM things').get() }, { name: 'Erika', mobile: null });
});
