<script setup>
// Under every list: "Lädt …" while it is null, one sentence and the next step (slot) when it is empty.
// <ListState :list="items" :text="t('noX')" :title="t('firstStep')" :failed="!!error"><button>…</button></ListState>  (title: the first step, as a heading)
import { t } from './i18n.js';

defineProps({ list: { type: Array, default: null }, text: { type: String, required: true }, failed: Boolean, title: { type: String, default: '' } });
</script>

<template>
  <p v-if="!list && !failed" class="mut" role="status">{{ t('loading') }}</p>
  <div v-else-if="list && !list.length" class="nothing">
    <h2 v-if="title">{{ title }}</h2>
    <p class="mut">{{ text }}</p>
    <slot />
  </div>
</template>
