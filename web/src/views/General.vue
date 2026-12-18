<script setup>
import { computed, onMounted, ref } from 'vue';
import { api, session } from '../api.js';
import { t, lang } from '../i18n.js';
import Segmented from '../Segmented.vue';
import SettingsPage from '../SettingsPage.vue';
import SaveBar from '../SaveBar.vue';

const url = ref(''), saved = ref(''), qr = ref(null), message = ref(''), error = ref('');
onMounted(async () => {
  url.value = saved.value = (await api('/settings')).app_url;
  if (!session.status.desktop) qr.value = (await api('/auth/app-qr')).qr;
});
const dirty = computed(() => url.value.trim() !== saved.value);
// the language applies at the click and saves at once
async function setLanguage(language) {
  lang.value = language;
  await api('/settings', { method: 'PATCH', body: { language } }).catch((e) => { error.value = e.text; });
}
async function save() {
  error.value = '';
  try {
    await api('/settings', { method: 'PATCH', body: { app_url: url.value.trim() } });
    url.value = saved.value = url.value.trim();
    message.value = t('saved');
  } catch (e) { error.value = e.text; }
}
</script>

<template>
  <SettingsPage :title="t('set_general')" :lead="t('set_general_d')">
    <SaveBar :dirty="dirty" :message="message" @save="save" @discard="url = saved" />
    <p v-if="error" role="alert" class="errm">{{ error }}</p>
    <div class="card form">
      <Segmented :model-value="lang" :label="t('language')" :options="[{ value: 'de', label: 'Deutsch' }, { value: 'en', label: 'English' }]" @change="setLanguage" />
      <div class="field">
        <label for="app-url">{{ t('appUrl') }} <span class="mut">{{ t('set_optional') }}</span></label>
        <small class="mut">{{ t('appUrlHint') }}</small>
        <input id="app-url" v-model="url" type="url" placeholder="https://jobs.example.org" />
      </div>
      <template v-if="qr">
        <img :src="qr" :alt="t('appQrAlt')" width="160" height="160" />
        <small class="mut">{{ t('appQrHint') }}</small>
      </template>
    </div>
  </SettingsPage>
</template>
