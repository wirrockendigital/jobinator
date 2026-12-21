<script setup>
import { reactive, ref, onMounted } from 'vue';
import { api, ui } from '../api.js';
import { t } from '../i18n.js';
import PaneForm from '../PaneForm.vue';

defineOptions({ inheritAttrs: false });
const props = defineProps({ profile: { type: String, default: '' } }); // preselected job profile (the board's filter)
const emit = defineEmits(['close']);
const form = reactive({ company: '', title: '', link: '', profile: props.profile });
const errors = reactive({ company: false, title: false });
const profiles = ref([]);
const error = ref('');
const busy = ref(false);
onMounted(async () => { profiles.value = await api('/radar/profiles').catch(() => []); });

async function save() {
  errors.company = !form.company.trim();
  errors.title = !form.title.trim();
  if (errors.company || errors.title) return;
  busy.value = true;
  error.value = '';
  try {
    const companies = await api('/companies');
    const company = companies.find((c) => c.name.toLowerCase() === form.company.trim().toLowerCase())
      ?? await api('/companies', { method: 'POST', body: { name: form.company.trim() } });
    const job = await api('/jobs', { method: 'POST', body: { company_id: company.id, title: form.title.trim(), ...(form.link.trim() && { url: form.link.trim() }) } });
    const application = await api('/applications', { method: 'POST', body: { company_id: company.id, job_id: job.id, job_profile_id: form.profile || null } });
    emit('close');
    // like the mockup: back on the board, the new card under "Vorbereitet" and a short note
    ui.created = { id: application.id, name: company.name };
    if (!/^#\/(pipeline|table)/.test(location.hash)) location.hash = '#/pipeline';
  } catch (e) {
    error.value = e.text;
  }
  busy.value = false;
}
</script>

<template>
  <PaneForm novalidate :busy="busy" :error="error" @save="save" @close="emit('close')">
    <p class="mut">{{ t('bw_newSub') }}</p>
    <div class="field">
      <label for="na-company">{{ t('company') }}</label>
      <small class="hint">{{ t('bw_companyHint') }}</small>
      <input id="na-company" v-model="form.company" autofocus :aria-invalid="errors.company || undefined" aria-describedby="na-company-e" @input="errors.company = false" />
      <p v-if="errors.company" id="na-company-e" class="errm">⚠ {{ t('bw_errCompany') }}</p>
    </div>
    <div class="field">
      <label for="na-title">{{ t('job') }}</label>
      <input id="na-title" v-model="form.title" :aria-invalid="errors.title || undefined" aria-describedby="na-title-e" @input="errors.title = false" />
      <p v-if="errors.title" id="na-title-e" class="errm">⚠ {{ t('bw_errJob') }}</p>
    </div>
    <div class="field">
      <label for="na-link">{{ t('bw_link') }} <span class="mut">{{ t('set_optional') }}</span></label>
      <small class="hint">{{ t('bw_linkHint') }}</small>
      <input id="na-link" v-model="form.link" type="url" placeholder="https://…" />
    </div>
    <div v-if="profiles.length" class="field">
      <label for="na-profile">{{ t('apProfile') }}</label>
      <small class="hint">{{ props.profile ? t('bw_profileSet') : t('bw_profileHint') }}</small>
      <select id="na-profile" v-model="form.profile"><option value="">{{ t('apNoProfile') }}</option><option v-for="p in profiles" :key="p.id" :value="p.id">{{ p.name }}</option></select>
    </div>
  </PaneForm>
</template>
