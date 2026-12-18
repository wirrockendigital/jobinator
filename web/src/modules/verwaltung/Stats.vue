<script setup>
import { ref, onMounted } from 'vue';
import { api } from '../../api.js';
import { t, STATUSES } from '../../i18n.js';
import ListState from '../../ListState.vue';

const stats = ref(null);
const error = ref('');
onMounted(async () => {
  try {
    stats.value = await api('/verwaltung/stats');
  } catch (e) {
    error.value = e.text;
  }
});
</script>

<template>
  <h1>{{ t('stats') }}</h1>
  <p role="alert">{{ error }}</p>
  <ListState v-if="!stats?.total" :list="stats ? [] : null" :text="t('noApplications')" :failed="!!error"><a class="btn" href="#/table">{{ t('toList') }}</a></ListState>
  <div v-else class="card">
    <p><b>{{ stats.total }}</b> {{ t('total') }}</p>
    <label v-for="s in STATUSES" :key="s" class="li"><span class="w8">{{ t(s) }}</span><meter :max="stats.total || 1" :value="stats.by_status[s] ?? 0"></meter><b>{{ stats.by_status[s] ?? 0 }}</b></label>
  </div>
</template>
