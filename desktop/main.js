// The desktop app: the Jobinator server in a utility process and one window on it.
import { app, BrowserWindow, dialog, shell, utilityProcess } from 'electron';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

// Never "Application Support/Jobinator": that is where the Docker container keeps its data.
const dataDir = path.resolve(process.env.JOBINATOR_DATA || path.join(app.getPath('appData'), 'Jobinator Desktop'));
// The window's own files (cookies, cache) stay inside the data folder, apart from the database.
mkdirSync(path.join(dataDir, 'window'), { recursive: true, mode: 0o700 });
app.setPath('userData', path.join(dataDir, 'window'));

let server, win;
let quitting = false;

// Packaged, this file sits beside server/; in the repository one level below it.
const SERVER = path.join(app.getAppPath(), app.isPackaged ? '.' : '..', 'server/index.js');
// The PDF converter dist.js puts into the app; started from the repository the server looks for WordCraft.app.
const CLI = path.join(app.getAppPath(), 'wordcraft-cli/wordcraft-cli');
// The editor with German spelling (scripts/build-wordcraft.sh), at the same place in the app and the repository.
const WEB_ZIP = path.join(app.getAppPath(), app.isPackaged ? '.' : '..', 'vendor/wordcraft-web-de.zip');

function start() {
  const token = randomBytes(32).toString('base64url');
  // Started from Finder the PATH is short and Claude Code would be missing.
  const PATH = [process.env.PATH, '/opt/homebrew/bin', '/usr/local/bin', path.join(homedir(), '.local/bin')].join(':');
  server = utilityProcess.fork(SERVER, [], {
    serviceName: 'Jobinator Server',
    stdio: 'inherit',
    env: { ...process.env, PATH, HOST: '127.0.0.1', PORT: '8744', JOBINATOR_DATA: dataDir, JOBINATOR_DESKTOP_TOKEN: token, ...(existsSync(CLI) && { WORDCRAFT_CLI: CLI }), ...(existsSync(WEB_ZIP) && { WORDCRAFT_WEB_ZIP: WEB_ZIP }) },
  });
  server.once('message', ({ port }) => open(`http://127.0.0.1:${port}`, token));
  server.once('exit', (code) => {
    server = null;
    if (quitting) return app.quit();
    dialog.showErrorBox('Jobinator', `The server stopped (exit code ${code}). Start Jobinator from a terminal to see why.`);
    app.quit();
  });
}

function open(origin, token) {
  const outside = (url) => /^https?:/i.test(url) && shell.openExternal(url);
  const inside = (url) => URL.parse(url)?.origin === origin;
  // plugins: the built-in PDF viewer, for application folders opened in their own window
  const webPreferences = { plugins: true };
  app.on('web-contents-created', (_, contents) => {
    contents.setWindowOpenHandler(({ url }) => {
      // the conversation cheat sheet: a small window that stays on top
      if (inside(url) && url.includes('#/cheatsheet/')) return { action: 'allow', overrideBrowserWindowOptions: { webPreferences, alwaysOnTop: true, width: 440, height: 760 } };
      if (inside(url)) return { action: 'allow', overrideBrowserWindowOptions: { webPreferences } };
      outside(url);
      return { action: 'deny' };
    });
    contents.on('will-navigate', (event) => {
      if (inside(event.url)) return;
      event.preventDefault();
      outside(event.url);
    });
    // The editor holds back closing while a document is unsaved; without this the window would just not close.
    contents.on('will-prevent-unload', (event) => {
      const discard = dialog.showMessageBoxSync({ type: 'warning', message: 'Discard unsaved changes? / Ungespeicherte Änderungen verwerfen?', buttons: ['Cancel / Abbrechen', 'Discard / Verwerfen'], defaultId: 0, cancelId: 0 }) === 1;
      if (discard) event.preventDefault();
      else quitting = false;
    });
  });
  win = new BrowserWindow({ width: 1280, height: 860, webPreferences });
  win.loadURL(`${origin}/api/v1/auth/desktop?token=${token}`);
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => {
    if (win?.isMinimized()) win.restore();
    win?.focus();
  });
  // shortcut: closing the window quits; staying in the menu bar comes with autostart (Etappe 9).
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', () => (quitting = true));
  // Windows are closed now; let the server close its database before the app ends.
  app.on('will-quit', (event) => {
    if (!server) return;
    event.preventDefault();
    server.postMessage('stop');
    setTimeout(() => server?.kill(), 5000);
  });
  app.whenReady().then(start);
}
