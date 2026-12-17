<script setup>
import { reactive, ref, onMounted, watch } from 'vue';
import { api } from '../api.js';
import { guard } from '../guard.js';
import { t, fmt, eventText, STATUSES } from '../i18n.js';
import Studio from '../modules/studio/Studio.vue';
import MailTab from '../modules/postfach/MailTab.vue';
import LinksTab from '../modules/links/LinksTab.vue';
import MeetingTab from '../modules/gespraeche/MeetingTab.vue';

const props = defineProps({ arg: String, studioEnabled: Boolean, postfachEnabled: Boolean, linksEnabled: Boolean, gespraecheEnabled: Boolean });
const app = ref(null);
const tab = ref('overview');
const contacts = ref([]);
const events = ref([]);
const tasks = ref([]);
const form = reactive({});
const note = ref('');
const task = reactive({ title: '', due_at: '', kind: 'task' });
const contact = reactive({ name: '', email: '', phone: '' });
const message = ref('');
const loadEvents = () => api(`/events?application_id=${props.arg}`)
  .then((list) => list.sort((x, y) => y.at.localeCompare(x.at)));

async function load() {
  app.value = await api(`/applications/${props.arg}`);
  const a = app.value;
  Object.assign(form, {
    company: a.company_name, title: a.job_title ?? '', status: a.status, follow_up_at: a.follow_up_at ?? '',
    applied_at: a.applied_at ?? '', source: a.source ?? '', notes: a.notes ?? '',
  });
  [contacts.value, events.value, tasks.value] = await Promise.all([
    api(`/contacts?company_id=${a.company_id}`),
    loadEvents(),
    api(`/tasks?application_id=${a.id}`),
  ]);
}
onMounted(() => load().catch(() => (message.value = t('notFound'))));
watch(tab, (name) => {
  if (name === 'history') loadEvents().then((list) => { events.value = list; }).catch((e) => { message.value = e.message; });
});

async function run(action) {
  message.value = '';
  try {
    await action?.();
    await load();
  } catch (e) {
    message.value = e.message;
  }
}

const save = () => run(async () => {
  const a = app.value;
  if (form.company !== a.company_name) await api(`/companies/${a.company_id}`, { method: 'PATCH', body: { name: form.company } });
  let jobId = a.job_id;
  if (form.title !== (a.job_title ?? '') && form.title) {
    if (jobId) await api(`/jobs/${jobId}`, { method: 'PATCH', body: { title: form.title } });
    else jobId = (await api('/jobs', { method: 'POST', body: { company_id: a.company_id, title: form.title } })).id;
  }
  const body = { job_id: jobId, status: form.status, follow_up_at: form.follow_up_at || null, source: form.source || null, notes: form.notes || null };
  // only when edited, so switching to "sent" can fill the date in
  if (form.applied_at !== (a.applied_at ?? '')) body.applied_at = form.applied_at || null;
  await api(`/applications/${a.id}`, { method: 'PATCH', body });
});
const addNote = () => run(async () => {
  await api('/events', { method: 'POST', body: { application_id: props.arg, text: note.value } });
  note.value = '';
});
const addTask = () => run(async () => {
  await api('/tasks', { method: 'POST', body: { ...task, due_at: task.due_at || null, application_id: props.arg } });
  Object.assign(task, { title: '', due_at: '' });
});
const toggle = (x) => run(() => api(`/tasks/${x.id}`, { method: 'PATCH', body: { done: !x.done } }));
const removeTask = (x) => run(() => api(`/tasks/${x.id}`, { method: 'DELETE' }));
const addContact = () => run(async () => {
  await api('/contacts', { method: 'POST', body: { company_id: app.value.company_id, name: contact.name, email: contact.email || null, phone: contact.phone || null } });
  Object.assign(contact, { name: '', email: '', phone: '' });
});
const removeContact = (c) => {
  if (confirm(t('confirmDelete'))) return run(() => api(`/contacts/${c.id}`, { method: 'DELETE' }));
};
async function remove() {
  if (!confirm(t('confirmDelete'))) return;
  await api(`/applications/${props.arg}`, { method: 'DELETE' });
  location.hash = '#/pipeline';
}
</script>

<template>
  <p role="alert">{{ message }}</p>
  <template v-if="app">
    <h1>{{ app.company_name }}<template v-if="app.job_title"> · {{ app.job_title }}</template> <span class="tag">{{ t(app.status) }}</span>
    </h1>
    <nav class="tabs"><button v-for="name in ['overview', ...(studioEnabled ? ['documents'] : []), ...(postfachEnabled ? ['mail'] : []), ...(linksEnabled ? ['links'] : []), ...(gespraecheEnabled ? ['meeting'] : []), 'history']" :key="name" :class="{ on: tab === name }" @click="name !== tab && guard.ok() && (tab = name)">{{ t(name) }}</button></nav>
    <Studio v-if="tab === 'documents'" :arg="app.id" embedded />
    <MailTab v-else-if="tab === 'mail'" :application-id="app.id" @sent="run()" />
    <LinksTab v-else-if="tab === 'links'" :application-id="app.id" />
    <MeetingTab v-else-if="tab === 'meeting'" :application-id="app.id" />
    <section v-else-if="tab === 'history'" class="card">
      <h3>{{ t('history') }}</h3>
      <form class="inline" @submit.prevent="addNote"><input v-model="note" required :aria-label="t('note')" :placeholder="t('note')" /><button>{{ t('add') }}</button></form>
      <div v-for="e in events" :key="e.id" class="li"><span>{{ eventText(e) }}</span><span class="mut">{{ fmt(e.at) }}</span></div>
    </section>
    <div v-else class="row">
      <form class="card" @submit.prevent="save">
        <h3>{{ t('application') }}</h3>
        <label>{{ t('company') }} <input v-model="form.company" required /></label>
        <label>{{ t('job') }} <input v-model="form.title" :required="!!app.job_id" /></label>
        <label>{{ t('status') }} <select v-model="form.status"><option v-for="s in STATUSES" :key="s" :value="s">{{ t(s) }}</option></select></label>
        <label>{{ t('followUp') }} <input v-model="form.follow_up_at" type="date" /></label>
        <label>{{ t('appliedAt') }} <input v-model="form.applied_at" type="date" /></label>
        <label>{{ t('source') }} <input v-model="form.source" /></label>
        <label>{{ t('notes') }} <textarea v-model="form.notes" rows="6"></textarea></label>
        <p class="actions"><button class="p">{{ t('save') }}</button> <button type="button" @click="remove">{{ t('delete') }}</button></p>
      </form>
      <div class="stack">
        <section class="card">
          <h3>{{ t('tasks') }}</h3>
          <div v-for="x in tasks" :key="x.id" class="li">
            <label class="check"><input type="checkbox" :checked="x.done" @change="toggle(x)" /> {{ x.title }}</label>
            <span><span class="mut">{{ t(x.kind) }} {{ fmt(x.due_at) }}</span> <button :aria-label="`${t('delete')}: ${x.title}`" @click="removeTask(x)">×</button></span>
          </div>
          <form class="inline" @submit.prevent="addTask">
            <input v-model="task.title" required :aria-label="t('title')" :placeholder="t('title')" />
            <select v-model="task.kind" :aria-label="t('task')"><option value="task">{{ t('task') }}</option><option value="appointment">{{ t('appointment') }}</option></select>
            <input v-model="task.due_at" type="datetime-local" :aria-label="t('date')" />
            <button>{{ t('add') }}</button>
          </form>
        </section>
        <section class="card">
          <h3>{{ t('contacts') }}</h3>
          <div v-for="c in contacts" :key="c.id" class="li"><b>{{ c.name }}</b><span><span class="mut">{{ [c.email, c.phone].filter(Boolean).join(' · ') }}</span> <button :aria-label="`${t('delete')}: ${c.name}`" @click="removeContact(c)">×</button></span></div>
          <form class="inline" @submit.prevent="addContact">
            <input v-model="contact.name" required :aria-label="t('name')" :placeholder="t('name')" />
            <input v-model="contact.email" type="email" :aria-label="t('email')" :placeholder="t('email')" />
            <input v-model="contact.phone" :aria-label="t('phone')" :placeholder="t('phone')" />
            <button>{{ t('add') }}</button>
          </form>
        </section>
      </div>
    </div>
  </template>
</template>
