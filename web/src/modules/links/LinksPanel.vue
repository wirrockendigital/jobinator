<script setup>
// Connect Shlink: its address and an API key; the domain only for those who use more than one.
import { reactive, ref } from 'vue';
import { api } from '../../api.js';
import { t } from '../../i18n.js';
import PaneForm from '../../PaneForm.vue';

defineOptions({ inheritAttrs: false });
const props = defineProps({ state: { type: Object, required: true }, onSaved: { type: Function, required: true } });
const emit = defineEmits(['close']);
const form = reactive({ url: props.state.url, domain: props.state.domain, key: '' });
const busy = ref(false), error = ref('');
const text = (code) => (t(code) === code && !code.startsWith('HTTP ') ? t('linkFailed') : t(code));

async function save() {
  busy.value = true;
  error.value = '';
  try {
    await api('/links/settings', { method: 'PUT', body: { url: form.url, domain: form.domain, ...(form.key && { key: form.key }) } });
    await props.onSaved();
    const result = await api('/links/settings/test', { method: 'POST' }); // connecting shows at once whether it works
    if (result.ok) emit('close');
    else error.value = text(result.error);
  } catch (e) { error.value = e.text; }
  busy.value = false;
}
</script>

<template>
  <PaneForm :ok="t('davConnect')" :busy="busy" :error="error" @save="save" @close="emit('close')">
    <div class="field"><label for="ln-url">{{ t('linkShlinkUrl') }}</label><input id="ln-url" v-model.trim="form.url" type="url" required maxlength="2048" placeholder="https://s.example.org" /></div>
    <div class="field"><label for="ln-key">{{ t('linkKey') }}</label><small class="mut">{{ state.has_key ? t('linkKeyKeep') : t('linkKeyHelp') }} <code v-if="!state.has_key">shlink api-key:generate --author-only</code></small>
      <input id="ln-key" v-model.trim="form.key" type="password" class="w-mid" autocomplete="off" maxlength="500" :required="!state.has_key" /></div>
    <details class="adv" :open="Boolean(state.domain)">
      <summary>{{ t('advanced') }}</summary>
      <div class="field"><label for="ln-dom">{{ t('set_linkDomain') }} <span class="mut">{{ t('set_optional') }}</span></label><small class="mut">{{ t('set_linkDomainHint') }}</small>
        <input id="ln-dom" v-model.trim="form.domain" class="w-mid" maxlength="253" /></div>
    </details>
  </PaneForm>
</template>
