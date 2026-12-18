<script setup>
import { ref, computed, watch, useTemplateRef } from 'vue';
import { api } from '../../api.js';
import { me } from './me.js';
import { t } from '../../i18n.js';
import { certLabel } from './certLabel.js';
import Station from './Station.vue';
import StaleHint from './StaleHint.vue';
import ListState from '../../ListState.vue';
import ImportCv from './ImportCv.vue';

const importer = useTemplateRef('importer');
const draft = ref(null); // a station not saved yet
const fromCert = ref(false);
const pick = ref('');
const message = ref('');
const busy = ref(false);
const saved = ref(false);
const month = () => new Date().toLocaleDateString('sv').slice(0, 7);
const certFiles = computed(() => me.attachments.filter((a) => a.type === 'zeugnis'));

// the timeline, newest first: a gap sits right below the station that follows it
const rows = computed(() => [
  ...me.findings.filter((f) => f.code === 'gap_now').map((f) => ({ gap: f })),
  ...me.stations.flatMap((s) => [{ station: s }, ...me.findings.filter((f) => f.code === 'gap' && f.station_id === s.id).map((f) => ({ gap: f }))]),
]);
const title = (s) => [s.role, s.company].filter(Boolean).join(', ') || t(`kind_${s.kind}`);
const period = (s) => `${s.start} – ${s.end || t('me_today')}`;
const hits = (s) => me.findings.filter((f) => f.station_id === s.id && f.code !== 'gap').length;
const toggle = (s) => { me.open = me.open === s.id ? null : s.id; };
watch(() => me.open, (id) => id && setTimeout(() => document.getElementById(`st-${id}`)?.scrollIntoView({ block: 'center' }), 50), { immediate: true });
const done = () => { draft.value = null; me.open = null; saved.value = true; };

async function gap(f, kind) {
  message.value = '';
  try {
    const end = f.data.to ?? month();
    me.open = (await api('/stimme/stations', { method: 'POST', body: { kind, start: f.data.from, end: f.code === 'gap_now' ? '' : end } })).id;
  } catch (e) {
    message.value = e.text;
  }
}
async function propose() {
  busy.value = true;
  message.value = '';
  try {
    draft.value = await api('/stimme/stations/from-certificate', { method: 'POST', body: { attachment_id: pick.value } });
    fromCert.value = false;
    me.open = null;
  } catch (e) {
    message.value = e.text;
  }
  busy.value = false;
}
</script>

<template>
  <p class="inline">
    <button type="button" @click="draft = { kind: 'job', start: month(), end: '' }; me.open = null">{{ t('me_addStation') }}</button>
    <button type="button" @click="fromCert = !fromCert">{{ t('me_addFromCert') }}</button>
    <button type="button" @click="importer.open()">{{ t('me_import') }}</button>
  </p>
  <div v-if="fromCert" class="card new">
    <p v-if="!certFiles.length" class="mut">{{ t('me_noCertFiles') }}</p>
    <div v-else class="inline">
      <label>{{ t('me_certPick') }} <select v-model="pick"><option value="">–</option><option v-for="a in certFiles" :key="a.id" :value="a.id">{{ a.title }}</option></select></label>
      <button type="button" class="p" :disabled="!pick || busy" @click="propose">{{ busy ? t('me_aiWorking') : t('me_look') }}</button>
    </div>
  </div>
  <article v-if="draft" class="card station open">
    <h3>{{ draft.cert_status ? t('me_proposal') : t('me_addStation') }}</h3>
    <Station :station="draft" @saved="done" @close="draft = null" />
  </article>
  <ListState :list="me.loaded ? me.stations : null" :text="t('me_noStationsText')" />
  <template v-for="(r, i) in rows" :key="r.station?.id ?? `gap-${i}`">
    <article v-if="r.station" :id="`st-${r.station.id}`" class="card station" :class="{ open: me.open === r.station.id }">
      <button type="button" class="head" :aria-expanded="me.open === r.station.id" @click="toggle(r.station)">
        <span class="when">{{ period(r.station) }}</span>
        <b>{{ title(r.station) }}</b>
        <span class="tag" :class="`g-${certLabel(r.station).group}`">{{ certLabel(r.station).text }}</span>
        <span v-if="hits(r.station)" class="tag w">{{ hits(r.station) }}</span>
      </button>
      <p v-if="r.station.description && me.open !== r.station.id" class="mut line">{{ r.station.description }}</p>
      <Station v-if="me.open === r.station.id" :station="r.station" @saved="done" @close="me.open = null" />
    </article>
    <article v-else class="card gap">
      <p><b>{{ t('me_gap') }}</b> {{ r.gap.data.from }}<template v-if="r.gap.data.to"> – {{ r.gap.data.to }}</template> · {{ r.gap.data.months }} {{ t('me_months') }}</p>
      <p class="inline"><button type="button" @click="gap(r.gap, 'training')">{{ t('me_gapTraining') }}</button> <button type="button" @click="gap(r.gap, 'break')">{{ t('me_gapBreak') }}</button></p>
    </article>
  </template>
  <p role="status">{{ message }}</p>
  <StaleHint :show="saved" />
  <ImportCv ref="importer" />
</template>
