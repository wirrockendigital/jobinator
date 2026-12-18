<script setup>
// One job profile: header, numbers and four tabs (#/jobprofile/<id>/<tab>).
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { api, ui } from '../../api.js';
import { t, plural } from '../../i18n.js';
import { openPane } from '../../pane.js';
import { modulesOn } from '../../settings.js';
import ListState from '../../ListState.vue';
import RowMenu from '../../RowMenu.vue';
import Pipeline from '../verwaltung/Pipeline.vue';
import Samples from '../studio/Samples.vue';
import SamplePanel from '../studio/SamplePanel.vue';
import ProfilePanel from './ProfilePanel.vue';
import ProfileDocsPanel from './ProfileDocsPanel.vue';
import { whereText, lateralText } from './jp.js';

const props = defineProps({ arg: { type: String, default: '' }, step: { type: String, default: '' }, gespraecheEnabled: Boolean });
const studio = computed(() => modulesOn.value?.includes('studio'));
const tabs = computed(() => ['overview', 'finds', 'applications', ...(studio.value ? ['samples'] : [])]);
const tab = computed(() => (tabs.value.includes(props.step) ? props.step : 'overview')); // the tab is in the address, so "Back" works

const p = ref(null), missing = ref(false), error = ref('');
const finds = ref(null), names = ref({ templates: [], focus: [] });
const load = async () => {
  try {
    p.value = (await api('/radar/profiles')).find((x) => x.id === props.arg) ?? null;
    missing.value = !p.value;
    if (!p.value) return;
    const get = (path) => api(path).catch(() => []);
    const [templates, stations, projects] = await Promise.all([get('/studio/templates'), get('/stimme/stations'), get('/stimme/projects')]);
    names.value = { templates, focus: [...stations.map((s) => [s.id, [s.role, s.company].filter(Boolean).join(' · ')]), ...projects.map((x) => [x.id, x.title])] };
    finds.value = (await api(`/radar/finds?profile_id=${p.value.id}`)).filter((f) => ['new', 'kept'].includes(f.status));
  } catch (e) { error.value = e.text; }
};
onMounted(load);
onMounted(() => addEventListener('api:changed', load)); // a panel saved something
onUnmounted(() => removeEventListener('api:changed', load));

const edit = (section = 'all') => openPane(ProfilePanel, { title: t('jpEdit'), profile: p.value, section, sheet: true, onSaved: () => {} });
const editDocs = () => openPane(ProfileDocsPanel, { title: t('jpS_docs'), profile: p.value, sheet: true, onSaved: () => {} });
const assign = async () => openPane(SamplePanel, { title: t('jpAssign'), assignTo: p.value.id, samples: (await api('/studio/attachments')).filter((x) => x.type === 'arbeitsprobe'), onSaved: () => {} });
const newApplication = () => { ui.newApplicationProfile = p.value.id; ui.newApplication = true; };
const patch = (body) => api(`/radar/profiles/${p.value.id}`, { method: 'PATCH', body }).catch((e) => { error.value = e.text; });
async function remove() {
  if (!confirm(t('jpDeleteQ'))) return;
  await api(`/radar/profiles/${p.value.id}`, { method: 'DELETE' }).then(() => { location.hash = '#/jobprofiles'; }, (e) => { error.value = e.text; });
}
const main = computed(() => ({ overview: [t('jpEdit'), () => edit()], finds: [t('jpAddOwn'), () => { location.hash = '#/radar/add'; }], applications: [t('jpNewApp'), newApplication], samples: [t('jpAssign'), assign] })[tab.value]);
const template = computed(() => names.value.templates.find((x) => x.id === p.value.template_id)?.name);
const focus = computed(() => p.value.cv_focus.map((id) => names.value.focus.find(([x]) => x === id)?.[1]).filter(Boolean));
const salary = computed(() => p.value.salary_min && `${t('set_from')} ${p.value.salary_min.toLocaleString('de-DE')} € / ${t('set_year')}`);
const contract = (c) => (t(`jpContract_${c}`) === `jpContract_${c}` ? c : t(`jpContract_${c}`));
const safeLink = (value) => /^https?:\/\//.test(value) ? value : undefined;
const kpis = computed(() => [[p.value.counts.finds, 'jpKpiFinds'], [p.value.counts.applications, 'jpKpiApps'], ...(studio.value ? [[p.value.counts.samples, 'jpKpiSamples']] : [])]);
</script>

<template>
  <div class="jp">
    <a class="back2" href="#/jobprofiles">‹ {{ t('jpBack') }}</a>
    <p v-if="error" role="alert" class="errm">{{ error }}</p>
    <p v-if="missing" class="mut">{{ t('jpNotFound') }}</p>
    <p v-else-if="!p && !error" class="mut" role="status">{{ t('loading') }}</p>
    <template v-if="p">
      <div class="sphead">
        <div class="name"><h1>{{ p.name }}</h1><span class="st" :class="{ on: p.active }">{{ p.active ? '● ' : '' }}{{ t(p.active ? 'jpOn' : 'jpOff') }}</span>
          <RowMenu><button @click="patch({ active: !p.active })">{{ t(p.active ? 'jpPause' : 'jpResume') }}</button><button @click="remove">{{ t('jpDelete') }}</button></RowMenu></div>
        <button v-if="main" class="btn p" @click="main[1]">{{ main[0] }}</button>
      </div>
      <p v-if="p.description" class="mut desc">{{ p.description }}</p>
      <div class="kpis"><div v-for="[n, key] in kpis" :key="key" class="card kpi"><b>{{ n }}</b><span class="mut">{{ t(key) }}</span></div></div>
      <nav class="tabs" :aria-label="p.name">
        <a v-for="name in tabs" :key="name" :href="`#/jobprofile/${arg}/${name}`" :class="{ on: tab === name }" :aria-current="tab === name ? 'page' : undefined">{{ t(`jpTab_${name}`) }}</a>
      </nav>

      <div v-if="tab === 'overview'" class="stack">
        <section class="card"><header><h2>{{ t('jpS_search') }}</h2><button @click="edit('search')">{{ t('edit') }}</button></header>
          <dl>
            <dt>{{ t('jpTerms') }}</dt><dd><span class="chipline"><span v-for="k in p.keywords" :key="k" class="chip">{{ k }}</span></span><span v-if="!p.keywords.length" class="mut">{{ t('jpNone') }}</span></dd>
            <dt>{{ t('jpContractL') }}</dt><dd><span class="chipline"><span v-for="c in p.contract" :key="c" class="chip">{{ contract(c) }}</span></span><span v-if="!p.contract.length" class="mut">{{ t('jpNone') }}</span></dd>
            <dt>{{ t('jpSalaryL') }}</dt><dd>{{ salary }}<span v-if="!salary" class="mut">{{ t('jpNone') }}</span></dd>
          </dl></section>
        <section class="card"><header><h2>{{ t('jpS_where') }}</h2><button @click="edit('where')">{{ t('edit') }}</button></header>
          <dl>
            <dt>{{ t('jpPlaceL') }}</dt><dd>{{ whereText(p) }}<span v-if="!whereText(p)" class="mut">{{ t('jpNone') }}</span></dd>
            <dt>{{ t('jpLateralL') }}</dt><dd>{{ p.lateral ? t(p.lateral === 'yes' ? 'jpYes' : 'jpNo') : '' }}<span v-if="!p.lateral" class="mut">{{ t('jpNone') }}</span></dd>
          </dl></section>
        <section class="card"><header><h2>{{ t('jpS_nomatch') }}</h2><button @click="edit('nomatch')">{{ t('edit') }}</button></header>
          <dl>
            <dt>{{ t('jpKoL') }}</dt><dd><span class="chipline"><span v-for="k in p.ko" :key="k" class="chip">{{ k }}</span></span><span v-if="!p.ko.length" class="mut">{{ t('jpNone') }}</span></dd>
            <dt>{{ t('jpExclL') }}</dt><dd><span class="chipline"><span v-for="k in p.excluded_companies" :key="k" class="chip">{{ k }}</span></span><span v-if="!p.excluded_companies.length" class="mut">{{ t('jpNone') }}</span></dd>
          </dl></section>
        <section class="card"><header><h2>{{ t('jpS_docs') }}</h2><button @click="editDocs">{{ t('edit') }}</button></header>
          <dl>
            <dt>{{ t('jpTemplate') }}</dt><dd>{{ template ?? t('jpDefaultTemplate') }}</dd>
            <dt>{{ t('jpCvFocus') }}</dt><dd>{{ focus.join(' · ') }}<span v-if="!focus.length" class="mut">{{ t('jpNone') }}</span></dd>
            <dt>{{ t('jpMessage') }}</dt><dd>{{ p.message }}<span v-if="!p.message" class="mut">{{ t('jpNone') }}</span></dd>
          </dl></section>
      </div>

      <template v-else-if="tab === 'finds'">
        <ListState :list="finds" :text="t('jpFindsEmpty')" :failed="!!error" />
        <div v-if="finds?.length" class="card rows">
          <div v-for="f in finds" :key="f.id" class="prow">
            <div class="pmain">
              <a v-if="safeLink(f.url)" :href="safeLink(f.url)" target="_blank" rel="noopener noreferrer"><b>{{ f.title }}</b></a><b v-else>{{ f.title }}</b>
              <div class="mut">{{ [f.company_name, f.location].filter(Boolean).join(' · ') }}</div>
            </div>
            <b v-if="f.score !== null">{{ f.score }} / 100</b>
          </div>
        </div>
        <p v-if="finds?.length"><a class="link" href="#/radar">{{ t('jpAllFinds') }}</a></p>
      </template>

      <Pipeline v-else-if="tab === 'applications'" :profile-id="p.id" :gespraeche-enabled="gespraecheEnabled" />
      <Samples v-else :profile-id="p.id" embedded />
    </template>
  </div>
</template>

<style scoped>
.back2 { display: inline-block; margin-bottom: 6px; color: var(--mut); }
.name { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; }
.name h1 { margin: 0; }
.st { color: var(--mut); font-weight: 600; font-size: 13px; }
.st.on { color: var(--ok); }
.desc { margin: 0 0 12px; }
.kpis { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 14px; }
.kpi { flex: 0 0 auto; min-width: 8.5em; display: flex; flex-direction: column; padding: 10px 16px; }
.kpi b { font-size: 22px; }
.stack { display: flex; flex-direction: column; gap: 12px; }
section.card header { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 4px; }
section.card h2 { margin: 0; font-size: 16px; }
dl { margin: 0; display: grid; grid-template-columns: minmax(8em, 14em) minmax(0, 1fr); }
dt, dd { margin: 0; padding: 10px 0; border-top: 1px solid var(--line); overflow-wrap: anywhere; }
dt { color: var(--mut); padding-right: 12px; }
dd .chipline { margin-top: 0; }
@media (max-width: 700px) { dl { grid-template-columns: 1fr; } dt { border-bottom: 0; padding-bottom: 0; } dd { border-top: 0; padding-top: 2px; } }
</style>
