<script setup>
// Page head of Applications, Calendar and Reports: title, the switch between the three, and the page's main button (slot).
import { t } from '../../i18n.js';
import Segmented from '../../Segmented.vue';

defineProps({ page: { type: String, required: true } }); // pipeline | calendar | reports
const pages = ['pipeline', 'reports', 'calendar'];
const go = (page) => { location.hash = `#/${page}`; };
const label = (page) => t(page === 'pipeline' ? 'nav_applications' : `nav_${page}`);
</script>

<template>
  <div class="sphead bp-head">
    <h1>{{ label(page) }}</h1>
    <Segmented :model-value="page" :label="t('bw_area')" bare :options="pages.map((value) => ({ value, label: label(value) }))" @change="go" />
    <slot />
  </div>
</template>
