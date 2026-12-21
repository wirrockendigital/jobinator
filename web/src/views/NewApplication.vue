<script setup>
// Opened by setting ui.newApplication = true (top bar, empty lists, boards): the panel on the right. ui.newApplicationProfile preselects a job profile.
import { watch } from 'vue';
import { ui } from '../api.js';
import { t } from '../i18n.js';
import { pane, openPane, closePane } from '../pane.js';
import NewApplicationPanel from './NewApplicationPanel.vue';

watch(() => ui.newApplication, (open) => {
  if (open) {
    openPane(NewApplicationPanel, { title: t('bw_newTitle'), sheet: true, profile: ui.newApplicationProfile ?? '' });
    ui.newApplicationProfile = '';
  } else if (pane.value?.component === NewApplicationPanel) closePane();
});
// closed with ✕ or Escape, or replaced by another panel
watch(pane, (now) => { if (now?.component !== NewApplicationPanel) ui.newApplication = false; });
</script>

<template><span hidden></span></template>
