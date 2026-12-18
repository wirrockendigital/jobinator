<script setup>
import { onMounted, ref } from 'vue';
import { api } from '../../api.js';
import { t } from '../../i18n.js';
import ListState from '../../ListState.vue';

const status = ref('new');
const finds = ref(null);
const error = ref('');
const busy = ref(false);
const tabs = ['new', 'kept', 'dismissed', 'taken', 'gone'];

async function run(action, tab = status.value) {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    if (action) await action();
    finds.value = await api(`/radar/finds?status=${tab}`);
    status.value = tab;
  } catch (e) {
    error.value = e.text;
  } finally {
    busy.value = false;
  }
}
onMounted(() => run());

function change(id, next) {
  return run(() => api(`/radar/finds/${id}`, { method: 'PATCH', body: { status: next } }));
}

function take(id) {
  return run(() => api(`/radar/finds/${id}/take`, { method: 'POST' }), 'taken');
}

function saveCompany(find) {
  return run(() => api(`/radar/finds/${find.id}`, { method: 'PATCH', body: { company_name: find.companyDraft } }));
}

function safeLink(value) {
  try {
    const url = new URL(value);
    if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) return url.href;
  } catch { /* No usable link. */ }
}
</script>

<template>
  <div>
    <h1>{{ t('radarTitle') }}</h1>
    <nav class="tabs" :aria-label="t('radarTitle')">
      <button v-for="tab in tabs" :key="tab" :class="{ on: status === tab }" :aria-pressed="status === tab"
        :disabled="busy" @click="run(null, tab)">{{ t(`radar_${tab}`) }}</button>
    </nav>
    <p v-if="error" role="alert">{{ error }}</p>
    <ListState :list="finds" :text="t('noFinds')" :failed="!!error"><a class="btn" href="#/profiles">{{ t('profiles') }}</a></ListState>
    <article v-for="find in finds" :key="find.id" class="card">
      <h3>{{ find.title }}</h3>
      <p v-if="find.company_name || find.location" class="mut">{{ [find.company_name, find.location].filter(Boolean).join(' · ') }}</p>
      <p v-if="find.score !== null || find.score_reason">
        <b v-if="find.score !== null">{{ find.score }} / 100</b>
        <span v-if="find.ko_hit" class="tag w">{{ t('radarKo') }}</span>
        {{ find.ko_hit || find.score_reason }}
      </p>
      <p class="mut">{{ t('sources') }} · {{ [...new Set(find.sources.map(s => t(`radarSource_${s.source}`)))].join(', ') }}</p>
      <form v-if="!find.company_name && find.status !== 'taken'" @submit.prevent="saveCompany(find)">
        <label>{{ t('radarCompany') }} <input v-model.trim="find.companyDraft" required maxlength="500" /></label>
        <button :disabled="busy">{{ t('save') }}</button>
      </form>
      <div class="inline">
        <button v-if="find.score === null" :disabled="busy" @click="run(() => api(`/radar/finds/${find.id}/score`, { method: 'POST' }))">{{ t('radarRescore') }}</button>
        <a v-if="safeLink(find.url)" class="btn" :href="safeLink(find.url)" target="_blank" rel="noopener noreferrer">{{ t('radarLink') }}</a>
        <a v-if="find.application_id" class="btn" :href="`#/application/${find.application_id}`">{{ t('radarApplication') }}</a>
        <template v-if="find.status !== 'taken'">
          <button v-if="find.status !== 'kept'" :disabled="busy" @click="change(find.id, 'kept')">{{ t('radarKeep') }}</button>
          <button v-if="find.status !== 'dismissed'" :disabled="busy" @click="change(find.id, 'dismissed')">{{ t('radarDismiss') }}</button>
          <button class="p" :disabled="busy || !find.company_name" @click="take(find.id)">{{ t('radarTake') }}</button>
          <span v-if="!find.company_name" class="mut">{{ t('radarCompanyRequired') }}</span>
        </template>
      </div>
    </article>
  </div>
</template>

<style scoped>
article { margin-bottom: 12px; min-width: 0; overflow-wrap: anywhere; }
p { margin: 0 0 8px; }
.tag, p b { margin-right: .4rem; }
.inline { margin-bottom: 0; }
</style>
