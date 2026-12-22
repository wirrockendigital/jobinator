<script setup>
import { onMounted, ref } from 'vue';
import { api } from '../../api.js';
import { fmt, t } from '../../i18n.js';
import ListState from '../../ListState.vue';

const props = defineProps({ applicationId: { type: String, required: true } });
const mails = ref(null);
const busy = ref(false);
const error = ref('');
const message = ref('');
const path = () => `/postfach/applications/${props.applicationId}`;
const load = async () => { mails.value = await api(`${path()}/mails`); };
onMounted(() => load().catch((e) => { error.value = e.text; }));

async function importEml(file) {
  if (!file || busy.value) return;
  busy.value = true;
  error.value = '';
  message.value = '';
  try {
    const mail = await api(`${path()}/import-eml`, { method: 'POST', body: file, type: 'message/rfc822' });
    message.value = t(mail.duplicate ? 'mailAlreadySaved' : mail.application_id === props.applicationId ? 'mailEmlSaved'
      : mail.application_id ? 'mailInOtherApplication' : 'mailStillUnassigned');
    await load();
  } catch (e) {
    error.value = `${t('mailImportFailed')} ${e.text}`;
  } finally {
    busy.value = false;
  }
}

function pick(event) {
  importEml(event.target.files[0]);
  event.target.value = '';
}
</script>

<template>
  <section class="card thread">
    <h3>{{ t('mailThread') }}</h3>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-if="message" role="status">{{ message }}</p>
    <ListState :list="mails" :text="t('noThread')" :failed="!!error" />
    <details v-for="mail in mails" :key="mail.id" class="mail">
      <summary>
        <span class="tag">{{ mail.source === 'draft' ? t('dr_tag') : t(mail.direction === 'out' ? 'mailOutgoing' : 'mailIncoming') }}</span>
        <b>{{ mail.subject || t('mailNoSubject') }}</b>
        <span class="mut">{{ [mail.from, fmt(mail.date)].filter(Boolean).join(' · ') }}</span>
      </summary>
      <p v-if="mail.text" class="body">{{ mail.text }}</p>
      <p v-if="mail.file_id"><a class="btn" :href="`/api/v1/postfach/mails/${mail.id}/eml`">{{ t('mailDownloadEml') }}</a></p>
    </details>
    <label class="drop" @dragover.prevent @drop.prevent="importEml($event.dataTransfer.files[0])">
      {{ t('mailDrop') }} <small class="mut">{{ t('emlHint') }}</small>
      <input type="file" accept=".eml,message/rfc822" :disabled="busy" @change="pick" />
    </label>
  </section>
</template>

<style scoped>
.thread { margin-bottom: 12px; }
.mail { border-top: 1px solid var(--line); padding: 8px 0; overflow-wrap: anywhere; }
summary { cursor: pointer; }
summary > * { margin-right: .55rem; }
.body { white-space: pre-wrap; }
.drop { border: 1px dashed var(--mut); border-radius: 8px; padding: 8px; margin: 8px 0 0; }
.drop input { margin-top: 4px; }
</style>
