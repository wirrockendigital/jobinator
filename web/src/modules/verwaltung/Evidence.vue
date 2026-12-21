<script setup>
// Proof for the job office: what was sent in the period. On paper (print) only the sheet stays; the PDF comes from the server.
import { t, fmt } from '../../i18n.js';
import ListState from '../../ListState.vue';

defineProps({ rows: { type: Array, default: null }, range: { type: String, default: 'all' } });
defineEmits(['all']);
const kind = (a) => (a.source === 'Initiativ' ? t('bw_direct') : `${t('bw_ad')}${a.source ? ` · ${a.source}` : ''}`);
const cols = ['bw_colDate', 'company', 'job', 'bw_colKind', 'bw_colState'];
</script>

<template>
  <ListState v-if="!rows?.length" :list="rows" :title="t('bw_pEmptyTitle')" :text="t('bw_pEmptyText')"><button v-if="range !== 'all'" type="button" @click="$emit('all')">{{ t('bw_pAll') }}</button></ListState>
  <template v-else>
    <p class="mut noprint bp-count">{{ t('bw_proofCount') }} {{ rows.length }}. {{ t('bw_proofNewest') }}</p>
    <h2 class="printonly">{{ t('bw_proofTitle') }}</h2>
    <p class="printonly">{{ t('bw_proofPeriod') }}: {{ t(`bw_r${{ 30: '30', '3m': '3m', year: 'Year', all: 'All' }[range]}`) }} · {{ t('bw_proofMade') }} {{ fmt(new Date().toLocaleDateString('sv')) }}</p>
    <div class="card scroll">
      <table class="cards">
        <thead><tr><th v-for="c in cols" :key="c">{{ t(c) }}</th></tr></thead>
        <tbody>
          <tr v-for="a in rows" :key="a.id">
            <td :data-label="t('bw_colDate')">{{ fmt(a.applied_at) }}</td><td><b>{{ a.company_name }}</b></td><td>{{ a.job_title }}</td>
            <td :data-label="t('bw_colKind')">{{ kind(a) }}</td><td :data-label="t('bw_colState')">{{ t(a.status) }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <p class="printonly bp-sign">{{ t('bw_sign') }}</p>
  </template>
</template>
