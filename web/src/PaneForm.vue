<script setup>
// Body of a side panel for adding or changing one thing: fields, and the fixed foot "Abbrechen | Speichern".
import { t } from './i18n.js';

defineProps({ ok: { type: String, default: '' }, busy: Boolean, error: { type: String, default: '' } });
defineEmits(['save', 'close']);
</script>

<template>
  <form class="pf" @submit.prevent="$emit('save')">
    <div class="pb">
      <p v-if="error" class="errm" role="alert">⚠ {{ error }}</p>
      <slot />
    </div>
    <footer><button type="button" @click="$emit('close')">{{ t('cancel') }}</button><button class="p" :disabled="busy">{{ ok || t('save') }}</button></footer>
  </form>
</template>
