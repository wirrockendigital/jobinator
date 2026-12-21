<script setup>
import { ref, watch, computed } from 'vue';
import { api } from '../../api.js';
import { t } from '../../i18n.js';
import Segmented from '../../Segmented.vue';
import ListState from '../../ListState.vue';
import AppsHead from './AppsHead.vue';
import Stats from './Stats.vue';
import Evidence from './Evidence.vue';

const RANGES = ['30', '3m', 'year', 'all'];
const range = ref('3m');
const tab = ref('overview'); // overview | proof
const stats = ref(null);
const rows = ref(null);
const anything = ref(true); // is there any sent application at all, whatever the period
const error = ref('');
async function load() {
  stats.value = rows.value = null;
  error.value = '';
  try {
    [stats.value, rows.value] = await Promise.all([api(`/verwaltung/stats?range=${range.value}`), api(`/verwaltung/evidence?range=${range.value}`)]);
    anything.value = range.value === 'all' ? stats.value.sent > 0 : stats.value.sent > 0 || (await api('/verwaltung/stats?range=all')).sent > 0;
  } catch (e) {
    error.value = e.text;
  }
}
watch(range, load, { immediate: true });
const print = () => window.print();
const pdf = computed(() => `/api/v1/verwaltung/evidence.pdf?range=${range.value}`);
</script>

<template>
  <AppsHead page="reports">
    <button v-if="tab === 'overview'" type="button" class="p noprint" @click="tab = 'proof'">{{ t('bw_makeProof') }}</button>
    <template v-else>
      <button type="button" class="noprint" @click="print">{{ t('bw_printIt') }}</button>
      <a class="btn p noprint" :href="pdf" download>{{ t('bw_savePdf') }}</a>
    </template>
  </AppsHead>
  <div class="tabs noprint" role="tablist">
    <button v-for="x in ['overview', 'proof']" :key="x" role="tab" :aria-selected="tab === x" :class="{ on: tab === x }" @click="tab = x">{{ t(x === 'overview' ? 'bw_tabOverview' : 'bw_tabProof') }}</button>
  </div>
  <div v-if="error" class="card errc" role="alert">
    <h2>{{ t('bw_rErrTitle') }}</h2><p class="mut">{{ t('bw_rErrText') }}</p>
    <button type="button" @click="load">{{ t('bw_retry') }}</button>
  </div>
  <ListState v-else-if="!anything" :list="[]" :title="t('bw_rEmptyTitle')" :text="t('bw_rEmptyText')"><a class="btn" href="#/pipeline">{{ t('bw_toApplications') }}</a></ListState>
  <template v-else>
    <div class="bp-range noprint"><span class="mut">{{ t('bw_range') }}</span>
      <Segmented v-model="range" :label="t('bw_range')" bare :options="RANGES.map((value) => ({ value, label: t(`bw_r${{ 30: '30', '3m': '3m', year: 'Year', all: 'All' }[value]}`) }))" />
    </div>
    <Stats v-if="tab === 'overview'" :stats="stats" />
    <Evidence v-else :rows="rows" :range="range" @all="range = 'all'" />
  </template>
</template>
