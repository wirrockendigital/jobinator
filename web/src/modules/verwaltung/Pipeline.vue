<script setup>
import { ref, computed, onMounted, onUnmounted } from 'vue';
import { api, ui } from '../../api.js';
import { t, fmt } from '../../i18n.js';
import { openPane } from '../../pane.js';
import CheatSheet from '../gespraeche/CheatSheet.vue';
import StatusPill from '../../StatusPill.vue';
import ListState from '../../ListState.vue';

const columns = [
  { key: 'interesting', statuses: ['new', 'interesting'] },
  { key: 'in_progress', statuses: ['in_progress', 'ready'] },
  { key: 'sent', statuses: ['sent', 'reply'] },
  { key: 'interview', statuses: ['interview', 'offer'] },
  { key: 'closing', statuses: ['accepted', 'rejected', 'discarded'] },
];
const apps = ref(null);
const props = defineProps({ gespraecheEnabled: Boolean, profileId: String }); // profileId: only that job profile's applications (embedded in its page)
const profiles = ref([]);
const filter = ref('');
const nameOf = (a) => profiles.value.find((p) => p.id === a.job_profile_id)?.name;
const dates = ref({});
const tasks = {}; // application id -> task id of that appointment // application id -> its next appointment, from one calendar query
const error = ref('');
const load = async () => {
  try {
    const day = (n) => new Date(Date.now() + n * 864e5).toLocaleDateString('sv');
    [apps.value, profiles.value] = await Promise.all([api('/applications'), api('/radar/profiles').catch(() => [])]);
    const next = {};
    for (const e of await api(`/verwaltung/calendar?from=${day(0)}&to=${day(60)}`).catch(() => [])) { // sorted by date
      if (e.type === 'appointment' && !e.done && e.application_id && !next[e.application_id]) { next[e.application_id] = e.date; tasks[e.application_id] = e.id; }
    }
    dates.value = next;
  } catch (e) {
    error.value = e.text;
  }
};
onMounted(load);

// on a phone the columns stand below each other and fold; on a desktop they are always open
const narrow = matchMedia('(max-width: 700px)');
const phone = ref(narrow.matches);
const resize = () => (phone.value = narrow.matches);
narrow.addEventListener('change', resize);
onUnmounted(() => narrow.removeEventListener('change', resize));
const shown = computed(() => apps.value?.filter((a) => (props.profileId || filter.value ? a.job_profile_id === (props.profileId || filter.value) : true)));
const newApplication = () => { ui.newApplicationProfile = props.profileId || filter.value; ui.newApplication = true; };
const inColumn = (column) => shown.value.filter((a) => column.statuses.includes(a.status));

async function move(id, status) {
  error.value = '';
  try {
    await api(`/applications/${id}`, { method: 'PATCH', body: { status } });
  } catch (e) {
    error.value = e.text;
  }
  await load();
}
const drag = (event, a) => event.dataTransfer.setData('text/plain', a.id);
const drop = (event, column) => {
  const app = apps.value.find((a) => a.id === event.dataTransfer.getData('text/plain'));
  if (app && column.key !== 'closing' && !column.statuses.includes(app.status)) move(app.id, column.statuses[0]);
};
</script>

<template>
  <h1 v-if="!profileId">{{ t('pipeline') }}</h1>
  <div v-if="!profileId && profiles.length" class="chips" role="group" :aria-label="t('apProfile')">
    <button :class="{ on: !filter }" :aria-pressed="!filter" @click="filter = ''">{{ t('all') }} <span class="mut">{{ apps?.length ?? 0 }}</span></button>
    <button v-for="p in profiles" :key="p.id" :class="{ on: filter === p.id }" :aria-pressed="filter === p.id" @click="filter = p.id">{{ p.name }} <span class="mut">{{ apps?.filter((a) => a.job_profile_id === p.id).length ?? 0 }}</span></button>
  </div>
  <p role="alert">{{ error }}</p>
  <ListState :list="shown" :text="t(profileId || filter ? 'noApplicationsProfile' : 'noApplications')" :failed="!!error">
    <button :class="{ p: !profileId }" @click="newApplication">＋ {{ t(profileId || filter ? 'jpNewApp' : 'newApplication') }}</button>
  </ListState>
  <div v-if="shown?.length" class="kan">
    <details v-for="column in columns" :key="column.key" class="col" :open="!phone || column.key !== 'closing' && !!inColumn(column).length" @dragover.prevent @drop.prevent="drop($event, column)">
      <summary :tabindex="phone ? 0 : -1" @click="phone || $event.preventDefault()"><b>{{ t(column.key) }}</b> <span class="mut">{{ inColumn(column).length }}</span></summary>
      <article v-for="a in inColumn(column)" :key="a.id" class="card" draggable="true" @dragstart="drag($event, a)">
        <a :href="`#/application/${a.id}`" draggable="false"><b>{{ a.company_name }}</b><br /><span class="mut">{{ a.job_title }}</span></a>
        <p v-if="!profileId && nameOf(a)"><span class="tag">{{ nameOf(a) }}</span></p>
        <p v-if="dates[a.id]" class="tag w">{{ t('appointment') }} {{ fmt(dates[a.id]) }}</p>
        <button v-if="dates[a.id] && gespraecheEnabled" type="button" @click="openPane(CheatSheet, { title: t('cheatSheet'), taskId: tasks[a.id] })">{{ t('cheatSheet') }}</button>
        <p v-else-if="a.follow_up_at" class="tag w">{{ t('followUp') }} {{ fmt(a.follow_up_at) }}</p>
        <!-- the menu is the way without dragging: touch screens and keyboard -->
        <div><StatusPill :status="a.status" :name="a.company_name" :next="false" @change="move(a.id, $event)" /></div>
      </article>
    </details>
  </div>
</template>
