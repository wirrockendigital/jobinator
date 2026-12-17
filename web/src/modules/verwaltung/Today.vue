<script setup>
import { ref, computed, onMounted } from 'vue';
import { api } from '../../api.js';
import { t, fmt, eventText } from '../../i18n.js';
const data = ref(null);
const apps = ref([]);
onMounted(async () => { [data.value, apps.value] = await Promise.all([api('/verwaltung/today'), api('/applications')]); });
const greeting = new Date().getHours() < 11 ? 'morning' : new Date().getHours() < 18 ? 'afternoon' : 'evening';
const kpis = computed(() => {
  const cutoff = new Date(); cutoff.setDate(cutoff.getDate() - 14);
  return [[t('dueFollowUps'), data.value.followups.length], [t('in_progress'), apps.value.filter(a => ['in_progress', 'ready'].includes(a.status)).length],
    [t('waiting'), apps.value.filter(a => a.status === 'sent' && a.applied_at && a.applied_at <= cutoff.toISOString().slice(0, 10)).length],
    [t('interview'), apps.value.filter(a => a.status === 'interview').length]];
});
</script>
<template>
  <h1>{{ t(greeting) }}</h1>
  <template v-if="data">
    <div class="row"><section v-for="[label, count] in kpis" :key="label" class="card kpi"><span class="mut">{{ label }}</span><b>{{ count }}</b></section></div>
    <div class="row">
      <section class="card"><h3>{{ t('todo') }}</h3><p v-if="!data.followups.length" class="mut">{{ t('empty') }}</p>
        <div v-for="a in data.followups" :key="a.id" class="li"><span><b>{{ a.company_name }}</b><br><span class="mut">{{ a.job_title }} · {{ fmt(a.follow_up_at) }}</span></span><a class="btn" :href="`#/application/${a.id}`">{{ t('open') }}</a></div>
      </section>
      <section class="card"><h3>{{ t('recent') }}</h3><p v-if="!data.recent.length" class="mut">{{ t('empty') }}</p>
        <div v-for="e in data.recent" :key="e.id" class="li"><span v-if="e.type === 'import'"><b>{{ e.imported_count }} {{ t('imported') }}</b></span><a v-else :href="`#/application/${e.application_id}`"><b>{{ e.company_name }}</b><br><span class="mut">{{ eventText(e) }}</span></a><span class="mut">{{ fmt(e.at) }}</span></div>
      </section>
    </div>
  </template>
</template>
