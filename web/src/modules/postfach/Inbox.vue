<script setup>
import { onMounted, reactive, ref } from 'vue';
import { api } from '../../api.js';
import { fmt, t } from '../../i18n.js';

const mails = ref(null);
const applications = ref([]);
const selected = reactive({});
const busy = ref(false);
const error = ref('');
const message = ref('');
const load = async () => { mails.value = await api('/postfach/unassigned'); };
onMounted(async () => {
  try {
    [mails.value, applications.value] = await Promise.all([api('/postfach/unassigned'), api('/applications')]);
  } catch {
    error.value = t('mailLoadFailed');
  }
});

async function run(action, failure) {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  message.value = '';
  try {
    message.value = await action();
    await load();
  } catch {
    error.value = t(failure);
  } finally {
    busy.value = false;
  }
}

const fetchNow = () => run(async () => {
  const { fetched, assigned } = await api('/postfach/fetch', { method: 'POST' });
  return `${fetched} ${t('mailFetched')}, ${assigned} ${t('mailAssignedCount')}`;
}, 'mailFetchFailed');

const assign = (id) => run(async () => {
  await api(`/postfach/mails/${id}/assign`, { method: 'POST', body: { application_id: selected[id] } });
  delete selected[id];
  return t('mailAssigned');
}, 'mailAssignFailed');

function pick(event) {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  run(async () => {
    const mail = await api('/postfach/import-eml', { method: 'POST', body: file, type: 'message/rfc822' });
    return t(mail.application_id ? 'mailAssigned' : 'mailEmlSaved');
  }, 'mailImportFailed');
}
</script>

<template>
  <div>
    <h1>{{ t('inbox') }}</h1>
    <section class="card">
      <div class="inline">
        <button class="p" :disabled="busy" @click="fetchNow">{{ t('mailFetchNow') }}</button>
        <label>{{ t('mailImport') }} <input type="file" accept=".eml,message/rfc822" :disabled="busy" @change="pick" /></label>
      </div>
      <p v-if="error" role="alert">{{ error }}</p>
      <p v-if="message" role="status">{{ message }}</p>
      <p v-if="mails?.length === 0" class="mut">{{ t('empty') }}</p>
      <article v-for="mail in mails" :key="mail.id" class="mail">
        <details>
          <summary>
            <b>{{ mail.subject || t('mailNoSubject') }}</b>
            <span class="mut">{{ [mail.from, fmt(mail.date)].filter(Boolean).join(' · ') }}</span>
          </summary>
          <p v-if="mail.text" class="body">{{ mail.text }}</p>
        </details>
        <form class="inline" @submit.prevent="assign(mail.id)">
          <select v-model="selected[mail.id]" required :aria-label="t('application')" :disabled="busy">
            <option :value="undefined" disabled>{{ t('mailPickApplication') }}</option>
            <option v-for="app in applications" :key="app.id" :value="app.id">
              {{ [app.company_name, app.job_title, t(app.status)].filter(Boolean).join(' · ') }}
            </option>
          </select>
          <button :disabled="busy || !selected[mail.id]">{{ t('mailAssign') }}</button>
        </form>
      </article>
    </section>
  </div>
</template>

<style scoped>
.mail { border-top: 1px solid var(--line); padding: 8px 0 0; overflow-wrap: anywhere; }
summary { cursor: pointer; }
summary b { margin-right: .55rem; }
.body { white-space: pre-wrap; }
</style>
