<script setup>
// Tick what fits: the proposals (text, source?) and what the person added; "+ Eigenen ergänzen" opens one line. v-model: the ticked texts.
import { computed, ref, useId } from 'vue';
import { t } from '../../i18n.js';

const props = defineProps({ items: { type: Array, default: () => [] }, modelValue: { type: Array, required: true }, add: { type: String, default: '' } });
const emit = defineEmits(['update:modelValue']);
const id = useId();
const all = computed(() => [...props.items, ...props.modelValue.filter((x) => !props.items.some((i) => i.text === x)).map((text) => ({ text, own: true }))]);
const toggle = (text) => emit('update:modelValue', props.modelValue.includes(text) ? props.modelValue.filter((x) => x !== text) : [...props.modelValue, text]);
const adding = ref(false);
const draft = ref('');
function commit() {
  const text = draft.value.trim();
  draft.value = '';
  adding.value = false;
  if (text && !props.modelValue.includes(text)) emit('update:modelValue', [...props.modelValue, text]);
}
</script>

<template>
  <div role="group">
    <label v-for="i in all" :key="i.text" class="pick" :class="{ on: modelValue.includes(i.text) }">
      <input type="checkbox" class="vh" :checked="modelValue.includes(i.text)" @change="toggle(i.text)" />
      <span class="cb" aria-hidden="true">{{ modelValue.includes(i.text) ? '✓' : '' }}</span>
      <span>{{ i.text }}<span v-if="i.source" class="src">{{ t('sv_from') }}: {{ i.source }}</span></span>
    </label>
    <div v-if="adding" class="pick addrow">
      <label :for="id" class="vh">{{ add }}</label>
      <input :id="id" v-model="draft" autofocus @keydown.enter.prevent="commit" @keydown.esc.stop="adding = false; draft = ''" />
      <button type="button" @click="commit">{{ t('sv_addOwnDo') }}</button>
    </div>
    <button v-else type="button" class="pick add" @click="adding = true">{{ add || t('sv_addOwn') }}</button>
  </div>
</template>
