<script setup>
import { ref, computed, watch } from 'vue';
import { api } from '../../api.js';
import { t, fmt, lang } from '../../i18n.js';

const month = ref(new Date().toLocaleDateString('sv').slice(0, 7));
const items = ref([]);
watch(month, async (m) => (items.value = await api(`/verwaltung/calendar?month=${m}`)), { immediate: true });

const title = computed(() => new Date(`${month.value}-01T00:00`).toLocaleDateString(lang.value === 'de' ? 'de-DE' : 'en-GB', { month: 'long', year: 'numeric' }));
function step(delta) {
  const [y, m] = month.value.split('-').map(Number);
  month.value = new Date(y, m - 1 + delta, 1).toLocaleDateString('sv').slice(0, 7);
}
</script>

<template>
  <h1>{{ t('calendar') }}</h1>
  <p class="actions"><button :aria-label="t('previous')" @click="step(-1)">‹</button> <b>{{ title }}</b> <button :aria-label="t('next')" @click="step(1)">›</button></p>
  <div class="card">
    <p v-if="!items.length" class="mut">{{ t('empty') }}</p>
    <component :is="x.application_id ? 'a' : 'div'" v-for="(x, i) in items" :key="i" class="li" :href="x.application_id ? `#/application/${x.application_id}` : undefined">
      <span><b>{{ fmt(x.date) }}</b> {{ x.date.slice(11, 16) }} · {{ x.title }}</span>
      <span class="tag">{{ t(x.type === 'followup' ? 'followUp' : x.type) }}</span>
    </component>
  </div>
</template>
