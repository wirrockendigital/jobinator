<script setup>
import { t } from '../../i18n.js';
defineProps({ arg: String, applicationId: String });
</script>
<template>
  <section class="card"><h3>{{ t('linksSettings') }}</h3><p class="mut">{{ t('empty') }}</p></section>
</template>
