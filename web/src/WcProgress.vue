<script setup>
// WordCraft loading: progress while it downloads, a line while it is checked, the error with "load again" after a failure.
import { computed } from 'vue';
import { t } from './i18n.js';
import { editor } from './editor.js';

const emit = defineEmits(['retry']);
defineProps({ retry: Boolean }); // with its own "load again" button (not in a dialog, whose main button does that)
const job = computed(() => editor.value?.wordcraft.job);
const mb = (bytes) => Math.round(bytes / 1e6);
const percent = computed(() => (job.value?.total ? Math.round((100 * job.value.received) / job.value.total) : 0));
</script>

<template>
  <div v-if="job?.error" class="errbox" role="alert">
    <b>{{ t(job.error === 'checksum' ? 'ed_notSetUp' : 'ed_failLoad') }}</b>
    <p>{{ t(`ed_err_${job.error}`) }}</p>
    <button v-if="retry" type="button" class="p" @click="emit('retry')">{{ t('ed_loadAgain') }}</button>
  </div>
  <div v-else-if="job" class="wcprog" role="status">
    <progress :value="job.phase === 'verify' ? 100 : percent" max="100" :aria-label="t('ed_loadingLabel')" />
    <span v-if="job.phase === 'verify'">{{ t('ed_verifying') }}</span>
    <span v-else>{{ t('ed_loading').replace('{a}', mb(job.received)).replace('{b}', mb(job.total) || '42') }}</span>
  </div>
</template>

<style scoped>
.wcprog{display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center;margin-top:10px}
progress{width:100%;max-width:480px;height:8px;accent-color:var(--fg)}
.errbox p{margin:4px 0 10px}
</style>
