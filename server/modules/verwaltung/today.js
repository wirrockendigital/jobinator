// "Today": the work list, counts per status, what happened last and what a new user still has to set up.
import { CLOSED } from '../../entities.js';
import { APPLICATION_SELECT } from '../../core.js';
import { today, getSettings } from '../../records.js';
import { profileForAi } from '../stimme/index.js';

const plusDays = (date, n) => new Date(Date.parse(`${date}T12:00Z`) + n * 86400000).toISOString().slice(0, 10);
const open = CLOSED.map((s) => `'${s}'`).join(', ');

export function todayRoutes(app, { db, store, modules }) {
  // one entry per application, or per company for imports
  const history = `
    SELECT * FROM (
      SELECT e.*, c.name AS company_name, NULL AS imported_count, COUNT(*) AS entries, MAX(e.at) AS latest FROM events e
      JOIN applications a ON a.id = e.application_id LEFT JOIN companies c ON c.id = a.company_id
      WHERE e.deleted_at IS NULL AND a.deleted_at IS NULL AND NOT (
        e.type = 'status' AND e.from_status IS NULL AND EXISTS
        (SELECT 1 FROM verwaltung_imports i WHERE i.application_id = a.id AND i.deleted_at IS NULL))
      GROUP BY e.application_id
      UNION ALL
      SELECT MAX(e.id), MAX(e.created_at), MAX(e.updated_at), NULL, NULL, MAX(e.at), 'import', NULL, NULL, NULL,
        NULL, COUNT(*), 1, MAX(e.at) FROM events e JOIN applications a ON a.id = e.application_id
      WHERE e.deleted_at IS NULL AND a.deleted_at IS NULL AND e.type = 'status' AND e.from_status IS NULL
        AND EXISTS (SELECT 1 FROM verwaltung_imports i WHERE i.application_id = a.id AND i.deleted_at IS NULL)
      GROUP BY substr(e.at, 1, 10)
    ) ORDER BY latest DESC LIMIT 8`;
  const applications = (where, ...args) => db.prepare(`${APPLICATION_SELECT} AND ${where}`).all(...args)
    .map((a) => ({ id: a.id, name: a.company_name }));
  // tasks of applications that still run, and tasks without one
  const tasks = (kind, from, to) => db.prepare(`
    SELECT t.application_id AS id, COALESCE(c.name, t.title) AS name FROM tasks t
    LEFT JOIN applications a ON a.id = t.application_id LEFT JOIN companies c ON c.id = a.company_id
    WHERE t.deleted_at IS NULL AND NOT COALESCE(t.done, 0) AND t.kind = ? AND substr(t.due_at, 1, 10) BETWEEN ? AND ?
      AND (t.application_id IS NULL OR (a.deleted_at IS NULL AND a.status NOT IN (${open})))
    ORDER BY t.due_at`).all(kind, from, to);
  const found = (sql) => db.prepare(sql).all();

  app.get('/today', { schema: { tags: ['verwaltung'] } }, () => {
    const date = today();
    const enabled = getSettings(store, modules).modules;
    const rows = [
      enabled.radar && ['finds', found("SELECT COALESCE(company_name, title) AS name FROM radar_finds WHERE deleted_at IS NULL AND status = 'new' ORDER BY score DESC")],
      enabled.scout && ['suggestions', found("SELECT name FROM scout_suggestions WHERE deleted_at IS NULL AND status = 'new' ORDER BY fit DESC")],
      ['ready', applications("a.status = 'ready' ORDER BY a.updated_at")],
      ['drafts', applications("a.status = 'in_progress' ORDER BY a.updated_at")],
      ['due', tasks('task', '0000', date)],
      // a follow-up date set by hand wins over the 14 days
      ['followup', applications(`a.status NOT IN (${open}) AND (a.follow_up_at <= ?
        OR (a.status = 'sent' AND a.follow_up_at IS NULL AND a.applied_at <= ?)) ORDER BY COALESCE(a.follow_up_at, a.applied_at)`, date, plusDays(date, -14))],
      enabled.postfach && ['mail', found("SELECT from_addr AS name FROM postfach_mails WHERE deleted_at IS NULL AND application_id IS NULL AND COALESCE(matched_by, '') = '' ORDER BY date DESC")],
      enabled.gespraeche && ['meetings', tasks('appointment', date, plusDays(date, 7)).filter((m) => m.id)],
    ].filter((r) => r && r[1].length).map(([key, items]) => ({ key, count: items.length, items: items.slice(0, 3) }));

    const by_status = Object.fromEntries(found('SELECT status, COUNT(*) AS n FROM applications WHERE deleted_at IS NULL GROUP BY status').map((r) => [r.status, r.n]));
    const setup = [
      enabled.stimme && { key: 'profile', done: !!profileForAi(store).trim() },
      enabled.postfach && { key: 'mail', done: !!store.list('postfach_accounts').length },
      { key: 'first', done: !!(store.list('applications').length || (enabled.radar && store.list('radar_profiles').length) || (enabled.scout && store.list('scout_profiles').length)) },
    ].filter(Boolean);
    return {
      date, rows, by_status, setup,
      followups: db.prepare(`${APPLICATION_SELECT} AND a.follow_up_at <= ? AND a.status NOT IN (${open}) ORDER BY a.follow_up_at`).all(date),
      recent: found(history),
    };
  });
}
