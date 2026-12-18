<script setup>
import { onMounted, ref } from 'vue';
import { api } from '../../api.js';
import { t } from '../../i18n.js';
import Picker from '../../Picker.vue';

const fields = ['osm_tags', 'keywords', 'excluded'];
const empty = () => ({ name: '', active: true, place: '', radius_km: 25, osm_tags: '', keywords: '', size: '', excluded: '', per_week: 10 });
const form = ref(empty());
const editing = ref(null);
const profiles = ref([]);
const importId = ref('');
const list = ref('');
const busy = ref(false);
const error = ref('');
const message = ref('');
const path = '/scout/profiles';

async function load() {
  profiles.value = await api(path);
  if (!profiles.value.some((p) => p.id === importId.value)) importId.value = profiles.value[0]?.id ?? '';
}

async function action(fn) {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  message.value = '';
  try { await fn(); }
  catch (e) { error.value = e.text; }
  finally { busy.value = false; }
}
onMounted(() => action(load));

function edit(profile) {
  editing.value = profile?.id ?? null;
  form.value = empty();
  if (!profile) return;
  for (const key of Object.keys(form.value)) {
    form.value[key] = fields.includes(key) ? profile[key].join(', ') : profile[key] ?? form.value[key];
  }
}

function save() {
  return action(async () => {
    const id = editing.value;
    const body = { ...form.value };
    for (const key of fields) body[key] = body[key].split(',').map((item) => item.trim()).filter(Boolean);
    const saved = await api(id ? `${path}/${id}` : path, { method: id ? 'PATCH' : 'POST', body });
    edit();
    await load();
    importId.value = saved.id;
    message.value = t('saved');
  });
}

function remove(profile) {
  if (!confirm(t('scoutRemoveConfirm'))) return;
  return action(async () => {
    await api(`${path}/${profile.id}`, { method: 'DELETE' });
    if (editing.value === profile.id) edit();
    await load();
  });
}

function importList() {
  return action(async () => {
    const { imported } = await api(`${path}/${importId.value}/import`, {
      method: 'POST', body: list.value, type: 'text/plain',
    });
    list.value = '';
    message.value = t('scoutImported').replace('{count}', imported);
  });
}
</script>

<template>
  <div>
    <h1>{{ t('scoutProfiles') }}</h1>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-if="message" role="status">{{ message }}</p>
    <div class="row grid">
      <section v-if="profiles.length" class="card">
        <article v-for="profile in profiles" :key="profile.id" class="new">
          <b>{{ profile.name }}</b> <span class="mut">{{ t(profile.active ? 'radarActive' : 'radarInactive') }}</span>
          <div class="mut">{{ profile.place }} · {{ profile.radius_km }} km</div>
          <div class="inline">
            <button :disabled="busy" @click="edit(profile)">{{ t('edit') }}</button>
            <button :disabled="busy" @click="remove(profile)">{{ t('remove') }}</button>
          </div>
        </article>
      </section>
      <form class="card" @submit.prevent="save">
        <h3>{{ t(editing ? 'scoutEditProfile' : 'scoutNewProfile') }}</h3>
        <label>{{ t('name') }} <input v-model.trim="form.name" required maxlength="500" /></label>
        <label>{{ t('scoutPlace') }} <input v-model.trim="form.place" required maxlength="500" /></label>
        <label>{{ t('radarRadius') }} <input v-model.number="form.radius_km" type="number" min="0.001" max="200" step="any" required /></label>
        <details class="adv">
          <summary>{{ t('advanced') }}</summary>
          <label>{{ t('scoutOsmTags') }}
            <input v-model="form.osm_tags" aria-describedby="scout-osm-help" :placeholder="t('radarComma')" />
          </label>
          <small id="scout-osm-help" class="mut">{{ t('scoutOsmHelp') }}</small>
        </details>
        <label>{{ t('radarField_keywords') }} <input v-model="form.keywords" :placeholder="t('radarComma')" /></label>
        <label>{{ t('scoutSize') }} <input v-model.trim="form.size" maxlength="500" /></label>
        <label>{{ t('scoutExcluded') }} <input v-model="form.excluded" :placeholder="t('radarComma')" /></label>
        <label>{{ t('scoutPerWeek') }} <input v-model.number="form.per_week" type="number" min="1" max="50" required /></label>
        <label><input v-model="form.active" type="checkbox" /> {{ t('scoutAutomatic') }}</label>
        <div class="inline">
          <button class="p" :disabled="busy">{{ t('save') }}</button>
          <button v-if="editing" type="button" :disabled="busy" @click="edit()">{{ t('cancel') }}</button>
        </div>
      </form>
    </div>
    <form v-if="profiles.length" class="card import" @submit.prevent="importList">
      <h3>{{ t('scoutImport') }}</h3>
      <Picker v-model="importId" :label="t('scoutProfile')" :options="profiles.map((p) => ({ value: p.id, label: p.name, sub: p.place }))" />
      <label>{{ t('scoutList') }}
        <textarea v-model="list" aria-describedby="scout-list-help" rows="4" maxlength="60000" required />
      </label>
      <small id="scout-list-help" class="mut">{{ t('scoutListHelp') }}</small>
      <button :disabled="busy || !list.trim()">{{ t('scoutImport') }}</button>
    </form>
  </div>
</template>

<style scoped>
.card { min-width: min(250px, 100%); overflow-wrap: anywhere; }
small { display: block; margin-bottom: 8px; }
.import { margin-top: 12px; }
</style>
