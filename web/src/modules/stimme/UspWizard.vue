<script setup>
// The guided way to "Was dich ausmacht": five steps. Answers are kept on this device ("Später weitermachen"); the AI only proposes (nothing is saved
// before "Kernsatz übernehmen"). Without an AI the answers stay and the person writes the core statement.
import { computed, onMounted, reactive, ref } from 'vue';
import { api } from '../../api.js';
import { t } from '../../i18n.js';
import { openPane } from '../../pane.js';
import { edit, me } from './me.js';
import { guideDraft, keep, sv } from './voice.js';
import ImportDoc from './ImportDoc.vue';
import PickList from './PickList.vue';
import Wizard from './Wizard.vue';

const d = edit.profile.usp_doc;
// the answers: ticked texts, the text of step 2, the example (project id and keywords), what to bring today; the step is kept too
const { draft: ans, clear } = guideDraft('jb.uspGuide', { step: 1, perspectives: [...d.perspectives], principles: [...d.principles], questions_text: d.questions.join('\n'), project: '', keywords: '', today: d.today,
  core: { cores: null, summary: '', short: '', questions: [], pick: 0, own: false, text: '', key: '' } });

const busy = ref(false);
const error = ref('');
const prop = reactive({ perspectives: null, principles: null, perspectivesError: '', principlesError: '' }); // null: not asked or waiting
const core = ans.core;
const coreBusy = ref(false);
const coreError = ref('');
const projects = computed(() => me.projects.filter((x) => !x.hidden && !me.stations.some((s) => s.id === x.station_id && s.hidden)));
const answers = () => ({ perspectives: ans.perspectives, principles: ans.principles, questions_text: ans.questions_text,
  project_id: projects.value.some((x) => x.id === ans.project) ? ans.project : '', example: ans.keywords.trim(), today: ans.today });

const ask = async (key, path, done) => {
  prop[`${key}Error`] = '';
  prop[key] = null;
  try { prop[key] = done(await api(`/stimme/assist/${path}`, { method: 'POST', body: {} })); } catch (e) { prop[`${key}Error`] = e.text; prop[key] = []; }
};
const askPerspectives = () => ask('perspectives', 'perspectives', (r) => r.perspectives);
const askPrinciples = () => ask('principles', 'principles', (r) => r.principles.map((text) => ({ text })));

async function askCore() {
  Object.assign(core, { cores: null, pick: 0, key: JSON.stringify(answers()) });
  coreError.value = '';
  coreBusy.value = true;
  try {
    const r = await api('/stimme/assist/core', { method: 'POST', body: { answers: answers() } });
    Object.assign(core, { cores: r.cores, summary: r.summary, short: r.short, questions: r.questions, own: false });
  } catch (e) {
    coreError.value = e.text;
  } finally {
    coreBusy.value = false;
  }
}

// each step asks what it needs once, when it is reached
function enter() {
  if (ans.step === 1 && !prop.perspectives) askPerspectives();
  if (ans.step === 2 && !prop.principles) askPrinciples();
  if (ans.step === 5 && (!core.own && (!core.cores || core.key !== JSON.stringify(answers())))) askCore();
}
onMounted(() => { sv.force.usp = true; enter(); });
const go = (n) => { error.value = ''; ans.step = n; enter(); };

const chosen = computed(() => (core.own ? core.text : core.cores?.[core.pick]?.text ?? '').trim());
async function take() {
  error.value = '';
  if (!chosen.value) return (error.value = t('sv_w5Need'));
  busy.value = true;
  const lines = ans.questions_text.split('\n').map((x) => x.trim()).filter(Boolean);
  try {
    // a core from the AI brings summary, short form and questions; written by hand, what is there stays and the typed questions count
    const generated = core.cores && !core.own;
    await keep('usp', { usp: chosen.value, usp_doc: { perspectives: ans.perspectives, principles: ans.principles, questions: generated ? core.questions : lines, today: ans.today.trim(),
      summary: generated ? core.summary : d.summary, short: generated ? core.short : d.short } }, [t('sv_ch_core'), t('sv_ch_answers')]);
    clear();
    sv.force.usp = false;
  } catch (e) {
    error.value = `${t('sv_w5Fail')}: ${e.text}`;
  }
  busy.value = false;
}
const importer = () => openPane(ImportDoc, { title: t('sv_impTitle') });
const kind = t('me_sec_ausmacht');
</script>

<template>
  <Wizard v-if="ans.step === 1" :kind="kind" :step="1" :of="5" :title="t('sv_w1H')" :why="t('sv_w1P')" :error="error" @next="go(2)">
    <p v-if="prop.perspectives === null" class="mut" role="status">{{ t('sv_waiting') }}</p>
    <div v-else-if="prop.perspectivesError" class="errbox" role="alert"><b>{{ prop.perspectivesError }}</b><p><button type="button" @click="askPerspectives">{{ t('sv_retry') }}</button></p></div>
    <PickList v-model="ans.perspectives" :items="prop.perspectives ?? []" :add="t('sv_w1Add')" />
    <p class="alt"><button type="button" class="link" @click="importer">{{ t('sv_import') }}</button> · <button type="button" class="link" @click="sv.skip.usp = true">{{ t('sv_skip') }}</button></p>
  </Wizard>

  <Wizard v-else-if="ans.step === 2" :kind="kind" :step="2" :of="5" :title="t('sv_w2H')" :why="t('sv_w2P')" @back="go(1)" @next="go(3)">
    <p v-if="prop.principles === null" class="mut" role="status">{{ t('sv_waiting') }}</p>
    <div v-else-if="prop.principlesError" class="errbox" role="alert"><b>{{ prop.principlesError }}</b><p><button type="button" @click="askPrinciples">{{ t('sv_retry') }}</button></p></div>
    <PickList v-model="ans.principles" :items="prop.principles ?? []" :add="t('sv_w2Add')" />
    <div class="field mt"><label for="sv-q">{{ t('sv_w2Q') }} <span class="mut">({{ t('optional') }})</span></label><p class="hint">{{ t('sv_w2QD') }}</p><textarea id="sv-q" v-model="ans.questions_text" rows="3" /></div>
  </Wizard>

  <Wizard v-else-if="ans.step === 3" :kind="kind" :step="3" :of="5" :title="t('sv_w3H')" :why="t('sv_w3P')" @back="go(2)" @next="go(4)">
    <div v-if="projects.length" class="field"><label for="sv-p">{{ t('sv_w3Project') }}</label>
      <select id="sv-p" v-model="ans.project"><option value="">{{ t('sv_w3None') }}</option><option v-for="x in projects" :key="x.id" :value="x.id">{{ x.title }}</option></select></div>
    <div class="field"><label for="sv-k">{{ t('sv_w3Keys') }}</label><textarea id="sv-k" v-model="ans.keywords" rows="4" /></div>
  </Wizard>

  <Wizard v-else-if="ans.step === 4" :kind="kind" :step="4" :of="5" :title="t('sv_w4H')" :why="t('sv_w4P')" @back="go(3)" @next="go(5)">
    <div class="field"><label for="sv-t">{{ t('sv_today') }}</label><textarea id="sv-t" v-model="ans.today" rows="5" /></div>
  </Wizard>

  <Wizard v-else :kind="kind" :step="5" :of="5" :title="t('sv_w5H')" :why="coreError ? '' : t('sv_w5P')" :next="t('sv_w5Take')" :busy="busy || coreBusy" :error="error" @back="go(4)" @next="take">
    <p v-if="coreBusy" class="mut" role="status">{{ t('sv_waiting') }}</p>
    <div v-else-if="coreError && !core.own" class="errbox" role="alert">
      <b>{{ t('sv_w5FailH') }}</b>
      <p>{{ coreError }} {{ t('sv_w5FailP') }}</p>
      <div class="acts"><button type="button" @click="askCore">{{ t('sv_retry') }}</button><button type="button" class="link" @click="core.own = true">{{ t('sv_w5SelfOnly') }}</button></div>
    </div>
    <template v-else-if="core.cores && !core.own">
      <label v-for="(c, i) in core.cores" :key="i" class="opt" :class="{ on: core.pick === i }">
        <input v-model="core.pick" type="radio" name="sv-core" class="vh" :value="i" /><span class="rd" aria-hidden="true" />
        <span>{{ c.text }}<span v-if="c.why" class="why">{{ c.why }}</span></span>
      </label>
      <p class="mut sm"><button type="button" class="link" @click="askCore">{{ t('sv_w5Own') }}</button> · <button type="button" class="link" @click="core.own = true">{{ t('sv_w5Self') }}</button></p>
    </template>
    <div v-if="core.own" class="field"><label for="sv-own">{{ t('sv_ownText') }}</label><textarea id="sv-own" v-model="core.text" rows="3" /><button v-if="core.cores" type="button" class="link" @click="core.own = false">{{ t('sv_back') }}</button></div>
  </Wizard>
</template>
