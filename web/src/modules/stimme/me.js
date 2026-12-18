// State of "Ich": what the server has (`me`), the profile the person is typing (`edit`), and the summaries of the sections.
import { reactive } from 'vue';
import { api } from '../../api.js';
import { t, STATUS_GROUPS } from '../../i18n.js';
import { autosave, pending } from './autosave.js';

export const SECTIONS = ['person', 'lebenslauf', 'projekte', 'nachweise', 'wuensche', 'stil', 'stimme'];
// fields that share the visibility of their section; the voluntary ones have a section of their own
export const PERSON = ['name', 'headline', 'address', 'city', 'phone', 'mobile', 'email', 'links'];
export const VOLUNTARY = ['birth_date', 'birth_place', 'marital_status', 'married_since', 'children'];
export const me = reactive({ loaded: false, profile: null, stations: [], projects: [], findings: [], wishes: null, templates: [], attachments: [], evidence: [], applications: [], open: null, section: null, error: '' });
export const edit = reactive({ profile: null, errors: {} }); // errors: field → text, those fields are not saved

const clone = (x) => JSON.parse(JSON.stringify(x));

export async function loadMe({ fresh = false } = {}) {
  const get = (path, key, empty) => api(path).then((v) => (me[key] = v), (e) => ((me.error = e.text), (me[key] = empty)));
  await Promise.all([
    get('/stimme/profile', 'profile', null), get('/stimme/stations', 'stations', []), get('/stimme/projects', 'projects', []),
    api('/stimme/check').then((v) => (me.findings = v.findings), () => (me.findings = [])),
    get('/radar/wishes', 'wishes', null), get('/studio/templates', 'templates', []), get('/studio/attachments', 'attachments', []),
    get('/stimme/evidence', 'evidence', []), get('/applications', 'applications', []),
  ]);
  // the typed copy is only replaced when nothing of it waits to be saved (and never by a reload that a save caused)
  if (me.profile && (!edit.profile || (fresh && !pending('profile')))) resetEdit();
  me.loaded = true;
}

export function resetEdit() {
  edit.profile = clone(me.profile);
  edit.errors = {};
}

const MAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const URL_OK = /^https?:\/\/\S+$/;

/** What may be saved: every field that is valid. A wrong field keeps its saved value; the rest goes. */
export function profileBody(draft, saved) {
  const errors = {};
  const body = clone(draft);
  if (body.email && !MAIL.test(body.email)) (errors.email = t('me_err_email')), (body.email = saved.email);
  draft.links.forEach((l, i) => { if (l.url && !URL_OK.test(l.url)) errors[`link${i}`] = t('me_err_url'); });
  // a wrong address keeps the saved links (dropping it would delete the link being corrected); an empty row is just not saved yet
  body.links = Object.keys(errors).some((k) => k.startsWith('link')) ? saved.links : draft.links.filter((l) => l.url);
  body.children = body.children.filter((c) => c.name.trim());
  body.roles = body.roles.filter((r) => r.name.trim());
  return { body, errors };
}

/** Save the typed profile 800 ms after the last edit. `section` is where an unsaved change is reported. */
export function saveProfileSoon(section = 'person') {
  const { errors } = profileBody(edit.profile, me.profile);
  edit.errors = errors;
  autosave('profile', async () => {
    const { body, errors: now } = profileBody(edit.profile, me.profile);
    edit.errors = now;
    me.profile = await api('/stimme/profile', { method: 'PUT', body });
  }, { section });
}

// --- visibility: one choice per section, a different one per field
export const visOf = (fields) => { const all = new Set(fields.map((f) => edit.profile.visibility[f])); return all.size === 1 ? [...all][0] : 'mixed'; };
export function setVis(fields, value, section) {
  for (const f of fields) edit.profile.visibility[f] = value;
  saveProfileSoon(section);
}

// --- summaries of the section headers: [text, warn?]
const lack = (pairs) => pairs.filter(([, v]) => !v).map(([k]) => t(k));
export function summary(id) {
  const p = me.profile ?? {};
  const w = me.wishes ?? {};
  const empty = t('me_sum_empty');
  const done = [t('me_sum_done')];
  if (['wuensche', 'stil'].includes(id) && !p.name && !me.stations.length) return [empty]; // a fresh start has nothing to be "missing" yet
  switch (id) {
    case 'person': {
      if (!p.name && !p.email && !p.city) return [empty];
      const miss = lack([['me_f_name', p.name], ['me_f_email', p.email], ['me_city', p.city]]);
      return miss.length ? [`⚠ ${t('me_sum_missing')}: ${miss.join(', ')}`, true] : done;
    }
    case 'lebenslauf': {
      if (!me.stations.length) return [empty];
      const n = me.stations.length;
      const hits = me.findings.length;
      const text = `${n} ${t(n === 1 ? 'me_sum_station' : 'me_sum_stations')}`;
      return hits ? [`${text} · ⚠ ${hits} ${t(hits === 1 ? 'me_sum_hint' : 'me_sum_hints')}`, true] : [text];
    }
    case 'projekte': return me.projects.length ? [`${me.projects.length} ${t(me.projects.length === 1 ? 'me_sum_project' : 'me_sum_projects')}`] : [empty];
    case 'nachweise': return me.attachments.length + me.evidence.length ? [`${me.attachments.length} ${t('me_attachmentsN')}, ${me.evidence.length} ${t('me_proofsN')}`] : [empty];
    case 'wuensche': {
      if (!me.wishes) return [t('me_wishesNeedRadarShort')];
      return w.keywords?.length && w.locations?.length ? done : [`⚠ ${t('me_sum_missing')}`, true];
    }
    case 'stil': {
      if (!me.templates.length) return [empty];
      const set = ['anschreiben', 'lebenslauf'].every((type) => me.templates.some((x) => x.doc_type === type && x.is_default));
      return set ? [t('me_styleSet')] : [`⚠ ${t('me_sum_missing')}`, true];
    }
    default: return p.usp || p.style || p.cv_facts ? done : [empty];
  }
}

/** How many open applications (before "sent") already have documents that were filled with the old data. */
export async function staleDrafts() {
  const open = me.applications.filter((a) => STATUS_GROUPS.find((g) => g.id === 'work').statuses.includes(a.status)).slice(0, 30);
  const states = await Promise.all(open.map((a) => api(`/studio/applications/${a.id}`).catch(() => null)));
  return states.filter((s) => s?.documents.some((d) => d.current)).length;
}
