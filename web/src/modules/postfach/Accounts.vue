<script setup>
import { onMounted, ref } from 'vue';
import { api } from '../../api.js';
import { t } from '../../i18n.js';

defineOptions({ inheritAttrs: false });

const path = '/postfach/accounts';
const empty = () => ({
  address: '', display_name: '', username: '', password: '',
  smtp_host: '', smtp_port: 587, imap_host: '', imap_port: 993, read_folder: 'INBOX', sent_folder: '',
});
const accounts = ref([]);
const editing = ref(null);
const form = ref(empty());
const busy = ref(false);
const error = ref('');
const message = ref('');

const load = async () => { accounts.value = await api(path); };
onMounted(() => load().catch(() => { error.value = 'mailAccountsLoadFailed'; }));

function edit(account) {
  editing.value = account ?? null;
  form.value = empty();
  if (account) {
    for (const key of Object.keys(form.value)) form.value[key] = account[key] ?? form.value[key];
  }
}

async function run(action, fallback) {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  message.value = '';
  try {
    await action();
  } catch (e) {
    error.value = t(e.message) === e.message ? fallback : e.message;
  } finally {
    busy.value = false;
  }
}

function preset(event) {
  const input = event.currentTarget.form.elements.address;
  if (!input.reportValidity()) return;
  return run(async () => {
    Object.assign(form.value, await api(`${path}/preset?address=${encodeURIComponent(form.value.address)}`));
    form.value.username ||= form.value.address;
  }, 'mailPresetFailed');
}

const save = () => run(async () => {
  const body = { ...form.value, username: form.value.username || form.value.address };
  const id = editing.value?.id;
  const account = await api(id ? `${path}/${id}` : path, { method: id ? 'PATCH' : 'POST', body });
  edit(account);
  message.value = 'saved';
  await load();
}, 'saveFailed');

const testMail = (account) => run(async () => {
  try {
    await api(`${path}/${account.id}/test`, { method: 'POST' });
    message.value = 'mailTestSent';
  } finally {
    await load();
  }
}, 'smtp_failed');

function remove(account) {
  if (!confirm(t('mailRemoveConfirm'))) return;
  return run(async () => {
    await api(`${path}/${account.id}`, { method: 'DELETE' });
    if (editing.value?.id === account.id) edit();
    await load();
  }, 'mailRemoveFailed');
}
</script>

<template>
  <h1>{{ t('accounts') }}</h1>
  <p class="mut">{{ t('mailAccountHint') }}</p>
  <div class="row grid">
    <section v-if="accounts.length" class="card">
      <h3>{{ t('mailSavedAccounts') }}</h3>
      <div v-for="account in accounts" :key="account.id" class="new">
        <b>{{ account.address }}</b>
        <p v-if="account.last_error" role="alert">{{ t(account.last_error) }}</p>
        <div class="inline">
          <button :disabled="busy" @click="edit(account)">{{ t('edit') }}</button>
          <button :disabled="busy || !account.has_password" @click="testMail(account)">{{ t('mailTest') }}</button>
          <button :disabled="busy" @click="remove(account)">{{ t('remove') }}</button>
        </div>
      </div>
    </section>
    <form class="card" @submit.prevent="save">
      <h3>{{ t(editing ? 'mailEditAccount' : 'mailNewAccount') }}</h3>
      <label>{{ t('email') }} <input v-model.trim="form.address" name="address" type="email" required maxlength="254" /></label>
      <button type="button" class="new" :disabled="busy" @click="preset">{{ t('mailLoadPreset') }}</button>
      <label>{{ t('mailDisplayName') }} <input v-model.trim="form.display_name" maxlength="200" /></label>
      <label>{{ t('mailUsername') }} <input v-model.trim="form.username" maxlength="500" autocomplete="off" /></label>
      <label>{{ t('passwordOnly') }} <input v-model="form.password" type="password" maxlength="4096" autocomplete="new-password" />
        <small v-if="editing?.has_password" class="mut">{{ t('mailKeepPassword') }}</small>
      </label>
      <div class="inline">
        <label>{{ t('mailSmtpHost') }} <input v-model.trim="form.smtp_host" required maxlength="253" /></label>
        <label>{{ t('mailPort') }} <input v-model.number="form.smtp_port" type="number" class="w8" min="1" max="65535" required /></label>
      </div>
      <div class="inline">
        <label>{{ t('mailImapHost') }} <input v-model.trim="form.imap_host" required maxlength="253" /></label>
        <label>{{ t('mailPort') }} <input v-model.number="form.imap_port" type="number" class="w8" min="1" max="65535" required /></label>
      </div>
      <label>{{ t('mailReadFolder') }} <input v-model.trim="form.read_folder" required maxlength="500" /></label>
      <label>{{ t('mailSentFolder') }} <input v-model.trim="form.sent_folder" :placeholder="t('mailSentFolderAuto')" maxlength="500" /></label>
      <div class="inline">
        <button class="p" :disabled="busy">{{ t('save') }}</button>
        <button v-if="editing" type="button" :disabled="busy" @click="edit()">{{ t('mailNewAccount') }}</button>
      </div>
      <p v-if="error" role="alert">{{ t(error) }}</p>
      <p v-if="message" role="status">{{ t(message) }}</p>
    </form>
  </div>
</template>
