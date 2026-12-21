<script setup>
import { ref, computed, watch, onMounted, onUnmounted, useTemplateRef } from 'vue';
import { api, ui } from '../../api.js';
import { t, STATUS_GROUPS } from '../../i18n.js';
import StatusPill from '../../StatusPill.vue';
import ListState from '../../ListState.vue';
import Segmented from '../../Segmented.vue';
import AppsHead from './AppsHead.vue';
import Table from './Table.vue';

// profileId: only that job profile's applications, as a board without the page head (embedded in the job profile page)
const props = defineProps({ gespraecheEnabled: Boolean, profileId: String, arg: String }); // arg: #/table/<stage group>
const MOVE = { work: 'in_progress', sent: 'sent', talk: 'reply' }; // where a card dropped on a column goes
const CLOSING = ['accepted', 'rejected', 'discarded'];
const apps = ref(null);
const profiles = ref([]);
const filter = ref('');
const view = ref(props.profileId ? 'board' : location.hash.startsWith('#/table') ? 'list' : localStorage.getItem('appsView') ?? 'board');
const open = ref({ work: true, sent: true, talk: true, done: false });
const dates = ref({}); // application id -> its next appointment, from one calendar query
const error = ref('');
const load = async () => {
  try {
    const day = (n) => new Date(Date.now() + n * 864e5).toLocaleDateString('sv');
    [apps.value, profiles.value] = await Promise.all([api('/applications'), api('/radar/profiles').catch(() => [])]);
    const next = {};
    for (const e of await api(`/verwaltung/calendar?from=${day(0)}&to=${day(60)}`).catch(() => [])) { // sorted by date
      if (e.type === 'appointment' && !e.done && e.application_id && !next[e.application_id]) next[e.application_id] = e.date;
    }
    dates.value = next;
    error.value = '';
  } catch (e) {
    error.value = e.text;
  }
};
onMounted(load);
// a new application from the panel: reload, show a note for a few seconds
let noteTimer;
watch(() => ui.created, (c) => {
  if (!c) return;
  load(); open.value.work = true;
  clearTimeout(noteTimer); noteTimer = setTimeout(() => { ui.created = null; }, 5000);
}, { immediate: true });
onUnmounted(() => { clearTimeout(noteTimer); ui.created = null; });
const setView = (v) => { view.value = v; localStorage.setItem('appsView', v); };

// on a phone the columns stand below each other and fold; on a desktop only "closed" folds
const narrow = matchMedia('(max-width: 700px)');
const phone = ref(narrow.matches);
const resize = () => (phone.value = narrow.matches);
narrow.addEventListener('change', resize);
onUnmounted(() => narrow.removeEventListener('change', resize));
const isOpen = (g) => (phone.value || g.id === 'done' ? open.value[g.id] : true);
const toggle = (g) => { if (phone.value || g.id === 'done') open.value[g.id] = !open.value[g.id]; };

const profileFilter = computed(() => props.profileId || filter.value);
const shown = computed(() => apps.value?.filter((a) => !profileFilter.value || a.job_profile_id === profileFilter.value));
const nameOf = (a) => profiles.value.find((p) => p.id === a.job_profile_id)?.name;
const inGroup = (g) => shown.value.filter((a) => g.statuses.includes(a.status));
const newApplication = () => { ui.newApplicationProfile = profileFilter.value; ui.newApplication = true; };

// what comes next, as a label (yellow when it is due) and a date
const today = () => new Date().toLocaleDateString('sv');
const short = (iso) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;
function next(a) {
  const appointment = dates.value[a.id];
  if (appointment) return { text: `${t('bw_talkOn')} ${short(appointment)}`, date: appointment.length > 10 ? appointment.slice(11, 16) : '', cls: 'ok' };
  if (a.status === 'sent' && a.follow_up_at) {
    return a.follow_up_at <= today()
      ? { text: t('bw_followNow'), date: `${t('bw_until')} ${short(a.follow_up_at)}`, cls: 'w' }
      : { text: t('bw_next_sent'), date: `${t('bw_followOn')} ${short(a.follow_up_at)}`, cls: '' };
  }
  return { text: t(`bw_next_${a.status}`), date: '', cls: ['reply', 'interview', 'accepted'].includes(a.status) ? 'ok' : '' };
}

async function move(id, status) {
  error.value = '';
  try {
    await api(`/applications/${id}`, { method: 'PATCH', body: { status } });
  } catch (e) {
    error.value = e.text;
  }
  await load();
}
// drag between columns; into "closed" it asks how
const over = ref('');
const closing = ref(null); // the application being closed
const closeMenu = useTemplateRef('closeMenu');
const drag = (event, a) => event.dataTransfer.setData('text/plain', a.id);
function drop(event, g) {
  over.value = '';
  const app = apps.value.find((a) => a.id === event.dataTransfer.getData('text/plain'));
  if (!app || g.statuses.includes(app.status)) return;
  if (g.id !== 'done') return move(app.id, MOVE[g.id]);
  closing.value = app;
  const menu = closeMenu.value;
  menu.style.left = `${Math.max(8, Math.min(event.clientX, innerWidth - 240))}px`;
  menu.style.top = `${Math.max(8, Math.min(event.clientY, innerHeight - 160))}px`;
  menu.showPopover();
}
const closeAs = (status) => { closeMenu.value.hidePopover(); move(closing.value.id, status); };
</script>

<template>
  <AppsHead v-if="!profileId" page="pipeline"><button type="button" class="p" @click="newApplication">{{ t('bw_newTitle') }}</button></AppsHead>
  <div v-if="error && !apps" class="card errc" role="alert">
    <h2>{{ t('bw_errTitle') }}</h2><p class="mut">{{ t('bw_errText') }}</p>
    <button type="button" @click="load">{{ t('bw_retry') }}</button>
  </div>
  <template v-else>
    <p v-if="error" class="errm" role="alert">{{ error }}</p>
    <div v-if="!profileId && apps?.length" class="bp-fbar">
      <div class="chips" role="group" :aria-label="t('bw_filterProfile')">
        <button :class="{ on: !filter }" :aria-pressed="!filter" @click="filter = ''">{{ t('all') }} <span class="mut">{{ apps.length }}</span></button>
        <button v-for="p in profiles" :key="p.id" :class="{ on: filter === p.id }" :aria-pressed="filter === p.id" @click="filter = p.id">{{ p.name }} <span class="mut">{{ apps.filter((a) => a.job_profile_id === p.id).length }}</span></button>
      </div>
      <Segmented :model-value="view" :label="t('bw_view')" bare :options="[{ value: 'board', label: t('bw_board') }, { value: 'list', label: t('bw_list') }]" @change="setView" />
    </div>
    <ListState :list="shown" :title="profileId || filter ? '' : t('bw_emptyTitle')" :text="profileFilter ? t('noApplicationsProfile') : t('bw_emptyText')" :failed="!!error">
      <button :class="{ p: profileId }" @click="newApplication">＋ {{ t('bw_newTitle') }}</button>
    </ListState>
    <Table v-if="shown?.length && view === 'list'" :apps="shown" :profiles="profiles" :group="arg" @changed="load" />
    <div v-else-if="shown?.length" class="kan bp-board" :class="{ 'done-open': open.done }">
      <details v-for="g in STATUS_GROUPS" :key="g.id" class="col" :class="{ drop: over === g.id }" :open="isOpen(g)"
        @dragover.prevent="over = g.id" @dragleave="over === g.id && (over = '')" @drop.prevent="drop($event, g)">
        <summary :tabindex="phone || g.id === 'done' ? 0 : -1" @click.prevent="toggle(g)"><b>{{ t(g.label) }}</b> <span class="num">{{ inGroup(g).length }}</span></summary>
        <article v-for="a in inGroup(g)" :key="a.id" class="card bp-card" :class="{ due: next(a).cls === 'w' }" draggable="true" @dragstart="drag($event, a)">
          <div class="bp-top">
            <a :href="`#/application/${a.id}`" draggable="false"><b>{{ a.company_name }}</b><span class="mut">{{ a.job_title }}</span></a>
            <StatusPill dots :status="a.status" :name="a.company_name" :next="false" @change="move(a.id, $event)" />
          </div>
          <p class="bp-meta"><span class="tag">{{ nameOf(a) || t('bw_noProfile') }}</span> <span class="mut">{{ t(a.status) }}</span></p>
          <p class="bp-next"><span class="stt" :class="next(a).cls"><i></i>{{ next(a).text }}</span> <span v-if="next(a).date" class="mut">{{ next(a).date }}</span></p>
        </article>
        <p v-if="!inGroup(g).length" class="mut bp-none">{{ g.id === 'done' ? t('bw_doneEmpty') : t(phone ? 'bw_colEmptyPhone' : 'bw_colEmpty') }}</p>
      </details>
    </div>
  </template>
  <p v-if="ui.created && !profileId" class="toast" role="status">
    <span>{{ t('bw_created').replace('{name}', ui.created.name) }}</span>
    <a :href="`#/application/${ui.created.id}`">{{ t('bw_openIt') }}</a>
    <button type="button" class="x" :aria-label="t('closeIt')" @click="ui.created = null">×</button>
  </p>
  <!-- a card dropped on "closed": how did it end? -->
  <div ref="closeMenu" popover class="menu" role="menu" :aria-label="t('bw_closeAs')">
    <b class="bp-mh">{{ t('bw_closeAs') }}</b>
    <button v-for="s in CLOSING" :key="s" type="button" role="menuitem" @click="closeAs(s)">{{ t(s) }}</button>
  </div>
</template>
