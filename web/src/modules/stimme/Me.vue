<script setup>
// "Ich": the sections as an accordion on the left, the CV a company would see on the right. Everything saves by itself.
import { computed, onMounted, onUnmounted, ref, useTemplateRef, watch } from 'vue';
import { guard } from '../../guard.js';
import { t } from '../../i18n.js';
import Segmented from '../../Segmented.vue';
import { edit, loadMe, me, summary, SECTIONS } from './me.js';
import { flush, invalid, leave, retry, saver } from './autosave.js';
import ImportCv from './ImportCv.vue';
import Preview from './Preview.vue';
import StaleHint from './StaleHint.vue';
import TabPerson from './TabPerson.vue';
import TabCv from './TabCv.vue';
import TabProjects from './TabProjects.vue';
import TabProofs from './TabProofs.vue';
import TabWishes from './TabWishes.vue';
import TabStyle from './TabStyle.vue';
import TabVoice from './TabVoice.vue';

const props = defineProps({ arg: { type: String, default: undefined } }); // old addresses (#/me/lebenslauf …) open that section
const PAGES = { person: TabPerson, lebenslauf: TabCv, projekte: TabProjects, nachweise: TabProofs, wuensche: TabWishes, stil: TabStyle, stimme: TabVoice };
const importer = useTemplateRef('importer');
const view = ref('edit'); // phone: edit | preview
const manual = ref(false); // "Lieber selbst eintragen"
const empty = computed(() => me.loaded && !me.profile?.name && !me.profile?.email && !me.stations.length && !me.projects.length);

watch(() => props.arg, (a) => { if (SECTIONS.includes(a)) me.section = a; }, { immediate: true });
const toggle = (id) => { me.section = me.section === id ? null : id; };
const head = (id) => (saver.bad.includes(id) || (id === 'person' && Object.keys(edit.errors).length) ? [`⚠ ${t('me_changeUnsaved')}`, true] : summary(id));
const manualStart = () => { manual.value = true; me.section = 'person'; };

const reload = () => loadMe();
const leaving = () => leave();
const unload = (event) => { if (saver.state !== 'saved' || invalid()) (flush(), event.preventDefault()); };
onMounted(async () => {
  addEventListener('api:changed', reload); // every save may change a summary
  addEventListener('beforeunload', unload);
  guard.checks.add(leaving);
  await loadMe({ fresh: true });
  if (!me.section && !empty.value) me.section = 'lebenslauf';
});
onUnmounted(() => {
  removeEventListener('api:changed', reload);
  removeEventListener('beforeunload', unload);
  guard.checks.delete(leaving);
});
</script>

<template>
  <div class="mehead">
    <div class="l">
      <h1>{{ t('nav_me') }}</h1>
      <button v-if="me.loaded && !empty" type="button" @click="importer.open()">{{ t('me_import') }}</button>
    </div>
    <div class="mestate" role="status">
      <template v-if="saver.state === 'error'">
        <span class="fail">⚠ {{ t('me_notSaved') }} – {{ saver.reason }}</span>
        <button type="button" @click="retry">{{ t('me_retry') }}</button>
      </template>
      <span v-else-if="saver.state === 'saved'" class="saved"><b>✓</b> {{ t('saved') }}</span>
      <span v-else class="saved">{{ t('saving') }}</span>
    </div>
  </div>
  <p v-if="me.error" role="alert">{{ me.error }}</p>
  <p v-if="!me.loaded" class="mut" role="status">{{ t('loading') }}</p>
  <template v-else>
    <Segmented v-model="view" class="meswitch" bare :label="t('me_switch')" :options="[{ value: 'edit', label: t('me_edit') }, { value: 'preview', label: t('me_preview') }]" />
    <div class="mecols" :class="{ showprev: view === 'preview' }">
      <div class="meleft">
        <section v-if="empty && !manual" class="card start">
          <h2>{{ t('me_startTitle') }}</h2>
          <p class="mut">{{ t('me_startText') }}</p>
          <button type="button" class="p" @click="importer.open()">{{ t('me_startImport') }}</button>
          <p class="alt"><a href="#/me/person" @click.prevent="manualStart">{{ t('me_startManual') }}</a></p>
        </section>
        <div class="acc">
          <section v-for="id in SECTIONS" :key="id" class="acc-i">
            <h2 class="acc-h">
              <button type="button" :aria-expanded="me.section === id" :aria-controls="`sec-${id}`" @click="toggle(id)">
                <span class="chev" aria-hidden="true">{{ me.section === id ? '▾' : '▸' }}</span>
                <b>{{ t(`me_sec_${id}`) }}</b>
                <span class="s" :class="{ wt: head(id)[1] }">· {{ head(id)[0] }}</span>
              </button>
            </h2>
            <div v-if="me.section === id" :id="`sec-${id}`" class="acc-b" :class="{ wide: id === 'lebenslauf' || id === 'projekte' || id === 'nachweise' }"><component :is="PAGES[id]" /></div>
          </section>
        </div>
        <StaleHint :stamp="saver.done" />
      </div>
      <Preview class="meright" />
    </div>
  </template>
  <ImportCv ref="importer" />
</template>
