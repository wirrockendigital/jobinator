<script setup>
import { ref, onMounted, onUnmounted } from 'vue';
import { api } from '../../api.js';
import { t } from '../../i18n.js';

const props = defineProps({ sessionId: { type: String, required: true }, purpose: { type: String, default: 'jobs' } });
const emit = defineEmits(['close']);
const base = `/browser/sessions/${props.sessionId}`;
const KEYS = ['Enter', 'Tab', 'Backspace', 'Escape', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', 'Home', 'End'];
const view = ref({ mode: 'agent', message: '', log: [], found: [], url: '', title: '' });
const tick = ref(0); // the picture is loaded again with every tick
const gone = ref(false);
const hinting = ref(false), hint = ref('');
const message = ref('');
const img = ref(null);
let timer, busy = false, typed = '', typeTimer;

async function refresh() {
  if (busy || document.hidden || gone.value) return;
  busy = true;
  try { view.value = await api(base); tick.value++; }
  catch (e) { if (e.status === 404) gone.value = true; }
  finally { busy = false; }
}
onMounted(() => { refresh(); timer = setInterval(refresh, 700); });
onUnmounted(() => { // closing the pane ends the session: there is no way back to it
  clearInterval(timer);
  api(base, { method: 'DELETE' }).catch(() => {});
});

const send = (body) => api(`${base}/input`, { method: 'POST', body }).then(refresh).catch(() => {});
function click(event) {
  const r = img.value.getBoundingClientRect();
  send({ type: 'click', x: Math.round((event.clientX - r.left) * 1280 / r.width), y: Math.round((event.clientY - r.top) * 800 / r.height) });
}
const wheel = (event) => send({ type: 'scroll', dy: Math.max(-5000, Math.min(5000, Math.round(event.deltaY))) });
function flush() { const text = typed; typed = ''; if (text) send({ type: 'type', text }); }
function keydown(event) {
  if (event.ctrlKey || event.metaKey || event.altKey || (event.key === 'Tab' && event.shiftKey)) return; // Shift+Tab leaves the picture
  if (KEYS.includes(event.key)) { event.preventDefault(); flush(); send({ type: 'key', key: event.key }); } // preventDefault: Escape must not close the pane
  else if (event.key.length === 1) { event.preventDefault(); typed += event.key; clearTimeout(typeTimer); typeTimer = setTimeout(flush, 300); }
}

async function act(path, body, ok) {
  message.value = '';
  try { const r = await api(`${base}${path}`, { method: 'POST', body }); message.value = props.purpose === 'company' && path === '/take' ? t('agentFactsTaken').replace('{n}', r.added) : ok ?? ''; }
  catch (e) { message.value = e.message === 'radar_disabled' ? t('radar_disabled') : t('agentFailed'); }
  refresh();
}
const takeOver = () => send({ type: 'scroll', dy: 0 }); // scrolling by 0 stops the AI and changes nothing on the page
async function handBack() {
  await act('/agent', { hint: hint.value.trim() || undefined });
  hinting.value = false;
  hint.value = '';
}
async function close() { await api(base, { method: 'DELETE' }).catch(() => {}); emit('close'); }
</script>

<template>
  <div class="agent">
    <p class="state"><span class="tag" :class="{ w: ['waiting', 'error'].includes(view.mode) }">{{ t(`agentMode_${view.mode}`) }}</span> {{ view.message }}</p>
    <p class="mut url" :title="view.url">{{ view.title }} {{ view.url }}</p>
    <p v-if="gone" role="alert">{{ t('agentGone') }}</p>
    <img v-else ref="img" class="shot" tabindex="0" :src="`/api/v1${base}/frame?t=${tick}`" :alt="t('agentShot')"
      @click="click" @wheel.prevent="wheel" @keydown="keydown" />
    <p class="mut">{{ t('agentKeys') }}</p>
    <p v-if="message" role="status">{{ message }}</p>
    <div class="inline bar">
      <button v-if="view.mode === 'agent'" @click="takeOver">{{ t('agentTakeOver') }}</button>
      <button v-if="['human', 'waiting', 'done', 'error'].includes(view.mode)" :class="{ p: ['human', 'waiting'].includes(view.mode) && !hinting }" :aria-expanded="hinting" @click="hinting = !hinting">{{ t('agentHandBack') }}</button>
      <button @click="act('/take', {}, t('agentTaken'))">{{ t(purpose === 'company' ? 'agentTakeCompany' : 'agentTake') }}</button>
      <button @click="close">{{ t('agentClose') }}</button>
    </div>
    <form v-if="hinting" @submit.prevent="handBack">
      <label>{{ t('agentHint') }} <input v-model="hint" maxlength="500" /></label>
      <button class="p">{{ t('agentHandBack') }}</button>
    </form>
    <h3 v-if="purpose !== 'company'">{{ t('agentFound') }}</h3>
    <p v-if="purpose !== 'company' && !view.found.length" class="mut">{{ t('agentFoundNone') }}</p>
    <div v-for="f in purpose === 'company' ? [] : view.found" :key="f.url" class="li">
      <span><b>{{ f.title || f.url }}</b><br /><span class="mut">{{ f.note }}</span></span>
      <button @click="act('/take', { url: f.url }, t('agentTaken'))">{{ t('agentTake') }}</button>
    </div>
    <h3>{{ t('agentLog') }}</h3>
    <ul class="log"><li v-for="(entry, n) in [...view.log].reverse()" :key="n"><span class="mut">{{ entry.who === 'human' ? t('agentWho_human') : t('agentWho_agent') }}</span> {{ entry.text }}</li></ul>
  </div>
</template>

<style scoped>
.shot { display: block; width: 100%; height: auto; border: 1px solid var(--line); cursor: pointer; background: #fff; }
.shot:focus-visible { outline: 3px solid var(--acc); outline-offset: 2px; }
.url { overflow-wrap: anywhere; font-size: 12px; margin: 0 0 6px; }
.state { margin: 0 0 4px; }
.log { padding-left: 1rem; font-size: 13px; }
.bar { margin: 8px 0; }
@media (max-width: 700px) { .bar { position: sticky; bottom: 0; background: var(--card); padding: 8px 0; } }
</style>
