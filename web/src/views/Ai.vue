<script setup>
import { reactive, ref, onMounted } from 'vue';
import { api } from '../api.js';
import { t } from '../i18n.js';

const ai = ref(null);
const form = reactive({});
const key = ref('');
const message = ref('');
const busy = ref(false);

function show(data) {
  ai.value = data;
  for (const f of ['order', 'claude_personal', 'litellm_personal', 'litellm_url', 'litellm_model']) form[f] = data[f];
}
async function run(action) {
  message.value = '';
  busy.value = true;
  try {
    await action();
  } catch (e) {
    message.value = e.message;
  } finally {
    busy.value = false;
  }
}
const put = async (body) => show(await api('/ai', { method: 'PUT', body }));
const save = () => run(async () => {
  await put({ ...form, litellm_url: form.litellm_url.trim(), ...(key.value && { litellm_key: key.value.trim() }) });
  key.value = '';
  message.value = t('saved');
});
const removeKey = () => run(() => put({ litellm_key: '' }));
const test = () => run(async () => {
  message.value = t('aiAsking');
  message.value = (await api('/ai/test', { method: 'POST' })).reply;
});
onMounted(() => run(async () => show(await api('/ai'))));
</script>

<template>
  <form v-if="ai" class="card" @submit.prevent="save">
    <h3>{{ t('ai') }}</h3>
    <label>{{ t('aiOrder') }}
      <select v-model="form.order">
        <option value="claude-code,litellm">Claude Code → LiteLLM</option>
        <option value="litellm,claude-code">LiteLLM → Claude Code</option>
        <option value="claude-code">Claude Code</option>
        <option value="litellm">LiteLLM</option>
      </select>
    </label>
    <p class="mut">Claude Code: {{ t(ai.claude.signed_in ? 'aiSignedIn' : ai.claude.available ? 'aiSignedOut' : 'aiMissing') }}</p>
    <label class="check"><input v-model="form.claude_personal" type="checkbox" /> {{ t('aiPersonal') }} (Claude Code)</label>
    <label>LiteLLM URL <input v-model="form.litellm_url" type="url" placeholder="http://localhost:4000/v1" /></label>
    <label>{{ t('aiModel') }} <input v-model="form.litellm_model" /></label>
    <label>{{ t('aiKey') }} <input v-model="key" type="password" autocomplete="off" :placeholder="ai.litellm_key_set ? t('aiKeySet') : ''" /></label>
    <button v-if="ai.litellm_key_set" type="button" @click="removeKey">{{ t('aiKeyRemove') }}</button>
    <label class="check"><input v-model="form.litellm_personal" type="checkbox" /> {{ t('aiPersonal') }} (LiteLLM)</label>
    <p class="inline"><button class="p" :disabled="busy">{{ t('save') }}</button> <button type="button" :disabled="busy" @click="test">{{ t('aiTest') }}</button></p>
    <p role="status">{{ message }}</p>
  </form>
</template>
