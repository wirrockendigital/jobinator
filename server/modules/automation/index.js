// Webhooks out to n8n. Instead of modules announcing events, this reads the change log with a pointer per
// webhook (last_seq): nothing is lost while the receiver is down, delivery is at least once.
//
// Contract (POST { id: <seq>, event, at, data }; ids and short names only, never full texts or mail content):
//   application.created  { id, company_id, job_id, status }
//   application.status   { application_id, from, to }
//   appointment.saved    { id, application_id, due_at }
//   job.found            { id, title, company_name }
//   link.clicked         { id, link_id, application_id, at }
//   ping                 {}  (test button only, id 0)
// Headers: x-jobinator-event, x-jobinator-delivery (= id), x-jobinator-signature: sha256=<HMAC-SHA256 of the body>.
// Deleted records and everything else are skipped.
import { createHmac, randomBytes } from 'node:crypto';
import { createTable } from '../../db.js';
import { getSettings, httpError } from '../../records.js';
import { createSecrets } from '../../secrets.js';

export const id = 'automation';
const HOOKS = 'automation_hooks';
const BATCH = 100;
const MAX_FAILED = 10;
const PAUSE_MS = 10 * 60 * 1000;

// entity → [event, payload of (change data, record as it is now)]; a payload of undefined means: not an event.
const EVENTS = {
  applications: ['application.created', (d, row) => ({ id: row.id, company_id: d.company_id, job_id: d.job_id ?? null, status: d.status })],
  events: ['application.status', (d) => d.type === 'status' && d.from_status
    ? { application_id: d.application_id, from: d.from_status, to: d.to_status } : undefined],
  tasks: ['appointment.saved', (d, row) => row.kind === 'appointment'
    ? { id: row.id, application_id: row.application_id, due_at: row.due_at } : undefined],
  radar_finds: ['job.found', (d, row) => ({ id: row.id, title: d.title, company_name: d.company_name ?? null })],
  links_visits: ['link.clicked', (d, row) => ({ id: row.id, link_id: d.link_id, application_id: d.application_id ?? null, at: d.at })],
};
const NAMES = Object.values(EVENTS).map(([name]) => name);

export function migrate(db) {
  createTable(db, HOOKS, ['name', 'url', 'events', 'secret_sealed', 'active', 'last_seq', 'last_status', 'last_sent_at',
    'last_error', 'failures', 'failed_at']);
}

const view = ({ id: hookId, name, url, events, active, last_status, last_sent_at, last_error, created_at }) =>
  ({ id: hookId, name, url, events: JSON.parse(events), active: Boolean(active), last_status, last_sent_at, last_error, created_at });

export function routes(app, ctx) {
  const { db, store, dataDir, modules } = ctx;
  const human = { config: { sessionOnly: true } };
  let running = Promise.resolve();
  let busy = false;
  let closing = false;

  const enabled = () => getSettings(store, modules).modules.automation;
  const hookOf = (hookId) => {
    const hook = store.get(HOOKS, hookId);
    if (!hook) throw httpError(404, 'not found');
    return hook;
  };
  // Delivery state is local bookkeeping and bypasses the change log: logging it would give the next run
  // something new to read, forever.
  const note = (hookId, state) => db.prepare(`UPDATE ${HOOKS} SET ${Object.keys(state).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`)
    .run(...Object.values(state), hookId);

  function eventOf(change) {
    const known = EVENTS[change.entity];
    const wanted = change.op === 'insert' || (change.op === 'update' && change.entity === 'tasks');
    const row = known && wanted && store.get(change.entity, change.entity_id);
    const data = row && known[1](JSON.parse(change.data), row);
    return data ? { id: change.seq, event: known[0], at: change.at, data } : undefined;
  }

  /** @returns {Promise<{ ok: boolean, status: number | null, error: string | null }>} */
  async function send(hook, message) {
    try {
      const secret = createSecrets(dataDir).open(Buffer.from(hook.secret_sealed, 'base64'));
      const body = JSON.stringify(message);
      const { status } = await ctx.fetch(hook.url, {
        method: 'POST',
        body,
        trustedOrigin: new URL(hook.url).origin, // typed in by the user, may be on the home network
        headers: {
          'content-type': 'application/json',
          'x-jobinator-event': message.event,
          'x-jobinator-delivery': String(message.id),
          'x-jobinator-signature': `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`,
        },
      });
      const ok = status >= 200 && status < 300;
      return { ok, status, error: ok ? null : `HTTP ${status}` };
    } catch (error) {
      return { ok: false, status: null, error: String(error.code || error.message).slice(0, 200) };
    }
  }

  async function deliver(hookId) {
    let hook = store.get(HOOKS, hookId);
    if (!hook?.active || (hook.failures >= MAX_FAILED && Date.now() < hook.failed_at + PAUSE_MS)) return;
    // a hook that arrived by sync has no pointer here yet: start now, without a backlog
    if (hook.last_seq == null) return note(hookId, { last_seq: db.prepare('SELECT MAX(seq) AS seq FROM changes').get().seq ?? 0 });
    const changes = db.prepare('SELECT * FROM changes WHERE seq > ? ORDER BY seq LIMIT ?').all(hook.last_seq, BATCH);
    for (const change of changes) {
      // re-read: the hook may have been changed, switched off or deleted while the last request was running
      hook = store.get(HOOKS, hookId);
      if (closing || !enabled() || !hook?.active) return;
      const message = eventOf(change);
      if (message && JSON.parse(hook.events).includes(message.event)) {
        const { ok, status, error } = await send(hook, message);
        if (!ok) return note(hookId, { last_status: status, last_error: error, failures: (hook.failures ?? 0) + 1, failed_at: Date.now() });
        note(hookId, { last_seq: change.seq, last_status: status, last_sent_at: new Date().toISOString(), last_error: null, failures: 0 });
      } else note(hookId, { last_seq: change.seq });
    }
  }

  // One run at a time: a second call waits for the first.
  function run() {
    busy = true;
    const next = running.then(async () => {
      for (const { id: hookId } of store.list(HOOKS)) {
        if (closing || !enabled()) return;
        await deliver(hookId);
      }
    });
    running = next.catch(() => {}).finally(() => { busy = false; });
    return next;
  }

  const fields = {
    name: { type: 'string', minLength: 1, maxLength: 200 },
    url: { type: 'string', minLength: 1, maxLength: 2000 },
    events: { type: 'array', minItems: 1, uniqueItems: true, items: { type: 'string', enum: NAMES } },
    active: { type: 'boolean' },
  };
  const schema = (properties, required = []) => ({ body: { type: 'object', additionalProperties: false, properties, required } });

  function values({ url, events, ...rest }) {
    if (url !== undefined) {
      const parsed = URL.parse(url);
      // no user:password@ in the address: it would be shown in the list and kept in the change log
      if (!['http:', 'https:'].includes(parsed?.protocol) || parsed.username || parsed.password) throw httpError(400, 'hookInvalidUrl');
      rest.url = parsed.href;
    }
    if (events) rest.events = JSON.stringify(events);
    return rest;
  }

  app.get('/hooks', () => store.list(HOOKS).map(view));

  const { active, ...create } = fields;
  app.post('/hooks', { ...human, schema: schema(create, ['name', 'url', 'events']) }, (request, reply) => {
    const secret = randomBytes(32).toString('hex');
    const hook = store.insert(HOOKS, {
      ...values(request.body),
      secret_sealed: createSecrets(dataDir).seal(Buffer.from(secret)).toString('base64'),
      active: true,
      last_seq: db.prepare('SELECT MAX(seq) AS seq FROM changes').get().seq ?? 0, // no backlog
    });
    reply.code(201);
    return { ...view(hook), secret }; // shown this once only
  });

  app.patch('/hooks/:id', { ...human, schema: schema(fields) }, (request) => {
    const hook = hookOf(request.params.id);
    const updated = store.update(HOOKS, hook.id, values(request.body));
    note(hook.id, { failures: 0 }); // retry right away after a change
    return view(updated);
  });

  app.delete('/hooks/:id', human, (request, reply) => {
    if (!store.remove(HOOKS, request.params.id)) throw httpError(404, 'not found');
    return reply.code(204).send();
  });

  app.post('/hooks/:id/test', human, (request) =>
    send(hookOf(request.params.id), { id: 0, event: 'ping', at: new Date().toISOString(), data: {} }));

  app.post('/run', human, async () => {
    await run();
    return { ok: true };
  });

  const timer = process.env.NODE_TEST_CONTEXT ? null : setInterval(() => {
    if (!busy && !closing && enabled() && ctx.primary()) run().catch((error) => console.error('automation:', error.message));
  }, 30_000);
  timer?.unref();
  app.addHook('onClose', async () => {
    closing = true;
    if (timer) clearInterval(timer);
    await running;
  });
}
