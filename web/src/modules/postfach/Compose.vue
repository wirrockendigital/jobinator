<script setup>
import { computed, onMounted, ref } from 'vue';
import { api } from '../../api.js';
import { t } from '../../i18n.js';

const props = defineProps({ applicationId: { type: String, required: true } });
const emit = defineEmits(['sent']);
const path = `/postfach/applications/${props.applicationId}`;
const draft = ref(null);
const busy = ref(false);
const error = ref('');
const notice = ref('');
const canSend = computed(() => draft.value?.account?.has_password);

onMounted(async () => {
  try {
    draft.value = await api(`${path}/draft`);
  } catch {
    error.value = 'mailDraftFailed';
  }
});

async function submit(manual = false) {
  if (busy.value || !draft.value?.mappe) return;
  const { account, mappe, to, subject, text, already_sent } = draft.value;
  const prompt = manual ? t('mailConfirmSelf') : t(already_sent ? 'mailConfirmAgain' : 'mailConfirmSend').replace('{address}', () => to);
  if (!confirm(prompt)) return;

  busy.value = true;
  error.value = '';
  notice.value = '';
  try {
    const body = manual ? { mappe_id: mappe.id }
      : { mappe_id: mappe.id, account_id: account.id, to, subject, text, again: already_sent };
    const post = (payload) => api(`${path}/${manual ? 'sent-manually' : 'send'}`, { method: 'POST', body: payload });
    let result;
    try {
      result = await post(body);
    } catch (e) {
      // the hub cannot be asked whether another device already sent it: the person decides
      if (manual || e.message !== 'sync failed') throw e;
      if (!confirm(t('mailConfirmOffline'))) {
        notice.value = 'mailNotSent';
        return;
      }
      result = await post({ ...body, offline_ok: true });
    }
    draft.value.already_sent = true;
    mappe.final = true;
    notice.value = result.last_error || '';
    emit('sent');
  } catch (e) {
    if (e.message === 'already_sent') draft.value.already_sent = true;
    error.value = t(e.message) === e.message ? 'mailSendFailed' : e.message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <section class="card">
    <h3>{{ t('mailCompose') }}</h3>
    <p v-if="error" role="alert">{{ t(error) }}</p>
    <p v-if="notice" role="status">{{ t(notice) }}</p>
    <template v-if="draft">
      <p v-if="draft.already_sent" role="status">{{ t('already_sent') }}</p>
      <template v-if="draft.mappe">
        <p><b>{{ t('folder') }}</b> · {{ draft.mappe.name }} <span v-if="draft.mappe.final" class="tag">{{ t('final') }}</span></p>
        <p v-if="!draft.mappe.final" class="mut">{{ t('mailMappeUnfinal') }}</p>
      </template>
      <p v-else class="mut">{{ t('mailNoMappe') }}</p>

      <form v-if="canSend" @submit.prevent="submit()">
        <p class="mut">{{ t('mailFrom') }} {{ draft.account.address }}</p>
        <label>{{ t('mailTo') }} <input v-model.trim="draft.to" type="email" required maxlength="254" /></label>
        <label>{{ t('mailSubject') }} <input v-model.trim="draft.subject" required maxlength="998" /></label>
        <label>{{ t('mailText') }} <textarea v-model="draft.text" rows="6" maxlength="20000"></textarea></label>
        <p v-if="draft.mappe?.missing.length" role="alert">{{ t('missingHint') }} {{ draft.mappe.missing.join(', ') }}</p>
        <button :class="{ p: !draft.already_sent }" :disabled="busy || !draft.mappe || !!draft.mappe.missing.length">
          {{ t(draft.already_sent ? 'mailSendAgain' : 'mailSend') }}
        </button>
      </form>
      <p v-else class="mut">{{ t(draft.account ? 'mail_password_missing' : 'mailNoAccount') }} <a class="btn" href="#/accounts">{{ t('accounts') }}</a></p>
      <div v-if="draft.mappe && (!canSend || !draft.already_sent)" class="inline">
        <a class="btn" :href="`/api/v1/studio/mappen/${draft.mappe.id}/pdf`" :download="draft.mappe.name">{{ t('mailDownloadMappe') }}</a>
        <button v-if="!draft.already_sent" :disabled="busy" @click="submit(true)">{{ t('mailMarkSelf') }}</button>
      </div>
    </template>
  </section>
</template>
