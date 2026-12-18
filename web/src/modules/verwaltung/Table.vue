<script setup>
import { ref, reactive, computed, onMounted } from 'vue';
import { api, ui } from '../../api.js';
import { t, fmt, lang, STATUSES, STATUS_GROUPS } from '../../i18n.js';
import StatusPill from '../../StatusPill.vue';
import ListState from '../../ListState.vue';

const COLUMNS = [['company_name', 'company'], ['job_title', 'job'], ['status', 'status'], ['follow_up_at', 'followUp'], ['applied_at', 'appliedAt'], ['source', 'source']];
const apps = ref(null);
const profiles = ref([]);
const profile = ref(''); // id of a job profile, '' = all
const nameOf = (a) => profiles.value.find((p) => p.id === a.job_profile_id)?.name;
const props = defineProps({ arg: String }); // #/table/<group>
const filter = ref(STATUS_GROUPS.some((g) => g.id === props.arg) ? props.arg : ''); // id of a status group, '' = all
const sort = reactive({ key: 'company_name', dir: 1 });
const error = ref('');
const load = async () => {
  try {
    [apps.value, profiles.value] = await Promise.all([api('/applications'), api('/radar/profiles').catch(() => [])]);
  } catch (e) {
    error.value = e.text;
  }
};
onMounted(load);

const chips = computed(() => [{ id: '', label: 'all', statuses: STATUSES }, ...STATUS_GROUPS]
  .map((g) => ({ ...g, count: apps.value?.filter((a) => g.statuses.includes(a.status)).length ?? 0 })));
const value = (a, key) => (key === 'status' ? String(STATUSES.indexOf(a.status)).padStart(2, '0') : a[key] ?? '');
const rows = computed(() => apps.value && apps.value
  .filter((a) => !profile.value || a.job_profile_id === profile.value)
  .filter((a) => chips.value.find((c) => c.id === filter.value).statuses.includes(a.status))
  .sort((a, b) => sort.dir * value(a, sort.key).localeCompare(value(b, sort.key), lang.value)));

function sortBy(key) {
  sort.dir = sort.key === key ? -sort.dir : 1;
  sort.key = key;
}
async function patch(a, body) {
  error.value = '';
  try {
    await api(`/applications/${a.id}`, { method: 'PATCH', body });
  } catch (e) {
    error.value = e.text;
  }
  await load();
}
</script>

<template>
  <h1>{{ t('table') }}</h1>
  <div class="chips" role="group" :aria-label="t('status')">
    <button v-for="c in chips" :key="c.id" :class="{ on: filter === c.id }" :aria-pressed="filter === c.id" @click="filter = c.id">{{ t(c.label) }} <span class="mut">{{ c.count }}</span></button>
  </div>
  <div v-if="profiles.length" class="chips" role="group" :aria-label="t('apProfile')">
    <button :class="{ on: !profile }" :aria-pressed="!profile" @click="profile = ''">{{ t('all') }} <span class="mut">{{ apps?.length ?? 0 }}</span></button>
    <button v-for="p in profiles" :key="p.id" :class="{ on: profile === p.id }" :aria-pressed="profile === p.id" @click="profile = p.id">{{ p.name }} <span class="mut">{{ apps?.filter((a) => a.job_profile_id === p.id).length ?? 0 }}</span></button>
  </div>
  <p role="alert">{{ error }}</p>
  <div class="card scroll">
    <table class="cards sortable">
      <thead>
        <tr>
          <th v-for="[key, label] in COLUMNS" :key="key" :aria-sort="sort.key === key ? (sort.dir > 0 ? 'ascending' : 'descending') : 'none'">
            <button @click="sortBy(key)">{{ t(label) }} {{ sort.key === key ? (sort.dir > 0 ? '▲' : '▼') : '' }}</button>
          </th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="a in rows" :key="a.id">
          <td><a :href="`#/application/${a.id}`"><b>{{ a.company_name }}</b></a> <span v-if="nameOf(a)" class="tag">{{ nameOf(a) }}</span></td>
          <td>{{ a.job_title }}</td>
          <td><StatusPill :status="a.status" :name="a.company_name" @change="patch(a, { status: $event })" /></td>
          <td :data-label="t('followUp')"><input type="date" :value="a.follow_up_at" :aria-label="`${t('followUp')}: ${a.company_name}`" @change="patch(a, { follow_up_at: $event.target.value || null })" /></td>
          <td :data-label="a.applied_at ? t('appliedAt') : undefined">{{ fmt(a.applied_at) }}</td>
          <td :data-label="a.source ? t('source') : undefined">{{ a.source }}</td>
        </tr>
      </tbody>
    </table>
    <ListState :list="rows" :text="t(apps?.length ? 'noneHere' : 'noApplications')" :failed="!!error">
      <button v-if="apps?.length" @click="filter = ''; profile = ''">{{ t('showAll') }}</button>
      <button v-else class="p" @click="ui.newApplication = true">＋ {{ t('newApplication') }}</button>
    </ListState>
  </div>
</template>
