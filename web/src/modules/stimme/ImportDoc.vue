<script setup>
// Panel "Vorhandenes Dokument einlesen": a USP or voice document (text or PDF/DOCX) is sorted into the sections by the AI.
// Each section is a proposal (Proposal.vue): taken or dropped one by one. A taken one is saved and makes a version.
import { reactive, ref } from 'vue';
import { api } from '../../api.js';
import { t } from '../../i18n.js';
import PaneForm from '../../PaneForm.vue';
import Proposal from './Proposal.vue';
import { edit } from './me.js';
import { saveArea } from './voice.js';

defineOptions({ inheritAttrs: false });
const emit = defineEmits(['close']);
const text = ref('');
const picked = ref(null);
const busy = ref(false);
const error = ref('');
const items = ref(null); // [{ title, old, neu, kind, take(), done }]

const join = (v) => (Array.isArray(v) ? v.join(' · ') : String(v ?? ''));
const differs = (a, b) => JSON.stringify(a ?? '') !== JSON.stringify(b ?? '');
const pairText = (x) => (x.no ? `${x.yes} ← ${x.no}` : x.yes);

function proposals(r) {
  const p = edit.profile;
  const out = [];
  const add = (kind, title, old, neu, take) => out.push(reactive({ kind, title, old: join(old), neu: join(neu), take, done: '' }));
  if (r.usp && differs(r.usp, p.usp)) add('usp', t('sv_kern'), p.usp, r.usp, () => (p.usp = r.usp));
  const d = r.usp_doc;
  for (const [f, title] of [['perspectives', 'sv_perspectives'], ['principles', 'sv_principles'], ['questions', 'sv_questions'], ['today', 'sv_today'], ['summary', 'sv_summary'], ['short', 'sv_short']]) {
    if (d?.[f]?.length && differs(d[f], p.usp_doc[f])) add('usp', t(title), p.usp_doc[f], d[f], () => (p.usp_doc[f] = d[f]));
  }
  const v = r.voice;
  if (v) {
    for (const [f, title] of [['tone_line', 'sv_toneLine'], ['tone', 'sv_tone'], ['length', 'sv_length'], ['opening', 'sv_opening'], ['closing', 'sv_closing'], ['salutation_named', 'sv_salNamed']]) {
      if (v[f] && differs(v[f], p.voice[f])) add('voice', t(title), p.voice[f], v[f], () => (p.voice[f] = v[f]));
    }
    if (v.structure?.length && differs(v.structure, p.voice.structure)) add('voice', t('sv_structure'), p.voice.structure, v.structure, () => (p.voice.structure = v.structure));
    const rules = Object.entries(v.rules ?? {}).filter(([k, on]) => on !== p.voice.rules[k]);
    if (rules.length) add('voice', t('sv_secRules'), '', rules.map(([k, on]) => `${t(`sv_rule_${k}`)}: ${t(on ? 'sv_on' : 'sv_off')}`), () => rules.forEach(([k, on]) => (p.voice.rules[k] = on)));
    const never = (v.never ?? []).filter((w) => !p.voice.never.some((x) => x.toLowerCase() === w.toLowerCase()));
    if (never.length) add('voice', t('sv_secNever'), '', never, () => p.voice.never.push(...never));
    const prefer = (v.prefer ?? []).filter((x) => !p.voice.prefer.some((o) => o.yes === x.yes && o.no === x.no));
    if (prefer.length) add('voice', t('sv_secPrefer'), '', prefer.map(pairText), () => p.voice.prefer.push(...prefer));
  }
  return out;
}

async function read() {
  error.value = '';
  if (!picked.value && !text.value.trim()) return (error.value = t('sv_impNeed'));
  busy.value = true;
  try {
    const r = picked.value
      ? await api('/stimme/assist/import/file', { method: 'POST', body: picked.value, type: picked.value.type || 'application/octet-stream' })
      : await api('/stimme/assist/import', { method: 'POST', body: { text: text.value } });
    items.value = proposals(r);
  } catch (e) {
    error.value = `${t('sv_impFail')}: ${e.text}`;
  }
  busy.value = false;
}
function take(x) {
  x.take();
  x.done = 'taken';
  saveArea(x.kind, `${x.title} ${t('sv_ch_import')}`, 0);
}
</script>

<template>
  <PaneForm v-if="!items" :ok="t('sv_impRead')" :busy="busy" :error="error" @save="read" @close="emit('close')">
    <p class="mut">{{ t('sv_impP') }}</p>
    <div class="field"><label for="sv-i-file">{{ t('sv_impFile') }}</label><input id="sv-i-file" type="file" accept=".pdf,.docx" @change="picked = $event.target.files[0] ?? null" /></div>
    <div class="field"><label for="sv-i-text">{{ t('sv_impPaste') }}</label><textarea id="sv-i-text" v-model="text" rows="8" :disabled="!!picked" /></div>
  </PaneForm>
  <PaneForm v-else :ok="t('sv_done')" @save="emit('close')" @close="emit('close')">
    <p v-if="!items.length" class="mut">{{ t('sv_impNone') }}</p>
    <template v-for="x in items" :key="x.title">
      <Proposal v-if="!x.done" :title="x.title" :old="x.old" :neu="x.neu" @take="take(x)" @drop="x.done = 'dropped'" />
      <p v-else class="mut"><b>{{ x.title }}</b>: {{ t(x.done === 'taken' ? 'sv_taken' : 'sv_dropped') }}</p>
    </template>
    <button type="button" class="link" @click="items = null">{{ t('sv_impOrder') }}</button>
  </PaneForm>
</template>
