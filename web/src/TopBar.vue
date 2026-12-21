<script setup>
// Same on every page: the open application with a switcher (Ctrl/⌘+J), search for applications (company, job, person; key "/"), capture a job, new application.
import { ref, computed, nextTick, onMounted, onUnmounted, useTemplateRef, watch } from 'vue';
import { api, ui } from './api.js';
import { t, fmt, money } from './i18n.js';
import { modulesOn } from './settings.js';

const props = defineProps({ capture: { type: String, default: '' } }); // hash of the page that captures a job
const query = ref('');
const data = ref(null);
const open = ref(false);
const expanded = ref(false); // phone: the search field hides behind a magnifier
const root = useTemplateRef('root');
const input = useTemplateRef('input');

async function load() {
  open.value = true;
  try {
    const [apps, contacts] = await Promise.all([api('/applications'), api('/contacts')]);
    data.value = apps.map((a) => {
      const people = contacts.filter((c) => c.company_id === a.company_id).map((c) => c.name);
      return { ...a, people, text: [a.company_name, a.job_title, ...people].join(' ').toLowerCase() };
    });
  } catch { data.value = null; }
}
const hits = computed(() => {
  const words = query.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return words.length && data.value ? data.value.filter((a) => words.every((w) => a.text.includes(w))).slice(0, 8) : [];
});
const person = (a) => a.people.find((p) => query.value.trim() && p.toLowerCase().includes(query.value.trim().toLowerCase()));

function close() {
  open.value = false;
  expanded.value = false;
  query.value = '';
}
async function expand() {
  expanded.value = true;
  await nextTick();
  input.value.focus();
}
// ---------- the open application: context bar, switcher, pin
const CLOSED = ['accepted', 'rejected', 'discarded'];
// the stage an application is in by its status alone (the page itself knows better: it reports its own in ui.context)
const stageOf = (status) => (CLOSED.includes(status) || status === 'offer' ? 3 : status === 'interview' ? 2 : ['reply', 'sent'].includes(status) ? 1 : 0);
const hash = ref(location.hash);
const appId = computed(() => /^#\/application\/([^/?]+)/.exec(hash.value)?.[1] ?? '');
const info = ref(null); // the open application: { id, title, company, status, chips }
const pinned = ref(JSON.parse(sessionStorage.getItem('pinnedApp') ?? 'null'));
const hue = (name) => [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);

async function loadInfo() {
  const id = appId.value;
  if (!id) return;
  try {
    const a = await api(`/applications/${id}`);
    const [job, tasks, finds] = await Promise.all([
      a.job_id ? api(`/jobs/${a.job_id}`).catch(() => null) : null,
      api(`/tasks?application_id=${id}`).catch(() => []),
      api('/radar/finds?status=taken').catch(() => []), // module off: no salary, no fit
    ]);
    if (id !== appId.value) return;
    const find = finds.find((f) => f.application_id === id);
    const day = new Date().toLocaleDateString('sv');
    const date = tasks.filter((x) => x.kind === 'appointment' && !x.done && x.due_at?.slice(0, 10) >= day).map((x) => x.due_at).sort()[0];
    info.value = { id, title: a.job_title ?? '', company: a.company_name, status: a.status, place: [job?.location ?? find?.location, find?.remote && find.remote !== 'any' ? find.remote : ''].filter(Boolean).join(' · '),
      salary: find?.salary ?? '', score: find?.score ?? null, when: date ? `${t('appointment')} ${fmt(date)}` : a.follow_up_at ? `${t('followUp')} ${fmt(a.follow_up_at)}` : '' };
    // the pin and "recent" remember it
    sessionStorage.setItem('pinnedApp', JSON.stringify(pinned.value = { id, title: info.value.title, company: info.value.company }));
    localStorage.setItem('recentApps', JSON.stringify([id, ...JSON.parse(localStorage.getItem('recentApps') ?? '[]').filter((x) => x !== id)].slice(0, 5)));
  } catch { info.value = null; }
}
const stage = computed(() => (ui.context?.id === appId.value ? ui.context.stage : stageOf(info.value?.status)));
const chips = computed(() => !info.value ? [] : [
  t(`apSt${stage.value}`), info.value.place, money(info.value.salary), info.value.when,
  info.value.score !== null && `${t('fit')} ${info.value.score}`,
].filter(Boolean));
const unpin = () => { sessionStorage.removeItem('pinnedApp'); pinned.value = null; };

const switcher = useTemplateRef('switcher');
const filter = ref('');
const lists = ref(null);
async function openSwitcher() {
  filter.value = '';
  switcher.value.showPopover();
  await nextTick();
  switcher.value.querySelector('input').focus();
  try {
    const [apps, today] = await Promise.all([api('/applications'), api('/verwaltung/today').catch(() => ({ rows: [] }))]);
    const byId = Object.fromEntries(apps.map((a) => [a.id, a]));
    const entry = (a, right) => ({ id: a.id, title: a.job_title ?? '', company: a.company_name, right, text: `${a.company_name} ${a.job_title ?? ''}`.toLowerCase() });
    const needs = today.rows.flatMap((r) => r.items.filter((i) => byId[i.id]).map((i) => entry(byId[i.id], t(`row_${r.key}`))));
    const recent = JSON.parse(localStorage.getItem('recentApps') ?? '[]').filter((id) => byId[id]).map((id) => entry(byId[id], t(`apSt${stageOf(byId[id].status)}`)));
    const all = apps.filter((a) => !CLOSED.includes(a.status)).map((a) => entry(a, t(`apSt${stageOf(a.status)}`)));
    const seen = new Set();
    // each application once, in the first group that has it
    const once = (list) => list.filter((e) => !seen.has(e.id) && seen.add(e.id));
    lists.value = [['needsYou', once(needs)], ['recentApps', once(recent)], ['allActive', once(all)]];
  } catch { lists.value = []; }
}
const groups = computed(() => {
  const words = filter.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return (lists.value ?? []).map(([name, list]) => [name, list.filter((e) => words.every((w) => e.text.includes(w)))]).filter(([, list]) => list.length);
});
function switcherKey(event) {
  const links = [...switcher.value.querySelectorAll('a')];
  const input = switcher.value.querySelector('input');
  if (event.key === 'Enter' && event.target === input) return links[0]?.click();
  if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
  event.preventDefault();
  const i = links.indexOf(document.activeElement) + (event.key === 'ArrowDown' ? 1 : -1);
  (links[i] ?? (i < 0 ? input : links.at(-1))).focus();
}
const shortcut = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘J' : 'Strg+J';
function toggleSwitcher(event) {
  if (event.key.toLowerCase() !== 'j' || !(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
  event.preventDefault();
  if (switcher.value?.matches(':popover-open')) switcher.value.hidePopover();
  else openSwitcher();
}
const onHash = () => { hash.value = location.hash; };
watch(appId, () => { info.value = null; loadInfo(); }, { immediate: true });

function key(event) {
  if (event.key === 'Escape') {
    close();
    return input.value.blur();
  }
  const links = [...root.value.querySelectorAll('.hits a')];
  if (event.key === 'Enter' && event.target === input.value) return links[0]?.click();
  if (!['ArrowDown', 'ArrowUp'].includes(event.key) || !links.length) return;
  event.preventDefault();
  const i = links.indexOf(document.activeElement) + (event.key === 'ArrowDown' ? 1 : -1);
  (links[i] ?? (i < 0 ? input.value : links.at(-1))).focus();
}
function slash(event) {
  if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey || event.target.closest?.('input,textarea,select,[contenteditable],dialog')) return;
  event.preventDefault();
  expand();
}
onMounted(() => { addEventListener('keydown', slash); addEventListener('keydown', toggleSwitcher); addEventListener('hashchange', onHash); addEventListener('api:changed', loadInfo); });
onUnmounted(() => { removeEventListener('keydown', slash); removeEventListener('keydown', toggleSwitcher); removeEventListener('hashchange', onHash); removeEventListener('api:changed', loadInfo); });
</script>

<template>
  <header class="top noprint">
    <button v-if="appId && info" type="button" class="ctx" :aria-label="`${t('switchApplication')} (${shortcut})`" aria-haspopup="dialog" :title="`${t('switchApplication')} (${shortcut})`" @click="openSwitcher">
      <span class="logo" aria-hidden="true" :style="{ background: `hsl(${hue(info.company)} 50% 38%)` }">{{ info.company.slice(0, 1).toUpperCase() }}</span>
      <span class="name"><b>{{ info.title || info.company }}</b><span v-if="info.title" class="mut"> · {{ info.company }}</span></span>
      <span aria-hidden="true">▾</span>
      <span class="chips"><span v-for="c in chips" :key="c" class="tag chip">{{ c }}</span></span>
    </button>
    <span v-else-if="!appId && pinned" class="pin">
      <a :href="`#/application/${pinned.id}`">← {{ t('backTo') }} {{ [pinned.title, pinned.company].filter(Boolean).join(' · ') }}</a>
      <button type="button" :aria-label="t('closeIt')" @click="unpin">✕</button>
    </span>
    <button type="button" class="lupe" :aria-label="t('findApplications')" :aria-expanded="expanded" @click="expand">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 4a7 7 0 100 14 7 7 0 000-14M16 16l5 5" /></svg>
    </button>
    <div ref="root" class="find" :class="{ expanded }" role="search" @keydown="key" @focusout="root.contains($event.relatedTarget) || (open = false, query || (expanded = false))">
      <input ref="input" v-model="query" type="search" :placeholder="`${t('find')} (/)`" :aria-label="t('findApplications')" @focus="load" @input="open = true" />
      <!-- mousedown.prevent: Safari does not focus a clicked link, the list would close before the click -->
      <div v-if="open && query.trim()" class="hits" @mousedown.prevent>
        <a v-for="a in hits" :key="a.id" :href="`#/application/${a.id}`" @click="close">
          <b>{{ a.company_name }}</b><span class="mut">{{ [a.job_title, person(a)].filter(Boolean).join(' · ') }}</span>
        </a>
        <p v-if="!hits.length" class="mut" role="status">{{ t(data ? 'noHits' : 'loading') }}</p>
      </div>
    </div>
    <div ref="switcher" id="switcher" popover role="dialog" :aria-label="t('switchApplication')" @keydown="switcherKey">
      <input v-model="filter" type="search" :placeholder="`${t('find')} (${shortcut})`" :aria-label="t('switchApplication')" />
      <template v-for="[name, list] in groups" :key="name">
        <b>{{ t(name) }}</b>
        <a v-for="e in list" :key="e.id" :href="`#/application/${e.id}`" @click="switcher.hidePopover()">
          <span class="name"><b>{{ e.title || e.company }}</b><span v-if="e.title" class="mut"> · {{ e.company }}</span></span><span class="mut">{{ e.right }}</span>
        </a>
      </template>
      <p v-if="lists && !groups.length" class="mut" role="status">{{ t('noHits') }}</p>
      <p v-else-if="!lists" class="mut" role="status">{{ t('loading') }}</p>
    </div>
    <a v-if="props.capture" class="btn capture" :href="props.capture">{{ t('captureJob') }}</a>
    <button type="button" @click="ui.newApplication = true">＋ {{ t('newApplication') }}</button>
    <a v-if="modulesOn?.includes('browser')" class="globe" :class="{ on: hash.startsWith('#/browser') }" href="#/browser" :aria-current="hash.startsWith('#/browser') ? 'page' : undefined" :aria-label="t('browser')" :title="t('bwGlobe')">
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" /></svg>
    </a>
  </header>
</template>
