<script setup>
// Dialog, opened by setting ui.newApplication = true (top bar, empty lists).
import { reactive, ref, useTemplateRef, watch } from 'vue';
import { api, ui } from '../api.js';
import { t } from '../i18n.js';

const form = reactive({ company: '', title: '', profile: '' });
const profiles = ref([]);
const error = ref('');
const busy = ref(false);
const dialog = useTemplateRef('dialog');
watch(() => ui.newApplication, async (open) => {
  if (!open) return dialog.value.close();
  form.profile = ui.newApplicationProfile ?? ''; // the job profile page sets it
  ui.newApplicationProfile = '';
  dialog.value.showModal();
  profiles.value = await api('/radar/profiles').catch(() => []);
});

async function submit() {
  busy.value = true;
  error.value = '';
  try {
    const companies = await api('/companies');
    const company = companies.find((c) => c.name.toLowerCase() === form.company.trim().toLowerCase())
      ?? await api('/companies', { method: 'POST', body: { name: form.company.trim() } });
    const job = form.title.trim() && await api('/jobs', { method: 'POST', body: { company_id: company.id, title: form.title.trim() } });
    const application = await api('/applications', { method: 'POST', body: { company_id: company.id, job_id: job?.id ?? null, job_profile_id: form.profile || null } });
    Object.assign(form, { company: '', title: '', profile: '' });
    ui.newApplication = false;
    location.hash = `#/application/${application.id}`;
  } catch (e) {
    error.value = e.text;
  }
  busy.value = false;
}
</script>

<template>
  <dialog ref="dialog" class="card" aria-labelledby="new-application" @close="ui.newApplication = false">
    <h3 id="new-application">{{ t('newApplication') }}</h3>
    <form @submit.prevent="submit">
      <label>{{ t('company') }} <input v-model="form.company" required pattern=".*\S.*" autofocus /></label>
      <label>{{ t('job') }} <input v-model="form.title" /></label>
      <label v-if="profiles.length">{{ t('apProfile') }} <select v-model="form.profile"><option value="">{{ t('apNoProfile') }}</option><option v-for="p in profiles" :key="p.id" :value="p.id">{{ p.name }}</option></select></label>
      <p class="inline"><button class="p" :disabled="busy">{{ t('add') }}</button> <button type="button" @click="ui.newApplication = false">{{ t('cancel') }}</button></p>
      <p role="alert">{{ error }}</p>
    </form>
  </dialog>
</template>
