<script setup>
// The fields of a job filled in by hand: the bookmark page and the browser's form. form: a reactive object, changed in place.
// more: salary and date too. hints: the browser says where the values came from.
import { useId } from 'vue';
import { t } from '../../i18n.js';
import Segmented from '../../Segmented.vue';

defineProps({ form: { type: Object, required: true }, more: Boolean, hints: Boolean, companyRequired: Boolean });
const id = useId();
const opt = ` (${t('optional')})`;
</script>

<template>
  <div class="field"><label :for="`${id}t`">{{ t('browserTitle') }}</label><input :id="`${id}t`" v-model="form.title" required pattern=".*\S.*" maxlength="500" /></div>
  <div class="field">
    <label :for="`${id}c`">{{ t('browserCompany') }}<span v-if="!companyRequired" class="mut">{{ opt }}</span></label>
    <div v-if="hints && form.company_name" class="hint">{{ t('bwFromPage') }}</div>
    <input :id="`${id}c`" v-model="form.company_name" maxlength="500" :required="companyRequired" />
  </div>
  <div class="field"><label :for="`${id}l`">{{ t('browserLocation') }}<span class="mut">{{ opt }}</span></label><input :id="`${id}l`" v-model="form.location" class="w-mid" maxlength="500" /></div>
  <Segmented v-model="form.remote" class="field" :label="t('browserRemote') + opt" :options="[{ value: '', label: t('browserUnspecified') }, { value: 'onsite', label: t('browserOnsite') }, { value: 'hybrid', label: 'Hybrid' }, { value: 'remote', label: 'Remote' }]" />
  <template v-if="more">
    <div class="field"><label :for="`${id}s`">{{ t('bookmarkSalary') }}<span class="mut">{{ opt }}</span></label><input :id="`${id}s`" v-model="form.salary" class="w-mid" maxlength="500" /></div>
    <div class="field"><label :for="`${id}d`">{{ t('bookmarkDate') }}<span class="mut">{{ opt }}</span></label><input :id="`${id}d`" v-model="form.posted_at" class="w-s" maxlength="50" /></div>
  </template>
  <div class="field">
    <label :for="`${id}x`">{{ t('browserDescription') }}<span class="mut">{{ opt }}</span></label>
    <div v-if="hints" class="hint">{{ t('bwTextHint') }}</div>
    <textarea :id="`${id}x`" v-model="form.description" maxlength="20000" :rows="more ? 12 : 7" />
  </div>
</template>
