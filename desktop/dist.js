// Builds desktop/dist/Jobinator.app (macOS arm64, no developer signature) and a zip of it: npm --prefix desktop run dist
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { packager } from '@electron/packager';

const here = import.meta.dirname;
const root = path.join(here, '..');
const out = path.join(here, 'dist');
const run = (cmd, args, cwd = root) => execFileSync(cmd, args, { cwd, stdio: 'inherit' });
const json = (file) => JSON.parse(readFileSync(file, 'utf8'));

run('npm', ['run', 'build']); // web/dist

const stage = mkdtempSync(path.join(tmpdir(), 'jobinator-stage-'));
try {
  // What the server reads at run time. vendor/wordcraft (the editor) only when it was built, as in the Dockerfile.
  for (const entry of ['server', 'web/dist', 'vorlagen/sand', 'fonts', 'vendor/wordcraft', 'package.json', 'package-lock.json', 'LICENSE']) {
    if (existsSync(path.join(root, entry))) cpSync(path.join(root, entry), path.join(stage, entry), { recursive: true });
  }
  if (!existsSync(path.join(stage, 'vendor'))) console.warn('No vendor/wordcraft: the app is built without the document editor (scripts/build-wordcraft.sh).');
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
