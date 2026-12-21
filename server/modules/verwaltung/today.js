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
    SELECT t.application_id AS id, COALESCE(c.name, t.title) AS name, t.due_at AS at, t.id AS task_id FROM tasks t
    LEFT JOIN applications a ON a.id = t.application_id LEFT JOIN companies c ON c.id = a.company_id
    WHERE t.deleted_at IS NULL AND NOT COALESCE(t.done, 0) AND t.kind = ? AND substr(t.due_at, 1, 10) BETWEEN ? AND ?
      AND (t.application_id IS NULL OR (a.deleted_at IS NULL AND a.status NOT IN (${open})))
    ORDER BY t.due_at`).all(kind, from, to);
  // past interviews nobody has followed up: not ticked off, no note, and the application still sits at "interview"
  // An offer, a closed status or a recorded result means the outcome is recorded.
  const unreviewed = (nowLocal) => db.prepare(`
    SELECT t.application_id AS id, c.name AS name, t.due_at AS at, t.id AS task_id FROM tasks t
    JOIN applications a ON a.id = t.application_id AND a.deleted_at IS NULL AND a.status = 'interview'
    LEFT JOIN companies c ON c.id = a.company_id
    WHERE t.deleted_at IS NULL AND t.kind = 'appointment' AND NOT COALESCE(t.done, 0) AND COALESCE(t.notes, '') = ''
      AND NOT EXISTS (SELECT 1 FROM gespraeche_meetings m WHERE m.task_id = t.id AND m.deleted_at IS NULL AND trim(COALESCE(m.result, '')) <> '')
      AND (CASE WHEN length(t.due_at) > 10 THEN replace(t.due_at, ' ', 'T') <= ? ELSE t.due_at < ? END)
    ORDER BY t.due_at DESC`).all(nowLocal, nowLocal.slice(0, 10));
  const found = (sql) => db.prepare(sql).all();

  app.get('/today', { schema: { tags: ['verwaltung'] } }, () => {
    const date = today();
    const enabled = getSettings(store, modules).modules;
    const nowLocal = `${date}T${new Date().toTimeString().slice(0, 5)}`;
    // one that is already over today goes to "how did it go", not to "prepare"
    const meetings = enabled.gespraeche ? tasks('appointment', date, plusDays(date, 7))
      .filter((m) => m.id && !(m.at.length > 10 && m.at.replace(' ', 'T') <= nowLocal)) : [];
    const soon = meetings.length && meetings[0].at.slice(0, 10) <= plusDays(date, 1);
    // "What next" order: an interview today or tomorrow, a deadline, a folder ready to send, a follow-up, then
    // the rest. An interview further out waits behind the follow-ups; "how did it go" is a memory aid, so it
    // comes after the time-bound rows; finds and suggestions are always the lowest.
    const rows = [
      soon && ['meetings', meetings],
      ['due', [...tasks('task', '0000', date), ...tasks('deadline', '0000', date)].sort((a, b) => a.at.localeCompare(b.at))],
      ['ready', applications("a.status = 'ready' ORDER BY a.updated_at")],
      // a follow-up date set by hand wins over the 14 days
      ['followup', applications(`a.status = 'sent' AND (a.follow_up_at <= ?
        OR (a.follow_up_at IS NULL AND a.applied_at <= ?)) ORDER BY COALESCE(a.follow_up_at, a.applied_at)`, date, plusDays(date, -14))],
      !soon && ['meetings', meetings],
      enabled.gespraeche && ['review', unreviewed(nowLocal)],
      enabled.postfach && ['mail', found("SELECT from_addr AS name FROM postfach_mails WHERE deleted_at IS NULL AND application_id IS NULL AND COALESCE(matched_by, '') = '' ORDER BY date DESC")],
      ['drafts', applications("a.status = 'in_progress' ORDER BY a.updated_at")],
      enabled.radar && ['finds', found("SELECT COALESCE(company_name, title) AS name FROM radar_finds WHERE deleted_at IS NULL AND status = 'new' ORDER BY score DESC")],
      enabled.scout && enabled.initiativ && ['suggestions', found("SELECT name FROM scout_suggestions WHERE deleted_at IS NULL AND status IN ('new', 'kept') ORDER BY fit DESC")],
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
