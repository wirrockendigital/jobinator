<script setup>
import { computed, onMounted, ref } from 'vue';
import { api } from '../../api.js';
import { lang, t } from '../../i18n.js';
import { openPane } from '../../pane.js';
import RowMenu from '../../RowMenu.vue';
import SettingsPage from '../../SettingsPage.vue';
import DavPanel from './DavPanel.vue';

const state = ref(null);
const busy = ref(false), error = ref(''), message = ref('');
const formatRun = (iso) => new Date(iso).toLocaleString(lang.value === 'de' ? 'de-DE' : 'en-GB', { dateStyle: 'short', timeStyle: 'short' });
// 'HTTP 500' has no translation and is shown as it is
const text = (code) => (code.startsWith('HTTP ') || t(code) !== code ? t(code) : t('davFailed'));

async function action(fn) {
  if (busy.value) return;
  busy.value = true;
  error.value = message.value = '';
  try { await fn(); } catch (e) { error.value = e.text; }
  finally { busy.value = false; }
}
const load = async () => { state.value = await api('/dav/settings'); };
onMounted(() => action(load));
const put = (body) => action(async () => { state.value = await api('/dav/settings', { method: 'PUT', body }); });

const edit = (kind) => openPane(DavPanel, { title: t(kind === 'caldav' ? 'set_davCal' : 'set_davBookTitle'), kind, state: state.value, sheet: true, onSaved: load });
// what is chosen: the last part of its address
const chosen = (url) => (url ? decodeURIComponent(url.replace(/\/$/, '').split('/').pop()) : t('davNothing'));
const ready = computed(() => state.value?.has_password && (state.value.event_url || state.value.task_url || state.value.book_url));
const send = () => action(async () => {
  state.value = await api('/dav/sync', { method: 'POST' });
  if (!state.value.last_error) message.value = t('davSent');
});
const disconnect = () => confirm(t('set_davOffConfirm')) && put({ url: '' });
</script>

<template>
  <SettingsPage :title="t('set_davSettings')" :lead="t('davHint')">
    <template v-if="ready" #action><button class="btn p" :disabled="busy" @click="send">{{ t('davSendNow') }}</button></template>
    <p v-if="error" role="alert" class="errm">{{ error }}</p>
    <p v-if="message" role="status" class="note">{{ message }}</p>
    <p v-if="!state && !error" class="mut" role="status">{{ t('loading') }}</p>
    <div v-else-if="state && !state.has_password" class="nothing">
      <h2>{{ t('set_davEmptyTitle') }}</h2>
      <p class="mut">{{ t('set_davEmpty') }}</p>
      <button class="p" @click="edit('caldav')">{{ t('set_davCalConnect') }}</button>
    </div>
    <template v-else-if="state">
      <div class="card rows">
        <div class="prow">
          <div class="pmain">
            <b>{{ t('calendar') }}</b>
            <div class="sub2"><span v-if="state.last_error" class="wt">⚠ {{ t('set_error') }}</span><span v-else-if="state.event_url || state.task_url" class="okt">● {{ t('set_connected') }}</span><span v-else class="wt">⚠ {{ t('set_davPick') }}</span><span class="mut"> · {{ state.username }}</span></div>
            <div class="mut">{{ t('davEventCalendar') }}: {{ chosen(state.event_url) }} · {{ t('davTaskCalendar') }}: {{ chosen(state.task_url) }}</div>
          </div>
          <div class="ctl"><button @click="edit('caldav')">{{ t('edit') }}</button><RowMenu><button @click="disconnect">{{ t('set_davOff') }}</button></RowMenu></div>
        </div>
        <div class="prow">
          <div class="pmain">
            <b>{{ t('contacts') }}</b>
            <div class="sub2"><span v-if="state.book_url" class="okt">● {{ t('set_connected') }}</span><span v-else class="mut">{{ t('set_none') }}</span></div>
            <div v-if="state.book_url" class="mut">{{ t('davBook') }}: {{ chosen(state.book_url) }}</div>
          </div>
          <div class="ctl"><button @click="edit('carddav')">{{ t(state.book_url ? 'edit' : 'davConnect') }}</button></div>
        </div>
      </div>
      <p v-if="state.last_error" role="alert" class="errm">⚠ {{ text(state.last_error) }}</p>
      <p v-if="state.last_sync_at" class="mut">{{ t('davLastSync') }} {{ formatRun(state.last_sync_at) }}</p>
      <h2 class="sect">{{ t('set_davWhat') }}</h2>
      <div class="card switches">
        <label v-for="flag in ['send_events', 'send_tasks', 'send_followups', 'send_contacts']" :key="flag" class="swrow">
          <span><b>{{ t(`dav_${flag}`) }}</b></span>
          <input type="checkbox" role="switch" :checked="state[flag]" :disabled="busy" @change="put({ [flag]: $event.target.checked })" />
        </label>
      </div>
      <p class="mut">{{ t('davAlarms') }}</p>
    </template>
  </SettingsPage>
</template>
