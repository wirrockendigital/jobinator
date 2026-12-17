<script setup>
// The "Mail" tab of an application: what was sent and received (Thread, stage 3b) and the next mail (Compose, stage 3a).
import Compose from './Compose.vue';
import Thread from './Thread.vue';

defineProps({ applicationId: String });
</script>

<template>
  <Thread :application-id="applicationId" />
  <Compose :application-id="applicationId" />
</template>
