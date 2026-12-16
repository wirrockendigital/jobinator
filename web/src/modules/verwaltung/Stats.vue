<script setup>
import { ref, onMounted } from 'vue';
import { api } from '../../api.js';
import { t, STATUSES } from '../../i18n.js';

const stats = ref(null);
onMounted(async () => (stats.value = await api('/verwaltung/stats')));
</script>

<template>
  <h1>{{ t('stats') }}</h1>
  <div v-if="stats" class="card">
    <p><b>{{ stats.total }}</b> {{ t('total') }}</p>
    <label v-for="s in STATUSES" :key="s" class="li"><span class="w8">{{ t(s) }}</span><meter :max="stats.total || 1" :value="stats.by_status[s] ?? 0"></meter><b>{{ stats.by_status[s] ?? 0 }}</b></label>
  </div>
</template>
