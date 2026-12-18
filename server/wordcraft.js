// The WordCraft editor (a WebAssembly build, see scripts/build-wordcraft.sh), its fonts and the German
// dictionary. app.js requires a login for /wordcraft/ and /fonts/ and relaxes the CSP for /wordcraft/ only.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fastifyStatic from '@fastify/static';
import { httpError } from './records.js';

const BUILD = fileURLToPath(new URL('../vendor/wordcraft', import.meta.url));
const FONTS = fileURLToPath(new URL('../fonts', import.meta.url));

// LibreOffice de_DE_frami (GPL-2.0/3.0): downloaded into the data folder, never shipped with Jobinator.
const DICT_URL = 'https://raw.githubusercontent.com/LibreOffice/dictionaries/79195b017e6d70151337856c59e7d13d311d6630/de/';
const DICT = [
  { from: 'de_DE_frami.aff', to: 'de-DE.aff', sha256: '646bf3333ac69c23e9d794533ee5241d6f755c359e8fe10a648f87613743d594' },
  { from: 'de_DE_frami.dic', to: 'de-DE.dic', sha256: '4ca3c958b0e5545910999bc246f668840bf8ede3df8e5e6790d05edd5a586c38' },
  { from: 'README_de_DE_frami.txt', to: 'README_de_DE_frami.txt' },
];

/** The CSP for /wordcraft/: the inline script and style of the build's index.html are allowed by hash. */
function policy(dir) {
  const index = path.join(dir, 'index.html');
  const html = existsSync(index) ? readFileSync(index, 'utf8').replaceAll('\r\n', '\n') : '';
  const hashes = (tag) => [...html.matchAll(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, 'g'))]
    .filter((m) => m[1])
    .map((m) => `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`).join(' ');
  return `default-src 'self'; script-src 'self' 'wasm-unsafe-eval' ${hashes('script')}; style-src 'self' ${hashes('style')}; img-src 'self' data: blob:; frame-ancestors 'self'`;
}

async function installDictionary(dir) {
  if (DICT.every((f) => existsSync(path.join(dir, f.to)))) return;
  const files = await Promise.all(DICT.map(async (f) => {
    const res = await fetch(DICT_URL + f.from, { signal: AbortSignal.timeout(60_000) });
    if (!res.ok) throw new Error(`${f.from}: HTTP ${res.status}`);
    const bytes = Buffer.from(await res.arrayBuffer());
    if (f.sha256 && createHash('sha256').update(bytes).digest('hex') !== f.sha256) throw new Error(`${f.from}: unexpected content`);
    // The sources are ISO 8859-1, WordCraft reads UTF-8.
    const text = bytes.toString('latin1').replace(/^SET ISO8859-1/m, 'SET UTF-8');
    return { to: f.to, text };
  }));
  mkdirSync(dir, { recursive: true });
  for (const { to, text } of files) {
    writeFileSync(path.join(dir, `${to}.part`), text);
    renameSync(path.join(dir, `${to}.part`), path.join(dir, to));
  }
}

export async function wordcraftRoutes(app, { dataDir, dir = BUILD }) {
  const dictDir = path.join(dataDir, 'dict');
  const serve = (root, prefix, cache) => app.register(fastifyStatic, {
    root, prefix, decorateReply: false, preCompressed: true, cacheControl: false,
    setHeaders: (reply, file) => reply.header('cache-control', cache(file)),
  });
  await serve(FONTS, '/fonts/', () => 'private, max-age=86400');
  // Every file name but index.html carries a content hash.
  if (existsSync(dir)) await serve(dir, '/wordcraft/', (file) => (/index\.html(\.br|\.gz)?$/.test(file) ? 'private, no-cache' : 'private, max-age=31536000, immutable'));

  app.get('/wordcraft/dict/:file', { schema: { hide: true } }, (request, reply) => {
    const { file } = request.params;
    const at = path.join(dictDir, file);
    if (!['de-DE.aff', 'de-DE.dic'].includes(file) || !existsSync(at)) throw httpError(404, 'dictionary not installed');
    return reply.type('text/plain; charset=utf-8').header('cache-control', 'private, no-cache').send(readFileSync(at));
  });

  app.get('/api/v1/wordcraft/status', { schema: { tags: ['editor'], summary: 'Whether the editor is built into this server' } }, () => ({ installed: existsSync(dir) }));

  let installing = null;
  app.post('/api/v1/wordcraft/dictionary', { schema: { tags: ['editor'], summary: 'Download the German spelling dictionary, if it is not there yet' } }, async (request, reply) => {
    installing ??= installDictionary(dictDir).finally(() => (installing = null));
    try {
      await installing;
    } catch (error) {
      console.error(`German dictionary: ${error.message}`);
      return reply.code(502).send({ error: 'dictionary_download_failed' });
    }
    return { installed: true };
  });

  return policy(dir);
}
