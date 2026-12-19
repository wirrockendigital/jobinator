<script setup>
import { onMounted, ref } from 'vue';

const props = defineProps({ arg: { type: String, default: '' } }); // 'add': the capture button of the top bar opens the link form
import { api } from '../../api.js';
import { t } from '../../i18n.js';
import ListState from '../../ListState.vue';
import AgentBrowser from '../browser/AgentBrowser.vue';
import { openPane } from '../../pane.js';

const status = ref('new');
const finds = ref(null);
const error = ref('');
const busy = ref(false);
const tabs = ['new', 'kept', 'dismissed']; // taken finds live on as applications
const reasons = ['skills', 'distance', 'salary', 'company', 'other'];
const asking = ref(null); // find id whose "away" waits for a reason
const adding = ref(props.arg === 'add');
const link = ref({ url: '', title: '', company_name: '' });
const agent = ref(null); // the form for the AI browser: what, where, and where to search (a portal recipe or an own address)
const stepstone = ref(false); // StepStone is switched on
const agentError = ref('');
async function openAgent() {
  const first = (await api('/radar/profiles').catch(() => [])).find((p) => p.active);
  stepstone.value = (await api('/browser/portals').catch(() => [])).some((p) => p.id === 'stepstone' && p.enabled);
  agent.value = { what: first?.keywords?.[0] ?? '', where: first?.locations?.[0] ?? '', url: '', via: stepstone.value ? 'stepstone' : 'url' };
}
async function startAgent() {
  agentError.value = '';
  const { what, where, url } = agent.value;
  try {
    const { id } = await api('/browser/sessions', { method: 'POST', body: { purpose: 'jobs', params: { what, where }, ...(agent.value.via === 'stepstone' ? { portal: 'stepstone' } : { start_url: url }) } });
    agent.value = null;
    openPane(AgentBrowser, { title: t('agentTitle'), wide: true, sessionId: id });
  } catch (e) { agentError.value = t({ browser_unavailable: 'agentUnavailable', portal_off: 'agentPortalOff', public_url_required: 'agentAddressBad' }[e.message] ?? 'agentFailed'); }
}

async function run(action, tab = status.value) {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    if (action) await action();
    finds.value = await api(`/radar/finds?status=${tab}`);
    status.value = tab;
  } catch (e) {
    error.value = e.text;
  } finally {
    busy.value = false;
  }
}
onMounted(() => run());

function change(id, next) {
  return run(() => api(`/radar/finds/${id}`, { method: 'PATCH', body: { status: next } }));
}

function dismiss(id, reason) {
  asking.value = null;
  return run(() => api(`/radar/finds/${id}`, { method: 'PATCH', body: { status: 'dismissed', dismiss_reason: reason } }));
}

async function take(id) {
  await run(async () => { const taken = await api(`/radar/finds/${id}/take`, { method: 'POST' }); location.hash = `#/application/${taken.application_id}/uebersicht`; });
}

function addLink() {
  const { url, title, company_name } = link.value;
  return run(async () => {
    await api('/radar/finds', { method: 'POST', body: { url, title: title || new URL(url).hostname, ...(company_name && { company_name }) } });
    link.value = { url: '', title: '', company_name: '' };
    close();
  }, 'new');
}

function close() { // #/radar/add opened it: leave that address too, so the capture button opens it again
  adding.value = false;
  if (props.arg === 'add') location.hash = '#/radar';
}

function saveCompany(find) {
  return run(() => api(`/radar/finds/${find.id}`, { method: 'PATCH', body: { company_name: find.companyDraft } }));
}

function safeLink(value) {
  try {
    const url = new URL(value);
    if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) return url.href;
  } catch { /* No usable link. */ }
}
</script>

<template>
  <div>
    <h1>{{ t('radarTitle') }}</h1>
    <form v-if="adding" class="card" @submit.prevent="addLink">
      <label>{{ t('radarLinkUrl') }} <input v-model.trim="link.url" type="url" required placeholder="https://example.org/jobs/1" /></label>
      <label>{{ t('radarLinkTitle') }} <input v-model.trim="link.title" maxlength="500" /></label>
      <label>{{ t('radarCompany') }} <input v-model.trim="link.company_name" maxlength="500" /></label>
      <p><button class="p" :disabled="busy">{{ t('radarLinkAdd') }}</button> <button type="button" @click="close">{{ t('cancel') }}</button></p>
    </form>
    <p v-if="!agent"><button @click="openAgent">{{ t('agentSearch') }}</button></p>
    <form v-else class="card" @submit.prevent="startAgent">
      <label>{{ t('agentWhat') }} <input v-model.trim="agent.what" required maxlength="100" /></label>
      <label>{{ t('agentWhere') }} <input v-model.trim="agent.where" maxlength="100" /></label>
      <label v-if="stepstone">{{ t('agentVia') }} <select v-model="agent.via"><option value="stepstone">StepStone</option><option value="url">{{ t('agentOwnUrl') }}</option></select></label>
      <p v-if="agent.via === 'stepstone'" class="mut">{{ t('agentFirstPage') }}</p>
      <label v-else>{{ t('agentUrl') }} <input v-model.trim="agent.url" type="url" required maxlength="2048" placeholder="https://example.org/karriere" /></label>
      <p v-if="agentError" role="alert">{{ agentError }}</p>
      <p><button class="p">{{ t('agentStart') }}</button> <button type="button" @click="agent = null">{{ t('cancel') }}</button></p>
    </form>
    <nav class="tabs" :aria-label="t('radarTitle')">
      <button v-for="tab in tabs" :key="tab" :class="{ on: status === tab }" :aria-pressed="status === tab"
        :disabled="busy" @click="run(null, tab)">{{ t(`radar_${tab}`) }}</button>
    </nav>
    <p v-if="error" role="alert">{{ error }}</p>
    <ListState :list="finds" :text="status === 'new' ? t('radarEmpty') : t('noFinds')" :failed="!!error">
      <p><a class="btn" href="#/me/person">{{ t('radarEmptyMe') }}</a> <a class="btn" href="#/sources">{{ t('radarEmptySources') }}</a></p>
    </ListState>
    <article v-for="(find, n) in finds" :key="find.id" class="card">
      <h3>{{ find.title }}</h3>
      <p v-if="find.company_name || find.location" class="mut">{{ [find.company_name, find.location].filter(Boolean).join(' · ') }}</p>
      <p v-if="find.score !== null || find.score_reason">
        <b v-if="find.score !== null">{{ find.score }} / 100</b>
        <span v-if="find.ko_hit" class="tag w">{{ t('radarKo') }}</span>
        {{ find.ko_hit || find.score_reason }}
      </p>
      <p><span v-for="s in new Set(find.sources.map((x) => x.source))" :key="s" class="tag">{{ t(`radarSource_${s}`) }}</span></p>
      <p v-if="find.dismiss_reason" class="mut">{{ t('dismissReason') }}: {{ t(`dismiss_${find.dismiss_reason}`) }}</p>
      <form v-if="!find.company_name && find.status !== 'taken'" @submit.prevent="saveCompany(find)">
        <label>{{ t('radarCompany') }} <input v-model.trim="find.companyDraft" required maxlength="500" /></label>
        <button :disabled="busy">{{ t('save') }}</button>
      </form>
      <div class="inline">
        <button v-if="find.score === null" :disabled="busy" @click="run(() => api(`/radar/finds/${find.id}/score`, { method: 'POST' }))">{{ t('radarRescore') }}</button>
        <a v-if="safeLink(find.url)" class="btn" :href="safeLink(find.url)" target="_blank" rel="noopener noreferrer">{{ t('radarLink') }}</a>
        <a v-if="find.application_id" class="btn" :href="`#/application/${find.application_id}`">{{ t('radarApplication') }}</a>
        <template v-if="find.status !== 'taken'">
          <button v-if="find.status !== 'kept'" :disabled="busy" @click="change(find.id, 'kept')">{{ t('radarKeep') }}</button>
          <button v-if="find.status !== 'dismissed'" :disabled="busy" :aria-expanded="asking === find.id" @click="asking = asking === find.id ? null : find.id">{{ t('radarDismiss') }}</button>
          <button :class="{ p: !n && !adding }" :disabled="busy || !find.company_name" @click="take(find.id)">{{ t('radarTake') }}</button>
          <span v-if="!find.company_name" class="mut">{{ t('radarCompanyRequired') }}</span>
        </template>
      </div>
      <div v-if="asking === find.id" class="inline why" role="group" :aria-label="t('dismissWhy')">
        <span class="mut">{{ t('dismissWhy') }}</span>
        <button v-for="r in reasons" :key="r" :disabled="busy" @click="dismiss(find.id, r)">{{ t(`dismiss_${r}`) }}</button>
      </div>
    </article>
  </div>
</template>

<style scoped>
article { margin-bottom: 12px; min-width: 0; overflow-wrap: anywhere; }
p { margin: 0 0 8px; }
.tag, p b { margin-right: .4rem; }
.inline { margin-bottom: 0; }
.why { margin-top: 8px; }
form.card { margin-bottom: 12px; }
form.card label { display: block; margin-bottom: 8px; }
</style>
