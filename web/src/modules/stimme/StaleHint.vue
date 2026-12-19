<script setup>
// After a change to the person, the CV or the voice: open drafts still carry the old data. `stamp` counts finished saves.
import { ref, watch } from 'vue';
import { t } from '../../i18n.js';
import { staleDrafts } from './me.js';

const props = defineProps({ stamp: { type: Number, default: 0 } });
const count = ref(0);
let timer;
watch(() => props.stamp, (n) => {
  clearTimeout(timer);
  timer = n ? setTimeout(async () => (count.value = await staleDrafts()), 2000) : 0; // one look after the last save, not one per save
}, { immediate: true }); // the page remounts with every subpage
</script>

<template>
  <p v-if="count" class="note" role="status">{{ t('me_stale') }} <a href="#/pipeline">{{ t('me_staleLink') }}</a></p>
</template>
