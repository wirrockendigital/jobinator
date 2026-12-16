<script setup>
import { reactive, ref, onMounted } from 'vue';
import { api, session } from '../api.js';
import { t, fmt, lang } from '../i18n.js';
import Ai from './Ai.vue';

const emit = defineEmits(['changed']);
const settings = reactive({ language: 'de', app_url: '' });
const modules = ref([]);
const keys = ref([]);
const keyName = ref('');
const newKey = ref('');
const totp = reactive({ password: '', code: '' });
const enrollment = ref(null);
const message = ref('');

async function load() {
  Object.assign(settings, await api('/settings'));
  [modules.value, keys.value] = await Promise.all([api('/modules'), api('/keys')]);
}
onMounted(load);

async function run(action) {
  message.value = '';
  try {
    await action();
    await load();
  } catch (e) {
    message.value = e.status === 429 ? t('locked') : e.status === 401 ? t('wrong') : e.message;
  }
}

const save = () => run(async () => {
  await api('/settings', { method: 'PATCH', body: { language: settings.language, app_url: settings.app_url.trim() } });
  lang.value = settings.language;
  message.value = t('saved');
});
const toggle = (m) => run(async () => {
  await api(`/modules/${m.id}`, { method: 'PUT', body: { enabled: !m.enabled } });
  emit('changed');
});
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
  <div class="row">
    <form class="card" @submit.prevent="save">
      <label>{{ t('language') }} <select v-model="settings.language"><option value="de">Deutsch</option><option value="en">English</option></select></label>
      <label>{{ t('appUrl') }} <input v-model="settings.app_url" type="url" placeholder="https://jobs.example.org" /></label>
      <button class="p">{{ t('save') }}</button>
    </form>
    <Ai />
    <section class="card">
      <h3>{{ t('modules') }}</h3>
      <label v-for="m in modules" :key="m.id" class="li check">{{ t(m.id) }} <input type="checkbox" :checked="m.enabled" @change="toggle(m)" /></label>
    </section>
    <section class="card">
      <h3>{{ t('apiKeys') }}</h3>
      <p v-if="newKey">{{ t('keyOnce') }}<br /><code>{{ newKey }}</code></p>
      <div v-for="k in keys" :key="k.id" class="li">
        <span><b>{{ k.name }}</b><br /><span class="mut">{{ k.prefix }}… <template v-if="k.last_used_at">· {{ t('lastUsed') }} {{ fmt(k.last_used_at) }}</template></span></span>
        <button :aria-label="`${t('revoke')}: ${k.name}`" @click="revoke(k)">{{ t('revoke') }}</button>
      </div>
      <form class="inline" @submit.prevent="createKey">
        <input v-model="keyName" required :aria-label="t('keyName')" :placeholder="t('keyName')" /> <button>{{ t('create') }}</button>
      </form>
    </section>
    <section class="card">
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
  <button @click="logout">{{ t('logout') }}</button>
</template>
