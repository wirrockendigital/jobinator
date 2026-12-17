// Sources hand job suggestions to radar through the bus. Portal jobs only come from alert mails.
import { createTable } from '../../db.js';
import { getSettings, httpError } from '../../records.js';
import { detect, siteJobs, baJobs } from './feeds.js';
import { alert } from './alerts.js';

export const id = 'quellen';
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

export function migrate(db) {
  createTable(db, 'quellen_sites', ['company_id', 'name', 'url', 'kind', 'token', 'active', 'interval_days',
    'last_run_at', 'last_error']);
  createTable(db, 'quellen_seen', ['origin', 'source_ref', 'first_seen_at', 'last_seen_at', 'gone_at']);
  createTable(db, 'quellen_alerts', ['mail_id', 'from_address', 'subject', 'received_at', 'found']);
  createTable(db, 'quellen_ba', ['was', 'wo', 'umkreis', 'active', 'last_run_at', 'last_error']);
}

const originOf = (type, row) => `${type === 'sites' ? 'site' : 'ba'}:${row.id}`;
const due = (row, days) => !row.last_run_at || Date.now() >= Date.parse(row.last_run_at) + days * DAY;

function fields(store, type, body, creating) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw httpError(400, 'sourceInvalidFields');
  const data = {};
  for (const key of type === 'sites' ? ['name', 'company_id'] : ['was', 'wo']) {
    if (!(key in body)) continue;
    if (!(key === 'company_id' && body[key] === null) && (typeof body[key] !== 'string' || body[key].length > 500)) throw httpError(400, 'sourceInvalidFields');
    data[key] = body[key]?.trim() || null;
  }
  if (data.company_id && !store.get('companies', data.company_id)) throw httpError(400, 'sourceInvalidFields');
  if (type === 'sites' && (creating || 'url' in body)) {
    if (typeof body.url !== 'string' || body.url.length > 4096) throw httpError(400, 'sourceInvalidUrl');
    try { Object.assign(data, detect(body.url), { url: new URL(body.url).href }); }
    catch { throw httpError(400, 'sourceInvalidUrl'); }
  }
  const [key, min, max] = type === 'sites' ? ['interval_days', 1, 365] : ['umkreis', 0, 200];
  if (creating || key in body) {
    const value = key in body ? body[key] : min;
    if (!Number.isInteger(value) || value < min || value > max) throw httpError(400, 'sourceInvalidFields');
    data[key] = value;
  }
  if (creating || 'active' in body) {
    const active = 'active' in body ? body.active : true;
    if (![true, false, 1, 0].includes(active)) throw httpError(400, 'sourceInvalidFields');
    data.active = Number(active);
  }
  return data;
}

export function routes(app, ctx) {
  const { store, bus } = ctx;
  const human = { config: { sessionOnly: true } };
  const enabled = () => { const settings = getSettings(store, ctx.modules ?? [{ id: 'quellen' }, { id: 'radar' }]); return settings.modules.quellen && settings.modules.radar; };
  let alerts = Promise.resolve();
  let running, runningId;
  let closing = false;
  const listener = (event) => {
    if (!enabled() || closing) return;
    alerts = alerts.then(() => enabled() && !closing ? alert({ ...ctx, enabled }, event) : undefined).catch(() => {});
  };
  bus.on('mail.received', listener);

  function reconcile(type, row, incoming, now) {
    const origin = originOf(type, row);
    const jobs = new Map(incoming.map((job) => [job.source_ref, job]));
    const company = (row.company_id && store.get('companies', row.company_id)?.name) || row.name || undefined;
    return store.tx(() => {
      const seen = new Map(store.list('quellen_seen', { origin }).map((item) => [item.source_ref, item]));
      const events = [];
      for (const [ref, job] of jobs) {
        const previous = seen.get(ref);
        if (!previous) store.insert('quellen_seen', { origin, source_ref: ref, first_seen_at: now, last_seen_at: now });
        else if (previous.gone_at) store.update('quellen_seen', previous.id, { last_seen_at: now, gone_at: null });
        if (!previous || previous.gone_at) events.push(['job.found', { ...job, company_name: job.company_name ?? company }]);
      }
      if (type === 'sites') for (const [ref, item] of seen) {
        if (item.gone_at || jobs.has(ref)) continue;
        store.update('quellen_seen', item.id, { gone_at: now });
        if (!store.list('quellen_seen', { source_ref: ref, gone_at: null }).length) {
          events.push(['job.removed', { source: 'career', source_ref: ref }]);
        }
      }
      store.update(`quellen_${type}`, row.id, { last_run_at: now, last_error: null });
      return { found: jobs.size, events };
    });
  }

  async function fetchSource(type, row) {
    let result;
    try {
      const jobs = await (type === 'sites' ? siteJobs(ctx, row) : baJobs(ctx, row));
      if (!enabled()) throw httpError(409, 'radar_disabled');
      result = reconcile(type, row, jobs, new Date().toISOString());
    } catch (error) {
      if (error.statusCode === 409) throw error;
      const message = /^(?:source(?:InvalidUrl|InvalidListing|IncompleteListing)|HTTP \d{3})$/.test(error.message)
        ? error.message : 'sourceFetchError';
      store.update(`quellen_${type}`, row.id, { last_run_at: new Date().toISOString(), last_error: message });
      throw httpError(502, message);
    }
    for (const [event, job] of result.events) bus.emit(event, job);
    return { found: result.found };
  }

  function run(type, row) {
    if (!enabled()) throw httpError(409, 'radar_disabled');
    if (running || closing) throw httpError(409, 'sourceBusy');
    if (type === 'ba' && !due(row, 1)) throw httpError(429, 'sourceDailyLimit');
    runningId = row.id;
    running = fetchSource(type, row).finally(() => { running = undefined; runningId = undefined; });
    return running;
  }

  app.get('/alerts', () => store.list('quellen_alerts').reverse().slice(0, 20));

  for (const type of ['sites', 'ba']) {
    const table = `quellen_${type}`;
    const row = (request) => {
      const record = store.get(table, request.params.id);
      if (!record) throw httpError(404, 'not found');
      return record;
    };
    const editable = (request) => {
      const record = row(request);
      if (runningId === record.id) throw httpError(409, 'sourceBusy');
      return record;
    };
    app.get(`/${type}`, () => store.list(table));
    app.post(`/${type}`, human, (request, reply) => reply.code(201).send(store.insert(table, fields(store, type, request.body, true))));
    app.patch(`/${type}/:id`, human, (request) => store.update(table, editable(request).id, fields(store, type, request.body, false)));
    app.delete(`/${type}/:id`, human, (request) => store.tx(() => {
      const record = editable(request);
      for (const item of store.list('quellen_seen', { origin: originOf(type, record) })) store.remove('quellen_seen', item.id);
      return { removed: store.remove(table, record.id) };
    }));
    app.post(`/${type}/:id/run`, human, (request) => run(type, row(request)));
  }

  const timer = process.env.NODE_TEST_CONTEXT ? null : setInterval(async () => {
    if (running || closing || !enabled() || !ctx.primary()) return;
    for (const type of ['sites', 'ba']) {
      const table = `quellen_${type}`;
      for (const { id } of store.list(table)) {
        if (closing || !enabled()) return;
        const row = store.get(table, id);
        if (!row?.active || !due(row, type === 'ba' ? 1 : row.interval_days || 1)) continue;
        try { await run(type, row); } catch { /* Fetch errors are kept on the source. */ }
      }
    }
  }, HOUR);
  timer?.unref();
  app.addHook('onClose', async () => {
    closing = true;
    if (timer) clearInterval(timer);
    bus.off('mail.received', listener);
    await running?.catch(() => {});
    await alerts;
  });
}
