<script setup>
import { onMounted, ref } from 'vue';
import { api } from '../../api.js';
import { t } from '../../i18n.js';

const sites = ref([]), searches = ref([]), busy = ref(false), error = ref('');
const site = ref({ url: '', name: '', interval_days: 1 });
const search = ref({ was: '', wo: '', umkreis: 25 });
const load = async () => { [sites.value, searches.value] = await Promise.all([api('/quellen/sites'), api('/quellen/ba')]); };
onMounted(() => load().catch(() => { error.value = t('sourceError'); }));
async function action(fn) {
  if (busy.value) return;
  busy.value = true; error.value = '';
  try { await fn(); await load(); } catch { error.value = t('sourceError'); } finally { busy.value = false; }
}
const addSite = () => action(async () => { await api('/quellen/sites', { method: 'POST', body: site.value }); site.value = { url: '', name: '', interval_days: 1 }; });
const addSearch = () => action(async () => { await api('/quellen/ba', { method: 'POST', body: search.value }); search.value = { was: '', wo: '', umkreis: 25 }; });
const run = (type, row) => action(() => api(`/quellen/${type}/${row.id}/run`, { method: 'POST' }));
const toggle = (type, row) => action(() => api(`/quellen/${type}/${row.id}`, { method: 'PATCH', body: { active: !row.active } }));
const remove = (type, row) => { if (confirm(t('sourceRemoveConfirm'))) action(() => api(`/quellen/${type}/${row.id}`, { method: 'DELETE' })); };
</script>

<template>
  <div>
    <h1>{{ t('sources') }}</h1>
    <p v-if="error" role="alert">{{ error }}</p>
    <section class="card">
      <h2>{{ t('sourceSites') }}</h2>
      <form class="inline" @submit.prevent="addSite">
        <label>{{ t('sourceUrl') }} <input v-model.trim="site.url" type="url" required /></label>
        <label>{{ t('sourceName') }} <input v-model.trim="site.name" /></label>
        <label>{{ t('sourceInterval') }} <input v-model.number="site.interval_days" type="number" min="1" max="365" required /></label>
        <button class="p" :disabled="busy">{{ t('save') }}</button>
      </form>
      <article v-for="item in sites" :key="item.id" class="new">
        <b>{{ item.name || item.url }}</b> · {{ item.kind }} · {{ t(item.active ? 'sourceActive' : 'sourceInactive') }}
        <p v-if="item.last_error" role="alert">{{ item.last_error }}</p>
        <div class="inline"><button :disabled="busy" @click="run('sites', item)">{{ t('sourceRun') }}</button>
          <button :disabled="busy" @click="toggle('sites', item)">{{ t(item.active ? 'sourceDisable' : 'sourceEnable') }}</button>
          <button :disabled="busy" @click="remove('sites', item)">{{ t('remove') }}</button></div>
      </article>
    </section>
    <section class="card">
      <h2>{{ t('sourceBA') }}</h2>
      <form class="inline" @submit.prevent="addSearch">
        <label>{{ t('sourceWhat') }} <input v-model.trim="search.was" /></label>
        <label>{{ t('sourceWhere') }} <input v-model.trim="search.wo" /></label>
        <label>{{ t('sourceRadius') }} <input v-model.number="search.umkreis" type="number" min="0" max="200" /></label>
        <button class="p" :disabled="busy">{{ t('save') }}</button>
      </form>
      <article v-for="item in searches" :key="item.id" class="new">
        <b>{{ item.was || '–' }} · {{ item.wo || '–' }} · {{ item.umkreis }} km</b>
        <p v-if="item.last_error" role="alert">{{ item.last_error }}</p>
        <div class="inline"><button :disabled="busy" @click="run('ba', item)">{{ t('sourceRun') }}</button>
          <button :disabled="busy" @click="toggle('ba', item)">{{ t(item.active ? 'sourceDisable' : 'sourceEnable') }}</button>
          <button :disabled="busy" @click="remove('ba', item)">{{ t('remove') }}</button></div>
      </article>
    </section>
    <section class="card"><h2>{{ t('sourceAlerts') }}</h2><p>{{ t('sourceAlertsHint') }}</p></section>
  </div>
</template>
