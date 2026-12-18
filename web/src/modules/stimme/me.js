// State of "Ich", shared by the overview and the profile view, and the five steps derived from it.
import { reactive } from 'vue';
import { api } from '../../api.js';
import { STATUS_GROUPS } from '../../i18n.js';

export const href = (tab) => `#/me/${tab}`;
export const TABS = ['person', 'lebenslauf', 'projekte', 'nachweise', 'wuensche', 'stil', 'stimme'];
export const me = reactive({ loaded: false, profile: null, stations: [], projects: [], findings: [], wishes: null, templates: [], attachments: [], evidence: [], applications: [], open: null, error: '' });

export async function loadMe() {
  const get = (path, key, empty) => api(path).then((v) => (me[key] = v), (e) => ((me.error = e.text), (me[key] = empty)));
  await Promise.all([
    get('/stimme/profile', 'profile', null), get('/stimme/stations', 'stations', []), get('/stimme/projects', 'projects', []),
    api('/stimme/check').then((v) => (me.findings = v.findings), () => (me.findings = [])),
    get('/radar/wishes', 'wishes', null), get('/studio/templates', 'templates', []), get('/studio/attachments', 'attachments', []),
    get('/stimme/evidence', 'evidence', []), get('/applications', 'applications', []),
  ]);
  me.loaded = true;
}

export async function saveProfile() {
  me.profile = await api('/stimme/profile', { method: 'PUT', body: me.profile });
}

/** The steps in order: done?, where the tile or the progress column sends you. `person` etc. are also tab names. */
export function steps() {
  const p = me.profile ?? {};
  const w = me.wishes ?? {};
  const style = ['anschreiben', 'lebenslauf'].every((type) => me.templates.some((x) => x.doc_type === type && x.is_default));
  const all = [
    { id: 'person', done: Boolean(p.name && p.email && p.city), tab: 'person' },
    { id: 'cv', done: me.stations.length > 0 && !me.findings.some((f) => f.level === 'must'), tab: 'lebenslauf' },
    { id: 'wishes', done: !me.wishes || Boolean(w.keywords?.length && w.locations?.length), tab: 'wuensche' }, // no Radar: nothing to do here
    { id: 'style', done: style, tab: 'stil' },
    { id: 'first', done: me.applications.length > 0, tab: null },
  ];
  return all.map((x) => ({ ...x, link: x.tab ? href(x.tab) : '#/radar' }));
}


/** How many open applications (before "sent") already have documents that were filled with the old data. */
export async function staleDrafts() {
  const open = me.applications.filter((a) => STATUS_GROUPS.find((g) => g.id === 'work').statuses.includes(a.status)).slice(0, 30);
  const states = await Promise.all(open.map((a) => api(`/studio/applications/${a.id}`).catch(() => null)));
  return states.filter((s) => s?.documents.some((d) => d.current)).length;
}
