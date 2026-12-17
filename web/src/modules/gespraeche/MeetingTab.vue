<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { guard } from '../../guard.js';
import { api } from '../../api.js';
import { t } from '../../i18n.js';
import { when } from './when.js';

const props = defineProps({ applicationId: String });
const meetings = ref(null);
const busy = ref(''), error = ref(''), message = ref('');
const FIELDS = ['mode', 'place', 'people', 'notes', 'prep'];

// what the server has, per appointment: typed text that differs would be lost on leaving
const stored = {};
const body = (m) => Object.fromEntries(FIELDS.map((f) => [f, m[f] || null]));
const keep = (m, data = body(m)) => (stored[m.task_id] = JSON.stringify(data));
const dirty = () => !!meetings.value?.some((m) => JSON.stringify(body(m)) !== stored[m.task_id]);
const onUnload = (event) => dirty() && event.preventDefault();

onBeforeUnmount(() => {
  removeEventListener('beforeunload', onUnload);
  guard.ok = () => true;
});
onMounted(async () => {
  addEventListener('beforeunload', onUnload);
  guard.ok = () => !dirty() || confirm(t('leaveUnsaved'));
  try {
    const list = await api(`/gespraeche/meetings?application_id=${props.applicationId}`);
    list.forEach((m) => keep(m));
    meetings.value = list;
  }
  catch (e) { error.value = e.message; }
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
  catch (e) { error.value = e.message; }
  finally { busy.value = ''; }
}
const save = (m) => action(m, async () => {
  await put(m);
  message.value = t('saved');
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
  <section v-if="meetings && !meetings.length" class="card"><h3>{{ t('meeting') }}</h3><p class="mut">{{ t('mtNone') }}</p></section>
  <form v-for="m in meetings" :key="m.task_id" class="card" @submit.prevent="save(m)">
    <h3>{{ m.title }} <span class="mut">{{ when(m.due_at) }}</span></h3>
    <!-- locked while busy: the prepare answer would overwrite what is typed meanwhile -->
    <fieldset :disabled="busy === m.task_id">
      <label>{{ t('mtMode') }} <select v-model="m.mode"><option :value="null">–</option><option v-for="mode in ['onsite', 'video', 'phone']" :key="mode" :value="mode">{{ t(`mt_${mode}`) }}</option></select></label>
      <label>{{ t('mtPlace') }} <input v-model="m.place" maxlength="2000" /></label>
      <label>{{ t('mtPeople') }} <input v-model="m.people" maxlength="2000" /></label>
      <label>{{ t('notes') }} <textarea v-model="m.notes" rows="4" maxlength="20000"></textarea></label>
      <label>{{ t('mtPrep') }} <textarea v-model="m.prep" rows="14" maxlength="100000"></textarea></label>
      <p v-if="m.prep_at" class="mut">{{ t('mtCheck') }} ({{ when(m.prep_at) }})</p>
      <p class="actions">
        <button class="p" :disabled="!!busy">{{ t('save') }}</button>
        <button type="button" :disabled="!!busy" @click="prepare(m)">{{ t(busy === m.task_id ? 'aiAsking' : 'mtPrepare') }}</button>
        <a v-if="m.due_at" :href="`/api/v1/gespraeche/meetings/${m.task_id}/ics`" download>{{ t('mtIcs') }}</a>
      </p>
    </fieldset>
  </form>
</template>

<style scoped>
fieldset { border: 0; padding: 0; margin: 0; min-width: 0 }
textarea { resize: vertical }
</style>
