<script setup>
import { onMounted, ref } from 'vue';
import { api } from '../../api.js';
import { lang, t } from '../../i18n.js';
import { openPane } from '../../pane.js';
import RowMenu from '../../RowMenu.vue';
import SettingsPage from '../../SettingsPage.vue';
import LinksPanel from './LinksPanel.vue';

defineOptions({ inheritAttrs: false });

const state = ref(null);
const busy = ref(false), error = ref(''), message = ref('');
const formatRun = (iso) => new Date(iso).toLocaleString(lang.value === 'de' ? 'de-DE' : 'en-GB', { dateStyle: 'short', timeStyle: 'short' });
// 'HTTP 401' has no translation and is shown as it is
const text = (code) => (t(code) === code && !code.startsWith('HTTP ') ? t('linkFailed') : t(code));

async function action(fn) {
  if (busy.value) return;
  busy.value = true;
  error.value = message.value = '';
  try { await fn(); } catch (e) { error.value = e.text; }
  finally { busy.value = false; }
}
const load = async () => { state.value = await api('/links/settings'); };
onMounted(() => action(load));
const edit = () => openPane(LinksPanel, { title: t('set_linkConnect'), state: state.value, sheet: true, onSaved: load });
const test = () => action(async () => {
  const result = await api('/links/settings/test', { method: 'POST' });
  if (result.ok) message.value = t('linkTestOk');
  else error.value = text(result.error);
});
const poll = () => action(async () => {
  const { added } = await api('/links/poll', { method: 'POST' });
  await load();
  message.value = `${t('linkNewClicks')} ${added}`;
});
</script>

<template>
  <SettingsPage :title="t('set_linksSettings')" :lead="t('shlinkHint')">
    <p v-if="error" role="alert" class="errm">{{ error }}</p>
    <p v-if="message" role="status" class="note">{{ message }}</p>
    <p v-if="!state && !error" class="mut" role="status">{{ t('loading') }}</p>
    <div v-else-if="state && !state.has_key" class="nothing">
      <h2>{{ t('set_linkEmptyTitle') }}</h2>
      <p class="mut">{{ t('set_linkEmpty') }}</p>
      <button class="p" @click="edit">{{ t('set_linkConnect') }}</button>
    </div>
    <div v-else-if="state" class="card rows">
      <div class="prow">
        <div class="pmain">
          <b>{{ state.url }}</b>
          <div class="sub2"><span v-if="state.last_error" class="wt">⚠ {{ t('set_error') }}</span><span v-else class="okt">● {{ t('set_setUp') }}</span>
            <span v-if="state.last_poll_at" class="mut"> · {{ t('set_lastFetch') }} {{ formatRun(state.last_poll_at) }}</span></div>
          <p v-if="state.last_error" class="errm">{{ text(state.last_error) }}</p>
        </div>
        <div class="ctl">
          <button :disabled="busy" @click="poll">{{ t('set_linkPoll') }}</button>
          <RowMenu><button @click="edit">{{ t('edit') }}</button><button @click="test">{{ t('linkTest') }}</button></RowMenu>
        </div>
      </div>
    </div>
  </SettingsPage>
</template>
