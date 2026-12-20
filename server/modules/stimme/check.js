// CV check: fixed rules, no AI. Months are counted exactly ("YYYY-MM"), today is the current local month.
const ym = (s) => Number(s.slice(0, 4)) * 12 + Number(s.slice(5, 7)) - 1;
const fmt = (n) => `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, '0')}`;
const WORK = ['job', 'self_employed', 'apprenticeship'];
// Only here a missing certificate is a finding; for volunteering, training and the like it is a quiet note in the list.
const CERT_KINDS = ['job', 'apprenticeship'];

/** @returns {{ code: string, level: 'must'|'should', station_id?: string, data?: object }[]} */
export function checkCv(stations, person, now = new Date()) {
  const cur = now.getFullYear() * 12 + now.getMonth();
  const limit = new Date(now.getTime() - 14 * 864e5).toLocaleDateString('sv');
  const out = [];
  const add = (level, code, s, data) => out.push({ code, level, ...(s && { station_id: s.id }), ...(data && { data }) });
  if (!stations.length) add('must', 'no_stations');
  const fields = ['name', 'email'].filter((f) => !person[f]?.trim());
  if (fields.length) add('must', 'person_missing', null, { fields });

  const spans = [];
  for (const s of stations) {
    const from = ym(s.start);
    const to = s.end ? ym(s.end) : null;
    if (to !== null && to < from) add('must', 'end_before_start', s);
    else if (s.kind !== 'volunteer') spans.push({ s, from, to: to ?? cur });
    if (from > cur) add('must', 'future_start', s);
    if (to !== null && to > cur) add('should', 'future_end', s);
    if (WORK.includes(s.kind) && !s.description?.trim()) add('should', 'no_description', s);
    if (!CERT_KINDS.includes(s.kind)) continue;
    if (!s.cert_status) add('should', 'cert_unknown', s);
    if (s.cert_status === 'missing') add('should', 'cert_missing', s);
    if (s.cert_status === 'requested' && s.cert_requested_at && s.cert_requested_at < limit) add('should', 'cert_overdue', s, { since: s.cert_requested_at });
  }
  // Overlaps are fine: only the part not covered by any earlier station counts as a gap.
  let reach = null;
  for (const { s, from, to } of spans.sort((a, b) => a.from - b.from)) {
    if (reach !== null && from - reach - 1 > 2) add('should', 'gap', s, { from: fmt(reach + 1), to: fmt(from - 1), months: from - reach - 1 });
    reach = Math.max(reach ?? to, to);
  }
  if (reach !== null && !spans.some(({ s }) => !s.end) && cur - reach - 1 > 2) add('should', 'gap_now', null, { from: fmt(reach + 1), months: cur - reach - 1 });

  const start = (f) => stations.find((s) => s.id === f.station_id)?.start ?? '9';
  return out.sort((a, b) => (a.level === 'must' ? 0 : 1) - (b.level === 'must' ? 0 : 1) || start(b).localeCompare(start(a)));
}
