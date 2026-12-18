<script setup>
import { ref, computed, watch, nextTick } from 'vue';
import { api } from '../../api.js';
import { t, fmt, lang } from '../../i18n.js';
import ListState from '../../ListState.vue';
import Segmented from '../../Segmented.vue';
import Picker from '../../Picker.vue';

const PER_DAY = 3;
const HOUR = 44; // px in the week view
const KIND = { appointment: 'g-talk', task: 'g-work', followup: 'k-follow' };
const label = (kind) => t(kind === 'followup' ? 'followUp' : kind);

// all dates are local YYYY-MM-DD strings
const iso = (d) => d.toLocaleDateString('sv');
const date = (day) => new Date(`${day}T00:00`);
const plus = (day, n) => { const d = date(day); d.setDate(d.getDate() + n); return iso(d); };
const monday = (day) => plus(day, -((date(day).getDay() + 6) % 7));
const zoned = (due) => /(Z|[+-]\d\d:?\d\d)$/.test(due) && due.length > 10;
const locale = () => (lang.value === 'de' ? 'de-DE' : 'en-GB');
const say = (day, options) => date(day).toLocaleDateString(locale(), options);
const long = (day) => say(day, { weekday: 'long', day: 'numeric', month: 'long' });

const phone = matchMedia('(max-width:700px)').matches;
const today = iso(new Date());
const view = ref(phone ? 'agenda' : 'month');
const anchor = ref(today);
const views = computed(() => [...(phone ? ['agenda'] : []), 'month', 'week'].map((value) => ({ value, label: t(`cal_${value}`) })));

const month = computed(() => anchor.value.slice(0, 7));
const range = computed(() => {
  if (view.value === 'week') { const from = monday(anchor.value); return [from, plus(from, 6)]; }
  const first = `${month.value}-01`;
  const [y, m] = month.value.split('-').map(Number);
  return [monday(first), plus(monday(iso(new Date(y, m, 0))), 6)];
});
const days = computed(() => {
  const list = [];
  for (let day = range.value[0]; day <= range.value[1]; day = plus(day, 1)) list.push(day);
  return list;
});
const title = computed(() => {
  if (view.value !== 'week') return say(`${month.value}-01`, { month: 'long', year: 'numeric' });
  return new Intl.DateTimeFormat(locale(), { day: 'numeric', month: 'short', year: 'numeric' }).formatRange(date(range.value[0]), date(range.value[1]));
});
function step(delta) {
  if (view.value === 'week') { anchor.value = plus(anchor.value, 7 * delta); return; }
  const [y, m] = month.value.split('-').map(Number);
  anchor.value = iso(new Date(y, m - 1 + delta, 1));
}

const items = ref(null);
const error = ref('');
async function load() {
  const [from, to] = range.value;
  try {
    const list = await api(`/verwaltung/calendar?from=${from}&to=${to}`);
    if (from !== range.value[0] || to !== range.value[1]) return;
    error.value = '';
    items.value = list.map((x) => {
      const at = zoned(x.date) ? new Date(x.date) : null;
      return { ...x, day: at ? iso(at) : x.date.slice(0, 10), time: at ? at.toTimeString().slice(0, 5) : x.date.slice(11, 16),
        text: x.type === 'followup' ? x.company_name || t('followUp') : x.title };
    });
  } catch (e) { error.value = e.text; }
}
watch(range, (now, before) => {
  if (before && String(now) === String(before)) return;
  items.value = null;
  load();
}, { immediate: true });

const byDay = computed(() => {
  const map = {};
  for (const x of items.value ?? []) (map[x.day] ??= []).push(x);
  for (const list of Object.values(map)) list.sort((a, b) => a.time.localeCompare(b.time));
  return map;
});
const of = (day) => byDay.value[day] ?? [];
const agenda = computed(() => (items.value ? days.value.filter((d) => d.startsWith(month.value) && of(d).length) : null));

// week view: all-day entries on top, timed ones (one hour each) on the timeline, side by side when they overlap
const minutes = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const hours = computed(() => {
  const used = days.value.flatMap((d) => of(d).filter((x) => x.time).map((x) => Math.floor(minutes(x.time) / 60)));
  const from = Math.min(8, ...used), to = Math.max(19, ...used.map((h) => h + 1));
  return Array.from({ length: to - from + 1 }, (_, i) => from + i);
});
function timed(day) {
  const ends = [];
  const placed = of(day).filter((x) => x.time).map((x) => {
    const start = minutes(x.time);
    let lane = ends.findIndex((end) => end <= start);
    if (lane < 0) lane = ends.length;
    ends[lane] = start + 60;
    return { x, lane, top: ((start - hours.value[0] * 60) / 60) * HOUR };
  });
  return placed.map((p) => ({ ...p, style: { top: `${p.top}px`, left: `${(p.lane / ends.length) * 100}%`, width: `${100 / ends.length}%`, height: `${HOUR}px` } }));
}

// the one dialog: an entry, all entries of a day, or a new one
const dialog = ref(null);
const open = ref(null); // { entry } | { list: day } | { add: day }
const busy = ref(false);
const failure = ref('');
const target = ref('');
const form = ref({});
const applications = ref([]);
async function show(what) {
  open.value = what;
  failure.value = '';
  await nextTick();
  if (!dialog.value.open) dialog.value.showModal();
}
const close = () => dialog.value.close();
function card(entry) {
  target.value = entry.day;
  show({ entry });
}
async function add(day, time = '') {
  form.value = { kind: time ? 'appointment' : 'task', title: '', day, time, application_id: '' };
  show({ add: day });
  if (applications.value.length) return;
  try {
    applications.value = (await api('/applications')).map((a) => ({ value: a.id, label: a.company_name ?? '?', sub: a.job_title ?? '' }));
  } catch (e) { failure.value = e.text; }
}
async function write(path, method, body) {
  if (busy.value) return;
  busy.value = true;
  failure.value = error.value = '';
  try {
    await api(path, { method, body });
    if (dialog.value.open) close();
    await load();
  } catch (e) {
    if (dialog.value.open) failure.value = e.text;
    else error.value = e.text;
  } finally { busy.value = false; }
}
const create = () => write('/tasks', 'POST', {
  title: form.value.title.trim(), kind: form.value.kind, due_at: form.value.time ? `${form.value.day}T${form.value.time}` : form.value.day,
  ...(form.value.application_id && { application_id: form.value.application_id }),
});
const done = (x) => write(`/tasks/${x.id}`, 'PATCH', { done: true });
/** Another day, same time of day. */
function move(x, day) {
  if (!day || day === x.day) return;
  if (x.type === 'followup') return write(`/applications/${x.id}`, 'PATCH', { follow_up_at: day });
  const due = zoned(x.date) ? `${day}T${x.time}` : day + x.date.slice(10); // local time, as create() stores it
  return write(`/tasks/${x.id}`, 'PATCH', { due_at: due });
}
let dragged = null;
function drag(event, x) {
  dragged = x;
  event.dataTransfer.setData('text/plain', x.text); // Firefox starts no drag without data
}
function drop(day) {
  if (dragged) move(dragged, day);
  dragged = null;
}

const classes = (x) => ['cal-item', KIND[x.type], { done: x.done }];
const spoken = (x) => `${label(x.type)}: ${x.time} ${x.text}${x.done ? ` (${t('done')})` : ''}`;
function jump(day) {
  if (!of(day).length) return add(day);
  document.getElementById(`day-${day}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
function atTime(event, day) {
  const hour = hours.value[0] + Math.floor(event.offsetY / HOUR);
  add(day, `${String(hour).padStart(2, '0')}:00`);
}
</script>

<template>
  <h1>{{ t('calendar') }}</h1>
  <div class="cal-bar">
    <button type="button" :aria-label="t('calPrev')" @click="step(-1)">‹</button>
    <button type="button" @click="anchor = today">{{ t('today') }}</button>
    <button type="button" :aria-label="t('calNext')" @click="step(1)">›</button>
    <b aria-live="polite">{{ title }}</b>
    <Segmented v-model="view" :label="t('calView')" :options="views" bare />
    <button type="button" class="p" @click="add(view === 'month' && month !== today.slice(0, 7) ? `${month}-01` : anchor)">+ {{ t('calNew') }}</button>
  </div>
  <p class="cal-legend"><span v-for="(cls, kind) in KIND" :key="kind" :class="cls"><i class="dot"></i>{{ label(kind) }}</span></p>
  <p v-if="error" role="alert">{{ error }}</p>
  <p v-if="!items && !error" class="mut" role="status">{{ t('loading') }}</p>

  <div v-if="view === 'month'" class="cal-month">
    <span v-for="d in days.slice(0, 7)" :key="d" class="cal-head">{{ say(d, { weekday: 'short' }) }}</span>
    <div v-for="d in days" :key="d" class="cal-day" :class="{ out: !d.startsWith(month), now: d === today }" @click.self="add(d)" @dragover.prevent @drop.prevent="drop(d)">
      <button type="button" class="cal-num" :aria-label="`${long(d)}: ${t('calNew')}`" :aria-current="d === today ? 'date' : undefined" @click="add(d)">{{ Number(d.slice(8)) }}</button>
      <button v-for="x in of(d).slice(0, PER_DAY)" :key="x.type + x.id" type="button" :class="classes(x)" draggable="true" :aria-label="spoken(x)" :title="x.text"
        @click="card(x)" @dragstart="drag($event, x)">{{ x.time }} {{ x.text }}</button>
      <button v-if="of(d).length > PER_DAY" type="button" class="cal-more" @click="show({ list: d })">+{{ of(d).length - PER_DAY }} {{ t('calMore') }}</button>
    </div>
  </div>

  <div v-else-if="view === 'week'" class="scroll">
    <div class="cal-week">
      <span></span>
      <button v-for="d in days" :key="d" type="button" class="cal-head" :class="{ now: d === today }" :aria-label="`${long(d)}: ${t('calNew')}`" @click="add(d)">{{ say(d, { weekday: 'short', day: 'numeric' }) }}</button>
      <small class="mut">{{ t('calAllDay') }}</small>
      <div v-for="d in days" :key="d" class="cal-allday" @click.self="add(d)" @dragover.prevent @drop.prevent="drop(d)">
        <button v-for="x in of(d).filter((e) => !e.time)" :key="x.type + x.id" type="button" :class="classes(x)" draggable="true" :aria-label="spoken(x)" :title="x.text"
          @click="card(x)" @dragstart="drag($event, x)">{{ x.text }}</button>
      </div>
      <div class="cal-hours" aria-hidden="true"><span v-for="h in hours" :key="h" :style="{ height: `${HOUR}px` }">{{ h }}:00</span></div>
      <div v-for="d in days" :key="d" class="cal-col" :style="{ height: `${hours.length * HOUR}px`, backgroundSize: `100% ${HOUR}px` }"
        @click.self="atTime($event, d)" @dragover.prevent @drop.prevent="drop(d)">
        <button v-for="p in timed(d)" :key="p.x.type + p.x.id" type="button" :class="classes(p.x)" :style="p.style" draggable="true" :aria-label="spoken(p.x)" :title="p.x.text"
          @click="card(p.x)" @dragstart="drag($event, p.x)">{{ p.x.time }} {{ p.x.text }}</button>
      </div>
    </div>
  </div>

  <template v-else>
    <div class="cal-strip">
      <span v-for="d in days.slice(0, 7)" :key="d" class="cal-head">{{ say(d, { weekday: 'short' }).slice(0, 2) }}</span>
      <button v-for="d in days" :key="d" type="button" :class="{ out: !d.startsWith(month), now: d === today, has: of(d).length }" :aria-label="long(d)" @click="jump(d)">{{ Number(d.slice(8)) }}</button>
    </div>
    <div class="card">
      <ListState :list="agenda" :text="t('calEmpty')" :failed="!!error"><button type="button" @click="add(anchor)">+ {{ t('calNew') }}</button></ListState>
      <section v-for="d in agenda" :id="`day-${d}`" :key="d" class="cal-agenda">
        <h3 :class="{ now: d === today }">{{ long(d) }}</h3>
        <button v-for="x in of(d)" :key="x.type + x.id" type="button" :class="classes(x)" :aria-label="spoken(x)" @click="card(x)">{{ x.time }} {{ x.text }}</button>
      </section>
    </div>
  </template>

  <dialog ref="dialog" class="card" :aria-label="t('calendar')" @close="open = null" @click.self="close">
    <template v-if="open?.entry">
      <p><span class="pill" :class="KIND[open.entry.type]">{{ label(open.entry.type) }}</span> <span v-if="open.entry.done" class="tag">{{ t('done') }}</span></p>
      <h3>{{ open.entry.text }}</h3>
      <p v-if="open.entry.company_name">{{ [open.entry.company_name, open.entry.job_title].filter(Boolean).join(' · ') }}</p>
      <p class="mut">{{ fmt(open.entry.day) }} {{ open.entry.time }}</p>
      <form class="inline" @submit.prevent="move(open.entry, target)">
        <label>{{ t('calMoveTo') }} <input v-model="target" type="date" required /></label>
        <button :disabled="busy || target === open.entry.day">{{ t('calMove') }}</button>
      </form>
    </template>
    <template v-else-if="open?.list">
      <h3>{{ long(open.list) }}</h3>
      <div class="cal-agenda">
        <button v-for="x in of(open.list)" :key="x.type + x.id" type="button" :class="classes(x)" :aria-label="spoken(x)" @click="card(x)">{{ x.time }} {{ x.text }}</button>
      </div>
    </template>
    <form v-else-if="open?.add" id="cal-new" @submit.prevent="create">
      <h3>{{ t('calNew') }}</h3>
      <Segmented v-model="form.kind" :label="t('kind')" :options="['task', 'appointment'].map((value) => ({ value, label: t(value) }))" />
      <label>{{ t('title') }} <input v-model="form.title" required maxlength="500" autofocus /></label>
      <div class="inline">
        <label>{{ t('date') }} <input v-model="form.day" type="date" required /></label>
        <label>{{ t('calTime') }} <input v-model="form.time" type="time" /></label>
      </div>
      <Picker v-model="form.application_id" :label="t('calApplication')" :options="[{ value: '', label: t('calNone') }, ...applications]" />
    </form>
    <p v-if="failure" role="alert">{{ failure }}</p>
    <div class="inline">
      <button v-if="open?.add" class="p" form="cal-new" :disabled="busy">{{ t('add') }}</button>
      <template v-if="open?.entry">
        <button v-if="open.entry.type === 'task' && !open.entry.done" type="button" class="p" :disabled="busy" @click="done(open.entry)">{{ t('calDone') }}</button>
        <a v-if="open.entry.application_id" class="btn" :href="`#/application/${open.entry.application_id}`">{{ t('calToApplication') }}</a>
      </template>
      <button v-else-if="open?.list" type="button" @click="add(open.list)">+ {{ t('calNew') }}</button>
      <button type="button" @click="close">{{ t('cancel') }}</button>
    </div>
  </dialog>
</template>
