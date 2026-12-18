<script setup>
import { onMounted, ref } from 'vue';
import { api } from '../../api.js';
import { lang, t } from '../../i18n.js';
import { openPane } from '../../pane.js';
import ListState from '../../ListState.vue';
import RowMenu from '../../RowMenu.vue';
import SettingsPage from '../../SettingsPage.vue';
import HookPanel from './HookPanel.vue';

defineOptions({ inheritAttrs: false });

const EVENTS = ['application.created', 'application.status', 'appointment.saved', 'job.found', 'link.clicked'];
const hooks = ref(null), error = ref(''), message = ref('');
const formatRun = (iso) => new Date(iso).toLocaleString(lang.value === 'de' ? 'de-DE' : 'en-GB', { dateStyle: 'short', timeStyle: 'short' });

const load = async () => { hooks.value = await api('/automation/hooks'); };
async function act(fn) {
  error.value = message.value = '';
  try { await fn(); await load(); } catch (e) { error.value = e.text; }
}
onMounted(() => act(() => {}));

const edit = (hook) => openPane(HookPanel, { title: t(hook ? 'set_hookEdit' : 'set_hookNew'), hook, events: EVENTS, sheet: true, onSaved: load });
const test = (hook) => act(async () => {
  const result = await api(`/automation/hooks/${hook.id}/test`, { method: 'POST' });
  if (result.ok) message.value = `${t('hookTestOk')} (HTTP ${result.status})`;
  else error.value = `${t('hookTestFailed')} ${result.error}`;
});
const toggle = (hook) => act(() => api(`/automation/hooks/${hook.id}`, { method: 'PATCH', body: { active: !hook.active } }));
const remove = (hook) => confirm(t('hookRemoveConfirm')) && act(() => api(`/automation/hooks/${hook.id}`, { method: 'DELETE' }));
</script>

<template>
  <SettingsPage :title="t('set_automation')" :lead="t('hookHint')">
    <template v-if="hooks?.length" #action><button class="btn p" @click="edit()">{{ t('set_hookNew') }}</button></template>
    <p v-if="error" role="alert" class="errm">{{ error }}</p>
    <p v-if="message" role="status" class="note">{{ message }}</p>
    <ListState :list="hooks" :title="t('set_hookEmptyTitle')" :text="t('set_hookEmpty')" :failed="!!error"><button class="p" @click="edit()">{{ t('set_hookNew') }}</button></ListState>
    <div v-if="hooks?.length" class="card rows">
      <div v-for="hook in hooks" :key="hook.id" class="prow" :class="{ off: !hook.active }">
        <div class="pmain">
          <b>{{ hook.name }}</b>
          <div class="mut">{{ hook.url }}</div>
          <div class="mut">{{ hook.events.map(t).join(' · ') }}</div>
          <div class="sub2">
            <span v-if="hook.last_error" class="wt">⚠ {{ t('set_error') }}</span><span v-else-if="hook.last_sent_at" class="okt">● {{ t('set_hookDelivered') }}</span>
            <span v-if="hook.last_sent_at" class="mut"> · {{ t('hookLastSent') }} {{ formatRun(hook.last_sent_at) }}</span>
          </div>
          <p v-if="hook.last_error" class="errm">{{ hook.last_error }}</p>
        </div>
        <div class="ctl">
          <label class="sw"><input type="checkbox" role="switch" :checked="hook.active" :aria-label="`${hook.name}: ${t(hook.active ? 'set_on1' : 'set_off1')}`" @change="toggle(hook)" /> {{ t(hook.active ? 'set_on1' : 'set_off1') }}</label>
          <button @click="test(hook)">{{ t('hookTest') }}</button>
          <RowMenu><button @click="edit(hook)">{{ t('edit') }}</button><button @click="remove(hook)">{{ t('remove') }}</button></RowMenu>
        </div>
      </div>
    </div>
  </SettingsPage>
</template>
