// Builds desktop/dist/Jobinator.app (macOS arm64, no developer signature) and a zip of it: npm --prefix desktop run dist
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { packager } from '@electron/packager';
import { unzipSync } from 'fflate';

const here = import.meta.dirname;
const root = path.join(here, '..');
const out = path.join(here, 'dist');
const run = (cmd, args, cwd = root) => execFileSync(cmd, args, { cwd, stdio: 'inherit' });
const json = (file) => JSON.parse(readFileSync(file, 'utf8'));

// The PDF converter: wordcraft-cli from WordCraft's official release, checked against its SHA256SUMS.txt (as in the Dockerfile).
const WORDCRAFT = '0.21.0';
async function wordcraftCli(to) {
  const get = async (file) => {
    const res = await fetch(`https://github.com/storytold/wordcraft/releases/download/v${WORDCRAFT}/${file}`);
    if (!res.ok) throw new Error(`${file}: HTTP ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  };
  const name = `wordcraft-cli-${WORDCRAFT}-macos-universal`;
  const want = (await get('SHA256SUMS.txt')).toString().split('\n').find((l) => l.trim().endsWith(` ${name}.zip`))?.slice(0, 64);
  const zip = await get(`${name}.zip`);
  if (!want || createHash('sha256').update(zip).digest('hex') !== want) throw new Error(`${name}.zip does not match SHA256SUMS.txt`);
  const keep = ['wordcraft-cli', 'LICENSE-MIT', 'LICENSE-APACHE', 'NOTICE', 'ATTRIBUTION.md'];
  const files = unzipSync(zip, { filter: (f) => keep.includes(f.name.slice(name.length + 1)) });
  mkdirSync(to, { recursive: true });
  for (const [entry, bytes] of Object.entries(files)) writeFileSync(path.join(to, path.basename(entry)), bytes, { mode: entry.endsWith('-cli') ? 0o755 : 0o644 });
  run('lipo', [path.join(to, 'wordcraft-cli'), '-thin', 'arm64', '-output', path.join(to, 'wordcraft-cli')]); // the app is arm64 only
}

run('npm', ['run', 'build']); // web/dist
// The editor with German spelling, into vendor/: built once, then taken from the cache.
try { run('sh', ['scripts/build-wordcraft.sh']); } catch { console.warn('WARNING: WordCraft with German spelling was not built; the app will offer the official editor without it.'); }

const stage = mkdtempSync(path.join(tmpdir(), 'jobinator-stage-'));
try {
  // What the server reads at run time, and the editor package it installs when the user wants it.
  for (const entry of ['server', 'web/dist', 'vorlagen/sand', 'fonts', 'package.json', 'package-lock.json', 'LICENSE', 'vendor/wordcraft-web-de.zip', 'vendor/wordcraft-web-de.zip.sha256']) {
    if (existsSync(path.join(root, entry))) cpSync(path.join(root, entry), path.join(stage, entry), { recursive: true });
  }
  await wordcraftCli(path.join(stage, 'wordcraft-cli'));
  cpSync(path.join(here, 'main.js'), path.join(stage, 'main.js'));
  run('npm', ['ci', '--omit=dev', '--no-audit', '--no-fund'], stage);
  const pkg = json(path.join(stage, 'package.json'));
  writeFileSync(path.join(stage, 'package.json'), JSON.stringify({ ...pkg, productName: 'Jobinator', main: 'main.js' }, null, 2));

  const [folder] = await packager({
    dir: stage, out, overwrite: true, platform: 'darwin', arch: 'arm64', name: 'Jobinator', appBundleId: 'app.jobinator.desktop',
    appVersion: pkg.version, electronVersion: json(path.join(here, 'node_modules/electron/package.json')).version,
    asar: false, prune: false,
  });
  const bundle = path.join(folder, 'Jobinator.app');
  // Ad-hoc only: without it a changed bundle counts as damaged on Apple silicon.
  run('codesign', ['--force', '--deep', '--sign', '-', bundle]);
  const zip = path.join(out, `Jobinator-${pkg.version}-mac-arm64.zip`);
  run('ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', bundle, zip]);
  console.log(`${bundle}\n${zip}`);
} finally {
  rmSync(stage, { recursive: true, force: true });
}
