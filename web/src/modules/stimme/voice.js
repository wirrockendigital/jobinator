// Shared by "Was dich ausmacht" and "Schreibstimme": saving of the two areas, the versions they keep, and the state of both guides.
import { reactive, watch } from 'vue';
import { api } from '../../api.js';
import { t } from '../../i18n.js';
import { edit, me } from './me.js';
import { autosave, settle } from './autosave.js';

/** force: the guide was asked for again; skip: the person chose to fill in by hand (for this visit). */
export const sv = reactive({ force: { usp: false, voice: false }, skip: { usp: false, voice: false }, texts: null });
const clone = (x) => JSON.parse(JSON.stringify(x));
const filled = (list) => list.map((x) => x.trim()).filter(Boolean);

export function guideDraft(key, defaults) {
  let saved;
  try { saved = JSON.parse(localStorage.getItem(key)); } catch { /* start with the defaults */ }
  const draft = reactive({ ...defaults, ...saved });
  const stop = watch(draft, () => localStorage.setItem(key, JSON.stringify(draft)), { deep: true, flush: 'sync' });
  return { draft, clear: () => { stop(); localStorage.removeItem(key); } };
}

/** What goes to the server for one area. Empty rows are left out (the server refuses empty texts). */
function part(kind) {
  const p = edit.profile;
  if (kind === 'usp') {
    const d = p.usp_doc;
    return { usp: p.usp, usp_doc: { ...d, perspectives: filled(d.perspectives), principles: filled(d.principles), questions: filled(d.questions) }, visibility: { usp: p.visibility.usp } };
  }
  const v = p.voice;
  return { voice: { ...v, structure: filled(v.structure), prefer: v.prefer.filter((x) => x.yes.trim()), never: filled(v.never) }, salutation: p.salutation, signoff: p.signoff };
}

const waiting = { usp: [], voice: [] }; // sentences for the next version, in the order they happened
/** Save an area 800 ms after the last edit (`wait` 0: at once). `change`: the sentence of a new version that follows this save; none: no version. */
export function saveArea(kind, change = '', wait = 800) {
  if (change) waiting[kind].push(change);
  const body = clone(part(kind));
  autosave(`sv-${kind}`, async () => {
    const list = [...waiting[kind]];
    const version = list.length ? { kind, changes: list.slice(0, 50) } : undefined;
    me.profile = await api('/stimme/profile', { method: 'PUT', body: { ...body, version } });
    waiting[kind].splice(0, list.length);
  }, { section: kind === 'usp' ? 'ausmacht' : 'stimme', wait });
}

/** Save an area now with a new version (the guides, a taken proposal). The typed copy follows what the server kept. */
export async function keep(kind, body, changes) {
  await settle(`sv-${kind}`);
  me.profile = await api('/stimme/profile', { method: 'PUT', body: { ...body, version: { kind, changes } } });
  for (const f of Object.keys(body)) edit.profile[f] = clone(me.profile[f]);
}

export const textsLoad = () => api('/stimme/texts').then((x) => (sv.texts = x), () => (sv.texts ??= []));

export const toneLabel = (v) => t(`sv_tone_${v}`);

/** A suggestion for the voice (tone, length, rule, never, prefer, opening): what it says now and as text; `apply` puts it into the typed profile and returns the change. */
export function describe(s) {
  const v = edit.profile.voice;
  const on = (x) => t(x ? 'sv_on' : 'sv_off');
  switch (s.type) {
    case 'tone': return { title: t('sv_sugTone'), old: toneLabel(v.tone), neu: toneLabel(s.value) };
    case 'length': return { title: t('sv_sugLength'), old: t(`sv_length_${v.length}`), neu: t(`sv_length_${s.value}`) };
    case 'rule': return { title: t('sv_sugRule'), old: `${t(`sv_rule_${s.value.key}`)}: ${on(v.rules[s.value.key])}`, neu: `${t(`sv_rule_${s.value.key}`)}: ${on(s.value.on)}` };
    case 'never': return { title: t('sv_sugNever'), old: '', neu: s.value };
    case 'prefer': return { title: t('sv_sugPrefer'), old: s.value.no, neu: s.value.yes };
    default: return { title: t('sv_sugOpening'), old: v.opening, neu: s.value };
  }
}
export function apply(s, v = edit.profile.voice) {
  switch (s.type) {
    case 'tone': v.tone = s.value; return `${t('sv_ch_toneIs')}: ${toneLabel(s.value)}`;
    case 'length': v.length = s.value; return `${t('sv_ch_lengthIs')}: ${t(`sv_length_${s.value}`)}`;
    case 'rule': v.rules[s.value.key] = s.value.on; return `${t(s.value.on ? 'sv_ch_ruleOn' : 'sv_ch_ruleOff')}: ${t(`sv_rule_${s.value.key}`)}`;
    case 'never':
      if (!v.never.some((w) => w.toLowerCase() === s.value.toLowerCase())) v.never.push(s.value);
      return `„${s.value}“ ${t('sv_ch_neverAdd')}`;
    case 'prefer':
      if (!v.prefer.some((x) => x.yes === s.value.yes && x.no === s.value.no)) v.prefer.push({ yes: s.value.yes, no: s.value.no, note: '' });
      return `${t('sv_ch_preferAdd')}: „${s.value.yes}“`;
    default: v.opening = s.value; return t('sv_ch_opening');
  }
}
