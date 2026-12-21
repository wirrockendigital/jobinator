<script setup>
// "Was dich ausmacht": the core statement and what stands behind it, one section after the other. "Ändern" opens a section for typing;
// it saves by itself, and "Fertig" keeps a changed section as a new version. The footer opens the list of versions.
import { computed, nextTick, reactive } from 'vue';
import { fmt, t } from '../../i18n.js';
import { openPane } from '../../pane.js';
import { edit, me } from './me.js';
import { saveArea, sv } from './voice.js';
import Field from './Field.vue';
import VersionsPanel from './VersionsPanel.vue';

const p = computed(() => edit.profile);
const d = computed(() => p.value.usp_doc);
const version = computed(() => me.versions.find((v) => v.kind === 'usp'));
const editing = reactive({});
const before = {};
const LISTS = [['perspectives', 'sv_perspectives', 'sv_addPerspective', 'sv_perspectivesD'], ['principles', 'sv_principles', 'sv_addPrinciple'], ['questions', 'sv_questions', 'sv_addQuestion', 'sv_questionsD']];
const value = (key) => JSON.stringify(key === 'kern' ? p.value.usp : key === 'summary' ? [d.value.summary, d.value.short] : d.value[key]);

function toggle(key) {
  if (!editing[key]) {
    before[key] = value(key);
    return (editing[key] = true);
  }
  editing[key] = false;
  if (Array.isArray(d.value[key])) d.value[key] = d.value[key].filter((x) => x.trim());
  if (value(key) !== before[key]) saveArea('usp', t(`sv_ch_${key}`));
}
const typed = () => saveArea('usp');
async function addRow(key) {
  d.value[key].push('');
  await nextTick();
  document.querySelector(`[data-list="${key}"] li:last-child input`)?.focus();
}
const dropRow = (key, i) => { d.value[key].splice(i, 1); typed(); };
const visibility = computed({ get: () => p.value.visibility.usp, set: (value) => { p.value.visibility.usp = value; saveArea('usp', '', 0); } });
</script>

<template>
  <div class="doc">
    <section class="sec">
      <h4><span>{{ t('sv_kern') }}</span><span class="acts">
        <button type="button" class="link" @click="sv.force.usp = true">{{ t('sv_sharpen') }}</button>
        <button type="button" class="link" :aria-expanded="!!editing.kern" @click="toggle('kern')">{{ editing.kern ? t('sv_done') : t('sv_change') }}</button></span></h4>
      <Field v-if="editing.kern" v-slot="x" :label="t('sv_kern')"><textarea :id="x.id" v-model="p.usp" rows="3" @input="typed" /></Field>
      <p v-else-if="p.usp" class="kern">{{ p.usp }}</p>
      <p v-else class="mut">{{ t('sv_none') }}</p>
      <Field v-slot="x" :label="t('sv_uspVisibility')"><select :id="x.id" v-model="visibility">
        <option value="cv">{{ t('sv_uspVisible') }}</option><option value="ai">{{ t('sv_uspAi') }}</option><option value="private">{{ t('sv_uspPrivate') }}</option>
      </select></Field>
    </section>

    <section v-for="[key, title, add, sub] in LISTS" :key="key" class="sec">
      <h4><span>{{ t(title) }}</span><button type="button" class="link" :aria-expanded="!!editing[key]" @click="toggle(key)">{{ editing[key] ? t('sv_done') : t('sv_change') }}</button></h4>
      <p v-if="sub" class="secsub">{{ t(sub) }}</p>
      <ul v-if="editing[key]" class="lst edit" :data-list="key">
        <li v-for="(_, i) in d[key]" :key="i"><input v-model="d[key][i]" :aria-label="t(title)" @input="typed" @keydown.enter.prevent="addRow(key)" />
          <button type="button" class="x" :aria-label="`${t('sv_remove')}: ${d[key][i]}`" @click="dropRow(key, i)">×</button></li>
      </ul>
      <ul v-else-if="d[key].length" class="lst"><li v-for="x in d[key]" :key="x">{{ x }}</li></ul>
      <p v-else class="mut">{{ t('sv_none') }}</p>
      <button v-if="editing[key]" type="button" class="addrow" @click="addRow(key)">{{ t(add) }}</button>
    </section>

    <section class="sec">
      <h4><span>{{ t('sv_today') }}</span><button type="button" class="link" :aria-expanded="!!editing.today" @click="toggle('today')">{{ editing.today ? t('sv_done') : t('sv_change') }}</button></h4>
      <Field v-if="editing.today" v-slot="x" :label="t('sv_today')"><textarea :id="x.id" v-model="d.today" rows="4" @input="typed" /></Field>
      <p v-else-if="d.today" class="txt">{{ d.today }}</p>
      <p v-else class="mut">{{ t('sv_none') }}</p>
    </section>

    <section class="sec">
      <h4><span>{{ t('sv_summary') }}</span><button type="button" class="link" :aria-expanded="!!editing.summary" @click="toggle('summary')">{{ editing.summary ? t('sv_done') : t('sv_change') }}</button></h4>
      <template v-if="editing.summary">
        <Field v-slot="x" :label="t('sv_summary')"><textarea :id="x.id" v-model="d.summary" rows="4" @input="typed" /></Field>
        <Field v-slot="x" :label="t('sv_short')"><input :id="x.id" v-model="d.short" @input="typed" /></Field>
      </template>
      <template v-else-if="d.summary || d.short">
        <p v-if="d.summary" class="txt">{{ d.summary }}</p>
        <p v-if="d.short" class="mut sm">{{ t('sv_short') }}: <b>{{ d.short }}</b></p>
      </template>
      <p v-else class="mut">{{ t('sv_none') }}</p>
    </section>

    <p class="ver">
      <template v-if="version">{{ t('sv_footVersion') }} {{ version.number }} · {{ fmt(version.created_at) }} · </template>
      <button type="button" class="link" @click="openPane(VersionsPanel, { title: t('sv_versionsTitle'), kind: 'usp' })">{{ t('sv_footChanges') }}</button>
    </p>
  </div>
</template>
