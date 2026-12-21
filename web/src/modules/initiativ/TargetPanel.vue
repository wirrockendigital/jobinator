<script setup>
// Side panel with one target company: why, reasons to reach out, contact person, notes, and the next step.
import { ref } from 'vue';
import { api } from '../../api.js';
import { t } from '../../i18n.js';
import PaneForm from '../../PaneForm.vue';
import Picker from '../../Picker.vue';

const props = defineProps({ target: { type: Object, required: true }, onChanged: { type: Function, default: () => {} } });
const emit = defineEmits(['close']);
const target = props.target;
const contact = ref(target.contact_id || '');
const notes = ref(target.notes ?? '');
const busy = ref(false), error = ref('');
const locked = !!target.application_id;
const safeLink = (value) => {
  try { const url = new URL(value); if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) return url.href; } catch { /* No usable link. */ }
};
async function run(action, tab) {
  busy.value = true; error.value = '';
  try { await action(); await props.onChanged(tab); emit('close'); } catch (e) { error.value = e.text ?? t('radarError'); } finally { busy.value = false; }
}
const body = (extra = {}) => ({ contact_id: contact.value || null, notes: notes.value, ...extra });
const patch = (extra, tab) => run(() => api(`/initiativ/targets/${target.id}`, { method: 'PATCH', body: body(extra) }), tab);
const save = () => patch({});
const apply = () => run(async () => { await api(`/initiativ/targets/${target.id}`, { method: 'PATCH', body: body() }); await api(`/initiativ/targets/${target.id}/apply`, { method: 'POST' }); }, 'applied');
</script>

<template>
  <PaneForm :busy="busy" :error="error" @save="locked ? emit('close') : save()" @close="emit('close')">
    <p><span class="tag">{{ t(`initiativ_${target.status}`) }}</span>
      <a v-if="safeLink(target.website)" class="link" :href="safeLink(target.website)" target="_blank" rel="noopener noreferrer">{{ target.website }} ↗</a></p>
    <h4>{{ t('hs_o_why') }}</h4>
    <p>{{ target.reason || '–' }}</p>
    <h4>{{ t('hs_o_occ') }}</h4>
    <ul v-if="target.occasions.length"><li v-for="(o, i) in target.occasions" :key="i">{{ o.text }}
      <a v-if="safeLink(o.url)" class="link" :href="safeLink(o.url)" target="_blank" rel="noopener noreferrer">{{ t('hs_o_src') }} ↗</a></li></ul>
    <p v-else class="mut">{{ t('hs_o_noOcc') }}</p>
    <template v-if="!locked">
      <Picker v-model="contact" :label="t('hs_o_contact')" :disabled="busy"
        :options="[{ value: '', label: t('initiativNoContact') }, ...target.contacts.map((c) => ({ value: c.id, label: c.name, sub: c.role }))]" />
      <label>{{ t('hs_o_notes') }} <span class="mut">{{ t('hs_opt') }}</span></label>
      <textarea v-model="notes" rows="4" maxlength="20000"></textarea>
      <div class="actions">
        <button v-if="target.status !== 'ready'" type="button" :disabled="busy" @click="patch({ status: 'ready' }, 'ready')">{{ t('initiativReady') }}</button>
        <button v-if="target.status !== 'dropped'" type="button" :disabled="busy" @click="patch({ status: 'dropped' }, 'dropped')">{{ t('initiativDrop') }}</button>
        <button type="button" class="dark" :disabled="busy" @click="apply">{{ t('initiativApply') }}</button>
      </div>
    </template>
    <template v-else>
      <p v-if="target.notes">{{ target.notes }}</p>
      <p><a class="btn" :href="`#/application/${target.application_id}`">{{ t('radarApplication') }}</a></p>
    </template>
  </PaneForm>
</template>

<style scoped>
h4 { margin: 14px 0 4px; }
p { margin: 0 0 8px; }
ul { padding-left: 1.2rem; margin: 0; }
label { display: block; font-weight: 600; margin: 14px 0 4px; }
textarea { width: 100%; max-width: 480px; }
.actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 16px; }
button.dark { background: var(--fg); color: var(--bg); border-color: var(--fg); font-weight: 600; }
</style>
