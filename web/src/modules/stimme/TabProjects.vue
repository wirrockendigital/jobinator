<script setup>
// Section "Projekte": per station, each row hides from documents and opens its form below.
import { ref, computed } from 'vue';
import { api } from '../../api.js';
import { me } from './me.js';
import { autosave } from './autosave.js';
import { t, period } from '../../i18n.js';
import Entry from './Entry.vue';
import ProjectForm from './ProjectForm.vue';

const open = ref(null);
const draft = ref(null); // a project being typed, or just created: it keeps its form until closed
const groups = computed(() => [...me.stations.map((s) => ({ id: s.id, name: [s.role, s.company].filter(Boolean).join(', ') || t(`kind_${s.kind}`), period: period(s) })), { id: null, name: t('me_noStation'), period: '' }]
  .map((g) => ({ ...g, items: me.projects.filter((x) => x.id !== draft.value?.id && ((x.station_id ?? null) === g.id || (g.id === null && !me.stations.some((s) => s.id === x.station_id)))) })).filter((g) => g.items.length));
const current = computed(() => me.projects.find((x) => x.id === draft.value?.id) ?? draft.value);
const hide = (x) => { const to = (x.hidden = x.hidden ? 0 : 1); autosave(`hide-${x.id}`, () => api(`/stimme/projects/${x.id}`, { method: 'PATCH', body: { hidden: to } }), { wait: 0 }); };
const gone = () => { open.value = draft.value = null; };
const add = () => { open.value = null; draft.value = { id: null, station_id: me.stations[0]?.id ?? null }; };
</script>

<template>
  <p v-if="!me.projects.length && !draft" class="mut">{{ t('me_noProjectsText') }}</p>
  <section v-for="g in groups" :key="g.id ?? 'none'" class="mgroup">
    <h3>{{ g.name }} <span class="mut">{{ g.period }}</span></h3>
    <Entry v-for="x in g.items" :key="x.id" :hidden="!!x.hidden" :open="open === x.id" :title="x.title" :sub="[x.role, x.tech].filter(Boolean).join(' · ')"
      @hide="hide(x)" @toggle="open = open === x.id ? null : x.id">
      <ProjectForm :project="x" @gone="gone" />
    </Entry>
  </section>
  <article v-if="draft" class="st-new">
    <h3>{{ draft.id ? current.title : t('me_newProject') }}</h3>
    <ProjectForm key="draft" :project="current" @created="draft = { ...draft, id: $event }" @gone="gone" />
    <p><button type="button" @click="draft = null">{{ t('me_done') }}</button></p>
  </article>
  <p v-else><button type="button" @click="add">{{ t('me_addProjectFull') }}</button></p>
</template>
