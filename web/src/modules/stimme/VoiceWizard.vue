<script setup>
// The guided way to "Schreibstimme": 1 own texts (optional), 2 rate three openings, 3 salutation, sign-off and closing sentence, 4 take the proposed rules.
// Nothing is kept before the last button; it then saves the voice and makes the first version.
import { onMounted, ref, toRefs } from 'vue';
import { api } from '../../api.js';
import { t } from '../../i18n.js';
import { openPane } from '../../pane.js';
import { edit } from './me.js';
import { apply, describe, guideDraft, keep, sv, textsLoad } from './voice.js';
import ImportDoc from './ImportDoc.vue';
import Proposal from './Proposal.vue';
import TextPanel from './TextPanel.vue';
import Wizard from './Wizard.vue';

const kind = t('me_sec_stimme');
const REASONS = ['phrase', 'formal', 'subject', 'casual', 'timid'];
const DEFAULT_CLOSING = t('sv_defaultClosing');
const p = edit.profile;
const { draft, clear } = guideDraft('jb.voiceGuide', { step: 1, form: {
  salutation: p.salutation, signoff: p.signoff, salutation_named: p.voice.salutation_named, closing: p.voice.closing,
}, open: { list: null, error: '', votes: [] }, sug: { items: null, notes: [] } });
const { step } = toRefs(draft);
const { form, open, sug } = draft;
const busy = ref(false);
const error = ref('');

onMounted(async () => {
  sv.force.voice = true;
  if (step.value === 4) await textsLoad();
  else textsLoad();
  enter();
});
async function askOpenings() {
  busy.value = true;
  Object.assign(open, { list: null, error: '' });
  try {
    open.list = (await api('/stimme/assist/openings', { method: 'POST', body: {} })).openings;
    open.votes = open.list.map(() => ({ fits: null, reasons: [], own: '' }));
  } catch (e) {
    open.error = e.text;
  } finally {
    busy.value = false;
  }
}
const reasonOf = (x) => (REASONS.includes(x) ? t(`sv_r_${x}`) : x);
const toggleReason = (vote, r) => { vote.reasons = vote.reasons.includes(r) ? vote.reasons.filter((x) => x !== r) : [...vote.reasons, r]; };
function addReason(vote) {
  const r = vote.own.trim();
  vote.own = '';
  if (r && !vote.reasons.includes(r)) vote.reasons.push(r);
}

function enter() {
  if (step.value === 2 && !open.list && !open.error) askOpenings();
  if (step.value === 4) askSuggestions();
}
function go(n) {
  error.value = '';
  step.value = n;
  enter();
}
function leaveVotes() {
  if (open.list && open.votes.some((x) => x.fits === null)) return (error.value = t('sv_voteNeed'));
  go(3);
}
function leaveSalutation() {
  go(4);
}

// proposals: from the votes (once) and, if own texts exist, from the style read; one failing does not stop the other
async function askSuggestions() {
  const votes = open.list?.map((o, i) => ({ text: o.text, fits: !!open.votes[i].fits, reasons: open.votes[i].fits ? [] : open.votes[i].reasons.map(reasonOf) }));
  const key = JSON.stringify([votes, sv.texts?.map((x) => x.id)]);
  if (sug.items && sug.key === key) return;
  const previous = sug.items ?? [];
  sug.items = null;
  sug.notes = [];
  const jobs = [];
  if (votes) {
    jobs.push(api('/stimme/assist/openings/votes', { method: 'POST', body: { votes } }));
  }
  if (sv.texts?.length) jobs.push(api('/stimme/assist/style', { method: 'POST', body: {} }));
  busy.value = true;
  const done = await Promise.allSettled(jobs);
  busy.value = false;
  sug.items = done.flatMap((r) => (r.status === 'fulfilled' ? r.value.suggestions : [])).map((s) => ({
    ...s, done: previous.find((x) => x.type === s.type && JSON.stringify(x.value) === JSON.stringify(s.value))?.done ?? '',
  }));
  sug.key = key;
  sug.notes = done.filter((r) => r.status === 'rejected').map((r) => r.reason.text);
}
async function finish() {
  error.value = '';
  busy.value = true;
  const voice = JSON.parse(JSON.stringify(edit.profile.voice));
  const { salutation, signoff, salutation_named, closing } = form;
  Object.assign(voice, { salutation_named, closing: closing.trim() || DEFAULT_CLOSING });
  const taken = (sug.items ?? []).filter((s) => s.done === 'taken').map((s) => apply(s, voice));
  try {
    await keep('voice', { voice, salutation: salutation.trim(), signoff }, [t('sv_ch_setup'), ...taken]);
    clear();
    sv.force.voice = false;
  } catch (e) {
    error.value = `${t('sv_v4Fail')}: ${e.text}`;
  }
  busy.value = false;
}
const importer = () => openPane(ImportDoc, { title: t('sv_impTitle') });
</script>

<template>
  <Wizard v-if="step === 1" :kind="kind" :step="1" :of="4" :title="t('sv_v1H')" :why="t('sv_v1P')" @next="go(2)">
    <div v-if="sv.texts?.length" class="rows"><div v-for="x in sv.texts" :key="x.id" class="rw"><span>{{ x.title }} <span class="mut">· {{ x.words }} {{ t('sv_words') }}</span></span></div></div>
    <button type="button" @click="openPane(TextPanel, { title: t('sv_addText') })">{{ t('sv_addText') }}</button>
    <p class="alt"><button type="button" class="link" @click="importer">{{ t('sv_import') }}</button> · <button type="button" class="link" @click="sv.skip.voice = true">{{ t('sv_skip') }}</button></p>
  </Wizard>

  <Wizard v-else-if="step === 2" :kind="kind" :step="2" :of="4" :title="t('sv_v2H')" :why="open.error ? '' : t('sv_v2P')" :busy="busy" :error="error" @back="go(1)" @next="leaveVotes">
    <p v-if="!open.list && !open.error" class="mut" role="status">{{ t('sv_waiting') }}</p>
    <div v-else-if="open.error" class="errbox" role="alert">
      <b>{{ t('sv_v2FailH') }}</b><p>{{ open.error }} {{ t('sv_v2FailP') }}</p>
      <div class="acts"><button type="button" @click="askOpenings">{{ t('sv_retry') }}</button><button type="button" class="link" @click="go(3)">{{ t('sv_skipStep') }}</button></div>
    </div>
    <div v-for="(o, i) in open.list" :key="i" class="vote">
      <p class="q">„{{ o.text }}“</p>
      <div class="vb" role="group" :aria-label="o.text">
        <button type="button" :class="{ sel: open.votes[i].fits === true }" :aria-pressed="open.votes[i].fits === true" @click="open.votes[i].fits = true">{{ t('sv_isMe') }}</button>
        <button type="button" :class="{ sel: open.votes[i].fits === false }" :aria-pressed="open.votes[i].fits === false" @click="open.votes[i].fits = false">{{ t('sv_isNotMe') }}</button>
      </div>
      <div v-if="open.votes[i].fits === false" class="reasons">
        <button v-for="r in [...REASONS, ...open.votes[i].reasons.filter((x) => !REASONS.includes(x))]" :key="r" type="button" class="chip" :class="{ on: open.votes[i].reasons.includes(r) }" :aria-pressed="open.votes[i].reasons.includes(r)" @click="toggleReason(open.votes[i], r)">{{ reasonOf(r) }}</button>
        <input v-model="open.votes[i].own" :aria-label="t('sv_ownReason')" :placeholder="t('sv_ownReason')" @keydown.enter.prevent="addReason(open.votes[i])" @blur="addReason(open.votes[i])" />
      </div>
    </div>
  </Wizard>

  <Wizard v-else-if="step === 3" :kind="kind" :step="3" :of="4" :title="t('sv_v3H')" :why="t('sv_v3P')" @back="go(2)" @next="leaveSalutation">
    <div class="field"><label for="sv-s1">{{ t('sv_salPlain') }}</label><input id="sv-s1" v-model="form.salutation" /></div>
    <div class="field"><label for="sv-s2">{{ t('sv_salNamed') }}</label><input id="sv-s2" v-model="form.salutation_named" /></div>
    <div class="field"><label for="sv-s3">{{ t('sv_signoff') }}</label><input id="sv-s3" v-model="form.signoff" /></div>
    <div class="field"><label for="sv-s4">{{ t('sv_closing') }}</label><input id="sv-s4" v-model="form.closing" :placeholder="DEFAULT_CLOSING" /></div>
  </Wizard>

  <Wizard v-else :kind="kind" :step="4" :of="4" :title="t('sv_v4H')" :why="t('sv_v4P')" :next="t('sv_v4Finish')" :busy="busy" :error="error" @back="go(3)" @next="finish">
    <p v-if="!sug.items" class="mut" role="status">{{ t('sv_waiting') }}</p>
    <template v-else>
      <p v-for="n in sug.notes" :key="n" class="errm" role="alert"><span aria-hidden="true">⚠</span> {{ n }}</p>
      <p v-if="!sug.items.length" class="mut">{{ t('sv_v4None') }}</p>
      <template v-for="(s, i) in sug.items" :key="i">
        <Proposal v-if="!s.done" :title="describe(s).title" :old="describe(s).old" :neu="describe(s).neu" @take="s.done = 'taken'" @drop="s.done = 'dropped'" />
        <p v-else class="mut"><b>{{ describe(s).title }}</b>: {{ t(s.done === 'taken' ? 'sv_taken' : 'sv_dropped') }}</p>
      </template>
    </template>
  </Wizard>
</template>
