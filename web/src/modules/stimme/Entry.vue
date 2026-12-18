<script setup>
// One row of a list in "Ich" (station, project, proof): the eye hides it from documents, the row opens its editor below.
import { t } from '../../i18n.js';
import Ic from './Ic.vue';

defineProps({ hidden: Boolean, open: Boolean, when: { type: String, default: '' }, title: { type: String, required: true }, sub: { type: String, default: '' } });
defineEmits(['hide', 'toggle']);
</script>

<template>
  <article class="st-row" :class="{ hid: hidden, open, nowhen: !when }">
    <button type="button" class="eye" :class="{ off: hidden }" :aria-pressed="hidden" :title="hidden ? t('me_show') : t('me_hide')" :aria-label="`${hidden ? t('me_show') : t('me_hide')}: ${title}`" @click="$emit('hide')"><Ic :name="hidden ? 'off' : 'cv'" /></button>
    <span v-if="when" class="z">{{ when }}</span>
    <button type="button" class="t" :aria-expanded="open" @click="$emit('toggle')">
      <b>{{ title }}</b><span v-if="sub" class="f">{{ sub }}</span>
      <span class="tags"><span v-if="hidden" class="shield"><Ic name="off" />{{ t('me_notInDocs') }}</span><slot name="tags" /></span>
    </button>
    <button type="button" class="more" :aria-label="`${t('edit')}: ${title}`" :aria-expanded="open" @click="$emit('toggle')">⋯</button>
    <div v-if="open" class="st-edit"><slot /></div>
  </article>
</template>
