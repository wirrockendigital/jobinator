<script setup>
// A labelled field of "Ich": label on top, hint, error in plain words above the input, and the small eye/lock at its side.
// `vis` set = the field has its own visibility (cv | ai | private); a click goes to the next one.
import { useId, computed } from 'vue';
import { t } from '../../i18n.js';
import Ic from './Ic.vue';

const props = defineProps({ label: { type: String, required: true }, hint: { type: String, default: '' }, error: { type: String, default: '' }, vis: { type: String, default: '' }, sectionVis: { type: String, default: '' }, narrow: Boolean, group: Boolean });
const emit = defineEmits(['vis']);
const id = useId();
const NEXT = { cv: 'ai', ai: 'private', private: 'cv' };
const differs = computed(() => props.sectionVis && props.sectionVis !== 'mixed' && props.vis !== props.sectionVis);
</script>

<template>
  <div class="fr">
    <div class="field" :class="{ narrow }">
      <component :is="group ? 'span' : 'label'" class="lab" :for="group ? undefined : id">{{ label }}</component>
      <p v-if="hint" :id="`${id}-h`" class="hint">{{ hint }}</p>
      <p v-if="error" :id="`${id}-e`" class="errm"><span aria-hidden="true">⚠</span> {{ error }}</p>
      <slot :id="id" :described="error ? `${id}-e` : hint ? `${id}-h` : undefined" :invalid="!!error" />
    </div>
    <button v-if="vis" type="button" class="eye" :class="{ off: differs }" :title="`${t(`me_vis_${vis}`)} – ${t('me_visChange')}`"
      :aria-label="`${label}: ${t(`me_vis_${vis}`)}. ${t('me_visChange')}`" @click="emit('vis', NEXT[vis])"><Ic :name="vis" /></button>
  </div>
</template>
