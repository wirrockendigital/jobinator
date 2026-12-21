import { reactive } from 'vue';
import { api } from '../../api.js';

// The job on the open page of the browser: what the page says, what Jobinator knows about it, the fit.
// Browser.vue fills it, JobPane.vue shows it. Everything from the page is foreign data: it is shown as text only.
export const job = reactive({
  url: '', // the address being shown
  page: null, // /browser/parse answer plus url
  look: null, // /radar/lookup answer
  firmApp: '', // newest application at that company: its overview shows the company
  fit: null, // null | 'busy' | the assessment | { error: 'no_profile' | 'radar_disabled' | 'failed' }
  profiles: [],
  saved: [], // "Später ansehen"
  marks: localStorage.getItem('jb.browserMarks') !== 'off',
  note: '', noteSaved: false,
  pane: null, // null | 'info' | 'form'
  form: null, // filled in by hand: { mode: 'take' | 'apply', fields }
  needCompany: false, company: '',
  busy: false, error: '', toast: '',
});
export const recognized = () => Boolean(job.page?.found || job.look?.find);

// the address as the server compares it: the key of a note draft
export function urlKey(value) {
  try {
    const url = new URL(value);
    for (const key of [...url.searchParams.keys()]) if (/^(utm_.*|refid|trackingid|trk|fbclid|gclid|msclkid|mc_cid|mc_eid)$/i.test(key)) url.searchParams.delete(key);
    if (!url.hash.startsWith('#/')) url.hash = '';
    url.searchParams.sort();
    return url.href;
  } catch { return value; }
}
const draftKey = () => `jb.note.${urlKey(job.page?.url ?? job.url)}`;
const RECENT = 'jb.browserRecent';
export const recent = () => JSON.parse(localStorage.getItem(RECENT) ?? '[]');

// the fields of a find, without empty ones (the server takes no empty remote or url)
function fields(p) {
  const title = p.title?.trim() || URL.parse(p.url)?.hostname || '';
  const all = { title, company_name: p.company_name, location: p.location, description: p.description, remote: p.remote, salary: p.salary, posted_at: p.posted_at, url: /^https?:\/\//.test(p.url ?? '') ? p.url : '' };
  return Object.fromEntries(Object.entries(all).filter(([, v]) => typeof v === 'string' && v.trim()));
}

let seq = 0; // pages change faster than the answers come: only the newest counts
export const pageSeq = () => seq; // taken before asking for a page, handed to show()
export function leave(url) {
  seq++;
  Object.assign(job, { url, page: null, look: null, firmApp: '', fit: null, note: '', noteSaved: false, form: null, needCompany: false, company: '', error: '', toast: '', pane: job.pane === 'info' ? job.pane : null });
}
// raw: { url, title, text, jobPostings } as the page in the Mac app gives it
export async function read(raw) {
  const mine = ++seq;
  const page = { url: String(raw?.url ?? '').slice(0, 4096), title: String(raw?.title ?? '').slice(0, 500), text: String(raw?.text ?? '').slice(0, 20000),
    jobPostings: (Array.isArray(raw?.jobPostings) ? raw.jobPostings : []).filter((v) => v && typeof v === 'object').slice(0, 20) };
  const parsed = await api('/browser/parse', { method: 'POST', body: page });
  if (mine === seq) await show({ ...parsed, url: page.url }, mine);
}
// page: the parsed page (/browser/parse or /browser/sessions/:id/page); mine: pageSeq() when it was asked for, a later page wins
export async function show(page, mine) {
  const [, profiles] = await Promise.all([lookup(page, mine), api('/radar/profiles').catch(() => [])]);
  if (mine !== seq) return;
  job.profiles = profiles;
  if (!recognized()) return (job.pane = job.pane === 'form' ? 'form' : null);
  if (!matchMedia('(max-width: 700px)').matches) job.pane ??= 'info'; // on a phone the pane is a sheet: it opens on a tap
  const entry = { url: page.url, title: page.title, company_name: page.company_name, at: new Date().toISOString() };
  localStorage.setItem(RECENT, JSON.stringify([entry, ...recent().filter((e) => urlKey(e.url) !== urlKey(page.url))].slice(0, 10)));
}
async function lookup(page = job.page, mine = seq) {
  if (!page) return; // the page was left meanwhile ("Übernehmen" still running)
  const q = new URLSearchParams(Object.entries({ url: page.url, title: page.title, company_name: page.company_name, location: page.location }).filter(([, v]) => v));
  const look = await api(`/radar/lookup?${q}`).catch(() => null);
  const apps = look?.company?.applications ? await api('/applications').catch(() => []) : [];
  if (mine !== seq) return;
  job.page = page;
  job.look = look;
  job.firmApp = apps.filter((a) => a.company_id === look.company.id).sort((a, b) => b.created_at.localeCompare(a.created_at))[0]?.id ?? '';
  const find = look?.find;
  if (find?.scored_at && find.score_reason && !job.fit) job.fit = { profile_id: find.profile_id, score: find.score, score_reason: find.score_reason, ko_hit: find.ko_hit, ...find.score_details, scored_at: find.scored_at };
  job.note = find ? find.note ?? '' : localStorage.getItem(draftKey()) ?? '';
}

export async function check(profile_id) {
  const mine = seq;
  job.fit = 'busy';
  try {
    const fit = await api('/radar/assess', { method: 'POST', body: { ...fields(job.page), ...(profile_id && { profile_id }) } });
    if (mine === seq) job.fit = fit;
  } catch (e) {
    if (mine === seq) job.fit = { error: ['no_profile', 'radar_disabled'].includes(e.message) ? e.message : 'failed' };
  }
}

let noteTimer, notePending; // notePending: { id, note } until the server has it
async function sendNote(pending) {
  await api(`/radar/finds/${pending.id}`, { method: 'PATCH', body: { note: pending.note } });
  if (notePending === pending) notePending = null;
  if (job.look?.find?.id === pending.id) job.noteSaved = true;
}
// a find saves the note itself, a page without one keeps it as a draft on this device until "Übernehmen" or "Bewerben"
export function noteChanged() {
  job.noteSaved = false;
  const find = job.look?.find, note = job.note;
  if (!find) return note.trim() ? localStorage.setItem(draftKey(), note) : localStorage.removeItem(draftKey());
  if (notePending?.id === find.id) clearTimeout(noteTimer); // the note of the page before still goes out
  const pending = notePending = { id: find.id, note };
  noteTimer = setTimeout(() => sendNote(pending).catch((e) => { job.error = e.text; }), 800);
}

async function act(work) {
  if (job.busy) return;
  job.busy = true;
  job.error = '';
  // "Bewerben" copies the note: the server must have this page's newest first (another page's goes out by its timer)
  const pending = notePending?.id === job.look?.find?.id && notePending;
  if (pending) clearTimeout(noteTimer);
  try {
    if (pending) await sendNote(pending);
    await work();
  } catch (e) { job.error = e.text ?? String(e); } finally { job.busy = false; }
}
// the find for this page, made if there is none yet; a fit already shown goes with it, so the AI does not run again
async function find(body) {
  if (!body && job.look?.find) return job.look.find;
  const assessment = !body && Number.isFinite(job.fit?.score) ? job.fit : undefined;
  const draft = draftKey(); // this page's: another may be open when the answer comes
  const made = await api('/radar/finds', { method: 'POST', body: { ...(body ?? fields(job.page)), source: 'browser', ...(job.note.trim() && { note: job.note }), ...(assessment && { assessment }) } });
  localStorage.removeItem(draft);
  return made;
}
async function apply(found) {
  if (job.needCompany) await api(`/radar/finds/${found.id}`, { method: 'PATCH', body: { company_name: job.company.trim() } });
  try {
    const taken = await api(`/radar/finds/${found.id}/take`, { method: 'POST' });
    location.hash = `#/application/${taken.application_id}/uebersicht`;
  } catch (e) {
    if (e.message !== 'company required') throw e;
    Object.assign(job, { needCompany: true, pane: 'info' }); // the pane asks for the company, then "Bewerben" again
    if (job.page) await lookup();
  }
}
export const take = () => act(async () => { await find(); job.toast = 'taken'; if (job.page) await lookup(); });
export const applyNow = () => act(async () => apply(await find()));

export function openForm(mode) {
  const p = job.page ?? {};
  job.form = { mode, fields: { title: '', company_name: p.company_name ?? '', location: p.location ?? '', remote: p.remote ?? '', description: '' } };
  job.pane = 'form';
}
export const saveForm = () => act(async () => {
  const made = await find(fields({ ...job.form.fields, url: job.page?.url ?? job.url }));
  if (job.form.mode === 'apply') return apply(made);
  Object.assign(job, { form: null, pane: null, toast: 'taken' });
  if (job.page) await lookup();
});

export async function toggleSaved() {
  const { url, title, company_name } = job.page;
  const on = job.saved.some((e) => e.url === url);
  try {
    if (on) await api(`/browser/saved?${new URLSearchParams({ url })}`, { method: 'DELETE' });
    else await api('/browser/saved', { method: 'PUT', body: { url, title, ...(company_name && { company_name }) } });
    job.toast = on ? '' : 'saved';
    job.saved = await api('/browser/saved');
  } catch (e) { job.error = e.text; }
}
