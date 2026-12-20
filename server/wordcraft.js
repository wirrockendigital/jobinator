// Editing Word files: the WordCraft web editor (installed at run time into <data>/addons/wordcraft, from the package
// with German spelling that the Mac app and the image may carry, WORDCRAFT_WEB_ZIP, else from its official release),
// its fonts, and this installation's choice of how to edit.
// app.js requires a login for /wordcraft/ and /fonts/ and relaxes the CSP for /wordcraft/ only.
import { createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import path from 'node:path';
import zlib from 'node:zlib';
import { unzipSync } from 'fflate';
import fastifyStatic from '@fastify/static';
import { httpError } from './records.js';
import { pdfCli, docxToPdf } from './modules/studio/pdf.js';

const FONTS = fileURLToPath(new URL('../fonts', import.meta.url));
const SAMPLE = fileURLToPath(new URL('../vorlagen/sand/anschreiben.docx', import.meta.url));
export const RELEASE = '0.21.0'; // what "WordCraft laden" installs; updates take the newest release
const REPO = 'https://github.com/storytold/wordcraft';
// Mac apps that open a .docx for the "app on this Mac" way. shortcut: LibreOffice comes later.
export const MAC_APPS = ['Microsoft Word', 'WordCraft'];
const WAYS = ['wordcraft', 'app', 'download'];
const VERSION = /^\d+\.\d+\.\d+$/;

/** The CSP for /wordcraft/: the inline script and style of the build's index.html are allowed by hash. */
function policy(dir) {
  const index = path.join(dir, 'index.html');
  const html = existsSync(index) ? readFileSync(index, 'utf8').replaceAll('\r\n', '\n') : '';
  const hashes = (tag) => [...html.matchAll(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, 'g'))]
    .filter((m) => m[1])
    .map((m) => `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`).join(' ');
  return `default-src 'self'; script-src 'self' 'wasm-unsafe-eval' ${hashes('script')}; style-src 'self' ${hashes('style')}; img-src 'self' data: blob:; frame-ancestors 'self'`;
}

/** The apps of MAC_APPS that are on this Mac. */
export const macApps = (root = '/Applications') => MAC_APPS.filter((name) => existsSync(path.join(root, `${name}.app`)));

/** The shipped package (scripts/build-wordcraft.sh): its zip, and from the .sha256 line its checksum and version. */
function bundled(zip) {
  if (!zip || !existsSync(zip) || !existsSync(`${zip}.sha256`)) return null;
  const [sha, version] = readFileSync(`${zip}.sha256`, 'utf8').match(/^([0-9a-f]{64})\s+\*?wordcraft-web-(\d+\.\d+\.\d+)-de\.zip/)?.slice(1) ?? [];
  return sha ? { zip, sha, version } : null;
}

/** Installs the shipped package into dir if its checksum matches. */
async function installBundled(dir, { zip, sha, version }, job) {
  job.phase = 'verify';
  if (createHash('sha256').update(readFileSync(zip)).digest('hex') !== sha) throw Object.assign(new Error(`${zip}: checksum does not match`), { code: 'checksum' });
  await unpack(zip, dir, version);
}

/**
 * Downloads wordcraft-web-<version>.zip, checks it against the release's SHA256SUMS.txt and unpacks it into dir.
 * A file that does not match is deleted and nothing is installed. job gets received/total/phase as it goes.
 */
export async function installWordcraft(dir, version, job) {
  const get = async (file) => {
    const res = await fetch(`${REPO}/releases/download/v${version}/${file}`, { signal: AbortSignal.timeout(15 * 60_000) });
    if (!res.ok) throw Object.assign(new Error(`${file}: HTTP ${res.status}`), { code: 'failed' });
    return res;
  };
  const name = `wordcraft-web-${version}.zip`;
  const sums = await (await get('SHA256SUMS.txt')).text();
  const want = sums.split('\n').map((l) => l.trim().split(/\s+\*?/)).find(([, file]) => file === name)?.[0];
  if (!want) throw Object.assign(new Error(`${name} is not in SHA256SUMS.txt`), { code: 'failed' });
  const res = await get(name);
  job.total = Number(res.headers.get('content-length')) || 0;
  const zipFile = `${dir}-${version}.zip.part`;
  const hash = createHash('sha256');
  const out = createWriteStream(zipFile);
  try {
    for await (const chunk of res.body) {
      hash.update(chunk);
      job.received += chunk.length;
      if (!out.write(chunk)) await new Promise((resolve) => out.once('drain', resolve));
    }
    await new Promise((resolve, reject) => out.end((error) => (error ? reject(error) : resolve())));
    job.phase = 'verify';
    if (hash.digest('hex') !== want) throw Object.assign(new Error(`${name}: checksum does not match`), { code: 'checksum' });
    await unpack(zipFile, dir, version);
  } finally {
    rmSync(zipFile, { force: true });
  }
}

async function unpack(zipFile, dir, version) {
  const fresh = `${dir}.new`;
  rmSync(fresh, { recursive: true, force: true });
  const files = unzipSync(readFileSync(zipFile));
  for (const [entry, bytes] of Object.entries(files)) {
    const rel = entry.split('/').slice(1).join('/'); // the zip holds one folder, wordcraft-web-<version>/
    if (!rel || entry.endsWith('/')) continue;
    if (rel.split('/').some((p) => p === '..' || p === '') || path.isAbsolute(rel)) throw Object.assign(new Error('unsafe path in zip'), { code: 'failed' });
    mkdirSync(path.dirname(path.join(fresh, rel)), { recursive: true });
    writeFileSync(path.join(fresh, rel), bytes);
    // the server sends these instead of the plain files when the browser accepts them
    if (/\.(wasm|js|aff|dic)$/.test(rel)) {
      writeFileSync(path.join(fresh, `${rel}.br`), await promisify(zlib.brotliCompress)(bytes, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } }));
      writeFileSync(path.join(fresh, `${rel}.gz`), await promisify(zlib.gzip)(bytes));
    }
  }
  if (!existsSync(path.join(fresh, 'index.html'))) throw Object.assign(new Error('no index.html in zip'), { code: 'failed' });
  writeFileSync(path.join(fresh, 'version'), version);
  rmSync(dir, { recursive: true, force: true });
  renameSync(fresh, dir);
}

export async function wordcraftRoutes(app, { dataDir, dir = path.join(dataDir, 'addons', 'wordcraft'), desktop = false, webZip = process.env.WORDCRAFT_WEB_ZIP }) {
  mkdirSync(dir, { recursive: true }); // served even while empty, so an install needs no restart
  const bundle = bundled(webZip);
  let csp = policy(dir);
  const serve = (root, prefix, cache) => app.register(fastifyStatic, {
    root, prefix, decorateReply: false, preCompressed: true, cacheControl: false,
    setHeaders: (reply, file) => reply.header('cache-control', cache(file)),
  });
  await serve(FONTS, '/fonts/', () => 'private, max-age=86400');
  // Every file name but index.html and the dictionary (dict/de-DE.aff, .dic) carries a content hash.
  await serve(dir, '/wordcraft/', (file) => (/(index\.html|\.aff|\.dic)(\.br|\.gz)?$/.test(file) ? 'private, no-cache' : 'private, max-age=31536000, immutable'));

  // This installation's choice, kept beside the database but not in it: the sync must not carry it to another device.
  const choiceFile = path.join(dataDir, 'editor.json');
  const choice = () => { try { return JSON.parse(readFileSync(choiceFile, 'utf8')); } catch { return {}; } };
  let job = null; // the running or failed install: { version, german, phase, received, total, error }
  const wordcraft = () => {
    const installed = existsSync(path.join(dir, 'index.html'));
    return {
      installed, version: installed && existsSync(path.join(dir, 'version')) ? readFileSync(path.join(dir, 'version'), 'utf8') : null,
      german: installed && existsSync(path.join(dir, 'dict', 'de-DE.dic')), // the shipped build, which can spell German
      bundled: bundle?.version ?? null, job,
    };
  };
  let pdfVersion;
  const tags = ['editor'];

  app.get('/api/v1/editor', { schema: { tags, summary: 'How Word files are edited on this installation, and the state of the WordCraft editor and the PDF converter' } }, async () => {
    const { builtIn, version } = pdfCli();
    pdfVersion ??= await version().catch(() => null);
    return { ...choice(), desktop, apps: desktop ? macApps() : [], wordcraft: wordcraft(), pdf: { version: pdfVersion, builtIn, found: Boolean(pdfVersion) } };
  });

  const human = { sessionOnly: true }; // choosing and installing is the person's decision, not an agent's
  app.put('/api/v1/editor', {
    config: human,
    schema: {
      tags, summary: 'Choose the default way to edit Word files (and the Mac app), for this installation only',
      body: { type: 'object', additionalProperties: false, properties: { default: { type: 'string', enum: WAYS }, app: { type: 'string', enum: MAC_APPS } } },
    },
  }, (request) => {
    const next = { ...choice(), ...request.body };
    if (next.default === 'app' && !desktop) throw httpError(409, 'only in the Mac app');
    writeFileSync(choiceFile, JSON.stringify(next));
    return next;
  });

  app.post('/api/v1/editor/wordcraft', {
    config: human,
    schema: {
      tags, summary: 'Install WordCraft: without a version the shipped package with German spelling if there is one, else the pinned release; with a version that official release. Checked against its checksum. Progress in GET /api/v1/editor',
      body: { type: 'object', additionalProperties: false, properties: { version: { type: 'string', pattern: VERSION.source } } },
    },
  }, (request, reply) => {
    if (job && !job.error) return reply.code(202).send(wordcraft());
    const german = Boolean(bundle && !request.body?.version);
    const version = request.body?.version ?? bundle?.version ?? RELEASE;
    const mine = job = { version, german, phase: 'download', received: 0, total: 0, error: null };
    (german ? installBundled(dir, bundle, mine) : installWordcraft(dir, version, mine)).then(() => {
      csp = policy(dir);
      if (job === mine) job = null;
    }, (error) => {
      console.error(`WordCraft ${version}: ${error.message}`);
      mine.error = error.code ?? (error.name === 'TypeError' || error.name === 'TimeoutError' ? 'offline' : 'failed');
    });
    return reply.code(202).send(wordcraft());
  });

  app.delete('/api/v1/editor/wordcraft', { config: human, schema: { tags, summary: 'Remove the downloaded WordCraft editor' } }, () => {
    if (job && !job.error) throw httpError(409, 'install running');
    job = null;
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    csp = policy(dir);
    return wordcraft();
  });

  app.get('/api/v1/editor/wordcraft/latest', { schema: { tags, summary: 'The newest WordCraft release on GitHub' } }, async (request, reply) => {
    const res = await fetch('https://api.github.com/repos/storytold/wordcraft/releases/latest', { headers: { accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(20_000) }).catch(() => null);
    const version = res?.ok ? (await res.json().catch(() => null))?.tag_name?.replace(/^v/, '') : null;
    if (!VERSION.test(version ?? '')) return reply.code(502).send({ error: 'update_check_failed' });
    return { version };
  });

  // shortcut: the sample is always the Sand cover letter as it ships, placeholders and all.
  app.get('/api/v1/editor/pdf-test', { schema: { tags, summary: 'A sample PDF from a Word file, to check the converter' } }, async (request, reply) => {
    return reply.type('application/pdf').header('content-disposition', 'inline; filename="Probe.pdf"').send(await docxToPdf(readFileSync(SAMPLE)));
  });

  return () => csp;
}
