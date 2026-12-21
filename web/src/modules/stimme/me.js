// State of "Ich": what the server has (`me`), the profile the person is typing (`edit`), and the summaries of the sections.
import { reactive } from 'vue';
import { api } from '../../api.js';
import { t, STATUS_GROUPS } from '../../i18n.js';
import { autosave, pending } from './autosave.js';

// the overview "Ich": groups of rows, each opening #/me/<id> (icons: 24×24 line paths)
export const ROWS = [
  { group: 'you', rows: [
    ['person', 'M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2M12 3a4 4 0 100 8 4 4 0 000-8'],
    ['wuensche', 'M12 3a9 9 0 100 18 9 9 0 000-18M12 8a4 4 0 100 8 4 4 0 000-8'],
    ['ausmacht', 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z'],
    ['stimme', 'M21 12a8 8 0 01-11.6 7.1L4 20l1-4.6A8 8 0 1121 12M8 11h8M8 14h5'],
  ] },
  { group: 'cv', rows: [
    ['lebenslauf', 'M5 5h14a2 2 0 012 2v12a2 2 0 01-2 2H5a2 2 0 01-2-2V7a2 2 0 012-2M3 10h18M8 3v4M16 3v4'],
    ['projekte', 'M3 6a2 2 0 012-2h4l2 3h8a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2z'],
    ['nachweise', 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z'],
  ] },
  { group: 'docs', rows: [
    ['stil', 'M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8zM14 2v6h6M16 13H8M16 17H8'],
    ['vorschau', 'M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8M12 9a3 3 0 100 6 3 3 0 000-6'],
  ] },
];
// fields that share the visibility of their section; the voluntary ones have a section of their own
export const PERSON = ['name', 'headline', 'street', 'postal_code', 'city', 'phone', 'mobile', 'email', 'links'];
export const VOLUNTARY = ['birth_date', 'birth_place', 'marital_status', 'married_since', 'children'];
export const me = reactive({ loaded: false, profile: null, stations: [], projects: [], findings: [], wishes: null, templates: [], attachments: [], evidence: [], applications: [], versions: [], learn: [], certNote: null, certError: '', error: '' });
export const edit = reactive({ profile: null, errors: {} }); // errors: field → text, those fields are not saved
// the explanation for missing certificates: the typed copy, the AI's proposal, and whether its fields are open while still empty
export const cert = reactive({ draft: null, proposal: '', writing: false });
// the CV page: the open dialog ({ station, jump?, proposal?, file? }), the certificate picker, and the preview pane (open is kept on this device)
export const cvUi = reactive({ dialog: null, choose: false, open: localStorage.getItem('jb.cvPreview') !== 'off', full: false });
/** Only for these kinds a missing certificate is a finding (as server/modules/stimme/check.js). */
export const CERT_KINDS = ['job', 'apprenticeship'];

const clone = (x) => JSON.parse(JSON.stringify(x));

export async function loadMe({ fresh = false } = {}) {
  me.error = '';
  const editing = () => ['profile', 'sv-usp', 'sv-voice'].some(pending);
  const wasEditing = editing();
  // a failed reload keeps what is shown
  const get = (path, key) => api(path).then((v) => (me[key] = v), (e) => (me.error = e.text));
  await Promise.all([
    get('/stimme/profile', 'profile'), get('/stimme/stations', 'stations'), get('/stimme/projects', 'projects'),
    api('/stimme/check').then((v) => (me.findings = v.findings), () => (me.findings = [])),
    get('/radar/wishes', 'wishes'), get('/studio/templates', 'templates'), get('/studio/attachments', 'attachments'),
    get('/stimme/evidence', 'evidence'), get('/applications', 'applications'), get('/stimme/versions', 'versions'), get('/stimme/learn?status=open', 'learn'),
    api('/stimme/cert-note').then((v) => ((me.certNote = v), (me.certError = '')), (e) => (me.certError = e.text)),
  ]);
  // the typed copy is only replaced when nothing of it waits to be saved (and never by a reload that a save caused)
  if (me.profile && (!edit.profile || (fresh && !wasEditing && !editing()))) resetEdit();
  if (me.certNote && (!cert.draft || (fresh && !pending('cert')))) {
    const { title, subtitle, text } = me.certNote;
    cert.draft = { title, subtitle, text };
    cert.writing = false;
  }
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
  // "Was dich ausmacht" and "Schreibstimme" save themselves (voice.js): a copy typed here must not overwrite them
  for (const f of ['usp', 'usp_doc', 'voice', 'salutation', 'signoff']) delete body[f];
  delete body.visibility.usp;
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

// --- status of the overview rows: [text, warn?, ok?]
const lack = (pairs) => pairs.filter(([, v]) => !v).map(([k]) => t(k));
export function summary(id) {
  const p = me.profile ?? {};
  const w = me.wishes ?? {};
  const empty = t('me_sum_empty');
  const done = [t('me_sum_done'), false, true];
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
    case 'nachweise': {
      const c = me.certNote;
      const n = c && !c.text.trim() ? c.missing.length : 0;
      if (n) return [`⚠ ${n} ${t(n === 1 ? 'me_sum_certMissing' : 'me_sum_certsMissing')}`, true];
      const certs = me.stations.filter((s) => s.cert_status === 'present').length;
      if (certs) return [`${certs} ${t(certs === 1 ? 'me_sum_cert' : 'me_sum_certs')}`];
      return me.attachments.length + me.evidence.length ? [`${me.attachments.length} ${t('me_attachmentsN')}, ${me.evidence.length} ${t('me_proofsN')}`] : [empty];
    }
    case 'vorschau': return [''];
    case 'wuensche': {
      if (!me.wishes) return [t('me_wishesNeedRadarShort')];
      return w.salary_target || w.available_from ? done : [`⚠ ${t('me_sum_missing')}`, true];
    }
    case 'stil': {
      if (!me.templates.length) return [empty];
      const set = ['anschreiben', 'lebenslauf'].every((type) => me.templates.some((x) => x.doc_type === type && x.is_default));
      return set ? [t('me_styleSet')] : [`⚠ ${t('me_sum_missing')}`, true];
    }
    case 'ausmacht': {
      const v = me.versions.find((x) => x.kind === 'usp');
      return v ? [`${t('sv_version')} ${v.number}`] : p.usp ? [t('set_setUp')] : [empty]; // a core statement from before the versions
    }
    case 'stimme': {
      const n = me.learn.length;
      if (n) return [`⚠ ${n} ${t(n === 1 ? 'sv_newRule' : 'sv_newRules')}`, true];
      return voiceSetUp() ? [`${ruleCount(p.voice)} ${t('sv_rules')}`] : [t('sv_notSet')];
    }
    default: return [empty];
  }
}

/** The rules of the voice that a text can be held to (the count shown on the row). */
export const ruleCount = (v) => Object.values(v.rules).filter(Boolean).length + v.never.length + v.prefer.length + (v.opening ? 1 : 0) + (v.closing ? 1 : 0);
/** The voice was set up once: a version exists, or something of it is filled in. */
export const voiceSetUp = () => {
  const v = me.profile?.voice;
  return !!v && (me.versions.some((x) => x.kind === 'voice') || !!(v.tone_line || v.opening || v.closing || v.never.length || v.prefer.length || v.salutation_named));
};

/** How many open applications (before "sent") already have documents that were filled with the old data. */
export async function staleDrafts() {
  const open = me.applications.filter((a) => STATUS_GROUPS.find((g) => g.id === 'work').statuses.includes(a.status)).slice(0, 30);
  const states = await Promise.all(open.map((a) => api(`/studio/applications/${a.id}`).catch(() => null)));
  return states.filter((s) => s?.documents.some((d) => d.current)).length;
}
