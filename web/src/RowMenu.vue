<script setup>
// "⋯" with the less common actions of a list row; a click on an action or outside closes it. <RowMenu><button>…</button></RowMenu>
import { onMounted, onUnmounted, useTemplateRef } from 'vue';
import { t } from './i18n.js';

const menu = useTemplateRef('menu');
const outside = (event) => { if (!menu.value.contains(event.target)) menu.value.open = false; };
onMounted(() => addEventListener('click', outside));
onUnmounted(() => removeEventListener('click', outside));
</script>

<template>
  <details ref="menu" class="rowmenu">
    <summary :aria-label="t('set_more')">⋯</summary>
    <div @click="menu.open = false"><slot /></div>
  </details>
</template>
