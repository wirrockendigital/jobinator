<script setup>
import { onMounted, ref } from 'vue';
import { api } from '../../api.js';
import { t } from '../../i18n.js';
import Segmented from '../../Segmented.vue';

const fields = ['keywords', 'locations', 'contract', 'ko', 'excluded_companies'];
const empty = () => ({ name: '', active: true, keywords: '', locations: '', contract: '', ko: '', excluded_companies: '', remote: 'any', salary_min: null, radius_km: null, wishes: '' });
const form = ref(empty());
const editing = ref(null);
const profiles = ref([]);
const error = ref('');
const busy = ref(false);
const load = async () => { profiles.value = await api('/radar/profiles'); };
onMounted(() => load().catch((e) => { error.value = e.text; }));
function edit(p) {
  editing.value = p?.id ?? null;
  form.value = p ? { ...p, ...Object.fromEntries(fields.map((k) => [k, p[k].join(', ')])),
    wishes: typeof p.wishes.text === 'string' ? p.wishes.text : '' } : empty();
}
async function run(action) {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    await action();
    await load();
  } catch (e) {
    error.value = e.text;
  } finally {
    busy.value = false;
  }
}
function save() {
  return run(async () => {
    const id = editing.value;
    const body = Object.fromEntries(Object.keys(empty()).map((k) => [k, form.value[k]]));
    for (const k of fields) body[k] = body[k].split(',').map((s) => s.trim()).filter(Boolean);
    const wishes = { ...profiles.value.find((p) => p.id === id)?.wishes };
    if (body.wishes || typeof wishes.text === 'string') wishes.text = body.wishes;
    body.wishes = wishes;
    for (const k of ['salary_min', 'radius_km']) if (body[k] === '') body[k] = null;
    await api(id ? `/radar/profiles/${id}` : '/radar/profiles', { method: id ? 'PATCH' : 'POST', body });
    edit();
  });
}

function remove(p) {
  if (!confirm(t('radarRemoveConfirm'))) return;
  return run(async () => {
    await api(`/radar/profiles/${p.id}`, { method: 'DELETE' });
    if (editing.value === p.id) edit();
  });
}
</script>

<template>
  <div>
    <h1>{{ t('profiles') }}</h1>
    <p v-if="error" role="alert">{{ error }}</p>
    <div class="row grid">
      <section v-if="profiles.length" class="card">
        <div v-for="p in profiles" :key="p.id" class="new">
          <b>{{ p.name }}</b> <span class="mut">{{ t(p.active ? 'radarActive' : 'radarInactive') }}</span>
          <div class="inline"><button :disabled="busy" @click="edit(p)">{{ t('edit') }}</button><button :disabled="busy" @click="remove(p)">{{ t('remove') }}</button></div>
        </div>
      </section>
      <form class="card" @submit.prevent="save">
        <h3>{{ t(editing ? 'radarEditProfile' : 'radarNewProfile') }}</h3>
        <label>{{ t('name') }} <input v-model.trim="form.name" required maxlength="500" /></label>
        <label><input v-model="form.active" type="checkbox" /> {{ t('radarActive') }}</label>
        <template v-for="field in fields" :key="field">
          <label>{{ t(`radarField_${field}`) }} <input v-model="form[field]" :placeholder="t('radarComma')" /></label>
          <small v-if="field === 'ko'" class="mut">{{ t('koHint') }}</small>
        </template>
        <Segmented v-model="form.remote" :label="t('radarRemote')" :options="['any', 'onsite', 'hybrid', 'remote'].map((value) => ({ value, label: t(`radarRemote_${value}`) }))" />
        <label>{{ t('radarRadius') }} <input v-model.number="form.radius_km" type="number" min="0" step="any" /></label>
        <label>{{ t('radarSalary') }} <input v-model.number="form.salary_min" type="number" min="0" step="any" /></label>
        <label>{{ t('radarWishes') }} <textarea v-model="form.wishes" /></label>
        <div class="inline"><button class="p" :disabled="busy">{{ t('save') }}</button><button v-if="editing" type="button" :disabled="busy" @click="edit()">{{ t('cancel') }}</button></div>
      </form>
    </div>
  </div>
</template>
