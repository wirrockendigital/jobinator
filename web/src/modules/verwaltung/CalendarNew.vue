<script setup>
// "Termin eintragen": which application, what kind, when, and optionally where and a note. Nachfassen sets the application's follow-up date.
import { reactive, ref, computed } from 'vue';
import { api } from '../../api.js';
import { t } from '../../i18n.js';
import PaneForm from '../../PaneForm.vue';
import Segmented from '../../Segmented.vue';

defineOptions({ inheritAttrs: false });
const props = defineProps({ day: { type: String, default: '' }, time: { type: String, default: '' }, applications: { type: Array, required: true }, onSaved: { type: Function, required: true } });
const emit = defineEmits(['close']);
const KINDS = ['appointment', 'task', 'followup', 'deadline'];
const form = reactive({ application: '', kind: 'appointment', day: props.day, time: props.time, place: '', notes: '' });
const errors = reactive({ application: false, day: false });
const busy = ref(false), error = ref('');
const plain = computed(() => form.kind !== 'followup'); // a follow-up is only a date

async function save() {
  errors.application = !form.application;
  errors.day = !form.day;
  if (errors.application || errors.day) return;
  busy.value = true;
  error.value = '';
  try {
    if (form.kind === 'followup') await api(`/applications/${form.application}`, { method: 'PATCH', body: { follow_up_at: form.day } });
    else {
      await api('/tasks', { method: 'POST', body: {
        title: props.applications.find((a) => a.id === form.application).name, kind: form.kind, application_id: form.application,
        due_at: form.time ? `${form.day}T${form.time}` : form.day, ...(form.place.trim() && { location: form.place.trim() }), ...(form.notes.trim() && { notes: form.notes.trim() }),
      } });
    }
    await props.onSaved();
    emit('close');
  } catch (e) { error.value = e.text; }
  busy.value = false;
}
</script>

<template>
  <PaneForm novalidate :busy="busy" :error="error" @save="save" @close="emit('close')">
    <p class="mut">{{ t('bw_newEventSub') }}</p>
    <div class="field">
      <label for="cn-app">{{ t('bw_application') }}</label>
      <select id="cn-app" v-model="form.application" :aria-invalid="errors.application || undefined" aria-describedby="cn-app-e" @change="errors.application = false">
        <option value="">{{ t('bw_pickApp') }}</option>
        <option v-for="a in applications" :key="a.id" :value="a.id">{{ a.name }}{{ a.job ? ` · ${a.job}` : '' }}</option>
      </select>
      <p v-if="errors.application" id="cn-app-e" class="errm">⚠ {{ t('bw_errApp') }}</p>
    </div>
    <Segmented v-model="form.kind" :label="t('bw_kind')" :options="KINDS.map((value) => ({ value, label: t(`bw_k_${value}`) }))" />
    <div class="field">
      <label for="cn-day">{{ t('date') }}</label>
      <input id="cn-day" v-model="form.day" type="date" class="w-s" :aria-invalid="errors.day || undefined" aria-describedby="cn-day-e" @input="errors.day = false" />
      <p v-if="errors.day" id="cn-day-e" class="errm">⚠ {{ t('bw_errDate') }}</p>
    </div>
    <template v-if="plain">
      <div class="field"><label for="cn-time">{{ t('bw_time') }} <span class="mut">{{ t('set_optional') }}</span></label><input id="cn-time" v-model="form.time" type="time" class="w-xs" /></div>
      <div class="field"><label for="cn-place">{{ t('bw_place') }} <span class="mut">{{ t('set_optional') }}</span></label><input id="cn-place" v-model="form.place" maxlength="500" /></div>
      <div class="field"><label for="cn-notes">{{ t('note') }} <span class="mut">{{ t('set_optional') }}</span></label><textarea id="cn-notes" v-model="form.notes" rows="3"></textarea></div>
    </template>
  </PaneForm>
</template>
