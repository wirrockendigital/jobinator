// Module "quellen": where found jobs come from. Job alert mails (via postfach's 'mail.received'), career pages of
// companies (applicant system APIs, JobPosting data in the page) and the BA job search. Everything found is announced
// as 'job.found' (contract in modules/radar/index.js). Job portals (LinkedIn, Indeed, StepStone) are never scraped:
// their jobs only come in through their alert mails. All web access goes through ctx.fetch (public addresses only).
import { createTable } from '../../db.js';
import { detect, siteJobs, baJobs } from './feeds.js';
import { alert } from './alerts.js';

export const id = 'quellen';

export function migrate(db) {
  // kind: personio | greenhouse | lever | smartrecruiters | recruitee | jsonld. token: the board name at the ATS.
  createTable(db, 'quellen_sites', ['company_id', 'name', 'url', 'kind', 'token', 'active', 'interval_days',
    'last_run_at', 'last_error']);
  // What a site or search listed last time, to report only new and removed jobs.
  createTable(db, 'quellen_seen', ['origin', 'source_ref', 'first_seen_at', 'last_seen_at', 'gone_at']);
  // Saved searches at the BA job search (Bundesagentur für Arbeit).
  createTable(db, 'quellen_ba', ['was', 'wo', 'umkreis', 'active', 'last_run_at', 'last_error']);
}

export function routes(app, ctx) {
  const { store } = ctx;
  const human = { config: { sessionOnly: true } };
  let busy = false;
  const listener = (event) => { void alert(ctx, event); };
  ctx.bus.on('mail.received', listener);

  function fields(type, body, old = {}) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw Object.assign(new Error('invalid body'), { statusCode: 400 });
    const data = {};
    if (type === 'sites') {
      if (body.url !== undefined || !old.id) {
        try {
          const parsed = detect(body.url);
          const host = new URL(body.url).hostname.replace(/\.$/, '');
          if (/(^|\.)(linkedin\.com|xing\.com|stepstone\.(de|com|at|ch)|indeed\.([a-z]{2,3}|(co|com)\.[a-z]{2}))$/i.test(host)) throw new Error('portal');
          Object.assign(data, parsed, { url: body.url });
        } catch { throw Object.assign(new Error('invalid_url'), { statusCode: 400 }); }
      }
      for (const key of ['name', 'company_id']) if (body[key] !== undefined) data[key] = body[key];
      if (body.interval_days !== undefined || !old.id) {
        const n = Number(body.interval_days ?? 1);
        if (!Number.isInteger(n) || n < 1 || n > 365) throw Object.assign(new Error('invalid interval'), { statusCode: 400 });
        data.interval_days = n;
      }
    } else {
      for (const key of ['was', 'wo']) if (body[key] !== undefined) {
        if (typeof body[key] !== 'string' || body[key].length > 500) throw Object.assign(new Error('invalid search'), { statusCode: 400 });
        data[key] = body[key];
      }
      if (body.umkreis !== undefined || !old.id) {
        const n = Number(body.umkreis ?? 0);
        if (!Number.isInteger(n) || n < 0 || n > 200) throw Object.assign(new Error('invalid radius'), { statusCode: 400 });
        data.umkreis = n;
      }
    }
    if (body.active !== undefined || !old.id) data.active = body.active === undefined ? 1 : Number(Boolean(body.active));
    return data;
  }
  async function run(type, row) {
    if (busy) throw Object.assign(new Error('source busy'), { statusCode: 409 });
    if (type === 'ba' && row.last_run_at && Date.now() - Date.parse(row.last_run_at) < 86400000) throw Object.assign(new Error('daily limit'), { statusCode: 429 });
    busy = true;
    const table = `quellen_${type}`, origin = `${type === 'sites' ? 'site' : 'ba'}:${row.id}`;
    try {
      const fetched = type === 'sites' ? await siteJobs(ctx, row) : await baJobs(ctx, row);
      const jobs = [...new Map(fetched.map((job) => [job.source_ref, job])).values()];
      const seen = store.list('quellen_seen', { origin });
      const refs = new Set(jobs.map((j) => j.source_ref));
      const now = new Date().toISOString();
      for (const job of jobs) {
        const previous = seen.find((item) => item.source_ref === job.source_ref);
        const announce = !previous || Boolean(previous.gone_at);
        if (!previous) store.insert('quellen_seen', { origin, source_ref: job.source_ref, first_seen_at: now, last_seen_at: now });
        else store.update('quellen_seen', previous.id, { last_seen_at: now, gone_at: null });
        if (announce) ctx.bus.emit('job.found', job);
      }
      if (type === 'sites') for (const previous of seen) if (!previous.gone_at && !refs.has(previous.source_ref)) {
        store.update('quellen_seen', previous.id, { gone_at: now });
        ctx.bus.emit('job.removed', { source: 'career', source_ref: previous.source_ref });
      }
      store.update(table, row.id, { last_run_at: now, last_error: null });
      return { found: jobs.length };
    } catch (error) {
      store.update(table, row.id, { last_run_at: new Date().toISOString(), last_error: String(error.message).slice(0, 300) });
      throw error;
    } finally { busy = false; }
  }
  for (const type of ['sites', 'ba']) {
    const table = `quellen_${type}`;
    const row = (request) => {
      const found = store.get(table, request.params.id);
      if (!found) throw Object.assign(new Error('not found'), { statusCode: 404 });
      return found;
    };
    app.get(`/${type}`, () => store.list(table));
    app.post(`/${type}`, human, (request, reply) => reply.code(201).send(store.insert(table, fields(type, request.body))));
    app.patch(`/${type}/:id`, human, (request) => store.update(table, row(request).id, fields(type, request.body, row(request))));
    app.delete(`/${type}/:id`, human, (request) => ({ removed: store.remove(table, row(request).id) }));
    app.post(`/${type}/:id/run`, human, (request) => run(type, row(request)));
  }
  const timer = process.env.NODE_TEST_CONTEXT ? null : setInterval(async () => {
    if (busy || store.list('settings', { key: 'module.quellen' })[0]?.value === '0') return;
    for (const type of ['sites', 'ba']) for (const row of store.list(`quellen_${type}`)) {
      if (!row.active || (row.last_run_at && Date.now() - Date.parse(row.last_run_at) < (type === 'ba' ? 1 : Number(row.interval_days) || 1) * 86400000)) continue;
      try { await run(type, row); } catch { /* The error is kept on the source. */ }
    }
  }, 3600000);
  timer?.unref();
  app.addHook('onClose', () => { if (timer) clearInterval(timer); ctx.bus.off('mail.received', listener); });
}
