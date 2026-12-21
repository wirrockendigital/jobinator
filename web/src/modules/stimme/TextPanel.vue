<script setup>
// Panel "Text hinzufügen": a title and pasted text or a PDF/DOCX file. Only the text is kept on the server, never the file.
import { ref } from 'vue';
import { api } from '../../api.js';
import { t } from '../../i18n.js';
import PaneForm from '../../PaneForm.vue';
import { textsLoad } from './voice.js';

defineOptions({ inheritAttrs: false });
const emit = defineEmits(['close']);
const title = ref('');
const text = ref('');
const picked = ref(null);
const busy = ref(false);
const error = ref('');

async function save() {
  error.value = '';
  if (!title.value.trim() || !(text.value.trim() || picked.value)) return (error.value = t('sv_textNeed'));
  busy.value = true;
  try {
    if (picked.value) await api(`/stimme/texts/file?title=${encodeURIComponent(title.value.trim())}`, { method: 'POST', body: picked.value, type: picked.value.type || 'application/octet-stream' });
    else await api('/stimme/texts', { method: 'POST', body: { title: title.value.trim(), text: text.value } });
    await textsLoad();
    emit('close');
  } catch (e) {
    error.value = `${t('sv_textFail')}: ${e.text}`;
  }
  busy.value = false;
}
</script>

<template>
  <PaneForm :ok="t('sv_textSave')" :busy="busy" :error="error" @save="save" @close="emit('close')">
    <div class="field"><label for="sv-t-title">{{ t('sv_textTitle') }}</label><input id="sv-t-title" v-model="title" /></div>
    <div class="field"><label for="sv-t-text">{{ t('sv_textBody') }}</label><textarea id="sv-t-text" v-model="text" rows="9" :disabled="!!picked" /></div>
    <div class="field"><label for="sv-t-file">{{ t('sv_textFile') }}</label><input id="sv-t-file" type="file" accept=".pdf,.docx" @change="picked = $event.target.files[0] ?? null" /></div>
  </PaneForm>
</template>
