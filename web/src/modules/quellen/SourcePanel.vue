<script setup>
import { ref } from 'vue';
import { api } from '../../api.js';
import { t } from '../../i18n.js';
import PaneForm from '../../PaneForm.vue';

defineOptions({ inheritAttrs: false });
const props = defineProps({ type: { type: String, required: true }, item: { type: Object, default: null }, onSaved: { type: Function, required: true } });
const emit = defineEmits(['close']);
const sites = props.type === 'sites';
const empty = sites ? { url: '', name: '', interval_days: 1 } : { was: '', wo: '', umkreis: 25 };
const form = ref(Object.fromEntries(Object.entries(empty).map(([k, v]) => [k, props.item?.[k] ?? v])));
const busy = ref(false), error = ref('');
async function save() {
  busy.value = true;
  error.value = '';
  try {
    await api(`/quellen/${props.type}${props.item ? `/${props.item.id}` : ''}`, { method: props.item ? 'PATCH' : 'POST', body: form.value });
    await props.onSaved();
    emit('close');
  } catch (e) { error.value = e.text; }
  busy.value = false;
}
</script>

<template>
  <PaneForm :busy="busy" :error="error" @save="save" @close="emit('close')">
    <template v-if="sites">
      <div class="field"><label for="so-url">{{ t('set_srcUrl') }}</label><small class="mut">{{ t('set_srcUrlHint') }}</small><input id="so-url" v-model.trim="form.url" type="url" required maxlength="4096" placeholder="https://firma.example/karriere" /></div>
      <div class="field"><label for="so-name">{{ t('sourceName') }}</label><input id="so-name" v-model.trim="form.name" class="w-mid" maxlength="500" /></div>
      <div class="field"><label for="so-days">{{ t('set_srcEvery') }}</label><div class="inunit w-xs"><input id="so-days" v-model.number="form.interval_days" type="number" min="1" max="365" required /><span>{{ t('set_days') }}</span></div></div>
    </template>
    <template v-else>
      <div class="field"><label for="so-was">{{ t('set_baWhat') }}</label><input id="so-was" v-model.trim="form.was" maxlength="500" placeholder="IT-Leitung" /></div>
      <div class="field"><label for="so-wo">{{ t('set_baWhere') }}</label><input id="so-wo" v-model.trim="form.wo" class="w-mid" maxlength="500" placeholder="Gießen" /></div>
      <div class="field"><label for="so-km">{{ t('set_radius') }}</label><div class="inunit w-xs"><input id="so-km" v-model.number="form.umkreis" type="number" min="0" max="200" required /><span>km</span></div></div>
    </template>
  </PaneForm>
</template>
