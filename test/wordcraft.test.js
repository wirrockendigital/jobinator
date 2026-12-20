// The editor's server side, against a tiny stand-in build and a mocked release: no network, no real WordCraft.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { zipSync, strToU8 } from 'fflate';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { brotliCompressSync } from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { signedIn, start } from './helpers.js';
import { open, save } from '../server/modules/studio/docx.js';
import { macApps } from '../server/wordcraft.js';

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
  for (const url of ['/wordcraft/index.html', '/wordcraft/x_bg.wasm', '/%77ordcraft/index.html', '/fonts/Lato-Regular.ttf', '/api/v1/editor']) {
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

// A release on a mocked network: SHA256SUMS.txt and wordcraft-web-<version>.zip.
function release(t, { version = '9.9.9', sum, extra = {} } = {}) {
  const zip = Buffer.from(zipSync({ [`wordcraft-web-${version}/index.html`]: strToU8(`<script type="module">${SCRIPT}</script>`), [`wordcraft-web-${version}/x_bg.wasm`]: strToU8('\0asm'), ...extra }));
  const sums = `${sum ?? createHash('sha256').update(zip).digest('hex')}  wordcraft-web-${version}.zip\n`;
  const urls = [];
  t.mock.method(console, 'error', () => {});
  t.mock.method(globalThis, 'fetch', async (url) => {
    urls.push(String(url));
    if (String(url).endsWith('/SHA256SUMS.txt')) return new Response(sums);
    if (String(url).endsWith(`/wordcraft-web-${version}.zip`)) return new Response(zip, { headers: { 'content-length': String(zip.length) } });
    return new Response('', { status: 404 });
  });
  return urls;
}
async function installed(call) {
  for (let i = 0; i < 200; i++) {
    const { body } = await call('GET', '/api/v1/editor');
    if (!body.wordcraft.job || body.wordcraft.job.error) return body.wordcraft;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('install did not finish');
}

test('WordCraft is downloaded, checked and served without a restart', async (t) => {
  const { app, cookies, call } = await signedIn(t);
  assert.equal((await app.inject({ url: '/wordcraft/index.html', cookies })).statusCode, 404);
  const urls = release(t);
  assert.equal((await call('POST', '/api/v1/editor/wordcraft', { version: '9.9.9' })).status, 202);
  assert.deepEqual(await installed(call), { installed: true, version: '9.9.9', german: false, bundled: null, job: null });
  assert.ok(urls.every((u) => u.startsWith('https://github.com/storytold/wordcraft/releases/download/v9.9.9/')), urls.join());
  const index = await app.inject({ url: '/wordcraft/index.html', cookies });
  assert.equal(index.statusCode, 200);
  assert.ok(index.headers['content-security-policy'].includes(sha(SCRIPT)));
  const wasm = await app.inject({ url: '/wordcraft/x_bg.wasm', cookies, headers: { 'accept-encoding': 'br' } });
  assert.equal(wasm.headers['content-encoding'], 'br');

  assert.equal((await call('DELETE', '/api/v1/editor/wordcraft')).body.installed, false);
  assert.equal((await app.inject({ url: '/wordcraft/index.html', cookies })).statusCode, 404);
});

// The package with German spelling as scripts/build-wordcraft.sh makes it, shipped beside the app (WORDCRAFT_WEB_ZIP).
function shipped(t, { sum } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'wordcraft-de-'));
  const zip = path.join(dir, 'wordcraft-web-de.zip');
  const bytes = zipSync({
    'wordcraft-web-9.9.9/index.html': strToU8(`<script type="module">${SCRIPT}</script>`),
    'wordcraft-web-9.9.9/dict/de-DE.aff': strToU8('SET UTF-8\n'), 'wordcraft-web-9.9.9/dict/de-DE.dic': strToU8('1\nBewerbung\n'),
  });
  writeFileSync(zip, bytes);
  writeFileSync(`${zip}.sha256`, `${sum ?? createHash('sha256').update(bytes).digest('hex')}  wordcraft-web-9.9.9-de.zip\n`);
  process.env.WORDCRAFT_WEB_ZIP = zip;
  t.after(() => { delete process.env.WORDCRAFT_WEB_ZIP; rmSync(dir, { recursive: true, force: true }); });
}

test('the shipped package with German spelling is installed without a download, and its dictionary served', async (t) => {
  shipped(t);
  const { app, cookies, call } = await signedIn(t);
  const urls = release(t, { version: '9.9.10' });
  assert.equal((await call('GET', '/api/v1/editor')).body.wordcraft.bundled, '9.9.9');
  assert.equal((await call('POST', '/api/v1/editor/wordcraft', {})).status, 202);
  assert.deepEqual(await installed(call), { installed: true, version: '9.9.9', german: true, bundled: '9.9.9', job: null });
  assert.deepEqual(urls, [], 'nothing downloaded');
  const dic = await app.inject({ url: '/wordcraft/dict/de-DE.dic', cookies });
  assert.equal(dic.statusCode, 200);
  assert.equal(dic.body, '1\nBewerbung\n');
  assert.match(dic.headers['cache-control'], /no-cache/);
  assert.equal((await app.inject('/wordcraft/dict/de-DE.dic')).statusCode, 401);

  // A newer official release only on an explicit version, and it has no German spelling: the package stays on offer.
  await call('POST', '/api/v1/editor/wordcraft', { version: '9.9.10' });
  assert.deepEqual(await installed(call), { installed: true, version: '9.9.10', german: false, bundled: '9.9.9', job: null });
  assert.equal((await app.inject({ url: '/wordcraft/dict/de-DE.dic', cookies })).statusCode, 404);
  await call('POST', '/api/v1/editor/wordcraft', {});
  assert.equal((await installed(call)).german, true);
});

test('a shipped package that does not match its checksum installs nothing', async (t) => {
  shipped(t, { sum: '0'.repeat(64) });
  const { call } = await signedIn(t);
  await call('POST', '/api/v1/editor/wordcraft', {});
  const state = await installed(call);
  assert.deepEqual([state.installed, state.german, state.job.error, state.job.german], [false, false, 'checksum', true]);
});

test('a download that does not match the checksum is deleted and installs nothing', async (t) => {
  const { call, dataDir } = await signedIn(t);
  release(t, { sum: '0'.repeat(64) });
  await call('POST', '/api/v1/editor/wordcraft', { version: '9.9.9' });
  const state = await installed(call);
  assert.equal(state.installed, false);
  assert.equal(state.job.error, 'checksum');
  assert.deepEqual(readdirSync(path.join(dataDir, 'addons')), ['wordcraft']);
  assert.deepEqual(readdirSync(path.join(dataDir, 'addons', 'wordcraft')), []);
  assert.equal((await call('POST', '/api/v1/editor/wordcraft', { version: '../x' })).status, 400);
});

test('a zip entry that leaves the folder is refused and nothing is written outside', async (t) => {
  const { call, dataDir } = await signedIn(t);
  release(t, { extra: { 'wordcraft-web-9.9.9/../../evil.txt': strToU8('x') } });
  await call('POST', '/api/v1/editor/wordcraft', { version: '9.9.9' });
  const state = await installed(call);
  assert.deepEqual([state.installed, state.job.error], [false, 'failed']);
  assert.ok(!readdirSync(dataDir, { recursive: true }).some((f) => f.endsWith('evil.txt')));
});

test('an agent key cannot install, remove or choose the editor, nor open a file in a Mac app', async (t) => {
  const { call } = await signedIn(t);
  const { key } = (await call('POST', '/api/v1/keys', { name: 'agent' })).body;
  const auth = { authorization: `Bearer ${key}` };
  for (const [method, url, body] of [
    ['POST', '/api/v1/editor/wordcraft', {}], ['DELETE', '/api/v1/editor/wordcraft'], ['PUT', '/api/v1/editor', { default: 'download' }],
    ['POST', '/api/v1/studio/open/x', { app: 'WordCraft' }], ['POST', '/api/v1/studio/open/x/show'], ['DELETE', '/api/v1/studio/open/x'],
  ]) assert.equal((await call(method, url, body, auth)).status, 403, `${method} ${url}`);
  assert.equal((await call('GET', '/api/v1/editor', undefined, auth)).status, 200, 'the key itself works');
});

const apps = macApps();
test('a save in the Mac app is taken over, a broken one is not', { skip: process.platform !== 'darwin' || !apps.length }, async (t) => {
  // a stand-in for `open`: nothing is started
  const bin = mkdtempSync(path.join(tmpdir(), 'open-'));
  writeFileSync(path.join(bin, 'open'), '#!/bin/sh\n', { mode: 0o755 });
  const { PATH } = process.env;
  Object.assign(process.env, { PATH: `${bin}:${PATH}`, JOBINATOR_DESKTOP_TOKEN: 'fiktiver-desktop-token-0123456789abcdef' });
  t.after(() => { process.env.PATH = PATH; delete process.env.JOBINATOR_DESKTOP_TOKEN; rmSync(bin, { recursive: true, force: true }); });
  const { app, dataDir } = await start(t);
  const login = await app.inject(`/api/v1/auth/desktop?token=${process.env.JOBINATOR_DESKTOP_TOKEN}`); // the Mac app signs in like this
  const cookies = { jobinator_session: login.cookies[0].value };
  const call = async (method, url, payload) => ({ status: (await app.inject({ method, url, payload, cookies })).statusCode });
  const docx = readFileSync(new URL('../vorlagen/sand/anschreiben.docx', import.meta.url));
  const changed = readFileSync(new URL('../vorlagen/sand/motivationsschreiben.docx', import.meta.url));
  const headers = { 'content-type': 'application/octet-stream' };
  const { id } = (await app.inject({ method: 'POST', url: '/api/v1/files?name=A.docx&kind=template', payload: docx, headers, cookies })).json();

  for (const [saved, expected] of [[Buffer.from('half written'), docx], [changed, changed]]) {
    assert.equal((await call('POST', `/api/v1/studio/open/${id}`, { app: apps[0] })).status, 200);
    writeFileSync(path.join(dataDir, 'open', id, 'A.docx'), saved);
    assert.equal((await call('DELETE', `/api/v1/studio/open/${id}`)).status, 204); // takes over the last save
    assert.deepEqual(readFileSync(path.join(dataDir, 'files', id)), expected);
  }
});

test('the default way is kept for this installation only, and a Mac app needs the Mac app', async (t) => {
  const { call, dataDir, cookies, app } = await signedIn(t);
  const before = await call('GET', '/api/v1/editor');
  assert.equal(before.body.default, undefined);
  assert.equal(before.body.desktop, false);
  assert.deepEqual(before.body.apps, []);
  assert.equal((await call('PUT', '/api/v1/editor', { default: 'download' })).body.default, 'download');
  assert.equal((await call('PUT', '/api/v1/editor', { default: 'app' })).status, 409);
  assert.equal((await call('PUT', '/api/v1/editor', { default: 'paper' })).status, 400);
  assert.equal((await call('GET', '/api/v1/editor')).body.default, 'download');
  assert.deepEqual(JSON.parse(readFileSync(path.join(dataDir, 'editor.json'), 'utf8')), { default: 'download' });
  // not in the synced settings table
  const db = new DatabaseSync(path.join(dataDir, 'jobinator.sqlite'));
  t.after(() => db.close());
  assert.equal(db.prepare("SELECT count(*) AS n FROM settings WHERE value LIKE '%download%'").get().n, 0);

  const docx = readFileSync(new URL('../vorlagen/sand/anschreiben.docx', import.meta.url));
  const type = { 'content-type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
  const { id } = (await app.inject({ method: 'POST', url: '/api/v1/files?name=A.docx&kind=template', payload: docx, headers: type, cookies })).json();
  assert.equal((await call('POST', `/api/v1/studio/open/${id}`, { app: 'Microsoft Word' })).status, 409);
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

test('saves of the editor go into one version: the newest one it made', async (t) => {
  const { app, cookies, dataDir } = await signedIn(t);
  const docx = readFileSync(new URL('../vorlagen/sand/anschreiben.docx', import.meta.url));
  const changed = readFileSync(new URL('../vorlagen/sand/motivationsschreiben.docx', import.meta.url));
  const headers = { 'content-type': 'application/octet-stream' };
  const post = async () => (await app.inject({ method: 'POST', url: '/api/v1/files?name=A.docx&kind=document', payload: docx, headers, cookies })).json().id;
  const [v1, v2] = [await post(), await post()];
  const db = new DatabaseSync(path.join(dataDir, 'jobinator.sqlite'));
  t.after(() => db.close());
  const add = db.prepare("INSERT INTO studio_documents (id, created_at, updated_at, file_id, application_id, doc_type, version, source) VALUES (?, 'x', 'x', ?, 'a1', 'anschreiben', ?, 'editor')");
  add.run('d1', v1, 1);
  add.run('d2', v2, 2);
  const put = (id, query = '') => app.inject({ method: 'PUT', url: `/api/v1/files/${id}/content${query}`, payload: changed, headers, cookies });
  assert.equal((await put(v1)).statusCode, 409); // not the newest any more
  assert.equal((await put(v2, '?fresh=1')).statusCode, 409); // a new editing session makes a version of its own
  assert.equal((await put(v2)).statusCode, 200);
  assert.deepEqual(readFileSync(path.join(dataDir, 'files', v2)), changed);
});
