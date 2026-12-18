<script setup>
import { onMounted, reactive, ref } from 'vue';
import { api } from '../../api.js';
import { lang, t } from '../../i18n.js';
import ListState from '../../ListState.vue';

defineOptions({ inheritAttrs: false });

const headings = { sites: 'sourceSites', ba: 'sourceBA' };
const empty = (type) => type === 'sites' ? { url: '', name: '', interval_days: 1 } : { was: '', wo: '', umkreis: 25 };
const forms = reactive({ sites: empty('sites'), ba: empty('ba') });
const entries = reactive({ sites: [], ba: [] });
const editing = reactive({ sites: null, ba: null });
const busy = ref(false), error = ref(''), message = ref('');
const alerts = ref(null);
const path = (type, id) => `/quellen/${type}${id ? `/${id}` : ''}`;
const kinds = { personio: 'Personio', greenhouse: 'Greenhouse', lever: 'Lever', smartrecruiters: 'SmartRecruiters', recruitee: 'Recruitee', jsonld: 'JSON-LD' };
const formatRun = (iso) => new Date(iso).toLocaleString(lang.value === 'de' ? 'de-DE' : 'en-GB', { dateStyle: 'short', timeStyle: 'short' });

async function action(fn) {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  message.value = '';
  try { await fn(); }
  catch (e) { error.value = e.text; }
  finally { busy.value = false; }
}
const load = async (type) => { entries[type] = await api(path(type)); };
onMounted(() => action(() => Promise.all([...Object.keys(headings).map(load), api('/quellen/alerts').then((rows) => { alerts.value = rows; })])));

function edit(type, item) {
  editing[type] = item?.id ?? null;
  const form = empty(type);
  for (const key of Object.keys(form)) form[key] = item?.[key] ?? form[key];
  forms[type] = form;
}
const save = (type) => action(async () => {
  const id = editing[type];
  await api(path(type, id), { method: id ? 'PATCH' : 'POST', body: forms[type] });
  edit(type);
  await load(type);
  message.value = t('saved');
});
const run = (type, item) => action(async () => {
  try {
    const { found } = await api(`${path(type, item.id)}/run`, { method: 'POST' });
    message.value = `${t('sourceFetched')} ${found}`;
  } finally { await load(type); }
});
const toggle = (type, item) => action(async () => {
  await api(path(type, item.id), { method: 'PATCH', body: { active: !item.active } });
  await load(type);
});
function remove(type, item) {
  if (!confirm(t('sourceRemoveConfirm'))) return;
  return action(async () => {
    await api(path(type, item.id), { method: 'DELETE' });
    if (editing[type] === item.id) edit(type);
    await load(type);
  });
}
</script>

<template>
  <h1>{{ t('sources') }}</h1>
  <p v-if="error" role="alert">{{ error }}</p>
  <p v-if="message" role="status">{{ message }}</p>
  <div class="row grid">
    <section v-for="(heading, type) in headings" :key="type" class="card">
      <h3>{{ t(heading) }}</h3>
      <form @submit.prevent="save(type)">
        <template v-if="type === 'sites'">
          <label>{{ t('sourceUrl') }} <input v-model.trim="forms.sites.url" type="url" required maxlength="4096" /></label>
          <label>{{ t('sourceName') }} <input v-model.trim="forms.sites.name" maxlength="500" /></label>
          <label>{{ t('sourceInterval') }} <input v-model.number="forms.sites.interval_days" class="w8" type="number" min="1" max="365" required /></label>
        </template>
        <template v-else>
          <label>{{ t('sourceWhat') }} <input v-model.trim="forms.ba.was" maxlength="500" /></label>
          <label>{{ t('sourceWhere') }} <input v-model.trim="forms.ba.wo" maxlength="500" /></label>
          <label>{{ t('sourceRadius') }} <input v-model.number="forms.ba.umkreis" class="w8" type="number" min="0" max="200" required /></label>
        </template>
        <div class="inline">
          <button class="p" :disabled="busy">{{ t(editing[type] ? 'save' : 'sourceAdd') }}</button>
          <button v-if="editing[type]" type="button" :disabled="busy" @click="edit(type)">{{ t('cancel') }}</button>
        </div>
      </form>
      <article v-for="item in entries[type]" :key="item.id" class="source-entry">
        <b>{{ type === 'sites' ? item.name || item.url : [item.was, item.wo].filter(Boolean).join(' · ') || t('sourceAllJobs') }}</b>
        <div class="mut">{{ type === 'sites' ? kinds[item.kind] : `${item.umkreis} km` }} · {{ t(item.active ? 'sourceActive' : 'sourceInactive') }}</div>
        <div v-if="item.last_run_at" class="mut">{{ t('sourceLastRun') }} {{ formatRun(item.last_run_at) }}</div>
        <p v-if="item.last_error" role="alert">{{ t(item.last_error) }}</p>
        <div class="inline">
          <button :disabled="busy" @click="run(type, item)">{{ t('sourceRun') }}</button>
          <button :disabled="busy" @click="edit(type, item)">{{ t('edit') }}</button>
          <button :disabled="busy" @click="toggle(type, item)">{{ t(item.active ? 'sourceDisable' : 'sourceEnable') }}</button>
          <button :disabled="busy" @click="remove(type, item)">{{ t('remove') }}</button>
        </div>
      </article>
    </section>
  </div>
  <section class="card">
    <h3>{{ t('sourceAlerts') }}</h3>
    <p class="mut">{{ t('sourceAlertsHint') }}</p>
    <h4>{{ t('sourceEvaluatedAlerts') }}</h4>
    <ListState :list="alerts" :text="t('noAlerts')" :failed="!!error" />
    <article v-for="item in alerts" :key="item.id" class="source-entry">
      <b>{{ item.subject || '–' }}</b>
      <div class="mut">{{ item.received_at ? formatRun(item.received_at) : '–' }} · {{ item.from_address }} · {{ t('sourceFound') }}: {{ item.found }}</div>
    </article>
  </section>
</template>

<style scoped>
.source-entry { border-top: 1px solid var(--line); padding-top: 8px; overflow-wrap: anywhere }
label > input.w8 { width: 8em }
</style>
