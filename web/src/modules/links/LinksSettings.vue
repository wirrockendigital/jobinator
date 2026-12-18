<script setup>
import { onMounted, reactive, ref } from 'vue';
import { api } from '../../api.js';
import { lang, t } from '../../i18n.js';
import SettingsPage from '../../SettingsPage.vue';

defineOptions({ inheritAttrs: false });

const form = reactive({ url: '', domain: '', key: '' });
const state = ref(null);
const busy = ref(false), error = ref(''), message = ref('');
const formatRun = (iso) => new Date(iso).toLocaleString(lang.value === 'de' ? 'de-DE' : 'en-GB', { dateStyle: 'short', timeStyle: 'short' });
// 'HTTP 401' has no translation and is shown as it is
const text = (code) => (t(code) === code && !code.startsWith('HTTP ') ? t('linkFailed') : t(code));

async function action(fn) {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  message.value = '';
  try { await fn(); }
  catch (e) { error.value = e.text; }
  finally { busy.value = false; }
}
async function load() {
  state.value = await api('/links/settings');
  Object.assign(form, { url: state.value.url, domain: state.value.domain, key: '' });
}
onMounted(() => action(load));

const save = () => action(async () => {
  await api('/links/settings', { method: 'PUT', body: { url: form.url, domain: form.domain, ...(form.key && { key: form.key }) } });
  await load();
  message.value = t('saved');
});
const test = () => action(async () => {
  const result = await api('/links/settings/test', { method: 'POST' });
  if (result.ok) message.value = t('linkTestOk');
  else error.value = text(result.error);
});
const poll = () => action(async () => {
  const { added } = await api('/links/poll', { method: 'POST' });
  await load();
  message.value = `${t('linkNewClicks')} ${added}`;
});
</script>

<template>
  <SettingsPage :title="t('set_linksSettings')" :lead="t('shlinkHint')">
    <div class="card">
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-if="message" role="status">{{ message }}</p>
    <form @submit.prevent="save">
      <label>{{ t('linkShlinkUrl') }} <input v-model.trim="form.url" type="url" required maxlength="2048" /></label>
      <label>{{ t('linkDomain') }} <input v-model.trim="form.domain" maxlength="253" /></label>
      <label>{{ t('linkKey') }} <span v-if="state?.has_key" class="tag">{{ t('saved') }}</span>
        <input v-model.trim="form.key" type="password" autocomplete="off" maxlength="500" :placeholder="state?.has_key ? t('linkKeyKeep') : ''" /></label>
      <div class="inline">
        <button class="p" :disabled="busy">{{ t('save') }}</button>
        <button type="button" :disabled="busy || !state?.has_key" @click="test">{{ t('linkTest') }}</button>
        <button type="button" :disabled="busy || !state?.has_key" @click="poll">{{ t('mailFetchNow') }}</button>
      </div>
    </form>
    <p v-if="state?.last_poll_at" class="mut">{{ t('linkLastPoll') }} {{ formatRun(state.last_poll_at) }}</p>
    <p v-if="state?.last_error" role="alert">{{ text(state.last_error) }}</p>
    <details class="adv">
      <summary>{{ t('advanced') }}</summary>
      <p class="mut">{{ t('linkKeyHelp') }} <code>shlink api-key:generate --author-only</code></p>
    </details>
    </div>
  </SettingsPage>
</template>
