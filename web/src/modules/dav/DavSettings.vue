<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { api } from '../../api.js';
import { lang, t } from '../../i18n.js';
import Picker from '../../Picker.vue';
import SettingsPage from '../../SettingsPage.vue';

const state = ref(null);
const form = reactive({ url: '', username: '', password: '', card_url: '', card_username: '', card_password: '' });
const calendars = ref(null), books = ref(null);
const busy = ref(false), error = ref(''), message = ref('');
const formatRun = (iso) => new Date(iso).toLocaleString(lang.value === 'de' ? 'de-DE' : 'en-GB', { dateStyle: 'short', timeStyle: 'short' });
// 'HTTP 500' has no translation and is shown as it is
const text = (code) => (code.startsWith('HTTP ') || t(code) !== code ? t(code) : t('davFailed'));

async function action(fn) {
  if (busy.value) return;
  busy.value = true;
  error.value = message.value = '';
  try { await fn(); }
  catch (e) { error.value = e.text; }
  finally { busy.value = false; }
}
function apply(next) {
  state.value = next;
  Object.assign(form, { url: next.url, username: next.username, password: '', card_url: next.card_url, card_username: next.card_username, card_password: '' });
}
const put = async (body) => apply(await api('/dav/settings', { method: 'PUT', body }));
onMounted(() => action(async () => apply(await api('/dav/settings'))));

const connectCalendar = () => action(async () => {
  calendars.value = null;
  await put({ url: form.url, username: form.username, ...(form.password && { password: form.password }) });
  calendars.value = await api('/dav/connect', { method: 'POST', body: { kind: 'caldav' } });
});
const connectBook = () => action(async () => {
  books.value = null;
  await put({ card_url: form.card_url, card_username: form.card_username, ...(form.card_password && { card_password: form.card_password }) });
  books.value = await api('/dav/connect', { method: 'POST', body: { kind: 'carddav' } });
});

const option = (c, sub = '') => ({ value: c.url, label: c.name, sub });
const eventOptions = computed(() => calendars.value?.filter((c) => c.events).map((c) => option(c)) ?? []);
const taskOptions = computed(() => calendars.value?.map((c) => option(c, c.todos ? '' : t('davNoTodo'))) ?? []);
const bookOptions = computed(() => books.value?.map((c) => option(c)) ?? []);
const choose = (body) => action(() => put(body));
const chooseTask = (url) => choose({ task_url: url, task_vtodo: calendars.value.find((c) => c.url === url).todos });
const toggle = (flag, event) => choose({ [flag]: event.target.checked });
// what is chosen, while the list has not been fetched
const chosen = (url) => (url ? decodeURIComponent(url.replace(/\/$/, '').split('/').pop()) : t('davNothing'));

const send = () => action(async () => {
  apply(await api('/dav/sync', { method: 'POST' }));
  if (!state.value.last_error) message.value = t('davSent');
});
const ready = computed(() => state.value?.has_password && (state.value.event_url || state.value.task_url || state.value.book_url));
</script>

<template>
  <SettingsPage :title="t('set_davSettings')" :lead="t('davHint')">
  <p v-if="error" role="alert">{{ error }}</p>
  <p v-if="message" role="status">{{ message }}</p>
  <p v-if="!state && !error" class="mut" role="status">{{ t('loading') }}</p>
  <div v-if="state" class="row">
    <section class="card">
      <h3>{{ t('calendar') }} (CalDAV)</h3>
      <form @submit.prevent="connectCalendar">
        <label>{{ t('davUrl') }} <input v-model.trim="form.url" type="url" required maxlength="2048" placeholder="https://nas.example.org:5001/caldav/erika/" /></label>
        <label>{{ t('davUser') }} <input v-model.trim="form.username" required maxlength="200" autocomplete="off" /></label>
        <label>{{ t('passwordOnly') }} <span v-if="state.has_password" class="tag">{{ t('saved') }}</span>
          <input v-model="form.password" type="password" maxlength="500" autocomplete="new-password" :required="!state.has_password" :placeholder="state.has_password ? t('davPasswordKeep') : ''" /></label>
        <button class="p" :disabled="busy">{{ t('davConnect') }}</button>
      </form>
      <template v-if="calendars">
        <p v-if="!calendars.length" class="mut">{{ t('davNoCalendars') }}</p>
        <template v-else>
          <Picker :model-value="state.event_url" :label="t('davEventCalendar')" :options="eventOptions" :disabled="busy" @change="(url) => choose({ event_url: url })" />
          <Picker :model-value="state.task_url" :label="t('davTaskCalendar')" :options="taskOptions" :disabled="busy" @change="chooseTask" />
        </template>
      </template>
      <p v-else-if="state.has_password" class="mut">{{ t('davEventCalendar') }}: <b>{{ chosen(state.event_url) }}</b><br />{{ t('davTaskCalendar') }}: <b>{{ chosen(state.task_url) }}</b></p>
      <label v-for="flag in ['send_events', 'send_tasks', 'send_followups']" :key="flag" class="check">
        <input type="checkbox" :checked="state[flag]" :disabled="busy" @change="toggle(flag, $event)" /> {{ t(`dav_${flag}`) }}</label>
      <p class="mut">{{ t('davAlarms') }}</p>
    </section>
    <section class="card">
      <h3>{{ t('contacts') }} (CardDAV)</h3>
      <p class="mut">{{ t('davBookHint') }}</p>
      <form @submit.prevent="connectBook">
        <label>{{ t('davCardUrl') }} <input v-model.trim="form.card_url" type="url" maxlength="2048" :required="!state.card_default" :placeholder="state.card_default" /></label>
        <details class="adv" :open="Boolean(state.card_username || state.has_card_password)">
          <summary>{{ t('davOtherLogin') }}</summary>
          <label>{{ t('davUser') }} <input v-model.trim="form.card_username" maxlength="200" autocomplete="off" :placeholder="state.username" /></label>
          <label>{{ t('passwordOnly') }} <span v-if="state.has_card_password" class="tag">{{ t('saved') }}</span>
            <input v-model="form.card_password" type="password" maxlength="500" autocomplete="new-password" /></label>
        </details>
        <button class="p" :disabled="busy || !state.has_password">{{ t('davConnect') }}</button>
      </form>
      <template v-if="books">
        <p v-if="!books.length" class="mut">{{ t('davNoBooks') }}</p>
        <Picker v-else :model-value="state.book_url" :label="t('davBook')" :options="bookOptions" :disabled="busy" @change="(url) => choose({ book_url: url })" />
      </template>
      <p v-else-if="state.has_password" class="mut">{{ t('davBook') }}: <b>{{ chosen(state.book_url) }}</b></p>
      <label class="check"><input type="checkbox" :checked="state.send_contacts" :disabled="busy" @change="toggle('send_contacts', $event)" /> {{ t('dav_send_contacts') }}</label>
    </section>
  </div>
  <template v-if="state">
    <p><button type="button" :disabled="busy || !ready" @click="send">{{ t('davSendNow') }}</button></p>
    <p v-if="state.last_sync_at" class="mut">{{ t('davLastSync') }} {{ formatRun(state.last_sync_at) }}</p>
    <p v-if="state.last_error" role="alert">{{ text(state.last_error) }}</p>
  </template>
  </SettingsPage>
</template>
