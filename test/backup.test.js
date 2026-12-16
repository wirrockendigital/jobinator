import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { signedIn } from './helpers.js';

test('backup copies database, uploaded files and secret.key into a timestamped folder', async (t) => {
  const { app, cookies, dataDir } = await signedIn(t);
  const payload = Buffer.from('%PDF-1.4 fiktiv');
  const upload = await app.inject({
    method: 'POST',
    url: '/api/v1/files?name=Muster.pdf',
    cookies,
    payload,
    headers: { 'content-type': 'application/pdf' },
  });
  assert.equal(upload.statusCode, 201);
  const { id } = upload.json();

  const keyBytes = randomBytes(32);
  writeFileSync(path.join(dataDir, 'secret.key'), keyBytes, { mode: 0o600 });

  const target = mkdtempSync(path.join(tmpdir(), 'jobinator-backup-'));
  t.after(() => rmSync(target, { recursive: true, force: true }));

  const out = execFileSync(process.execPath, ['server/backup.js', target], {
    env: { ...process.env, JOBINATOR_DATA: dataDir },
    encoding: 'utf8',
  }).trim();

  assert.equal(existsSync(out), true);
  assert.equal(existsSync(path.join(out, 'jobinator.sqlite')), true);
  assert.deepEqual(readFileSync(path.join(out, 'files', id)), payload);
  assert.deepEqual(readFileSync(path.join(out, 'secret.key')), keyBytes);
});
