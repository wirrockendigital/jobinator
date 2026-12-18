<script setup>
// Long pages with fields: on changes the bar "Ungespeicherte Änderungen · Verwerfen · Speichern" shows on top; leaving the page asks first.
import { onUnmounted } from 'vue';
import { guard } from './guard.js';
import { t } from './i18n.js';

const props = defineProps({ dirty: Boolean, busy: Boolean, message: { type: String, default: '' } });
defineEmits(['save', 'discard']);
const check = () => !props.dirty || confirm(t('set_leave'));
guard.checks.add(check);
onUnmounted(() => guard.checks.delete(check));
</script>

<template>
  <div v-if="dirty" class="savebar" role="status">
    <span>{{ t('set_unsaved') }}</span>
    <span><button type="button" :disabled="busy" @click="$emit('discard')">{{ t('set_discard') }}</button> <button type="button" class="p" :disabled="busy" @click="$emit('save')">{{ t('save') }}</button></span>
  </div>
  <p v-else-if="message" class="mut" role="status">{{ message }}</p>
</template>
