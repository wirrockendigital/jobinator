<script setup>
import { ref, onMounted } from 'vue';
import { api } from '../../api.js';
import { t, fmt, eventText } from '../../i18n.js';

const data = ref(null);
onMounted(async () => (data.value = await api('/verwaltung/today')));
</script>

<template>
  <h1>{{ t('today') }}</h1>
  <div v-if="data" class="row">
    <section class="card">
      <h3>{{ t('dueFollowUps') }}</h3>
      <p v-if="!data.followups.length" class="mut">{{ t('empty') }}</p>
      <a v-for="a in data.followups" :key="a.id" class="li" :href="`#/application/${a.id}`">
        <span><b>{{ a.company_name }}</b><br /><span class="mut">{{ a.job_title }}</span></span><span class="tag w">{{ fmt(a.follow_up_at) }}</span>
      </a>
    </section>
    <section class="card">
      <h3>{{ t('recent') }}</h3>
      <p v-if="!data.recent.length" class="mut">{{ t('empty') }}</p>
      <a v-for="e in data.recent" :key="e.id" class="li" :href="`#/application/${e.application_id}`">
        <span><b>{{ e.company_name }}</b><br /><span class="mut">{{ eventText(e) }}</span></span><span class="mut">{{ fmt(e.at) }}</span>
      </a>
    </section>
  </div>
</template>
