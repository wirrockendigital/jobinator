<script setup>
import { onMounted, ref } from 'vue';
import { api } from '../../api.js';
import { t } from '../../i18n.js';
import { when } from './when.js';

defineOptions({ inheritAttrs: false });

const meetings = ref(null);
const error = ref('');
onMounted(async () => {
  try { meetings.value = await api('/gespraeche/meetings'); }
  catch (e) { error.value = e.message; }
});
</script>

<template>
  <h1>{{ t('meetings') }}</h1>
  <p v-if="error" role="alert">{{ error }}</p>
  <section v-if="meetings" class="card">
    <p v-if="!meetings.length" class="mut">{{ t('mtNoUpcoming') }}</p>
    <p v-else><a href="/api/v1/gespraeche/meetings.ics" download>{{ t('mtIcsAll') }}</a></p>
    <div v-for="m in meetings" :key="m.task_id" class="li">
      <span>
        <a v-if="m.company_name" :href="`#/application/${m.application_id}`"><b>{{ [m.company_name, m.job_title].filter(Boolean).join(' · ') }}</b></a>
        <b v-else>{{ m.title }}</b>
      </span>
      <span class="mut">{{ [when(m.due_at), m.mode && t(`mt_${m.mode}`), t(m.prep ? 'mtPrepared' : 'mtUnprepared')].filter(Boolean).join(' · ') }}</span>
    </div>
  </section>
</template>
