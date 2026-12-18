<script setup>
// 2–5 choices side by side (real radios: arrow keys and focus work by themselves).
// <Segmented v-model="x" label="Art" :options="[{ value, label, icon? }]" bare clearable @change="save" />
// icon: SVG path (24×24). bare: label for screen readers only. clearable: a second click sets null.
import { useId } from 'vue';

const props = defineProps({ modelValue: { type: [String, Number, Boolean], default: null }, options: { type: Array, required: true }, label: { type: String, required: true }, bare: Boolean, clearable: Boolean });
const emit = defineEmits(['update:modelValue', 'change']);
const name = useId();
function set(value) {
  emit('update:modelValue', value);
  emit('change', value);
}
</script>

<template>
  <fieldset class="seg" :aria-label="bare ? label : undefined">
    <legend v-if="!bare">{{ label }}</legend>
    <label v-for="o in options" :key="o.value">
      <input type="radio" :name="name" :checked="o.value === modelValue" @change="set(o.value)" @click="clearable && o.value === modelValue && set(null)" />
      <span><svg v-if="o.icon" viewBox="0 0 24 24" aria-hidden="true"><path :d="o.icon" /></svg>{{ o.label }}</span>
    </label>
  </fieldset>
</template>
