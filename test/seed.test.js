import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { seed } from '../server/seed.js';
import { openDb, createStore } from '../server/db.js';
import { modules } from '../server/modules/index.js';
import { signedIn } from './helpers.js';

test('demo seed: fills every module table once, the app serves it, a second run refuses', async (t) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'jobinator-seed-'));
  t.after(() => rmSync(dataDir, { recursive: true, force: true }));
  assert.equal(await seed(dataDir), 11);
  await assert.rejects(seed(dataDir), /not seeding/);

  const db = openDb(dataDir);
  const store = createStore(db);
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((row) => row.name)
    // abgleich stays empty (a demo instance is paired with nothing), dav_items too (nothing was sent), and the phone links of the cheat sheet
    .filter((name) => !['dav_items', 'gespraeche_shares'].includes(name) && modules.some((m) => m.id !== 'abgleich' && name.startsWith(`${m.id}_`)));
  assert.ok(tables.length >= 25, tables.join());
  for (const table of tables) assert.ok(store.list(table).length, `${table} is empty`);
  assert.equal(store.list('applications').length, 11);
  // nothing that could reach out, and no secret in the change log
  assert.ok(store.list('automation_hooks').every((hook) => !hook.active));
  assert.ok(store.list('quellen_sites').every((site) => !site.active));
  assert.ok(store.list('postfach_accounts').every((account) => !account.password_sealed && !account.imap_host));
  assert.ok(!db.prepare('SELECT data FROM changes').all().some((change) => change.data.includes('secret_sealed')));
  db.close();
});

test('demo seed: refuses a database with a profile but no application yet', async (t) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'jobinator-seed-'));
  t.after(() => rmSync(dataDir, { recursive: true, force: true }));
  const db = openDb(dataDir);
  for (const m of modules) m.migrate(db);
  createStore(db).insert('stimme_evidence', { statement: 'Eigener Beleg', source: 'Zeugnis' });
  db.close();
  await assert.rejects(seed(dataDir), /stimme_evidence/);
});

test('demo seed: the app shows the data', async (t) => {
  const { call, dataDir } = await signedIn(t);
  await seed(dataDir);
  for (const url of ['verwaltung/today', 'radar/finds', 'gespraeche/meetings', 'links/links', 'scout/suggestions',
    'initiativ/targets', 'automation/hooks', 'studio/templates', 'stimme/evidence', 'postfach/unassigned']) {
    assert.equal((await call('GET', `/api/v1/${url}`)).status, 200, url);
  }
  const [meeting] = (await call('GET', '/api/v1/gespraeche/meetings')).body;
  const application = (await call('GET', `/api/v1/studio/applications/${meeting.application_id}`)).body;
  assert.equal(application.documents.filter((d) => d.current).length, 2);
  assert.equal(application.mappen.length, 1);
});
