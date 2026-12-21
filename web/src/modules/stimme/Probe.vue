<script setup>
// The sample at the right of "Was dich ausmacht" and "Schreibstimme": the start of a cover letter in this voice. It is only written on a click;
// a sample from before the last change says so ("stale") and offers a new one. Marked sentences come from a rule, the legend names it.
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { api } from '../../api.js';
import { t, STATUS_GROUPS } from '../../i18n.js';
import { me } from './me.js';
import { saver } from './autosave.js';

const probe = ref(null);
const state = ref('load'); // load | none | ok | busy | err
const error = ref('');
const jobs = ref([]);
const target = ref(localStorage.getItem('jb.probeFor') ?? ''); // 'a:<application id>' | 'j:<job id>' | ''
const NUMBER = { usp: 1, closing: 2, opening: 3, salutation: 4 };

const open = computed(() => me.applications.filter((a) => STATUS_GROUPS.find((g) => g.id === 'work').statuses.includes(a.status)));
const options = computed(() => [
  ...open.value.map((a) => ({ value: `a:${a.id}`, label: [a.job_title, a.company_name].filter(Boolean).join(' · ') || a.id })),
  ...jobs.value.filter((j) => !me.applications.some((a) => a.job_id === j.id)).map((j) => ({ value: `j:${j.id}`, label: j.title })),
]);
watch(target, (v) => localStorage.setItem('jb.probeFor', v));

const paragraphs = computed(() => {
  const out = [];
  for (const s of probe.value?.segments ?? []) (out[s.paragraph] ??= []).push(s);
  return out.filter(Boolean);
});
const legend = computed(() => Object.keys(NUMBER).filter((k) => probe.value?.segments.some((s) => s.source === k)));
const problems = computed(() => (probe.value?.check.problems ?? []).map((p) => (p.rule === 'closing' ? t('sv_probeClosingR') : `„${p.found}“`)).join(', '));

async function load() {
  try {
    const saved = await api('/stimme/assist/probe');
    if (state.value === 'busy') return;
    probe.value = saved;
    state.value = 'ok';
  } catch (e) {
    if (state.value === 'busy') return;
    if (e.status === 404) (probe.value = null), (state.value = 'none');
    else if (state.value === 'load') (error.value = e.text), (state.value = 'err');
  }
}
async function write() {
  state.value = 'busy';
  const [kind, id] = target.value.split(':');
  try {
    probe.value = await api('/stimme/assist/probe', { method: 'POST', body: id ? { [kind === 'a' ? 'application_id' : 'job_id']: id } : {} });
    state.value = 'ok';
  } catch (e) {
    error.value = e.text;
    state.value = 'err';
  }
}

// a save changes what the sample was written from: one look after the last save
let timer = 0;
watch(() => saver.done, () => { clearTimeout(timer); timer = setTimeout(() => state.value === 'ok' && load(), 1500); });
onMounted(() => {
  load();
  api('/jobs').then((x) => {
    jobs.value = x;
    if (!options.value.some((o) => o.value === target.value)) target.value = '';
  }, () => {});
});
onUnmounted(() => clearTimeout(timer));
</script>

<template>
  <section class="card probe" :aria-label="t('sv_probeH')">
    <div class="phd"><b>{{ t('sv_probeH') }}</b><span class="mut">{{ t('sv_probeSub') }}</span></div>
    <p v-if="state === 'load'" class="mut pad" role="status">{{ t('loading') }}</p>
    <template v-else>
      <label class="for">{{ t('sv_probeFor') }}
        <select v-model="target"><option value="">{{ t('sv_probeAny') }}</option><option v-for="o in options" :key="o.value" :value="o.value">{{ o.label }}</option></select>
      </label>
      <div v-if="state === 'none'" class="nothing pad">
        <h2>{{ t('sv_probeEmptyH') }}</h2>
        <p class="mut">{{ t('sv_probeEmptyP') }}</p>
        <button type="button" class="p" @click="write">{{ t('sv_probeWrite') }}</button>
      </div>
      <p v-else-if="state === 'busy'" class="mut pad" role="status">{{ t('sv_probeBusy') }}</p>
      <div v-else-if="state === 'err'" class="perr" role="alert">
        <b>{{ t('sv_probeFailH') }}</b>
        <p>{{ error }} {{ t('sv_probeFailP') }}</p>
        <button type="button" @click="write">{{ t('sv_retry') }}</button> <a class="link" href="#/ai">{{ t('sv_aiSettings') }}</a>
      </div>
      <template v-else>
        <div class="letter">
          <p v-for="(p, i) in paragraphs" :key="i">
            <template v-for="(s, k) in p" :key="k">
              <template v-if="s.source"><mark class="mk" :title="t(`sv_leg_${s.source}`)">{{ s.text }}</mark><sup class="n" aria-hidden="true">{{ NUMBER[s.source] }}</sup></template><template v-else>{{ s.text }}</template>
            </template>
          </p>
        </div>
        <ul class="legend"><li v-for="k in legend" :key="k"><span class="n" aria-hidden="true">{{ NUMBER[k] }}</span><span>{{ t(`sv_leg_${k}`) }}</span></li></ul>
        <div v-if="probe.stale" class="pst warn" role="status"><span>⚠ {{ t('sv_probeStale') }}</span><button type="button" @click="write">{{ t('sv_probeRewriteBtn') }}</button></div>
        <div v-else class="pst" role="status">
          <span v-if="probe.check.problems.length" class="fail">⚠ {{ t('sv_probeProblem') }}: {{ problems }}</span>
          <span v-else><span class="okt">✓</span> {{ t('sv_probeHold') }} {{ probe.check.rules }} {{ t('sv_probeHold2') }}</span>
          <button type="button" class="link" @click="write">{{ t('sv_probeRewrite') }}</button>
        </div>
      </template>
    </template>
  </section>
</template>
