<script setup>
import { reactive, ref, onMounted, watch } from 'vue';
import { api, session } from '../api.js';
import { t, fmt, lang } from '../i18n.js';
import Ai from './Ai.vue';
import Segmented from '../Segmented.vue';

const emit = defineEmits(['changed']);
const settings = reactive({ language: 'de', app_url: '' });
const modules = ref([]);
const keys = ref([]);
const keyName = ref('');
const newKey = ref('');
const totp = reactive({ password: '', code: '' });
const enrollment = ref(null);
const message = ref('');
const appQr = ref(null);
const searchSettings = reactive({ searxng_url: '', duckduckgo: false });
const portals = ref([]);
const searchQuery = ref(''), searchResults = ref(null), searchMessage = ref('');

async function load() {
  Object.assign(settings, await api('/settings'));
  [modules.value, keys.value] = await Promise.all([api('/modules'), api('/keys')]);
  Object.assign(searchSettings, await api('/search/settings'));
  portals.value = await api('/browser/portals').catch(() => []); // the browser module may be off
  if (!session.status.desktop) appQr.value = (await api('/auth/app-qr')).qr;
}
onMounted(load);

async function run(action) {
  message.value = '';
  try {
    await action();
    await load();
  } catch (e) {
    message.value = e.status === 429 ? t('locked') : e.status === 401 ? t('wrong') : e.text;
  }
}

// the language applies at the click, not with the box below
watch(() => settings.language, (language) => {
  if (language === lang.value) return;
  lang.value = language;
  api('/settings', { method: 'PATCH', body: { language } }).catch((e) => (message.value = e.text));
});
const save = () => run(async () => {
  await api('/settings', { method: 'PATCH', body: { language: settings.language, app_url: settings.app_url.trim() } });
  lang.value = settings.language;
  message.value = t('saved');
});
const saveSearch = () => run(async () => {
  Object.assign(searchSettings, await api('/search/settings', { method: 'PUT', body: { ...searchSettings } }));
  message.value = t('saved');
});
async function testSearch() {
  searchMessage.value = '';
  searchResults.value = null;
  try { searchResults.value = (await api('/search/test', { method: 'POST', body: { query: searchQuery.value } })).results; }
  catch (e) { searchMessage.value = t(e.message === 'SEARCH_NOT_CONFIGURED' ? 'searchNotConfigured' : 'searchFailed'); }
}
const toggle = (m) => run(async () => {
  await api(`/modules/${m.id}`, { method: 'PUT', body: { enabled: !m.enabled } });
  emit('changed');
});
const togglePortal = (p) => run(() => api(`/browser/portals/${p.id}`, { method: 'PUT', body: { enabled: !p.enabled } }));
const createKey = () => run(async () => {
  newKey.value = (await api('/keys', { method: 'POST', body: { name: keyName.value } })).key;
  keyName.value = '';
});
const revoke = (k) => run(async () => {
  await api(`/keys/${k.id}`, { method: 'DELETE' });
  newKey.value = '';
});
const enroll = () => run(async () => {
  enrollment.value = await api('/auth/totp/enroll', { method: 'POST', body: { password: totp.password } });
  totp.password = '';
});
const confirmTotp = () => run(async () => {
  await api('/auth/totp/confirm', { method: 'POST', body: { totp: totp.code } });
  enrollment.value = null;
  totp.code = '';
  message.value = t('saved');
});
async function logout() {
  await api('/auth/logout', { method: 'POST' });
  session.status = await api('/auth/status');
}
</script>

<template>
  <h1>{{ t('settings') }}</h1>
  <p role="status">{{ message }}</p>
  <div class="row grid">
    <form class="card" @submit.prevent="save">
      <Segmented v-model="settings.language" :label="t('language')" :options="[{ value: 'de', label: 'Deutsch' }, { value: 'en', label: 'English' }]" />
      <label>{{ t('appUrl') }} <input v-model="settings.app_url" type="url" placeholder="https://jobs.example.org" /></label>
      <small class="mut">{{ t('appUrlHint') }}</small>
      <button class="p">{{ t('save') }}</button>
      <template v-if="appQr">
        <p><img :src="appQr" :alt="t('appQrAlt')" width="180" height="180" /></p>
        <p class="mut">{{ t('appQrHint') }}</p>
      </template>
    </form>
    <Ai />
    <section class="card">
      <h3>{{ t('webSearch') }}</h3>
      <p class="mut">{{ t('webSearchHint') }}</p>
      <details class="adv">
      <summary>{{ t('advanced') }}</summary>
      <form @submit.prevent="saveSearch">
        <label>{{ t('searxngUrl') }} <input v-model.trim="searchSettings.searxng_url" type="url" placeholder="http://192.168.1.10:8080" /></label>
        <label><input v-model="searchSettings.duckduckgo" type="checkbox" /> {{ t('duckduckgoFallback') }}</label>
        <button class="p">{{ t('save') }}</button>
      </form>
      <form @submit.prevent="testSearch">
        <label>{{ t('searchQuery') }} <input v-model.trim="searchQuery" required maxlength="500" /></label>
        <button>{{ t('searchTest') }}</button>
      </form>
      <p v-if="searchMessage" role="alert">{{ searchMessage }}</p>
      <p v-if="searchResults && !searchResults.length">{{ t('searchEmpty') }}</p>
      <ul v-if="searchResults?.length"><li v-for="hit in searchResults" :key="hit.url"><a :href="hit.url" target="_blank" rel="noopener noreferrer">{{ hit.title || hit.url }}</a> · {{ hit.provider }}</li></ul>
      </details>
    </section>
    <section v-if="portals.length" class="card">
      <h3>{{ t('portals') }}</h3>
      <p class="mut">{{ t('portalsHint') }}</p>
      <div v-for="p in portals" :key="p.id" class="li">
        <span><b>{{ p.name }}</b><br /><span class="mut">{{ t(p.note) }}</span></span>
        <input type="checkbox" :checked="p.enabled" :aria-label="p.name" @change="togglePortal(p)" />
      </div>
    </section>
    <section class="card">
      <h3>{{ t('modules') }}</h3>
      <p class="mut">{{ t('modulesHint') }}</p>
      <label v-for="m in modules.filter((x) => !x.alwaysOn)" :key="m.id" class="li check">{{ t(m.id) }} <input type="checkbox" :checked="m.enabled" @change="toggle(m)" /></label>
    </section>
    <section class="card">
      <h3>{{ t('apiKeys') }}</h3>
      <p class="mut">{{ t('apiKeysHint') }}</p>
      <details class="adv" :open="!!newKey">
      <summary>{{ t('advanced') }}</summary>
      <p v-if="newKey">{{ t('keyOnce') }}<br /><code>{{ newKey }}</code></p>
      <div v-for="k in keys" :key="k.id" class="li">
        <span><b>{{ k.name }}</b><br /><span class="mut">{{ k.prefix }}… <template v-if="k.last_used_at">· {{ t('lastUsed') }} {{ fmt(k.last_used_at) }}</template></span></span>
        <button :aria-label="`${t('revoke')}: ${k.name}`" @click="revoke(k)">{{ t('revoke') }}</button>
      </div>
      <form class="inline" @submit.prevent="createKey">
        <input v-model="keyName" required :aria-label="t('keyName')" :placeholder="t('keyName')" /> <button>{{ t('create') }}</button>
      </form>
      </details>
    </section>
    <section v-if="!session.status.desktop" class="card">
      <h3>{{ t('reenroll') }}</h3>
      <form v-if="!enrollment" class="inline" @submit.prevent="enroll">
        <input v-model="totp.password" type="password" required autocomplete="current-password" :aria-label="t('passwordOnly')" :placeholder="t('passwordOnly')" />
        <button>{{ t('next_') }}</button>
      </form>
      <form v-else @submit.prevent="confirmTotp">
        <p>{{ t('scan') }}</p>
        <img :src="enrollment.qr" alt="QR" width="180" height="180" />
        <p class="mut">{{ t('secretKey') }}: <code>{{ enrollment.secret }}</code></p>
        <label>{{ t('totp') }} <input v-model="totp.code" required inputmode="numeric" pattern="\d{6}" maxlength="6" /></label>
        <button class="p">{{ t('save') }}</button>
      </form>
    </section>
  </div>
  <button v-if="!session.status.desktop" @click="logout">{{ t('logout') }}</button>
</template>
