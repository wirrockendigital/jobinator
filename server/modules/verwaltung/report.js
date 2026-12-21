// Reports: the numbers for a period, and the evidence list for the job office as a PDF.
import { PDFDocument, StandardFonts, rgb, breakTextIntoLines } from 'pdf-lib';
import { today } from '../../records.js';

export const RANGES = ['30', '3m', 'year', 'all'];
/** First day of a period: '30' days, '3m' months, 'year' = this calendar year, 'all' = ''. */
export function since(range) {
  const d = new Date();
  if (range === '30') return today(-29);
  if (range === '3m') {
    const day = d.getDate();
    d.setDate(1);
    d.setMonth(d.getMonth() - 3);
    d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
    return d.toLocaleDateString('sv');
  }
  return range === 'year' ? `${d.getFullYear()}-01-01` : '';
}

const SENT = ['sent', 'reply', 'interview', 'offer', 'accepted', 'rejected'];
const ANSWER = ['reply', 'interview', 'offer', 'accepted', 'rejected']; // a rejection is an answer too
const TALK = ['interview', 'offer', 'accepted'];

/**
 * Counted from the status history, not only the current status: an application that was rejected after an interview still counts as a conversation.
 * Sent: it has a send date or ever reached "sent" or later. Answer: sent and ever reached reply, interview, offer, accepted or rejected.
 */
export function stats(db, from) {
  const rows = db.prepare(`
    SELECT a.status, a.applied_at, a.source, a.job_profile_id, p.name AS profile,
        (SELECT GROUP_CONCAT(e.to_status) FROM events e WHERE e.application_id = a.id AND e.type = 'status' AND e.deleted_at IS NULL) AS seen
      FROM applications a LEFT JOIN radar_profiles p ON p.id = a.job_profile_id
      WHERE a.deleted_at IS NULL AND COALESCE(a.applied_at, substr(a.created_at, 1, 10)) >= ?`).all(from);
  const out = { total: rows.length, by_status: {}, sent: 0, answered: 0, interviews: 0, accepted: 0, by_profile: [], by_source: [] };
  const groups = { by_profile: new Map(), by_source: new Map() };
  for (const r of rows) {
    out.by_status[r.status] = (out.by_status[r.status] ?? 0) + 1;
    const seen = new Set([...(r.seen?.split(',') ?? []), r.status]);
    const has = (list) => list.some((s) => seen.has(s));
    const sent = !!r.applied_at || has(SENT);
    const answered = sent && has(ANSWER);
    out.sent += sent;
    out.answered += answered;
    out.interviews += sent && has(TALK);
    out.accepted += sent && seen.has('accepted');
    for (const [key, id, name] of [['by_profile', r.job_profile_id, r.profile], ['by_source', r.source || null, r.source || null]]) {
      const g = groups[key].get(id) ?? { id, name: name ?? null, total: 0, answered: 0 };
      g.total++;
      g.answered += answered;
      groups[key].set(id, g);
    }
  }
  for (const key of Object.keys(groups)) out[key] = [...groups[key].values()].sort((a, b) => b.total - a.total);
  return out;
}

/** Applications that were sent, newest first. */
export const evidence = (db, applicationSelect, from) =>
  db.prepare(`${applicationSelect} AND a.applied_at IS NOT NULL AND a.applied_at >= ? ORDER BY a.applied_at DESC`).all(from);

const WORDS = {
  de: { title: 'Nachweis über Bewerbungen', period: { 30: 'letzte 30 Tage', '3m': 'letzte 3 Monate', all: 'alle Bewerbungen' }, year: 'seit 01.01.', made: 'erstellt am',
    cols: ['Datum', 'Firma', 'Stelle', 'Art / Quelle', 'Stand'], direct: 'Initiativbewerbung', ad: 'Bewerbung auf Anzeige', none: 'Keine gesendete Bewerbung im Zeitraum.', sign: 'Datum, Unterschrift',
    status: { new: 'Neu', interesting: 'Interessant', in_progress: 'In Arbeit', ready: 'Bereit', sent: 'Gesendet', reply: 'Antwort', interview: 'Gespräch', offer: 'Angebot', accepted: 'Zusage', rejected: 'Absage', discarded: 'Zurückgezogen' } },
  en: { title: 'Proof of applications', period: { 30: 'last 30 days', '3m': 'last 3 months', all: 'all applications' }, year: 'since 01/01/', made: 'created on',
    cols: ['Date', 'Company', 'Job', 'Type / source', 'Status'], direct: 'Unsolicited application', ad: 'Application to a job ad', none: 'No application sent in this period.', sign: 'Date, signature',
    status: { new: 'New', interesting: 'Interesting', in_progress: 'In progress', ready: 'Ready', sent: 'Sent', reply: 'Reply', interview: 'Interview', offer: 'Offer', accepted: 'Accepted', rejected: 'Rejected', discarded: 'Withdrawn' } },
};
const day = (iso) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : '');
const latin = (s) => String(s ?? '').replace(/\s+/g, ' ').replace(/[^\u0020-\u00ff\u2013\u2014\u2018-\u201e\u20ac]/g, '?'); // what the standard fonts can write

/** One A4 list for the job office: header line, table (rows never split), signature line. */
export async function evidencePdf(rows, { range, name, lang }) {
  const w = WORDS[lang] ?? WORDS.de;
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const [W, H, M, SIZE, LEAD] = [595.28, 841.89, 48, 9.5, 12.5];
  const X = [M, M + 62, M + 170, M + 290, M + 410]; // column starts; the last column ends at W - M
  const widths = X.map((x, i) => (X[i + 1] ?? W - M) - x - 8);
  const period = range === 'year' ? `${w.year}${new Date().getFullYear()}` : w.period[range] ?? w.period.all;
  let page, y;
  const head = (top = H - M) => { // a new page that starts with the column heads
    page = doc.addPage([W, H]);
    y = top;
    w.cols.forEach((c, i) => page.drawText(c, { x: X[i], y, size: SIZE, font: bold }));
    page.drawLine({ start: { x: M, y: y - 5 }, end: { x: W - M, y: y - 5 }, thickness: 0.7, color: rgb(0, 0, 0) });
    y -= 20;
  };
  head(H - M - 50); // the first page has the title above the table
  page.drawText(latin(w.title), { x: M, y: H - M, size: 18, font: bold });
  page.drawText(latin([name, period, `${w.made} ${day(today())}`].filter(Boolean).join(' · ')), { x: M, y: H - M - 20, size: SIZE, font });
  if (!rows.length) page.drawText(latin(w.none), { x: M, y, size: SIZE, font });
  for (const a of rows) {
    const cells = [day(a.applied_at), a.company_name, a.job_title, `${a.source === 'Initiativ' ? w.direct : w.ad}${a.source && a.source !== 'Initiativ' ? ` · ${a.source}` : ''}`, w.status[a.status] ?? a.status];
    const lines = cells.map((c, i) => breakTextIntoLines(latin(c), [' '], widths[i], (s) => font.widthOfTextAtSize(s, SIZE)));
    const height = Math.max(...lines.map((l) => l.length)) * LEAD + 6;
    if (y - height < M + 40) head();
    lines.forEach((ls, i) => ls.forEach((l, n) => page.drawText(l, { x: X[i], y: y - n * LEAD, size: SIZE, font: i === 1 ? bold : font })));
    y -= height;
  }
  if (y < M + 60) head();
  page.drawLine({ start: { x: W - M - 200, y: M + 20 }, end: { x: W - M, y: M + 20 }, thickness: 0.5, color: rgb(0, 0, 0) });
  page.drawText(latin(w.sign), { x: W - M - 200, y: M + 8, size: 8, font });
  doc.setTitle(latin(w.title));
  return Buffer.from(await doc.save());
}
