<script setup>
// The guided way to "Schreibstimme": 1 own texts (optional), 2 rate three openings, 3 salutation, sign-off and closing sentence, 4 take the proposed rules.
// Nothing is kept before the last button; it then saves the voice and makes the first version.
import { onMounted, reactive, ref } from 'vue';
import { api } from '../../api.js';
import { t } from '../../i18n.js';
import { openPane } from '../../pane.js';
import { edit } from './me.js';
import { apply, describe, keep, sv, textsLoad } from './voice.js';
import ImportDoc from './ImportDoc.vue';
import Proposal from './Proposal.vue';
import TextPanel from './TextPanel.vue';
import Wizard from './Wizard.vue';

const kind = t('me_sec_stimme');
const REASONS = ['phrase', 'formal', 'subject', 'casual', 'timid'];
const DEFAULT_CLOSING = 'Über ein persönliches Gespräch würde ich mich sehr freuen.';
const step = ref(1);
const busy = ref(false);
const error = ref('');
const v = edit.profile.voice;
const open = reactive({ list: null, error: '', votes: [] }); // list: [{ text, kind }]; votes: [{ fits: null | bool, reasons: [], own: '' }]
const sug = reactive({ items: null, notes: [] });
const taken = [];

onMounted(textsLoad);
async function askOpenings() {
  Object.assign(open, { list: null, error: '' });
  try {
    open.list = (await api('/stimme/assist/openings', { method: 'POST', body: {} })).openings;
    open.votes = open.list.map(() => ({ fits: null, reasons: [], own: '' }));
  } catch (e) {
    open.error = e.text;
  }
}
const reasonOf = (x) => (REASONS.includes(x) ? t(`sv_r_${x}`) : x);
const toggleReason = (vote, r) => { vote.reasons = vote.reasons.includes(r) ? vote.reasons.filter((x) => x !== r) : [...vote.reasons, r]; };
function addReason(vote) {
  const r = vote.own.trim();
  vote.own = '';
  if (r && !vote.reasons.includes(r)) vote.reasons.push(r);
}

function go(n) {
  error.value = '';
  step.value = n;
  if (n === 2 && !open.list && !open.error) askOpenings();
  if (n === 4) askSuggestions();
}
function leaveVotes() {
  if (open.list && open.votes.some((x) => x.fits === null)) return (error.value = t('sv_voteNeed'));
  sug.items = null; // the proposals follow the votes
  go(3);
}
function leaveSalutation() {
  edit.profile.salutation = edit.profile.salutation.trim();
  if (!v.closing.trim()) v.closing = DEFAULT_CLOSING;
  go(4);
}

// proposals: from the votes (once) and, if own texts exist, from the style read; one failing does not stop the other
async function askSuggestions() {
  if (sug.items) return;
  sug.notes = [];
  const jobs = [];
  if (open.list) {
    jobs.push(api('/stimme/assist/openings/votes', { method: 'POST', body: { votes: open.list.map((o, i) => ({ text: o.text, fits: !!open.votes[i].fits, reasons: open.votes[i].reasons.map(reasonOf) })) } }));
  }
  if (sv.texts?.length) jobs.push(api('/stimme/assist/style', { method: 'POST', body: {} }));
  busy.value = true;
  const done = await Promise.allSettled(jobs);
  busy.value = false;
  sug.items = done.flatMap((r) => (r.status === 'fulfilled' ? r.value.suggestions : [])).map((s) => reactive({ ...s, done: '' }));
  sug.notes = done.filter((r) => r.status === 'rejected').map((r) => r.reason.text);
}
function take(s) {
  s.done = 'taken';
  taken.push(apply(s));
}

async function finish() {
  error.value = '';
  busy.value = true;
  const p = edit.profile;
  try {
    await keep('voice', { voice: { ...v, never: v.never.filter(Boolean) }, salutation: p.salutation, signoff: p.signoff }, [t('sv_ch_setup'), ...taken]);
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

  <Wizard v-else-if="step === 2" :kind="kind" :step="2" :of="4" :title="t('sv_v2H')" :why="open.error ? '' : t('sv_v2P')" :error="error" @back="go(1)" @next="leaveVotes">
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
    <div class="field"><label for="sv-s1">{{ t('sv_salPlain') }}</label><input id="sv-s1" v-model="edit.profile.salutation" /></div>
    <div class="field"><label for="sv-s2">{{ t('sv_salNamed') }}</label><input id="sv-s2" v-model="v.salutation_named" /></div>
    <div class="field"><label for="sv-s3">{{ t('sv_signoff') }}</label><input id="sv-s3" v-model="edit.profile.signoff" /></div>
    <div class="field"><label for="sv-s4">{{ t('sv_closing') }}</label><input id="sv-s4" v-model="v.closing" :placeholder="DEFAULT_CLOSING" /></div>
  </Wizard>

  <Wizard v-else :kind="kind" :step="4" :of="4" :title="t('sv_v4H')" :why="t('sv_v4P')" :next="t('sv_v4Finish')" :busy="busy" :error="error" @back="go(3)" @next="finish">
    <p v-if="!sug.items" class="mut" role="status">{{ t('sv_waiting') }}</p>
    <template v-else>
      <p v-for="n in sug.notes" :key="n" class="errm" role="alert"><span aria-hidden="true">⚠</span> {{ n }}</p>
      <p v-if="!sug.items.length" class="mut">{{ t('sv_v4None') }}</p>
      <template v-for="(s, i) in sug.items" :key="i">
        <Proposal v-if="!s.done" :title="describe(s).title" :old="describe(s).old" :neu="describe(s).neu" @take="take(s)" @drop="s.done = 'dropped'" />
        <p v-else class="mut"><b>{{ describe(s).title }}</b>: {{ t(s.done === 'taken' ? 'sv_taken' : 'sv_dropped') }}</p>
      </template>
    </template>
  </Wizard>
</template>
