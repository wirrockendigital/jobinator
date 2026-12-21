import { ENTITIES, REFS } from './entities.js';
import { createRecord, updateRecord, deleteRecord, getSettings, setSetting, httpError } from './records.js';

export const APPLICATION_SELECT = `
  SELECT a.*, c.name AS company_name, j.title AS job_title FROM applications a
  LEFT JOIN companies c ON c.id = a.company_id LEFT JOIN jobs j ON j.id = a.job_id
  WHERE a.deleted_at IS NULL`;

const object = (properties, required = []) => ({ type: 'object', additionalProperties: false, properties, ...(required.length && { required }) });

export function coreRoutes(app, { db, store, modules }) {
  for (const [table, { fields, required }] of Object.entries(ENTITIES)) {
    const url = `/api/v1/${table}`;
    const tags = [table];
    const filters = Object.fromEntries(Object.keys(fields).filter((f) => f in REFS || f === 'status').map((f) => [f, { type: 'string' }]));
    const read = (id) => {
      const row = table === 'applications' ? db.prepare(`${APPLICATION_SELECT} AND a.id = ?`).get(id) : store.get(table, id);
      if (!row) throw httpError(404, 'not found');
      return row;
    };

    app.get(url, { schema: { tags, querystring: object(filters) } }, (request) => {
      if (table !== 'applications') return store.list(table, request.query);
      const keys = Object.keys(request.query);
      return db.prepare(`${APPLICATION_SELECT}${keys.map((k) => ` AND a.${k} = ?`).join('')} ORDER BY a.created_at, a.rowid`)
        .all(...keys.map((k) => request.query[k]));
    });
    app.get(`${url}/:id`, { schema: { tags } }, (request) => read(request.params.id));
    // Only a person marks an application as sent (rule of the owner): an API key gets 403,
    // unless the person said so explicitly and the agent passes ?user_confirmed=true (back-filling mail already sent).
    const agentSent = (request) => table === 'applications' && request.body?.status === 'sent' && request.auth !== 'session'
      && request.query?.user_confirmed !== 'true';
    app.post(url, { schema: { tags, body: object(fields, required) } }, (request, reply) => {
      if (agentSent(request)) return reply.code(403).send({ error: 'human_only' });
      reply.code(201);
      return read(createRecord(store, table, request.body).id);
    });
    app.patch(`${url}/:id`, { schema: { tags, body: object(fields) } }, (request, reply) => {
      if (agentSent(request)) return reply.code(403).send({ error: 'human_only' });
      updateRecord(store, table, request.params.id, request.body);
      return read(request.params.id);
    });
    app.delete(`${url}/:id`, { schema: { tags } }, (request, reply) => {
      deleteRecord(store, table, request.params.id);
      return reply.code(204).send();
    });
  }

  app.get('/api/v1/settings', () => getSettings(store, modules));
  // Browser session only: the app address decides the Secure cookie flag.
  app.patch('/api/v1/settings', {
    config: { sessionOnly: true },
    schema: { body: object({ language: { type: 'string', enum: ['de', 'en'] }, app_url: { type: 'string', maxLength: 500, pattern: '^$|^https?://[^\\s]+$' } }) },
  }, (request) => {
    for (const [key, value] of Object.entries(request.body)) setSetting(store, key, value);
    return getSettings(store, modules);
  });

  const moduleList = () => {
    const enabled = getSettings(store, modules).modules;
    return modules.map((m) => ({ id: m.id, enabled: enabled[m.id], ...(m.alwaysOn && { alwaysOn: true }) }));
  };
  app.get('/api/v1/modules', moduleList);
  app.put('/api/v1/modules/:id', { config: { sessionOnly: true }, schema: { body: object({ enabled: { type: 'boolean' } }, ['enabled']) } }, (request) => {
    const module = modules.find((m) => m.id === request.params.id);
    if (!module) throw httpError(404, 'not found');
    if (module.alwaysOn) throw httpError(409, 'always on');
    setSetting(store, `module.${request.params.id}`, request.body.enabled ? '1' : '0');
    return moduleList();
  });
}
