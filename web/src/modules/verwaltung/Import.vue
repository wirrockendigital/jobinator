<script setup>
import { ref, useTemplateRef } from 'vue';
import { api } from '../../api.js';
import { t } from '../../i18n.js';
import { modulesOn } from '../../settings.js';
import SettingsPage from '../../SettingsPage.vue';

const file = useTemplateRef('file');
const message = ref(''), error = ref('');
const busy = ref(false);

// choosing the file starts the import: one step, nothing to confirm (a second import adds nothing twice)
async function upload() {
  const chosen = file.value.files[0];
  if (!chosen) return;
  busy.value = true;
  message.value = error.value = '';
  try {
    const r = await api('/verwaltung/import', { method: 'POST', body: chosen, type: 'application/octet-stream' });
    const counts = { created: r.created, duplicates: r.duplicates, skipped: r.skipped.length };
    message.value = t('importDone').replace(/\{(\w+)\}/g, (_, k) => counts[k]);
  } catch (e) {
    error.value = e.text;
  }
  file.value.value = '';
  busy.value = false;
}
</script>

<template>
  <SettingsPage :title="t('set_import')" :lead="t('set_import_d')">
    <p v-if="error" role="alert" class="errm">{{ error }}</p>
    <p v-if="message" role="status" class="note">{{ message }}</p>
    <div class="card rows">
      <div class="prow">
        <div class="pmain"><b>{{ t('set_importApps') }}</b><p class="mut">{{ t('importHint') }}</p></div>
        <div class="ctl">
          <input ref="file" type="file" accept=".xlsx" hidden @change="upload" />
          <button class="p" :disabled="busy" @click="file.click()">{{ busy ? t('set_importing') : t('set_importChoose') }}</button>
        </div>
      </div>
      <div v-if="modulesOn?.includes('stimme')" class="prow">
        <div class="pmain"><b>{{ t('set_importCv') }}</b><p class="mut">{{ t('set_importCvHint') }}</p></div>
        <div class="ctl"><a class="btn" href="#/me">{{ t('set_importCvGo') }}</a></div>
      </div>
    </div>
  </SettingsPage>
</template>
