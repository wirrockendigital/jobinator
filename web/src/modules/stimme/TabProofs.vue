<script setup>
import { computed } from 'vue';
import { me } from './me.js';
import { t, month } from '../../i18n.js';
import Attachments from '../studio/Attachments.vue';
import Evidence from './Evidence.vue';

// attachment id → "Zeugnis für <station>"
const attached = computed(() => Object.fromEntries(me.stations.filter((s) => s.cert_attachment_id)
  .map((s) => [s.cert_attachment_id, `${t('me_attachedTo')} ${[s.role, s.company].filter(Boolean).join(', ') || month(s.start)}`])));
</script>

<template>
  <Evidence />
  <h3 class="sect">{{ t('attachments') }}</h3>
  <Attachments embedded :attached="attached" />
</template>
