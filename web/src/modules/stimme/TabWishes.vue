<script setup>
import { reactive, watch } from 'vue';
import { api } from '../../api.js';
import { me } from './me.js';
import { autosave } from './autosave.js';
import { t } from '../../i18n.js';
import Segmented from '../../Segmented.vue';

const w = me.wishes ?? {}; // null: the Radar module is off
const draft = reactive({ salary_target: w.salary_target ?? '', available_from: w.available_from ?? '', notice_period: w.notice_period ?? '', travel: w.travel ?? 'none', text: w.text ?? '' });
const num = (v) => (v === '' || v == null ? null : Number(v));

// only the personal part: what to search for is set per job profile
watch(draft, () => autosave('wishes', async () => {
  await api('/radar/wishes', { method: 'PUT', body: { ...draft, salary_target: num(draft.salary_target) } });
}, { section: 'wuensche', docs: false }), { deep: true });
</script>

<template>
  <p v-if="!me.wishes" class="mut">{{ t('me_wishesNeedRadar') }}</p>
  <div v-else>
    <p class="mut">{{ t('jpWishesNote') }} <a class="link" href="#/jobprofiles">{{ t('jpWishesGo') }}</a></p>
    <div class="stack">
      <fieldset class="card">
        <legend>{{ t('me_wishTerms') }}</legend>
        <label>{{ t('me_salaryTarget') }} <input v-model="draft.salary_target" type="number" min="0" placeholder="60000" /></label>
        <label>{{ t('me_availableFrom') }} <input v-model="draft.available_from" type="date" /></label>
        <label>{{ t('me_notice') }} <input v-model="draft.notice_period" /></label>
        <Segmented v-model="draft.travel" :label="t('me_travel')" :options="['none', 'rare', 'often'].map((value) => ({ value, label: t(`me_travel_${value}`) }))" />
        <label>{{ t('me_wishText') }} <textarea v-model="draft.text" rows="4" /></label>
      </fieldset>
    </div>
  </div>
</template>
