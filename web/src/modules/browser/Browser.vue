<script setup>
import { reactive, ref } from 'vue';
import { api } from '../../api.js';
import { t } from '../../i18n.js';
import { bookmarklet } from './bookmarklet.js';
import Segmented from '../../Segmented.vue';

const link = bookmarklet(location.origin);

const url = ref('');
const capture = ref(null);
const form = reactive({ title: '', company_name: '', location: '', remote: '', description: '' });
const busy = ref(false);
const error = ref('');
const message = ref('');
async function open() {
  busy.value = true; error.value = ''; message.value = ''; capture.value = null;
  try {
    capture.value = await api('/browser/open', { method: 'POST', body: { url: url.value } });
    Object.assign(form, capture.value.suggestion);
  } catch (e) { error.value = t(e.message === 'public_url_required' ? 'browserPublicOnly' : 'browserUnavailable'); }
  finally { busy.value = false; }
}
async function take() {
  busy.value = true; error.value = ''; message.value = '';
  try {
    await api('/browser/take', { method: 'POST', body: { capture_id: capture.value.capture_id, ...form } });
    message.value = t('browserTaken');
  } catch (e) { error.value = t(e.message === 'radar_disabled' ? 'browserRadarDisabled' : 'browserTakeFailed'); }
  finally { busy.value = false; }
}
</script>

<template>
  <div>
    <h1>{{ t('browser') }}</h1>
    <section class="card">
      <form class="inline" @submit.prevent="open">
        <label>{{ t('browserAddress') }} <input v-model="url" type="url" required placeholder="https://example.org" :disabled="busy" /></label>
        <button class="p" :disabled="busy">{{ t('browserOpen') }}</button>
      </form>
      <p v-if="error" role="alert">{{ error }}</p>
      <p v-if="message" role="status">{{ message }}</p>
      <template v-if="capture">
        <h2>{{ capture.title }}</h2>
        <img :src="capture.screenshot" :alt="t('browserScreenshot')" />
        <details><summary>{{ t('browserText') }}</summary><p class="body">{{ capture.text }}</p></details>
        <form @submit.prevent="take">
          <label>{{ t('browserTitle') }} <input v-model="form.title" required maxlength="500" /></label>
          <label>{{ t('browserCompany') }} <input v-model="form.company_name" maxlength="500" /></label>
          <label>{{ t('browserLocation') }} <input v-model="form.location" maxlength="500" /></label>
          <Segmented v-model="form.remote" :label="t('browserRemote')" :options="[{ value: '', label: t('browserUnspecified') }, { value: 'onsite', label: t('browserOnsite') }, { value: 'hybrid', label: 'Hybrid' }, { value: 'remote', label: 'Remote' }]" />
          <label>{{ t('browserDescription') }} <textarea v-model="form.description" maxlength="30000" rows="8" /></label>
          <button class="p" :disabled="busy">{{ t('browserTake') }}</button>
        </form>
      </template>
    </section>
    <section class="card">
      <h3>{{ t('bookmarkSection') }}</h3>
      <p>{{ t('bookmarkDrag') }}</p>
      <!-- to be dragged: a click here would be blocked by the app's own content policy -->
      <p><a class="btn" :href="link" draggable="true" @click.prevent>→ Jobinator</a></p>
      <p>{{ t('bookmarkBrowsers') }}</p>
      <details class="adv">
        <summary>{{ t('bookmarkPhone') }}</summary>
        <p>{{ t('bookmarkIos') }}</p>
        <label>{{ t('bookmarkCode') }} <textarea readonly rows="3" :value="link" @focus="$event.target.select()" /></label>
      </details>
      <p class="mut">{{ t('bookmarkLogin') }}</p>
    </section>
  </div>
</template>

<style scoped>
.card + .card { margin-top: 12px; }
img { display: block; max-width: 100%; max-height: 700px; object-fit: contain; object-position: top left; border: 1px solid var(--line); }
.body { white-space: pre-wrap; overflow-wrap: anywhere; }
form:not(.inline) label { display: block; margin: .75rem 0; }
form:not(.inline) input, textarea, select { display: block; width: 100%; }
summary { cursor: pointer; margin-top: 1rem; }
</style>
