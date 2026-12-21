<script setup>
// Send the application: a button on the page, the dialog "Bewerbung senden" behind it (mockups/ui-entwurf-postfach-gespraeche.html).
// Another part may open it: <Compose ref="…" /> and ref.open().
import { computed, onMounted, ref } from 'vue';
import { api } from '../../api.js';
import { t, size, fmt, lang, openFields } from '../../i18n.js';
import FieldWarning from '../studio/FieldWarning.vue';
import Modal from '../../Modal.vue';
import Segmented from '../../Segmented.vue';

const props = defineProps({ applicationId: { type: String, required: true } });
const emit = defineEmits(['sent']);
const path = `/postfach/applications/${props.applicationId}`;
const step = (name) => `#/application/${props.applicationId}/${name}`;
const draft = ref(null);
const studio = ref(null); // documents and folders; stays null when the module is off
const application = ref(null);
const busy = ref(false);
const error = ref('');
const notice = ref('');
const followUp = ref('');
const shown = ref(false);
const confirming = ref(''); // '' | 'mail' | 'portal' | 'self': the question before something goes out
const tried = ref(false); // errors appear after the first try
const again = ref(false); // the done view gives way to the form
const mode = ref('mail'); // 'mail' | 'portal': how the application goes out
const portal = ref({ url: '', me: {} }); // the job's address and the person's profile for the copy lines
const copied = ref('');
const canSend = computed(() => draft.value?.account?.has_password);
const attached = computed(() => studio.value?.mappen.find((m) => m.id === draft.value.mappe?.id));
const letter = computed(() => studio.value?.documents.find((d) => d.doc_type === 'anschreiben')?.current);
const mappeWhy = (m) => (!m ? '' : !m.final ? t('checkMappeNotFinal') : m.missing.length ? t('checkMappeOpen').replace('{n}', openFields(m.missing).length) : '');
const lead = computed(() => [application.value?.company_name, application.value?.job_title].filter(Boolean).join(' · '));
const in7Days = () => { const d = new Date(); d.setDate(d.getDate() + 7); return d.toLocaleDateString('sv'); };
const when = (iso) => new Date(iso.length === 10 ? `${iso}T12:00` : iso)
  .toLocaleDateString(lang.value === 'de' ? 'de-DE' : 'en-GB', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' });

// what keeps the mail from going out, shown at the field and as a list on top
const errors = computed(() => {
  const d = draft.value;
  if (!tried.value || !d || mode.value !== 'mail') return [];
  return [
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.to) && { text: t(d.to ? 'sd_toInvalid' : 'sd_toEmpty'), field: 'to' },
    !d.subject && { text: t('sd_subjectEmpty'), field: 'subject' },
    !d.text.trim() && { text: t('sd_textEmpty'), field: 'text' },
    !d.mappe && { text: t('sd_mappeMissing'), field: 'map' },
  ].filter(Boolean);
});
const fieldError = (field) => errors.value.find((e) => e.field === field)?.text;
const portalErrors = computed(() => (tried.value && mode.value === 'portal' && !draft.value?.mappe ? [{ text: t('sd_mappeMissing'), field: 'map' }] : []));

async function load() {
  try {
    [draft.value, studio.value, application.value, portal.value.me] = await Promise.all([
      api(`${path}/draft`), api(`/studio/applications/${props.applicationId}`).catch(() => null), api(`/applications/${props.applicationId}`),
      api('/stimme/profile').catch(() => ({})), // module off: no copy lines
    ]);
    followUp.value ||= application.value.follow_up_at ?? '';
    portal.value.url = application.value.job_id ? (await api(`/jobs/${application.value.job_id}`).catch(() => null))?.url ?? '' : '';
  } catch {
    error.value = 'mailDraftFailed';
  }
}
// old links to the step "senden" (#/application/<id>/senden) open the dialog at once
onMounted(() => load().then(() => { if (location.hash.endsWith('/senden') && draft.value) open(); }));
async function open() {
  tried.value = false;
  again.value = false;
  error.value = notice.value = '';
  if (!followUp.value && !draft.value?.sent) followUp.value = in7Days(); // Eric: the one place where a date is filled in
  shown.value = true;
}
defineExpose({ open });
// a warning was switched off: only the warnings are read again, the typed mail stays
async function reloadFields() {
  try {
    draft.value.mappe = (await api(`${path}/draft`)).mappe;
    studio.value = await api(`/studio/applications/${props.applicationId}`).catch(() => null);
  } catch {
    error.value = 'mailDraftFailed';
  }
}

// the main button: check first, then ask once
const closing = computed(() => (draft.value?.sent && !again.value) || (mode.value === 'mail' && !canSend.value)); // nothing to send: the button only closes
function ask() {
  if (closing.value) { shown.value = false; return; }
  tried.value = true;
  if (mode.value === 'mail' ? errors.value.length : !draft.value.mappe) return;
  confirming.value = mode.value;
}
const question = computed(() => {
  const { to, already_sent } = draft.value ?? {};
  return confirming.value === 'portal' ? { title: t('sd_portalAsk'), text: t('portalConfirm'), ok: t('portalMark') }
    : confirming.value === 'self' ? { title: t('sd_selfAsk'), text: t('mailConfirmSelf'), ok: t('sd_yes') }
      : { title: t('sd_sendAsk').replace('{address}', to), text: t(already_sent ? 'mailConfirmAgain' : 'sd_sendText').replace('{address}', to), ok: t('sd_sendConfirm') };
});

async function submit(kind) {
  if (busy.value || !draft.value?.mappe) return;
  const { account, mappe, to, subject, text, already_sent } = draft.value;
  const manual = kind === 'self', viaPortal = kind === 'portal';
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
    if (followUp.value && followUp.value !== application.value.follow_up_at) await setFollowUp();
    await load();
    notice.value = result.last_error || '';
    emit('sent');
  } catch (e) {
    if (e.message === 'already_sent') draft.value.already_sent = true;
    error.value = t(e.message) === e.message ? 'mailSendFailed' : e.message;
  } finally {
    busy.value = false;
    confirming.value = '';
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
    application.value.follow_up_at = followUp.value || null;
    emit('sent'); // the application changed: the page around reloads it
  } catch {
    error.value = 'followUpFailed';
  }
}
const mappeUrl = computed(() => `/api/v1/studio/mappen/${draft.value.mappe.id}/pdf`);
</script>

<template>
  <section v-if="draft" class="card compose">
    <h3>{{ t('sd_title') }}</h3>
    <p v-if="draft.sent" class="okt" role="status">✓ {{ [t('sentOn'), fmt(draft.sent.date), draft.sent.source === 'portal' ? t('viaPortal') : draft.sent.to_addr && `${t('sentTo')} ${draft.sent.to_addr}`].filter(Boolean).join(' ') }}</p>
    <p v-else class="mut">{{ t('sd_lead') }}</p>
    <p v-if="error && !shown" role="alert" class="errm">{{ t(error) }}</p>
    <button type="button" @click="open">{{ t(draft.sent ? 'sd_details' : 'sd_open') }}</button>
  </section>
  <p v-else-if="error" role="alert" class="errm">{{ t(error) }}</p>

  <Modal v-if="shown && draft" class="pf-wide" :title="t(draft.sent && !again ? 'sd_sentTitle' : 'sd_title')" :lead="lead"
    :ok="closing ? t('closeIt') : t(mode === 'portal' ? 'portalMark' : draft.already_sent ? 'mailSendAgain' : 'sd_send')"
    :single="closing" :busy="busy" :errors="errors.length ? errors : portalErrors" @save="ask" @close="shown = false">
    <p v-if="error" role="alert" class="errm">{{ t(error) }}</p>
    <p v-if="notice" role="status">{{ t(notice) }}</p>

    <!-- once sent: what happened -->
    <div v-if="draft.sent && !again" class="sd-done" role="status">
      <h3>{{ t(draft.sent.source === 'portal' ? 'sd_doneSelf' : 'sd_done') }}</h3>
      <dl>
        <dt>{{ t('sentOn') }}</dt><dd>{{ when(draft.sent.date) }}</dd>
        <template v-if="draft.sent.source !== 'portal' && draft.sent.to_addr"><dt>{{ t('mailTo') }}</dt><dd>{{ draft.sent.to_addr }}</dd></template>
      </dl>
      <div class="field"><label for="fu">{{ t('sd_followUp') }}</label><input id="fu" v-model="followUp" type="date" class="w-s" @change="setFollowUp" /></div>
      <p v-if="draft.sent.subject" class="mut">{{ draft.sent.subject }}</p>
      <button type="button" class="link" @click="again = true">{{ t('mailSendAgain') }}</button>
    </div>

    <template v-else>
      <p v-if="draft.already_sent" role="status">{{ t('already_sent') }}</p>
      <Segmented v-model="mode" bare :label="t('sendWay')" :options="[{ value: 'mail', label: t('sd_wayMail') }, { value: 'portal', label: t('wayPortal') }]" />

      <template v-if="mode === 'portal'">
        <p class="mut">{{ t('portalHint') }}</p>
        <h4>1 · {{ t('sd_copy') }}</h4>
        <div v-for="[key, value] in lines" :key="key" class="li">
          <span><span class="mut">{{ t(key) }}</span> {{ value }}</span>
          <button type="button" @click="copy(key, value)">{{ copied === key ? `✓ ${t('copied')}` : t('copy') }}</button>
        </div>
        <p v-if="!lines.length" class="mut">{{ t('portalNoProfile') }} <a href="#/me/person">{{ t('fieldsFill') }}</a></p>
        <p v-if="letter" class="sd-acts">
          <button type="button" @click="copy('letter')">{{ copied === 'letter' ? `✓ ${t('copied')}` : t('portalLetterCopy') }}</button>
          <a class="btn" :href="`/api/v1/studio/documents/${letter.id}/docx`" download>{{ t('portalLetter') }}</a>
        </p>
        <h4>2 · {{ t('sd_downloadMappe') }}</h4>
        <div id="map" class="att" :class="{ bad: !draft.mappe }">
          <b v-if="draft.mappe">{{ draft.mappe.name }}</b><b v-else>{{ t('sd_noMappe') }}</b>
          <span v-if="attached" class="mut">{{ size(attached.size) }}</span>
          <a v-if="draft.mappe" class="btn" :href="mappeUrl" :download="draft.mappe.name">{{ t('mailDownloadMappe') }}</a>
          <a v-else class="btn" :href="step('unterlagen')" @click="shown = false">{{ t('s_unterlagen') }}</a>
        </div>
        <p v-if="!draft.mappe && tried" class="errm">{{ t('sd_mappeMissing') }}</p>
        <FieldWarning v-if="draft.mappe?.missing.length" :label="t('folder')" :fields="draft.mappe.missing" @changed="reloadFields" />
        <h4 v-if="portal.url">3 · {{ t('sd_openPortal') }}</h4>
        <p v-if="portal.url"><a class="btn" :href="portal.url" target="_blank" rel="noopener noreferrer">{{ t('portalOpen') }} ↗</a></p>
        <h4>{{ portal.url ? 4 : 3 }} · {{ t('sd_confirmPortal') }}</h4>
        <p class="mut">{{ t('sd_confirmPortalHint') }}</p>
        <div class="field"><label for="fu">{{ t('sd_followUp') }}</label><input id="fu" v-model="followUp" type="date" class="w-s" /></div>
      </template>

      <template v-else-if="!canSend">
        <div class="sd-noacc">
          <h4>{{ t('pf_noAccTitle') }}</h4>
          <p>{{ t(draft.account ? 'mail_password_missing' : 'sd_noAccount') }}</p>
          <p class="sd-acts">
            <a class="btn" href="#/accounts" @click="shown = false">{{ t('pf_noAccBtn') }}</a>
            <button type="button" @click="mode = 'portal'">{{ t('wayPortal') }}</button>
          </p>
        </div>
        <p v-if="draft.mappe" class="sd-acts">
          <a class="btn" :href="mappeUrl" :download="draft.mappe.name">{{ t('mailDownloadMappe') }}</a>
          <button v-if="!draft.already_sent" type="button" :disabled="busy" @click="confirming = 'self'">{{ t('mailMarkSelf') }}</button>
        </p>
      </template>

      <template v-else>
        <p class="mut">{{ t('mailFrom') }}: {{ draft.account.display_name }} &lt;{{ draft.account.address }}&gt;</p>
        <div class="field">
          <label for="to">{{ t('mailTo') }}</label>
          <div class="hint">{{ t('sd_toHint') }}</div>
          <input id="to" v-model.trim="draft.to" type="email" maxlength="254" :aria-invalid="!!fieldError('to') || undefined" />
          <div v-if="fieldError('to')" class="errm">{{ fieldError('to') }}</div>
        </div>
        <div class="field">
          <label for="subject">{{ t('mailSubject') }}</label>
          <input id="subject" v-model.trim="draft.subject" maxlength="998" :aria-invalid="!!fieldError('subject') || undefined" />
          <div v-if="fieldError('subject')" class="errm">{{ fieldError('subject') }}</div>
        </div>
        <div class="field">
          <label for="text">{{ t('mailText') }}</label>
          <div class="hint">{{ t('sd_textHint') }}</div>
          <textarea id="text" v-model="draft.text" rows="7" maxlength="20000" :aria-invalid="!!fieldError('text') || undefined"></textarea>
          <div v-if="fieldError('text')" class="errm">{{ fieldError('text') }}</div>
        </div>
        <div class="field">
          <div class="lab">{{ t('sd_attachment') }}</div>
          <div id="map" class="att" :class="{ bad: !draft.mappe }" tabindex="-1">
            <template v-if="draft.mappe">
              <b>📎 {{ draft.mappe.name }}</b><span v-if="attached" class="mut">{{ size(attached.size) }}</span>
              <a class="btn" :href="mappeUrl" target="_blank" rel="noopener noreferrer">{{ t('sd_view') }}</a>
            </template>
            <template v-else>
              <b>{{ t('sd_noMappe') }}</b><span class="mut">{{ t('sd_noMappeHint') }}</span>
              <a class="btn" :href="step('unterlagen')" @click="shown = false">{{ t('s_unterlagen') }}</a>
            </template>
          </div>
          <div v-if="fieldError('map')" class="errm">{{ fieldError('map') }}</div>
          <p v-if="draft.mappe && !draft.mappe.final" class="mut">{{ t('mailMappeUnfinal') }}</p>
          <p v-if="draft.mappe && mappeWhy(draft.mappe)" class="mut">{{ mappeWhy(draft.mappe) }}</p>
          <FieldWarning v-if="draft.mappe?.missing.length" :label="t('folder')" :fields="draft.mappe.missing" @changed="reloadFields" />
        </div>
        <div class="field">
          <label for="fu">{{ t('sd_followUp') }} <span class="opt mut">({{ t('sd_optional') }})</span></label>
          <div class="hint">{{ t('sd_followUpHint') }}</div>
          <input id="fu" v-model="followUp" type="date" class="w-s" />
        </div>
        <button v-if="!draft.already_sent" type="button" class="link" :disabled="busy" @click="confirming = 'self'">{{ t('mailMarkSelf') }}</button>
      </template>
    </template>
  </Modal>

  <Modal v-if="confirming" :title="question.title" :ok="question.ok" :cancel="t('sd_back')" :busy="busy" @save="submit(confirming)" @close="confirming = ''">
    <p>{{ question.text }}</p>
  </Modal>
</template>

<style scoped>
.compose { margin-bottom: 12px; }
.link { border: 0; background: none; color: var(--acc); text-decoration: underline; padding: 0; }
.att { display: flex; flex-wrap: wrap; gap: 4px 12px; align-items: center; border: 1px solid var(--line2); border-radius: 8px; padding: 10px 12px; max-width: 480px; }
.att.bad { border-color: var(--bad); }
.att > :first-child { flex: 1 1 14em; min-width: 0; overflow-wrap: anywhere; }
.sd-acts { display: flex; flex-wrap: wrap; gap: 8px; }
.sd-done dl { display: grid; grid-template-columns: max-content 1fr; gap: 4px 16px; margin: 12px 0; }
.sd-done dt { color: var(--mut); }
.sd-done dd { margin: 0; font-weight: 600; }
.sd-done h3 { margin: 0; }
.sd-noacc { border: 1px dashed var(--line2); border-radius: 10px; padding: 12px 16px; margin-top: 12px; }
.sd-noacc h4 { margin: 0 0 4px; }
h4 { margin: 16px 0 6px; }
</style>
