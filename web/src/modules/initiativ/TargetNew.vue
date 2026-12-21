<script setup>
// Side panel "Firma eintragen".
import { ref } from 'vue';
import { api } from '../../api.js';
import { t } from '../../i18n.js';
import PaneForm from '../../PaneForm.vue';

const props = defineProps({ onSaved: { type: Function, default: () => {} } });
const emit = defineEmits(['close']);
const f = ref({ name: '', website: '', reason: '' });
const busy = ref(false), error = ref('');
async function save() {
  busy.value = true; error.value = '';
  try { await api('/initiativ/targets', { method: 'POST', body: f.value }); await props.onSaved(); emit('close'); } catch (e) { error.value = e.text ?? t('radarError'); } finally { busy.value = false; }
}
</script>

<template>
  <PaneForm :ok="t('initiativCreate')" :busy="busy" :error="error" @save="save" @close="emit('close')">
    <p class="mut">{{ t('hs_o_newSub') }}</p>
    <label>{{ t('hs_o_name') }}</label>
    <input v-model.trim="f.name" required maxlength="500" />
    <label>{{ t('hs_o_site') }} <span class="mut">{{ t('hs_opt') }}</span></label>
    <input v-model.trim="f.website" maxlength="20000" placeholder="https://" />
    <label>{{ t('hs_o_why') }}</label>
    <div class="hint">{{ t('hs_o_whyHint') }}</div>
    <textarea v-model="f.reason" rows="4" maxlength="20000"></textarea>
  </PaneForm>
</template>

<style scoped>
label { display: block; font-weight: 600; margin: 14px 0 4px; }
p { margin: 0; }
input, textarea { width: 100%; max-width: 480px; }
</style>
