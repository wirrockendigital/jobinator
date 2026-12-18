<script setup>
// Same on every page: search for applications (company, job, person; key "/"), capture a job, new application.
import { ref, computed, nextTick, onMounted, onUnmounted, useTemplateRef } from 'vue';
import { api, ui } from './api.js';
import { t } from './i18n.js';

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
onMounted(() => addEventListener('keydown', slash));
onUnmounted(() => removeEventListener('keydown', slash));
</script>

<template>
  <header class="top noprint">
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
    <a v-if="props.capture" class="btn capture" :href="props.capture">{{ t('captureJob') }}</a>
    <button type="button" class="p" @click="ui.newApplication = true">＋ {{ t('newApplication') }}</button>
  </header>
</template>
