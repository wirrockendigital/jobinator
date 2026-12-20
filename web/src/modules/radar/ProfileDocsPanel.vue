<script setup>
// The documents of a job profile: template, what stands first in the CV, core message.
import { onMounted, ref } from 'vue';
import { api } from '../../api.js';
import { t } from '../../i18n.js';
import PaneForm from '../../PaneForm.vue';
import Picker from '../../Picker.vue';

defineOptions({ inheritAttrs: false });
const props = defineProps({ profile: { type: Object, required: true }, onSaved: { type: Function, required: true } });
const emit = defineEmits(['close']);
const form = ref({ template_id: props.profile.template_id ?? '', cv_focus: [...props.profile.cv_focus], message: props.profile.message ?? '' });
const templates = ref([]), stations = ref([]), projects = ref([]);
const busy = ref(false), error = ref('');
// a module that is off answers with an error: its list stays empty
const get = (path) => api(path).catch(() => []);
onMounted(async () => { [templates.value, stations.value, projects.value] = await Promise.all([get('/studio/templates'), get('/stimme/stations'), get('/stimme/projects')]); });
const toggle = (id) => { const c = form.value.cv_focus; form.value.cv_focus = c.includes(id) ? c.filter((x) => x !== id) : [...c, id]; };
async function save() {
  busy.value = true;
  error.value = '';
  try {
    const f = form.value;
    await api(`/radar/profiles/${props.profile.id}`, { method: 'PATCH', body: { template_id: f.template_id || null, cv_focus: f.cv_focus, message: f.message.trim() || null } });
    await props.onSaved();
    emit('close');
  } catch (e) { error.value = e.text; }
  busy.value = false;
}
</script>

<template>
  <PaneForm :busy="busy" :error="error" @save="save" @close="emit('close')">
    <Picker v-model="form.template_id" :label="t('jpTemplate')" :options="[{ value: '', label: t('jpDefaultTemplate') }, ...templates.filter((x) => x.doc_type !== 'erklaerung').map((x) => ({ value: x.id, label: x.name }))]" />
    <small class="mut">{{ t('jpTemplateHint') }}</small>
    <div class="field">
      <span class="lab">{{ t('jpCvFocus') }}</span><small class="mut">{{ t('jpCvHint') }}</small>
      <template v-for="[title, list] in [[t('jpStations'), stations.map((s) => [s.id, [s.role, s.company].filter(Boolean).join(' · ')])], [t('jpProjects'), projects.map((x) => [x.id, x.title])]]" :key="title">
        <b v-if="list.length" class="grp">{{ title }}</b>
        <div class="chips"><button v-for="[id, label] in list" :key="id" type="button" :class="{ on: form.cv_focus.includes(id) }" :aria-pressed="form.cv_focus.includes(id)" @click="toggle(id)">{{ label }}</button></div>
      </template>
    </div>
    <div class="field"><label for="jp-msg">{{ t('jpMessage') }}</label><small class="mut">{{ t('jpMsgHint') }}</small><textarea id="jp-msg" v-model="form.message" rows="4" maxlength="2000" /></div>
  </PaneForm>
</template>

<style scoped>
.grp { display: block; font-size: 13px; margin: 8px 0 4px; }
</style>
