// Own short links per application on the user's Shlink, and their clicks (a hint, not proof).
import { createHash } from 'node:crypto';
import { createTable } from '../../db.js';
import { getSettings, httpError } from '../../records.js';
import { createSecrets } from '../../secrets.js';

export const id = 'links';
const INTERVAL = 5 * 60 * 1000;
const SHLINK = 'links_shlink';
const LINKS = 'links_links';
const VISITS = 'links_visits';

export function migrate(db) {
  // one row: the Shlink connection (secret_sealed: the API key, secrets.seal() as base64, never in a response or the change log)
  createTable(db, SHLINK, ['url', 'domain', 'secret_sealed', 'last_poll_at', 'last_error']);
  createTable(db, LINKS, ['application_id', 'label', 'target_url', 'short_url', 'short_code', 'domain', 'visits',
    'last_visit_at']);
  // key: dedup of a visit (Shlink visits carry no id); bots are never stored
  createTable(db, VISITS, ['link_id', 'application_id', 'at', 'place', 'browser', 'device', 'referer', 'key']);
}

const str = (maxLength, minLength = 0) => ({ type: 'string', maxLength, minLength });
const object = (properties, required = []) => ({ type: 'object', additionalProperties: false, properties, required });

function webUrl(value) {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) ? url : null;
  } catch { return null; }
}

// Just enough to tell a phone from a computer; the full user agent is not kept.
const BROWSERS = [[/Edg(e|A|iOS)?\//, 'Edge'], [/OPR\/|Opera/, 'Opera'], [/SamsungBrowser/, 'Samsung Internet'],
  [/Firefox\/|FxiOS/, 'Firefox'], [/Chrome\/|CriOS/, 'Chrome'], [/Safari\//, 'Safari']];
const browserOf = (ua) => BROWSERS.find(([pattern]) => pattern.test(ua))?.[1] ?? '';
const deviceOf = (ua) => (!ua ? '' : /iPad|Tablet|Android(?!.*Mobi)/.test(ua) ? 'Tablet' : /Mobi|iPhone/.test(ua) ? 'Handy' : 'Computer');

export function routes(app, { db, store, dataDir, modules, fetch, primary }) {
  const schema = { tags: [id] };
  const human = { config: { sessionOnly: true }, schema };
  const enabled = () => getSettings(store, modules).modules.links;
  const connection = () => store.list(SHLINK)[0];
  let running, closing = false;

  const view = ({ url = '', domain = null, secret_sealed, last_poll_at = null, last_error = null } = {}) =>
    ({ url, domain: domain ?? '', has_key: Boolean(secret_sealed), last_poll_at, last_error });

  function configured() {
    const row = connection();
    if (!row?.url || !row.secret_sealed) throw httpError(409, 'linkNotConfigured');
    return row;
  }

  /** One call to the user's Shlink. Errors carry 'HTTP <status>' or a fixed key, never the key. */
  async function shlink(row, path, body) {
    const { origin } = new URL(row.url);
    let response;
    try {
      const key = createSecrets(dataDir).open(Buffer.from(row.secret_sealed, 'base64')).toString('utf8');
      response = await fetch(`${row.url}/rest/${path}`, {
        trustedOrigin: origin,
        // a redirect must not carry the API key elsewhere
        checkUrl: (url) => { if (new URL(url).origin !== origin) throw new Error('foreign redirect'); },
        headers: { 'x-api-key': key, accept: 'application/json', ...(body && { 'content-type': 'application/json' }) },
        ...(body && { method: 'POST', body: JSON.stringify(body) }),
      });
    } catch { throw httpError(502, 'linkUnreachable'); }
    if (response.status < 200 || response.status >= 300) throw httpError(502, `HTTP ${response.status}`);
    try { return JSON.parse(response.text()); } catch { throw httpError(502, 'linkBadResponse'); }
  }

  async function visitsOf(row, link) {
    const query = new URLSearchParams({ startDate: link.last_visit_at ?? link.created_at, excludeBots: 'true', itemsPerPage: '100' });
    if (link.domain) query.set('domain', link.domain);
    const found = [];
    for (let page = 1, pages = 1; page <= pages; page++) {
      query.set('page', String(page));
      const { visits } = await shlink(row, `v3/short-urls/${encodeURIComponent(link.short_code)}/visits?${query}`);
      if (!Array.isArray(visits?.data)) throw httpError(502, 'linkBadResponse');
      found.push(...visits.data);
      pages = visits.data.length ? visits.pagination?.pagesCount ?? 1 : 0;
    }
    return found;
  }

  function save(linkId, found) {
    return store.tx(() => {
      const link = store.get(LINKS, linkId); // may have been deleted while Shlink answered
      if (!link) return 0;
      let added = 0, last = link.last_visit_at;
      for (const visit of [...found].reverse()) { // Shlink lists the newest first
        const time = new Date(visit?.date ?? '');
        if (visit.potentialBot || Number.isNaN(time.getTime())) continue;
        const at = time.toISOString();
        const ua = String(visit.userAgent ?? '');
        const place = [visit.visitLocation?.cityName, visit.visitLocation?.countryName].filter(Boolean).join(', ');
        const key = createHash('sha256').update(JSON.stringify([link.short_code, visit.date, ua])).digest('hex'); // not the place: Shlink may add it later
        if (store.list(VISITS, { link_id: link.id, key }).length) continue;
        const browser = browserOf(ua), device = deviceOf(ua);
        store.insert(VISITS, { link_id: link.id, application_id: link.application_id, at, place, browser, device,
          referer: String(visit.referer ?? '').slice(0, 2000), key });
        store.insert('events', { application_id: link.application_id, at, type: 'link_click',
          text: [link.label || link.short_url, place, [browser, device].filter(Boolean).join(', ')].filter(Boolean).join(' · ') });
        added++;
        if (!last || at > last) last = at;
      }
      if (added) store.update(LINKS, link.id, { visits: (link.visits ?? 0) + added, last_visit_at: last });
      return added;
    });
  }

  async function run(row) {
    let added = 0, failure = null;
    for (const link of store.list(LINKS)) {
      if (closing || !enabled()) break;
      try {
        added += save(link.id, await visitsOf(row, link));
      } catch (error) {
        if (error.message === 'HTTP 404') continue; // deleted in Shlink: no clicks to come, not an error of the others
        failure = error.statusCode ? error.message : 'linkFetchFailed';
        if (failure === 'linkUnreachable') break; // the others would only time out too
      }
    }
    // status only: past the change log, which would otherwise grow every 5 minutes (and feed the webhooks)
    if (failure) db.prepare(`UPDATE ${SHLINK} SET last_error = ? WHERE id = ?`).run(failure, row.id);
    else db.prepare(`UPDATE ${SHLINK} SET last_error = NULL, last_poll_at = ? WHERE id = ?`).run(new Date().toISOString(), row.id);
    return added;
  }

  // never two runs at once; a second caller gets the running one
  const poll = (row) => (running ??= run(row).finally(() => { running = undefined; }));

  app.get('/settings', { schema }, () => view(connection()));

  app.put('/settings', { ...human, schema: { ...schema, body: object(
    { url: str(2048, 1), domain: { ...str(253), type: ['string', 'null'], pattern: '^[^\\s/]*$' }, key: { ...str(500), pattern: '^[!-~]*$' } }, ['url']) } },
  (request) => {
    const { url, domain, key } = request.body;
    const parsed = webUrl(url.trim());
    if (!parsed || parsed.username || parsed.password || parsed.search || parsed.hash) throw httpError(400, 'linkInvalidUrl');
    const data = { url: `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`, last_error: null };
    if (domain !== undefined) data.domain = domain || null;
    if (key) data.secret_sealed = createSecrets(dataDir).seal(Buffer.from(key)).toString('base64');
    return store.tx(() => {
      const row = connection();
      // the key belongs to the address it was given for: a new address without a new key drops it
      if (row?.url && !key && new URL(row.url).origin !== parsed.origin) data.secret_sealed = null;
      return view(row ? store.update(SHLINK, row.id, data) : store.insert(SHLINK, data));
    });
  });

  app.post('/settings/test', human, async () => {
    const row = configured();
    try {
      await shlink(row, 'health');
      await shlink(row, 'v3/short-urls?itemsPerPage=1'); // health answers without a key, this checks it
      return { ok: true };
    } catch (error) { return { ok: false, error: error.message }; }
  });

  app.post('/poll', human, async () => {
    const added = await poll(configured());
    return { ...view(connection()), added };
  });

  app.get('/links', { schema: { ...schema, querystring: object({ application_id: str(64) }) } }, (request) =>
    store.list(LINKS, request.query.application_id ? { application_id: request.query.application_id } : {})
      .map((link) => ({ ...link, visits: link.visits ?? 0 })).reverse());

  const get = (linkId) => {
    const link = store.get(LINKS, linkId);
    if (!link) throw httpError(404, 'not found');
    return link;
  };

  app.get('/links/:id/visits', { schema }, (request) =>
    store.list(VISITS, { link_id: get(request.params.id).id }).map(({ key, ...visit }) => visit)
      .sort((a, b) => b.at.localeCompare(a.at)));

  app.post('/links', { schema: { ...schema, body: object(
    { application_id: str(64, 1), target_url: str(4096, 1), label: str(200) }, ['application_id', 'target_url']) } },
  async (request, reply) => {
    const { application_id, target_url, label } = request.body;
    if (!store.get('applications', application_id)) throw httpError(400, 'unknown application_id');
    if (!webUrl(target_url)) throw httpError(400, 'linkInvalidTarget');
    const row = configured();
    const created = await shlink(row, 'v3/short-urls', { longUrl: target_url, tags: ['jobinator'], crawlable: false,
      ...(row.domain && { domain: row.domain }), ...(label && { title: label }) });
    if (!webUrl(created?.shortUrl) || typeof created.shortCode !== 'string') throw httpError(502, 'linkBadResponse');
    return reply.code(201).send(store.insert(LINKS, { application_id, label: label || null, target_url,
      short_url: created.shortUrl, short_code: created.shortCode, domain: created.domain ?? null, visits: 0 }));
  });

  app.patch('/links/:id', { schema: { ...schema, body: object({ label: str(200) }, ['label']) } }, (request) =>
    store.update(LINKS, get(request.params.id).id, { label: request.body.label || null }));

  // Only removed here, never in Shlink: links that were already sent must keep working.
  app.delete('/links/:id', human, (request) => store.tx(() => {
    const link = get(request.params.id);
    for (const visit of store.list(VISITS, { link_id: link.id })) store.remove(VISITS, visit.id);
    return { removed: store.remove(LINKS, link.id) };
  }));

  const timer = process.env.NODE_TEST_CONTEXT ? null : setInterval(() => {
    const row = connection();
    if (closing || !enabled() || !primary() || !row?.url || !row.secret_sealed) return;
    poll(row).catch(() => {}); // errors are kept on the connection
  }, INTERVAL);
  timer?.unref();
  app.addHook('onClose', async () => {
    closing = true;
    if (timer) clearInterval(timer);
    await running?.catch(() => {});
  });
}
