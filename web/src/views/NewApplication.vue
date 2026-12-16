<script setup>
import { reactive, ref } from 'vue';
import { api } from '../api.js';
import { t } from '../i18n.js';

const form = reactive({ company: '', title: '' });
const error = ref('');

async function submit() {
  try {
    const companies = await api('/companies');
    const company = companies.find((c) => c.name.toLowerCase() === form.company.trim().toLowerCase())
      ?? await api('/companies', { method: 'POST', body: { name: form.company.trim() } });
    const job = form.title.trim() && await api('/jobs', { method: 'POST', body: { company_id: company.id, title: form.title.trim() } });
    const application = await api('/applications', { method: 'POST', body: { company_id: company.id, job_id: job?.id ?? null } });
    location.hash = `#/application/${application.id}`;
  } catch (e) {
    error.value = e.message;
  }
}
</script>

<template>
  <details class="new">
    <summary>+ {{ t('newApplication') }}</summary>
    <form class="inline" @submit.prevent="submit">
      <label>{{ t('company') }} <input v-model="form.company" required pattern=".*\S.*" /></label>
      <label>{{ t('job') }} <input v-model="form.title" /></label>
      <button class="p">{{ t('add') }}</button>
      <span role="alert">{{ error }}</span>
    </form>
  </details>
</template>
