import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import swagger from '@fastify/swagger';
import fastifyStatic from '@fastify/static';
import { openDb, createStore, defaultDataDir } from './db.js';
import { createAuth } from './auth.js';
import { coreRoutes } from './core.js';
import { getSettings } from './records.js';
import { modules } from './modules/index.js';
import { createFiles, fileRoutes, sessionFile } from './files.js';
import { createAi, aiRoutes } from './ai.js';
import { fileContentRoutes } from './file-content.js';
import { wordcraftRoutes } from './wordcraft.js';
import { EventEmitter } from 'node:events';
import { safeFetch } from './fetch.js';
import { createSearch, searchRoutes } from './search.js';

const WEB = new URL('../web/dist', import.meta.url).pathname;

/** @param {{ ai?: import('./ai.js').Ai, mail?: object, fetch?: typeof safeFetch, browser?: object, search?: import('./search.js').Search }} [options]
 * ai, mail, fetch, browser: tests pass stand-ins for the model, mail connections (postfach/connect.js), web fetches and the browser. */
export async function buildApp({ dataDir = defaultDataDir(), setupCode = process.env.JOBINATOR_SETUP_CODE, desktopToken = process.env.JOBINATOR_DESKTOP_TOKEN, now = Date.now, print = console.log, ai, wordcraftDir, mail, fetch, browser, search } = {}) {
  const db = openDb(dataDir);
  for (const m of modules) m.migrate(db);
  const store = createStore(db);
  const auth = createAuth({ db, store, now, desktopToken });
  const files = createFiles(db, store, dataDir);
  // desktop: the server runs in the Mac app, on the user's own Mac, so it may open a Mac app there
  const ctx = { db, store, modules, files, dataDir, now, ai: ai ?? createAi({ store, dataDir }), mail, browser, desktop: Boolean(desktopToken) && process.platform === 'darwin',
    fetch: fetch ?? safeFetch,
    // Modules never call each other; they announce events here (see the contract in modules/radar/index.js).
    bus: new EventEmitter(),
    // primary: false on a device paired with a hub, whose background services then rest (the hub does the work).
    // sync: module abgleich replaces it; on a device it syncs with the hub now and rejects if that fails.
    primary: () => !db.prepare("SELECT 1 FROM meta WHERE key = 'abgleich'").get(),
    sync: async () => {} };
  ctx.search = search ?? createSearch(ctx);

  let setupFile;
  if (!setupCode && !desktopToken && auth.setupRequired()) {
    setupFile = join(dataDir, 'setup-code');
    if (!existsSync(setupFile)) writeFileSync(setupFile, randomBytes(8).toString('hex'), { mode: 0o600, flag: 'wx' });
    setupCode = readFileSync(setupFile, 'utf8');
    print(`Jobinator setup code file: ${setupFile}`);
  }

  // Behind a reverse proxy (Traefik) set TRUST_PROXY=1 so request.ip is the client, not the proxy.
  const app = Fastify({ trustProxy: process.env.TRUST_PROXY === '1', ajv: { customOptions: { removeAdditional: false } } });
  app.addHook('onClose', () => db.close());
  app.removeContentTypeParser('text/plain');
  await app.register(cookie);
  await app.register(swagger, {
    openapi: {
      info: { title: 'Jobinator API', version: '1' },
      components: { securitySchemes: { apiKey: { type: 'http', scheme: 'bearer' }, session: { type: 'apiKey', in: 'cookie', name: 'jobinator_session' } } },
      security: [{ apiKey: [] }, { session: [] }],
    },
  });

  app.decorateRequest('auth', null);
  app.addHook('onRequest', async (request, reply) => {
    // The matched route pattern, not the raw URL: percent-encoding cannot slip past. Everything under /api is closed by default.
    const { url, config } = request.routeOptions;
    if (!/^\/(api|wordcraft|fonts)\//.test(url ?? '') || config.public) return;
    request.auth = auth.identify(request);
    if (!request.auth) return reply.code(401).send({ error: 'unauthorized' });
    const moduleId = url.startsWith('/api/v1/') && url.split('/')[3];
    if (modules.some((m) => m.id === moduleId) && !getSettings(store, modules).modules[moduleId]) {
      return reply.code(404).send({ error: 'module_disabled' });
    }
    if (config.sessionOnly && request.auth !== 'session') return reply.code(403).send({ error: 'human_only' });
    // Photo and signature never leave through an API key (agents, MCP), not even via the generic file routes.
    if (request.auth !== 'session' && url.startsWith('/api/v1/files/:id') && sessionFile(files.meta(request.params.id))) {
      return reply.code(403).send({ error: 'human_only' });
    }
  });
  app.addHook('onSend', async (request, reply) => {
    reply.header('x-content-type-options', 'nosniff').header('x-frame-options', 'DENY').header('referrer-policy', 'no-referrer');
    // a route may set a stricter policy of its own (the shared cheat sheet page)
    if (!reply.hasHeader('content-security-policy')) reply.header('content-security-policy', "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'");
    // The editor alone runs WebAssembly and is framed, by this app only.
    if (request.routeOptions.url?.startsWith('/wordcraft/')) reply.header('x-frame-options', 'SAMEORIGIN').header('content-security-policy', wordcraftPolicy());
    if (request.routeOptions.url?.startsWith('/api/')) reply.header('cache-control', 'no-store');
  });

  auth.routes(app, setupCode, () => { if (setupFile) rmSync(setupFile, { force: true }); });
  coreRoutes(app, ctx);
  fileRoutes(app, files);
  aiRoutes(app, ctx);
  searchRoutes(app, ctx);
  fileContentRoutes(app, ctx);
  const wordcraftPolicy = await wordcraftRoutes(app, { dataDir, dir: wordcraftDir, desktop: ctx.desktop });
  for (const m of modules) {
    await app.register(async (child) => m.routes(child, ctx), { prefix: `/api/v1/${m.id}` });
  }
  app.get('/api/openapi.json', { schema: { hide: true } }, () => app.swagger());
  if (existsSync(WEB)) await app.register(fastifyStatic, { root: WEB });

  await app.ready();
  return app;
}
