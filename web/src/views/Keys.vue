<script setup>
import { onMounted, ref } from 'vue';
import { api } from '../api.js';
import { t, fmt } from '../i18n.js';
import SettingsPage from '../SettingsPage.vue';
import ListState from '../ListState.vue';
import Modal from '../Modal.vue';

const keys = ref(null), error = ref(''), busy = ref(false);
const dialog = ref(false), name = ref(''), created = ref('');
const load = async () => { keys.value = await api('/keys'); };
onMounted(() => load().catch((e) => { error.value = e.text; }));
function open() { dialog.value = true; name.value = created.value = ''; }
async function create() {
  if (created.value) { dialog.value = false; return; } // second step: the key was shown, done
  busy.value = true;
  try { created.value = (await api('/keys', { method: 'POST', body: { name: name.value.trim() } })).key; await load(); }
  catch (e) { error.value = e.text; }
  busy.value = false;
}
async function revoke(k) {
  if (!confirm(`${t('revoke')}: ${k.name}?`)) return;
  try { await api(`/keys/${k.id}`, { method: 'DELETE' }); await load(); } catch (e) { error.value = e.text; }
}
</script>

<template>
  <SettingsPage :title="t('set_keys')" :lead="t('apiKeysHint')">
    <template v-if="keys?.length" #action><button class="btn p" @click="open">{{ t('set_keyNew') }}</button></template>
    <p v-if="error" role="alert" class="errm">{{ error }}</p>
    <ListState :list="keys" :title="t('set_keysEmptyTitle')" :text="t('set_keysEmpty')" :failed="!!error"><button class="p" @click="open">{{ t('set_keyNew') }}</button></ListState>
    <div v-if="keys?.length" class="card rows">
      <div v-for="k in keys" :key="k.id" class="prow">
        <div class="pmain"><b>{{ k.name }}</b><div class="mut">{{ k.prefix }}… · {{ k.last_used_at ? `${t('lastUsed')} ${fmt(k.last_used_at)}` : t('set_neverUsed') }}</div></div>
        <button :aria-label="`${t('revoke')}: ${k.name}`" @click="revoke(k)">{{ t('revoke') }}</button>
      </div>
    </div>
    <Modal v-if="dialog" :title="t('set_keyNew')" :lead="created ? '' : t('set_keyLead')" :ok="created ? t('set_done') : t('set_keyCreate')" :busy="busy" @save="create" @close="dialog = false">
      <template v-if="!created">
        <div class="field"><label for="key-name">{{ t('keyName') }}</label><input id="key-name" v-model="name" required maxlength="200" /></div>
      </template>
      <template v-else>
        <p>{{ t('keyOnce') }}</p>
        <input :value="created" readonly :aria-label="t('set_keys')" @focus="$event.target.select()" />
      </template>
    </Modal>
  </SettingsPage>
</template>
