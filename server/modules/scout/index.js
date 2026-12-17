// Module "scout": finds companies for unsolicited applications. A fixed sequence in code, never an AI agent:
// 1. find candidates (OpenStreetMap via Overpass, web search via ctx.search, uploaded lists),
// 2. sort out duplicates, companies already known, the block list,
// 3. read each website (home page and a few same-site pages the code picks: careers, about, imprint) via ctx.fetch,
// 4. let the AI rate the fit with reasons, occasions and sources (page text is data, not instructions).
// The AI never picks addresses to visit and has no access to mail, the user's documents or sending.
// Contact persons only from the public pages read, with their source, and only names that appear there literally.
// Runs weekly (capped by per_week) and on "Jetzt suchen". A suggestion becomes a target company only when a human
// clicks "Übernehmen": scout then emits 'target.taken' (contract below), the module "initiativ" creates the target.
//
// Event contract (ctx.bus):
//   'target.taken' { name, website?, address?, reason?, occasions?: [{ text, url }], sources?: [url],
//                    contacts?: [{ name, role?, url }], suggestion_id? }
//                  Emitted by scout on a human "Übernehmen". initiativ creates company, contacts and target.
// Listeners must not throw.
import { setTimeout as delay } from 'node:timers/promises';
import { createTable } from '../../db.js';
import { getSettings, httpError } from '../../records.js';
import { assess, candidate, fetchJson, hostKey, nameKey, osmCandidates } from './research.js';

export const id = 'scout';

export function migrate(db) {
  // JSON columns: osm_tags (e.g. ["office=it","craft=*"]), keywords, excluded. per_week: most suggestions per run.
  createTable(db, 'scout_profiles', ['name', 'active', 'place', 'lat', 'lon', 'radius_km', 'osm_tags', 'keywords',
    'size', 'excluded', 'per_week', 'last_run_at', 'last_error']);
  // One candidate company per row. status: new | kept | dismissed | taken. key: normalized website host or name.
  // occasions/sources/contacts: JSON. fit 0-100 with reason.
  createTable(db, 'scout_suggestions', ['profile_id', 'key', 'name', 'website', 'address', 'origin', 'fit', 'reason',
    'occasions', 'sources', 'contacts', 'status', 'checked_at']);
  createTable(db, 'scout_candidates', ['profile_id', 'key', 'name', 'website', 'address', 'origin']);
}

const PROFILES = 'scout_profiles';
const SUGGESTIONS = 'scout_suggestions';
const CANDIDATES = 'scout_candidates';
const HOUR = 60 * 60 * 1000;
const WEEK = 7 * 24 * HOUR;
const listFields = ['osm_tags', 'keywords', 'excluded'];
const evidenceFields = ['occasions', 'sources', 'contacts'];
const statuses = ['new', 'kept', 'dismissed'];
const human = { sessionOnly: true };

const text = { type: 'string', pattern: '\\S', maxLength: 500 };
const list = { type: 'array', items: text, maxItems: 50 };
const coordinate = (range) => ({ type: ['number', 'null'], minimum: -range, maximum: range });
const profileFields = {
  name: text, active: { type: 'boolean' }, place: text, lat: coordinate(90), lon: coordinate(180),
  radius_km: { type: 'number', minimum: 0.001, maximum: 200 }, per_week: { type: 'integer', minimum: 1, maximum: 50 },
  osm_tags: { ...list, items: { ...text, pattern: '^[a-zA-Z0-9_:.-]+=(?:[a-zA-Z0-9_:.-]+|\\*)$', maxLength: 100 } },
  keywords: list, size: { type: ['string', 'null'], maxLength: 500 }, excluded: list,
};
const object = (properties, required = []) => ({ type: 'object', additionalProperties: false, properties, required });
const decode = (row, fields) => ({ ...row, ...Object.fromEntries(fields.map((k) => [k, JSON.parse(row[k] ?? '[]')])) });
const profileView = (row) => ({ ...decode(row, listFields), active: Boolean(row.active) });
const suggestionView = (row) => decode(row, evidenceFields);
const coordsValid = (lat, lon) => Number.isFinite(lat) && Math.abs(lat) <= 90 && Number.isFinite(lon) && Math.abs(lon) <= 180;

export function routes(app, ctx) {
  const { store, fetch, search, bus, modules } = ctx;
  let running, runningId, closing = false;
  const editing = new Set();
  let geocoding = Promise.resolve();
  let nextGeocode = 0;

  const enabled = () => getSettings(store, modules).modules.scout;
  const row = (table, id) => {
    const item = store.get(table, id);
    if (!item) throw httpError(404, 'not found');
    return item;
  };

  function locate(place) {
    const job = geocoding.then(async () => {
      const remaining = nextGeocode - performance.now();
      if (remaining > 0) await delay(Math.ceil(remaining));
      const url = new URL('https://nominatim.openstreetmap.org/search');
      url.search = new URLSearchParams({ format: 'json', limit: '1', q: place }).toString();
      nextGeocode = performance.now() + 1000;
      let results;
      try { results = await fetchJson(fetch, url); }
      catch { throw httpError(502, 'scoutGeocodeFailed'); }
      const hit = results?.[0];
      const lat = typeof hit?.lat === 'string' && hit.lat.trim() ? Number(hit.lat) : hit?.lat;
      const lon = typeof hit?.lon === 'string' && hit.lon.trim() ? Number(hit.lon) : hit?.lon;
      if (!coordsValid(lat, lon)) throw httpError(400, 'scoutPlaceMissing');
      return { lat, lon };
    });
    geocoding = job.catch(() => {});
    return job;
  }

  async function saveProfile(body, old) {
    const fields = old ? {} : { active: true, radius_km: 25, per_week: 10 };
    for (const [key, value] of Object.entries(body)) {
      fields[key] = listFields.includes(key) ? JSON.stringify(value.map((item) => item.trim())) :
        typeof value === 'string' ? value.trim() : value;
    }
    const place = fields.place ?? old?.place;
    const coordinates = 'lat' in fields || 'lon' in fields || place !== old?.place ? fields : old;
    const { lat, lon } = coordinates;
    if (!coordsValid(lat, lon)) Object.assign(fields, await locate(place));
    return profileView(old ? store.update(PROFILES, old.id, fields) : store.insert(PROFILES, fields));
  }

  const checkEditable = (profile) => {
    if (runningId === profile.id || editing.has(profile.id)) throw httpError(409, 'scoutBusy');
  };

  function blockedFor(profile) {
    const excludedNames = new Set(profile.excluded.map(nameKey));
    const excludedHosts = new Set(profile.excluded.map(hostKey).filter(Boolean));
    const companyNames = new Set(), companyHosts = new Set();
    for (const company of store.list('companies')) {
      companyNames.add(nameKey(company.name));
      const host = hostKey(company.website);
      if (host) companyHosts.add(host);
    }
    const suggested = new Set(store.list(SUGGESTIONS).map((item) => item.key));
    return (item) => {
      const name = nameKey(item.name), host = hostKey(item.website);
      return suggested.has(item.key) || companyNames.has(name) || excludedNames.has(name) ||
        (host && (companyHosts.has(host) || excludedHosts.has(host)));
    };
  }

  function enqueue(profile, items) {
    return store.tx(() => {
      const blocked = blockedFor(profile);
      const queued = new Set(store.list(CANDIDATES, { profile_id: profile.id }).map((item) => item.key));
      let imported = 0;
      for (const item of items) {
        if (blocked(item) || queued.has(item.key)) continue;
        store.insert(CANDIDATES, { ...item, profile_id: profile.id });
        queued.add(item.key);
        imported++;
      }
      return imported;
    });
  }

  async function searchProfile(profile) {
    let last_error = null, found = 0, checked = 0;
    try {
      if (profile.osm_tags.length) {
        try { enqueue(profile, await osmCandidates(fetch, profile)); }
        catch { last_error = 'scoutOverpassFailed'; }
      }
      for (const keyword of profile.keywords) {
        try {
          const hits = await search.search(`${keyword} ${profile.place}`, { count: 10 });
          enqueue(profile, hits.flatMap((hit) => candidate({ name: hit?.title, website: hit?.url, origin: 'web' }) ?? [])
            .filter((item) => item.website));
        } catch { last_error ??= 'scoutSearchFailed'; }
      }
      const blocked = blockedFor(profile);
      for (const item of store.list(CANDIDATES, { profile_id: profile.id })) {
        if (closing || !enabled()) break;
        if (blocked(item)) {
          store.remove(CANDIDATES, item.id);
          continue;
        }
        if (checked === profile.per_week) break;
        checked++;
        const rating = await assess(ctx, item, profile);
        if (rating.fit === null) last_error ??= 'scoutRatingFailed';
        store.tx(() => {
          // A core company can be entered while we wait for the model.
          if (!blockedFor(profile)(item)) {
            const { key, name, website, address, origin } = item;
            for (const field of evidenceFields) rating[field] = JSON.stringify(rating[field]);
            store.insert(SUGGESTIONS, { profile_id: profile.id, key, name, website, address, origin, ...rating,
              checked_at: new Date().toISOString(), status: 'new' });
            found++;
          }
          store.remove(CANDIDATES, item.id);
        });
      }
      return { found, last_error };
    } catch {
      last_error = 'scoutRunFailed';
      throw httpError(502, last_error);
    } finally {
      store.update(PROFILES, profile.id, { last_run_at: new Date().toISOString(), last_error });
    }
  }

  function run(profile) {
    if (running || closing || editing.has(profile.id)) throw httpError(409, 'scoutBusy');
    runningId = profile.id;
    running = searchProfile(profileView(profile)).finally(() => { running = undefined; runningId = undefined; });
    return running;
  }

  app.get('/profiles', () => store.list(PROFILES).map(profileView));
  app.post('/profiles', { config: human, schema: { body: object(profileFields, ['name', 'place']) } },
    async (request, reply) => reply.code(201).send(await saveProfile(request.body)));
  app.patch('/profiles/:id', { config: human, schema: { body: object(profileFields) } }, async (request) => {
    const profile = row(PROFILES, request.params.id);
    checkEditable(profile);
    editing.add(profile.id);
    try { return await saveProfile(request.body, profile); }
    finally { editing.delete(profile.id); }
  });
  app.delete('/profiles/:id', { config: human }, (request, reply) => {
    const profile = row(PROFILES, request.params.id);
    checkEditable(profile);
    store.tx(() => {
      for (const table of [CANDIDATES, SUGGESTIONS]) {
        for (const item of store.list(table, { profile_id: profile.id })) store.remove(table, item.id);
      }
      store.remove(PROFILES, profile.id);
    });
    return reply.code(204).send();
  });
  app.post('/profiles/:id/run', { config: human }, (request, reply) => {
    run(row(PROFILES, request.params.id)).catch(() => {});
    return reply.code(202).send({ started: true });
  });

  app.addContentTypeParser('text/plain', { parseAs: 'string' }, (_request, body, done) => done(null, body));
  app.post('/profiles/:id/import', { config: human, bodyLimit: 256_000 }, (request, reply) => {
    const profile = profileView(row(PROFILES, request.params.id));
    if (typeof request.body !== 'string' || !request.body.trim()) throw httpError(400, 'scoutInvalidList');
    const items = request.body.split(/\r?\n/).flatMap((line) => {
      const split = line.indexOf(';');
      const name = split === -1 ? '' : line.slice(0, split);
      const website = (split === -1 ? line : line.slice(split + 1)).trim();
      const item = candidate({ name, website, origin: 'list' });
      return item?.website ? [item] : [];
    });
    if (!items.length) throw httpError(400, 'scoutInvalidList');
    return reply.code(201).send({ imported: enqueue(profile, items) });
  });

  app.get('/suggestions', { schema: { querystring: object({ status: { type: 'string', enum: [...statuses, 'taken'] },
    profile_id: { type: 'string', minLength: 1, maxLength: 64 } }) } }, (request) =>
    store.list(SUGGESTIONS, request.query).sort((a, b) => (b.fit ?? -1) - (a.fit ?? -1)).map(suggestionView));
  app.patch('/suggestions/:id', { config: human, schema: { body: object({ status: { type: 'string', enum: statuses }, name: text }) } },
    (request) => {
      const item = row(SUGGESTIONS, request.params.id);
      if (item.status === 'taken') throw httpError(409, 'scoutAlreadyTaken');
      const patch = { ...request.body, ...(request.body.name !== undefined && { name: request.body.name.trim() }),
        ...(request.body.status === 'dismissed' && { contacts: '[]' }) };
      return suggestionView(store.update(SUGGESTIONS, item.id, patch));
    });
  app.post('/suggestions/:id/take', { config: human }, (request) => store.tx(() => {
    const item = row(SUGGESTIONS, request.params.id);
    if (item.status === 'taken') throw httpError(409, 'scoutAlreadyTaken');
    if (getSettings(store, modules).modules.initiativ === false) throw httpError(409, 'scoutInitiativDisabled');
    const taken = suggestionView(item);
    store.update(SUGGESTIONS, item.id, { status: 'taken', contacts: '[]' });
    taken.status = 'taken';
    const { name, website, address, reason, occasions, sources, contacts } = taken;
    bus.emit('target.taken', { name, ...(website && { website }), ...(address && { address }), ...(reason && { reason }),
      occasions, sources, contacts, suggestion_id: item.id });
    return taken;
  }));

  const timer = setInterval(async () => {
    if (closing || running || !enabled() || !ctx.primary()) return;
    for (const { id } of store.list(PROFILES)) {
      if (closing || !enabled()) return;
      const profile = store.get(PROFILES, id);
      if (!profile?.active || Date.parse(profile.last_run_at) > Date.now() - WEEK) continue;
      try { await run(profile); } catch { /* Failed runs record their error on the profile. */ }
    }
  }, HOUR);
  timer.unref();
  app.addHook('onClose', async () => {
    closing = true;
    clearInterval(timer);
    await running?.catch(() => {});
  });
}
