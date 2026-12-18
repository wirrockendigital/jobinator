<script setup>
import { ref } from 'vue';
import Compose from './Compose.vue';
import Thread from './Thread.vue';

defineProps({ applicationId: String });
const emit = defineEmits(['sent']);
const revision = ref(0);
function refreshAfterSend() {
  revision.value++;
  emit('sent');
}
</script>

<template>
  <Compose :application-id="applicationId" @sent="refreshAfterSend" />
  <Thread :key="revision" :application-id="applicationId" />
</template>
