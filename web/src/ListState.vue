<script setup>
// Under every list: "Lädt …" while it is null, one sentence and the next step (slot) when it is empty.
// <ListState :list="items" :text="t('noX')" :failed="!!error"><button>…</button></ListState>
import { t } from './i18n.js';

defineProps({ list: { type: Array, default: null }, text: { type: String, required: true }, failed: Boolean });
</script>

<template>
  <p v-if="!list && !failed" class="mut" role="status">{{ t('loading') }}</p>
  <div v-else-if="list && !list.length" class="nothing">
    <p class="mut">{{ text }}</p>
    <slot />
  </div>
</template>
