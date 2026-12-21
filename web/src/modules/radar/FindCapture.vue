<script setup>
// Side panel "Stelle erfassen": a job ad found by hand.
import { ref } from 'vue';
import { api } from '../../api.js';
import { t } from '../../i18n.js';
import PaneForm from '../../PaneForm.vue';

const props = defineProps({ onSaved: { type: Function, default: () => {} } });
const emit = defineEmits(['close']);
const f = ref({ url: '', title: '', company_name: '' });
const busy = ref(false), error = ref('');
async function save() {
  busy.value = true; error.value = '';
  const { url, title, company_name } = f.value;
  try {
    await api('/radar/finds', { method: 'POST', body: { url, title: title || new URL(url).hostname, ...(company_name && { company_name }) } });
    await props.onSaved();
    emit('close');
  } catch (e) { error.value = e.text ?? t('radarError'); } finally { busy.value = false; }
}
</script>

<template>
  <PaneForm :ok="t('radarLinkAdd')" :busy="busy" :error="error" @save="save" @close="emit('close')">
    <p class="mut">{{ t('hs_c_sub') }}</p>
    <label>{{ t('hs_c_url') }}</label>
    <div class="hint">{{ t('hs_c_urlHint') }}</div>
    <input v-model.trim="f.url" type="url" required placeholder="https://" />
    <label>{{ t('hs_c_title2') }} <span class="mut">{{ t('hs_opt') }}</span></label>
    <input v-model.trim="f.title" maxlength="500" />
    <label>{{ t('hs_c_company') }} <span class="mut">{{ t('hs_opt') }}</span></label>
    <div class="hint">{{ t('hs_f_fixHint') }}</div>
    <input v-model.trim="f.company_name" maxlength="500" />
  </PaneForm>
</template>

<style scoped>
label { display: block; font-weight: 600; margin: 14px 0 4px; }
p { margin: 0; }
input { width: 100%; max-width: 480px; }
</style>
