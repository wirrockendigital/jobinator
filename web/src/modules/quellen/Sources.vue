<script setup>
import { onMounted, reactive, ref } from 'vue';
import { api } from '../../api.js';
import { lang, t } from '../../i18n.js';
import { openPane } from '../../pane.js';
import SettingsPage from '../../SettingsPage.vue';
import RowMenu from '../../RowMenu.vue';
import SourcePanel from './SourcePanel.vue';

defineOptions({ inheritAttrs: false });

const entries = reactive({ sites: null, ba: null });
const busy = ref(false), error = ref(''), message = ref('');
const kinds = { personio: 'Personio', greenhouse: 'Greenhouse', lever: 'Lever', smartrecruiters: 'SmartRecruiters', recruitee: 'Recruitee', jsonld: 'JSON-LD' };
const formatRun = (iso) => new Date(iso).toLocaleString(lang.value === 'de' ? 'de-DE' : 'en-GB', { dateStyle: 'short', timeStyle: 'short' });
const path = (type, id) => `/quellen/${type}${id ? `/${id}` : ''}`;
const load = async () => { for (const type of Object.keys(entries)) entries[type] = await api(path(type)); };
async function action(fn) {
  if (busy.value) return;
  busy.value = true;
  error.value = message.value = '';
  try { await fn(); } catch (e) { error.value = e.text; }
  busy.value = false;
}
onMounted(() => action(load));

const edit = (type, item) => openPane(SourcePanel, { title: t(item ? `set_${type}Edit` : `set_${type}New`), type, item, sheet: true, onSaved: load });
const run = (type, item) => action(async () => {
  try { message.value = `${t('sourceFetched')} ${(await api(`${path(type, item.id)}/run`, { method: 'POST' })).found}`; } finally { await load(); }
});
const toggle = (type, item) => action(async () => { await api(path(type, item.id), { method: 'PATCH', body: { active: !item.active } }); await load(); });
const remove = (type, item) => confirm(t('sourceRemoveConfirm')) && action(async () => { await api(path(type, item.id), { method: 'DELETE' }); await load(); });
const title = (type, item) => (type === 'sites' ? item.name || item.url : [item.was, item.wo].filter(Boolean).join(' · ') || t('sourceAllJobs'));
const facts = (type, item) => (type === 'sites' ? [kinds[item.kind], t('set_srcEveryN').replace('{n}', item.interval_days)].filter(Boolean).join(' · ') : `${item.umkreis} km`);
</script>

<template>
  <SettingsPage :title="t('set_sources')" :lead="t('set_sources_d')">
    <template v-if="entries.sites?.length || entries.ba?.length" #action><button class="btn p" @click="edit('sites')">{{ t('set_sitesAdd') }}</button></template>
    <p v-if="error" role="alert" class="errm">{{ error }}</p>
    <p v-if="message" role="status" class="note">{{ message }}</p>
    <p v-if="!entries.sites || !entries.ba" class="mut" role="status">{{ t('loading') }}</p>
    <div v-else-if="!entries.sites.length && !entries.ba.length" class="nothing">
      <h2>{{ t('set_srcEmptyTitle') }}</h2>
      <p class="mut">{{ t('set_srcEmpty') }}</p>
      <button class="p" @click="edit('sites')">{{ t('set_sitesAdd') }}</button>
      <p><a class="link" href="#" @click.prevent="edit('ba')">{{ t('set_srcOrBa') }}</a></p>
    </div>
    <template v-else>
      <section v-for="type in ['sites', 'ba']" :key="type">
        <div class="sectrow"><h2>{{ t(`set_${type}Title`) }}</h2><a class="link" href="#" @click.prevent="edit(type)">{{ t(`set_${type}Add`) }}</a></div>
        <p v-if="!entries[type].length" class="mut">{{ t(`set_${type}None`) }}</p>
        <div v-else class="card rows">
          <div v-for="item in entries[type]" :key="item.id" class="prow" :class="{ off: !item.active }">
            <div class="pmain">
              <b>{{ title(type, item) }}</b>
              <div class="mut">{{ facts(type, item) }}<template v-if="item.last_run_at"> · {{ t('sourceLastRun') }} {{ formatRun(item.last_run_at) }}</template></div>
              <p v-if="item.last_error" class="errm">⚠ {{ t(item.last_error) }}</p>
            </div>
            <div class="ctl">
              <button :disabled="busy" @click="run(type, item)">{{ t('sourceRun') }}</button>
              <label class="sw"><input type="checkbox" role="switch" :checked="item.active" :aria-label="`${title(type, item)}: ${t(item.active ? 'sourceActive' : 'sourceInactive')}`" @change="toggle(type, item)" /> {{ t(item.active ? 'set_on1' : 'set_off1') }}</label>
              <RowMenu><button @click="edit(type, item)">{{ t('edit') }}</button><button @click="remove(type, item)">{{ t('remove') }}</button></RowMenu>
            </div>
          </div>
        </div>
      </section>
    </template>
  </SettingsPage>
</template>
