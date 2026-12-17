// The editor's server side, against a tiny stand-in build: the real one (scripts/build-wordcraft.sh) is not needed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { brotliCompressSync } from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { signedIn } from './helpers.js';
import { open, save } from '../server/modules/studio/docx.js';

const SCRIPT = "\nimport init from './x.js';\n";
const STYLE = 'body { margin: 0 }';

async function setup(t) {
  const wordcraftDir = mkdtempSync(path.join(tmpdir(), 'wordcraft-'));
  t.after(() => rmSync(wordcraftDir, { recursive: true, force: true }));
  writeFileSync(path.join(wordcraftDir, 'index.html'), `<style>${STYLE}</style><script type="module">${SCRIPT}</script>`);
  writeFileSync(path.join(wordcraftDir, 'x_bg.wasm'), '\0asm');
  writeFileSync(path.join(wordcraftDir, 'x_bg.wasm.br'), brotliCompressSync('\0asm'));
  return signedIn(t, { wordcraftDir });
}
const sha = (text) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`;

test('the editor and its fonts need a login', async (t) => {
  const { app, cookies } = await setup(t);
  for (const url of ['/wordcraft/index.html', '/wordcraft/x_bg.wasm', '/%77ordcraft/index.html', '/wordcraft/dict/de-DE.aff', '/fonts/Lato-Regular.ttf']) {
    assert.equal((await app.inject(url)).statusCode, 401, url);
  }
  assert.equal((await app.inject({ url: '/wordcraft/index.html', cookies })).statusCode, 200);
  assert.equal((await app.inject({ url: '/fonts/Lato-Regular.ttf', cookies })).statusCode, 200);
});

test('wasm type, compression, caching and a CSP relaxed for the editor only', async (t) => {
  const { app, cookies } = await setup(t);
  const wasm = await app.inject({ url: '/wordcraft/x_bg.wasm', cookies, headers: { 'accept-encoding': 'br' } });
  assert.equal(wasm.headers['content-type'], 'application/wasm');
  assert.equal(wasm.headers['content-encoding'], 'br');
  assert.match(wasm.headers['cache-control'], /immutable/);

  const index = await app.inject({ url: '/wordcraft/index.html', cookies });
  const csp = index.headers['content-security-policy'];
  assert.match(csp, /frame-ancestors 'self'/);
  assert.ok(csp.includes(`script-src 'self' 'wasm-unsafe-eval' ${sha(SCRIPT)}`), csp);
  assert.ok(csp.includes(`style-src 'self' ${sha(STYLE)}`), csp);
  assert.doesNotMatch(csp, /unsafe-inline|'unsafe-eval'/);
  assert.equal(index.headers['x-frame-options'], 'SAMEORIGIN');
  assert.match(index.headers['cache-control'], /no-cache/);

  const rest = await app.inject({ url: '/api/v1/settings', cookies });
  assert.equal(rest.headers['content-security-policy'], "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'");
  assert.equal(rest.headers['x-frame-options'], 'DENY');
});

test('the dictionary is 404 until installed, and a failed download installs nothing', async (t) => {
  const { app, cookies, call, dataDir } = await setup(t);
  const get = (file) => app.inject({ url: `/wordcraft/dict/${file}`, cookies });
  assert.equal((await get('de-DE.aff')).statusCode, 404);
  assert.equal((await get('..%2Fjobinator.sqlite')).statusCode, 404);

  t.mock.method(console, 'error', () => {});
  t.mock.method(globalThis, 'fetch', async () => new Response('tampered'));
  assert.equal((await call('POST', '/api/v1/wordcraft/dictionary')).status, 502);
  assert.equal((await get('de-DE.aff')).statusCode, 404);

  mkdirSync(path.join(dataDir, 'dict'));
  writeFileSync(path.join(dataDir, 'dict/de-DE.aff'), 'SET UTF-8\n');
  assert.equal((await get('de-DE.aff')).body, 'SET UTF-8\n');
});

test('saving replaces a document, but never with something that is not a docx', async (t) => {
  const { app, cookies, dataDir } = await setup(t);
  const docx = readFileSync(new URL('../vorlagen/sand/anschreiben.docx', import.meta.url));
  const changed = readFileSync(new URL('../vorlagen/sand/motivationsschreiben.docx', import.meta.url));
  const type = { 'content-type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
  const { id } = (await app.inject({ method: 'POST', url: '/api/v1/files?name=Anschreiben.docx', payload: docx, headers: type, cookies })).json();
  const put = (payload, options = { cookies }, headers = type) => app.inject({ method: 'PUT', url: `/api/v1/files/${id}/content`, payload, headers, ...options });
  const stored = () => readFileSync(path.join(dataDir, 'files', id));

  assert.equal((await put(docx, {})).statusCode, 401);
  assert.equal((await put('{}', { cookies }, { 'content-type': 'application/json' })).statusCode, 400);
  assert.equal((await put(Buffer.alloc(0))).statusCode, 400);
  assert.equal((await put(Buffer.from('PK\x03\x04 broken'))).statusCode, 400);
  assert.equal((await put(save({ 'word/document.xml': Buffer.from('broken') }))).statusCode, 400);
  assert.equal((await put(save({ ...open(docx), 'word/document.xml': Buffer.from('<w:document><w:body></w:document>') }))).statusCode, 400);
  assert.deepEqual(stored(), docx);
  assert.equal((await put(changed)).statusCode, 200);
  assert.deepEqual(stored(), changed);
});

test('a studio document is not overwritten: the editor is told to post a new version', async (t) => {
  const { app, cookies, dataDir } = await setup(t);
  const headers = { 'content-type': 'application/octet-stream' };
  const docx = Buffer.from('PK\x03\x04 v1');
  const { id } = (await app.inject({ method: 'POST', url: '/api/v1/files?name=Anschreiben%20v1.docx', payload: docx, headers, cookies })).json();
  const db = new DatabaseSync(path.join(dataDir, 'jobinator.sqlite'));
  db.prepare("INSERT INTO studio_documents (id, created_at, updated_at, file_id, application_id, doc_type) VALUES ('d1', 'x', 'x', ?, ?, ?)").run(id, 'a1', 'anschreiben');
  db.close();
  const res = await app.inject({ method: 'PUT', url: `/api/v1/files/${id}/content`, payload: Buffer.from('PK\x03\x04 v2'), headers, cookies });
  assert.equal(res.statusCode, 409);
  assert.deepEqual(res.json(), { error: 'versioned', application_id: 'a1', doc_type: 'anschreiben' });
  assert.equal(readFileSync(path.join(dataDir, 'files', id)).toString(), docx.toString());
});
