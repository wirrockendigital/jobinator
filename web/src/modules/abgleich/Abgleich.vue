<script setup>
import { onMounted, onUnmounted, reactive, ref } from 'vue';
import { api } from '../../api.js';
import { lang, t } from '../../i18n.js';
import SettingsPage from '../../SettingsPage.vue';
import Modal from '../../Modal.vue';
import RowMenu from '../../RowMenu.vue';

defineOptions({ inheritAttrs: false });

const PREFIX = '/abgleich';
const status = ref(null), devices = ref([]), conflicts = ref([]), pairing = ref(null);
const form = reactive({ url: '', code: '', name: 'Mac' });
const busy = ref(false), error = ref(''), message = ref('');
const joining = ref(false); // the dialog "connect this device to a hub"
let devicesAtCode = 0, timer;

const when = (iso) => (iso ? new Date(iso).toLocaleString(lang.value === 'de' ? 'de-DE' : 'en-GB', { dateStyle: 'short', timeStyle: 'short' }) : t('syncNever'));
// error codes of the server (see modules/abgleich); anything else, e.g. "HTTP 500", is shown as it is
const explain = (code) => {
  const [, name] = /^file too large: (.*)$/s.exec(code) ?? [];
  if (name !== undefined) return t('syncTooLarge').replace('{name}', () => name);
  return t(`sync_${code}`) === `sync_${code}` ? `${t('sync_other')} (${code})` : t(`sync_${code}`);
};

async function load() {
  const [s, d, c] = await Promise.all(['/status', '/devices', '/conflicts'].map((path) => api(PREFIX + path)));
  status.value = s;
  devices.value = d;
  conflicts.value = c;
  // a code works once and for ten minutes
  if (pairing.value && d.length > devicesAtCode) message.value = t('set_syncPaired');
  if (pairing.value && (d.length > devicesAtCode || Date.parse(pairing.value.expires_at) < Date.now())) pairing.value = null;
}
const refresh = () => load().catch((e) => { error.value = explain(e.message); });
async function action(fn) {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  message.value = '';
  try { await fn(); await load(); }
  catch (e) { error.value = explain(e.message); }
  finally { busy.value = false; }
}
onMounted(() => {
  refresh();
  timer = setInterval(refresh, 30_000);
});
onUnmounted(() => clearInterval(timer));

const newCode = () => action(async () => {
  pairing.value = await api(`${PREFIX}/code`, { method: 'POST' });
  devicesAtCode = devices.value.length;
});
function removeDevice(device) {
  if (!confirm(t('syncRemoveConfirm').replace('{name}', () => device.name))) return;
  return action(async () => {
    await api(`${PREFIX}/devices/${device.id}`, { method: 'DELETE' });
    devicesAtCode--;
  });
}
const connect = () => action(async () => {
  const result = await api(`${PREFIX}/connect`, { method: 'POST', body: { ...form, code: form.code.replace(/\s/g, '') } });
  form.code = '';
  pairing.value = null;
  joining.value = false;
  if (!result.last_error) message.value = t('syncConnected');
});
const syncNow = () => action(async () => {
  const result = await api(`${PREFIX}/now`, { method: 'POST' });
  if (!result.last_error) message.value = t('syncDone');
});
function disconnect() {
  if (!confirm(t('syncDisconnectConfirm'))) return;
  return action(() => api(`${PREFIX}/disconnect`, { method: 'POST' }));
}
const restore = (conflict) => action(async () => {
  await api(`${PREFIX}/conflicts/${conflict.id}/restore`, { method: 'POST' });
  message.value = t('syncRestored');
});
function discard(conflict) {
  if (!confirm(t('syncDiscardConfirm'))) return;
  return action(() => api(`${PREFIX}/conflicts/${conflict.id}`, { method: 'DELETE' }));
}

const kind = (entity) => (t(`syncKind_${entity}`) === `syncKind_${entity}` ? entity : t(`syncKind_${entity}`));
// only fields with a name a person knows (syncField_*): never ids, timestamps, checksums or other technical columns
const shown = (key, value) => (key === 'status' || key === 'kind' ? t(value) : key === 'done' ? t(value ? 'syncYes' : 'syncNo') : String(value).slice(0, 300));
const fields = (lost) => Object.entries(lost)
  .filter(([key, value]) => t(`syncField_${key}`) !== `syncField_${key}` && value !== null && value !== '')
  .map(([key, value]) => [t(`syncField_${key}`), shown(key, value)]);
</script>

<template>
  <SettingsPage :title="t('set_abgleich')" :lead="t('syncHint')">
    <template v-if="status" #action>
      <button v-if="status.role === 'client'" class="btn p" :disabled="busy" @click="syncNow">{{ t('syncNow') }}</button>
      <button v-else-if="status.role === 'hub'" class="btn p" :disabled="busy" @click="newCode">{{ t('syncPair') }}</button>
    </template>
    <p v-if="error" role="alert" class="errm">{{ error }}</p>
    <p v-if="message" role="status" class="note">{{ message }}</p>
    <p v-if="!status && !error" class="mut" role="status">{{ t('loading') }}</p>
    <template v-if="status">
      <div v-if="status.role === 'alone'" class="nothing">
        <h2>{{ t('set_syncEmptyTitle') }}</h2>
        <p class="mut">{{ t('syncPairHint') }}</p>
        <button class="p" :disabled="busy" @click="newCode">{{ t('syncPair') }}</button>
        <p><a href="#" class="link" @click.prevent="joining = true">{{ t('set_syncJoin') }}</a></p>
      </div>
      <div v-else-if="status.role === 'client'" class="card rows">
        <div class="prow">
          <div class="pmain">
            <b>{{ status.hub_url }}</b>
            <div class="sub2"><span v-if="status.last_error" class="wt">⚠ {{ t('set_error') }}</span><span v-else class="okt">● {{ t('set_connected') }}</span>
              <span class="mut"> · {{ t('syncLast') }} {{ when(status.last_sync_at) }}</span></div>
            <p v-if="status.last_error" class="errm">{{ explain(status.last_error) }}</p>
          </div>
          <div class="ctl"><RowMenu><button @click="disconnect">{{ t('syncDisconnect') }}</button></RowMenu></div>
        </div>
      </div>
      <template v-else>
        <h2 class="sect">{{ t('syncDevices') }}</h2>
        <div class="card rows">
          <div v-for="device in devices" :key="device.id" class="prow">
            <div class="pmain"><b>{{ device.name }}</b><div class="mut">{{ t('syncLast') }} {{ when(device.last_sync_at) }}</div></div>
            <div class="ctl"><RowMenu><button @click="removeDevice(device)">{{ t('remove') }}</button></RowMenu></div>
          </div>
        </div>
      </template>

      <template v-if="conflicts.length">
        <h2 class="sect">{{ t('syncConflicts') }} ({{ conflicts.length }})</h2>
        <p class="mut">{{ t('syncConflictsHint') }}</p>
        <div class="card rows">
          <div v-for="conflict in conflicts" :key="conflict.id" class="prow">
            <div class="pmain">
              <b>{{ conflict.label }}</b> <span class="badge">{{ kind(conflict.entity) }}</span> <span class="mut">{{ when(conflict.created_at) }}</span>
              <p v-if="conflict.lost.deleted_at" class="mut">{{ t('syncDeleted') }}</p>
              <dl><template v-for="[name, value] in fields(conflict.lost)" :key="name"><dt>{{ name }}</dt><dd>{{ value }}</dd></template></dl>
            </div>
            <div class="ctl">
              <button :disabled="busy" @click="restore(conflict)">{{ t('syncRestore') }}</button>
              <RowMenu><button @click="discard(conflict)">{{ t('syncDiscard') }}</button></RowMenu>
            </div>
          </div>
        </div>
      </template>
    </template>

    <Modal v-if="pairing" :title="t('syncPair')" :lead="t('syncCodeWhere')" :ok="t('set_done')" @save="pairing = null" @close="pairing = null">
      <p class="code" aria-live="polite">{{ pairing.code.replace(/(\d{4})/, '$1 ') }}</p>
      <p class="mut">{{ t('syncCodeUntil') }} {{ when(pairing.expires_at) }}</p>
      <button type="button" :disabled="busy" @click="newCode">{{ t('syncCodeNew') }}</button>
    </Modal>
    <Modal v-if="joining" :title="t('syncConnect')" :lead="t('syncConnectHint')" :ok="t('syncConnectButton')" :busy="busy" :errors="error ? [{ text: error }] : []" @save="connect" @close="joining = false">
      <div class="field"><label for="sy-url">{{ t('syncUrl') }}</label><input id="sy-url" v-model.trim="form.url" type="url" required maxlength="500" placeholder="https://jobs.example.org" /></div>
      <div class="field"><label for="sy-code">{{ t('syncCodeLabel') }}</label><input id="sy-code" v-model.trim="form.code" class="w-s" required maxlength="20" inputmode="numeric" autocomplete="off" /></div>
      <div class="field"><label for="sy-name">{{ t('syncDeviceName') }}</label><input id="sy-name" v-model.trim="form.name" class="w-mid" required maxlength="200" /></div>
    </Modal>
  </SettingsPage>
</template>

<style scoped>
.code { font-size: 36px; font-weight: 700; letter-spacing: .08em; margin: 0; font-variant-numeric: tabular-nums }
dl { display: grid; grid-template-columns: max-content 1fr; gap: 2px 10px; margin: 6px 0 0 }
dt { color: var(--mut) }
dd { margin: 0; white-space: pre-wrap; min-width: 0 }
</style>
