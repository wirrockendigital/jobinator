import { createTable } from '../../db.js';
import { CLOSED } from '../../entities.js';
import { APPLICATION_SELECT } from '../../core.js';
import { today, httpError } from '../../records.js';
import { importXlsx } from './import.js';

export const id = 'verwaltung';

export function migrate(db) {
  createTable(db, 'verwaltung_imports', ['key', 'application_id']);
}

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export function routes(app, { db, store }) {
  const schema = { tags: [id] };
  const open = CLOSED.map((s) => `'${s}'`).join(', ');
  const followUps = (until = '9999-12-31') =>
    db.prepare(`${APPLICATION_SELECT} AND a.follow_up_at <= ? AND a.status NOT IN (${open}) ORDER BY a.follow_up_at`).all(until);
  const history = `
    SELECT * FROM (
      SELECT e.*, c.name AS company_name, NULL AS imported_count FROM events e
      JOIN applications a ON a.id = e.application_id LEFT JOIN companies c ON c.id = a.company_id
      WHERE e.deleted_at IS NULL AND a.deleted_at IS NULL AND NOT (
        e.type = 'status' AND e.from_status IS NULL AND EXISTS
        (SELECT 1 FROM verwaltung_imports i WHERE i.application_id = a.id AND i.deleted_at IS NULL))
      UNION ALL
      SELECT MAX(e.id), MAX(e.created_at), MAX(e.updated_at), NULL, NULL, MAX(e.at), 'import', NULL, NULL, NULL,
        NULL, COUNT(*) FROM events e JOIN applications a ON a.id = e.application_id
      WHERE e.deleted_at IS NULL AND a.deleted_at IS NULL AND e.type = 'status' AND e.from_status IS NULL
        AND EXISTS (SELECT 1 FROM verwaltung_imports i WHERE i.application_id = a.id AND i.deleted_at IS NULL)
      GROUP BY substr(e.at, 1, 10)
    ) ORDER BY at DESC LIMIT 8`;

  app.get('/today', { schema }, () => ({ date: today(), followups: followUps(today()), recent: db.prepare(history).all() }));
  app.get('/followups', { schema }, () => followUps());

  app.get('/calendar', {
    schema: { ...schema, querystring: { type: 'object', properties: { month: { type: 'string', pattern: '^\\d{4}-\\d{2}$' } } } },
  }, (request) => {
    const month = `${request.query.month ?? today().slice(0, 7)}%`;
    return db.prepare(`
      SELECT 'followup' AS type, a.follow_up_at AS date, c.name AS title, a.id AS application_id
        FROM applications a LEFT JOIN companies c ON c.id = a.company_id
        WHERE a.deleted_at IS NULL AND a.follow_up_at LIKE ? AND a.status NOT IN (${open})
      UNION ALL
      SELECT kind, due_at, title, application_id FROM tasks WHERE deleted_at IS NULL AND due_at LIKE ?
      ORDER BY date`).all(month, month);
  });

  // Evidence list: everything that was sent.
  app.get('/evidence', { schema }, () => db.prepare(`${APPLICATION_SELECT} AND a.applied_at IS NOT NULL ORDER BY a.applied_at`).all());

  app.get('/stats', { schema }, () => {
    const rows = db.prepare('SELECT status, COUNT(*) AS n FROM applications WHERE deleted_at IS NULL GROUP BY status').all();
    return { total: rows.reduce((sum, r) => sum + r.n, 0), by_status: Object.fromEntries(rows.map((r) => [r.status, r.n])) };
  });

  for (const type of [XLSX, 'application/octet-stream']) app.addContentTypeParser(type, { parseAs: 'buffer' }, (request, payload, done) => done(null, payload));
  app.post('/import', {
    bodyLimit: 10 * 1024 * 1024,
    schema: { ...schema, summary: 'Import an .xlsx of past applications (raw file as body). Repeating it adds nothing twice.', consumes: [XLSX] },
  }, async (request) => {
    if (!Buffer.isBuffer(request.body)) throw httpError(400, 'send the .xlsx file as the request body');
    return importXlsx(store, request.body);
  });
}
