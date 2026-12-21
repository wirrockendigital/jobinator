import { createTable } from '../../db.js';
import { CLOSED } from '../../entities.js';
import { APPLICATION_SELECT } from '../../core.js';
import { today, httpError } from '../../records.js';
import { importFile } from './import.js';
import { todayRoutes } from './today.js';

export const id = 'verwaltung';

export function migrate(db) {
  createTable(db, 'verwaltung_imports', ['key', 'application_id']);
}

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export function routes(app, { db, store, modules }) {
  const schema = { tags: [id] };
  const open = CLOSED.map((s) => `'${s}'`).join(', ');
  const followUps = (until = '9999-12-31') =>
    db.prepare(`${APPLICATION_SELECT} AND a.follow_up_at <= ? AND a.status NOT IN (${open}) ORDER BY a.follow_up_at`).all(until);
  todayRoutes(app, { db, store, modules });
  app.get('/followups', { schema }, () => followUps());

  const day = { type: 'string', format: 'date' };
  app.get('/calendar', {
    schema: { ...schema, querystring: { type: 'object', required: ['from', 'to'], properties: { from: day, to: day } } },
  }, (request) => {
    const { from, to } = request.query;
    return db.prepare(`
      SELECT 'followup' AS type, a.id, a.follow_up_at AS date, NULL AS title, c.name AS company_name, j.title AS job_title,
          a.id AS application_id, 0 AS done
        FROM applications a LEFT JOIN companies c ON c.id = a.company_id LEFT JOIN jobs j ON j.id = a.job_id
        WHERE a.deleted_at IS NULL AND a.follow_up_at BETWEEN ? AND ? AND a.status NOT IN (${open})
      UNION ALL
      SELECT t.kind, t.id, t.due_at, t.title, c.name, j.title, t.application_id, COALESCE(t.done, 0)
        FROM tasks t LEFT JOIN applications a ON a.id = t.application_id AND a.deleted_at IS NULL
        LEFT JOIN companies c ON c.id = a.company_id LEFT JOIN jobs j ON j.id = a.job_id
        WHERE t.deleted_at IS NULL AND substr(t.due_at, 1, 10) BETWEEN ? AND ?
      ORDER BY date`).all(from, to, from, to);
  });

  // Evidence list: everything that was sent.
  app.get('/evidence', { schema }, () => db.prepare(`${APPLICATION_SELECT} AND a.applied_at IS NOT NULL ORDER BY a.applied_at`).all());

  app.get('/stats', { schema }, () => {
    const rows = db.prepare('SELECT status, COUNT(*) AS n FROM applications WHERE deleted_at IS NULL GROUP BY status').all();
    return { total: rows.reduce((sum, r) => sum + r.n, 0), by_status: Object.fromEntries(rows.map((r) => [r.status, r.n])) };
  });

  for (const type of [XLSX, 'application/octet-stream', 'text/csv']) app.addContentTypeParser(type, { parseAs: 'buffer' }, (request, payload, done) => done(null, payload));
  app.post('/import', {
    bodyLimit: 10 * 1024 * 1024,
    schema: {
      ...schema,
      summary: 'Import an .xlsx or .csv of past applications (raw file as body). Repeating it adds nothing twice. dry_run=true only reads and returns columns and a preview; map is JSON {columnIndex: field} to override the detected columns.',
      consumes: [XLSX],
      querystring: { type: 'object', additionalProperties: false, properties: { dry_run: { type: 'boolean' }, map: { type: 'string', maxLength: 2000 } } },
    },
  }, async (request) => {
    if (!Buffer.isBuffer(request.body)) throw httpError(400, 'send the file as the request body');
    let map = {};
    try { map = JSON.parse(request.query.map || '{}'); } catch { throw httpError(400, 'invalid column mapping'); }
    return importFile(store, request.body, { map, dryRun: request.query.dry_run });
  });
}
