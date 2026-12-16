<script setup>
import { ref, reactive, computed, onMounted } from 'vue';
import { api } from '../../api.js';
import { t, fmt, lang, STATUSES } from '../../i18n.js';
import NewApplication from '../../views/NewApplication.vue';

const COLUMNS = [['company_name', 'company'], ['job_title', 'job'], ['status', 'status'], ['follow_up_at', 'followUp'], ['applied_at', 'appliedAt'], ['source', 'source']];
const apps = ref([]);
const filter = ref('');
const sort = reactive({ key: 'company_name', dir: 1 });
const error = ref('');
const load = async () => (apps.value = await api('/applications'));
onMounted(load);

const value = (a, key) => (key === 'status' ? String(STATUSES.indexOf(a.status)).padStart(2, '0') : a[key] ?? '');
const rows = computed(() => apps.value
  .filter((a) => !filter.value || a.status === filter.value)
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
    error.value = e.message;
  }
  await load();
}
</script>

<template>
  <h1>{{ t('table') }}</h1>
  <NewApplication />
  <label class="filter">{{ t('status') }}
    <select v-model="filter"><option value="">{{ t('all') }}</option><option v-for="s in STATUSES" :key="s" :value="s">{{ t(s) }}</option></select>
  </label>
  <p role="alert">{{ error }}</p>
  <div class="card scroll">
    <table>
      <thead>
        <tr>
          <th v-for="[key, label] in COLUMNS" :key="key" :aria-sort="sort.key === key ? (sort.dir > 0 ? 'ascending' : 'descending') : 'none'">
            <button @click="sortBy(key)">{{ t(label) }} {{ sort.key === key ? (sort.dir > 0 ? '▲' : '▼') : '' }}</button>
          </th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="a in rows" :key="a.id">
          <td><a :href="`#/application/${a.id}`">{{ a.company_name }}</a></td>
          <td>{{ a.job_title }}</td>
          <td><select :value="a.status" :aria-label="`${t('status')}: ${a.company_name}`" @change="patch(a, { status: $event.target.value })">
            <option v-for="s in STATUSES" :key="s" :value="s">{{ t(s) }}</option>
          </select></td>
          <td><input type="date" :value="a.follow_up_at" :aria-label="`${t('followUp')}: ${a.company_name}`" @change="patch(a, { follow_up_at: $event.target.value || null })" /></td>
          <td>{{ fmt(a.applied_at) }}</td>
          <td>{{ a.source }}</td>
        </tr>
      </tbody>
    </table>
    <p v-if="!rows.length" class="mut">{{ t('empty') }}</p>
  </div>
</template>
