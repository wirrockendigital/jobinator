// Calendar file after RFC 5545, by hand: escaped text, lines folded at 75 octets.

/** DTSTART for a due_at, or null. Without an offset it is a floating local time, a bare date is all day. */
export function parseDue(due) {
  const m = /^(\d{4})-(\d\d)-(\d\d)(?:[T ](\d\d):(\d\d)(?::(\d\d))?(?:\.\d+)?(Z|[+-]\d\d:?\d\d)?)?$/.exec(due ?? '');
  if (!m) return null;
  const [, y, mo, d, h = '00', mi = '00', s = '00', zone] = m;
  const check = new Date(`${y}-${mo}-${d}T${h}:${mi}:${s}Z`);
  if (Number.isNaN(+check) || !check.toISOString().startsWith(`${y}-${mo}-${d}`)) return null;
  if (!m[4]) return `;VALUE=DATE:${y}${mo}${d}`;
  if (!zone) return `:${y}${mo}${d}T${h}${mi}${s}`;
  const at = new Date(due.replace(' ', 'T'));
  return Number.isNaN(+at) ? null : `:${stamp(at)}`;
}

export const stamp = (date) => date.toISOString().replace(/[-:]|\.\d+/g, '');
export const escape = (value) => String(value).replace(/[\\;,]/g, '\\$&').replace(/\r\n?|\n/g, '\\n')
  .replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '');

export function fold(line) {
  let out = '', octets = 0;
  for (const char of line) { // whole code points: UTF-8 characters are never split
    const size = Buffer.byteLength(char);
    if (octets + size > 75) { out += '\r\n '; octets = 1; }
    out += char;
    octets += size;
  }
  return out;
}

export function calendar(meetings, appUrl) {
  const now = stamp(new Date());
  const events = meetings.flatMap((m) => {
    const start = parseDue(m.due_at);
    if (!start) return [];
    const summary = m.company_name ? `Gespräch: ${[m.company_name, m.job_title].filter(Boolean).join(' – ')}` : `Gespräch: ${m.title}`;
    const link = appUrl && m.application_id ? `${appUrl.replace(/\/+$/, '')}/#/application/${m.application_id}` : '';
    const description = [m.people, link].filter(Boolean).join('\n');
    return [
      'BEGIN:VEVENT', `UID:${m.task_id}@jobinator`, `DTSTAMP:${now}`, `DTSTART${start}`,
      ...(start.startsWith(';') ? [] : ['DURATION:PT1H']),
      `SUMMARY:${escape(summary)}`,
      ...(m.place ? [`LOCATION:${escape(m.place)}`] : []),
      ...(description ? [`DESCRIPTION:${escape(description)}`] : []),
      'END:VEVENT',
    ];
  });
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Jobinator//Gespraeche//DE', ...events, 'END:VCALENDAR']
    .map(fold).join('\r\n') + '\r\n';
}
