<script setup>
// The proofs ("Belege"): statements the AI may rely on. Files belong under "Anlagen" below: one way to upload.
import { ref, reactive, computed, watch } from 'vue';
import { api } from '../../api.js';
import { me } from './me.js';
import { autosave, cancel } from './autosave.js';
import { t } from '../../i18n.js';
import Entry from './Entry.vue';
import Field from './Field.vue';

const open = ref(null);
const draft = ref(false);
const form = reactive({ statement: '', source: '' });
const known = ref(null); // id of the entry in the form
const message = ref('');
const list = computed(() => me.evidence.filter((e) => !(draft.value && e.id === known.value))); // a new proof keeps its form until closed
// The proof the form edits now. A save keeps the target it was typed for: opening or closing another proof
// before it runs must not send its text to that one, or create it a second time.
let session = 0;
let target = { id: null, key: 'ev-0' };

function edit(e) {
  Object.assign(form, { statement: e?.statement ?? '', source: e?.source ?? '' });
  known.value = e?.id ?? null;
  target = { id: known.value, key: `ev-${++session}` };
}
const toggle = (e) => { open.value = open.value === e.id ? null : e.id; draft.value = false; edit(open.value ? e : null); };
const add = () => { open.value = null; draft.value = true; edit(null); };
const close = () => { open.value = null; draft.value = false; edit(null); };
const hide = (e) => { const to = (e.hidden = e.hidden ? 0 : 1); autosave(`hide-${e.id}`, () => api(`/stimme/evidence/${e.id}`, { method: 'PATCH', body: { hidden: to } }), { wait: 0 }); };

watch(form, () => {
  const saved = me.evidence.find((e) => e.id === known.value);
  if (!form.statement.trim() || (saved && saved.statement === form.statement && (saved.source ?? '') === form.source)) return; // a proof needs its statement; nothing changed
  const body = { ...form };
  const to = target;
  autosave(to.key, async () => {
    if (to.id) return api(`/stimme/evidence/${to.id}`, { method: 'PATCH', body });
    to.id = (await api('/stimme/evidence', { method: 'POST', body })).id;
    if (target === to) known.value = to.id;
  }, { section: 'nachweise' });
});
const remove = (id) => confirm(`${t('delete')}?`) && (cancel(target.key), api(`/stimme/evidence/${id}`, { method: 'DELETE' })).then(close, (e) => (message.value = e.text));
</script>

<template>
  <p class="mut">{{ t('proofsHint') }}</p>
  <p v-if="!list.length && !draft" class="mut">{{ t('noProofs') }}</p>
  <Entry v-for="e in list" :key="e.id" :hidden="!!e.hidden" :open="open === e.id" :title="e.statement" :sub="e.source" @hide="hide(e)" @toggle="toggle(e)">
    <template #tags><a v-if="e.file_id" class="tag" :href="`/api/v1/files/${e.file_id}`" target="_blank" @click.stop>{{ t('file') }}</a></template>
    <template v-if="open === e.id">
      <Field v-slot="x" :label="t('statement')"><textarea :id="x.id" v-model="form.statement" rows="2" /></Field>
      <Field v-slot="x" :label="t('source')"><input :id="x.id" v-model="form.source" /></Field>
      <p><button type="button" @click="remove(e.id)">{{ t('me_deleteProof') }}</button></p>
    </template>
  </Entry>
  <article v-if="draft" class="st-new">
    <h3>{{ t('me_newProof') }}</h3>
    <Field v-slot="x" :label="t('statement')"><textarea :id="x.id" v-model="form.statement" rows="2" /></Field>
    <Field v-slot="x" :label="t('source')"><input :id="x.id" v-model="form.source" /></Field>
    <p><button type="button" @click="close">{{ t('me_done') }}</button></p>
  </article>
  <p v-else><button type="button" @click="add">{{ t('me_addProof') }}</button></p>
  <p role="status">{{ message }}</p>
</template>
