<script setup>
import { ref, reactive, onMounted } from 'vue';
import { api } from '../../api.js';
import { t } from '../../i18n.js';
import ListState from '../../ListState.vue';

const list = ref(null);
const form = reactive({ statement: '', source: '' });
const file = ref(null);
const editing = ref(null); // id of the entry in the form
const message = ref('');

async function run(action) {
  message.value = '';
  try {
    await action?.();
    list.value = await api('/stimme/evidence');
  } catch (e) {
    message.value = e.text;
  }
}
onMounted(() => run());

function reset() {
  Object.assign(form, { statement: '', source: '' });
  editing.value = null;
  if (file.value) file.value.value = '';
}
const edit = (e) => {
  Object.assign(form, { statement: e.statement, source: e.source ?? '' });
  editing.value = e.id;
};
const save = () => run(async () => {
  const body = { ...form };
  const picked = file.value.files[0];
  if (picked) {
    body.file_id = (await api(`/files?kind=evidence&name=${encodeURIComponent(picked.name)}`, { method: 'POST', body: picked, type: picked.type || 'application/octet-stream' })).id;
  }
  await api(editing.value ? `/stimme/evidence/${editing.value}` : '/stimme/evidence', { method: editing.value ? 'PATCH' : 'POST', body });
  reset();
});
const remove = (e) => run(async () => {
  await api(`/stimme/evidence/${e.id}`, { method: 'DELETE' });
  reset();
});
</script>

<template>
  <section class="card">
    <h3>{{ t('proofs') }}</h3>
    <p class="mut">{{ t('proofsHint') }}</p>
    <ListState :list="list" :text="t('noProofs')" :failed="!!message" />
    <div v-for="e in list" :key="e.id" class="li">
      <span><b>{{ e.statement }}</b><br /><span class="mut">{{ e.source }}</span>
        <a v-if="e.file_id" class="btn" :href="`/api/v1/files/${e.file_id}`" target="_blank">{{ t('file') }}</a></span>
      <span>
        <button :aria-label="`${t('edit')}: ${e.statement}`" @click="edit(e)">{{ t('edit') }}</button>
        <button :aria-label="`${t('delete')}: ${e.statement}`" @click="remove(e)">×</button>
      </span>
    </div>
    <form @submit.prevent="save">
      <label>{{ t('statement') }} <textarea v-model="form.statement" required rows="2" /></label>
      <label>{{ t('source') }} <input v-model="form.source" /></label>
      <label>{{ t('file') }} <input ref="file" type="file" /></label>
      <button class="p">{{ t(editing ? 'save' : 'add') }}</button>
      <button v-if="editing" type="button" @click="reset">{{ t('cancel') }}</button>
      <p role="status">{{ message }}</p>
    </form>
  </section>
</template>
