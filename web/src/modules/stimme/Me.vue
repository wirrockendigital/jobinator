<script setup>
// "Ich": an overview in groups (like the settings), each row opens its subpage #/me/<id>. Everything saves by itself.
import { computed, onMounted, onUnmounted, ref, useTemplateRef } from 'vue';
import { guard } from '../../guard.js';
import { t } from '../../i18n.js';
import { cert, cvUi, edit, loadMe, me, summary, voiceSetUp, ROWS } from './me.js';
import { sv } from './voice.js';
import { flush, invalid, leave, retry, saver } from './autosave.js';
import ImportCv from './ImportCv.vue';
import CvPreview from './CvPreview.vue';
import SandPage from './SandPage.vue';
import Probe from './Probe.vue';
import StaleHint from './StaleHint.vue';
import TabPerson from './TabPerson.vue';
import TabCv from './TabCv.vue';
import TabProjects from './TabProjects.vue';
import TabProofs from './TabProofs.vue';
import TabWishes from './TabWishes.vue';
import TabStyle from './TabStyle.vue';
import TabUsp from './TabUsp.vue';
import TabVoice from './TabVoice.vue';
import UspWizard from './UspWizard.vue';
import VoiceWizard from './VoiceWizard.vue';

const props = defineProps({ arg: { type: String, default: undefined } }); // the subpage; none or unknown: the overview
const PAGES = { person: TabPerson, lebenslauf: TabCv, projekte: TabProjects, nachweise: TabProofs, wuensche: TabWishes, stil: TabStyle, ausmacht: TabUsp, stimme: TabVoice, vorschau: CvPreview };
const WIDTH = { person: 'narrow', wuensche: 'narrow', vorschau: 'narrow', lebenslauf: 'nv', nachweise: 'nv', ausmacht: 'nv', stimme: 'nv' };
const page = Object.hasOwn(PAGES, props.arg ?? '') ? props.arg : ''; // App remounts on every address
const importer = useTemplateRef('importer');
const ready = computed(() => me.loaded && !!me.profile);
const empty = computed(() => !me.profile?.name && !me.profile?.email && !me.stations.length && !me.projects.length);
// "Was dich ausmacht" / "Schreibstimme": the guided way while nothing is set up (or when asked for), else the page with the sample at its right
const tab = ref('e'); // on a narrow screen: e = settings, p = sample
const guide = computed(() => {
  const p = edit.profile;
  if (page === 'ausmacht' && !sv.skip.usp && (sv.force.usp || localStorage.getItem('jb.uspGuide') || !(p.usp.trim() || Object.values(p.usp_doc).some((x) => (Array.isArray(x) ? x.length : x))))) return UspWizard;
  if (page === 'stimme' && !sv.skip.voice && (sv.force.voice || localStorage.getItem('jb.voiceGuide') || !voiceSetUp())) return VoiceWizard;
  return null;
});
const sand = computed(() => page === 'nachweise' && !!(cert.proposal || cert.draft?.text));

const head = (id) => (saver.bad.includes(id) || (id === 'person' && Object.keys(edit.errors).length) ? [`⚠ ${t('me_changeUnsaved')}`, true] : summary(id));
const steps = computed(() => [
  { title: 'me_setupCv', text: 'me_setupCv_d', ok: !!me.stations.length, import: true },
  { title: 'me_setupPerson', text: 'me_sec_person_d', ok: !!summary('person')[2] },
  { title: 'me_setupWishes', text: 'me_sec_wuensche_d', ok: !!me.wishes && !!summary('wuensche')[2] },
]);

// "Vorschau": opens the pane again, or on a narrow screen the preview over the whole page
function showPreview() {
  if (matchMedia('(max-width: 900px)').matches) return (cvUi.full = true);
  cvUi.open = true;
  localStorage.removeItem('jb.cvPreview');
}
let timer;
const reload = () => { clearTimeout(timer); timer = setTimeout(loadMe, 400); }; // a burst of saves reloads once
const leaving = () => leave();
const unload = (event) => { if (saver.state !== 'saved' || invalid()) (flush(), event.preventDefault()); };
onMounted(() => {
  scrollTo(0, 0);
  addEventListener('api:changed', reload); // every save may change a summary
  addEventListener('beforeunload', unload);
  guard.checks.add(leaving);
  loadMe({ fresh: true });
});
onUnmounted(() => {
  clearTimeout(timer);
  removeEventListener('api:changed', reload);
  removeEventListener('beforeunload', unload);
  guard.checks.delete(leaving);
});
</script>

<template>
  <div class="sp me" :class="WIDTH[page]">
    <a v-if="page" class="back" href="#/me">‹ {{ t('nav_me') }}</a>
    <div class="sphead">
      <h1>{{ page ? t(`me_sec_${page}`) : t('nav_me') }}</h1>
      <div v-if="ready" class="mestate">
        <button v-if="page === 'stimme' && !guide" type="button" class="p" @click="sv.skip.voice = false; sv.force.voice = true">{{ t('sv_voiceGuide') }}</button>
        <button v-if="!page && !empty" type="button" class="wideonly" @click="importer.open()">{{ t('me_import') }}</button>
        <a v-if="page === 'stil'" class="btn wideonly" href="#/templates">{{ t('uploadTemplate') }}</a>
        <template v-if="page === 'lebenslauf'">
          <button v-if="me.stations.length" type="button" @click="cvUi.choose = true">{{ t('me_fromCert') }}</button>
          <button type="button" class="cvshow" :class="{ shut: cvUi.open }" @click="showPreview">{{ t('me_preview') }}</button>
          <button v-if="me.stations.length" type="button" class="p" @click="cvUi.dialog = { station: { id: null, kind: 'job' } }">{{ t('me_addStationFull') }}</button>
        </template>
        <div v-if="page || !empty || saver.state !== 'saved'" class="mestate" role="status">
          <template v-if="saver.state === 'error'">
            <span class="fail">⚠ {{ t('me_notSaved') }} – {{ saver.reason }}</span>
            <button type="button" @click="retry">{{ t('me_retry') }}</button>
          </template>
          <span v-else-if="saver.state === 'saved'" class="saved"><b>✓</b> {{ t('saved') }}</span>
          <span v-else class="saved">{{ t('saving') }}</span>
        </div>
      </div>
    </div>
    <p v-if="page !== 'vorschau'" class="mut lead">{{ t(page === 'stimme' ? 'sv_leadVoice' : page ? `me_sec_${page}_d` : 'me_lead') }}</p>

    <p v-if="!me.loaded" class="mut" role="status">{{ t('loading') }}</p>
    <div v-else-if="!me.profile" class="card loaderr" role="alert">
      <p class="fail">⚠ {{ t('me_loadFailed') }}</p>
      <p v-if="me.error" class="mut">{{ me.error }}</p>
      <button type="button" class="p" @click="loadMe({ fresh: true })">{{ t('me_reload') }}</button>
    </div>
    <template v-else>
      <p v-if="me.error" role="alert">{{ me.error }}</p>

      <template v-if="!page">
        <section v-if="empty" class="card setup">
          <h2>{{ t('me_setup') }} · {{ steps.filter((s) => s.ok).length }} {{ t('me_setupOf') }} {{ steps.length }} {{ t('me_setupDone') }}</h2>
          <ol>
            <li v-for="s in steps" :key="s.title" :class="{ ok: s.ok }">
              <i aria-hidden="true">{{ s.ok ? '✓' : '' }}</i>
              <div>
                <b>{{ t(s.title) }}</b><div class="mut">{{ t(s.text) }}</div>
                <button v-if="s.import" type="button" class="p" @click="importer.open()">{{ t('me_setupCv') }}</button>
              </div>
            </li>
          </ol>
        </section>
        <section v-for="g in ROWS" :key="g.group" class="sgroup">
          <h2>{{ t(`me_g_${g.group}`) }}</h2>
          <div class="card tiles">
            <a v-for="[id, icon] in g.rows" :key="id" class="tile" :href="`#/me/${id}`">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="icon" /></svg>
              <span class="tt"><b>{{ t(`me_sec_${id}`) }}</b><span class="mut">{{ t(`me_sec_${id}_d`) }}</span></span>
              <span class="st" :class="{ warn: head(id)[1], ok: head(id)[2] }">{{ head(id)[2] ? '● ' : '' }}{{ head(id)[0] }}</span>
              <span class="ch" aria-hidden="true">›</span>
            </a>
          </div>
        </section>
        <button v-if="!empty" type="button" class="phoneonly" @click="importer.open()">{{ t('me_import') }}</button>
      </template>

      <template v-else-if="page === 'lebenslauf'"><TabCv /><CvPreview /></template>
      <div v-else-if="page === 'nachweise'" class="mesplit">
        <div class="mepane"><component :is="PAGES[page]" /></div>
        <div class="meside"><SandPage v-if="sand" /><CvPreview v-else inline /></div>
      </div>
      <CvPreview v-else-if="page === 'vorschau'" inline />
      <component :is="guide" v-else-if="guide" />
      <template v-else-if="page === 'ausmacht' || page === 'stimme'">
        <div class="tog" role="group"><button type="button" :class="{ on: tab === 'e' }" :aria-pressed="tab === 'e'" @click="tab = 'e'">{{ t('sv_tabSet') }}</button><button type="button" :class="{ on: tab === 'p' }" :aria-pressed="tab === 'p'" @click="tab = 'p'">{{ t('sv_tabProbe') }}</button></div>
        <div class="mesplit vs" :class="{ probe: tab === 'p' }">
          <div class="mepane"><component :is="PAGES[page]" /></div>
          <div class="meside"><Probe /></div>
        </div>
      </template>
      <div v-else :class="{ mepane: page !== 'stil' }"><component :is="PAGES[page]" /></div>
      <StaleHint :stamp="saver.done" />
    </template>
  </div>
  <ImportCv ref="importer" />
</template>
