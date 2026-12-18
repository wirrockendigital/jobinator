<script setup>
import { onMounted, onUnmounted, reactive, ref } from 'vue';
import { api } from '../../api.js';
import { t } from '../../i18n.js';
import Segmented from '../../Segmented.vue';

// "#/bookmark/?u=…&t=…": the fallback if the page cut the connection between the windows
const props = defineProps({ arg: { type: String, default: '' } });
const query = new URLSearchParams(props.arg);
const form = reactive({ title: query.get('t') ?? '', company_name: '', location: '', remote: '', salary: '', posted_at: '', description: '', url: query.get('u') ?? '' });
const radar = ref(true);
const ready = ref(false);
const received = ref(false);
const busy = ref(false);
const done = ref(false);
const error = ref('');
let timer;

const text = (value, max) => (typeof value === 'string' ? value.slice(0, max) : '');
const stop = () => { removeEventListener('message', receive); clearTimeout(timer); };
async function receive(event) {
  const data = event.data;
  if (!window.opener || event.source !== window.opener || !data || typeof data !== 'object') return;
  stop(); // exactly one message
  const jobPostings = (Array.isArray(data.jobPostings) ? data.jobPostings : []).filter((v) => v && typeof v === 'object').slice(0, 20);
  const page = { url: text(data.url, 4096), title: text(data.title, 500), text: text(data.text, 20000), jobPostings };
  form.description = page.text; // kept if the server cannot read the job data
  try {
    Object.assign(form, await api('/browser/parse', { method: 'POST', body: page }), { url: page.url });
    received.value = true;
  } catch { error.value = t('bookmarkParseFailed'); }
  ready.value = true;
}
onMounted(async () => {
  radar.value = (await api('/modules')).some((m) => m.id === 'radar' && m.enabled);
  if (!radar.value || !window.opener) { ready.value = true; return; }
  addEventListener('message', receive);
  // after this the form is the person's: a late message must not overwrite what they typed
  timer = setTimeout(() => { stop(); ready.value = true; }, 3000);
  window.opener.postMessage('jobinator-ready', '*'); // the signal only, never data
});
onUnmounted(stop);

async function take() {
  busy.value = true; error.value = '';
  try {
    await api('/radar/finds', { method: 'POST', body: Object.fromEntries(Object.entries(form).filter(([, v]) => v.trim())) });
    done.value = true;
  } catch { error.value = t('bookmarkTakeFailed'); }
  finally { busy.value = false; }
}
</script>

<template>
  <div>
    <h1>{{ t('bookmarkTitle') }}</h1>
    <section class="card">
      <p v-if="!radar" role="alert">{{ t('bookmarkRadarDisabled') }}</p>
      <p v-else-if="!ready" role="status">{{ t('bookmarkWaiting') }}</p>
      <p v-else-if="done" role="status">{{ t('browserTaken') }} · <a href="#/radar"><u>{{ t('radar') }}</u></a></p>
      <form v-else @submit.prevent="take">
        <p v-if="!received" role="status">{{ t('bookmarkFallback') }}</p>
        <p class="mut">{{ t('bookmarkCheck') }}</p>
        <label>{{ t('browserTitle') }} <input v-model="form.title" required pattern=".*\S.*" maxlength="500" /></label>
        <label>{{ t('browserCompany') }} <input v-model="form.company_name" maxlength="500" /></label>
        <label>{{ t('browserLocation') }} <input v-model="form.location" maxlength="500" /></label>
        <Segmented v-model="form.remote" :label="t('browserRemote')" :options="[{ value: '', label: t('browserUnspecified') }, { value: 'onsite', label: t('browserOnsite') }, { value: 'hybrid', label: 'Hybrid' }, { value: 'remote', label: 'Remote' }]" />
        <label>{{ t('bookmarkSalary') }} <input v-model="form.salary" maxlength="500" /></label>
        <label>{{ t('bookmarkDate') }} <input v-model="form.posted_at" maxlength="50" /></label>
        <label>{{ t('browserDescription') }} <textarea v-model="form.description" maxlength="20000" rows="12" /></label>
        <label>{{ t('browserAddress') }} <input v-model="form.url" type="url" /></label>
        <p v-if="error" role="alert">{{ error }}</p>
        <button class="p" :disabled="busy">{{ t('bookmarkTake') }}</button>
      </form>
    </section>
  </div>
</template>
