<script setup>
import { onMounted, ref } from 'vue';
import { api } from '../../api.js';
import { t } from '../../i18n.js';
import Picker from '../../Picker.vue';
import ListState from '../../ListState.vue';
import Segmented from '../../Segmented.vue';
import Suggestions from '../scout/Suggestions.vue';

const props = defineProps({ scoutEnabled: Boolean });
const mode = ref('targets'); // or the scout's suggestions

const status = ref('new');
const targets = ref(null);
const error = ref('');
const busy = ref(false);
const form = ref({ name: '', website: '', reason: '' });
const tabs = ['new', 'researching', 'ready', 'applied', 'dropped'];
async function run(action, tab = status.value) {
  if (busy.value) return;
  busy.value = true; error.value = '';
  try {
    if (action) await action();
    targets.value = await api(`/initiativ/targets?status=${tab}`);
    status.value = tab;
  } catch (e) { error.value = e.text; }
  finally { busy.value = false; }
}
onMounted(() => run());
function patch(target, body, tab = status.value) {
  return run(() => api(`/initiativ/targets/${target.id}`, { method: 'PATCH', body }), tab);
}
function create() {
  return run(async () => { await api('/initiativ/targets', { method: 'POST', body: form.value }); form.value = { name: '', website: '', reason: '' }; }, 'new');
}
function safeLink(value) {
  try { const url = new URL(value); if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) return url.href; } catch { /* No usable link. */ }
}
</script>

<template>
  <div>
    <h1>{{ t('targets') }}</h1>
    <Segmented v-if="props.scoutEnabled" v-model="mode" :label="t('targets')" bare :options="[{ value: 'targets', label: t('targets') }, { value: 'scout', label: t('scoutSuggestions') }]" />
    <Suggestions v-if="mode === 'scout'" />
    <template v-else>
    <form class="card" @submit.prevent="create">
      <h3>{{ t('initiativManual') }}</h3>
      <label>{{ t('initiativCompany') }} <input v-model.trim="form.name" required maxlength="500" /></label>
      <label>{{ t('initiativWebsite') }} <input v-model.trim="form.website" maxlength="20000" /></label>
      <label>{{ t('initiativReason') }} <textarea v-model="form.reason" maxlength="20000" /></label>
      <button :disabled="busy">{{ t('initiativCreate') }}</button>
    </form>
    <nav class="tabs" :aria-label="t('targets')">
      <button v-for="tab in tabs" :key="tab" :class="{ on: status === tab }" :aria-pressed="status === tab" :disabled="busy" @click="run(null, tab)">{{ t(`initiativ_${tab}`) }}</button>
    </nav>
    <p v-if="error" role="alert">{{ error }}</p>
    <ListState :list="targets" :text="t('noTargets')" :failed="!!error"><a class="btn" href="#/scout">{{ t('scout') }}</a></ListState>
    <article v-for="target in targets" :key="target.id" class="card">
      <h3>{{ target.company_name }}</h3>
      <p v-if="safeLink(target.website)"><a :href="safeLink(target.website)" target="_blank" rel="noopener noreferrer">{{ target.website }}</a></p>
      <p v-if="target.reason">{{ target.reason }}</p>
      <ul v-if="target.occasions.length"><li v-for="(occasion, i) in target.occasions" :key="i">{{ occasion.text }} <a v-if="safeLink(occasion.url)" :href="safeLink(occasion.url)" target="_blank" rel="noopener noreferrer">{{ t('source') }}</a></li></ul>
      <Picker :model-value="target.contact_id || ''" :label="t('initiativContact')" :disabled="busy || !!target.application_id"
        :options="[{ value: '', label: t('initiativNoContact') }, ...target.contacts.map((c) => ({ value: c.id, label: c.name, sub: c.role }))]"
        @change="patch(target, { contact_id: $event || null, notes: target.notes })" />
      <form v-if="!target.application_id" @submit.prevent="patch(target, { notes: target.notes })">
        <label>{{ t('notes') }} <textarea v-model="target.notes" maxlength="20000" /></label>
        <button :disabled="busy">{{ t('save') }}</button>
      </form>
      <p v-else-if="target.notes">{{ target.notes }}</p>
      <div class="inline">
        <a v-if="target.application_id" class="btn" :href="`#/application/${target.application_id}`">{{ t('radarApplication') }}</a>
        <template v-else>
          <button v-if="target.status !== 'ready'" :disabled="busy" @click="patch(target, { status: 'ready', notes: target.notes }, 'ready')">{{ t('initiativReady') }}</button>
          <button v-if="target.status !== 'dropped'" :disabled="busy" @click="patch(target, { status: 'dropped', notes: target.notes }, 'dropped')">{{ t('initiativDrop') }}</button>
          <button class="p" :disabled="busy" @click="run(async () => { await api(`/initiativ/targets/${target.id}`, { method: 'PATCH', body: { notes: target.notes } }); await api(`/initiativ/targets/${target.id}/apply`, { method: 'POST' }); }, 'applied')">{{ t('initiativApply') }}</button>
        </template>
      </div>
    </article>
    </template>
  </div>
</template>
<style scoped>
article, form.card { margin-bottom: 12px; min-width: 0; overflow-wrap: anywhere; }
p { margin: 0 0 8px; }
</style>
