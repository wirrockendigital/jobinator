<script setup>
// One station in a dialog: fields in groups, saved only with "Speichern" ("Station übernehmen" for an AI proposal).
// The certificate's own actions (upload, AI letter, AI check, "angefordert") act at once on a saved station.
import { ref, reactive, computed, watch, onMounted, nextTick, useTemplateRef } from 'vue';
import { api } from '../../api.js';
import { me, loadMe, CERT_KINDS } from './me.js';
import { t, fmt } from '../../i18n.js';
import Modal from '../../Modal.vue';
import Chips from '../../Chips.vue';
import Field from './Field.vue';
import Ic from './Ic.vue';

// station: id null = new; jump: the group to open at (job | time | tasks | cert); proposal: name of the certificate an AI proposal came from
const props = defineProps({ station: { type: Object, required: true }, jump: { type: String, default: '' }, proposal: { type: String, default: '' } });
const emit = defineEmits(['close']);
const KINDS = ['job', 'apprenticeship', 'study', 'training', 'self_employed', 'volunteer', 'break', 'other'];
const CERT = ['', 'present', 'requested', 'missing', 'unobtainable', 'not_needed'];
const s = props.station;
const f = reactive(Object.fromEntries(['kind', 'role', 'company', 'place', 'start', 'end', 'description', 'tasks', 'achievements', 'cert_status', 'cert_reason', 'cert_attachment_id']
  .map((k) => [k, s[k] ?? (k === 'kind' ? 'job' : '')])));
const skills = ref((s.skills ?? '').split(/[,;\n]/).map((x) => x.trim()).filter(Boolean));
const untilToday = ref(!!s.start && !s.end);
const errors = reactive({ start: '', end: '' });
const busy = ref('');
const message = ref('');
const letter = ref(null); // { subject, body } drafted by the AI, editable
const requestedNow = ref('');
const msg = useTemplateRef('msg');
const saved = computed(() => me.stations.find((x) => x.id === s.id) ?? s); // the server's copy: AI check, attached file
const file = computed(() => me.attachments.find((a) => a.id === f.cert_attachment_id));
const certFiles = computed(() => me.attachments.filter((a) => a.type === 'zeugnis'));
const finding = computed(() => (props.jump === 'cert' ? me.findings.find((x) => x.station_id === s.id && x.code.startsWith('cert_')) : null));
const quiet = computed(() => !CERT_KINDS.includes(f.kind) && ['', 'missing', 'unobtainable'].includes(f.cert_status));
const mailto = computed(() => `mailto:?subject=${encodeURIComponent(letter.value.subject)}&body=${encodeURIComponent(letter.value.body)}`);
const title = s.id ? t('me_editStation') : props.proposal ? t('me_newFromCert') : t('me_newStation');
const lead = props.proposal ? `${t('me_proposalFrom')} „${props.proposal}“` : [s.role, s.company].filter(Boolean).join(', ');

onMounted(() => {
  if (!props.jump) return;
  const group = document.getElementById(`sd-${props.jump}`);
  group?.scrollIntoView({ block: 'start' });
  group?.querySelector('input,select,textarea')?.focus({ preventScroll: true });
});
watch(message, (m) => m && nextTick(() => msg.value?.scrollIntoView({ block: 'nearest' })));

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

async function save() {
  errors.start = f.start ? '' : t('me_err_start');
  errors.end = f.start && !untilToday.value && f.end && f.end < f.start ? t('me_err_endBefore') : '';
  if (errors.start || errors.end) return nextTick(() => document.querySelector('dialog.modal [aria-invalid="true"]')?.focus());
  const body = { ...f, end: untilToday.value ? '' : f.end, skills: skills.value.join(', '), cert_status: f.cert_status || null, cert_attachment_id: f.cert_attachment_id || null };
  await run('save', async () => {
    await (s.id ? api(`/stimme/stations/${s.id}`, { method: 'PATCH', body }) : api('/stimme/stations', { method: 'POST', body }));
    await loadMe();
    emit('close');
  });
}
const remove = () => confirm(`${t('me_deleteStation')}: ${f.role || f.company || t(`kind_${f.kind}`)}?`) && run('delete', async () => {
  await api(`/stimme/stations/${s.id}`, { method: 'DELETE' });
  await loadMe();
  emit('close');
});

const patch = (body) => api(`/stimme/stations/${s.id}`, { method: 'PATCH', body });
const upload = (event) => run('upload', async () => {
  const picked = event.target.files[0];
  event.target.value = '';
  if (!picked) return;
  const att = await api(`/studio/attachments?type=zeugnis&name=${encodeURIComponent(picked.name)}`, { method: 'POST', body: picked, type: picked.type || 'application/pdf' });
  Object.assign(f, { cert_status: 'present', cert_attachment_id: att.id });
  if (s.id) await patch({ cert_status: 'present', cert_attachment_id: att.id });
  await loadMe();
});
const checkCert = () => run('check', async () => { await api(`/stimme/stations/${s.id}/certificate/check`, { method: 'POST' }); await loadMe(); });
const request = () => run('request', async () => { letter.value = await api(`/stimme/stations/${s.id}/certificate/request`, { method: 'POST' }); });
const copy = () => navigator.clipboard?.writeText(`${letter.value.subject}\n\n${letter.value.body}`);
const markRequested = () => run('status', async () => {
  const done = await patch({ cert_status: 'requested' });
  f.cert_status = 'requested';
  requestedNow.value = done.cert_requested_at;
  letter.value = null;
  await loadMe();
});
</script>

<template>
  <Modal class="stdlg" :title="title" :lead="lead" :ok="proposal ? t('me_takeStation') : t('save')" :cancel="proposal ? t('me_drop') : ''" :busy="busy === 'save'" @save="save" @close="emit('close')">
    <div v-if="proposal" class="ki"><div class="kh"><Ic name="ai" />{{ t('me_aiProposal') }}</div><p>{{ t('me_proposalNote') }}</p></div>

    <fieldset id="sd-job" class="cvgrp" :class="{ hl: jump === 'job' }">
      <legend>{{ t('me_grp_job') }}</legend>
      <Field v-slot="x" :label="t('kind')"><select :id="x.id" v-model="f.kind" class="w-mid"><option v-for="k in KINDS" :key="k" :value="k">{{ t(`kind_${k}`) }}</option></select></Field>
      <Field v-slot="x" :label="t('me_role')"><input :id="x.id" v-model="f.role" /></Field>
      <Field v-slot="x" :label="t('me_company')"><input :id="x.id" v-model="f.company" /></Field>
      <Field v-slot="x" :label="`${t('me_place')} ${t('set_optional')}`" narrow><input :id="x.id" v-model="f.place" /></Field>
    </fieldset>

    <fieldset id="sd-time" class="cvgrp" :class="{ hl: jump === 'time' }">
      <legend>{{ t('me_grp_time') }}</legend>
      <div class="dates">
        <Field v-slot="x" :label="t('me_from')" :error="errors.start" narrow><input :id="x.id" v-model="f.start" type="month" :aria-invalid="!!errors.start" :aria-describedby="x.described" /></Field>
        <Field v-slot="x" :label="t('me_to')" :error="errors.end" narrow><input :id="x.id" v-model="f.end" type="month" :disabled="untilToday" :aria-invalid="!!errors.end" :aria-describedby="x.described" /></Field>
        <label class="check"><input v-model="untilToday" type="checkbox" /> {{ t('me_untilToday') }}</label>
      </div>
    </fieldset>

    <fieldset id="sd-tasks" class="cvgrp" :class="{ hl: jump === 'tasks' }">
      <legend>{{ t('me_grp_tasks') }}</legend>
      <Field v-for="k in ['description', 'tasks', 'achievements']" v-slot="x" :key="k" :label="`${t(`me_pf_${k}`)} ${t('set_optional')}`"><textarea :id="x.id" v-model="f[k]" rows="3" /></Field>
      <Chips v-model="skills" :label="`${t('me_pf_skills')} ${t('set_optional')}`" :add="t('me_addSkill')" />
    </fieldset>

    <fieldset id="sd-cert" class="cvgrp" :class="{ hl: jump === 'cert' && !finding }">
      <legend>{{ t('me_grp_cert') }} <span class="mut">{{ t('set_optional') }}</span></legend>
      <div :class="{ marked: finding }">
        <p v-if="finding" class="why">⚠ {{ t(`chk_${finding.code}`) }}</p>
        <Field v-slot="x" :label="t('me_certStatus')"><select :id="x.id" v-model="f.cert_status" class="w-mid"><option v-for="c in CERT" :key="c" :value="c">{{ t(`me_cert_${c || 'unknown'}`) }}</option></select></Field>
        <p v-if="quiet" class="hint">{{ t('me_certQuiet') }}</p>
        <p v-if="requestedNow" class="okt">✓ {{ t('me_requestedOk').replace('{d}', fmt(requestedNow)) }}</p>
        <Field v-if="f.cert_status === 'unobtainable'" v-slot="x" :label="t('me_reasonLong')"><input :id="x.id" v-model="f.cert_reason" /></Field>
        <template v-if="file">
          <p class="filerow"><b>{{ file.title }}</b> <a class="link" :href="`/api/v1/files/${file.file_id}`" target="_blank">{{ t('me_certView') }}</a>
            <label class="link">{{ t('me_certReplace') }}<input type="file" class="vh" accept=".pdf,image/png,image/jpeg" @change="upload" /></label></p>
          <p v-if="saved.cert_attachment_id && !proposal" class="btns"><button type="button" :disabled="!!busy" @click="checkCert">{{ busy === 'check' ? t('me_aiWorking') : t('me_certCheck') }}</button></p>
        </template>
        <p v-else class="btns">
          <label class="btn">{{ busy === 'upload' ? t('me_aiWorking') : t('me_certUpload') }}<input type="file" class="vh" accept=".pdf,image/png,image/jpeg" @change="upload" /></label>
          <button v-if="s.id" type="button" :disabled="!!busy" @click="request">{{ busy === 'request' ? t('me_aiWorking') : t('me_certRequest') }}</button>
        </p>

        <div v-if="letter" class="ki">
          <div class="kh"><Ic name="ai" />{{ t('me_letterH') }}</div>
          <Field v-slot="x" :label="t('me_letterSubject')"><input :id="x.id" v-model="letter.subject" /></Field>
          <Field v-slot="x" :label="t('me_letterText')"><textarea :id="x.id" v-model="letter.body" rows="12" /></Field>
          <p class="hint">{{ t('me_letterHint') }}</p>
          <p class="btns"><button type="button" @click="copy">{{ t('me_copy') }}</button><a class="btn" :href="mailto">{{ t('me_mailto') }}</a>
            <button type="button" :disabled="!!busy" @click="markRequested">{{ t('me_markRequested') }}</button></p>
        </div>

        <div v-if="saved.cert_check && !proposal" class="ki">
          <div class="kh"><Ic name="ai" />{{ t('me_checkH') }}</div>
          <p v-if="saved.cert_check.grade"><b>{{ t('me_grade') }} {{ saved.cert_check.grade }}</b></p>
          <p>{{ saved.cert_check.summary }}</p>
          <ul class="finds"><li v-for="(x, i) in saved.cert_check.findings" :key="i"><span class="lv" :class="x.level">{{ t(`me_lv_${x.level}`) }}</span><span>{{ x.text }}</span></li></ul>
          <p class="hint">{{ t('me_checkNote') }} {{ t('me_checkedAt') }} {{ fmt(saved.cert_check.checked_at) }} · <button type="button" class="link" :disabled="!!busy" @click="checkCert">{{ t('me_checkAgain') }}</button></p>
        </div>
      </div>
      <details v-if="certFiles.length">
        <summary>{{ t('advanced') }}</summary>
        <Field v-slot="x" :label="t('me_certPick')">
          <select :id="x.id" v-model="f.cert_attachment_id" class="w-mid" @change="f.cert_attachment_id && (f.cert_status = 'present')"><option value="">–</option><option v-for="a in certFiles" :key="a.id" :value="a.id">{{ a.title }}</option></select>
        </Field>
      </details>
    </fieldset>
    <p v-if="message" ref="msg" class="errbox" role="alert"><b>⚠</b> {{ message }}</p>

    <template #foot><button v-if="s.id" type="button" class="del" :disabled="!!busy" @click="remove">{{ t('me_deleteStation') }}</button></template>
  </Modal>
</template>
