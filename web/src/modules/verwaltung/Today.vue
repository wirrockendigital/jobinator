<script setup>
import { ref, computed, onMounted } from 'vue';
import { api, ui } from '../../api.js';
import { openPane } from '../../pane.js';
import CheatSheet from '../gespraeche/CheatSheet.vue';
import { t, fmt, lang, eventText, plural, STATUS_GROUPS } from '../../i18n.js';

defineProps({ gespraecheEnabled: Boolean });
const data = ref(null);
const error = ref('');
onMounted(async () => {
  try { data.value = await api('/verwaltung/today'); } catch (e) { error.value = e.text; }
});
const hour = new Date().getHours();
const greeting = hour < 11 ? 'morning' : hour < 18 ? 'afternoon' : 'evening';
const date = computed(() => new Date().toLocaleDateString(lang.value === 'de' ? 'de-DE' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long' }));

const toApplication = (step) => (i) => (i.id ? `#/application/${i.id}${step}` : '#/calendar');
// icon path, button, target of the button and of each name
const ROWS = {
  finds: ['M12 12l6-6M12 3a9 9 0 109 9M12 7a5 5 0 105 5', 'review', () => '#/radar'],
  suggestions: ['M4 21V5l8-2v18M12 9h8v12M7 9h2M7 13h2M3 21h18', 'review', () => '#/scout'],
  ready: ['M3 11l18-8-8 18-2-8z', 'mailSend', toApplication('/senden')],
  drafts: ['M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6', 'open', toApplication('/unterlagen')],
  due: ['M12 3a9 9 0 100 18 9 9 0 000-18M12 7v5l3 2', 'open', toApplication('/stelle')],
  followup: ['M4 12a8 8 0 0114-5l2 2M20 4v5h-5M20 12a8 8 0 01-14 5l-2-2M4 20v-5h5', 'open', toApplication('')],
  mail: ['M3 6h18v12H3zM3 7l9 7 9-7', 'mailAssign', () => '#/inbox'],
  meetings: ['M4 5h16v11H9l-5 4zM8 9h8M8 12h5', 'open', toApplication('/gespraech')],
};
// the next 7 days: appointments, tasks, follow-ups (the calendar's own route)
const week = ref(null);
const dayKey = (d) => d.toLocaleDateString('sv');
onMounted(async () => {
  const from = new Date(), to = new Date();
  to.setDate(to.getDate() + 6);
  try { week.value = await api(`/verwaltung/calendar?from=${dayKey(from)}&to=${dayKey(to)}`); } catch { week.value = []; }
});
const days = computed(() => Array.from({ length: 7 }, (_, n) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  const key = dayKey(d);
  return { key, label: d.toLocaleDateString(lang.value === 'de' ? 'de-DE' : 'en-GB', { weekday: 'short', day: 'numeric' }),
    items: (week.value ?? []).filter((e) => e.date?.slice(0, 10) === key && !e.done) };
}));
const entryLink = (e) => (e.application_id ? `#/application/${e.application_id}${e.type === 'appointment' ? '/gespraech' : ''}` : '#/calendar');
const entryText = (e) => e.title || [e.company_name, t(e.type === 'followup' ? 'followUp' : e.type)].filter(Boolean).join(' · ');
const SETUP = { profile: '#/me', mail: '#/accounts' };

const total = computed(() => data.value.rows.reduce((n, r) => n + r.count, 0));
const groups = computed(() => STATUS_GROUPS.map((g) => ({ ...g, count: g.statuses.reduce((n, s) => n + (data.value.by_status[s] ?? 0), 0) })));
</script>

<template>
  <h1>{{ t(greeting) }}</h1>
  <p class="mut">{{ date }}<template v-if="data && total"> · {{ total === 1 ? t('waitingOne') : t('waitingMany').replace('{n}', total) }}</template></p>
  <p v-if="error" role="alert">{{ error }}</p>
  <p v-else-if="!data" class="mut" role="status">{{ t('loading') }}</p>
  <template v-else>
  <section class="card week">
    <h3>{{ t('week') }} <a class="mut" href="#/calendar">{{ t('fullCalendar') }}</a></h3>
    <div class="days">
      <div v-for="d in days" :key="d.key">
        <b>{{ d.label }}</b>
        <template v-for="(e, n) in d.items" :key="n">
          <a :href="entryLink(e)" class="tag" :class="{ w: e.type === 'appointment' }">{{ e.date.length > 10 ? e.date.slice(11, 16) + ' ' : '' }}{{ entryText(e) }}</a>
          <button v-if="e.type === 'appointment' && gespraecheEnabled" type="button" @click="openPane(CheatSheet, { title: t('cheatSheet'), taskId: e.id })">{{ t('cheatSheet') }}</button>
        </template>
      </div>
    </div>
    <p v-if="week && !week.length" class="mut">{{ t('weekEmpty') }}</p>
  </section>
  <div class="row">
    <section class="card work">
      <p v-if="data.setup.some((s) => s.key === 'profile' && !s.done)"><a class="btn p" href="#/me">{{ t('startAtMe') }}</a></p>
      <h3>{{ t('todo') }}</h3>
      <div v-for="(r, n) in data.rows" :key="r.key" class="li">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="ROWS[r.key][0]" /></svg>
        <span><b>{{ t(`row_${r.key}`) }}</b> <a class="tag" :href="ROWS[r.key][2](r.items[0])" :aria-label="`${r.count} ${t(`row_${r.key}`)}`">{{ r.count }}</a><br>
          <span class="mut"><template v-for="(i, n) in r.items" :key="n">{{ n ? ', ' : '' }}<a :href="ROWS[r.key][2](i)">{{ i.name || '–' }}</a></template><template v-if="r.count > r.items.length"> {{ t('andMore').replace('{n}', r.count - r.items.length) }}</template></span>
        </span>
        <a class="btn" :class="{ p: !n && !data.setup.some((s) => s.key === 'profile' && !s.done) }" :href="ROWS[r.key][2](r.items[0])" :aria-label="`${t(ROWS[r.key][1])}: ${t(`row_${r.key}`)}`">{{ t(ROWS[r.key][1]) }}</a>
      </div>
      <template v-if="!data.rows.length">
        <template v-if="data.setup.some((s) => !s.done)">
          <p class="mut">{{ t('startList') }}</p>
          <div v-for="s in data.setup" :key="s.key" class="li">
            <span><span aria-hidden="true">{{ s.done ? '☑' : '☐' }}</span> {{ t(`setup_${s.key}`) }}</span>
            <span v-if="s.done" class="tag">{{ t('stepDone') }}</span>
            <button v-else-if="s.key === 'first'" @click="ui.newApplication = true">＋ {{ t('newApplication') }}</button>
            <a v-else class="btn" :href="SETUP[s.key]">{{ t('open') }}</a>
          </div>
        </template>
        <p v-else>✓ {{ t('allDone') }}</p>
      </template>
    </section>
    <div class="stack">
      <section class="card">
        <h3>{{ t('applications') }}</h3>
        <div class="counts">
          <a v-for="g in groups" :key="g.id" :href="`#/table/${g.id}`" :class="`g-${g.id}`"><b>{{ g.count }}</b>{{ t(g.label) }}</a>
        </div>
      </section>
      <section class="card">
        <h3>{{ t('recent') }}</h3>
        <p v-if="!data.recent.length" class="mut">{{ t('empty') }}</p>
        <div v-for="e in data.recent" :key="e.id" class="li">
          <b v-if="e.type === 'import'">{{ plural(e.imported_count, t('importedOne'), t('imported')) }}</b>
          <a v-else :href="`#/application/${e.application_id}`"><b>{{ e.company_name }}</b><br><span class="mut">{{ eventText(e) }}<template v-if="e.entries > 1"> · + {{ plural(e.entries - 1, t('moreEntry'), t('moreEntries')) }}</template></span></a>
          <span class="mut">{{ fmt(e.at) }}</span>
        </div>
      </section>
    </div>
  </div>
  </template>
</template>

<style scoped>
.week { margin-bottom: 12px; }
.week h3 a { font-size: 13px; font-weight: 400; margin-left: .5rem; }
.days { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 6px; }
.days b { display: block; font-size: 12px; color: var(--mut); }
.days .tag { display: block; white-space: normal; margin-top: 4px; overflow-wrap: anywhere; }
@media (max-width: 700px) { .days { grid-template-columns: 1fr; } .days > div { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; } .days b { width: 4.5em; } .days .tag { margin: 0; } }
</style>
