<script setup>
// Create a job profile, or change one part of it: section = 'all' (everything but the documents) | 'search' | 'where' | 'nomatch'.
import { ref } from 'vue';
import { api } from '../../api.js';
import { t } from '../../i18n.js';
import Chips from '../../Chips.vue';
import PaneForm from '../../PaneForm.vue';
import Segmented from '../../Segmented.vue';

defineOptions({ inheritAttrs: false });
const props = defineProps({ profile: { type: Object, default: null }, section: { type: String, default: 'all' }, onSaved: { type: Function, required: true } });
const emit = defineEmits(['close']);
const show = (part) => props.section === 'all' || props.section === part;
const CONTRACTS = ['Festanstellung', 'Teilzeit', 'Freiberuflich'];
const p = props.profile;
const form = ref({
  name: p?.name ?? '', description: p?.description ?? '', active: p?.active ?? true, keywords: [...(p?.keywords ?? [])], contract: [...(p?.contract ?? [])], salary_min: p?.salary_min ?? '',
  mode: p ? p.remote : 'onsite', place: p?.locations[0] ?? '', radius_km: p?.radius_km ?? '', lateral: p?.lateral ?? null,
  ko: [...(p?.ko ?? [])], excluded_companies: [...(p?.excluded_companies ?? [])],
});
const contracts = [...new Set([...CONTRACTS, ...form.value.contract])];
const toggle = (word) => { const c = form.value.contract; form.value.contract = c.includes(word) ? c.filter((x) => x !== word) : [...c, word]; };
const local = () => ['onsite', 'hybrid'].includes(form.value.mode);
const num = (v) => (v === '' || v == null ? null : Number(v));

const busy = ref(false), error = ref(''), errors = ref([]); // errors: { id, text } of the fields, shown as a list on top and at the field
const problem = (id) => errors.value.find((e) => e.id === id)?.text;
const focus = (id) => document.getElementById(id)?.focus();
function check() {
  const f = form.value, list = [];
  if (show('search') && !f.name.trim()) list.push({ id: 'jp-name', text: t('jpErrName') });
  if (show('where') && local()) {
    if (!f.place.trim()) list.push({ id: 'jp-place', text: t('jpErrPlace') });
    if (!(num(f.radius_km) > 0)) list.push({ id: 'jp-km', text: t('jpErrKm') });
  }
  return list;
}
async function save() {
  error.value = '';
  errors.value = check();
  if (errors.value.length) return focus(errors.value[0].id);
  const f = form.value, body = {};
  if (show('search')) Object.assign(body, { name: f.name, description: f.description.trim() || null, active: f.active, keywords: f.keywords, contract: f.contract, salary_min: num(f.salary_min) });
  if (show('where')) Object.assign(body, { remote: f.mode, lateral: f.lateral, ...(local() && { locations: [f.place.trim(), ...(p?.locations.slice(1) ?? [])], radius_km: num(f.radius_km) }) });
  if (show('nomatch')) Object.assign(body, { ko: f.ko, excluded_companies: f.excluded_companies });
  busy.value = true;
  try {
    await api(p ? `/radar/profiles/${p.id}` : '/radar/profiles', { method: p ? 'PATCH' : 'POST', body });
    await props.onSaved();
    emit('close');
  } catch (e) { error.value = e.text; }
  busy.value = false;
}
</script>

<template>
  <PaneForm :ok="p ? t('save') : t('jpNew')" :busy="busy" :error="error" @save="save" @close="emit('close')">
    <div v-if="errors.length" class="sum" role="alert">
      <b>{{ t('jpErrTitle') }}</b>
      <ul><li v-for="e in errors" :key="e.id"><a href="#" @click.prevent="focus(e.id)">{{ e.text }}</a></li></ul>
    </div>
    <template v-if="show('search')">
      <div class="field">
        <label for="jp-name">{{ t('jpGoal') }}</label><small class="mut">{{ t('jpGoalHint') }}</small>
        <p v-if="problem('jp-name')" class="errm"><span aria-hidden="true">⚠</span> {{ problem('jp-name') }}</p>
        <input id="jp-name" v-model="form.name" maxlength="500" :aria-invalid="!!problem('jp-name')" />
      </div>
      <div class="field"><label for="jp-desc">{{ t('jpDesc') }}</label><input id="jp-desc" v-model="form.description" maxlength="500" /></div>
      <Chips v-model="form.keywords" :label="t('jpKeywords')" :add="t('set_addTerm')" />
      <div class="field"><label for="jp-sal">{{ t('jpSalary') }}</label><div class="inunit w-s"><input id="jp-sal" v-model.number="form.salary_min" type="number" step="any" /><span>€ / {{ t('set_year') }}</span></div></div>
      <div class="field">
        <span class="lab">{{ t('jpContract') }}</span>
        <div class="chips"><button v-for="c in contracts" :key="c" type="button" :class="{ on: form.contract.includes(c) }" :aria-pressed="form.contract.includes(c)" @click="toggle(c)">{{ t(`jpContract_${c}`) === `jpContract_${c}` ? c : t(`jpContract_${c}`) }}</button></div>
      </div>
      <div class="field"><label class="sw"><input v-model="form.active" type="checkbox" role="switch" /> {{ t('jpState') }}</label></div>
    </template>
    <template v-if="show('where')">
      <Segmented v-model="form.mode" :label="t('jpHow')" :options="['remote', 'onsite', 'hybrid'].map((value) => ({ value, label: t(`jpMode_${value}`) }))" />
      <div v-if="local()" class="two">
        <div class="field">
          <label for="jp-place">{{ t('jpPlace') }}</label>
          <p v-if="problem('jp-place')" class="errm"><span aria-hidden="true">⚠</span> {{ problem('jp-place') }}</p>
          <input id="jp-place" v-model="form.place" maxlength="200" :aria-invalid="!!problem('jp-place')" />
        </div>
        <div class="field">
          <label for="jp-km">{{ t('jpRadius') }}</label>
          <p v-if="problem('jp-km')" class="errm"><span aria-hidden="true">⚠</span> {{ problem('jp-km') }}</p>
          <div class="inunit" :class="{ bad: problem('jp-km') }"><input id="jp-km" v-model.number="form.radius_km" type="number" step="any" :aria-invalid="!!problem('jp-km')" /><span>km</span></div>
        </div>
      </div>
      <Segmented v-model="form.lateral" :label="t('jpLateral')" :options="[{ value: 'yes', label: t('jpYes') }, { value: 'no', label: t('jpNo') }]" clearable />
      <small class="mut hint">{{ t('jpLateralHint') }}</small>
    </template>
    <template v-if="show('nomatch')">
      <Chips v-model="form.ko" :label="t('jpKo')" :add="t('set_addTerm')" />
      <Chips v-model="form.excluded_companies" :label="t('jpExcl')" :add="t('set_addCompany')" />
    </template>
  </PaneForm>
</template>

<style scoped>
.sum { border: 2px solid var(--err); border-radius: 10px; padding: 10px 14px; margin-bottom: 16px; background: color-mix(in srgb, var(--err) 10%, var(--card)); }
.sum b { color: var(--err); }
.sum ul { margin: 6px 0 0; padding-left: 18px; }
.sum a { text-decoration: underline; color: var(--fg); }
.two { display: grid; grid-template-columns: 1fr 9em; gap: 0 12px; }
.field :deep(input[aria-invalid=true]), .inunit.bad { border: 2px solid var(--err); }
.inunit.bad input { border: 0; }
.hint { margin: -8px 0 12px; }
</style>
