<script setup>
import { onMounted, reactive, ref } from 'vue';
import { api } from '../../api.js';
import { fmt, t } from '../../i18n.js';
import ListState from '../../ListState.vue';
import { likely } from './match.js';

const mails = ref(null);
const applications = ref([]);
const contacts = ref([]);
const companies = ref([]);
const accounts = ref(null);
const query = reactive({});
const busy = ref(false);
const error = ref('');
const message = ref('');
const importField = ref(null);
const load = async () => { mails.value = await api('/postfach/unassigned'); };
onMounted(async () => {
  try {
    [mails.value, applications.value, contacts.value, companies.value, accounts.value] = await Promise.all(
      ['/postfach/unassigned', '/applications', '/contacts', '/companies', '/postfach/accounts'].map((path) => api(path)));
  } catch (e) {
    error.value = e.text;
  }
});
// why fetching cannot work; '' once an account has a password
const blocked = () => (!accounts.value ? '' : !accounts.value.length ? 'mailNoAccountFetch' : accounts.value.some((a) => a.has_password) ? '' : 'mail_password_missing');

const suggestion = (mail) => likely(mail, applications.value, contacts.value, companies.value);
function hits(id) {
  const q = query[id]?.trim().toLowerCase();
  return q ? applications.value.filter((a) => `${a.company_name} ${a.job_title ?? ''}`.toLowerCase().includes(q)).slice(0, 6) : [];
}
const label = (a) => [a.job_title, t(a.status)].filter(Boolean).join(' · ');

async function run(action) {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  message.value = '';
  try {
    message.value = await action();
    await load();
  } catch (e) {
    error.value = e.text;
  } finally {
    busy.value = false;
  }
}

const fetchNow = () => run(async () => {
  const { fetched, assigned } = await api('/postfach/fetch', { method: 'POST' });
  return `${fetched} ${t('mailFetched')}, ${assigned} ${t('mailAssignedCount')}`;
});

const assign = (id, applicationId) => run(async () => {
  await api(`/postfach/mails/${id}/assign`, { method: 'POST', body: { application_id: applicationId } });
  delete query[id];
  return t('mailAssigned');
});

function pick(event) {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  run(async () => {
    const mail = await api('/postfach/import-eml', { method: 'POST', body: file, type: 'message/rfc822' });
    return t(mail.application_id ? 'mailAssigned' : 'mailEmlSaved');
  });
}
</script>

<template>
  <div>
    <h1>{{ t('inbox') }}</h1>
    <section class="card">
      <div class="actions-row">
        <button class="p" :disabled="busy || !!blocked()" @click="fetchNow">{{ t('mailFetchNow') }}</button>
        <button :disabled="busy" @click="importField.click()">{{ t('mailImport') }}</button>
        <input ref="importField" type="file" accept=".eml,message/rfc822" hidden @change="pick" />
      </div>
      <p class="mut">{{ t('emlHint') }}</p>
      <p v-if="blocked()" role="status">{{ t(blocked()) }} <a class="btn" href="#/accounts">{{ t('accounts') }}</a></p>
      <p v-if="error" role="alert">{{ error }}</p>
      <p v-if="message" role="status">{{ message }}</p>
      <ListState :list="mails" :text="t('noMails')" :failed="!!error">
        <button v-if="!blocked()" :disabled="busy" @click="fetchNow">{{ t('mailFetchNow') }}</button>
      </ListState>
      <article v-for="mail in mails" :key="mail.id" class="mail">
        <details>
          <summary>
            <b>{{ mail.subject || t('mailNoSubject') }}</b>
            <span class="mut">{{ [mail.from, fmt(mail.date)].filter(Boolean).join(' · ') }}</span>
          </summary>
          <p v-if="mail.text" class="body">{{ mail.text }}</p>
        </details>
        <template v-for="app in [suggestion(mail)]" :key="app?.id">
          <div v-if="app" class="match">
            <span><span class="mut">{{ t('mailSuggestion') }}</span><br /><b>{{ app.company_name }}</b> <span class="mut">{{ label(app) }}</span></span>
            <button class="p" :disabled="busy" :aria-label="`${t('mailAssign')}: ${app.company_name}`" @click="assign(mail.id, app.id)">{{ t('mailAssign') }}</button>
          </div>
        </template>
        <input v-model="query[mail.id]" type="search" class="search" :aria-label="t('mailSearchApplication')" :placeholder="t('mailSearchApplication')" />
        <div v-for="app in hits(mail.id)" :key="app.id" class="li">
          <span><b>{{ app.company_name }}</b> <span class="mut">{{ label(app) }}</span></span>
          <button :disabled="busy" :aria-label="`${t('mailAssign')}: ${app.company_name}`" @click="assign(mail.id, app.id)">{{ t('mailAssign') }}</button>
        </div>
        <p v-if="query[mail.id]?.trim() && !hits(mail.id).length" class="mut">{{ t('noHits') }}</p>
      </article>
    </section>
  </div>
</template>

<style scoped>
.mail { border-top: 1px solid var(--line); padding: 8px 0; overflow-wrap: anywhere; }
summary { cursor: pointer; }
summary b { margin-right: .55rem; }
.body { white-space: pre-wrap; }
.actions-row { display: flex; flex-wrap: wrap; gap: 8px; }
.match { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 8px; border: 1px solid var(--line); border-radius: 10px; padding: 8px 10px; margin: 8px 0; }
.search { width: min(420px, 100%); margin-top: 4px; }
</style>
