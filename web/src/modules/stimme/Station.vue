<script setup>
// One station of the CV, open for editing: the fields save by themselves; the certificate has its own actions (upload, AI reading, request, "not obtainable").
import { ref, reactive, computed, watch, useId } from 'vue';
import { api } from '../../api.js';
import { me } from './me.js';
import { autosave, cancel } from './autosave.js';
import { t } from '../../i18n.js';
import { certLabel } from './certLabel.js';
import Field from './Field.vue';

const props = defineProps({ station: { type: Object, required: true } }); // id: null = a new one, not saved yet
const emit = defineEmits(['created', 'gone']);
const KINDS = ['job', 'apprenticeship', 'study', 'training', 'self_employed', 'volunteer', 'break', 'other'];
const CERT = ['', 'present', 'requested', 'missing', 'unobtainable', 'not_needed'];
const TEXTS = ['description', 'tasks', 'achievements', 'skills'];
const FIELDS = ['kind', 'start', 'end', 'company', 'role', 'place', ...TEXTS];
const f = reactive(Object.fromEntries(FIELDS.map((k) => [k, props.station[k] ?? (k === 'kind' ? 'job' : '')])));
const message = ref('');
const busy = ref('');
const letter = ref(null); // { subject, body } drafted by the AI
const reason = ref(props.station.cert_reason ?? '');
const certFiles = computed(() => me.attachments.filter((a) => a.type === 'zeugnis'));
const cert = computed(() => certLabel(props.station));
const known = ref(props.station.id); // set once a new station has been saved
const key = `st-${props.station.id ?? useId()}`; // one key for the whole life of this editor: its saves run in order, a new one never takes another's
const startErr = computed(() => (known.value && !f.start ? t('me_err_start') : ''));

// A station needs its beginning. Without it the other fields wait; they are not lost.
watch(f, () => {
  const { start, ...rest } = f;
  const body = start ? { ...rest, start } : rest;
  if (!known.value && !start) return;
  autosave(key, async () => {
    if (known.value) return api(`/stimme/stations/${known.value}`, { method: 'PATCH', body });
    const made = await api('/stimme/stations', { method: 'POST', body });
    known.value = made.id;
    emit('created', made.id);
  }, { section: 'lebenslauf' });
}, { deep: true });

async function run(name, action) {
  busy.value = name;
  message.value = '';
  try {
    await action();
  } catch (e) {
    message.value = e.text;
  }
  busy.value = '';
}
const patch = (body) => api(`/stimme/stations/${known.value}`, { method: 'PATCH', body });
const remove = () => confirm(`${t('delete')}: ${f.role || f.company}?`) && run('delete', async () => {
  cancel(key);
  if (known.value) await api(`/stimme/stations/${known.value}`, { method: 'DELETE' });
  emit('gone');
});
const setStatus = (status) => run('status', () => patch({ cert_status: status || null }));
const attach = (id) => run('attach', () => patch({ cert_status: 'present', cert_attachment_id: id }));
const upload = (event) => run('upload', async () => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  const att = await api(`/studio/attachments?type=zeugnis&name=${encodeURIComponent(file.name)}`, { method: 'POST', body: file, type: file.type || 'application/pdf' });
  await attach(att.id);
});
const check = () => run('check', () => api(`/stimme/stations/${known.value}/certificate/check`, { method: 'POST' }));
const request = () => run('request', async () => (letter.value = await api(`/stimme/stations/${known.value}/certificate/request`, { method: 'POST' })));
const copy = () => navigator.clipboard?.writeText(`${letter.value.subject}\n\n${letter.value.body}`);
const mailto = computed(() => `mailto:?subject=${encodeURIComponent(letter.value.subject)}&body=${encodeURIComponent(letter.value.body)}`);
const requested = () => run('status', async () => {
  await patch({ cert_status: 'requested' });
  letter.value = null;
});
const unobtainable = () => run('status', () => patch({ cert_status: 'unobtainable', cert_reason: reason.value }));
</script>

<template>
  <Field v-slot="x" :label="t('kind')"><select :id="x.id" v-model="f.kind"><option v-for="k in KINDS" :key="k" :value="k">{{ t(`kind_${k}`) }}</option></select></Field>
  <div class="row2 wrap">
    <Field v-slot="x" :label="t('me_from')" :error="startErr" :hint="known ? '' : t('me_startNeeded')" narrow><input :id="x.id" v-model="f.start" type="month" :aria-invalid="!!startErr" :aria-describedby="x.described" /></Field>
    <Field v-slot="x" :label="t('me_to')" narrow><input :id="x.id" v-model="f.end" type="month" :disabled="f.end === ''" /></Field>
    <label class="check"><input type="checkbox" :checked="f.end === ''" @change="f.end = $event.target.checked ? '' : f.start" /> {{ t('me_untilToday') }}</label>
  </div>
  <Field v-slot="x" :label="t('me_company')"><input :id="x.id" v-model="f.company" /></Field>
  <Field v-slot="x" :label="t('me_role')"><input :id="x.id" v-model="f.role" /></Field>
  <Field v-slot="x" :label="t('me_place')" narrow><input :id="x.id" v-model="f.place" /></Field>
  <Field v-for="k in TEXTS" v-slot="x" :key="k" :label="t(`me_pf_${k}`)"><textarea :id="x.id" v-model="f[k]" :rows="k === 'skills' ? 2 : 3" /></Field>
  <p><button v-if="known" type="button" :disabled="!!busy" @click="remove">{{ t('me_deleteStation') }}</button></p>
  <section v-if="known" class="cert">
    <h4>{{ t('me_cert') }} <span class="tag" :class="`g-${cert.group}`">{{ cert.text }}</span></h4>
    <div class="inline">
      <label>{{ t('me_certStatus') }} <select :value="station.cert_status ?? ''" @change="setStatus($event.target.value)"><option v-for="c in CERT" :key="c" :value="c">{{ t(`me_cert_${c || 'unknown'}`) }}</option></select></label>
      <label>{{ t('me_certUpload') }} <input type="file" accept=".pdf,image/png,image/jpeg" @change="upload" /></label>
      <label v-if="certFiles.length">{{ t('me_certPick') }}
        <select :value="station.cert_attachment_id ?? ''" @change="$event.target.value && attach($event.target.value)"><option value="">–</option><option v-for="a in certFiles" :key="a.id" :value="a.id">{{ a.title }}</option></select></label>
    </div>
    <p class="inline">
      <button v-if="station.cert_attachment_id" type="button" :disabled="!!busy" @click="check">{{ busy === 'check' ? t('me_aiWorking') : t('me_certCheck') }}</button>
      <button type="button" :disabled="!!busy" @click="request">{{ busy === 'request' ? t('me_aiWorking') : t('me_certRequest') }}</button>
    </p>
    <div v-if="station.cert_check" class="note">
      <p><b v-if="station.cert_check.grade">{{ t('me_grade') }} {{ station.cert_check.grade }}.</b> {{ station.cert_check.summary }}</p>
      <ul><li v-for="(x, i) in station.cert_check.findings" :key="i" :class="`f-${x.level}`">{{ x.text }}</li></ul>
    </div>
    <div v-if="letter" class="note">
      <p><b>{{ letter.subject }}</b></p><pre>{{ letter.body }}</pre>
      <p class="inline"><button type="button" @click="copy">{{ t('me_copy') }}</button> <a class="btn" :href="mailto">{{ t('me_mailto') }}</a>
        <button type="button" @click="requested">{{ t('me_markRequested') }}</button></p>
    </div>
    <div class="inline">
      <label>{{ t('me_reason') }} <input v-model="reason" /></label>
      <button type="button" :disabled="!!busy" @click="unobtainable">{{ t('me_unobtainable') }}</button>
    </div>
  </section>
  <p role="status">{{ message }}</p>
</template>
