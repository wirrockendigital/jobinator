<script setup>
import { ref } from 'vue';
import { api } from '../../api.js';
import { t } from '../../i18n.js';

const file = ref(null);
const message = ref('');
const busy = ref(false);

async function upload() {
  busy.value = true;
  message.value = '';
  try {
    const r = await api('/verwaltung/import', { method: 'POST', body: file.value.files[0], type: 'application/octet-stream' });
    message.value = `${r.created} / ${r.duplicates} / ${r.skipped.length} ${t('importResult')}`;
  } catch (e) {
    message.value = e.message;
  }
  busy.value = false;
}
</script>

<template>
  <h1>{{ t('import') }}</h1>
  <form class="card" @submit.prevent="upload">
    <p>{{ t('importHint') }}</p>
    <input ref="file" type="file" accept=".xlsx" required :aria-label="t('import')" />
    <button class="p" :disabled="busy">{{ t('import') }}</button>
    <p role="status">{{ message }}</p>
  </form>
</template>
