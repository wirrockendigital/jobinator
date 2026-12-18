<script setup>
import { onMounted, onUnmounted, reactive, ref } from 'vue';
import { api } from '../../api.js';
import { lang, t } from '../../i18n.js';
import SettingsPage from '../../SettingsPage.vue';

defineOptions({ inheritAttrs: false });

const PREFIX = '/abgleich';
const status = ref(null), devices = ref([]), conflicts = ref([]), pairing = ref(null);
const form = reactive({ url: '', code: '', name: 'Mac' });
const busy = ref(false), error = ref(''), message = ref('');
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
  <p v-if="error" role="alert">{{ error }}</p>
  <p role="status">{{ message }}</p>
  <template v-if="status">
    <section class="card state">
      <h3>{{ status.role === 'hub' ? t('syncRoleHub').replace('{n}', status.devices) : t(status.role === 'client' ? 'syncRoleClient' : 'syncRoleAlone') }}</h3>
      <template v-if="status.role === 'client'">
        <div>{{ t('syncHubAddress') }} <b>{{ status.hub_url }}</b></div>
        <div class="mut">{{ t('syncLast') }} {{ when(status.last_sync_at) }}</div>
        <p v-if="status.last_error" role="alert">{{ explain(status.last_error) }}</p>
        <div class="inline">
          <button class="p" :disabled="busy" @click="syncNow">{{ t('syncNow') }}</button>
          <button :disabled="busy" @click="disconnect">{{ t('syncDisconnect') }}</button>
        </div>
      </template>
    </section>

    <div v-if="status.role !== 'client'" class="row">
      <section class="card">
        <h3>{{ t('syncPair') }}</h3>
        <p class="mut">{{ t('syncPairHint') }}</p>
        <div v-if="pairing">
          <p class="code" aria-live="polite">{{ pairing.code.replace(/(\d{4})/, '$1 ') }}</p>
          <p>{{ t('syncCodeWhere') }}</p>
          <p class="mut">{{ t('syncCodeUntil') }} {{ when(pairing.expires_at) }}</p>
        </div>
        <button :class="{ p: !pairing }" :disabled="busy" @click="newCode">{{ t(pairing ? 'syncCodeNew' : 'syncCode') }}</button>
        <template v-if="devices.length">
          <h3 class="list">{{ t('syncDevices') }}</h3>
          <div v-for="device in devices" :key="device.id" class="li">
            <span><b>{{ device.name }}</b><br /><span class="mut">{{ t('syncLast') }} {{ when(device.last_sync_at) }}</span></span>
            <button :disabled="busy" :aria-label="`${t('remove')}: ${device.name}`" @click="removeDevice(device)">{{ t('remove') }}</button>
          </div>
        </template>
      </section>
      <form v-if="status.role === 'alone'" class="card" @submit.prevent="connect">
        <h3>{{ t('syncConnect') }}</h3>
        <p class="mut">{{ t('syncConnectHint') }}</p>
        <label>{{ t('syncUrl') }} <input v-model.trim="form.url" type="url" required maxlength="500" placeholder="https://jobs.example.org" /></label>
        <label>{{ t('syncCodeLabel') }} <input v-model.trim="form.code" required maxlength="20" inputmode="numeric" autocomplete="off" /></label>
        <label>{{ t('syncDeviceName') }} <input v-model.trim="form.name" required maxlength="200" /></label>
        <button class="p" :disabled="busy">{{ t('syncConnectButton') }}</button>
      </form>
    </div>

    <section v-if="conflicts.length" class="card">
      <h3>{{ t('syncConflicts') }} ({{ conflicts.length }})</h3>
      <p class="mut">{{ t('syncConflictsHint') }}</p>
      <article v-for="conflict in conflicts" :key="conflict.id" class="conflict">
        <span class="tag">{{ kind(conflict.entity) }}</span> <b>{{ conflict.label }}</b> <span class="mut">{{ when(conflict.created_at) }}</span>
        <p v-if="conflict.lost.deleted_at" class="mut">{{ t('syncDeleted') }}</p>
        <dl>
          <template v-for="[name, value] in fields(conflict.lost)" :key="name"><dt>{{ name }}</dt><dd>{{ value }}</dd></template>
        </dl>
        <div class="inline">
          <button :disabled="busy" @click="restore(conflict)">{{ t('syncRestore') }}</button>
          <button :disabled="busy" @click="discard(conflict)">{{ t('syncDiscard') }}</button>
        </div>
      </article>
    </section>
  </template>
  </SettingsPage>
</template>

<style scoped>
.state { margin-bottom: 12px; overflow-wrap: anywhere }
.code { font-size: 36px; font-weight: 700; letter-spacing: .08em; margin: 0; font-variant-numeric: tabular-nums }
.list { margin-top: 16px }
.conflict { border-top: 1px solid var(--line); padding: 8px 0; overflow-wrap: anywhere }
dl { display: grid; grid-template-columns: max-content 1fr; gap: 2px 10px; margin: 6px 0 }
dt { color: var(--mut) }
dd { margin: 0; white-space: pre-wrap; min-width: 0 }
</style>
