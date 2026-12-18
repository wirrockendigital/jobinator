<script setup>
import { ref } from 'vue';
import { api } from '../../api.js';
import { t } from '../../i18n.js';
import Chips from '../../Chips.vue';
import PaneForm from '../../PaneForm.vue';

defineOptions({ inheritAttrs: false });
const props = defineProps({ profile: { type: Object, default: null }, onSaved: { type: Function, required: true } });
const emit = defineEmits(['close']);
const p = props.profile;
const form = ref({
  name: p?.name ?? '', active: p?.active ?? true, place: p?.place ?? '', radius_km: p?.radius_km ?? 25, size: p?.size ?? '', per_week: p?.per_week ?? 10,
  osm_tags: [...(p?.osm_tags ?? [])], keywords: [...(p?.keywords ?? [])], excluded: [...(p?.excluded ?? [])],
});
const busy = ref(false), error = ref('');
async function save() {
  busy.value = true;
  error.value = '';
  try {
    await api(p ? `/scout/profiles/${p.id}` : '/scout/profiles', { method: p ? 'PATCH' : 'POST', body: form.value });
    await props.onSaved();
    emit('close');
  } catch (e) { error.value = e.text; }
  busy.value = false;
}
</script>

<template>
  <PaneForm :busy="busy" :error="error" @save="save" @close="emit('close')">
    <div class="field"><label for="sc-name">{{ t('name') }}</label><input id="sc-name" v-model.trim="form.name" required maxlength="500" /></div>
    <div class="field"><label for="sc-place">{{ t('scoutPlace') }}</label><input id="sc-place" v-model.trim="form.place" class="w-mid" required maxlength="500" placeholder="Gießen" /></div>
    <div class="field"><label for="sc-km">{{ t('set_radius') }}</label><div class="inunit w-xs"><input id="sc-km" v-model.number="form.radius_km" type="number" min="0.001" max="200" step="any" required /><span>km</span></div></div>
    <Chips v-model="form.keywords" :label="t('set_scKeywords')" :add="t('set_addTerm')" />
    <Chips v-model="form.excluded" :label="t('set_scExcluded')" :add="t('set_addCompany')" />
    <div class="field"><label for="sc-week">{{ t('scoutPerWeek') }}</label><div class="inunit w-s"><input id="sc-week" v-model.number="form.per_week" type="number" min="1" max="50" required /><span>{{ t('set_perRun') }}</span></div></div>
    <details class="adv">
      <summary>{{ t('advanced') }}</summary>
      <Chips v-model="form.osm_tags" :label="t('scoutOsmTags')" :hint="t('scoutOsmHelp')" :add="t('set_addCategory')" />
      <div class="field"><label for="sc-size">{{ t('scoutSize') }} <span class="mut">{{ t('set_optional') }}</span></label><input id="sc-size" v-model.trim="form.size" class="w-mid" maxlength="500" /></div>
    </details>
  </PaneForm>
</template>
