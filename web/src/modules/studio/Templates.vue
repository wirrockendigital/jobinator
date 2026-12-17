<script setup>
import { ref, reactive, onMounted } from 'vue';
import { api } from '../../api.js';
import { t } from '../../i18n.js';

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const templates = ref([]);
const form = reactive({ name: '', doc_type: 'anschreiben' });
const file = ref(null);
const message = ref('');
const load = async () => (templates.value = await api('/studio/templates'));
const shown = (names) => names.map((n) => `{{${n}}}`).join(' ');
onMounted(load);

async function run(action) {
  message.value = '';
  try {
    await action();
    await load();
  } catch (e) {
    message.value = e.message;
  }
}
const upload = () => run(async () => {
  const q = new URLSearchParams(form);
  await api(`/studio/templates?${q}`, { method: 'POST', body: file.value.files[0], type: DOCX });
  form.name = '';
  file.value.value = '';
});
const remove = (x) => confirm(`${t('delete')}: ${x.name}?`) && run(() => api(`/studio/templates/${x.id}`, { method: 'DELETE' }));
</script>

<template>
  <h1>{{ t('templates') }}</h1>
  <p role="alert">{{ message }}</p>
  <section class="card">
    <div v-for="x in templates" :key="x.id" class="li">
      <span><b>{{ x.name }}</b> <span class="tag">{{ t(x.doc_type) }}</span> <span v-if="x.family" class="tag">{{ x.family }}</span>
        <details><summary class="mut">{{ x.placeholders.length }} {{ t('placeholders') }}</summary><code>{{ shown(x.placeholders) }}</code></details></span>
      <span class="nowrap">
        <a :href="`#/studio/edit/${x.file_id}`">{{ t('openWordCraft') }}</a> ·
        <a :href="`/api/v1/files/${x.file_id}`" download>{{ t('download') }}</a>
        <button :aria-label="`${t('delete')}: ${x.name}`" @click="remove(x)">×</button>
      </span>
    </div>
  </section>
  <form class="card new" @submit.prevent="upload">
    <h3>{{ t('uploadTemplate') }}</h3>
    <p class="mut">{{ t('templateHint') }}</p>
    <div class="inline">
      <label>{{ t('name') }} <input v-model="form.name" required /></label>
      <label>{{ t('docType') }} <select v-model="form.doc_type"><option v-for="d in ['anschreiben', 'lebenslauf', 'motivation']" :key="d" :value="d">{{ t(d) }}</option></select></label>
      <input ref="file" type="file" accept=".docx" required :aria-label="t('file')" />
      <button class="p">{{ t('add') }}</button>
    </div>
  </form>
</template>
