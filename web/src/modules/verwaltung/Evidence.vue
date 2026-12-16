<script setup>
import { ref, onMounted } from 'vue';
import { api } from '../../api.js';
import { t, fmt } from '../../i18n.js';

const rows = ref([]);
onMounted(async () => (rows.value = await api('/verwaltung/evidence')));
const print = () => window.print();
</script>

<template>
  <h1>{{ t('evidence') }}</h1>
  <p class="noprint"><button @click="print">{{ t('print') }}</button></p>
  <div class="card scroll">
    <table>
      <thead><tr><th>{{ t('appliedAt') }}</th><th>{{ t('company') }}</th><th>{{ t('job') }}</th><th>{{ t('source') }}</th><th>{{ t('status') }}</th></tr></thead>
      <tbody>
        <tr v-for="a in rows" :key="a.id"><td>{{ fmt(a.applied_at) }}</td><td>{{ a.company_name }}</td><td>{{ a.job_title }}</td><td>{{ a.source }}</td><td>{{ t(a.status) }}</td></tr>
      </tbody>
    </table>
    <p v-if="!rows.length" class="mut">{{ t('empty') }}</p>
  </div>
</template>
