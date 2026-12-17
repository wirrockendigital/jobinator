<script setup>
import { onMounted, reactive, ref } from 'vue';
import { api } from '../../api.js';
import { lang, t } from '../../i18n.js';

const props = defineProps({ applicationId: String });

const form = reactive({ target_url: '', label: '' });
const links = ref([]);
const visits = reactive({});
const busy = ref(false), error = ref(''), message = ref('');
const formatTime = (iso) => new Date(iso).toLocaleString(lang.value === 'de' ? 'de-DE' : 'en-GB', { dateStyle: 'short', timeStyle: 'short' });
// 'HTTP 401' has no translation and is shown as it is
const text = (code) => (t(code) === code && !code.startsWith('HTTP ') ? t('linkFailed') : t(code));

async function action(fn) {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  message.value = '';
  try { await fn(); }
  catch (e) { error.value = text(e.message); }
  finally { busy.value = false; }
}
const load = async () => { links.value = await api(`/links/links?application_id=${props.applicationId}`); };
onMounted(() => action(load));

const create = () => action(async () => {
  await api('/links/links', { method: 'POST', body: { ...form, application_id: props.applicationId } });
  Object.assign(form, { target_url: '', label: '' });
  await load();
});
const copy = (link) => action(async () => {
  // no clipboard without https or localhost
  if (!navigator.clipboard) throw new Error('linkCopyFailed');
  await navigator.clipboard.writeText(link.short_url);
  message.value = t('linkCopied');
});
function open(event, link) {
  if (!event.target.open) return;
  return api(`/links/links/${link.id}/visits`).then((rows) => { visits[link.id] = rows; }).catch((e) => { error.value = text(e.message); });
}
function remove(link) {
  if (!confirm(t('linkRemoveConfirm'))) return;
  return action(async () => {
    await api(`/links/links/${link.id}`, { method: 'DELETE' });
    await load();
  });
}
</script>

<template>
  <section class="card">
    <h3>{{ t('links') }}</h3>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-if="message" role="status">{{ message }}</p>
    <form class="inline" @submit.prevent="create">
      <label>{{ t('linkTarget') }} <input v-model.trim="form.target_url" type="url" required maxlength="4096" /></label>
      <label>{{ t('linkLabel') }} <input v-model.trim="form.label" maxlength="200" /></label>
      <button class="p" :disabled="busy">{{ t('linkCreate') }}</button>
    </form>
    <p class="mut"><small>{{ t('linkHint') }}</small></p>
    <p v-if="!links.length" class="mut">{{ t('empty') }}</p>
    <article v-for="link in links" :key="link.id" class="link-entry">
      <b v-if="link.label">{{ link.label }}</b>
      <div class="inline">
        <code>{{ link.short_url }}</code>
        <button :disabled="busy" :aria-label="`${t('linkCopy')}: ${link.short_url}`" @click="copy(link)">{{ t('linkCopy') }}</button>
        <button :disabled="busy" :aria-label="`${t('remove')}: ${link.short_url}`" @click="remove(link)">{{ t('remove') }}</button>
      </div>
      <div class="mut">{{ link.target_url }}</div>
      <details @toggle="open($event, link)">
        <summary>{{ t('linkClicks') }}: {{ link.visits }}<template v-if="link.last_visit_at"> · {{ t('linkLastClick') }} {{ formatTime(link.last_visit_at) }}</template></summary>
        <p v-if="visits[link.id] && !visits[link.id].length" class="mut">{{ t('empty') }}</p>
        <div v-for="visit in visits[link.id]" :key="visit.id" class="li">
          <span>{{ [visit.place, visit.browser, visit.device].filter(Boolean).join(' · ') || '–' }}</span><span class="mut">{{ formatTime(visit.at) }}</span>
        </div>
      </details>
    </article>
  </section>
</template>

<style scoped>
.link-entry { border-top: 1px solid var(--line); padding-top: 8px; margin-bottom: 8px; overflow-wrap: anywhere }
</style>
