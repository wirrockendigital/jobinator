<script setup>
import { ref, reactive, onMounted } from 'vue';
import { api } from '../../api.js';
import { t } from '../../i18n.js';

const KINDS = ['zeugnis', 'zertifikat', 'referenz', 'arbeitsprobe'];
const items = ref([]);
const form = reactive({ type: 'zertifikat', tags: '' });
const file = ref(null);
const message = ref('');
const busy = ref(false);
const load = async () => (items.value = await api('/studio/attachments'));
onMounted(load);

// many files at once (e.g. a batch of course certificates): one request each
async function upload() {
  busy.value = true;
  message.value = '';
  const list = [...file.value.files];
  for (const [i, f] of list.entries()) {
    message.value = `${i + 1} / ${list.length}`;
    const q = new URLSearchParams({ type: form.type, name: f.name, ...(form.tags && { tags: form.tags }) });
    try {
      await api(`/studio/attachments?${q}`, { method: 'POST', body: f, type: f.type || 'application/pdf' });
    } catch (e) {
      message.value = `${f.name}: ${e.message}`;
      break;
    }
  }
  if (!message.value.includes(':')) message.value = t('saved');
  file.value.value = '';
  busy.value = false;
  await load();
}
async function save(x) {
  const { type, title, provider, date, duration, tags } = x;
  try {
    await api(`/studio/attachments/${x.id}`, { method: 'PATCH', body: { type, title, provider: provider || null, date: date || null, duration: duration || null, tags: tags || null } });
  } catch (e) {
    message.value = e.message;
  }
}
async function remove(x) {
  if (!confirm(`${t('delete')}: ${x.title}?`)) return;
  await api(`/studio/attachments/${x.id}`, { method: 'DELETE' });
  await load();
}
</script>

<template>
  <h1>{{ t('attachments') }}</h1>
  <form class="card new" @submit.prevent="upload">
    <p class="mut">{{ t('attachmentHint') }}</p>
    <div class="inline">
      <label>{{ t('kind') }} <select v-model="form.type"><option v-for="k in KINDS" :key="k" :value="k">{{ t(k) }}</option></select></label>
      <label>{{ t('tags') }} <input v-model="form.tags" placeholder="IT, Klima" /></label>
      <input ref="file" type="file" accept=".pdf,image/png,image/jpeg" multiple required :aria-label="t('file')" />
      <button class="p" :disabled="busy">{{ t('add') }}</button>
    </div>
    <p role="status">{{ message }}</p>
  </form>
  <p v-if="!items.length" class="mut">{{ t('empty') }}</p>
  <div v-else class="scroll card">
    <table>
      <thead><tr><th>{{ t('kind') }}</th><th>{{ t('title') }}</th><th>{{ t('provider') }}</th><th>{{ t('date') }}</th><th>{{ t('duration') }}</th><th>{{ t('tags') }}</th><th></th></tr></thead>
      <tbody>
        <tr v-for="x in items" :key="x.id">
          <td><select v-model="x.type" :aria-label="t('kind')" @change="save(x)"><option v-for="k in KINDS" :key="k" :value="k">{{ t(k) }}</option></select></td>
          <td><input v-model="x.title" :aria-label="t('title')" @change="save(x)" /></td>
          <td><input v-model="x.provider" class="w8" :aria-label="t('provider')" @change="save(x)" /></td>
          <td><input v-model="x.date" type="date" :aria-label="t('date')" @change="save(x)" /></td>
          <td><input v-model="x.duration" class="w8" :aria-label="t('duration')" @change="save(x)" /></td>
          <td><input v-model="x.tags" class="w8" :aria-label="t('tags')" @change="save(x)" /></td>
          <td class="nowrap"><a :href="`/api/v1/files/${x.file_id}`" target="_blank">PDF</a> <button :aria-label="`${t('delete')}: ${x.title}`" @click="remove(x)">×</button></td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
