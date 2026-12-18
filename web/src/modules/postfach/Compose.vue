<script setup>
import { computed, onMounted, ref, useTemplateRef } from 'vue';
import { api } from '../../api.js';
import { t, size, fmt } from '../../i18n.js';

const props = defineProps({ applicationId: { type: String, required: true } });
const emit = defineEmits(['sent']);
const path = `/postfach/applications/${props.applicationId}`;
const step = (name) => `#/application/${props.applicationId}/${name}`;
const draft = ref(null);
const studio = ref(null); // documents and folders; stays null when the module is off
const busy = ref(false);
const error = ref('');
const notice = ref('');
const sent = ref(false); // in this visit
const followUp = ref('');
const form = useTemplateRef('form');
const canSend = computed(() => draft.value?.account?.has_password);
const attached = computed(() => studio.value?.mappen.find((m) => m.id === draft.value.mappe?.id));
const letter = computed(() => studio.value?.documents.find((d) => d.doc_type === 'anschreiben')?.current);
const focus = (name) => form.value.elements[name].focus();
const checks = computed(() => {
  const d = draft.value;
  return [
    { ok: canSend.value, label: 'checkAccount', href: '#/accounts' },
    { ok: /^[^\s@]+@[^\s@]+$/.test(d.to), label: 'checkTo', field: 'to' },
    { ok: !!d.subject, label: 'mailSubject', field: 'subject' },
    { ok: !!d.text.trim(), label: 'mailText', field: 'text' },
    { ok: d.mappe?.final && !d.mappe.missing.length, label: 'checkMappe', href: step('mappe') },
    { ok: letter.value && !letter.value.missing.length, label: 'checkLetter', href: step('unterlagen') },
  ];
});

onMounted(async () => {
  try {
    [draft.value, studio.value] = await Promise.all([api(`${path}/draft`), api(`/studio/applications/${props.applicationId}`).catch(() => null)]);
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
    sent.value = true;
    notice.value = result.last_error || '';
    emit('sent');
  } catch (e) {
    if (e.message === 'already_sent') draft.value.already_sent = true;
    error.value = t(e.message) === e.message ? 'mailSendFailed' : e.message;
  } finally {
    busy.value = false;
  }
}

async function setFollowUp() {
  const date = new Date();
  date.setDate(date.getDate() + 7);
  try {
    await api(`/applications/${props.applicationId}`, { method: 'PATCH', body: { follow_up_at: date.toLocaleDateString('sv') } });
    followUp.value = date.toLocaleDateString('sv');
    emit('sent'); // the application changed: the page around reloads it
  } catch {
    error.value = 'followUpFailed';
  }
}
</script>

<template>
  <section class="card compose">
    <h3>{{ t('mailCompose') }}</h3>
    <p v-if="error" role="alert">{{ t(error) }}</p>
    <p v-if="notice" role="status">{{ t(notice) }}</p>
    <div v-if="sent" class="done" role="status">
      <b>✓ {{ t('sent') }}</b>
      <span v-if="followUp">{{ t('followUpSet') }} {{ fmt(followUp) }}</span>
      <button v-else type="button" class="p" @click="setFollowUp">{{ t('followUpWeek') }}</button>
    </div>
    <template v-if="draft">
      <p v-if="draft.already_sent && !sent" role="status">{{ t('already_sent') }}</p>
      <ul class="checks" :aria-label="t('checklist')">
        <li v-for="c in checks" :key="c.label" :class="{ bad: !c.ok }">
          <span aria-hidden="true">{{ c.ok ? '✓' : '⚠' }}</span>
          <span>{{ t(c.label) }}<span class="sr">: {{ t(c.ok ? 'checkOk' : 'checkOpen') }}</span></span>
          <a v-if="!c.ok && c.href" class="btn" :href="c.href">{{ t('checkFix') }}</a>
          <button v-else-if="!c.ok" type="button" @click="focus(c.field)">{{ t('checkFix') }}</button>
        </li>
      </ul>
      <p v-if="draft.mappe && !draft.mappe.final" class="mut">{{ t('mailMappeUnfinal') }}</p>

      <!-- the mail as the recipient gets it; the fields are edited right in it -->
      <form ref="form" class="letter" @submit.prevent="submit()">
        <p v-if="draft.account" class="mut">{{ t('mailFrom') }}: {{ draft.account.display_name }} &lt;{{ draft.account.address }}&gt;</p>
        <label>{{ t('mailTo') }} <input v-model.trim="draft.to" name="to" type="email" required maxlength="254" /></label>
        <label>{{ t('mailSubject') }} <input v-model.trim="draft.subject" name="subject" required maxlength="998" /></label>
        <label>{{ t('mailText') }} <textarea v-model="draft.text" name="text" rows="8" maxlength="20000"></textarea></label>
        <p v-if="draft.mappe">📎 <a class="btn" :href="`/api/v1/studio/mappen/${draft.mappe.id}/pdf`" target="_blank">{{ draft.mappe.name }}</a>
          <span v-if="attached" class="mut"> {{ size(attached.size) }}</span></p>
        <p v-else class="mut">{{ t('mailNoMappe') }}</p>
        <p v-if="draft.mappe?.missing.length" role="alert">{{ t('missingHint') }} {{ draft.mappe.missing.join(', ') }}</p>
        <button :class="{ p: !draft.already_sent }" :disabled="busy || !canSend || !draft.mappe || !!draft.mappe.missing.length">
          {{ t(draft.already_sent ? 'mailSendAgain' : 'mailSendNow') }}
        </button>
      </form>

      <p v-if="!canSend" class="mut">{{ t(draft.account ? 'mail_password_missing' : 'mailNoAccount') }} {{ draft.account ? t('sendYourself') : '' }}</p>
      <details v-if="draft.mappe && (!canSend || !draft.already_sent)" class="adv" :open="!canSend">
        <summary>⋯ {{ t('more') }}</summary>
        <p class="inline">
          <a class="btn" :href="`/api/v1/studio/mappen/${draft.mappe.id}/pdf`" :download="draft.mappe.name">{{ t('mailDownloadMappe') }}</a>
          <button v-if="!draft.already_sent" type="button" :disabled="busy" @click="submit(true)">{{ t('mailMarkSelf') }}</button>
        </p>
      </details>
    </template>
  </section>
</template>

<style scoped>
.compose { margin-bottom: 12px; }
.checks { list-style: none; padding: 0; margin: 0 0 12px; }
.checks li { display: flex; gap: 8px; align-items: center; padding: 4px 0; border-top: 1px solid var(--line); min-height: 40px; }
.checks li > span:first-child { color: #1c6b3a; font-weight: 700; }
.checks li.bad > span:first-child { color: var(--warn); }
.checks .btn, .checks button { margin-left: auto; white-space: nowrap; flex: none; }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
.letter { border: 1px solid var(--line); border-radius: 10px; padding: 12px; margin-bottom: 8px; overflow-wrap: anywhere; }
.done { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; background: var(--soft); border-radius: 10px; padding: 10px; margin-bottom: 12px; }
@media (prefers-color-scheme: dark) { .checks li > span:first-child { color: #7fd9a0; } }
</style>
