<script setup>
// One station of the CV, open for editing: the fields and the certificate (upload, AI reading, request, "not obtainable").
import { ref, reactive, computed } from 'vue';
import { api } from '../../api.js';
import { me } from './me.js';
import { t } from '../../i18n.js';
import { certLabel } from './certLabel.js';

const props = defineProps({ station: { type: Object, required: true } }); // id: null = a new one, not saved yet
const emit = defineEmits(['saved', 'close']);
const KINDS = ['job', 'apprenticeship', 'study', 'training', 'self_employed', 'volunteer', 'break', 'other'];
const CERT = ['', 'present', 'requested', 'missing', 'unobtainable', 'not_needed'];
const TEXTS = ['description', 'tasks', 'achievements', 'skills'];
const FIELDS = ['kind', 'start', 'end', 'company', 'role', 'place', ...TEXTS];
const f = reactive(Object.fromEntries(FIELDS.map((k) => [k, props.station[k] ?? ''])));
const message = ref('');
const busy = ref('');
const letter = ref(null); // { subject, body } drafted by the AI
const reason = ref(props.station.cert_reason ?? '');
const certFiles = computed(() => me.attachments.filter((a) => a.type === 'zeugnis'));
const cert = computed(() => certLabel(props.station));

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
const patch = (body) => api(`/stimme/stations/${props.station.id}`, { method: 'PATCH', body });
const save = () => run('save', async () => {
  const body = { ...f };
  if (props.station.id) await patch(body);
  else await api('/stimme/stations', { method: 'POST', body: { ...body, ...(props.station.cert_status && { cert_status: props.station.cert_status, cert_attachment_id: props.station.cert_attachment_id }) } });
  emit('saved');
});
const remove = () => confirm(`${t('delete')}: ${f.role || f.company}?`) && run('delete', async () => {
  await api(`/stimme/stations/${props.station.id}`, { method: 'DELETE' });
  emit('saved');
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
const check = () => run('check', () => api(`/stimme/stations/${props.station.id}/certificate/check`, { method: 'POST' }));
const request = () => run('request', async () => (letter.value = await api(`/stimme/stations/${props.station.id}/certificate/request`, { method: 'POST' })));
const copy = () => navigator.clipboard?.writeText(`${letter.value.subject}\n\n${letter.value.body}`);
const mailto = computed(() => `mailto:?subject=${encodeURIComponent(letter.value.subject)}&body=${encodeURIComponent(letter.value.body)}`);
const requested = () => run('status', async () => {
  await patch({ cert_status: 'requested' });
  letter.value = null;
});
const unobtainable = () => run('status', () => patch({ cert_status: 'unobtainable', cert_reason: reason.value }));
</script>

<template>
  <form class="stform" @submit.prevent="save">
    <div class="inline">
      <label>{{ t('kind') }} <select v-model="f.kind"><option v-for="k in KINDS" :key="k" :value="k">{{ t(`kind_${k}`) }}</option></select></label>
      <label>{{ t('me_from') }} <input v-model="f.start" type="month" required /></label>
      <label>{{ t('me_to') }} <input v-model="f.end" type="month" :disabled="f.end === ''" /></label>
      <label class="check"><input type="checkbox" :checked="f.end === ''" @change="f.end = $event.target.checked ? '' : f.start" /> {{ t('me_untilToday') }}</label>
    </div>
    <div class="inline">
      <label>{{ t('me_company') }} <input v-model="f.company" /></label>
      <label>{{ t('me_role') }} <input v-model="f.role" /></label>
      <label>{{ t('me_place') }} <input v-model="f.place" /></label>
    </div>
    <label v-for="k in TEXTS" :key="k">{{ t(`me_pf_${k}`) }} <textarea v-model="f[k]" :rows="k === 'skills' ? 2 : 3" /></label>
    <p class="inline">
      <button class="p" :disabled="!!busy">{{ t('save') }}</button>
      <button type="button" @click="emit('close')">{{ t('cancel') }}</button>
      <button v-if="station.id" type="button" :disabled="!!busy" @click="remove">{{ t('delete') }}</button>
    </p>
  </form>
  <section v-if="station.id" class="cert">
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
