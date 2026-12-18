<script setup>
import { ref } from 'vue';
import { api } from '../../api.js';
import { t } from '../../i18n.js';
import Chips from '../../Chips.vue';
import PaneForm from '../../PaneForm.vue';
import Segmented from '../../Segmented.vue';

defineOptions({ inheritAttrs: false });
const props = defineProps({ profile: { type: Object, default: null }, onSaved: { type: Function, required: true } });
const emit = defineEmits(['close']);
const p = props.profile;
const form = ref({
  name: p?.name ?? '', active: p?.active ?? true, remote: p?.remote ?? 'any', radius_km: p?.radius_km ?? null, salary_min: p?.salary_min ?? null,
  keywords: [...(p?.keywords ?? [])], locations: [...(p?.locations ?? [])], ko: [...(p?.ko ?? [])], contract: [...(p?.contract ?? [])], excluded_companies: [...(p?.excluded_companies ?? [])],
  wishes: typeof p?.wishes.text === 'string' ? p.wishes.text : '',
});
const busy = ref(false), error = ref('');
async function save() {
  busy.value = true;
  error.value = '';
  try {
    const { wishes, ...body } = form.value;
    const text = { ...p?.wishes };
    if (wishes || typeof text.text === 'string') text.text = wishes;
    for (const k of ['salary_min', 'radius_km']) if (body[k] === '') body[k] = null;
    await api(p ? `/radar/profiles/${p.id}` : '/radar/profiles', { method: p ? 'PATCH' : 'POST', body: { ...body, wishes: text } });
    await props.onSaved();
    emit('close');
  } catch (e) { error.value = e.text; }
  busy.value = false;
}
</script>

<template>
  <PaneForm :ok="t('save')" :busy="busy" :error="error" @save="save" @close="emit('close')">
    <div class="field"><label for="pf-name">{{ t('name') }}</label><input id="pf-name" v-model.trim="form.name" required maxlength="500" /></div>
    <Chips v-model="form.keywords" :label="t('set_pfKeywords')" :add="t('set_addTerm')" />
    <Chips v-model="form.locations" :label="t('set_pfLocations')" :add="t('set_addPlace')" />
    <div class="field"><label for="pf-km">{{ t('set_radius') }}</label><div class="inunit w-xs"><input id="pf-km" v-model.number="form.radius_km" type="number" min="0" step="any" /><span>km</span></div></div>
    <Segmented v-model="form.remote" :label="t('radarRemote')" :options="['any', 'onsite', 'hybrid', 'remote'].map((value) => ({ value, label: t(`radarRemote_${value}`) }))" />
    <div class="field"><label for="pf-sal">{{ t('radarSalary') }} <span class="mut">{{ t('set_optional') }}</span></label><div class="inunit w-s"><input id="pf-sal" v-model.number="form.salary_min" type="number" min="0" step="any" /><span>€ / {{ t('set_year') }}</span></div></div>
    <Chips v-model="form.ko" :label="t('set_pfKo')" :add="t('set_addTerm')" />
    <details class="adv">
      <summary>{{ t('advanced') }}</summary>
      <Chips v-model="form.contract" :label="t('radarField_contract')" :add="t('set_addTerm')" />
      <Chips v-model="form.excluded_companies" :label="t('radarField_excluded_companies')" :add="t('set_addCompany')" />
      <div class="field"><label for="pf-wishes">{{ t('radarWishes') }} <span class="mut">{{ t('set_optional') }}</span></label><textarea id="pf-wishes" v-model="form.wishes" rows="3" /></div>
    </details>
  </PaneForm>
</template>
