<script setup>
import { reactive, ref } from 'vue';
import { api, session } from '../api.js';
import { t } from '../i18n.js';
import SettingsPage from '../SettingsPage.vue';

const totp = reactive({ password: '', code: '' });
const enrollment = ref(null), message = ref(''), error = ref('');
async function run(action) {
  error.value = message.value = '';
  try { await action(); }
  catch (e) { error.value = e.status === 429 ? t('locked') : e.status === 401 ? t('wrong') : e.text; }
}
const enroll = () => run(async () => {
  enrollment.value = await api('/auth/totp/enroll', { method: 'POST', body: { password: totp.password } });
  totp.password = '';
});
const confirmTotp = () => run(async () => {
  await api('/auth/totp/confirm', { method: 'POST', body: { totp: totp.code } });
  enrollment.value = null;
  totp.code = '';
  message.value = t('set_totpDone');
});
async function logout() {
  await api('/auth/logout', { method: 'POST' });
  session.status = await api('/auth/status');
}
</script>

<template>
  <SettingsPage :title="t('set_security')" :lead="t('set_security_d')">
    <p v-if="error" role="alert" class="errm">{{ error }}</p>
    <p v-if="message" role="status">{{ message }}</p>
    <p v-if="session.status.desktop" class="mut">{{ t('set_secDesktop') }}</p>
    <template v-else>
      <div class="card form">
        <h3>{{ t('reenroll') }}</h3>
        <small class="mut">{{ t('set_totpHint') }}</small>
        <form v-if="!enrollment" @submit.prevent="enroll">
          <div class="field"><label for="tp-pw">{{ t('passwordOnly') }}</label><input id="tp-pw" v-model="totp.password" type="password" required autocomplete="current-password" /></div>
          <button>{{ t('set_totpStart') }}</button>
        </form>
        <form v-else @submit.prevent="confirmTotp">
          <p>{{ t('scan') }}</p>
          <img :src="enrollment.qr" alt="QR" width="160" height="160" />
          <p class="mut">{{ t('secretKey') }}: <code>{{ enrollment.secret }}</code></p>
          <div class="field"><label for="tp-code">{{ t('totp') }}</label><input id="tp-code" v-model="totp.code" class="w-s" required inputmode="numeric" pattern="\d{6}" maxlength="6" /></div>
          <button class="p">{{ t('set_totpConfirm') }}</button>
        </form>
      </div>
      <div class="card form">
        <h3>{{ t('logout') }}</h3>
        <small class="mut">{{ t('set_logoutHint') }}</small>
        <button @click="logout">{{ t('logout') }}</button>
      </div>
    </template>
  </SettingsPage>
</template>
