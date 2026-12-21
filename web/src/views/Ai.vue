<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { api } from '../api.js';
import { t } from '../i18n.js';
import Segmented from '../Segmented.vue';
import SettingsPage from '../SettingsPage.vue';
import SaveBar from '../SaveBar.vue';

const ORDERS = ['claude-code,litellm', 'litellm,claude-code', 'claude-code', 'litellm'].map((value, i) => ({ value, label: t(`set_aiOrder${i}`) }));
const ai = ref(null), key = ref(''), search = ref(null);
const form = reactive({}), orig = ref(''), searchOrig = ref('');
const message = ref(''), busy = ref(false), error = ref('');
const test = reactive({ query: '', results: null, message: '' });

function show(data, s) {
  ai.value = data;
  search.value = s;
  for (const f of ['order', 'claude_personal', 'litellm_personal', 'litellm_url', 'litellm_model']) form[f] = data[f];
  orig.value = JSON.stringify(form);
  searchOrig.value = JSON.stringify(s);
  key.value = '';
}
const dirty = computed(() => JSON.stringify(form) !== orig.value || JSON.stringify(search.value) !== searchOrig.value || !!key.value);
const load = async () => show(await api('/ai'), await api('/search/settings'));
async function run(action) {
  error.value = message.value = '';
  busy.value = true;
  try { await action(); } catch (e) { error.value = e.text; }
  busy.value = false;
}
onMounted(() => run(load));
const save = () => run(async () => {
  const data = await api('/ai', { method: 'PUT', body: { ...form, litellm_url: form.litellm_url.trim(), ...(key.value && { litellm_key: key.value.trim() }) } });
  show(data, await api('/search/settings', { method: 'PUT', body: { ...search.value } }));
  message.value = t('saved');
});
const discard = () => run(load);
const removeKey = () => run(async () => { ai.value = await api('/ai', { method: 'PUT', body: { litellm_key: '' } }); }); // only the key: unsaved fields stay
const ask = () => run(async () => {
  message.value = t('aiAsking');
  message.value = (await api('/ai/test', { method: 'POST' })).reply;
});
async function searchTest() {
  test.message = '';
  test.results = null;
  try { test.results = (await api('/search/test', { method: 'POST', body: { query: test.query } })).results; }
  catch (e) { test.message = t(e.message === 'SEARCH_NOT_CONFIGURED' ? 'searchNotConfigured' : 'searchFailed'); }
}
const claudeText = computed(() => (ai.value ? t(ai.value.claude.signed_in ? 'set_signedIn' : ai.value.claude.available ? 'set_aiOut' : 'aiMissing') : ''));
</script>

<template>
  <SettingsPage :title="t('set_ai')" :lead="t('set_ai_d')">
    <template #action><button class="btn" :disabled="busy || !ai" @click="ask">{{ t('aiTest') }}</button></template>
    <SaveBar :dirty="dirty" :busy="busy" @save="save" @discard="discard" />
    <p v-if="error" role="alert" class="errm">{{ error }}</p>
    <p v-if="message" role="status" class="note">{{ message }}</p>
    <template v-if="ai">
      <div class="card form">
        <h3>Claude</h3>
        <p><span :class="ai.claude.signed_in ? 'okt' : 'wt'">{{ ai.claude.signed_in ? '●' : '⚠' }} {{ claudeText }}</span></p>
        <small v-if="!ai.claude.signed_in && ai.claude.available" class="mut">{{ t('set_aiLoginHint') }} <code>claude auth login</code></small>
        <label class="check"><input v-model="form.claude_personal" type="checkbox" /> {{ t('set_aiPersonal') }}</label>
        <small class="mut">{{ t('aiPersonalHint') }}</small>
        <Segmented v-model="form.order" :label="t('aiOrder')" :options="ORDERS" />
        <small class="mut">{{ t('aiOrderHint') }}</small>
      </div>
      <details class="adv card">
        <summary>{{ t('set_aiOwn_title') }}</summary>
        <p class="mut">{{ t('set_aiOwn_d') }}</p>
        <div class="field"><label for="ai-url">{{ t('set_aiUrl') }}</label><input id="ai-url" v-model="form.litellm_url" type="url" placeholder="http://localhost:4000/v1" /></div>
        <div class="field"><label for="ai-model">{{ t('aiModel') }}</label><input id="ai-model" v-model="form.litellm_model" class="w-mid" /></div>
        <div class="field"><label for="ai-key">{{ t('set_aiKey') }}</label><input id="ai-key" v-model="key" type="password" autocomplete="off" class="w-mid" :placeholder="ai.litellm_key_set ? t('aiKeySet') : ''" /></div>
        <button v-if="ai.litellm_key_set" type="button" @click="removeKey">{{ t('aiKeyRemove') }}</button>
        <label class="check"><input v-model="form.litellm_personal" type="checkbox" /> {{ t('set_aiPersonalOwn') }}</label>
      </details>
      <details class="adv card">
        <summary>{{ t('webSearch') }} · {{ t('advanced') }}</summary>
        <p class="mut">{{ t('set_searchHint') }}</p>
        <div class="field"><label for="srx">{{ t('searxngUrl') }}</label><input id="srx" v-model.trim="search.searxng_url" type="url" placeholder="http://192.168.1.10:8080" /></div>
        <label class="check"><input v-model="search.duckduckgo" type="checkbox" /> {{ t('duckduckgoFallback') }}</label>
        <form class="inline" @submit.prevent="searchTest">
          <div class="field"><label for="srq">{{ t('searchQuery') }}</label><input id="srq" v-model.trim="test.query" required maxlength="500" /></div>
          <button :disabled="dirty">{{ t('searchTest') }}</button>
        </form>
        <p v-if="test.message" role="alert" class="errm">{{ test.message }}</p>
        <p v-if="test.results && !test.results.length" class="mut">{{ t('searchEmpty') }}</p>
        <ul v-if="test.results?.length"><li v-for="hit in test.results" :key="hit.url"><a :href="hit.url" target="_blank" rel="noopener noreferrer">{{ hit.title || hit.url }}</a> · {{ hit.provider }}</li></ul>
      </details>
    </template>
  </SettingsPage>
</template>
