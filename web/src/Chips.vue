<script setup>
// Several words as chips: Enter adds, × removes. <Chips v-model="list" :label="t('…')" :add="t('addTerm')" />
import { ref, useId } from 'vue';
import { t } from './i18n.js';

const props = defineProps({ modelValue: { type: Array, default: () => [] }, label: { type: String, required: true }, add: { type: String, default: '' }, hint: { type: String, default: '' } });
const emit = defineEmits(['update:modelValue']);
const text = ref('');
const id = useId();
function commit() {
  const word = text.value.trim();
  text.value = '';
  if (word && !props.modelValue.includes(word)) emit('update:modelValue', [...props.modelValue, word]);
}
const drop = (word) => emit('update:modelValue', props.modelValue.filter((w) => w !== word));
</script>

<template>
  <div class="field">
    <label :for="id">{{ label }}</label>
    <small v-if="hint" class="mut">{{ hint }}</small>
    <div class="chipbox">
      <span v-for="w in modelValue" :key="w" class="chip">{{ w }} <button type="button" :aria-label="`${t('remove')}: ${w}`" @click="drop(w)">×</button></span>
      <input :id="id" v-model="text" :placeholder="add || t('addTerm')" @keydown.enter.prevent="commit" @blur="commit" />
    </div>
  </div>
</template>
