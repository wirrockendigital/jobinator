<script setup>
// Connect the calendar (kind caldav) or the address book (carddav): address and sign-in, then pick what to write to.
import { computed, reactive, ref } from 'vue';
import { api } from '../../api.js';
import { t } from '../../i18n.js';
import PaneForm from '../../PaneForm.vue';
import Picker from '../../Picker.vue';

defineOptions({ inheritAttrs: false });
const props = defineProps({ kind: { type: String, required: true }, state: { type: Object, required: true }, onSaved: { type: Function, required: true } });
const emit = defineEmits(['close']);
const cal = props.kind === 'caldav';
const s = ref(props.state);
const form = reactive(cal ? { url: s.value.url, username: s.value.username, password: '' } : { card_url: s.value.card_url, card_username: s.value.card_username, card_password: '' });
const found = ref(null); // calendars or address books on the server, after connecting
const busy = ref(false), error = ref('');

async function put(body) {
  s.value = await api('/dav/settings', { method: 'PUT', body });
  await props.onSaved();
}
async function run(fn) {
  busy.value = true;
  error.value = '';
  try { await fn(); } catch (e) { error.value = e.text; }
  busy.value = false;
}
const connect = () => run(async () => {
  if (found.value) return emit('close'); // second step: chosen, done
  const pw = cal ? 'password' : 'card_password';
  await put({ ...form, [pw]: form[pw] || undefined });
  found.value = await api('/dav/connect', { method: 'POST', body: { kind: props.kind } });
});
const option = (c, sub = '') => ({ value: c.url, label: c.name, sub });
const eventOptions = computed(() => found.value?.filter((c) => c.events).map((c) => option(c)) ?? []);
const taskOptions = computed(() => found.value?.map((c) => option(c, c.todos ? '' : t('davNoTodo'))) ?? []);
const choose = (body) => run(() => put(body));
</script>

<template>
  <PaneForm :ok="found ? t('set_done') : t('davConnect')" :busy="busy" :error="error" @save="connect" @close="emit('close')">
    <template v-if="!found && cal">
      <div class="field"><label for="dav-url">{{ t('set_davUrl') }}</label><small class="mut">{{ t('set_davUrlHint') }}</small>
        <input id="dav-url" v-model.trim="form.url" type="url" required maxlength="2048" placeholder="https://nas.example.org:5001/caldav/erika/" /></div>
      <div class="field"><label for="dav-user">{{ t('davUser') }}</label><input id="dav-user" v-model.trim="form.username" class="w-mid" required maxlength="200" autocomplete="off" /></div>
      <div class="field"><label for="dav-pw">{{ t('passwordOnly') }}</label><small v-if="s.has_password" class="mut">{{ t('davPasswordKeep') }}</small>
        <input id="dav-pw" v-model="form.password" type="password" class="w-mid" maxlength="500" autocomplete="new-password" :required="!s.has_password" /></div>
    </template>
    <template v-else-if="!found">
      <p class="mut">{{ t('davBookHint') }}</p>
      <div class="field"><label for="card-url">{{ t('set_cardUrl') }} <span v-if="s.card_default" class="mut">{{ t('set_optional') }}</span></label><small v-if="s.card_default" class="mut">{{ t('set_cardUrlHint') }}</small>
        <input id="card-url" v-model.trim="form.card_url" type="url" maxlength="2048" :required="!s.card_default" :placeholder="s.card_default" /></div>
      <details class="adv" :open="Boolean(s.card_username || s.has_card_password)">
        <summary>{{ t('davOtherLogin') }}</summary>
        <div class="field"><label for="card-user">{{ t('davUser') }}</label><input id="card-user" v-model.trim="form.card_username" class="w-mid" maxlength="200" autocomplete="off" :placeholder="s.username" /></div>
        <div class="field"><label for="card-pw">{{ t('passwordOnly') }}</label><small v-if="s.has_card_password" class="mut">{{ t('davPasswordKeep') }}</small>
          <input id="card-pw" v-model="form.card_password" type="password" class="w-mid" maxlength="500" autocomplete="new-password" /></div>
      </details>
    </template>
    <template v-else>
      <p class="okt">● {{ t('set_connected') }}</p>
      <p v-if="!found.length" class="mut">{{ t(cal ? 'davNoCalendars' : 'davNoBooks') }}</p>
      <template v-else-if="cal">
        <Picker :model-value="s.event_url" :label="t('davEventCalendar')" :options="eventOptions" :disabled="busy" @change="(url) => choose({ event_url: url })" />
        <Picker :model-value="s.task_url" :label="t('davTaskCalendar')" :options="taskOptions" :disabled="busy" @change="(url) => choose({ task_url: url, task_vtodo: found.find((c) => c.url === url).todos })" />
      </template>
      <Picker v-else :model-value="s.book_url" :label="t('davBook')" :options="found.map((c) => option(c))" :disabled="busy" @change="(url) => choose({ book_url: url })" />
    </template>
  </PaneForm>
</template>
