<script setup>
// "Schreibstimme": how the AI writes for you. Everything saves by itself. A change that works like a rule (a switch, a phrase, a pair, a sentence)
// is kept as a version with a sentence saying what changed; typing alone is not. Open questions learned from edited drafts stand on top.
import { computed, onMounted, ref } from 'vue';
import { api } from '../../api.js';
import { fmt, t } from '../../i18n.js';
import { openPane } from '../../pane.js';
import Chips from '../../Chips.vue';
import ListState from '../../ListState.vue';
import Segmented from '../../Segmented.vue';
import { edit, me, ruleCount } from './me.js';
import { apply, describe, saveArea, sv, textsLoad } from './voice.js';
import { settle } from './autosave.js';
import Field from './Field.vue';
import Proposal from './Proposal.vue';
import TextPanel from './TextPanel.vue';
import VersionsPanel from './VersionsPanel.vue';

const p = computed(() => edit.profile);
const v = computed(() => p.value.voice);
const version = computed(() => me.versions.find((x) => x.kind === 'voice'));
const RULES = ['evidence', 'no_retell', 'true_only', 'conditional'];
const option = (kind, values) => values.map((value) => ({ value, label: t(`sv_${kind}_${value}`) }));
const typed = () => saveArea('voice');
const ruled = (change) => saveArea('voice', change);
const onRule = (key) => ruled(`${t(v.value.rules[key] ? 'sv_ch_ruleOn' : 'sv_ch_ruleOff')}: ${t(`sv_rule_${key}`)}`);

// never: chips; the change says which phrase came or went
function setNever(next) {
  const added = next.find((w) => !v.value.never.includes(w));
  const removed = v.value.never.find((w) => !next.includes(w));
  v.value.never = next;
  ruled(added ? `„${added}“ ${t('sv_ch_neverAdd')}` : `„${removed}“ ${t('sv_ch_neverDel')}`);
}
const addPair = () => v.value.prefer.push({ yes: '', no: '', note: '' });
const dropPair = (i) => { const [x] = v.value.prefer.splice(i, 1); ruled(`${t('sv_ch_preferDel')}: „${x.yes}“`); };
const addStep = () => v.value.structure.push('');
const dropStep = (i) => { v.value.structure.splice(i, 1); ruled(t('sv_ch_structure')); };

// open questions: "Als Regel" takes it into the voice (the server makes the version), "Nur dort" only closes the question
const learnText = (l) => (l.kind === 'never' ? `„${l.yes}“ ${t('sv_learnNever')}` : `${t('sv_learnPrefer')} „${l.yes}“ ${t('sv_learnInstead')} „${l.no}“`);
const learnError = ref('');
const resolving = ref(false);
async function resolve(l, as) {
  learnError.value = '';
  resolving.value = true;
  try {
    if (as === 'rule') await settle('sv-voice');
    await api(`/stimme/learn/${l.id}/resolve`, { method: 'POST', body: { as } });
    me.learn = me.learn.filter((x) => x.id !== l.id);
    if (as === 'rule') {
      me.profile = await api('/stimme/profile');
      v.value.never = [...me.profile.voice.never];
      v.value.prefer = me.profile.voice.prefer.map((x) => ({ ...x }));
    }
  } catch (e) {
    learnError.value = e.text;
  } finally {
    resolving.value = false;
  }
}

// proposals read from the own texts, one by one
const style = ref(null); // null: not asked | { busy, error, items }
async function readStyle() {
  style.value = { busy: true, error: '', items: [] };
  try {
    style.value = { busy: false, error: '', items: (await api('/stimme/assist/style', { method: 'POST' })).suggestions.map((s) => ({ ...s, done: '' })) };
  } catch (e) {
    style.value = { busy: false, error: e.status === 409 ? t('sv_styleNone') : e.text, items: [] };
  }
}
function take(s) {
  s.done = 'taken';
  ruled(apply(s));
}
const takeAll = () => style.value.items.filter((s) => !s.done).forEach(take);
const suggestion = (s) => describe(s);

const deleteText = async (x) => {
  textError.value = '';
  try {
    await api(`/stimme/texts/${x.id}`, { method: 'DELETE' });
    await textsLoad();
  } catch (e) { textError.value = e.text; }
};
const textError = ref('');
onMounted(textsLoad);
</script>

<template>
  <div class="doc" :inert="resolving" :aria-busy="resolving">
    <section v-if="me.learn.length" class="kiv" aria-labelledby="sv-learn">
      <div id="sv-learn" class="kh">✦ {{ t('sv_learnH') }}</div>
      <p class="mut sm">{{ t('sv_learnP') }}</p>
      <p v-if="learnError" class="errm" role="alert">⚠ {{ learnError }}</p>
      <div v-for="l in me.learn" :key="l.id" class="kr">
        <span><b>{{ learnText(l) }}</b><span v-if="l.source" class="g">{{ l.source }}</span></span>
        <span class="bb"><button type="button" :disabled="resolving" @click="resolve(l, 'rule')">{{ t('sv_asRule') }}</button><button type="button" :disabled="resolving" @click="resolve(l, 'here')">{{ t('sv_onlyHere') }}</button></span>
      </div>
    </section>

    <section class="sec">
      <h4><span>{{ t('sv_secTone') }}</span><button type="button" class="link" @click="readStyle">{{ t('sv_style') }}</button></h4>
      <div v-if="style" role="status">
        <p v-if="style.busy" class="mut">{{ t('sv_styleBusy') }}</p>
        <p v-else-if="style.error" class="errm" role="alert">⚠ {{ style.error }}</p>
        <p v-else-if="!style.items.length" class="mut">{{ t('sv_styleEmpty') }}</p>
        <template v-for="s in style.items" :key="s.type + JSON.stringify(s.value)">
          <Proposal v-if="!s.done" :title="suggestion(s).title" :old="suggestion(s).old" :neu="suggestion(s).neu" @take="take(s)" @drop="s.done = 'dropped'" />
          <p v-else class="mut"><b>{{ suggestion(s).title }}</b>: {{ t(s.done === 'taken' ? 'sv_taken' : 'sv_dropped') }}</p>
        </template>
        <button v-if="style.items.filter((s) => !s.done).length > 1" type="button" @click="takeAll">{{ t('sv_takeAll') }}</button>
      </div>
      <Field v-slot="x" :label="t('sv_toneLine')"><textarea :id="x.id" v-model="v.tone_line" rows="2" @input="typed" @change="ruled(t('sv_ch_tone'))" /></Field>
      <div class="two">
        <Segmented v-model="v.tone" :label="t('sv_tone')" :options="option('tone', ['sachlich', 'ausgewogen', 'persoenlich'])" @change="(x) => ruled(`${t('sv_ch_toneIs')}: ${t(`sv_tone_${x}`)}`)" />
        <Segmented v-model="v.length" :label="t('sv_length')" :options="option('length', ['knapp', 'mittel', 'ausfuehrlich'])" @change="(x) => ruled(`${t('sv_ch_lengthIs')}: ${t(`sv_length_${x}`)}`)" />
      </div>
    </section>

    <section class="sec">
      <h4><span>{{ t('sv_secRules') }}</span></h4>
      <p class="secsub">{{ t('sv_secRulesD') }}</p>
      <label v-for="r in RULES" :key="r" class="swrow"><input v-model="v.rules[r]" type="checkbox" role="switch" @change="onRule(r)" /><span><b>{{ t(`sv_rule_${r}`) }}</b><span class="mut">{{ t(`sv_rule_${r}_d`) }}</span></span></label>
    </section>

    <section class="sec">
      <h4><span>{{ t('sv_secPrefer') }}</span></h4>
      <div v-if="v.prefer.length" class="pairh"><span>{{ t('sv_preferYes') }}</span><span>{{ t('sv_preferNo') }}</span><span /></div>
      <div v-for="(x, i) in v.prefer" :key="i" class="pair">
        <input v-model="x.yes" :aria-label="t('sv_preferYes')" @input="typed" @change="x.yes.trim() && ruled(`${t('sv_ch_preferAdd')}: „${x.yes}“`)" />
        <input v-model="x.no" :aria-label="t('sv_preferNo')" @input="typed" />
        <button type="button" class="x" :aria-label="`${t('sv_remove')}: ${x.yes}`" @click="dropPair(i)">×</button>
        <span v-if="x.note" class="g">{{ x.note }}</span>
      </div>
      <button type="button" class="addrow" @click="addPair">{{ t('sv_addPair') }}</button>
    </section>

    <section class="sec">
      <h4><span>{{ t('sv_secNever') }}</span></h4>
      <Chips :model-value="v.never" :label="t('sv_neverLabel')" :add="t('sv_addPhrase')" @update:model-value="setNever" />
    </section>

    <section class="sec">
      <h4><span>{{ t('sv_secLetter') }}</span></h4>
      <Field v-slot="x" :label="t('sv_opening')" :hint="t('sv_openingD')"><textarea :id="x.id" v-model="v.opening" rows="2" class="quote" :aria-describedby="x.described" @input="typed" @change="ruled(t('sv_ch_opening'))" /></Field>
      <Field group :label="t('sv_structure')">
        <ol class="flow edit">
          <li v-for="(_, i) in v.structure" :key="i"><input v-model="v.structure[i]" :aria-label="`${t('sv_structure')} ${i + 1}`" @input="typed" @change="ruled(t('sv_ch_structure'))" />
            <button type="button" class="x" :aria-label="`${t('sv_remove')}: ${v.structure[i]}`" @click="dropStep(i)">×</button></li>
        </ol>
        <button type="button" class="addrow" @click="addStep">{{ t('sv_addStep') }}</button>
      </Field>
      <Field v-slot="x" :label="t('sv_closing')" :hint="t('sv_closingD')"><input :id="x.id" v-model="v.closing" :aria-describedby="x.described" @input="typed" @change="ruled(t('sv_ch_closing'))" /></Field>
    </section>

    <section class="sec">
      <h4><span>{{ t('sv_secSalutation') }}</span></h4>
      <div class="two">
        <Field v-slot="x" :label="t('sv_salPlain')"><input :id="x.id" v-model="p.salutation" @input="typed" @change="ruled(t('sv_ch_salutation'))" /></Field>
        <Field v-slot="x" :label="t('sv_salNamed')"><input :id="x.id" v-model="v.salutation_named" @input="typed" @change="ruled(t('sv_ch_salutation'))" /></Field>
        <Field v-slot="x" :label="t('sv_signoff')"><input :id="x.id" v-model="p.signoff" @input="typed" @change="ruled(t('sv_ch_salutation'))" /></Field>
      </div>
    </section>

    <section class="sec">
      <h4><span>{{ t('sv_secTexts') }}</span></h4>
      <p class="secsub">{{ t('sv_textsD') }}</p>
      <p v-if="textError" class="errm" role="alert">{{ textError }}</p>
      <ListState :list="sv.texts" :title="t('sv_textsEmptyH')" :text="t('sv_textsEmptyP')"><button type="button" class="p" @click="openPane(TextPanel, { title: t('sv_addText') })">{{ t('sv_addText') }}</button></ListState>
      <template v-if="sv.texts?.length">
        <div class="rows"><div v-for="x in sv.texts" :key="x.id" class="rw"><span>{{ x.title }} <span class="mut">· {{ x.words }} {{ t('sv_words') }} · {{ t(x.source === 'file' ? 'sv_fromFile' : 'sv_pasted') }}</span></span>
          <button type="button" class="x" :aria-label="`${t('delete')}: ${x.title}`" @click="deleteText(x)">×</button></div></div>
        <button type="button" @click="openPane(TextPanel, { title: t('sv_addText') })">{{ t('sv_addText') }}</button>
      </template>
    </section>

    <p class="ver">
      <template v-if="version">{{ t('sv_footVersion') }} {{ version.number }} · {{ fmt(version.created_at) }} · {{ ruleCount(v) }} {{ t('sv_rules') }} · </template>
      <button type="button" class="link" @click="openPane(VersionsPanel, { title: t('sv_versionsTitle'), kind: 'voice' })">{{ t('sv_footChanges') }}</button>
    </p>
  </div>
</template>
