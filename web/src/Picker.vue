<script setup>
// Pick one of a list as small clickable cards; a search field appears above more than 6.
// <Picker v-model="id" label="Vorlage" :options="[{ value, label, sub? }]" :disabled="busy" @change="…" />
import { ref, computed } from 'vue';
import { t } from './i18n.js';

const props = defineProps({ modelValue: { type: [String, Number], default: null }, options: { type: Array, required: true }, label: { type: String, required: true }, disabled: Boolean });
const emit = defineEmits(['update:modelValue', 'change']);
const query = ref('');
const shown = computed(() => {
  const q = query.value.trim().toLowerCase();
  return props.options.filter((o) => !q || o.value === props.modelValue || `${o.label} ${o.sub ?? ''}`.toLowerCase().includes(q));
});
function set(value) {
  if (value === props.modelValue) return;
  emit('update:modelValue', value);
  emit('change', value);
}
</script>

<template>
  <fieldset class="picker" :disabled="disabled">
    <legend>{{ label }}</legend>
    <input v-if="options.length > 6" v-model="query" type="search" :aria-label="`${t('find')}: ${label}`" :placeholder="t('find')" @keydown.enter.prevent />
    <div>
      <button v-for="o in shown" :key="o.value" type="button" :aria-pressed="o.value === modelValue" @click="set(o.value)">
        <b>{{ o.label }}</b><small v-if="o.sub" class="mut">{{ o.sub }}</small>
      </button>
    </div>
  </fieldset>
</template>
