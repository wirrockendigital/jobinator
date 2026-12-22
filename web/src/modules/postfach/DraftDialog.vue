<script setup>
// A draft mail (a reply, a thank-you): to, subject, text. "Senden" asks once, then sends; closing keeps the draft; "Entwurf löschen" removes it.
import { ref } from 'vue';
import { api } from '../../api.js';
import { t } from '../../i18n.js';
import Modal from '../../Modal.vue';

const props = defineProps({ draft: { type: Object, required: true } }); // { id, to, subject, text }
const emit = defineEmits(['close', 'changed']);
const f = ref({ to: props.draft.to ?? '', subject: props.draft.subject ?? '', text: props.draft.text ?? '' });
const busy = ref(false), error = ref(''), tried = ref(false), sent = ref(false);
const path = `/postfach/drafts/${props.draft.id}`;
const errors = () => (!tried.value ? [] : [
  !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.value.to) && { text: t(f.value.to ? 'sd_toInvalid' : 'sd_toEmpty'), field: 'dr-to' },
  !f.value.subject && { text: t('sd_subjectEmpty'), field: 'dr-subject' },
  !f.value.text.trim() && { text: t('sd_textEmpty'), field: 'dr-text' },
].filter(Boolean));
const save = () => api(path, { method: 'PATCH', body: { ...f.value, ...(f.value.to ? {} : { to: undefined }) } });

async function send() {
  tried.value = true;
  if (errors().length || busy.value) return;
  if (!confirm(t('dr_sendAsk').replace('{address}', f.value.to))) return;
  busy.value = true;
  error.value = '';
  try {
    await save();
    await api(`${path}/send`, { method: 'POST', body: {} });
    sent.value = true;
    emit('changed');
    emit('close');
  } catch (e) {
    error.value = t(e.message) === e.message ? e.text : t(e.message);
  } finally {
    busy.value = false;
  }
}
async function close() { // leaving keeps what was typed
  if (!sent.value) await save().then(() => emit('changed')).catch(() => {});
  emit('close');
}
async function drop() {
  if (!confirm(t('dr_dropAsk'))) return;
  await api(path, { method: 'DELETE' }).catch(() => {});
  sent.value = true; // nothing to save any more
  emit('changed');
  emit('close');
}
</script>

<template>
  <Modal :title="t('dr_title')" :lead="t('dr_lead')" :ok="t('dr_send')" :busy="busy" :errors="errors()" @save="send" @close="close">
    <p v-if="error" role="alert" class="errm">{{ error }}</p>
    <div class="field"><label for="dr-to">{{ t('mailTo') }}</label><input id="dr-to" v-model="f.to" type="email" autocomplete="off" /></div>
    <div class="field"><label for="dr-subject">{{ t('mailSubject') }}</label><input id="dr-subject" v-model="f.subject" maxlength="998" /></div>
    <div class="field"><label for="dr-text">{{ t('mailText') }}</label><textarea id="dr-text" v-model="f.text" rows="12" maxlength="20000" /></div>
    <template #foot><button type="button" @click="drop">{{ t('dr_drop') }}</button></template>
  </Modal>
</template>
