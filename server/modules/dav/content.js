// What should be in the calendar and the address book: one .ics or .vcf per record, built from the database alone,
// so that an unchanged record gives the same bytes (no "now" anywhere).
import { CLOSED } from '../../entities.js';
import { escape, fold, parseDue, stamp } from '../gespraeche/ics.js';

// shortcut: one time zone for times without an offset; make it a setting when someone lives elsewhere.
const ZONE = 'Europe/Berlin';
const VTIMEZONE = ['BEGIN:VTIMEZONE', `TZID:${ZONE}`,
  'BEGIN:DAYLIGHT', 'TZOFFSETFROM:+0100', 'TZOFFSETTO:+0200', 'DTSTART:19700329T020000', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU', 'END:DAYLIGHT',
  'BEGIN:STANDARD', 'TZOFFSETFROM:+0200', 'TZOFFSETTO:+0100', 'DTSTART:19701025T030000', 'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU', 'END:STANDARD',
  'END:VTIMEZONE'];
const DONE_DAYS = 30;

/** 8 o'clock on that day in ZONE, as a UTC stamp. */
function morning(day) {
  const guess = new Date(`${day}T08:00:00Z`);
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: ZONE, hour: '2-digit', hourCycle: 'h23' }).format(guess));
  return stamp(new Date(guess - (hour - 8) * 3600000));
}

/** `;VALUE=DATE:…`, `;TZID=…:…` for local times, `:…Z` for times with an offset; null if unreadable. */
function when(due) {
  const value = parseDue(due);
  return value && (value.startsWith(':') && !value.endsWith('Z') ? `;TZID=${ZONE}${value}` : value);
}

const alarm = (trigger, text) => ['BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escape(text)}`, trigger, 'END:VALARM'];
const lines = (rows) => rows.map(fold).join('\r\n') + '\r\n';
const rev = (updated) => stamp(new Date(updated));

/** item: { id, updated_at, due, summary, description, place, done }, type 'VEVENT' | 'VTODO', allDayAlarm for tasks. */
export function ics(item, type, isAppointment) {
  const start = when(item.due);
  if (!start) return null;
  const timed = !start.startsWith(';VALUE=DATE');
  // a VEVENT standing in for a task (calendar without VTODO) is a whole-day entry
  const value = type === 'VEVENT' && !isAppointment ? `;VALUE=DATE:${item.due.slice(0, 10).replaceAll('-', '')}` : start;
  const summary = item.done && type === 'VEVENT' ? `✓ ${item.summary}` : item.summary;
  let alarms = [];
  if (!item.done) {
    if (!isAppointment) alarms = alarm(`TRIGGER;VALUE=DATE-TIME:${morning(item.due.slice(0, 10))}`, summary);
    else if (timed) alarms = [...alarm('TRIGGER:-P1D', summary), ...alarm('TRIGGER:-PT1H', summary)];
    // whole day: the morning before and the morning itself
    else alarms = [...alarm('TRIGGER:-PT16H', summary), ...alarm('TRIGGER:PT8H', summary)];
  }
  return lines(['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Jobinator//DAV//EN', ...(value.startsWith(';TZID') ? VTIMEZONE : []),
    `BEGIN:${type}`, `UID:${item.id}@jobinator`, `DTSTAMP:${rev(item.updated_at)}`,
    `${type === 'VTODO' ? 'DUE' : 'DTSTART'}${value}`,
    ...(type === 'VEVENT' && isAppointment && timed ? ['DURATION:PT1H'] : []),
    `SUMMARY:${escape(summary)}`,
    ...(item.place ? [`LOCATION:${escape(item.place)}`] : []),
    ...(item.description ? [`DESCRIPTION:${escape(item.description)}`] : []),
    ...(type === 'VTODO' && item.done ? ['STATUS:COMPLETED', 'PERCENT-COMPLETE:100'] : []),
    ...alarms, `END:${type}`, 'END:VCALENDAR']);
}

export function vcard(c, note) {
  const parts = c.name.trim().split(/\s+/);
  const family = parts.length > 1 ? parts.pop() : '';
  return lines(['BEGIN:VCARD', 'VERSION:3.0', 'PRODID:-//Jobinator//DAV//EN', `UID:${c.id}@jobinator`,
    `FN:${escape(c.name)}`, `N:${escape(family)};${escape(parts.join(' '))};;;`,
    ...(c.company_name ? [`ORG:${escape(c.company_name)}`] : []),
    ...(c.role ? [`TITLE:${escape(c.role)}`] : []),
    ...(c.email ? [`EMAIL;TYPE=INTERNET:${escape(c.email)}`] : []),
    ...(c.phone ? [`TEL:${escape(c.phone)}`] : []),
    ...(note ? [`NOTE:${escape(note)}`] : []),
    'CATEGORIES:Jobinator', `REV:${rev(c.updated_at)}`, 'END:VCARD']);
}

/** Every file that should exist: [{ id, url, body, type }]. `row`: the settings; an unset collection gives nothing. */
export function desired(db, row, appUrl, now = Date.now()) {
  const base = appUrl?.replace(/\/+$/, '');
  const link = (applicationId) => (base && applicationId ? `${base}/#/application/${applicationId}` : '');
  const items = [];
  const add = (collection, name, body, type) => { if (body) items.push({ id: name.split('.')[0], url: new URL(name, collection).href, body, type }); };
  const since = new Date(now - DONE_DAYS * 86400000).toISOString();

  const tasks = db.prepare(`
    SELECT t.id, t.updated_at, t.title, t.kind, t.due_at AS due, t.done, t.application_id,
      c.name AS company, j.title AS job, m.place, m.people
    FROM tasks t
    LEFT JOIN applications a ON a.id = t.application_id AND a.deleted_at IS NULL
    LEFT JOIN companies c ON c.id = a.company_id LEFT JOIN jobs j ON j.id = a.job_id
    LEFT JOIN gespraeche_meetings m ON m.task_id = t.id AND m.deleted_at IS NULL
    WHERE t.deleted_at IS NULL AND t.due_at IS NOT NULL AND (COALESCE(t.done, 0) = 0 OR t.updated_at >= ?)`).all(since);
  for (const t of tasks) {
    const appointment = t.kind === 'appointment';
    const collection = appointment ? row.send_events !== 0 && row.event_url : row.send_tasks !== 0 && row.task_url;
    if (!collection) continue;
    const type = appointment || !row.task_vtodo ? 'VEVENT' : 'VTODO';
    const who = [t.company, t.job].filter(Boolean).join(' · ');
    add(collection, `${t.id}.ics`, ics({ ...t,
      summary: [t.title, t.company].filter(Boolean).join(' · '),
      description: [who, appointment && t.people, link(t.application_id)].filter(Boolean).join('\n'),
      place: appointment ? t.place : null }, type, appointment), type);
  }

  if (row.send_followups !== 0 && row.task_url) {
    const type = row.task_vtodo ? 'VTODO' : 'VEVENT';
    const followUps = db.prepare(`
      SELECT a.id, MAX(a.updated_at, COALESCE(c.updated_at, '')) AS updated_at, a.follow_up_at AS due, c.name AS company, j.title AS job
      FROM applications a LEFT JOIN companies c ON c.id = a.company_id LEFT JOIN jobs j ON j.id = a.job_id
      WHERE a.deleted_at IS NULL AND a.follow_up_at IS NOT NULL AND a.status NOT IN (${CLOSED.map(() => '?').join(', ')})`).all(...CLOSED);
    for (const f of followUps) {
      add(row.task_url, `${f.id}.ics`, ics({ ...f,
        summary: `Wiedervorlage: ${f.company ?? ''}`,
        description: [[f.company, f.job].filter(Boolean).join(' · '), link(f.id)].filter(Boolean).join('\n') }, type, false), type);
    }
  }

  if (row.send_contacts !== 0 && row.book_url) {
    const contacts = db.prepare(`
      SELECT p.*, c.name AS company_name,
        (SELECT a.id FROM applications a WHERE a.company_id = p.company_id AND a.deleted_at IS NULL ORDER BY a.created_at DESC LIMIT 1) AS application_id
      FROM contacts p LEFT JOIN companies c ON c.id = p.company_id WHERE p.deleted_at IS NULL`).all();
    for (const c of contacts) add(row.book_url, `${c.id}.vcf`, vcard(c, [c.notes, link(c.application_id)].filter(Boolean).join('\n')), 'VCARD');
  }
  return items;
}
