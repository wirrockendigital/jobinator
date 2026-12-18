<script setup>
import { onMounted, onUnmounted } from 'vue';
import { loadMe, me } from './me.js';
import Overview from './MeOverview.vue';
import Profile from './MeProfile.vue';

const props = defineProps({ arg: { type: String, default: undefined } });
const reload = () => loadMe();
onMounted(() => {
  loadMe();
  addEventListener('api:changed', reload); // every save may change a step
});
onUnmounted(() => removeEventListener('api:changed', reload));
</script>

<template>
  <p v-if="me.error" role="alert">{{ me.error }}</p>
  <p v-if="!me.loaded" class="mut" role="status">…</p>
  <Profile v-else-if="props.arg" :tab="props.arg" />
  <Overview v-else />
</template>
