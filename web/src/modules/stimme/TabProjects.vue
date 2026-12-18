<script setup>
import { ref, reactive, computed } from 'vue';
import { api } from '../../api.js';
import { me, loadMe } from './me.js';
import { t } from '../../i18n.js';
import ListState from '../../ListState.vue';

const open = ref(null);
const form = reactive({});
const message = ref('');
const busy = ref(null);
const proposal = ref(null); // { id, description } from the AI, not saved yet
const FIELDS = ['title', 'role', 'tech', 'result'];
const groups = computed(() => [...me.stations.map((s) => ({ id: s.id, name: [s.role, s.company].filter(Boolean).join(', ') || t(`kind_${s.kind}`), period: `${s.start} – ${s.end || t('me_today')}` })), { id: null, name: t('me_noStation'), period: '' }]
  .map((g) => ({ ...g, items: me.projects.filter((x) => (x.station_id ?? null) === g.id || (g.id === null && !me.stations.some((s) => s.id === x.station_id))) })).filter((g) => g.items.length || g.id !== null));

function edit(project) {
  open.value = project.id ?? 'new';
  proposal.value = null;
  Object.assign(form, { id: null, station_id: null, title: '', start: '', end: '', role: '', team_size: null, tech: '', result: '', description: '' }, project);
}
async function run(action) {
  message.value = '';
  try {
    await action();
    await loadMe();
  } catch (e) {
    message.value = e.text;
  }
}
const save = () => run(async () => {
  const body = Object.fromEntries(['station_id', 'title', 'start', 'end', 'role', 'team_size', 'tech', 'result', 'description'].map((k) => [k, form[k]]));
  body.team_size = body.team_size === '' || body.team_size == null ? null : Number(body.team_size);
  await api(form.id ? `/stimme/projects/${form.id}` : '/stimme/projects', { method: form.id ? 'PATCH' : 'POST', body });
  open.value = null;
});
const remove = () => confirm(`${t('delete')}: ${form.title}?`) && run(async () => {
  await api(`/stimme/projects/${form.id}`, { method: 'DELETE' });
  open.value = null;
});
async function describe() {
  busy.value = form.id;
  message.value = '';
  try {
    proposal.value = (await api(`/stimme/projects/${form.id}/describe`, { method: 'POST' })).description;
  } catch (e) {
    message.value = e.text;
  }
  busy.value = null;
}
const take = () => { form.description = proposal.value; proposal.value = null; };
</script>

<template>
  <p class="inline"><button type="button" @click="edit({ station_id: me.stations[0]?.id ?? null })">{{ t('me_addProject') }}</button></p>
  <ListState :list="me.projects" :text="t('me_noProjectsText')" />
  <section v-for="g in groups" :key="g.id ?? 'none'" class="card mgroup">
    <h3>{{ g.name }} <span class="mut">{{ g.period }}</span></h3>
    <div v-for="x in g.items" :key="x.id" class="li">
      <span><b>{{ x.title }}</b><br /><span class="mut">{{ [x.role, x.tech].filter(Boolean).join(' · ') }}</span></span>
      <button type="button" :aria-label="`${t('edit')}: ${x.title}`" @click="edit(x)">{{ t('edit') }}</button>
    </div>
  </section>
  <form v-if="open" class="card new" @submit.prevent="save">
    <h3>{{ form.id ? form.title : t('me_addProject') }}</h3>
    <label>{{ t('me_station') }}
      <select v-model="form.station_id"><option :value="null">{{ t('me_noStation') }}</option>
        <option v-for="s in me.stations" :key="s.id" :value="s.id">{{ [s.role, s.company].filter(Boolean).join(', ') || t(`kind_${s.kind}`) }} ({{ s.start }})</option></select></label>
    <label v-for="f in FIELDS" :key="f">{{ t(`me_pf_${f}`) }} <input v-model="form[f]" :required="f === 'title'" /></label>
    <div class="inline">
      <label>{{ t('me_from') }} <input v-model="form.start" type="month" /></label>
      <label>{{ t('me_to') }} <input v-model="form.end" type="month" /></label>
      <label>{{ t('me_pf_team') }} <input v-model="form.team_size" type="number" min="0" /></label>
    </div>
    <label>{{ t('me_pf_description') }} <textarea v-model="form.description" rows="4" /></label>
    <template v-if="form.id">
      <button type="button" :disabled="!!busy" @click="describe">{{ busy ? t('me_aiWorking') : t('me_describe') }}</button>
      <div v-if="proposal" class="note"><p>{{ proposal }}</p><button type="button" class="p" @click="take">{{ t('me_take') }}</button> <button type="button" @click="proposal = null">{{ t('cancel') }}</button></div>
    </template>
    <p class="inline"><button class="p">{{ t('save') }}</button> <button type="button" @click="open = null">{{ t('cancel') }}</button>
      <button v-if="form.id" type="button" @click="remove">{{ t('delete') }}</button></p>
    <p role="status">{{ message }}</p>
  </form>
  <p v-else role="status">{{ message }}</p>
</template>
