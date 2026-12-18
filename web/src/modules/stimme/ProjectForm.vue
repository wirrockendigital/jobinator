<script setup>
// One project, open for editing; saves by itself. A new project (no id) is created once it has a title.
import { ref, reactive, watch, useId } from 'vue';
import { api } from '../../api.js';
import { me } from './me.js';
import { autosave, cancel } from './autosave.js';
import { t, month } from '../../i18n.js';
import Field from './Field.vue';
import Proposal from './Proposal.vue';

const props = defineProps({ project: { type: Object, required: true } });
const emit = defineEmits(['created', 'gone']);
const KEYS = ['station_id', 'title', 'start', 'end', 'role', 'team_size', 'tech', 'result', 'description'];
const f = reactive(Object.fromEntries(KEYS.map((k) => [k, props.project[k] ?? (k === 'station_id' ? null : '')])));
const known = ref(props.project.id);
const key = `pr-${props.project.id ?? useId()}`; // one key per editor: its saves run in order, a second new project never replaces this one's
const message = ref('');
const busy = ref(false);
const proposal = ref(null); // a description from the AI, not applied yet
const stationName = (s) => [s.role, s.company].filter(Boolean).join(', ') || t(`kind_${s.kind}`);

watch(f, () => {
  if (!known.value && !f.title.trim()) return;
  const body = { ...f, team_size: f.team_size === '' || f.team_size == null ? null : Number(f.team_size) };
  if (!body.title.trim()) delete body.title; // a project keeps its title until a new one is typed
  autosave(key, async () => {
    if (known.value) return api(`/stimme/projects/${known.value}`, { method: 'PATCH', body });
    known.value = (await api('/stimme/projects', { method: 'POST', body })).id;
    emit('created', known.value);
  }, { section: 'projekte' });
}, { deep: true });

async function describe() {
  busy.value = true;
  message.value = '';
  try {
    proposal.value = (await api(`/stimme/projects/${known.value}/describe`, { method: 'POST' })).description;
  } catch (e) {
    message.value = e.text;
  }
  busy.value = false;
}
const take = () => { f.description = proposal.value; proposal.value = null; };
const remove = () => confirm(`${t('delete')}: ${f.title}?`) && (cancel(key), api(`/stimme/projects/${known.value}`, { method: 'DELETE' })).then(() => emit('gone'), (e) => (message.value = e.text));
</script>

<template>
  <Field v-slot="x" :label="t('me_station')"><select :id="x.id" v-model="f.station_id"><option :value="null">{{ t('me_noStation') }}</option>
    <option v-for="s in me.stations" :key="s.id" :value="s.id">{{ stationName(s) }} ({{ month(s.start) }})</option></select></Field>
  <Field v-for="k in ['title', 'role', 'tech', 'result']" v-slot="x" :key="k" :label="t(`me_pf_${k}`)"><input :id="x.id" v-model="f[k]" /></Field>
  <div class="row2 wrap">
    <Field v-slot="x" :label="t('me_from')" narrow><input :id="x.id" v-model="f.start" type="month" /></Field>
    <Field v-slot="x" :label="t('me_to')" narrow><input :id="x.id" v-model="f.end" type="month" /></Field>
    <Field v-slot="x" :label="t('me_pf_team')" narrow><input :id="x.id" v-model="f.team_size" type="number" min="0" /></Field>
  </div>
  <Field v-slot="x" :label="t('me_pf_description')"><textarea :id="x.id" v-model="f.description" rows="4" /></Field>
  <Proposal v-if="proposal" :title="t('me_describeProposal')" :old="f.description" :neu="proposal" @take="take" @drop="proposal = null" />
  <p class="inline">
    <button v-if="known && !proposal" type="button" :disabled="busy" @click="describe">{{ busy ? t('me_aiWorking') : t('me_describe') }}</button>
    <button v-if="known" type="button" @click="remove">{{ t('me_deleteProject') }}</button>
  </p>
  <p role="status">{{ message }}</p>
</template>
