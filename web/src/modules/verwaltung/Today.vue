<script setup>
import { ref, computed, onMounted } from 'vue';
import { api, ui } from '../../api.js';
import { openPane } from '../../pane.js';
import CheatSheet from '../gespraeche/CheatSheet.vue';
import { t, fmt, lang, eventText, plural, STATUS_GROUPS } from '../../i18n.js';

const props = defineProps({ gespraecheEnabled: Boolean });
const data = ref(null);
const error = ref('');
const load = async () => {
  error.value = '';
  try { data.value = await api('/verwaltung/today'); } catch (e) { error.value = e.text; }
};
onMounted(load);
const hour = new Date().getHours();
const greeting = hour < 11 ? 'morning' : hour < 18 ? 'afternoon' : 'evening';
const locale = computed(() => (lang.value === 'de' ? 'de-DE' : 'en-GB'));
const date = computed(() => new Date().toLocaleDateString(locale.value, { weekday: 'long', day: 'numeric', month: 'long' }));

const toApplication = (step) => (i) => (i.id ? `#/application/${i.id}${step}` : '#/calendar');
// icon path, target of the button and of each name. The rows come from the server already in "what next" order.
const ROWS = {
  finds: ['M12 12l6-6M12 3a9 9 0 109 9M12 7a5 5 0 105 5', () => '#/radar'],
  suggestions: ['M4 21V5l8-2v18M12 9h8v12M7 9h2M7 13h2M3 21h18', () => '#/targets'],
  ready: ['M3 11l18-8-8 18-2-8z', toApplication('/unterlagen')],
  drafts: ['M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6', toApplication('/unterlagen')],
  due: ['M12 3a9 9 0 100 18 9 9 0 000-18M12 7v5l3 2', toApplication('/stelle')],
  followup: ['M4 12a8 8 0 0114-5l2 2M20 4v5h-5M20 12a8 8 0 01-14 5l-2-2M4 20v-5h5', toApplication('')],
  mail: ['M3 6h18v12H3zM3 7l9 7 9-7', () => '#/inbox'],
  meetings: ['M4 5h16v11H9l-5 4zM8 9h8M8 12h5', toApplication('/termine')],
  review: ['M4 5h16v11H9l-5 4zM8 9h8M8 12h5', toApplication('/termine')],
};
const names = (r) => r.items.map((i) => i.name || '–').join(', ') + (r.count > r.items.length ? ` ${t('andMore').replace('{n}', r.count - r.items.length)}` : '');
const dayKey = (d) => d.toLocaleDateString('sv');
const when = (at) => { // "heute 10:00", "morgen 10:00", "Mi 23.12. 10:00"
  const d = new Date(at.length === 10 ? `${at}T00:00` : at);
  const diff = Math.round((new Date(dayKey(d)) - new Date(dayKey(new Date()))) / 86400000);
  const day = diff === 0 ? t('hs_today') : diff === 1 ? t('hs_tomorrow') : d.toLocaleDateString(locale.value, { weekday: 'short', day: 'numeric', month: 'numeric' });
  return `${day}${at.length > 10 ? ` ${at.slice(11, 16)}` : ''}`;
};
const first = computed(() => data.value?.rows[0]);
const hero = computed(() => {
  const r = first.value;
  if (!r) return null;
  const label = t(`row_${r.key}`);
  const i = r.items[0];
  const title = r.key === 'meetings' ? t('hs_h_meetings').replace('{when}', when(i.at)).replace('{name}', i.name)
    : r.key === 'review' && r.count === 1 ? t('hs_h_review').replace('{name}', i.name)
    : r.count === 1 ? t('hs_h_one').replace('{label}', label).replace('{name}', i.name || '–') : t('hs_h_many').replace('{n}', r.count).replace('{label}', label);
  return { r, title, sub: r.count === 1 && r.key !== 'meetings' ? '' : names(r) };
});
const heroGo = () => {
  const { r } = hero.value;
  if (r.key === 'meetings' && props.gespraecheEnabled) openPane(CheatSheet, { title: t('cheatSheet'), taskId: r.items[0].task_id });
  else location.hash = ROWS[r.key][1](r.items[0]);
};

// the next 7 days: appointments, tasks, follow-ups (the calendar's own route)
const week = ref(null);
onMounted(async () => {
  const from = new Date(), to = new Date();
  to.setDate(to.getDate() + 6);
  try { week.value = await api(`/verwaltung/calendar?from=${dayKey(from)}&to=${dayKey(to)}`); } catch { week.value = []; }
});
const days = computed(() => Array.from({ length: 7 }, (_, n) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  const key = dayKey(d);
  return { key, today: !n, label: d.toLocaleDateString(locale.value, { weekday: 'short', day: 'numeric' }),
    items: (week.value ?? []).filter((e) => e.date?.slice(0, 10) === key && !e.done) };
}));
const entryLink = (e) => (e.application_id ? `#/application/${e.application_id}${e.type === 'appointment' ? '/termine' : ''}` : '#/calendar');
const entryText = (e) => e.title || [e.company_name, t(e.type === 'followup' ? 'followUp' : e.type)].filter(Boolean).join(' · ');
const nextAppt = computed(() => (week.value ?? []).find((e) => e.type === 'appointment' && !e.done && e.date.replace(' ', 'T') >= new Date().toLocaleString('sv').replace(' ', 'T').slice(0, 16)));

const SETUP = { profile: '#/me', mail: '#/accounts' };
const setupHidden = ref(localStorage.getItem('jobinator.setupHidden') === '1');
const setupOpen = ref(true);
const hideSetup = () => { setupHidden.value = true; localStorage.setItem('jobinator.setupHidden', '1'); };
const setupLeft = computed(() => data.value.setup.filter((s) => !s.done).length);

const total = computed(() => data.value.by_status && Object.values(data.value.by_status).reduce((n, c) => n + c, 0));
const groups = computed(() => STATUS_GROUPS.map((g) => ({ ...g, count: g.statuses.reduce((n, s) => n + (data.value.by_status[s] ?? 0), 0) })));
</script>

<template>
  <div class="today">
    <div class="sphead">
      <div><h1>{{ t(greeting) }}</h1><p class="mut">{{ date }}</p></div>
      <button class="btn p" @click="ui.newApplication = true">{{ t('hs_createApp') }}</button>
    </div>
    <div v-if="error" class="card errc" role="alert">
      <h2>{{ t('hs_todayErr') }}</h2><p class="mut">{{ t('hs_todayErrP') }}</p>
      <button class="btn" @click="load">{{ t('hs_retry') }}</button>
    </div>
    <p v-else-if="!data" class="mut" role="status">{{ t('loading') }}</p>
    <template v-else>
      <section v-if="setupLeft && !setupHidden" class="card setup" :aria-label="t('hs_setupAll')">
        <div class="sh">
          <b>{{ t('hs_setup').replace('{n}', data.setup.length - setupLeft).replace('{m}', data.setup.length) }}</b>
          <button class="link" @click="setupOpen = !setupOpen">{{ setupOpen ? t('hs_collapse') : t('hs_expand') }}</button>
          <button class="link" @click="hideSetup">{{ t('hs_hide') }}</button>
        </div>
        <div class="bar" role="img" :aria-label="t('hs_setup').replace('{n}', data.setup.length - setupLeft).replace('{m}', data.setup.length)"><i :style="{ width: `${100 * (data.setup.length - setupLeft) / data.setup.length}%` }"></i></div>
        <template v-if="setupOpen">
          <div v-for="s in data.setup" :key="s.key" class="step" :class="{ done: s.done }">
            <span class="chk" aria-hidden="true">{{ s.done ? '✓' : '' }}</span>
            <span class="grow"><b>{{ t(`setup_${s.key}`) }}</b><br><span class="mut">{{ t(`hs_setup_${s.key}`) }}</span></span>
            <span v-if="s.done" class="mut">{{ t('stepDone') }}</span>
            <button v-else-if="s.key === 'first'" @click="ui.newApplication = true">{{ t('hs_createApp') }}</button>
            <a v-else class="btn" :href="SETUP[s.key]">{{ t('open') }}</a>
          </div>
        </template>
      </section>
      <div class="cols">
        <div class="main">
          <section v-if="hero" class="card hero">
            <span class="lab">{{ t('hs_next') }}</span>
            <h2>{{ hero.title }}</h2>
            <p v-if="hero.sub" class="mut">{{ hero.sub }}</p>
            <button class="btn dark" @click="heroGo">{{ t(`hs_b_${hero.r.key}`) }}</button>
          </section>
          <section v-else class="card alldone">
            <h2>{{ total ? t('hs_allDone') : t('hs_nothing') }}</h2>
            <p class="mut">{{ total ? t('hs_allDoneP') : t('hs_nothingP') }}<template v-if="nextAppt"> {{ t('hs_nextAppt').replace('{when}', when(nextAppt.date)).replace('{what}', entryText(nextAppt)) }}</template></p>
          </section>
          <section v-if="data.rows.length > 1" class="sec">
            <h3>{{ t('hs_then') }}</h3>
            <div class="card list">
              <div v-for="r in data.rows.slice(1)" :key="r.key" class="trow">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="ROWS[r.key][0]" /></svg>
                <span class="grow"><b>{{ t(`row_${r.key}`) }}</b> <span class="tag">{{ r.count }}</span><br>
                  <span class="mut"><template v-for="(i, n) in r.items" :key="n">{{ n ? ', ' : '' }}<a :href="ROWS[r.key][1](i)">{{ i.name || '–' }}</a></template><template v-if="r.count > r.items.length">{{ ` ${t('andMore').replace('{n}', r.count - r.items.length)}` }}</template></span>
                </span>
                <a class="btn" :href="ROWS[r.key][1](r.items[0])" :aria-label="`${t(`hs_b_${r.key}`)}: ${t(`row_${r.key}`)}`">{{ t(`hs_b_${r.key}`) }}</a>
              </div>
            </div>
          </section>
          <section class="sec">
            <h3>{{ t('hs_state') }}</h3>
            <div class="card counts">
              <a v-for="g in groups" :key="g.id" :href="`#/table/${g.id}`" :class="`g-${g.id}`"><b>{{ g.count }}</b>{{ t(g.label) }}</a>
            </div>
          </section>
          <section class="sec">
            <h3>{{ t('recent') }}</h3>
            <div class="card list">
              <p v-if="!data.recent.length" class="mut">{{ t('empty') }}</p>
              <div v-for="e in data.recent" :key="e.id" class="li">
                <b v-if="e.type === 'import'">{{ plural(e.imported_count, t('importedOne'), t('imported')) }}</b>
                <a v-else :href="`#/application/${e.application_id}`"><b>{{ e.company_name }}</b><br><span class="mut">{{ eventText(e) }}<template v-if="e.entries > 1"> · + {{ plural(e.entries - 1, t('moreEntry'), t('moreEntries')) }}</template></span></a>
                <span class="mut">{{ fmt(e.at) }}</span>
              </div>
            </div>
          </section>
        </div>
        <aside>
          <section class="sec">
            <h3>{{ t('week') }} <a class="mut" href="#/calendar">{{ t('fullCalendar') }}</a></h3>
            <div class="card week">
              <p v-if="week && !week.length" class="mut">{{ t('weekEmpty') }}</p>
              <template v-else>
                <div v-for="d in days" :key="d.key" class="day">
                  <b>{{ d.label }}<template v-if="d.today"><br><span class="mut">{{ t('hs_today') }}</span></template></b>
                  <div>
                    <span v-if="!d.items.length" class="mut">–</span>
                    <template v-for="(e, n) in d.items" :key="n">
                      <a :href="entryLink(e)" class="tag" :class="{ w: e.type === 'appointment' }">{{ e.date.length > 10 ? e.date.slice(11, 16) + ' ' : '' }}{{ entryText(e) }}</a>
                      <button v-if="e.type === 'appointment' && gespraecheEnabled" type="button" class="link" @click="openPane(CheatSheet, { title: t('cheatSheet'), taskId: e.id })">{{ t('cheatSheet') }}</button>
                    </template>
                  </div>
                </div>
              </template>
            </div>
          </section>
        </aside>
      </div>
    </template>
  </div>
</template>

<style scoped>
.sphead p { margin: 0 0 12px; }
.cols { display: grid; grid-template-columns: minmax(0, 1fr) 300px; gap: 24px; align-items: start; }
@media (max-width: 900px) { .cols { grid-template-columns: minmax(0, 1fr); } }
.card { margin-bottom: 12px; }
.sec { margin-top: 24px; border-top: 0; padding: 0; }
.sec h3 { margin-bottom: 8px; }
.sec h3 a { font-size: 13px; font-weight: 400; margin-left: .5rem; }
.hero { padding: 20px; }
.hero .lab { font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; color: var(--mut); }
.hero h2 { margin: 6px 0 4px; font-size: 22px; }
.hero p { margin: 0 0 12px; }
.hero .btn { margin-top: 12px; }
.btn.dark { background: var(--fg); color: var(--bg); border-color: var(--fg); font-weight: 600; padding: .55rem 1rem; }
.alldone { text-align: center; padding: 28px 16px; }
.alldone h2 { margin: 0 0 4px; font-size: 18px; }
.step.done b { color: var(--mut); text-decoration: line-through; }
.errc { border-color: var(--err); }
.errc h2 { margin: 0 0 4px; font-size: 18px; }
.list { padding: 4px 14px; }
.list p { margin: 10px 0; }
.trow { display: flex; align-items: center; gap: 12px; padding: 10px 0; border-top: 1px solid var(--line); }
.trow:first-child { border-top: 0; }
.trow svg { width: 20px; height: 20px; flex: none; fill: none; stroke: var(--mut); stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
.grow { flex: 1; min-width: 0; }
.list .li:first-child { border-top: 0; }
.setup { margin-bottom: 24px; }
.setup .sh { display: flex; gap: 14px; align-items: center; margin-bottom: 8px; }
.setup .sh b { flex: 1; }
.bar { height: 6px; border-radius: 99px; background: var(--soft); overflow: hidden; margin-bottom: 4px; }
.bar i { display: block; height: 100%; background: var(--ok); }
.step { white-space: normal; color: inherit; display: flex; gap: 12px; align-items: center; padding: 8px 0; border-top: 1px solid var(--line); }
.chk { width: 20px; height: 20px; flex: none; border: 1.5px solid var(--mut); border-radius: 50%; display: grid; place-items: center; font-size: 12px; }
.step.done .chk { background: var(--ok); border-color: var(--ok); color: var(--card); }
.counts { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; }
@media (max-width: 700px) { .counts { grid-template-columns: 1fr 1fr; } }
.week .day { display: grid; grid-template-columns: 4.5em minmax(0, 1fr); gap: 8px; padding: 8px 0; border-top: 1px solid var(--line); }
.week .day > b { font-size: 13px; }
.week .day:first-child { border-top: 0; }
.week .day > div { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; }
.week .tag { white-space: normal; overflow-wrap: anywhere; }
.week p { margin: 0; }
</style>
