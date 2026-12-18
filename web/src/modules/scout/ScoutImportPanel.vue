<script setup>
import { ref } from 'vue';
import { api } from '../../api.js';
import { t } from '../../i18n.js';
import PaneForm from '../../PaneForm.vue';

defineOptions({ inheritAttrs: false });
const props = defineProps({ profile: { type: Object, required: true }, onSaved: { type: Function, required: true } });
const emit = defineEmits(['close']);
const list = ref(''), busy = ref(false), error = ref('');
async function save() {
  busy.value = true;
  error.value = '';
  try {
    const { imported } = await api(`/scout/profiles/${props.profile.id}/import`, { method: 'POST', body: list.value, type: 'text/plain' });
    await props.onSaved(t('scoutImported').replace('{count}', imported));
    emit('close');
  } catch (e) { error.value = e.text; }
  busy.value = false;
}
</script>

<template>
  <PaneForm :ok="t('scoutImport')" :busy="busy" :error="error" @save="save" @close="emit('close')">
    <div class="field"><label for="si-list">{{ t('scoutList') }}</label><small class="mut">{{ t('scoutListHelp') }}</small><textarea id="si-list" v-model="list" rows="8" maxlength="60000" required /></div>
  </PaneForm>
</template>
