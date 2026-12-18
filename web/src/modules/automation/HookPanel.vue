<script setup>
// Create or change one webhook; after creating, the secret is shown this once.
import { ref, useTemplateRef } from 'vue';
import { api } from '../../api.js';
import { t } from '../../i18n.js';
import PaneForm from '../../PaneForm.vue';

defineOptions({ inheritAttrs: false });
const props = defineProps({ hook: { type: Object, default: null }, events: { type: Array, required: true }, onSaved: { type: Function, required: true } });
const emit = defineEmits(['close']);
const h = props.hook;
const form = ref({ name: h?.name ?? '', url: h?.url ?? '', events: [...(h?.events ?? [])] });
const busy = ref(false), error = ref(''), secret = ref(''), copied = ref('');
const secretField = useTemplateRef('secretField');

async function save() {
  if (secret.value) return emit('close'); // second step: the secret was shown, done
  if (!form.value.events.length) { error.value = t('set_hookNoEvent'); return; }
  busy.value = true;
  error.value = '';
  try {
    const saved = await api(h ? `/automation/hooks/${h.id}` : '/automation/hooks', { method: h ? 'PATCH' : 'POST', body: form.value });
    await props.onSaved();
    if (h) emit('close');
    else secret.value = saved.secret;
  } catch (e) { error.value = e.text; }
  busy.value = false;
}
// select + execCommand also works over plain http in the home network, where navigator.clipboard is missing
function copy() {
  secretField.value.select();
  if (document.execCommand('copy')) copied.value = t('hookCopied');
}
</script>

<template>
  <PaneForm :ok="secret ? t('set_done') : t('save')" :busy="busy" :error="error" @save="save" @close="emit('close')">
    <template v-if="!secret">
      <div class="field"><label for="hk-name">{{ t('hookName') }}</label><input id="hk-name" v-model.trim="form.name" class="w-mid" required maxlength="200" /></div>
      <div class="field"><label for="hk-url">{{ t('set_hookUrl') }}</label><small class="mut">{{ t('set_hookUrlHint') }}</small>
        <input id="hk-url" v-model.trim="form.url" type="url" required maxlength="2000" placeholder="https://n8n.example.org/webhook/jobinator" /></div>
      <fieldset class="field">
        <legend>{{ t('set_hookEvents') }}</legend>
        <label v-for="name in events" :key="name" class="check"><input v-model="form.events" type="checkbox" :value="name" /> {{ t(name) }}</label>
      </fieldset>
    </template>
    <template v-else>
      <p class="okt">● {{ t('set_hookCreated') }}</p>
      <div class="field"><label for="hk-secret">{{ t('hookSecret') }}</label><small class="mut">{{ t('hookSecretOnce') }}</small>
        <input id="hk-secret" ref="secretField" :value="secret" readonly @focus="$event.target.select()" /></div>
      <button type="button" @click="copy">{{ t('hookCopy') }}</button> <span role="status" class="mut">{{ copied }}</span>
    </template>
  </PaneForm>
</template>
