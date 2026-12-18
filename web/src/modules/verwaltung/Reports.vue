<script setup>
import { ref } from 'vue';
import { t } from '../../i18n.js';
import Segmented from '../../Segmented.vue';
import Stats from './Stats.vue';
import Evidence from './Evidence.vue';

const part = ref('stats'); // statistics or the evidence list for the job office
</script>

<template>
  <div>
  <Segmented v-model="part" :label="t('reports')" bare :options="[{ value: 'stats', label: t('stats') }, { value: 'evidence', label: t('evidence') }]" />
  <Stats v-if="part === 'stats'" />
  <Evidence v-else />
  </div>
</template>
