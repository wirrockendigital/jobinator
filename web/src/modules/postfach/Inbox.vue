<script setup>
// Postfach as a webmailer (mockups/ui-entwurf-postfach-gespraeche.html, direction A): list on the left, reading pane on the right.
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { api } from '../../api.js';
import { lang, plural, t } from '../../i18n.js';
import ListState from '../../ListState.vue';
import RowMenu from '../../RowMenu.vue';
import DraftDialog from './DraftDialog.vue';
import { likely } from './match.js';

const mails = ref(null); // every mail with an application, and the unassigned ones
const applications = ref([]);
const contacts = ref([]);
const companies = ref([]);
const accounts = ref(null);
const filter = ref('open'); // 'open' | 'all'
const only = ref(''); // application id the list is limited to
const picking = ref(false);
const pickQuery = ref('');
const current = ref(null); // selected mail id
const opened = ref(false); // phone: the mail fills the screen
const other = ref(false); // the "other application" box of the selected mail
const pickError = ref(false); // "Zuordnen" without a chosen application
const choice = reactive({}); // mail id -> chosen application id
const busy = ref(false);
const error = ref('');
const message = ref('');
const importField = ref(null);
const phone = ref(matchMedia('(max-width: 700px)').matches);
const media = matchMedia('(max-width: 700px)');
const onMedia = () => { phone.value = media.matches; };
onMounted(() => media.addEventListener('change', onMedia));
onBeforeUnmount(() => media.removeEventListener('change', onMedia));

const load = async () => { mails.value = await api('/postfach/mails'); };
const loadAccounts = async () => { accounts.value = await api('/postfach/accounts'); };
onMounted(async () => {
  try {
    [mails.value, applications.value, contacts.value, companies.value, accounts.value] = await Promise.all(
      ['/postfach/mails', '/applications', '/contacts', '/companies', '/postfach/accounts'].map((path) => api(path)));
  } catch (e) {
    error.value = e.text;
  }
});

const appOf = (id) => applications.value.find((a) => a.id === id);
const firma = (mail) => appOf(mail.application_id)?.company_name ?? '';
const name = (a) => [a.company_name, a.job_title].filter(Boolean).join(' · ');
const open = computed(() => mails.value?.filter((m) => !m.application_id) ?? []);
const shown = computed(() => (only.value ? mails.value?.filter((m) => m.application_id === only.value)
  : filter.value === 'all' ? mails.value : mails.value && open.value));
const selected = computed(() => shown.value?.find((m) => m.id === current.value) ?? (phone.value ? null : shown.value?.[0] ?? null));
const suggestion = (mail) => (mail.application_id ? null : likely({ from: mail.from, subject: mail.subject }, applications.value, contacts.value, companies.value));
const hits = computed(() => {
  const q = pickQuery.value.trim().toLowerCase();
  return applications.value.filter((a) => name(a).toLowerCase().includes(q));
});
const count = (id) => mails.value?.filter((m) => m.application_id === id).length ?? 0;
const lead = computed(() => (only.value ? t('pf_leadOne').replace('{x}', appOf(only.value)?.company_name ?? '')
  : filter.value === 'all' ? t('pf_leadAll') : t('pf_leadOpen')));

// why fetching cannot work; '' once an account has a password
const blocked = computed(() => (!accounts.value ? '' : !accounts.value.length ? 'mailNoAccountFetch' : accounts.value.some((a) => a.has_password) ? '' : 'mail_password_missing'));
const fetchError = computed(() => accounts.value?.find((a) => a.last_error)?.last_error ?? '');
const lastFetch = computed(() => accounts.value?.map((a) => a.last_check_at).filter(Boolean).sort().at(-1));

const locale = () => (lang.value === 'de' ? 'de-DE' : 'en-GB');
const short = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  return d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString(locale(), { day: '2-digit', month: '2-digit' });
};
const full = (iso) => (iso ? new Date(iso).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' }) : '');
function ago(iso) {
  const seconds = (Date.parse(iso) - Date.now()) / 1000;
  const [unit, per] = [['minute', 60], ['hour', 3600], ['day', 86400]].findLast(([, s]) => Math.abs(seconds) >= s) ?? ['minute', 60];
  return new Intl.RelativeTimeFormat(locale(), { numeric: 'auto' }).format(Math.round(seconds / per), unit);
}
const GREETING = /^(guten|hallo|sehr geehrte|liebe|hi\b|dear)/i;
const preview = (mail) => (mail.text ?? '').split('\n').map((l) => l.trim()).filter(Boolean).find((l, i) => i > 0 || !GREETING.test(l)) ?? '';

async function run(action) {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  message.value = '';
  try {
    message.value = await action();
    await load();
  } catch (e) {
    error.value = e.text;
  } finally {
    busy.value = false;
  }
}
const fetchNow = () => run(async () => {
  const { fetched, assigned } = await api('/postfach/fetch', { method: 'POST' });
  await loadAccounts();
  return `${fetched} ${t('mailFetched')}, ${assigned} ${t('mailAssignedCount')}`;
});
const assign = (mail, applicationId) => {
  if (!applicationId) { choice[mail.id] = ''; other.value = !!mail.application_id; pickError.value = true; return; }
  pickError.value = false;
  return run(async () => {
    await api(`/postfach/mails/${mail.id}/assign`, { method: 'POST', body: { application_id: applicationId } });
    other.value = false;
    return t('mailAssigned');
  });
};
const unassign = (mail) => run(async () => {
  await api(`/postfach/mails/${mail.id}/unassign`, { method: 'POST' });
  return '';
});
function pick(event) {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  run(async () => {
    const mail = await api('/postfach/import-eml', { method: 'POST', body: file, type: 'message/rfc822' });
    return t(mail.application_id ? 'mailAssigned' : 'mailEmlSaved');
  });
}
function choose(id) {
  only.value = id;
  picking.value = false;
  pickQuery.value = '';
}
function select(mail) {
  current.value = mail.id;
  other.value = pickError.value = false;
  opened.value = true;
}
watch([filter, only], () => { other.value = false; });
const trash = (mail) => confirm(t('pf_trashAsk')) && run(async () => {
  await api(`/postfach/mails/${mail.id}/trash`, { method: 'POST' });
  current.value = null;
  opened.value = false;
  return '';
});
const draft = ref(null); // the draft in the dialog
const isDraft = (mail) => mail.source === 'draft';
const editDraft = (mail) => { draft.value = { id: mail.id, to: mail.to, subject: mail.subject, text: mail.text }; };
const reply = (mail) => run(async () => {
  const row = await api(`/postfach/mails/${mail.id}/reply`, { method: 'POST' });
  draft.value = { id: row.id, to: row.to_addr, subject: row.subject, text: row.text };
  return '';
});
</script>

<template>
  <div class="mbox">
    <div class="sphead">
      <h1>{{ t('nav_mail') }}</h1>
      <div class="pf-btns">
        <button type="button" :disabled="busy" @click="importField.click()">{{ t('pf_addFile') }}</button>
        <button class="p" :disabled="busy || !!blocked" @click="fetchNow">{{ t(busy ? 'pf_fetching' : 'pf_fetch') }}</button>
        <input ref="importField" type="file" accept=".eml,message/rfc822" hidden @change="pick" />
      </div>
    </div>
    <p class="mut pf-lead">{{ lead }}<template v-if="lastFetch"> {{ t('pf_lastFetch') }}: {{ full(lastFetch) }}.</template></p>
    <p v-if="blocked && accounts.length" class="pf-lead" role="status">{{ t(blocked) }} <a href="#/accounts">{{ t('pf_errBtn') }}</a></p>
    <p v-if="message" role="status" class="okt">{{ message }}</p>

    <div v-if="fetchError" class="card pf-err" role="alert">
      <h2>{{ t('pf_errTitle') }}</h2>
      <p>{{ t(fetchError) }}</p>
      <p class="mut">{{ t('pf_errText') }}</p>
      <div class="pf-acts">
        <a class="btn p" href="#/accounts">{{ t('pf_errBtn') }}</a>
        <button type="button" :disabled="busy || !!blocked" @click="fetchNow">{{ t('pf_retry') }}</button>
      </div>
    </div>
    <p v-if="error" role="alert" class="errm">{{ error }}</p>
    <ListState v-if="!mails" :list="mails" text="" :failed="!!error" />

    <div v-else-if="accounts && !accounts.length && !mails.length" class="card nothing pf-empty">
      <h2>{{ t('pf_noAccTitle') }}</h2>
      <p class="mut">{{ t('pf_noAccText') }}</p>
      <a class="btn" href="#/accounts">{{ t('pf_noAccBtn') }}</a>
    </div>

    <div v-else-if="!mails.length" class="card nothing pf-empty">
      <h2>{{ t('pf_noMailsTitle') }}</h2>
      <p class="mut">{{ t('pf_noMailsText') }}</p>
    </div>

    <div v-else-if="filter === 'open' && !only && !open.length" class="card nothing pf-empty">
      <h2>{{ t('pf_allDoneTitle') }}</h2>
      <p class="mut">{{ t('pf_allDoneText') }}</p>
      <div class="pf-acts"><a class="btn" href="#/pipeline">{{ t('pf_toApplications') }}</a><button type="button" @click="filter = 'all'">{{ t('pf_showAll') }}</button></div>
    </div>

    <div v-else class="pf-wrap" :class="{ one: opened }">
      <section class="pf-col pf-left" :aria-label="t('nav_mail')">
        <div class="pf-bar">
          <div class="pf-fchips" role="group" :aria-label="t('pf_filter')">
            <button :class="{ on: filter === 'open' && !only }" :aria-pressed="filter === 'open' && !only" @click="filter = 'open'; only = ''">{{ t('pf_filterOpen') }}<span>{{ open.length }}</span></button>
            <button :class="{ on: filter === 'all' && !only }" :aria-pressed="filter === 'all' && !only" @click="filter = 'all'; only = ''">{{ t('pf_filterAll') }}<span>{{ mails.length }}</span></button>
          </div>
          <span class="mut pf-n">{{ plural(shown.length, t('pf_mail1'), t('pf_mailN')) }}</span>
        </div>
        <div class="pf-bar pf-pickbar">
          <button type="button" aria-haspopup="listbox" :aria-expanded="picking" @click="picking = !picking">{{ t(only ? 'pf_pickOne' : 'pf_pickAll') }} ▾</button>
          <span v-if="only" class="pf-etk">{{ appOf(only)?.company_name }}<button type="button" :aria-label="t('pf_clearFilter')" @click="only = ''">×</button></span>
          <div v-if="picking" class="pf-pop" role="listbox" @keydown.esc="picking = false">
            <div class="pf-ph"><h2>{{ t('pf_pickTitle') }}</h2><button type="button" :aria-label="t('closeIt')" @click="picking = false">×</button></div>
            <div class="pf-pickbox">
              <label class="hint" for="pf-q">{{ t('pf_pickSearch') }}</label>
              <input id="pf-q" v-model="pickQuery" type="search" :placeholder="t('pf_pickPlaceholder')" />
              <div class="pf-pickl">
                <button type="button" :class="{ on: !only }" @click="choose('')"><b>{{ t('pf_pickAllItem') }}</b></button>
                <button v-for="a in hits" :key="a.id" type="button" :class="{ on: only === a.id }" @click="choose(a.id)"><span><b>{{ a.company_name }}</b> <span class="mut">{{ a.job_title ? `· ${a.job_title}` : '' }}</span></span><span class="mut">{{ count(a.id) }}</span></button>
                <p v-if="!hits.length" class="mut">{{ t('pf_pickNone') }}</p>
              </div>
            </div>
          </div>
        </div>
        <div class="pf-scroll" role="list">
          <p v-if="!shown.length" class="mut pf-none">{{ t(only ? 'pf_emptyOne' : 'pf_emptyFilter') }}</p>
          <button v-for="m in shown" :key="m.id" class="pf-row" :class="{ sel: m.id === selected?.id && !phone }" :aria-current="m.id === selected?.id" role="listitem" @click="select(m)">
            <span class="l1"><b>{{ isDraft(m) ? t('dr_tag') : m.from || t('mailNoSubject') }}</b><span>{{ short(m.date) }}</span></span>
            <span class="l2">{{ m.subject || t('mailNoSubject') }}</span>
            <span class="l3">{{ preview(m) }}</span>
            <span v-if="firma(m) || suggestion(m) || m.kind" class="l4">
              <span v-if="m.kind" class="pf-etk">{{ t(`pf_kind_${m.kind}`) }}</span>
              <span v-if="firma(m)" class="pf-etk">{{ firma(m) }}</span>
              <span v-else class="pf-etk dash">{{ t('pf_guess').replace('{x}', suggestion(m).company_name) }}</span>
            </span>
          </button>
        </div>
      </section>

      <section v-if="selected && (!phone || opened)" class="pf-col pf-right" :class="{ full: phone }" :aria-label="t('pf_reading')">
        <button v-if="phone" type="button" class="pf-back" @click="opened = false">‹ {{ t('nav_mail') }}</button>
        <div class="pf-bar pf-tools">
          <div class="pf-acts">
            <button v-if="!selected.application_id || other" type="button" class="strong" :disabled="busy" @click="assign(selected, choice[selected.id] || (!other && suggestion(selected)?.id))">{{ t('mailAssign') }}</button>
            <button type="button" :aria-pressed="other" @click="other = !other">{{ t('pf_other') }}</button>
            <button v-if="isDraft(selected)" type="button" class="strong" @click="editDraft(selected)">{{ t('dr_edit') }}</button>
            <button v-else-if="selected.from && selected.direction !== 'out'" type="button" :disabled="busy" @click="reply(selected)">{{ t('pf_reply') }}</button>
          </div>
          <RowMenu v-if="selected.file_id || selected.direction === 'in'">
            <a v-if="selected.file_id" :href="`/api/v1/postfach/mails/${selected.id}/eml`" download>{{ t('pf_download') }}</a>
            <button v-if="selected.direction === 'in'" type="button" :disabled="busy" @click="trash(selected)">{{ t('pf_trash') }}</button>
          </RowMenu>
        </div>
        <div class="pf-scroll">
          <article class="pf-read">
            <div class="pf-head">
              <h2>{{ selected.subject || t('mailNoSubject') }}</h2>
              <span v-if="selected.kind" class="pf-etk">{{ t(`pf_kind_${selected.kind}`) }}</span>
              <span v-if="firma(selected)" class="pf-etk">{{ firma(selected) }}<button type="button" :disabled="busy" :aria-label="t('pf_unassign')" :title="t('pf_unassign')" @click="unassign(selected)">×</button></span>
              <span v-else-if="suggestion(selected)" class="pf-etk dash">{{ t('pf_guess').replace('{x}', suggestion(selected).company_name) }}</span>
            </div>
            <p class="pf-from">{{ selected.from }}<span v-if="selected.to" class="mut"> → {{ selected.to }}</span></p>
            <p class="mut">{{ full(selected.date) }}<template v-if="selected.date"> · {{ ago(selected.date) }}</template></p>
            <div v-if="!selected.application_id || other" class="pf-why">
              <b v-if="selected.application_id">{{ t('pf_otherPick') }}</b>
              <b v-else-if="suggestion(selected)">{{ t('pf_belongs').replace('{x}', suggestion(selected).company_name) }}</b>
              <b v-else>{{ t('pf_none') }}</b>
              <span v-if="suggestion(selected) && !selected.application_id" class="mut">{{ suggestion(selected).job_title }}</span>
              <span v-else-if="!selected.application_id" class="mut">{{ t('pf_noneHint') }}</span>
              <select v-if="other || !suggestion(selected)" v-model="choice[selected.id]" :aria-label="t('pf_chooseApp')">
                <option value="">{{ t('pf_chooseApp') }}</option>
                <option v-for="a in applications" :key="a.id" :value="a.id">{{ name(a) }}</option>
              </select>
              <div v-if="pickError" class="errm" role="alert">{{ t('pf_chooseFirst') }}</div>
            </div>
            <div class="pf-body">{{ selected.text }}</div>
          </article>
        </div>
      </section>
      <section v-else-if="!phone" class="pf-col pf-right"><p class="mut pf-none">{{ t('pf_noneSelected') }}</p></section>
    </div>
    <DraftDialog v-if="draft" :draft="draft" @close="draft = null" @changed="load" />
  </div>
</template>

<style scoped>
.pf-btns { display: flex; flex-wrap: wrap; gap: 8px; }
.pf-lead { margin: 0 0 12px; }
.pf-acts { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.pf-empty, .pf-err { margin-bottom: 12px; flex: none; }
.pf-err { border-color: var(--bad); }
.pf-err h2, .pf-empty h2 { margin: 0 0 4px; font-size: 17px; }
.pf-err h2 { color: var(--bad); }
/* edge to edge of the main area: the page's side padding is taken back */
.pf-wrap { flex: 1; min-height: 0; display: grid; grid-template-columns: 420px minmax(0, 1fr); margin: 0 calc(-1 * max(24px, env(safe-area-inset-right))) 0 -24px; border-top: 1px solid var(--line); background: var(--card); overflow: hidden; }
.pf-col { display: flex; flex-direction: column; min-height: 0; min-width: 0; }
.pf-left { border-right: 1px solid var(--line); }
.pf-bar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: space-between; padding: 8px 12px; min-height: 52px; border-bottom: 1px solid var(--line); background: var(--bg); position: relative; }
.pf-pickbar { justify-content: flex-start; min-height: 0; }
.pf-fchips { display: flex; gap: 6px; }
.pf-fchips button { border-radius: 99px; padding: 3px 12px; font-size: 13px; }
.pf-fchips button.on { border: 2px solid var(--fg); padding: 2px 11px; font-weight: 700; background: var(--soft); }
.pf-fchips span { color: var(--mut); font-weight: 400; margin-left: 6px; }
.pf-n { font-size: 12.5px; white-space: nowrap; }
.pf-scroll { flex: 1; min-height: 0; overflow: auto; }
.pf-none { padding: 16px; margin: 0; }
.pf-row { display: flex; flex-direction: column; gap: 2px; width: 100%; text-align: left; border: 0; border-top: 1px solid var(--line); border-radius: 0; padding: 12px 16px; background: none; }
.pf-row:first-child { border-top: 0; }
.pf-row:hover { background: var(--soft); }
.pf-row.sel { background: var(--soft); box-shadow: inset 3px 0 0 var(--fg); }
.pf-row > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 100%; }
.pf-row .l1 { display: flex; justify-content: space-between; gap: 8px; }
.pf-row .l1 b { overflow: hidden; text-overflow: ellipsis; }
.pf-row .l1 span { color: var(--mut); font-size: 12.5px; }
.pf-row .l3 { color: var(--mut); font-size: 13px; }
.pf-row .l4 { margin-top: 4px; }
.pf-etk { display: inline-flex; align-items: center; gap: 4px; border: 1px solid var(--line2); background: var(--soft); border-radius: 6px; padding: 1px 8px; font-size: 12.5px; font-weight: 600; max-width: 100%; }
.pf-etk.dash { border-style: dashed; background: none; color: var(--mut); font-weight: 500; }
.pf-etk button { border: 0; background: none; padding: 0 2px; font-size: 16px; line-height: 1; color: var(--mut); min-width: 24px; min-height: 24px; }
.pf-pop { position: absolute; z-index: 5; left: 12px; top: calc(100% + 4px); width: min(380px, calc(100vw - 48px)); background: var(--card); border: 1px solid var(--line); border-radius: 10px; box-shadow: 0 8px 24px #0004; padding: 10px; color: var(--fg); }
.pf-pickbox input { width: 100%; box-sizing: border-box; margin-bottom: 6px; }
.pf-pickl { max-height: 280px; overflow: auto; display: flex; flex-direction: column; }
.pf-pickl button { display: flex; justify-content: space-between; gap: 8px; text-align: left; border: 0; border-radius: 6px; background: none; }
.pf-pickl button:hover, .pf-pickl button.on { background: var(--soft); }
.pf-tools { justify-content: space-between; }
.pf-read { padding: 20px 28px 32px; max-width: 900px; }
.pf-head { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; }
.pf-head h2 { margin: 0; font-size: 21px; line-height: 1.3; }
.pf-from { margin: 8px 0 0; }
.pf-why { margin: 14px 0; padding: 12px; border: 1px dashed var(--line2); border-radius: 10px; display: flex; flex-direction: column; gap: 8px; align-items: flex-start; }
.pf-why select { max-width: 100%; }
.strong { border-color: var(--fg); font-weight: 700; }
.link { border: 0; background: none; color: var(--acc); text-decoration: underline; padding: 0 4px; }
.pf-body { white-space: pre-wrap; overflow-wrap: anywhere; margin-top: 12px; max-width: 70ch; }
.pf-back { align-self: flex-start; border: 0; background: none; padding: 10px 14px; color: var(--mut); }
.pf-ph { display: none; }
@media (max-width: 700px) {
  .pf-wrap { display: block; margin: 0; border: 1px solid var(--line); border-radius: 12px; }
  .pf-right.full { position: fixed; inset: 0; z-index: 45; background: var(--card); overflow: auto; padding-bottom: env(safe-area-inset-bottom); }
  .pf-right.full .pf-scroll { overflow: visible; }
  .pf-read { padding: 16px; }
  .pf-pop { position: fixed; inset: auto 0 0 0; z-index: 46; width: auto; max-height: 80vh; overflow: auto; border-radius: 14px 14px 0 0; border: 0; padding: 0; box-shadow: 0 0 0 100vmax #0006; }
  .pf-ph { display: flex; justify-content: space-between; align-items: center; padding: 12px 12px 0 20px; }
  .pf-ph h2 { margin: 0; font-size: 18px; }
  .pf-ph button { border: 0; background: none; font-size: 22px; width: 44px; height: 44px; }
  .pf-pickbox { padding: 12px 20px calc(16px + env(safe-area-inset-bottom)); }
  .pf-pickl { max-height: 50vh; }
}
</style>
