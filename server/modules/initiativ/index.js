import { createTable } from '../../db.js';
import { createRecord, getSettings, httpError } from '../../records.js';
import { STATUSES } from '../../entities.js';

export const id = 'initiativ';
export function migrate(db) {
  createTable(db, 'initiativ_targets', ['company_id', 'status', 'reason', 'occasions', 'sources', 'contact_id',
    'application_id', 'notes']);
}

const TABLE = 'initiativ_targets';
const text = { type: ['string', 'null'], maxLength: 20000 };
const name = { type: 'string', pattern: '\\S', maxLength: 500 };
const object = (properties, required = []) => ({ type: 'object', additionalProperties: false, properties, required });
const lower = (s) => (s || '').trim().normalize('NFKC').toLocaleLowerCase('de');
const host = (s) => { try { const u = new URL(s); return ['http:', 'https:'].includes(u.protocol) && !u.username && !u.password ? u.hostname.toLowerCase().replace(/^www\./, '') : ''; } catch { return ''; } };
const array = (value) => { try { const a = JSON.parse(value || '[]'); return Array.isArray(a) ? a : []; } catch { return []; } };
const unique = (items) => [...new Map(items.map((item) => [JSON.stringify(item), item])).values()];
const clean = (s) => typeof s === 'string' ? s.trim().slice(0, 20000) : '';

export function routes(app, { store, bus, modules }) {
  const view = (row) => {
    const company = store.get('companies', row.company_id);
    return { ...row, occasions: array(row.occasions), sources: array(row.sources), company_name: company?.name,
      website: company?.website, contacts: store.list('contacts', { company_id: row.company_id }) };
  };
  const get = (id) => { const row = store.get(TABLE, id); if (!row) throw httpError(404, 'not found'); return row; };
  function save(data) {
    const companyName = clean(data?.name).slice(0, 500);
    if (!companyName) return;
    const website = clean(data.website);
    const address = clean(data.address);
    const companies = store.list('companies');
    const company = (host(website) && companies.find((c) => host(c.website) === host(website))) ||
      companies.find((c) => lower(c.name) === lower(companyName)) || createRecord(store, 'companies', { name: companyName });
    store.update('companies', company.id, { website: company.website || website || undefined, address: company.address || address || undefined });
    for (const contact of Array.isArray(data.contacts) ? data.contacts : []) {
      const contactName = clean(contact?.name).slice(0, 500);
      if (!contactName || store.list('contacts', { company_id: company.id }).some((c) => lower(c.name) === lower(contactName))) continue;
      createRecord(store, 'contacts', { company_id: company.id, name: contactName, role: clean(contact.role) || null,
        notes: clean(contact.url) ? `Quelle: ${clean(contact.url)}` : null });
    }
    const occasions = (Array.isArray(data.occasions) ? data.occasions : []).filter((x) => x && typeof x.text === 'string' && x.text.trim())
      .map((x) => ({ text: clean(x.text), url: clean(x.url) }));
    const sources = (Array.isArray(data.sources) ? data.sources : []).filter((x) => typeof x === 'string' && x.trim()).map(clean);
    const old = store.list(TABLE, { company_id: company.id }).find((row) => !['applied', 'dropped'].includes(row.status));
    const reason = clean(data.reason);
    if (old) return store.update(TABLE, old.id, { reason: unique([old.reason, reason].filter(Boolean)).join('\n'),
      occasions: JSON.stringify(unique([...array(old.occasions), ...occasions])), sources: JSON.stringify(unique([...array(old.sources), ...sources])) });
    return store.insert(TABLE, { company_id: company.id, status: 'new', reason, occasions: JSON.stringify(occasions), sources: JSON.stringify(sources) });
  }
  function onTarget(data) {
    try { if (getSettings(store, modules).modules.initiativ) store.tx(() => save(data)); }
    catch { app.log.error('Initiativ could not save a target'); }
  }
  bus.on('target.taken', onTarget);
  app.addHook('onClose', () => bus.off('target.taken', onTarget));
  const schema = { tags: [id] };
  const human = { config: { sessionOnly: true }, schema };
  app.get('/targets', { schema: { ...schema, querystring: object({ status: { type: 'string', enum: ['new', 'researching', 'ready', 'applied', 'dropped'] } }) } },
    (req) => store.list(TABLE, req.query).reverse().map(view));
  app.post('/targets', { config: { sessionOnly: true }, schema: { ...schema, body: object({ name, website: text, reason: text }, ['name']) } }, (req, reply) =>
    reply.code(201).send(view(store.tx(() => save(req.body)))));
  app.patch('/targets/:id', { config: { sessionOnly: true }, schema: { ...schema, body: object({ status: { type: 'string', enum: ['new', 'researching', 'ready', 'dropped'] },
    reason: text, notes: text, contact_id: { type: ['string', 'null'], maxLength: 64 } }) } }, (req) => store.tx(() => {
    const row = get(req.params.id);
    if (row.application_id) throw httpError(409, 'already applied');
    if (req.body.contact_id && store.get('contacts', req.body.contact_id)?.company_id !== row.company_id) throw httpError(400, 'contact belongs to another company');
    return view(store.update(TABLE, row.id, req.body));
  }));
  app.delete('/targets/:id', human, (req, reply) => {
    if (!store.remove(TABLE, req.params.id)) throw httpError(404, 'not found');
    return reply.code(204).send();
  });
  app.post('/targets/:id/apply', human, (req) => store.tx(() => {
    const row = get(req.params.id);
    if (row.application_id || row.status === 'applied') throw httpError(409, 'already applied');
    const contact = row.contact_id && store.get('contacts', row.contact_id);
    const notes = [row.reason, ...array(row.occasions).map((o) => [o.text, o.url].filter(Boolean).join(' – ')),
      contact && `Ansprechperson: ${[contact.name, contact.role].filter(Boolean).join(' – ')}`, row.notes].filter(Boolean).join('\n');
    const application = createRecord(store, 'applications', { company_id: row.company_id, job_id: null, status: STATUSES[0], source: 'initiativ', notes });
    return view(store.update(TABLE, row.id, { status: 'applied', application_id: application.id }));
  }));
}
