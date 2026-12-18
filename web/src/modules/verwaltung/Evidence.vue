<script setup>
import { ref, onMounted } from 'vue';
import { api } from '../../api.js';
import { t, fmt } from '../../i18n.js';
import ListState from '../../ListState.vue';

const rows = ref(null);
const error = ref('');
onMounted(async () => {
  try {
    rows.value = await api('/verwaltung/evidence');
  } catch (e) {
    error.value = e.text;
  }
});
const print = () => window.print();
</script>

<template>
  <h1>{{ t('evidence') }}</h1>
  <p class="noprint"><button @click="print">{{ t('print') }}</button></p>
  <p role="alert">{{ error }}</p>
  <div class="card scroll">
    <table class="cards">
      <thead><tr><th>{{ t('appliedAt') }}</th><th>{{ t('company') }}</th><th>{{ t('job') }}</th><th>{{ t('source') }}</th><th>{{ t('status') }}</th></tr></thead>
      <tbody>
        <tr v-for="a in rows" :key="a.id">
          <td :data-label="t('appliedAt')">{{ fmt(a.applied_at) }}</td><td><b>{{ a.company_name }}</b></td><td>{{ a.job_title }}</td>
          <td :data-label="a.source ? t('source') : undefined">{{ a.source }}</td><td :data-label="t('status')">{{ t(a.status) }}</td>
        </tr>
      </tbody>
    </table>
    <ListState :list="rows" :text="t('noEvidence')" :failed="!!error"><a class="btn noprint" href="#/table">{{ t('toList') }}</a></ListState>
  </div>
</template>
