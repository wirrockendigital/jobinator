<script setup>
// Frame of every settings subpage: back link (phone), title with its one main action on the right, one sentence.
import { onMounted } from 'vue';
import { t } from './i18n.js';
import { closePane } from './pane.js';

defineProps({ title: { type: String, required: true }, lead: { type: String, default: '' } });
onMounted(closePane); // a panel of the page before does not belong here
</script>

<template>
  <div class="sp">
    <a class="back" href="#/settings">‹ {{ t('set_back') }}</a>
    <div class="sphead"><h1>{{ title }}</h1><slot name="action" /></div>
    <p v-if="lead" class="mut lead">{{ lead }}</p>
    <slot />
  </div>
</template>
