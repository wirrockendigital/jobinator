<script setup>
import { computed } from 'vue';
import { me } from './me.js';
import { t, month, period } from '../../i18n.js';
import Attachments from '../studio/Attachments.vue';
import Evidence from './Evidence.vue';
import CertNote from './CertNote.vue';

// attachment id → "Zeugnis für <station>"
const attached = computed(() => Object.fromEntries(me.stations.filter((s) => s.cert_attachment_id)
  .map((s) => [s.cert_attachment_id, `${t('me_attachedTo')} ${[s.role, s.company].filter(Boolean).join(', ') || month(s.start)}`])));
const certified = computed(() => me.stations.filter((s) => s.cert_status === 'present'));
</script>

<template>
  <section class="sec">
    <h2>{{ t('me_h_proofs') }}</h2>
    <div v-for="s in certified" :key="s.id" class="li">
      <span>{{ [[s.role, s.company].filter(Boolean).join(', '), period(s)].join(' · ') }}</span><span class="okt nowrap">✓ {{ t('me_cert_present') }}</span>
    </div>
    <Evidence />
  </section>
  <section class="sec">
    <h2>{{ t('me_cn_h') }}</h2>
    <CertNote />
  </section>
  <section class="sec">
    <h2>{{ t('attachments') }}</h2>
    <Attachments embedded :attached="attached" />
  </section>
</template>
