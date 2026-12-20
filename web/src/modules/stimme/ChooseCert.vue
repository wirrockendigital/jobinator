<script setup>
// "Aus Zeugnis lesen": pick an uploaded certificate or upload one here; the AI proposes a station, which opens in the station dialog.
import { ref, computed } from 'vue';
import { api } from '../../api.js';
import { me, loadMe, cvUi } from './me.js';
import { t, fmt } from '../../i18n.js';
import Modal from '../../Modal.vue';

const emit = defineEmits(['close']);
const certFiles = computed(() => me.attachments.filter((a) => a.type === 'zeugnis'));
const pick = ref(certFiles.value.find((a) => !me.stations.some((s) => s.cert_attachment_id === a.id))?.id ?? '');
const busy = ref('');
const failed = ref(null); // { head, text?, ai? }
const owner = (a) => me.stations.find((s) => s.cert_attachment_id === a.id);

async function upload(event) {
  const picked = event.target.files[0];
  event.target.value = '';
  if (!picked) return;
  busy.value = 'upload';
  failed.value = null;
  try {
    pick.value = (await api(`/studio/attachments?type=zeugnis&name=${encodeURIComponent(picked.name)}`, { method: 'POST', body: picked, type: picked.type || 'application/pdf' })).id;
    await loadMe();
  } catch (e) {
    failed.value = { head: e.text };
  }
  busy.value = '';
}
async function suggest() {
  if (!pick.value) return (failed.value = { head: t('me_pickCert') });
  busy.value = 'read';
  failed.value = null;
  try {
    const station = await api('/stimme/stations/from-certificate', { method: 'POST', body: { attachment_id: pick.value } });
    cvUi.dialog = { station: { ...station, id: null }, proposal: certFiles.value.find((a) => a.id === pick.value)?.title ?? '' };
    emit('close');
  } catch (e) {
    failed.value = { head: t('me_readFailed'), text: e.text, ai: true };
  }
  busy.value = '';
}
function selfEnter() {
  cvUi.dialog = { station: { id: null, kind: 'job' } };
  emit('close');
}
</script>

<template>
  <Modal :title="t('me_fromCert')" :lead="t('me_chooseLead')" :ok="busy === 'read' ? t('me_aiReads') : failed?.ai ? t('me_pvRetry') : t('me_suggest')" :busy="!!busy" @save="suggest" @close="emit('close')">
    <fieldset class="cvgrp">
      <legend>{{ t('me_chooseWhich') }}</legend>
      <label v-for="a in certFiles" :key="a.id" class="cvpick" :class="{ on: pick === a.id }">
        <input v-model="pick" type="radio" name="cert-pick" :value="a.id" />
        <span><b>{{ a.title }}</b><span class="mut">{{ fmt(a.created_at) }} · {{ owner(a) ? `${t('me_belongsTo')} „${owner(a).role || owner(a).company}“` : t('me_unassigned') }}</span></span>
      </label>
      <p class="cvdrop">{{ t('me_newCert') }}<label class="btn">{{ busy === 'upload' ? t('me_aiWorking') : t('me_certUpload') }}<input type="file" class="vh" accept=".pdf,image/png,image/jpeg" @change="upload" /></label></p>
    </fieldset>
    <p v-if="failed" class="errbox" role="alert"><b>⚠ {{ failed.head }}</b>
      <template v-if="failed.ai"> {{ failed.text }} {{ t('me_readFailedHint') }} <button type="button" class="link" @click="selfEnter">{{ t('me_selfEnter') }}</button>.</template></p>
  </Modal>
</template>
