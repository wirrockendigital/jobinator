<script setup>
// An AI suggestion is never applied silently: old and new side by side, the person takes it or drops it.
import { t } from '../../i18n.js';
import Ic from './Ic.vue';

defineProps({ title: { type: String, required: true }, old: { type: String, default: '' }, neu: { type: String, required: true } });
defineEmits(['take', 'drop']);
</script>

<template>
  <div class="ki" role="group" :aria-label="title">
    <div class="kh"><Ic name="ai" />{{ title }}</div>
    <div class="old"><span class="lbl">{{ t('me_before') }}</span>{{ old || '–' }}</div>
    <div><span class="lbl">{{ t('me_after') }}</span>{{ neu }}</div>
    <div class="btns"><button type="button" @click="$emit('take')">{{ t('me_takeIt') }}</button><button type="button" @click="$emit('drop')">{{ t('me_drop') }}</button></div>
  </div>
</template>
