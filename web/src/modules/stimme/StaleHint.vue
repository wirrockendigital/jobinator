<script setup>
// After a change to the person, the CV or the voice: open drafts still carry the old data.
import { ref, watch } from 'vue';
import { t } from '../../i18n.js';
import { staleDrafts } from './me.js';

const props = defineProps({ show: Boolean });
const count = ref(0);
watch(() => props.show, async (on) => { count.value = on ? await staleDrafts() : 0; });
</script>

<template>
  <p v-if="count" class="note" role="status">{{ t('me_stale') }} <a href="#/pipeline">{{ t('me_staleLink') }}</a></p>
</template>
