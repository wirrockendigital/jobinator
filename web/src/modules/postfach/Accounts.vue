<script setup>
import { onMounted, ref } from 'vue';
import { api } from '../../api.js';
import { t, lang } from '../../i18n.js';
import SettingsPage from '../../SettingsPage.vue';
import ListState from '../../ListState.vue';
import Modal from '../../Modal.vue';
import RowMenu from '../../RowMenu.vue';

defineOptions({ inheritAttrs: false });

const path = '/postfach/accounts';
const empty = () => ({
  address: '', display_name: '', username: '', password: '',
  smtp_host: '', smtp_port: 587, imap_host: '', imap_port: 993, read_folder: 'INBOX', sent_folder: '',
});
const accounts = ref(null);
const dialog = ref(false), editing = ref(null), form = ref(empty());
const open = ref(false), help = ref(false); // server details; "what is an app password?"
const busy = ref(false), error = ref(''), message = ref('');
const errors = ref([]); // [{ text, field }]: on top of the dialog and at the field
let preset = null; // the servers looked up for the address, with found: false when only guessed
const fieldError = (field) => errors.value.find((e) => e.field === field)?.text;
const time = (iso) => new Date(iso).toLocaleTimeString(lang.value === 'de' ? 'de-DE' : 'en-GB', { hour: '2-digit', minute: '2-digit' });

const load = async () => { accounts.value = await api(path); };
onMounted(() => load().catch(() => { error.value = t('mailAccountsLoadFailed'); }));

function edit(account) {
  editing.value = account ?? null;
  form.value = empty();
  if (account) for (const key of Object.keys(form.value)) form.value[key] = account[key] ?? form.value[key];
  errors.value = [];
  preset = null;
  open.value = help.value = false;
  dialog.value = true;
}
const broken = (a) => a.last_error || !a.has_password;

async function save() {
  if (busy.value) return;
  const f = form.value;
  errors.value = [];
  if (!f.address.includes('@')) errors.value.push({ text: t('set_errAt'), field: 'mail-address' });
  if (!editing.value && !f.password) errors.value.push({ text: t('set_errPassword'), field: 'mail-password' });
  if (errors.value.length) return;
  busy.value = true;
  let created;
  try {
    // the servers are looked up unless the person typed them; those of an earlier lookup follow a corrected address
    if (preset && preset.address !== f.address && f.imap_host === preset.imap_host && f.smtp_host === preset.smtp_host) f.imap_host = f.smtp_host = '';
    if (!f.imap_host || !f.smtp_host) {
      preset = { ...await api(`${path}/preset?address=${encodeURIComponent(f.address)}`), address: f.address };
      const { imap_host, imap_port, smtp_host, smtp_port } = preset;
      Object.assign(f, { imap_host: f.imap_host || imap_host, imap_port: f.imap_host ? f.imap_port : imap_port, smtp_host: f.smtp_host || smtp_host, smtp_port: f.smtp_host ? f.smtp_port : smtp_port });
    }
    const id = editing.value?.id;
    const account = await api(id ? `${path}/${id}` : path, { method: id ? 'PATCH' : 'POST', body: { ...f, username: f.username || f.address, ...(!f.password && { password: undefined }) } });
    if (!id) created = account;
    await api('/postfach/fetch', { method: 'POST' }); // the first fetch shows whether the account works
    await load();
    if (accounts.value.find((a) => a.id === account.id)?.last_error) {
      // a known provider that does not let us in: the password; a guessed server: not found; a typed one: check it
      const looked = preset?.imap_host === f.imap_host;
      errors.value = [looked && preset.found ? { text: t('set_errLogin'), field: 'mail-password' } : { text: t(looked ? 'set_errNotFound' : 'set_errServer'), field: 'mail-imap' }];
      open.value ||= errors.value[0].field === 'mail-imap';
      if (created) { await api(`${path}/${created.id}`, { method: 'DELETE' }).catch(() => {}); await load(); }
      return;
    }
    dialog.value = false;
    message.value = t('set_mailConnected');
  } catch (e) {
    errors.value = [{ text: t(e.message) === e.message ? e.text : t(e.message) }];
    // a new account whose first fetch broke must not stay behind: the next click would add it a second time
    if (created) { await api(`${path}/${created.id}`, { method: 'DELETE' }).catch(() => {}); await load().catch(() => {}); }
  } finally {
    busy.value = false;
  }
}

async function run(action, fallback) {
  error.value = message.value = '';
  try { await action(); } catch (e) { error.value = t(e.message) === e.message ? fallback : t(e.message); }
}
const testMail = (account) => run(async () => {
  try { await api(`${path}/${account.id}/test`, { method: 'POST' }); message.value = t('mailTestSent'); }
  finally { await load(); }
}, t('smtp_failed'));
const remove = (account) => confirm(t('mailRemoveConfirm')) && run(async () => { await api(`${path}/${account.id}`, { method: 'DELETE' }); await load(); }, t('mailRemoveFailed'));
</script>

<template>
  <SettingsPage :title="t('set_accounts')" :lead="t('set_accounts_d')">
    <template v-if="accounts?.length" #action><button class="btn p" @click="edit()">{{ t('set_mailAdd') }}</button></template>
    <p v-if="error" role="alert" class="errm">{{ error }}</p>
    <p v-if="message" role="status" class="note">{{ message }}</p>
    <ListState :list="accounts" :title="t('set_mailEmptyTitle')" :text="t('set_mailEmpty')" :failed="!!error"><button class="p" @click="edit()">{{ t('set_mailAdd') }}</button></ListState>
    <div v-if="accounts?.length" class="card rows">
      <div v-for="a in accounts" :key="a.id" class="prow">
        <div class="pmain">
          <b>{{ a.address }}</b>
          <div class="sub2">
            <span v-if="broken(a)" class="wt">⚠ {{ t('set_disconnected') }}</span><span v-else class="okt">● {{ t('set_connected') }}</span>
            <span v-if="a.last_check_at" class="mut"> · {{ t('set_lastFetch') }} {{ time(a.last_check_at) }}</span>
          </div>
          <p v-if="a.last_error" class="errm">{{ t(a.last_error) }}</p>
        </div>
        <div class="ctl">
          <button v-if="broken(a)" @click="edit(a)">{{ t('set_reconnect') }}</button>
          <button v-else :disabled="!a.has_password" @click="testMail(a)">{{ t('mailTest') }}</button>
          <RowMenu><button @click="edit(a)">{{ t('edit') }}</button><button v-if="broken(a)" :disabled="!a.has_password" @click="testMail(a)">{{ t('mailTest') }}</button><button @click="remove(a)">{{ t('remove') }}</button></RowMenu>
        </div>
      </div>
    </div>
    <Modal v-if="dialog" :title="t(editing ? 'set_mailEdit' : 'set_mailAdd_title')" :lead="t('set_mailLead')" :ok="busy ? t('set_connecting') : t('set_connect')" :busy="busy" :errors="errors" @save="save" @close="dialog = false">
      <div class="field">
        <label for="mail-address">{{ t('set_emailAddress') }}</label>
        <p v-if="fieldError('mail-address')" class="errm">⚠ {{ fieldError('mail-address') }}</p>
        <input id="mail-address" v-model.trim="form.address" type="text" inputmode="email" autocomplete="off" maxlength="254" :class="{ err: fieldError('mail-address') }" />
      </div>
      <div class="field">
        <label for="mail-password">{{ t('set_appPassword') }}</label>
        <small class="mut"><a href="#" class="link" @click.prevent="help = !help">{{ t('set_appPwWhat') }}</a><template v-if="editing"> · {{ t('mailKeepPassword') }}</template></small>
        <p v-if="help" class="note">{{ t('set_appPwHelp') }}</p>
        <p v-if="fieldError('mail-password')" class="errm">⚠ {{ fieldError('mail-password') }}</p>
        <input id="mail-password" v-model="form.password" type="password" class="w-mid" autocomplete="new-password" maxlength="4096" :class="{ err: fieldError('mail-password') }" />
      </div>
      <details class="adv" :open="open" @toggle="open = $event.target.open">
        <summary>{{ t('set_serverOwn') }}</summary>
        <div class="srv">
          <div class="field"><label for="mail-imap">{{ t('set_imapHost') }}</label>
            <p v-if="fieldError('mail-imap')" class="errm">⚠ {{ fieldError('mail-imap') }}</p>
            <input id="mail-imap" v-model.trim="form.imap_host" maxlength="253" placeholder="imap.beispiel.de" :class="{ err: fieldError('mail-imap') }" /></div>
          <div class="field"><label for="mail-imap-port">{{ t('mailPort') }}</label><input id="mail-imap-port" v-model.number="form.imap_port" type="number" class="w-xs" min="1" max="65535" /></div>
        </div>
        <div class="srv">
          <div class="field"><label for="mail-smtp">{{ t('set_smtpHost') }}</label><input id="mail-smtp" v-model.trim="form.smtp_host" maxlength="253" placeholder="smtp.beispiel.de" /></div>
          <div class="field"><label for="mail-smtp-port">{{ t('mailPort') }}</label><input id="mail-smtp-port" v-model.number="form.smtp_port" type="number" class="w-xs" min="1" max="65535" /></div>
        </div>
        <div class="field"><label for="mail-user">{{ t('mailUsername') }} <span class="mut">{{ t('set_optional') }}</span></label><small class="mut">{{ t('set_userHint') }}</small><input id="mail-user" v-model.trim="form.username" autocomplete="off" maxlength="500" /></div>
        <div class="field"><label for="mail-name">{{ t('mailDisplayName') }} <span class="mut">{{ t('set_optional') }}</span></label><input id="mail-name" v-model.trim="form.display_name" maxlength="200" :placeholder="t('mailNameFromMe')" /></div>
        <div class="field"><label for="mail-read">{{ t('mailReadFolder') }}</label><input id="mail-read" v-model.trim="form.read_folder" class="w-mid" maxlength="500" /></div>
        <div class="field"><label for="mail-sent">{{ t('mailSentFolder') }} <span class="mut">{{ t('set_optional') }}</span></label><small class="mut">{{ t('mailSentFolderAuto') }}</small><input id="mail-sent" v-model.trim="form.sent_folder" class="w-mid" maxlength="500" /></div>
      </details>
    </Modal>
  </SettingsPage>
</template>
