import { existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import swagger from '@fastify/swagger';
import fastifyStatic from '@fastify/static';
import { openDb, createStore, defaultDataDir } from './db.js';
import { createAuth } from './auth.js';
import { coreRoutes } from './core.js';
import { getSettings } from './records.js';
import { modules } from './modules/index.js';
import { createFiles, fileRoutes } from './files.js';
import { createAi, aiRoutes } from './ai.js';

const WEB = new URL('../web/dist', import.meta.url).pathname;

/** @param {{ ai?: import('./ai.js').Ai }} [options] ai: tests pass a stand-in model. */
export async function buildApp({ dataDir = defaultDataDir(), setupCode = process.env.JOBINATOR_SETUP_CODE, now = Date.now, print = console.log, ai } = {}) {
  const db = openDb(dataDir);
  for (const m of modules) m.migrate(db);
  const store = createStore(db);
  const auth = createAuth({ db, store, now });
  const files = createFiles(db, store, dataDir);
  const ctx = { db, store, modules, files, dataDir, ai: ai ?? createAi({ store, dataDir }) };

  if (!setupCode) {
    setupCode = randomBytes(8).toString('hex');
    if (auth.setupRequired()) print(`Jobinator setup code: ${setupCode}`);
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
    if (!url?.startsWith('/api/') || config.public) return;
    request.auth = auth.identify(request);
    if (!request.auth) return reply.code(401).send({ error: 'unauthorized' });
    if (config.sessionOnly && request.auth !== 'session') return reply.code(403).send({ error: 'human_only' });
    // Photo and signature never leave through an API key (agents, MCP), not even via the generic file routes.
    if (request.auth !== 'session' && url === '/api/v1/files/:id' && ['photo', 'signature'].includes(files.meta(request.params.id)?.kind)) {
      return reply.code(403).send({ error: 'human_only' });
    }
  });
  app.addHook('onSend', async (request, reply) => {
    reply.header('x-content-type-options', 'nosniff').header('x-frame-options', 'DENY').header('referrer-policy', 'no-referrer')
      .header('content-security-policy', "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'");
    if (request.routeOptions.url?.startsWith('/api/')) reply.header('cache-control', 'no-store');
  });

  auth.routes(app, setupCode);
  coreRoutes(app, ctx);
  fileRoutes(app, files);
  aiRoutes(app, ctx);
  for (const m of modules) {
    await app.register(async (child) => {
      child.addHook('onRequest', async (request, reply) => {
        if (!getSettings(store, modules).modules[m.id]) return reply.code(404).send({ error: 'module_disabled' });
      });
      m.routes(child, ctx);
    }, { prefix: `/api/v1/${m.id}` });
  }
  app.get('/api/openapi.json', { schema: { hide: true } }, () => app.swagger());
  if (existsSync(WEB)) await app.register(fastifyStatic, { root: WEB });

  await app.ready();
  return app;
}
