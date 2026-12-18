<script setup>
// Section "Lebenslauf": the check on top, the timeline (a gap sits right below the station that follows it), stations open in place.
import { ref, computed, watch, nextTick } from 'vue';
import { api } from '../../api.js';
import { me } from './me.js';
import { autosave } from './autosave.js';
import { t, month as fmtMonth, period } from '../../i18n.js';
import { certLabel } from './certLabel.js';
import Station from './Station.vue';
import Entry from './Entry.vue';
import Proposal from './Proposal.vue';

const draft = ref(null); // a station being typed, not saved yet (or just saved: then it keeps its editor until closed)
const fromCert = ref(false);
const pick = ref('');
const proposal = ref(null); // a station read from a certificate, not saved yet
const message = ref('');
const busy = ref(false);
const certFiles = computed(() => me.attachments.filter((a) => a.type === 'zeugnis'));

const rows = computed(() => [
  ...me.findings.filter((f) => f.code === 'gap_now').map((f) => ({ gap: f })),
  ...me.stations.flatMap((s) => [{ station: s }, ...me.findings.filter((f) => f.code === 'gap' && f.station_id === s.id).map((f) => ({ gap: f }))]),
]);
const name = (s) => [s.role, s.company].filter(Boolean).join(', ') || t(`kind_${s.kind}`);
const title = (s) => s.role || s.company || t(`kind_${s.kind}`);
const sub = (s) => [s.role && s.company, s.place].filter(Boolean).join(', ');
const hits = (s) => me.findings.filter((f) => f.station_id === s.id && f.code !== 'gap').length;
const toggle = (s) => { me.open = me.open === s.id ? null : s.id; };
// the eye answers at once; the value is fixed on the click, so a second click before the save sends the reverse
const hide = (s) => { const to = (s.hidden = s.hidden ? 0 : 1); autosave(`hide-${s.id}`, () => api(`/stimme/stations/${s.id}`, { method: 'PATCH', body: { hidden: to } }), { wait: 0 }); };
watch(() => me.open, (id) => id && setTimeout(() => document.getElementById(`st-${id}`)?.scrollIntoView({ block: 'center' }), 50), { immediate: true });
const current = computed(() => me.stations.find((s) => s.id === draft.value?.id) ?? draft.value);
const add = () => { draft.value = { id: null, kind: 'job', start: '', end: '' }; me.open = null; };
const created = (id) => { draft.value = { ...draft.value, id }; };
const gone = () => { draft.value = null; me.open = null; };

// "Beheben" on a finding: open the station, the person, or start the first station
function fix(f) {
  if (f.station_id) me.open = f.station_id;
  else if (f.code === 'person_missing') me.section = 'person';
  else if (f.code === 'no_stations') add();
  else nextTick(() => document.querySelector('.gap')?.scrollIntoView({ block: 'center' }));
}
const finding = (f) => `${t(`chk_${f.code}`)}${f.data?.from ? ` (${fmtMonth(f.data.from)}${f.data.to ? ` – ${fmtMonth(f.data.to)}` : ''})` : ''}${f.station_id && f.code !== 'gap' ? ` · ${name(me.stations.find((s) => s.id === f.station_id) ?? {})}` : ''}`;

async function gap(f, kind) {
  message.value = '';
  try {
    const end = f.data.to ?? new Date().toLocaleDateString('sv').slice(0, 7);
    me.open = (await api('/stimme/stations', { method: 'POST', body: { kind, start: f.data.from, end: f.code === 'gap_now' ? '' : end } })).id;
  } catch (e) {
    message.value = e.text;
  }
}
async function propose() {
  busy.value = true;
  message.value = '';
  try {
    proposal.value = await api('/stimme/stations/from-certificate', { method: 'POST', body: { attachment_id: pick.value } });
    fromCert.value = false;
  } catch (e) {
    message.value = e.text;
  }
  busy.value = false;
}
async function take() {
  try {
    me.open = (await api('/stimme/stations', { method: 'POST', body: proposal.value })).id;
    proposal.value = null;
  } catch (e) {
    message.value = e.text;
  }
}
const proposalText = (p) => [`${period(p)} · ${name(p)}`, p.description].filter(Boolean).join(' – ');
</script>

<template>
  <div v-if="me.findings.length" class="mecheck">
    <h3>{{ t('me_check') }}</h3>
    <ul class="checks">
      <li v-for="(f, i) in me.findings" :key="i" :class="f.level">
        <span class="grow">{{ finding(f) }}</span>
        <button type="button" @click="fix(f)">{{ t('me_fix') }}</button>
      </li>
    </ul>
  </div>
  <p v-else-if="me.stations.length" class="mut">{{ t('me_checkOk') }}</p>

  <p v-if="!me.stations.length && !draft" class="mut">{{ t('me_noStationsText') }}</p>
  <Proposal v-if="proposal" :title="t('me_proposal')" :neu="proposalText(proposal)" @take="take" @drop="proposal = null" />
  <template v-for="(r, i) in rows" :key="r.station?.id ?? `gap-${i}`">
    <Entry v-if="r.station && r.station.id !== draft?.id" :id="`st-${r.station.id}`" :hidden="!!r.station.hidden" :open="me.open === r.station.id"
      :when="period(r.station)" :title="title(r.station)" :sub="sub(r.station)" @hide="hide(r.station)" @toggle="toggle(r.station)">
      <template #tags>
        <span class="tag" :class="`g-${certLabel(r.station).group}`">{{ certLabel(r.station).text }}</span>
        <span v-if="hits(r.station)" class="tag w">⚠ {{ hits(r.station) }}</span>
      </template>
      <Station :station="r.station" @gone="gone" />
    </Entry>
    <div v-else-if="r.gap" class="gap">
      <p><b>{{ t('me_gap') }}</b> {{ fmtMonth(r.gap.data.from) }}<template v-if="r.gap.data.to"> – {{ fmtMonth(r.gap.data.to) }}</template> · {{ r.gap.data.months }} {{ t('me_months') }}</p>
      <p class="inline"><button type="button" @click="gap(r.gap, 'training')">{{ t('me_gapTraining') }}</button> <button type="button" @click="gap(r.gap, 'break')">{{ t('me_gapBreak') }}</button></p>
    </div>
  </template>

  <article v-if="draft" class="st-new">
    <h3>{{ draft.id ? t('me_station') : t('me_newStation') }}</h3>
    <Station key="draft" :station="current" @created="created" @gone="gone" />
    <p><button type="button" @click="draft = null">{{ t('me_done') }}</button></p>
  </article>
  <p v-else class="inline addst">
    <button type="button" @click="add">{{ t('me_addStationFull') }}</button>
    <button type="button" @click="fromCert = !fromCert">{{ t('me_addFromCert') }}</button>
  </p>
  <div v-if="fromCert" class="note">
    <p v-if="!certFiles.length" class="mut">{{ t('me_noCertFiles') }}</p>
    <div v-else class="inline">
      <label>{{ t('me_certPick') }} <select v-model="pick"><option value="">–</option><option v-for="a in certFiles" :key="a.id" :value="a.id">{{ a.title }}</option></select></label>
      <button type="button" :disabled="!pick || busy" @click="propose">{{ busy ? t('me_aiWorking') : t('me_look') }}</button>
    </div>
  </div>
  <p role="status">{{ message }}</p>
</template>
