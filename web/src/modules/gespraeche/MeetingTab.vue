<script setup>
import { onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { guard } from '../../guard.js';
import { api } from '../../api.js';
import { t } from '../../i18n.js';
import { when } from './when.js';
import { openPane, pane } from '../../pane.js';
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
const FIELDS = ['mode', 'place', 'people', 'notes', 'result', 'prep'];

// what the server has, per appointment: typed text that differs would be lost on leaving
const stored = reactive({});
const body = (m) => Object.fromEntries(FIELDS.map((f) => [f, m[f] || null]));
const keep = (m, data = body(m)) => (stored[m.task_id] = data);
const changed = (m) => Object.entries(body(m)).filter(([f, v]) => v !== stored[m.task_id]?.[f]);
const dirty = () => !!meetings.value?.some((m) => changed(m).length);
const leaving = () => !dirty() || confirm(t('leaveUnsaved'));
const onUnload = (event) => dirty() && event.preventDefault();

onBeforeUnmount(() => {
  removeEventListener('beforeunload', onUnload);
  guard.checks.delete(leaving);
});
// what the cheat sheet pane saved meanwhile is read again; text typed here and not yet saved stays
async function load() {
  try {
    const list = await api(`/gespraeche/meetings?application_id=${props.applicationId}`);
    for (const m of list) {
      const old = meetings.value?.find((x) => x.task_id === m.task_id);
      const typed = old ? changed(old) : [];
      keep(m);
      for (const [f, v] of typed) m[f] = v ?? '';
    }
    meetings.value = list;
  } catch (e) { error.value = e.text; }
}
// "Wie lief es?": past interviews; the thank-you mail is built from stored data only and is a suggestion, nothing is sent
const me = ref('');
const past = (m) => m.due_at && Date.parse(m.due_at.length > 10 ? m.due_at : `${m.due_at}T23:59`) < Date.now();
const thanks = reactive({}); // task id -> 'shown' | 'copied' | 'dropped'
const thanksText = (m) => [`${t('gp_hello')}${m.people ? ` ${m.people.split(',')[0].trim()}` : ''},`, '',
  t('gp_thanks').replace('{date}', when(m.due_at).split(',')[0]).replace('{job}', [m.job_title, m.company_name].filter(Boolean).join(', ')), '', t('gp_regards'), me.value].join('\n');
async function draftThanks(m) {
  try {
    await api(`/postfach/applications/${m.application_id}/drafts`, { method: 'POST', body: { subject: `${t('gp_thanksSubject')} ${m.company_name ?? ''}`.trim(), text: thanksText(m) } });
    thanks[m.task_id] = 'drafted';
  } catch (e) { error.value = e.text; }
}
async function copyThanks(m) {
  try {
    await navigator.clipboard.writeText(thanksText(m));
    thanks[m.task_id] = 'copied';
  } catch { error.value = t('copyFailed'); }
}
onMounted(() => {
  api('/stimme/profile').then((p) => { me.value = p.name ?? ''; }).catch(() => {});
  addEventListener('beforeunload', onUnload);
  guard.checks.add(leaving);
  return load();
});
watch(pane, (open) => { if (!open && meetings.value) load(); });

// only what was changed here goes to the server: notes or prep saved elsewhere are not overwritten with an old state
async function put(m) {
  const data = Object.fromEntries(changed(m));
  if (!Object.keys(data).length) return;
  await api(`/gespraeche/meetings/${m.task_id}`, { method: 'PUT', body: data });
  keep(m, { ...stored[m.task_id], ...data });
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
  <p class="actions"><a class="btn" href="/api/v1/gespraeche/meetings.ics" download>{{ t('mtIcsAll') }}</a></p>
  <section v-if="!meetings?.length" class="card"><h3>{{ t('meeting') }}</h3>
    <ListState :list="meetings" :text="t('mtNone')" :failed="!!error"><a class="btn" :href="`#/application/${applicationId}/uebersicht`">{{ t('mtNoneLink') }}</a></ListState>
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
      <template v-if="past(m)">
        <label>{{ t('gp_result') }} <small class="hint">{{ t('gp_resultHint') }}</small> <textarea v-model="m.result" rows="4" maxlength="20000"></textarea></label>
        <p v-if="stored[m.task_id]?.result" class="okt" role="status">✓ {{ t('gp_resultSaved') }}</p>
        <div v-if="thanks[m.task_id] !== 'dropped'" class="gp-thanks">
          <b>{{ t('gp_thanksTitle') }}</b> <span class="mut">{{ t('gp_thanksHint') }}</span>
          <div class="gp-text">{{ thanksText(m) }}</div>
          <p class="actions"><button type="button" @click="copyThanks(m)">{{ thanks[m.task_id] === 'copied' ? `✓ ${t('copied')}` : t('gp_thanksCopy') }}</button><button v-if="m.application_id && thanks[m.task_id] !== 'drafted'" type="button" @click="draftThanks(m)">{{ t('dr_thanksMake') }}</button><button type="button" @click="thanks[m.task_id] = 'dropped'">{{ t('gp_thanksDrop') }}</button></p>
          <p v-if="thanks[m.task_id] === 'drafted'" class="okt" role="status">✓ {{ t('dr_thanksMade') }} <a href="#/inbox">{{ t('nav_mail') }}</a></p>
        </div>
      </template>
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
.gp-thanks { border: 1px dashed var(--line2); border-radius: 10px; padding: 12px; margin: 8px 0 }
.gp-text { white-space: pre-wrap; margin: 8px 0 }
textarea { resize: vertical }
</style>
