<script setup>
import { onMounted, reactive, ref, useTemplateRef } from 'vue';
import { api } from '../../api.js';
import { lang, t } from '../../i18n.js';
import ListState from '../../ListState.vue';
import SettingsPage from '../../SettingsPage.vue';

defineOptions({ inheritAttrs: false });

const EVENTS = ['application.created', 'application.status', 'appointment.saved', 'job.found', 'link.clicked'];
const empty = () => ({ name: '', url: '', events: [] });
const form = reactive(empty());
const hooks = ref(null);
const nameField = useTemplateRef('nameField');
const secret = ref(''), busy = ref(false), error = ref(''), message = ref('');
const secretField = useTemplateRef('secretField');
const formatRun = (iso) => new Date(iso).toLocaleString(lang.value === 'de' ? 'de-DE' : 'en-GB', { dateStyle: 'short', timeStyle: 'short' });

const load = async () => { hooks.value = await api('/automation/hooks'); };
async function action(fn) {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  message.value = '';
  try { await fn(); await load(); }
  catch (e) { error.value = e.text; }
  finally { busy.value = false; }
}
onMounted(() => action(() => {}));

const add = () => action(async () => {
  secret.value = (await api('/automation/hooks', { method: 'POST', body: { ...form } })).secret;
  Object.assign(form, empty());
});
// select + execCommand also works over plain http in the home network, where navigator.clipboard is missing
function copy() {
  secretField.value.select();
  if (document.execCommand('copy')) message.value = t('hookCopied');
}
const test = (hook) => action(async () => {
  const result = await api(`/automation/hooks/${hook.id}/test`, { method: 'POST' });
  if (result.ok) message.value = `${t('hookTestOk')} (HTTP ${result.status})`;
  else error.value = `${t('hookTestFailed')} ${result.error}`;
});
const toggle = (hook) => action(() => api(`/automation/hooks/${hook.id}`, { method: 'PATCH', body: { active: !hook.active } }));
function remove(hook) {
  if (!confirm(t('hookRemoveConfirm'))) return;
  return action(async () => {
    await api(`/automation/hooks/${hook.id}`, { method: 'DELETE' });
    secret.value = '';
  });
}
</script>

<template>
  <SettingsPage :title="t('set_automation')" :lead="t('hookHint')">
  <p v-if="error" role="alert">{{ error }}</p>
  <p role="status">{{ message }}</p>
  <div class="row grid">
    <form class="card" @submit.prevent="add">
      <h3>{{ t('hookNew') }}</h3>
      <label>{{ t('hookName') }} <input ref="nameField" v-model.trim="form.name" required maxlength="200" /></label>
      <label>{{ t('hookUrl') }} <input v-model.trim="form.url" type="url" required maxlength="2000" placeholder="https://n8n.example.org/webhook/jobinator" /></label>
      <fieldset>
        <legend>{{ t('hookEvents') }}</legend>
        <label v-for="name in EVENTS" :key="name" class="check"><input v-model="form.events" type="checkbox" :value="name" /> {{ t(name) }}</label>
      </fieldset>
      <button class="p" :disabled="busy || !form.events.length">{{ t('create') }}</button>
      <div v-if="secret">
        <label>{{ t('hookSecret') }} <input ref="secretField" :value="secret" readonly @focus="$event.target.select()" /></label>
        <p>{{ t('hookSecretOnce') }}</p>
        <button type="button" @click="copy">{{ t('hookCopy') }}</button>
      </div>
    </form>
    <section class="card">
      <h3>{{ t('hookList') }}</h3>
      <ListState :list="hooks" :text="t('noHooks')" :failed="!!error"><button @click="nameField.focus()">{{ t('hookNew') }}</button></ListState>
      <article v-for="hook in hooks" :key="hook.id" class="hook">
        <b>{{ hook.name }}</b> <span class="tag">{{ t(hook.active ? 'sourceActive' : 'sourceInactive') }}</span>
        <div class="mut">{{ hook.url }}</div>
        <div class="mut">{{ hook.events.map(t).join(' · ') }}</div>
        <div v-if="hook.last_sent_at" class="mut">{{ t('hookLastSent') }} {{ formatRun(hook.last_sent_at) }}</div>
        <p v-if="hook.last_error" role="alert">{{ t('hookError') }} {{ hook.last_error }}</p>
        <div class="inline">
          <button :disabled="busy" @click="test(hook)">{{ t('hookTest') }}</button>
          <button :disabled="busy" @click="toggle(hook)">{{ t(hook.active ? 'sourceDisable' : 'sourceEnable') }}</button>
          <button :disabled="busy" @click="remove(hook)">{{ t('remove') }}</button>
        </div>
      </article>
    </section>
  </div>
  </SettingsPage>
</template>

<style scoped>
.hook { border-top: 1px solid var(--line); padding: 8px 0; overflow-wrap: anywhere }
fieldset { border: 0; padding: 0; margin: 0 0 8px }
</style>
