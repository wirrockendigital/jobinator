<script setup>
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, useTemplateRef, watch } from 'vue';
import { api, ui } from '../api.js';
import { t, fmt, errText, eventText, STATUSES } from '../i18n.js';
import { guard } from '../guard.js';
import { vReveal } from '../reveal.js';
import Segmented from '../Segmented.vue';
import StatusPill from '../StatusPill.vue';
import Studio from '../modules/studio/Studio.vue';
import Compose from '../modules/postfach/Compose.vue';
import Thread from '../modules/postfach/Thread.vue';
import LinksTab from '../modules/links/LinksTab.vue';
import MeetingTab from '../modules/gespraeche/MeetingTab.vue';
import Check from '../modules/recherche/Check.vue';

// Other pages link to these names: #/application/<id>/<tab>; the old step names still arrive
const TABS = ['uebersicht', 'unterlagen', 'mails', 'termine', 'notizen'];
const OLD = { stelle: 'uebersicht', ergebnis: 'uebersicht', mappe: 'unterlagen', senden: 'unterlagen', antwort: 'mails', gespraech: 'termine' };

const props = defineProps({ arg: String, step: String, studioEnabled: Boolean, postfachEnabled: Boolean, linksEnabled: Boolean, gespraecheEnabled: Boolean, rechercheEnabled: Boolean });
const app = ref(null);
const contacts = ref([]);
const company = ref(null);
const events = ref([]);
const tasks = ref([]);
const studio = ref(null);
const profiles = ref([]);
const library = ref([]);
const templates = ref([]);
const lead = ref([]); // names of the stations and projects the job profile puts first
const job = ref(null);
const find = ref(null); // the radar find this application came from: salary
const editing = ref(false);
const mails = ref([]);
const form = reactive({});
const note = ref('');
const task = reactive({ title: '', due_at: '', kind: 'task' });
const contact = reactive({ name: '', email: '', phone: '' });
const message = ref('');
const saved = ref(false);
const content = useTemplateRef('content');

let seen = {}; // the form as the server had it: what differs from it was typed and stays
async function load() {
  const a = await api(`/applications/${props.arg}`);
  const none = () => [];
  const [people, todo, history, documents, thread, firm, plist, jobRow, finds] = await Promise.all([
    api(`/contacts?company_id=${a.company_id}`),
    api(`/tasks?application_id=${a.id}`),
    api(`/events?application_id=${a.id}`),
    props.studioEnabled ? api(`/studio/applications/${a.id}`) : null,
    props.postfachEnabled ? api(`/postfach/applications/${a.id}/mails`) : [],
    props.rechercheEnabled ? api(`/companies/${a.company_id}`) : null,
    api('/radar/profiles').catch(none), // module off: no job profiles
    a.job_id ? api(`/jobs/${a.job_id}`).catch(() => null) : null,
    api('/radar/finds?status=taken').catch(none),
  ]);
  const profile = plist.find((p) => p.id === a.job_profile_id);
  [library.value, templates.value] = profile && props.studioEnabled ? await Promise.all([api('/studio/attachments'), api('/studio/templates')]) : [[], []];
  lead.value = profile?.cv_focus?.length ? await Promise.all([api('/stimme/stations').catch(none), api('/stimme/projects').catch(none)]).then(([st, pr]) => profile.cv_focus
    .map((id) => st.find((x) => x.id === id) ?? pr.find((x) => x.id === id)).filter((x) => x && !x.hidden && !st.find((s) => s.id === x.station_id)?.hidden).map((x) => x.title ?? [x.role, x.company].filter(Boolean).join(' · '))) : [];
  profiles.value = plist;
  job.value = jobRow;
  find.value = finds.find((f) => f.application_id === a.id) ?? null;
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
  const to = (label, tab, extra) => ({ label, tab, ...extra });
  if (closed.value) return to('n_closed', 'notizen', { focus: 'note' });
  if (a.status === 'offer') return to('n_offer', 'uebersicht');
  if (upcoming.value) return to('n_prepare', 'termine');
  if (a.status === 'interview') return appointments.value.length ? to('n_outcome', 'uebersicht') : to('n_appointment', 'termine', { appointment: true });
  if (a.status === 'reply') return to('n_appointment', 'termine', { appointment: true });
  if (a.status === 'sent') {
    const late = new Date(); late.setDate(late.getDate() - 14);
    if (a.follow_up_at ? a.follow_up_at <= today : a.applied_at <= late.toLocaleDateString('sv')) return to('n_followUp', props.postfachEnabled ? 'unterlagen' : 'uebersicht');
    return a.follow_up_at
      ? to('n_wait', 'mails', { text: t('n_waitText').replace('{date}', fmt(a.follow_up_at)) })
      : to('n_setFollowUp', 'uebersicht', { focus: 'follow_up_at' });
  }
  if (a.status === 'ready') return to('n_send', 'unterlagen');
  if (props.studioEnabled && !documents.value) return to('n_draft', 'unterlagen');
  if (props.studioEnabled && !mappe.value) return to(studio.value?.mappen.length ? 'n_final' : 'n_mappe', 'unterlagen', { focus: studio.value?.mappen.length ? 'final' : 'mappe' });
  return props.studioEnabled || props.postfachEnabled ? to('n_send', 'unterlagen') : to('n_job', 'uebersicht');
});
const shown = computed(() => (TABS.includes(props.step) ? props.step : OLD[props.step] ?? 'uebersicht'));
// 0 prepared, 1 sent, 2 interview, 3 decision
const stage = computed(() => {
  const a = app.value;
  return closed.value || a.status === 'offer' ? 3 : a.status === 'interview' || upcoming.value ? 2 : sentOrLater.value || a.applied_at ? 1 : 0;
});
const profile = computed(() => profiles.value.find((p) => p.id === app.value.job_profile_id));
const sampleList = computed(() => library.value.filter((a) => a.profiles?.includes(profile.value?.id)));
const template = computed(() => templates.value.find((x) => x.id === profile.value?.template_id));
const picked = computed(() => studio.value?.options.attachments ?? []);
const pickSample = (a) => run(() => api(`/studio/applications/${props.arg}/options`, { method: 'PUT',
  body: { attachments: picked.value.includes(a.id) ? picked.value.filter((x) => x !== a.id) : [...picked.value, a.id] } }));
const setProfile = (id) => run(() => api(`/applications/${props.arg}`, { method: 'PATCH', body: { job_profile_id: id || null } }));
const facts = computed(() => [
  [t('apPlace'), job.value?.location], [t('apSalary'), find.value?.salary], [t('followUp'), app.value.follow_up_at && fmt(app.value.follow_up_at)],
  [t('appliedAt'), app.value.applied_at && fmt(app.value.applied_at)], [t('source'), app.value.source], [t('apContact'), contacts.value[0]?.name],
].filter(([, v]) => v));
const counts = computed(() => ({ mails: mails.value.length, termine: tasks.value.filter((x) => !x.done).length }));

// the header's context bar shows where this application stands
watch(() => app.value && [shown.value, stage.value], (v) => { if (v) ui.context = { id: app.value.id, step: v[0], stage: v[1] }; });
onUnmounted(() => { ui.context = null; });

async function go() {
  const { tab, focus, appointment } = next.value;
  if (appointment) task.kind = 'appointment';
  if (focus === 'follow_up_at') editing.value = true;
  if (shown.value !== tab) location.hash = `#/application/${props.arg}/${tab}`;
  // the address change arrives as an event: wait until the page shows the tab
  for (let i = 0; i < 20 && shown.value !== tab; i++) await new Promise((resolve) => setTimeout(resolve, 25));
  await nextTick();
  if (shown.value !== tab) return; // unsaved work kept us here
  const field = content.value?.querySelector(`[data-focus="${appointment ? 'task' : focus ?? tab}"]`);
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
  editing.value = false;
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
    <p class="crumb"><a href="#/pipeline">{{ t('apBack') }}</a></p>
    <div class="head">
      <h1>{{ app.company_name }}<template v-if="app.job_title"> · {{ app.job_title }}</template></h1>
      <a v-if="profile" class="tag chip" :href="`#/jobprofile/${profile.id}`">{{ t('apProfile') }}: {{ profile.name }}</a>
      <select v-if="profiles.length" :key="profile?.id" class="pick" :aria-label="t(profile ? 'apChangeProfile' : 'apPickProfile')" @change="setProfile($event.target.value)">
        <option value="_" selected disabled>{{ t(profile ? 'apChangeProfile' : 'apPickProfile') }}</option>
        <option v-for="p in profiles.filter((x) => x.id !== profile?.id)" :key="p.id" :value="p.id">{{ p.name }}</option>
        <option v-if="profile" value="">{{ t('apNoProfile') }}</option>
      </select>
    </div>
    <p class="inline">
      <StatusPill :status="app.status" :name="app.company_name" :next="false" @change="setStatus" />
      <span v-if="contacts.length" class="mut">{{ [contacts[0].name, contacts[0].email].filter(Boolean).join(' · ') }}</span>
      <span v-if="app.follow_up_at" class="tag w">{{ t('followUp') }} {{ fmt(app.follow_up_at) }}</span>
      <span role="status" class="tag" v-show="saved">✓ {{ t('saved') }}</span>
    </p>

    <nav :aria-label="t('apTabs')" class="tabs2">
      <a v-for="x in TABS" :key="x" :href="`#/application/${app.id}/${x}`" :aria-current="x === shown ? 'page' : undefined">{{ t(`ap_${x}`) }}<span v-if="counts[x]" class="tag">{{ counts[x] }}</span></a>
    </nav>

    <div ref="content">
      <div v-if="shown === 'uebersicht'" class="row">
        <div class="stack">
          <section class="card">
            <h3>{{ t('apStand') }}</h3>
            <ol class="stages">
              <li v-for="(_, i) in 4" :key="i" :class="i < stage || closed ? 'done' : i === stage ? 'now' : 'open'" :aria-current="i === stage && !closed ? 'step' : undefined"><span aria-hidden="true">{{ i + 1 }}</span> {{ t(`apSt${i}`) }}</li>
            </ol>
            <div class="next">
              <span><b>{{ t('nextUp') }}: {{ t(next.label) }}</b><span v-if="next.text" class="mut"> · {{ next.text }}</span></span>
              <button type="button" class="p" @click="go">{{ t(next.label) }}</button>
            </div>
          </section>
          <section v-if="['interview', 'offer', 'accepted', 'rejected', 'discarded'].includes(app.status)" class="card">
            <h3>{{ t('outcome') }}</h3>
            <Segmented :model-value="app.status" bare :label="t('outcome')" :options="['offer', 'accepted', 'rejected'].map((value) => ({ value, label: t(value) }))" @change="setStatus" />
          </section>
          <section v-if="profile && studioEnabled" class="card">
            <h3>{{ t('apSamples') }}</h3>
            <p class="mut">{{ t('apSamplesFrom').replace('{name}', profile.name) }}</p>
            <p v-if="!sampleList.length" class="mut">{{ t('apNoSamples') }}</p>
            <div v-for="a in sampleList" :key="a.id" class="li">
              <label v-if="a.file_id" class="check"><input type="checkbox" :checked="picked.includes(a.id)" @change="pickSample(a)" /> <b>{{ a.title }}</b></label>
              <b v-else>{{ a.title }}</b>
              <span class="mut">{{ a.file_id ? [fmt(a.date), a.description].filter(Boolean).join(' · ') : t('apLinkSample') }}</span>
            </div>
          </section>
          <section v-if="profile && (template || lead.length || profile.message)" class="card">
            <h3>{{ t('apFromProfile') }}</h3>
            <div v-if="template" class="li"><span class="mut">{{ t('template') }}</span><span>{{ template.name }} <span class="tag">{{ t('apSuggestion') }}</span></span></div>
            <div v-if="lead.length" class="li"><span class="mut">{{ t('apCvFirst') }}</span><span>{{ lead.join(', ') }} <span class="tag">{{ t('apSuggestion') }}</span></span></div>
            <div v-if="profile.message" class="li"><span class="mut">{{ t('apMessage') }}</span><span>{{ profile.message }} <span class="tag">{{ t('apSuggestion') }}</span></span></div>
          </section>
        </div>
        <div class="stack">
          <form v-if="editing" class="card" @submit.prevent="save">
            <h3>{{ t('apTheJob') }}</h3>
            <label>{{ t('company') }} <input v-model="form.company" required /></label>
            <label>{{ t('job') }} <input v-model="form.title" :required="!!app.job_id" /></label>
            <label>{{ t('followUp') }} <input v-model="form.follow_up_at" type="date" data-focus="follow_up_at" /></label>
            <label>{{ t('appliedAt') }} <input v-model="form.applied_at" type="date" /></label>
            <label>{{ t('source') }} <input v-model="form.source" /></label>
            <p class="actions"><button>{{ t('save') }}</button> <button type="button" @click="editing = false">{{ t('cancel') }}</button> <button type="button" @click="remove">{{ t('delete') }}</button></p>
          </form>
          <section v-else class="card">
            <h3 class="inline">{{ t('apTheJob') }} <button type="button" class="grow-l" :aria-label="`${t('edit_')}: ${t('apTheJob')}`" @click="editing = true">✎</button></h3>
            <div class="li"><span class="mut">{{ t('company') }}</span><span>{{ app.company_name }}</span></div>
            <div v-for="[label, value] in facts" :key="label" class="li"><span class="mut">{{ label }}</span><span>{{ value }}</span></div>
          </section>
          <section class="card">
            <h3>{{ t('history') }}</h3>
            <div v-for="e in events.slice(0, 5)" :key="e.id" class="li"><span>{{ eventText(e) }}</span><span class="mut">{{ fmt(e.at) }}</span></div>
            <p v-if="events.length > 5"><a :href="`#/application/${app.id}/notizen`">{{ t('apAllHistory') }}</a></p>
          </section>
        </div>
        <Check v-if="rechercheEnabled && company" :application="app" :company="company" />
      </div>

      <template v-else-if="shown === 'unterlagen'">
        <template v-if="studioEnabled || postfachEnabled">
          <Studio v-if="studioEnabled" :arg="app.id" embedded />
          <section v-if="postfachEnabled" id="senden"><Compose :application-id="app.id" /></section>
        </template>
        <p v-else class="card">{{ errText('module_disabled') }}</p>
      </template>
      <template v-else-if="shown === 'mails'">
        <Thread v-if="postfachEnabled" :application-id="app.id" />
        <LinksTab v-if="linksEnabled" :application-id="app.id" />
        <p v-if="!postfachEnabled && !linksEnabled" class="card">{{ errText('module_disabled') }}</p>
      </template>
      <template v-else-if="shown === 'termine'">
        <MeetingTab v-if="gespraecheEnabled" :application-id="app.id" />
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
      </template>
      <div v-else class="row">
        <div class="stack">
          <form class="card" @submit.prevent="save">
            <h3>{{ t('notes') }}</h3>
            <textarea v-model="form.notes" rows="6" :aria-label="t('notes')"></textarea>
            <p class="actions"><button>{{ t('save') }}</button></p>
          </form>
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
        <section class="card">
          <h3>{{ t('history') }}</h3>
          <form class="inline" @submit.prevent="addNote"><input v-model="note" required :aria-label="t('note')" :placeholder="t('note')" data-focus="note" /><button>{{ t('apAddNote') }}</button></form>
          <div v-for="e in events" :key="e.id" class="li"><span>{{ eventText(e) }}</span><span class="mut">{{ fmt(e.at) }}</span></div>
        </section>
      </div>
    </div>
  </template>
</template>

<style scoped>
.crumb { margin: 0 0 4px; }
.head { display: flex; flex-wrap: wrap; gap: 8px 12px; align-items: center; }
.head h1 { margin: 0; }
.chip { text-decoration: none; }
.pick { width: auto; }
.tabs2 { display: flex; gap: 4px; overflow-x: auto; border-bottom: 1px solid var(--line); margin: 8px 0 12px; }
.tabs2 a { display: flex; align-items: center; gap: 6px; min-height: 44px; padding: 0 12px; white-space: nowrap; color: var(--mut); border-bottom: 2px solid transparent; margin-bottom: -1px; }
.tabs2 a[aria-current] { color: var(--fg); font-weight: 600; border-bottom-color: var(--fg); }
.stages { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; list-style: none; padding: 0; margin: 0 0 12px; }
.stages li { border-top: 3px solid var(--line); padding-top: 6px; color: var(--mut); font-size: 14px; }
.stages li span { display: inline-block; width: 20px; text-align: center; border: 1px solid var(--line); border-radius: 50%; font-size: 12px; }
.stages .done, .stages .now { border-top-color: var(--fg); color: var(--fg); }
.stages .now { font-weight: 600; }
.stages .now span { background: var(--fg); color: var(--card); }
.next { margin: 0; }
.grow-l { margin-left: auto; }
@media (max-width: 700px) { .stages { grid-template-columns: repeat(2, 1fr); } }
</style>
