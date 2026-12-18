<script setup>
// Add or change a work sample, or (assignTo) pick samples of the library for one job profile.
import { ref } from 'vue';
import { api } from '../../api.js';
import { t } from '../../i18n.js';
import PaneForm from '../../PaneForm.vue';
import Segmented from '../../Segmented.vue';

defineOptions({ inheritAttrs: false });
const props = defineProps({
  sample: { type: Object, default: null }, preset: { type: Array, default: () => [] }, profiles: { type: Array, default: () => [] }, projects: { type: Array, default: () => [] },
  assignTo: { type: String, default: '' }, samples: { type: Array, default: () => [] }, onSaved: { type: Function, required: true },
});
const emit = defineEmits(['close']);
const s = props.sample;
const form = ref({ kind: s && !s.file_id ? 'link' : s ? 'file' : 'link', title: s?.title ?? '', url: s?.url ?? '', description: s?.description ?? '', date: s?.date ?? '', project_id: s?.project_id ?? '', profiles: [...(s?.profiles ?? props.preset)] });
const file = ref(null), picked = ref([]);
const free = props.samples.filter((x) => !x.profiles.includes(props.assignTo));
const toggle = (list, id) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
const busy = ref(false), error = ref(''), errors = ref([]);
const problem = (id) => errors.value.find((e) => e.id === id)?.text;
const focus = (id) => document.getElementById(id)?.focus();
function check() {
  const f = form.value, list = [];
  if (!f.title.trim()) list.push({ id: 'sm-title', text: t('smErrTitle') });
  if (f.kind === 'link' && !/^https?:\/\/\S+$/.test(f.url.trim())) list.push({ id: 'sm-url', text: t('smErrUrl') });
  if (!s && f.kind === 'file' && !file.value?.files[0]) list.push({ id: 'sm-file', text: t('smErrFile') });
  return list;
}
async function save() {
  error.value = '';
  if (props.assignTo) {
    busy.value = true;
    try { for (const x of picked.value) await api(`/studio/attachments/${x.id}`, { method: 'PATCH', body: { profiles: [...x.profiles, props.assignTo] } }); emit('close'); } catch (e) { error.value = e.text; }
    busy.value = false;
    return;
  }
  errors.value = check();
  if (errors.value.length) return focus(errors.value[0].id);
  const f = form.value, title = f.title.trim();
  const rest = { ...(f.description.trim() && { description: f.description.trim() }), ...(f.project_id && { project_id: f.project_id }), profiles: f.profiles };
  busy.value = true;
  try {
    if (s) await api(`/studio/attachments/${s.id}`, { method: 'PATCH', body: { title, date: f.date || null, ...(!s.file_id && { url: f.url.trim() }), ...rest, description: f.description.trim(), project_id: f.project_id || null } });
    else if (f.kind === 'link') await api('/studio/attachments/link', { method: 'POST', body: { title, url: f.url.trim(), ...(f.date && { date: f.date }), ...rest } });
    else {
      const upload = file.value.files[0];
      const q = new URLSearchParams({ type: 'arbeitsprobe', title, name: upload.name, ...(f.date && { date: f.date }) });
      const made = await api(`/studio/attachments?${q}`, { method: 'POST', body: upload, type: upload.type || 'application/pdf' });
      await api(`/studio/attachments/${made.id}`, { method: 'PATCH', body: rest });
    }
    await props.onSaved();
    emit('close');
  } catch (e) { error.value = e.text; }
  busy.value = false;
}
</script>

<template>
  <PaneForm :ok="assignTo ? t('jpAssignSave') : t('smSave')" :busy="busy" :error="error" @save="save" @close="emit('close')">
    <template v-if="assignTo">
      <p class="mut">{{ t('jpAssignHint') }}</p>
      <p v-if="!free.length" class="mut">{{ t('jpAssignNone') }}</p>
      <div class="chips"><button v-for="x in free" :key="x.id" type="button" :class="{ on: picked.includes(x) }" :aria-pressed="picked.includes(x)" @click="picked = toggle(picked, x)">{{ x.title }}</button></div>
    </template>
    <template v-else>
      <div v-if="errors.length" class="sum" role="alert">
        <b>{{ t('jpErrTitle') }}</b>
        <ul><li v-for="e in errors" :key="e.id"><a href="#" @click.prevent="focus(e.id)">{{ e.text }}</a></li></ul>
      </div>
      <div class="field">
        <label for="sm-title">{{ t('smTitle') }}</label>
        <p v-if="problem('sm-title')" class="errm"><span aria-hidden="true">⚠</span> {{ problem('sm-title') }}</p>
        <input id="sm-title" v-model="form.title" maxlength="500" :aria-invalid="!!problem('sm-title')" />
      </div>
      <Segmented v-if="!s" v-model="form.kind" :label="t('smWhat')" :options="[{ value: 'link', label: t('smLink') }, { value: 'file', label: t('smFile') }]" />
      <div v-if="form.kind === 'link'" class="field">
        <label for="sm-url">{{ t('smUrl') }}</label>
        <p v-if="problem('sm-url')" class="errm"><span aria-hidden="true">⚠</span> {{ problem('sm-url') }}</p>
        <input id="sm-url" v-model="form.url" type="url" placeholder="https://example.org/projekt" :aria-invalid="!!problem('sm-url')" />
      </div>
      <div v-else-if="!s" class="field">
        <label for="sm-file">{{ t('smFileF') }}</label>
        <p v-if="problem('sm-file')" class="errm"><span aria-hidden="true">⚠</span> {{ problem('sm-file') }}</p>
        <input id="sm-file" ref="file" type="file" accept=".pdf,image/png,image/jpeg" :aria-invalid="!!problem('sm-file')" />
      </div>
      <div class="field"><label for="sm-desc">{{ t('smDesc') }}</label><textarea id="sm-desc" v-model="form.description" rows="2" maxlength="1000" /></div>
      <div class="field"><label for="sm-date">{{ t('smDate') }}</label><input id="sm-date" v-model="form.date" type="date" class="w-s" /></div>
      <div v-if="projects.length" class="field">
        <label for="sm-project">{{ t('smProject') }}</label>
        <select id="sm-project" v-model="form.project_id"><option value="">{{ t('smNoProject') }}</option><option v-for="x in projects" :key="x.id" :value="x.id">{{ x.title }}</option></select>
      </div>
      <div v-if="profiles.length" class="field">
        <span class="lab">{{ t('smProfiles') }}</span><small class="mut">{{ t('smProfilesHint') }}</small>
        <div class="chips"><button v-for="p in profiles" :key="p.id" type="button" :class="{ on: form.profiles.includes(p.id) }" :aria-pressed="form.profiles.includes(p.id)" @click="form.profiles = toggle(form.profiles, p.id)">{{ p.name }}</button></div>
      </div>
    </template>
  </PaneForm>
</template>

<style scoped>
.sum { border: 2px solid var(--err); border-radius: 10px; padding: 10px 14px; margin-bottom: 16px; background: color-mix(in srgb, var(--err) 10%, var(--card)); }
.sum b { color: var(--err); }
.sum ul { margin: 6px 0 0; padding-left: 18px; }
.sum a { text-decoration: underline; color: var(--fg); }
.field :deep([aria-invalid=true]) { border: 2px solid var(--err); }
</style>
