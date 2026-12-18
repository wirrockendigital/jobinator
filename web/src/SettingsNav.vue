<script setup>
import { groups } from './settings.js';
import { t } from './i18n.js';

defineProps({ current: { type: String, required: true } });
</script>

<template>
  <aside class="snav" :aria-label="t('nav_settings')">
    <a class="back" href="#/settings">‹ {{ t('set_backAll') }}</a>
    <template v-for="g in groups()" :key="g.id">
      <b>{{ t(`set_g_${g.id}`) }}</b>
      <a v-for="r in g.rows" :key="r.id" :href="`#/${r.id}`" :class="{ on: r.id === current }" :aria-current="r.id === current ? 'page' : undefined">{{ t(`set_${r.id}`) }}</a>
    </template>
  </aside>
</template>
