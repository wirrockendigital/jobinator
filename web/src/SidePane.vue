<script setup>
// Options of openPane: wide; sheet (laid over the page with a scrim); push (stays beside the page, which gets narrower; a sheet from below on a phone).
import { onMounted, onUnmounted } from 'vue';
import { pane, closePane } from './pane.js';
import { t } from './i18n.js';

// Escape closes it, unless the content used the key (a page shown inside the pane, a form).
const escape = (event) => { if (event.key === 'Escape' && pane.value && !event.defaultPrevented) closePane(); };
onMounted(() => addEventListener('keydown', escape));
onUnmounted(() => removeEventListener('keydown', escape));
</script>

<template>
  <aside v-if="pane" class="pane noprint" :class="{ wide: pane.props.wide, sheet: pane.props.sheet, push: pane.props.push }" :aria-label="pane.props.title">
    <header><b>{{ pane.props.title }}</b><button type="button" :aria-label="t('closeIt')" @click="closePane">✕</button></header>
    <component :is="pane.component" v-bind="pane.props" @close="closePane" />
  </aside>
</template>
