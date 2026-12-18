<script setup>
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, useTemplateRef, watch } from 'vue';
import { api, ui } from '../api.js';
import { t, fmt, errText, eventText, STATUSES } from '../i18n.js';
import { guard } from '../guard.js';
import { vReveal } from '../reveal.js';
import Segmented from '../Segmented.vue';
import StatusPill from '../StatusPill.vue';
import Studio from '../modules/studio/Studio.vue';
import MailTab from '../modules/postfach/MailTab.vue';
import Thread from '../modules/postfach/Thread.vue';
import LinksTab from '../modules/links/LinksTab.vue';
import MeetingTab from '../modules/gespraeche/MeetingTab.vue';
import Check from '../modules/recherche/Check.vue';

// Other pages link to these names: #/application/<id>/<step>
// (the old address .../mappe shows 'unterlagen': letter, CV and folder are one step)
const STEPS = ['stelle', 'unterlagen', 'senden', 'antwort', 'gespraech', 'ergebnis'];

const props = defineProps({ arg: String, step: String, studioEnabled: Boolean, postfachEnabled: Boolean, linksEnabled: Boolean, gespraecheEnabled: Boolean, rechercheEnabled: Boolean });
const app = ref(null);
const contacts = ref([]);
const company = ref(null);
const events = ref([]);
const tasks = ref([]);
const studio = ref(null);
const mails = ref([]);
const form = reactive({});
const note = ref('');
const task = reactive({ title: '', due_at: '', kind: 'task' });
const contact = reactive({ name: '', email: '', phone: '' });
const message = ref('');
const saved = ref(false);
const timeline = useTemplateRef('timeline');
const content = useTemplateRef('content');

let seen = {}; // the form as the server had it: what differs from it was typed and stays
async function load() {
  const a = await api(`/applications/${props.arg}`);
  const [people, todo, history, documents, thread, firm] = await Promise.all([
    api(`/contacts?company_id=${a.company_id}`),
    api(`/tasks?application_id=${a.id}`),
    api(`/events?application_id=${a.id}`),
    props.studioEnabled ? api(`/studio/applications/${a.id}`) : null,
    props.postfachEnabled ? api(`/postfach/applications/${a.id}/mails`) : [],
    props.rechercheEnabled ? api(`/companies/${a.company_id}`) : null,
  ]);
  company.value = firm;
  const next = {
    company: a.company_name, title: a.job_title ?? '', follow_up_at: a.follow_up_at ?? '',
    applied_at: a.applied_at ?? '', source: a.source ?? '', notes: a.notes ?? '',
  };
  for (const [key, value] of Object.entries(next)) if (form[key] === undefined || form[key] === seen[key]) form[key] = value;
  seen = next;
  app.value = a;
  contacts.value = people;
  tasks.value = todo;
  events.value = history.sort((x, y) => y.at.localeCompare(x.at));
  studio.value = documents;
  mails.value = thread;
}
// anything saved below (documents, mappe, mail) moves the timeline
let pending;
const changed = () => { clearTimeout(pending); pending = setTimeout(() => load().catch(() => {}), 100); };
// typed but unsaved text: asked when leaving the application, not when moving between its steps
const dirty = () => (Object.keys(seen).some((k) => form[k] !== seen[k]) || !!note.value || !!task.title || !!contact.name);
const leaving = () => location.hash.startsWith(`#/application/${props.arg}`) || !dirty() || confirm(t('leaveUnsaved'));
const onUnload = (event) => dirty() && event.preventDefault();
onMounted(() => {
  guard.checks.add(leaving);
  addEventListener('beforeunload', onUnload);
  addEventListener('api:changed', changed);
  load().catch((e) => { message.value = e.status === 404 ? t('notFound') : e.text ?? errText(e.message); });
});
onUnmounted(() => { guard.checks.delete(leaving); removeEventListener('beforeunload', onUnload); removeEventListener('api:changed', changed); clearTimeout(pending); });

// ---------- where the application stands
const sentOrLater = computed(() => STATUSES.indexOf(app.value.status) >= STATUSES.indexOf('sent') && app.value.status !== 'discarded');
// done when the letter and the CV exist and no placeholder is open
const documents = computed(() => ['anschreiben', 'lebenslauf'].every((type) => {
  const doc = studio.value?.documents.find((d) => d.doc_type === type)?.current;
  return doc && !doc.missing.length;
}));
// the step is done when the newest folder is final and has no open fields
const mappe = computed(() => { const m = studio.value?.mappen[0]; return Boolean(m?.final && !m.missing.length); }); // the newest folder counts, as on the Studio page
const appointments = computed(() => tasks.value.filter((x) => x.kind === 'appointment'));
const today = new Date().toLocaleDateString('sv');
const upcoming = computed(() => appointments.value.some((x) => !x.done && x.due_at?.slice(0, 10) >= today));
const closed = computed(() => ['accepted', 'rejected', 'discarded'].includes(app.value.status));

const next = computed(() => {
  const a = app.value;
  const to = (label, step, extra) => ({ label, step, ...extra });
  if (closed.value) return to('n_closed', 'ergebnis');
  if (a.status === 'offer') return to('n_offer', 'ergebnis');
  if (upcoming.value) return to('n_prepare', 'gespraech');
  if (a.status === 'interview') return appointments.value.length ? to('n_outcome', 'ergebnis') : to('n_appointment', 'stelle', { appointment: true });
  if (a.status === 'reply') return to('n_appointment', 'stelle', { appointment: true });
  if (a.status === 'sent') {
    const late = new Date(); late.setDate(late.getDate() - 14);
    if (a.follow_up_at ? a.follow_up_at <= today : a.applied_at <= late.toLocaleDateString('sv')) return to('n_followUp', props.postfachEnabled ? 'senden' : 'stelle');
    return a.follow_up_at
      ? to('n_wait', 'antwort', { text: t('n_waitText').replace('{date}', fmt(a.follow_up_at)) })
      : to('n_setFollowUp', 'stelle', { focus: 'follow_up_at' });
  }
  if (a.status === 'ready') return to('n_send', 'senden');
  if (props.studioEnabled && !documents.value) return to('n_draft', 'unterlagen');
  if (props.studioEnabled && !mappe.value) return to(studio.value?.mappen.length ? 'n_final' : 'n_mappe', 'unterlagen', { focus: studio.value?.mappen.length ? 'final' : 'mappe' });
  return props.studioEnabled || props.postfachEnabled ? to('n_send', 'senden') : to('n_job', 'stelle');
});
const current = computed(() => {
  const status = app.value.status;
  if (closed.value || status === 'offer') return 'ergebnis';
  if (status === 'interview' || upcoming.value) return 'gespraech';
  if (status === 'reply' || status === 'sent') return 'antwort';
  if (status === 'ready') return 'senden';
  if (props.studioEnabled) return mappe.value ? 'senden' : 'unterlagen';
  return status === 'new' ? 'stelle' : 'senden';
});
const shown = computed(() => (props.step === 'mappe' ? 'unterlagen' : STEPS.includes(props.step) ? props.step : app.value && current.value));
const state = computed(() => {
  const status = app.value.status;
  const sent = sentOrLater.value || !!app.value.applied_at;
  const done = {
    stelle: true,
    unterlagen: mappe.value || sent,
    senden: sent,
    antwort: ['reply', 'interview', 'offer', 'accepted'].includes(status) || mails.value.some((m) => m.direction === 'in'),
    gespraech: ['offer', 'accepted'].includes(status) || appointments.value.some((x) => x.done || x.due_at?.slice(0, 10) < today),
    ergebnis: closed.value,
  };
  return Object.fromEntries(STEPS.map((s) => [s, s === current.value && !closed.value ? 'now' : done[s] ? 'done' : 'open']));
});
const STATE_WORD = { done: 'done', now: 'now', open: 'todoStep' };

// the header's context bar shows where this application stands
watch(() => app.value && current.value, (step) => { if (step) ui.context = { id: app.value.id, step }; });
onUnmounted(() => { ui.context = null; });

// on a phone the timeline scrolls sideways: keep the shown step in view
watch([shown, app], async () => {
  await nextTick();
  const el = timeline.value?.querySelector('[aria-current]')?.parentElement;
  if (el) timeline.value.scrollLeft = el.offsetLeft - timeline.value.offsetLeft - (timeline.value.clientWidth - el.offsetWidth) / 2;
}, { flush: 'post' });

async function go() {
  const { step, focus, appointment } = next.value;
  if (appointment) task.kind = 'appointment';
  if (shown.value !== step) location.hash = `#/application/${props.arg}/${step}`;
  // the address change arrives as an event: wait until the page shows the step
  for (let i = 0; i < 20 && shown.value !== step; i++) await new Promise((resolve) => setTimeout(resolve, 25));
  await nextTick();
  if (shown.value !== step) return; // unsaved work kept us here
  const field = content.value?.querySelector(`[data-focus="${appointment ? 'task' : focus ?? step}"]`);
  field?.focus();
  if (document.activeElement !== field) content.value?.scrollIntoView({ behavior: 'smooth' });
}

// ---------- changes
let timer;
async function run(action, confirmed = true) {
  message.value = '';
  saved.value = false;
  try {
    await action();
    await load();
    saved.value = confirmed;
    clearTimeout(timer);
    timer = setTimeout(() => { saved.value = false; }, 2500);
  } catch (e) {
    message.value = e.text ?? errText(e.message);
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
  const body = { job_id: jobId, follow_up_at: form.follow_up_at || null, source: form.source || null, notes: form.notes || null };
  // only when edited, so switching to "sent" can fill the date in
  if (form.applied_at !== (a.applied_at ?? '')) body.applied_at = form.applied_at || null;
  await api(`/applications/${a.id}`, { method: 'PATCH', body });
});
const setStatus = (status) => run(() => api(`/applications/${props.arg}`, { method: 'PATCH', body: { status } }));
const addNote = () => run(async () => {
  await api('/events', { method: 'POST', body: { application_id: props.arg, text: note.value } });
  note.value = '';
});
const addTask = () => run(async () => {
  await api('/tasks', { method: 'POST', body: { ...task, due_at: task.due_at || null, application_id: props.arg } });
  Object.assign(task, { title: '', due_at: '' });
});
const toggle = (x) => run(() => api(`/tasks/${x.id}`, { method: 'PATCH', body: { done: !x.done } }));
const removeTask = (x) => confirm(t('confirmDeleteNamed').replace('{name}', x.title))
  && run(() => api(`/tasks/${x.id}`, { method: 'DELETE' }), false);
const addContact = () => run(async () => {
  await api('/contacts', { method: 'POST', body: { company_id: app.value.company_id, name: contact.name, email: contact.email || null, phone: contact.phone || null } });
  Object.assign(contact, { name: '', email: '', phone: '' });
});
const removeContact = (c) => confirm(t('confirmDeleteNamed').replace('{name}', c.name))
  && run(() => api(`/contacts/${c.id}`, { method: 'DELETE' }), false);
async function remove() {
  if (!confirm(t('confirmDelete'))) return;
  try {
    guard.checks.delete(leaving);
    removeEventListener('api:changed', changed);
    await api(`/applications/${props.arg}`, { method: 'DELETE' });
    location.hash = '#/pipeline';
  } catch (e) {
    message.value = e.text;
    guard.checks.add(leaving);
    addEventListener('api:changed', changed);
  }
}
</script>

<template>
  <p v-reveal role="alert">{{ message }}</p>
  <template v-if="app">
    <h1>{{ app.company_name }}<template v-if="app.job_title"> · {{ app.job_title }}</template></h1>
    <p class="inline">
      <StatusPill :status="app.status" :name="app.company_name" :next="false" @change="setStatus" />
      <span v-if="contacts.length" class="mut">{{ [contacts[0].name, contacts[0].email].filter(Boolean).join(' · ') }}</span>
      <span v-if="app.follow_up_at" class="tag w">{{ t('followUp') }} {{ fmt(app.follow_up_at) }}</span>
      <span role="status" class="tag" v-show="saved">✓ {{ t('saved') }}</span>
    </p>

    <nav :aria-label="t('steps')">
      <ol ref="timeline" class="timeline">
        <li v-for="(s, i) in STEPS" :key="s" :class="state[s]">
          <a :href="`#/application/${app.id}/${s}`" :aria-current="s === shown ? 'step' : undefined" :aria-label="`${t(`s_${s}`)}: ${t(STATE_WORD[state[s]])}`">
            <span aria-hidden="true">{{ state[s] === 'done' ? '✓' : i + 1 }}</span>{{ t(`s_${s}`) }}
          </a>
        </li>
      </ol>
    </nav>

    <section class="card next">
      <span><b>{{ t('nextUp') }}</b><span v-if="next.text" class="mut"> · {{ next.text }}</span></span>
      <button type="button" class="p" @click="go">{{ t(next.label) }}</button>
    </section>

    <div ref="content">
      <div v-if="shown === 'stelle'" class="row">
        <form class="card" @submit.prevent="save">
          <h3>{{ t('application') }}</h3>
          <label>{{ t('company') }} <input v-model="form.company" required /></label>
          <label>{{ t('job') }} <input v-model="form.title" :required="!!app.job_id" /></label>
          <label>{{ t('followUp') }} <input v-model="form.follow_up_at" type="date" data-focus="follow_up_at" /></label>
          <label>{{ t('appliedAt') }} <input v-model="form.applied_at" type="date" /></label>
          <label>{{ t('source') }} <input v-model="form.source" /></label>
          <label>{{ t('notes') }} <textarea v-model="form.notes" rows="6"></textarea></label>
          <p class="actions"><button>{{ t('save') }}</button> <button type="button" @click="remove">{{ t('delete') }}</button></p>
        </form>
        <div class="stack">
          <section class="card">
            <h3>{{ t('tasks') }}</h3>
            <div v-for="x in tasks" :key="x.id" class="li">
              <label class="check"><input type="checkbox" :checked="x.done" @change="toggle(x)" /> {{ x.title }}</label>
              <span><span class="mut">{{ t(x.kind) }} {{ fmt(x.due_at) }}</span> <button :aria-label="`${t('delete')}: ${x.title}`" @click="removeTask(x)">×</button></span>
            </div>
            <form class="inline" @submit.prevent="addTask">
              <Segmented v-model="task.kind" bare :label="t('kind')" :options="['task', 'appointment'].map((value) => ({ value, label: t(value) }))" />
              <input v-model="task.title" required :aria-label="t('title')" :placeholder="t('title')" data-focus="task" />
              <input v-model="task.due_at" type="datetime-local" :aria-label="t('date')" :required="task.kind === 'appointment'" />
              <button :disabled="task.kind === 'appointment' && !task.due_at" :title="task.kind === 'appointment' && !task.due_at ? t('appointmentNeedsDate') : undefined">{{ t('add') }}</button>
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
        <Check v-if="rechercheEnabled && company" :application="app" :company="company" />
      </div>

      <template v-else-if="shown === 'unterlagen'">
        <Studio v-if="studioEnabled" :arg="app.id" embedded />
        <p v-else class="card">{{ errText('module_disabled') }}</p>
      </template>
      <template v-else-if="shown === 'senden'">
        <MailTab v-if="postfachEnabled" :application-id="app.id" />
        <p v-else class="card">{{ errText('module_disabled') }}</p>
      </template>
      <template v-else-if="shown === 'antwort'">
        <Thread v-if="postfachEnabled" :application-id="app.id" />
        <LinksTab v-if="linksEnabled" :application-id="app.id" />
        <p v-if="!postfachEnabled && !linksEnabled" class="card">{{ errText('module_disabled') }}</p>
      </template>
      <template v-else-if="shown === 'gespraech'">
        <MeetingTab v-if="gespraecheEnabled" :application-id="app.id" />
        <p v-else class="card">{{ errText('module_disabled') }}</p>
      </template>
      <form v-else class="card" @submit.prevent="save">
        <h3>{{ t('outcome') }}</h3>
        <Segmented :model-value="app.status" bare :label="t('outcome')" :options="['offer', 'accepted', 'rejected'].map((value) => ({ value, label: t(value) }))" @change="setStatus" />
        <label>{{ t('notes') }} <textarea v-model="form.notes" rows="6"></textarea></label>
        <p class="actions"><button>{{ t('save') }}</button></p>
      </form>
    </div>

    <details class="card history">
      <summary><b>{{ t('history') }}</b> <span class="mut">{{ events.length }}</span></summary>
      <form class="inline" @submit.prevent="addNote"><input v-model="note" required :aria-label="t('note')" :placeholder="t('note')" /><button>{{ t('add') }}</button></form>
      <div v-for="e in events" :key="e.id" class="li"><span>{{ eventText(e) }}</span><span class="mut">{{ fmt(e.at) }}</span></div>
    </details>
  </template>
</template>
