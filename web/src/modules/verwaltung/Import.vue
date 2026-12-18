<script setup>
import { ref } from 'vue';
import { api } from '../../api.js';
import { t } from '../../i18n.js';
import SettingsPage from '../../SettingsPage.vue';

const file = ref(null);
const message = ref('');
const busy = ref(false);

async function upload() {
  busy.value = true;
  message.value = '';
  try {
    const r = await api('/verwaltung/import', { method: 'POST', body: file.value.files[0], type: 'application/octet-stream' });
    const counts = { created: r.created, duplicates: r.duplicates, skipped: r.skipped.length };
    message.value = t('importDone').replace(/\{(\w+)\}/g, (_, k) => counts[k]);
  } catch (e) {
    message.value = e.text;
  }
  busy.value = false;
}
</script>

<template>
  <SettingsPage :title="t('set_import')" :lead="t('set_import_d')">
  <form class="card" @submit.prevent="upload">
    <p>{{ t('importHint') }}</p>
    <div class="inline">
      <input ref="file" type="file" accept=".xlsx" required :aria-label="t('import')" />
      <button class="p" :disabled="busy">{{ t('import') }}</button>
    </div>
    <p role="status">{{ message }}</p>
  </form>
  </SettingsPage>
</template>
