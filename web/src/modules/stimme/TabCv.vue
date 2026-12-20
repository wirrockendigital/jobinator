<script setup>
// Section "Lebenslauf": the stations as a list. Each finding stands at its station with "Beheben"; a gap sits between the two stations;
// a finding without a station is a narrow line on top. A station opens in a dialog (StationDialog); the eye saves at once.
import { computed, onUnmounted } from 'vue';
import { api } from '../../api.js';
import { me, cvUi } from './me.js';
import { autosave } from './autosave.js';
import { t, month as fmtMonth, period } from '../../i18n.js';
import { certLabel } from './certLabel.js';
import Ic from './Ic.vue';
import StationDialog from './StationDialog.vue';
import ChooseCert from './ChooseCert.vue';

// the dialog group a finding is about
const GROUP = { end_before_start: 'time', future_start: 'time', future_end: 'time', no_description: 'tasks', cert_unknown: 'cert', cert_missing: 'cert', cert_overdue: 'cert' };
const rows = computed(() => [
  ...me.findings.filter((f) => f.code === 'gap_now').map((f) => ({ gap: f })),
  ...me.stations.flatMap((s) => [{ station: s }, ...me.findings.filter((f) => f.code === 'gap' && f.station_id === s.id).map((f) => ({ gap: f }))]),
]);
const general = computed(() => me.findings.filter((f) => f.code === 'person_missing'));
const hits = (s) => me.findings.filter((f) => f.station_id === s.id && f.code !== 'gap');
const title = (s) => s.role || s.company || t(`kind_${s.kind}`);
const sub = (s) => [s.role && s.company, s.place].filter(Boolean).join(', ');
const hide = (s) => { const hidden = (s.hidden = s.hidden ? 0 : 1); autosave(`hide-${s.id}`, () => api(`/stimme/stations/${s.id}`, { method: 'PATCH', body: { hidden } }), { wait: 0 }); };
const open = (s, jump = '') => { cvUi.dialog = { station: s, jump }; };
const add = (station = {}) => { cvUi.dialog = { station: { id: null, kind: 'job', ...station } }; };
const fromGap = (f, kind) => add({ kind, start: f.data.from, end: f.code === 'gap_now' ? '' : f.data.to });
onUnmounted(() => Object.assign(cvUi, { dialog: null, choose: false }));
</script>

<template>
  <p v-for="f in general" :key="f.code" class="alert">⚠ {{ t(`chk_${f.code}`) }} <a class="fix" href="#/me/person">{{ t('me_fix') }}</a></p>

  <div v-if="!me.stations.length" class="card empty">
    <h2>{{ t('me_cvEmptyH') }}</h2>
    <p>{{ t('me_cvEmptyP') }}</p>
    <div><button type="button" class="p" @click="add()">{{ t('me_addStationFull') }}</button><button type="button" @click="cvUi.choose = true">{{ t('me_fromCert') }}</button></div>
  </div>
  <div v-else class="card cvlist">
    <template v-for="(r, i) in rows" :key="r.station?.id ?? `gap-${i}`">
      <div v-if="r.station" class="cvrow" :class="{ hid: r.station.hidden }">
        <button type="button" class="eye" :class="{ off: r.station.hidden }" :aria-pressed="!!r.station.hidden" :title="r.station.hidden ? t('me_show') : t('me_hide')"
          :aria-label="`${r.station.hidden ? t('me_show') : t('me_hide')}: ${title(r.station)}`" @click="hide(r.station)"><Ic :name="r.station.hidden ? 'off' : 'cv'" /></button>
        <span class="when">{{ period(r.station) }}</span>
        <div class="body">
          <button type="button" class="open" @click="open(r.station)"><b>{{ title(r.station) }}</b><span v-if="sub(r.station)">{{ sub(r.station) }}</span></button>
          <div class="meta">
            <span v-if="r.station.hidden" class="tag">{{ t('me_notInDocs') }}</span>
            <span class="tag" :class="`g-${certLabel(r.station).group}`">{{ certLabel(r.station).text }}</span>
            <template v-for="f in hits(r.station)" :key="f.code">
              <span class="hit">⚠ {{ t(`chk_${f.code}`) }}</span><button type="button" class="fix" @click="open(r.station, GROUP[f.code])">{{ t('me_fix') }}</button>
            </template>
          </div>
        </div>
        <button type="button" class="more" :aria-label="`${t('edit')}: ${title(r.station)}`" @click="open(r.station)">⋯</button>
      </div>
      <div v-else class="cvgap">
        <span><b>{{ t('me_gap') }}</b> {{ fmtMonth(r.gap.data.from) }}<template v-if="r.gap.data.to"> – {{ fmtMonth(r.gap.data.to) }}</template> · {{ r.gap.data.months }} {{ t('me_months') }}</span>
        <button type="button" class="fix" @click="fromGap(r.gap, 'training')">{{ t('me_gapTraining') }}</button>
        <button type="button" class="fix" @click="fromGap(r.gap, 'break')">{{ t('me_gapBreak') }}</button>
      </div>
    </template>
  </div>

  <StationDialog v-if="cvUi.dialog" :key="cvUi.dialog.station.id ?? 'new'" v-bind="cvUi.dialog" @close="cvUi.dialog = null" />
  <ChooseCert v-if="cvUi.choose" @close="cvUi.choose = false" />
</template>
