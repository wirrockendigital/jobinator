<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { guard } from '../../guard.js';
import { api } from '../../api.js';
import { t } from '../../i18n.js';
import { when } from './when.js';
import { openPane } from '../../pane.js';
import CheatSheet from './CheatSheet.vue';
import Segmented from '../../Segmented.vue';
import ListState from '../../ListState.vue';

const MODES = [
  ['onsite', 'M3 11l9-8 9 8M5 10v10h14V10'],
  ['video', 'M3 7h12v10H3zM15 10l6-3v10l-6-3'],
  ['phone', 'M5 4h4l2 5-3 2a12 12 0 005 5l2-3 5 2v4a2 2 0 01-2 2A16 16 0 013 6a2 2 0 012-2'],
];

const props = defineProps({ applicationId: String });
const meetings = ref(null);
const busy = ref(''), error = ref(''), message = ref('');
const FIELDS = ['mode', 'place', 'people', 'notes', 'prep'];

// what the server has, per appointment: typed text that differs would be lost on leaving
const stored = {};
const body = (m) => Object.fromEntries(FIELDS.map((f) => [f, m[f] || null]));
const keep = (m, data = body(m)) => (stored[m.task_id] = JSON.stringify(data));
const dirty = () => !!meetings.value?.some((m) => JSON.stringify(body(m)) !== stored[m.task_id]);
const leaving = () => !dirty() || confirm(t('leaveUnsaved'));
const onUnload = (event) => dirty() && event.preventDefault();

onBeforeUnmount(() => {
  removeEventListener('beforeunload', onUnload);
  guard.checks.delete(leaving);
});
onMounted(async () => {
  addEventListener('beforeunload', onUnload);
  guard.checks.add(leaving);
  try {
    const list = await api(`/gespraeche/meetings?application_id=${props.applicationId}`);
    list.forEach((m) => keep(m));
    meetings.value = list;
  }
  catch (e) { error.value = e.text; }
});

async function put(m) {
  const data = body(m);
  await api(`/gespraeche/meetings/${m.task_id}`, { method: 'PUT', body: data });
  keep(m, data);
}
async function action(m, fn) {
  if (busy.value) return;
  busy.value = m.task_id;
  error.value = message.value = '';
  try { await fn(); }
  catch (e) { error.value = e.text; }
  finally { busy.value = ''; }
}
const save = (m) => action(m, async () => {
  await put(m);
  message.value = t('saved');
});
// the date is saved at once: it is the appointment itself, not a note about it
const setDue = (m, value) => action(m, async () => {
  await api(`/tasks/${m.task_id}`, { method: 'PATCH', body: { due_at: value } });
  m.due_at = value;
});
const prepare = (m) => {
  if (m.prep && !confirm(t('mtOverwrite'))) return;
  return action(m, async () => {
    await put(m); // the AI reads the stored mode and people
    const { prep, prep_at } = await api(`/gespraeche/meetings/${m.task_id}/prepare`, { method: 'POST' });
    Object.assign(m, { prep, prep_at });
    keep(m);
  });
};
</script>

<template>
  <p v-if="error" role="alert">{{ error }}</p>
  <p v-if="message" role="status">{{ message }}</p>
  <section v-if="!meetings?.length" class="card"><h3>{{ t('meeting') }}</h3>
    <ListState :list="meetings" :text="t('mtNone')" :failed="!!error"><a class="btn" :href="`#/application/${applicationId}/stelle`">{{ t('mtNoneLink') }}</a></ListState>
  </section>
  <form v-for="m in meetings" :key="m.task_id" class="card" @submit.prevent="save(m)">
    <h3>{{ m.title }} <span class="mut">{{ when(m.due_at) }}</span></h3>
    <!-- locked while busy: the prepare answer would overwrite what is typed meanwhile -->
    <fieldset :disabled="busy === m.task_id">
      <label>{{ t('mtDate') }} <input type="datetime-local" required :value="m.due_at?.slice(0, 16)" @change="setDue(m, $event.target.value)" /></label>
      <Segmented v-model="m.mode" clearable :label="t('mtMode')" :options="MODES.map(([value, icon]) => ({ value, icon, label: t(`mt_${value}`) }))" />
      <label>{{ t('mtPlace') }} <input v-model="m.place" maxlength="2000" /></label>
      <label>{{ t('mtPeople') }} <input v-model="m.people" maxlength="2000" /></label>
      <label>{{ t('notes') }} <textarea v-model="m.notes" rows="4" maxlength="20000"></textarea></label>
      <label>{{ t('mtPrep') }} <textarea v-model="m.prep" rows="14" maxlength="100000"></textarea></label>
      <p v-if="m.prep_at" class="mut">{{ t('mtCheck') }} ({{ when(m.prep_at) }})</p>
      <p class="actions">
        <button :disabled="!!busy">{{ t('save') }}</button>
        <button type="button" :disabled="!!busy" data-focus="gespraech" @click="prepare(m)">{{ t(busy === m.task_id ? 'aiAsking' : 'mtPrepare') }}</button>
        <button type="button" @click="openPane(CheatSheet, { title: t('cheatSheet'), taskId: m.task_id })">{{ t('cheatSheet') }}</button>
        <a v-if="m.due_at" class="btn" :href="`/api/v1/gespraeche/meetings/${m.task_id}/ics`" download>{{ t('mtIcs') }}</a>
      </p>
    </fieldset>
  </form>
</template>

<style scoped>
fieldset { border: 0; padding: 0; margin: 0; min-width: 0 }
textarea { resize: vertical }
</style>
