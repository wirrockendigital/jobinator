<script setup>
import { ref, reactive } from 'vue';
import { api } from '../../api.js';
import { me } from './me.js';
import { t } from '../../i18n.js';
import Segmented from '../../Segmented.vue';

const lines = (list) => (list ?? []).join('\n');
const w = me.wishes ?? {}; // null: the Radar module is off
const draft = reactive({ ...JSON.parse(JSON.stringify(w)), keywords: lines(w.keywords), locations: lines(w.locations), contract: lines(w.contract), ko: lines(w.ko) });
const message = ref('');
const list = (text) => text.split(/[\n,]/).map((x) => x.trim()).filter(Boolean);
const num = (v) => (v === '' || v == null ? null : Number(v));

async function save() {
  message.value = '';
  try {
    const { id, ...rest } = draft;
    await api('/radar/wishes', { method: 'PUT', body: { ...rest, keywords: list(draft.keywords), locations: list(draft.locations), contract: list(draft.contract), ko: list(draft.ko),
      radius_km: num(draft.radius_km), salary_min: num(draft.salary_min), salary_target: num(draft.salary_target) } });
    message.value = t('saved');
  } catch (e) {
    message.value = e.text;
  }
}
</script>

<template>
  <p v-if="!me.wishes" class="mut">{{ t('me_wishesNeedRadar') }}</p>
  <form v-else @submit.prevent="save">
    <p class="mut">{{ t('me_wishesHint') }}</p>
    <div class="row grid">
      <fieldset class="card">
        <legend>{{ t('me_wishSearch') }}</legend>
        <label>{{ t('me_keywords') }} <textarea v-model="draft.keywords" rows="3" /></label>
        <small class="mut">{{ t('me_onePerLine') }}</small>
        <label>{{ t('me_locations') }} <textarea v-model="draft.locations" rows="2" /></label>
        <label>{{ t('me_radius') }} <input v-model="draft.radius_km" type="number" min="0" /></label>
        <Segmented v-model="draft.remote" :label="t('radarRemote')" :options="['any', 'onsite', 'hybrid', 'remote'].map((value) => ({ value, label: t(`radarRemote_${value}`) }))" />
        <label>{{ t('me_contract') }} <textarea v-model="draft.contract" rows="2" /></label>
        <label>{{ t('me_ko') }} <textarea v-model="draft.ko" rows="2" /></label>
      </fieldset>
      <fieldset class="card">
        <legend>{{ t('me_wishTerms') }}</legend>
        <label>{{ t('me_salaryMin') }} <input v-model="draft.salary_min" type="number" min="0" placeholder="60000" /></label>
        <label>{{ t('me_salaryTarget') }} <input v-model="draft.salary_target" type="number" min="0" placeholder="60000" /></label>
        <label>{{ t('me_availableFrom') }} <input v-model="draft.available_from" type="date" /></label>
        <label>{{ t('me_notice') }} <input v-model="draft.notice_period" /></label>
        <Segmented v-model="draft.travel" :label="t('me_travel')" :options="['none', 'rare', 'often'].map((value) => ({ value, label: t(`me_travel_${value}`) }))" />
        <label>{{ t('me_wishText') }} <textarea v-model="draft.text" rows="4" /></label>
      </fieldset>
    </div>
    <p class="inline"><button class="p">{{ t('save') }}</button> <span role="status">{{ message }}</span></p>
  </form>
</template>
