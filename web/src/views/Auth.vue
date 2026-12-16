<script setup>
import { reactive, ref } from 'vue';
import { api, session } from '../api.js';
import { t } from '../i18n.js';

const form = reactive({ code: '', password: '', totp: '' });
const enrollment = ref(null);
const error = ref('');

async function submit() {
  error.value = '';
  try {
    if (!session.status.setup_required) {
      await api('/auth/login', { method: 'POST', body: { password: form.password, totp: form.totp } });
    } else if (!enrollment.value) {
      enrollment.value = await api('/auth/setup', { method: 'POST', body: { code: form.code.trim(), password: form.password } });
      return;
    } else {
      await api('/auth/setup/confirm', { method: 'POST', body: { code: form.code.trim(), totp: form.totp } });
    }
    session.status = await api('/auth/status');
  } catch (e) {
    error.value = e.status === 429 ? t('locked') : e.status === 401 ? t('wrong') : e.message;
    form.totp = '';
  }
}
</script>

<template>
  <main class="auth">
    <form class="card" @submit.prevent="submit">
      <h1>Jobinator 3000</h1>
      <p class="mut">AI drafts it. You send it.</p>
      <template v-if="session.status.setup_required && !enrollment">
        <label>{{ t('setupCode') }} <input v-model="form.code" required autocomplete="off" /></label>
        <label>{{ t('password') }} <input v-model="form.password" type="password" required minlength="10" autocomplete="new-password" /></label>
      </template>
      <template v-else-if="enrollment">
        <p>{{ t('scan') }}</p>
        <img :src="enrollment.qr" alt="QR" width="180" height="180" />
        <p class="mut">{{ t('secretKey') }}: <code>{{ enrollment.secret }}</code></p>
      </template>
      <label v-else>{{ t('passwordOnly') }} <input v-model="form.password" type="password" required autocomplete="current-password" /></label>
      <label v-if="!session.status.setup_required || enrollment">{{ t('totp') }}
        <input v-model="form.totp" required inputmode="numeric" pattern="\d{6}" maxlength="6" autocomplete="one-time-code" />
      </label>
      <button class="p">{{ session.status.setup_required ? (enrollment ? t('setup') : t('next_')) : t('login') }}</button>
      <p role="alert">{{ error }}</p>
    </form>
  </main>
</template>
