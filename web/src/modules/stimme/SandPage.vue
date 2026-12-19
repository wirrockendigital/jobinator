<script setup>
// The explanation for missing certificates as the page a company gets (look "Sand"), from what is typed or proposed.
import { computed } from 'vue';
import { me, cert } from './me.js';
import { t } from '../../i18n.js';

const shown = (f) => (me.profile?.visibility?.[f] === 'cv' ? me.profile[f] : ''); // as the PDF: only what is shown in the CV
const paragraphs = computed(() => (cert.proposal || cert.draft.text).split(/\n\s*\n/).filter((x) => x.trim()));
const contact = computed(() => [
  shown('name'),
  [shown('street'), [shown('postal_code'), shown('city')].filter(Boolean).join(' ')].filter(Boolean).join(', '),
  shown('mobile') || shown('phone'), shown('email'),
].filter(Boolean).join(' | '));
</script>

<template>
  <p class="cap2">{{ t('me_cn_preview') }}</p>
  <section class="sand" lang="de" :aria-label="t('me_cn_pageLabel')">
    <div class="band"><b>{{ cert.draft.title }}</b><span>{{ cert.draft.subtitle }}</span></div>
    <div class="txt">
      <p v-for="(x, i) in paragraphs" :key="i">{{ x }}</p>
      <p>Mit freundlichen Grüßen</p>
      <div class="sig" />
      <p>{{ shown('name') }}</p>
    </div>
    <div v-if="me.certNote?.references.length" class="anl">Anlage: Referenzen</div>
    <div class="kon">{{ contact }}</div>
  </section>
</template>
