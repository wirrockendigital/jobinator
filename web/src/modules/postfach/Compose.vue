<script setup>
import { computed, onMounted, ref, useTemplateRef } from 'vue';
import { api } from '../../api.js';
import { t, size, fmt, openFields } from '../../i18n.js';
import FieldWarning from '../studio/FieldWarning.vue';
import { vReveal } from '../../reveal.js';
import Segmented from '../../Segmented.vue';

const props = defineProps({ applicationId: { type: String, required: true } });
const emit = defineEmits(['sent']);
const path = `/postfach/applications/${props.applicationId}`;
const step = (name) => `#/application/${props.applicationId}/${name}`;
const draft = ref(null);
const studio = ref(null); // documents and folders; stays null when the module is off
const busy = ref(false);
const error = ref('');
const notice = ref('');
const followUp = ref('');
const again = ref(false); // the sent view gives way to the form
const form = useTemplateRef('form');
const mode = ref('mail'); // 'mail' | 'portal': how the application goes out
const portal = ref({ url: '', me: {} }); // the job's address and the person's profile for the copy lines
const copied = ref('');
const canSend = computed(() => draft.value?.account?.has_password);
const attached = computed(() => studio.value?.mappen.find((m) => m.id === draft.value.mappe?.id));
const letter = computed(() => studio.value?.documents.find((d) => d.doc_type === 'anschreiben')?.current);
const focus = (name) => form.value.elements[name].focus();
const mappeWhy = (m) => (!m ? '' : !m.final ? t('checkMappeNotFinal') : m.missing.length ? t('checkMappeOpen').replace('{n}', openFields(m.missing).length) : '');
const checks = computed(() => {
  const d = draft.value;
  return [
    { ok: canSend.value, label: 'checkAccount', href: '#/accounts' },
    { ok: /^[^\s@]+@[^\s@]+$/.test(d.to), label: 'checkTo', field: 'to' },
    { ok: !!d.subject, label: 'mailSubject', field: 'subject' },
    { ok: !!d.text.trim(), label: 'mailText', field: 'text' },
    { ok: d.mappe?.final && !d.mappe.missing.length, label: 'checkMappe', href: step('unterlagen'), why: mappeWhy(d.mappe) },
    { ok: letter.value && !letter.value.missing.length, label: 'checkLetter', href: step('unterlagen') },
  ];
});

async function load() {
  try {
    let application;
    [draft.value, studio.value, application, portal.value.me] = await Promise.all([
      api(`${path}/draft`), api(`/studio/applications/${props.applicationId}`).catch(() => null), api(`/applications/${props.applicationId}`),
      api('/stimme/profile').catch(() => ({})), // module off: no copy lines
    ]);
    followUp.value = application.follow_up_at ?? '';
    portal.value.url = application.job_id ? (await api(`/jobs/${application.job_id}`).catch(() => null))?.url ?? '' : '';
  } catch {
    error.value = 'mailDraftFailed';
  }
}
onMounted(load);
// a warning was switched off: only the warnings are read again, the typed mail stays
async function reloadFields() {
  try {
    draft.value.mappe = (await api(`${path}/draft`)).mappe;
    studio.value = await api(`/studio/applications/${props.applicationId}`).catch(() => null);
  } catch {
    error.value = 'mailDraftFailed';
  }
}

async function submit(manual = false, viaPortal = false) {
  if (busy.value || !draft.value?.mappe) return;
  const { account, mappe, to, subject, text, already_sent } = draft.value;
  const prompt = viaPortal ? t('portalConfirm') : manual ? t('mailConfirmSelf') : t(already_sent ? 'mailConfirmAgain' : 'mailConfirmSend').replace('{address}', () => to);
  if (!confirm(prompt)) return;

  busy.value = true;
  error.value = '';
  notice.value = '';
  try {
    const body = viaPortal ? { mappe_id: mappe.id, portal: true }
      : manual ? { mappe_id: mappe.id, subject: subject || undefined, to: /^[^\s@]+@[^\s@]+$/.test(to) ? to : undefined }
      : { mappe_id: mappe.id, account_id: account.id, to, subject, text, again: already_sent };
    const post = (payload) => api(`${path}/${manual || viaPortal ? 'sent-manually' : 'send'}`, { method: 'POST', body: payload });
    let result;
    try {
      result = await post(body);
    } catch (e) {
      // the hub cannot be asked whether another device already sent it: the person decides
      if (manual || viaPortal || e.message !== 'sync failed') throw e;
      if (!confirm(t('mailConfirmOffline'))) {
        notice.value = 'mailNotSent';
        return;
      }
      result = await post({ ...body, offline_ok: true });
    }
    again.value = false;
    await load();
    notice.value = result.last_error || '';
    emit('sent');
  } catch (e) {
    if (e.message === 'already_sent') draft.value.already_sent = true;
    error.value = t(e.message) === e.message ? 'mailSendFailed' : e.message;
  } finally {
    busy.value = false;
  }
}

const me = (key) => portal.value.me[key] ?? '';
const lines = computed(() => {
  const [vor, ...nach] = me('name').trim().split(/\s+/);
  return [['firstName', vor], ['lastName', nach.join(' ')], ['email', me('email')], ['phone', me('phone')], ['p_mobile', me('mobile')], ['address', me('street')], ['portalCity', [me('postal_code'), me('city')].filter(Boolean).join(' ')]]
    .filter(([, value]) => value);
});
async function copy(key, value) {
  try {
    if (key === 'letter') value = (await api(`/studio/documents/${letter.value.id}/text`)).text;
    await navigator.clipboard.writeText(value);
    copied.value = key;
    setTimeout(() => { copied.value = ''; }, 1500);
  } catch { error.value = 'copyFailed'; }
}

async function setFollowUp() {
  try {
    await api(`/applications/${props.applicationId}`, { method: 'PATCH', body: { follow_up_at: followUp.value || null } });
    emit('sent'); // the application changed: the page around reloads it
  } catch {
    error.value = 'followUpFailed';
  }
}
</script>

<template>
  <section class="card compose">
    <h3>{{ t(mode === 'portal' && !draft?.sent ? 'portalTitle' : 'mailCompose') }}</h3>
    <p v-if="error" v-reveal role="alert">{{ t(error) }}</p>
    <p v-if="notice" role="status">{{ t(notice) }}</p>
    <template v-if="draft">
      <!-- once sent: what happened, not the form again -->
      <div v-if="draft.sent && !again" class="done" role="status">
        <b>✓ {{ [t('sentOn'), fmt(draft.sent.date), draft.sent.source === 'portal' ? t('viaPortal') : draft.sent.to_addr && `${t('sentTo')} ${draft.sent.to_addr}`].filter(Boolean).join(' ') }}</b>
        <span v-if="draft.sent.subject" class="mut">{{ draft.sent.subject }}</span>
        <label class="inline">{{ t('followUpOn') }} <input v-model="followUp" type="date" @change="setFollowUp" /></label>
        <details class="adv">
          <summary>⋯ {{ t('more') }}</summary>
          <button type="button" @click="again = true">{{ t('mailSendAgain') }}</button>
        </details>
      </div>
      <template v-else>
        <p v-if="draft.already_sent" role="status">{{ t('already_sent') }}</p>
        <Segmented v-model="mode" bare :label="t('sendWay')" :options="[{ value: 'mail', label: t('wayMail') }, { value: 'portal', label: t('wayPortal') }]" />
        <template v-if="mode === 'portal'">
          <p class="mut">{{ t('portalHint') }}</p>
          <p v-if="portal.url"><a class="btn" :href="portal.url" target="_blank" rel="noopener noreferrer">{{ t('portalOpen') }} ↗</a></p>
          <div v-for="[key, value] in lines" :key="key" class="li">
            <span><span class="mut">{{ t(key) }}</span> {{ value }}</span>
            <button type="button" @click="copy(key, value)">{{ copied === key ? `✓ ${t('copied')}` : t('copy') }}</button>
          </div>
          <p v-if="!lines.length" class="mut">{{ t('portalNoProfile') }} <a href="#/me/person">{{ t('fieldsFill') }}</a></p>
          <p class="inline">
            <button v-if="letter" type="button" @click="copy('letter')">{{ copied === 'letter' ? `✓ ${t('copied')}` : t('portalLetterCopy') }}</button>
            <a v-if="letter" class="btn" :href="`/api/v1/studio/documents/${letter.id}/docx`" download>{{ t('portalLetter') }}</a>
            <a v-if="draft.mappe" class="btn" :href="`/api/v1/studio/mappen/${draft.mappe.id}/pdf`" :download="draft.mappe.name">{{ t('mailDownloadMappe') }}</a>
          </p>
          <p v-if="!draft.mappe" class="mut">{{ t('mailNoMappe') }} <a :href="step('unterlagen')">{{ t('s_unterlagen') }}</a></p>
          <FieldWarning v-if="draft.mappe?.missing.length" :label="t('folder')" :fields="draft.mappe.missing" @changed="reloadFields" />
          <button type="button" :disabled="busy || !draft.mappe" @click="submit(false, true)">{{ t('portalMark') }}</button>
        </template>
        <template v-else>
        <ul class="checks" :aria-label="t('checklist')">
          <li v-for="c in checks" :key="c.label" :class="{ bad: !c.ok }">
            <span aria-hidden="true">{{ c.ok ? '✓' : '⚠' }}</span>
            <span>{{ t(c.label) }}<span class="sr">: {{ t(c.ok ? 'checkOk' : 'checkOpen') }}</span><span v-if="!c.ok && c.why" class="mut"> · {{ c.why }}</span></span>
            <a v-if="!c.ok && c.href" class="btn" :href="c.href">{{ t('checkFix') }}</a>
            <button v-else-if="!c.ok" type="button" @click="focus(c.field)">{{ t('checkFix') }}</button>
          </li>
        </ul>
        <p v-if="draft.mappe && !draft.mappe.final" class="mut">{{ t('mailMappeUnfinal') }}</p>

        <!-- the mail as the recipient gets it; the fields are edited right in it -->
        <form ref="form" class="letter" @submit.prevent="submit()">
          <p v-if="draft.account" class="mut">{{ t('mailFrom') }}: {{ draft.account.display_name }} &lt;{{ draft.account.address }}&gt;</p>
          <label>{{ t('mailTo') }} <input v-model.trim="draft.to" name="to" type="email" required maxlength="254" data-focus="senden" /></label>
          <label>{{ t('mailSubject') }} <input v-model.trim="draft.subject" name="subject" required maxlength="998" /></label>
          <label>{{ t('mailText') }} <textarea v-model="draft.text" name="text" rows="8" maxlength="20000"></textarea></label>
          <p v-if="draft.mappe">📎 <a class="btn" :href="`/api/v1/studio/mappen/${draft.mappe.id}/pdf`" target="_blank">{{ draft.mappe.name }}</a>
            <span v-if="attached" class="mut"> {{ size(attached.size) }}</span></p>
          <p v-else class="mut">{{ t('mailNoMappe') }} <a :href="step('unterlagen')">{{ t('s_unterlagen') }}</a></p>
          <FieldWarning v-if="draft.mappe?.missing.length" :label="t('folder')" :fields="draft.mappe.missing" @changed="reloadFields" />
          <button :disabled="busy || !canSend || !draft.mappe">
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
      </template>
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
