<script setup>
// The list view of the applications page: one sortable table. The page above loads, filters by job profile and reloads on "changed".
import { reactive, ref, computed } from 'vue';
import { api } from '../../api.js';
import { t, fmt, lang, STATUSES, STATUS_GROUPS } from '../../i18n.js';
import StatusPill from '../../StatusPill.vue';
import ListState from '../../ListState.vue';

const COLUMNS = [['company_name', 'company'], ['job_title', 'job'], ['profile', 'bw_colProfile'], ['status', 'bw_colStage'], ['follow_up_at', 'bw_colFollow'], ['applied_at', 'bw_colSent'], ['source', 'source']];
const props = defineProps({ apps: { type: Array, required: true }, profiles: { type: Array, default: () => [] }, group: String }); // group: id of a stage group from #/table/<group>
const emit = defineEmits(['changed']);
const filter = ref(STATUS_GROUPS.some((g) => g.id === props.group) ? props.group : ''); // '' = all stages
const sort = reactive({ key: 'company_name', dir: 1 });
const error = ref('');
const nameOf = (a) => props.profiles.find((p) => p.id === a.job_profile_id)?.name ?? '';

const chips = computed(() => [{ id: '', label: 'bw_allStages', statuses: STATUSES }, ...STATUS_GROUPS]
  .map((g) => ({ ...g, count: props.apps.filter((a) => g.statuses.includes(a.status)).length })));
const value = (a, key) => (key === 'status' ? String(STATUSES.indexOf(a.status)).padStart(2, '0') : key === 'profile' ? nameOf(a) : a[key] ?? '');
const rows = computed(() => props.apps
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
  emit('changed');
}
</script>

<template>
  <div class="chips" role="group" :aria-label="t('bw_filterStage')">
    <button v-for="c in chips" :key="c.id" :class="{ on: filter === c.id }" :aria-pressed="filter === c.id" @click="filter = c.id">{{ t(c.label) }} <span class="mut">{{ c.count }}</span></button>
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
          <td><a :href="`#/application/${a.id}`"><b>{{ a.company_name }}</b></a></td>
          <td>{{ a.job_title }}</td>
          <td :data-label="t('bw_colProfile')"><span class="tag">{{ nameOf(a) || t('bw_noProfile') }}</span></td>
          <td><StatusPill :status="a.status" :name="a.company_name" @change="patch(a, { status: $event })" /></td>
          <td :data-label="t('bw_colFollow')"><input type="date" :value="a.follow_up_at" :aria-label="`${t('bw_colFollow')}: ${a.company_name}`" @change="patch(a, { follow_up_at: $event.target.value || null })" /></td>
          <td :data-label="a.applied_at ? t('bw_colSent') : undefined">{{ fmt(a.applied_at) }}</td>
          <td :data-label="a.source ? t('source') : undefined">{{ a.source }}</td>
        </tr>
      </tbody>
    </table>
    <ListState :list="rows" :text="t('bw_stageNone')"><button @click="filter = ''">{{ t('showAll') }}</button></ListState>
  </div>
</template>
