<script setup>
// The work sample library; embedded with a profileId it lists the samples of one job profile (a tab of the job profile).
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { api } from '../../api.js';
import { t, plural } from '../../i18n.js';
import { openPane } from '../../pane.js';
import ListState from '../../ListState.vue';
import RowMenu from '../../RowMenu.vue';
import SamplePanel from './SamplePanel.vue';
import { jobProfiles } from '../radar/jp.js';

const props = defineProps({ embedded: Boolean, profileId: { type: String, default: '' } });
const all = ref(null), error = ref('');
const profiles = ref([]), projects = ref([]);
const filter = ref(props.profileId || 'all');
const get = (path) => api(path).catch(() => []); // the module behind it may be off
const load = async () => {
  try {
    [profiles.value, projects.value] = await Promise.all([get('/radar/profiles'), get('/stimme/projects')]);
    profiles.value = jobProfiles(profiles.value);
    all.value = (await api('/studio/attachments')).filter((x) => x.type === 'arbeitsprobe');
  } catch (e) { error.value = e.text; }
};
onMounted(load);
onMounted(() => addEventListener('api:changed', load));
onUnmounted(() => removeEventListener('api:changed', load));

const shown = computed(() => all.value && (filter.value === 'all' ? all.value : all.value.filter((x) => x.profiles.includes(filter.value))));
const count = (id) => all.value.filter((x) => x.profiles.includes(id)).length;
const profileName = (id) => profiles.value.find((p) => p.id === id)?.name;
const projectName = (id) => projects.value.find((x) => x.id === id)?.title;
const href = (x) => (x.file_id ? `/api/v1/files/${x.file_id}` : x.url);
const meta = (x) => [x.date?.slice(0, 4), x.project_id && projectName(x.project_id) && `${t('smFrom')}: ${projectName(x.project_id)}`].filter(Boolean).join(' · ');
const edit = (sample) => openPane(SamplePanel, { title: t(sample ? 'smEdit' : 'smAdd'), sheet: true, sample, preset: filter.value === 'all' ? [] : [filter.value], profiles: profiles.value, projects: projects.value, onSaved: () => {} });
const unassign = (x) => api(`/studio/attachments/${x.id}`, { method: 'PATCH', body: { profiles: x.profiles.filter((id) => id !== props.profileId) } }).catch((e) => { error.value = e.text; });
const remove = (x) => confirm(t('smRemoveQ')) && api(`/studio/attachments/${x.id}`, { method: 'DELETE' }).catch((e) => { error.value = e.text; });
</script>

<template>
  <div>
    <template v-if="!embedded">
      <div class="sphead"><h1>{{ t('samples') }}</h1><button v-if="all?.length" class="btn p" @click="edit()">{{ t('smAdd') }}</button></div>
      <p class="mut lead">{{ t('smLead') }}</p>
      <div v-if="all?.length" class="chips">
        <button :class="{ on: filter === 'all' }" :aria-pressed="filter === 'all'" @click="filter = 'all'">{{ t('smAll') }} ({{ all.length }})</button>
        <button v-for="p in profiles" :key="p.id" :class="{ on: filter === p.id }" :aria-pressed="filter === p.id" @click="filter = p.id">{{ p.name }} ({{ count(p.id) }})</button>
      </div>
    </template>
    <p v-if="error" role="alert" class="errm">{{ error }}</p>
    <ListState v-if="!all?.length" :list="all" :title="embedded ? '' : t('smEmptyTitle')" :text="embedded ? t('jpSamplesEmpty') : t('smEmpty')" :failed="!!error">
      <button v-if="!embedded" class="p" @click="edit()">{{ t('smAdd') }}</button>
    </ListState>
    <p v-else-if="!shown.length" class="mut">{{ embedded ? t('jpSamplesEmpty') : t('smFilterEmpty') }}</p>
    <div v-if="shown?.length" class="card rows">
      <div v-for="x in shown" :key="x.id" class="prow">
        <span class="kind">{{ x.file_id ? 'PDF' : 'Link' }}</span>
        <div class="pmain">
          <b>{{ x.title }}</b>
          <div v-if="x.description" class="mut">{{ x.description }}</div>
          <div v-if="meta(x)" class="mut small">{{ meta(x) }}</div>
        </div>
        <div class="ctl">
          <span class="chipline"><span v-for="id in x.profiles.filter(profileName)" :key="id" class="chip">{{ profileName(id) }}</span></span>
          <RowMenu>
            <button @click="edit(x)">{{ t('edit') }}</button>
            <a v-if="href(x)" :href="href(x)" target="_blank" rel="noopener noreferrer">{{ t('smOpen') }}</a>
            <button v-if="profileId" @click="unassign(x)">{{ t('smUnassign') }}</button>
            <button @click="remove(x)">{{ t('remove') }}</button>
          </RowMenu>
        </div>
      </div>
    </div>
    <p v-if="shown?.length" class="mut small">{{ plural(shown.length, t('jpSample1'), t('jpSampleN')) }}</p>
  </div>
</template>

<style scoped>
.lead { margin: 0 0 12px; }
.prow { flex-wrap: nowrap; align-items: flex-start; }
.pmain { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.kind { flex: none; width: 3.2em; text-align: center; border-radius: 6px; background: var(--soft); color: var(--mut); font-size: 12px; font-weight: 700; padding: 2px 0; margin-top: 2px; }
.ctl { display: flex; align-items: flex-start; gap: 8px; }
.ctl .chipline { margin-top: 0; justify-content: flex-end; }
.small { font-size: 13px; }
.rowmenu a { padding: .35rem .7rem; color: var(--fg); text-decoration: none; border-radius: 6px; }
.rowmenu a:hover { background: var(--soft); }
@media (max-width: 700px) { .prow { flex-wrap: wrap; } .pmain { flex-basis: calc(100% - 4em); } .ctl { margin-left: 3.8em; } }
</style>
