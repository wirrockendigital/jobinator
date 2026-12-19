<script setup>
import { ref, reactive, onMounted } from 'vue';
import { api } from '../../api.js';
import { t } from '../../i18n.js';
import Segmented from '../../Segmented.vue';
import ListState from '../../ListState.vue';

defineProps({ embedded: Boolean, attached: { type: Object, default: () => ({}) } }); // attached: attachment id → text (the station it belongs to)
const KINDS = ['zeugnis', 'zertifikat', 'referenz', 'arbeitsprobe'];
const kinds = () => KINDS.map((value) => ({ value, label: t(value) }));
const items = ref(null);
const form = reactive({ type: 'zertifikat', tags: '' });
const file = ref(null);
const message = ref('');
const busy = ref(false);
const load = async () => {
  try {
    items.value = await api('/studio/attachments');
  } catch (e) {
    message.value = e.text;
  }
};
onMounted(load);

// many files at once (e.g. a batch of course certificates): one request each
async function upload() {
  busy.value = true;
  message.value = '';
  const list = [...file.value.files];
  let failed = false;
  for (const [i, f] of list.entries()) {
    message.value = `${i + 1} / ${list.length}`;
    const q = new URLSearchParams({ type: form.type, name: f.name, ...(form.tags && { tags: form.tags }) });
    try {
      await api(`/studio/attachments?${q}`, { method: 'POST', body: f, type: f.type || 'application/pdf' });
    } catch (e) {
      message.value = `${f.name}: ${e.text}`;
      failed = true;
      break;
    }
  }
  if (!failed) message.value = t('saved');
  file.value.value = '';
  busy.value = false;
  await load();
}
async function save(x) {
  const { type, title, provider, date, duration, tags } = x;
  try {
    await api(`/studio/attachments/${x.id}`, { method: 'PATCH', body: { type, title, provider: provider || null, date: date || null, duration: duration || null, tags: tags || null } });
  } catch (e) {
    message.value = e.text;
  }
}
async function remove(x) {
  if (!confirm(`${t('delete')}: ${x.title}?`)) return;
  await api(`/studio/attachments/${x.id}`, { method: 'DELETE' });
  await load();
}
</script>

<template>
  <h1 v-if="!embedded">{{ t('attachments') }}</h1>
  <form class="card new" @submit.prevent="upload">
    <p class="mut">{{ t('attachmentHint') }}</p>
    <Segmented v-model="form.type" :label="t('kind')" :options="kinds()" />
    <div class="inline">
      <label>{{ t('tags') }} <input v-model="form.tags" placeholder="IT, Klima" /></label>
      <input ref="file" type="file" accept=".pdf,image/png,image/jpeg" multiple required :aria-label="t('file')" />
      <button :disabled="busy">{{ t('add') }}</button>
    </div>
    <p role="status">{{ message }}</p>
  </form>
  <ListState :list="items" :text="t('noAttachments')" :failed="!!message"><button @click="file.click()">{{ t('chooseFiles') }}</button></ListState>
  <article v-for="x in items" :key="x.id" class="card attachment">
    <div class="head">
      <label class="title">{{ t('title') }} <input v-model="x.title" @change="save(x)" /></label>
      <a v-if="x.file_id" class="btn" :href="`/api/v1/files/${x.file_id}`" target="_blank">PDF</a>
      <button :aria-label="`${t('delete')}: ${x.title}`" @click="remove(x)">×</button>
    </div>
    <p v-if="attached[x.id]" class="mut">{{ attached[x.id] }}</p>
    <Segmented v-model="x.type" bare :label="`${t('kind')}: ${x.title}`" :options="kinds()" @change="save(x)" />
    <div class="fields">
      <label>{{ t('provider') }} <input v-model="x.provider" @change="save(x)" /></label>
      <label>{{ t('date') }} <input v-model="x.date" type="date" @change="save(x)" /></label>
      <label>{{ t('duration') }} <input v-model="x.duration" @change="save(x)" /></label>
      <label>{{ t('tags') }} <input v-model="x.tags" @change="save(x)" /></label>
    </div>
  </article>
</template>

<style scoped>
.attachment { margin-bottom: 10px; }
.head { display: flex; flex-wrap: wrap; gap: 8px; align-items: flex-end; }
.title { flex: 1 1 14em; }
@media (max-width: 700px) { .title { flex-basis: 100%; } }
.fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 0 10px; }
.fields label { margin: 0; }
</style>
