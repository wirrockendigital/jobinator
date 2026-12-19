<script setup>
// Read a CV (file or text): the AI proposes, the person ticks what to take over. Nothing is saved before "Ja, übernehmen".
import { ref, reactive, useTemplateRef } from 'vue';
import { api } from '../../api.js';
import { t, period } from '../../i18n.js';
import { me, loadMe, resetEdit } from './me.js';

const dialog = useTemplateRef('dialog');
const file = useTemplateRef('file');
const text = ref('');
const busy = ref(false);
const message = ref('');
const found = ref(null); // { fields: [{ key, label, now, value, on }], stations: [{ …, on }], projects: [{ …, on }] }
const SCALAR = ['name', 'headline', 'street', 'postal_code', 'city', 'phone', 'mobile', 'email', 'birth_date', 'birth_place', 'marital_status', 'married_since'];
const asText = (v) => (Array.isArray(v) ? v.map((x) => x.name ?? x.url).join(', ') : v);

const open = () => { found.value = null; message.value = ''; dialog.value.showModal(); };
defineExpose({ open });

async function read() {
  busy.value = true;
  message.value = '';
  let fileId;
  try {
    const body = {};
    const picked = file.value.files[0];
    if (picked) {
      const saved = await api(`/files?kind=import&name=${encodeURIComponent(picked.name)}`, { method: 'POST', body: picked, type: picked.type || 'application/octet-stream' });
      body.file_id = fileId = saved.id;
    } else body.text = text.value;
    const r = await api('/stimme/import', { method: 'POST', body });
    const p = me.profile;
    const fields = [...SCALAR.filter((k) => r.person[k] && r.person[k] !== p[k]).map((k) => ({ key: k, label: t(`p_${k}`), now: p[k], value: r.person[k] })),
      ...['children', 'links'].filter((k) => r.person[k].length).map((k) => ({ key: k, label: t(`me_${k}`), now: asText(p[k]), value: r.person[k] }))]
      .map((x) => reactive({ ...x, on: true }));
    found.value = reactive({ profileDone: false, fields, stations: r.stations.map((s) => reactive({ ...s, on: true })), projects: r.projects.map((x) => reactive({ ...x, on: true })) });
  } catch (e) {
    message.value = e.text;
  } finally {
    if (fileId) await api(`/files/${fileId}`, { method: 'DELETE' }).catch(() => {}); // the proposal is read (or failed): keep no extra copy
  }
  busy.value = false;
}

// Check everything first. Then save step by step; what is saved is remembered (done, id), so a second try does not create it twice.
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
async function take() {
  busy.value = true;
  message.value = '';
  try {
    const f = found.value;
    if (f.stations.some((s) => s.on && !s.id && !(s.kind && MONTH.test(s.start))) || f.projects.some((x) => x.on && !x.done && !x.title?.trim())) throw { text: t('me_importInvalid') };
    if (f.fields.some((x) => x.on) && !f.profileDone) {
      const profile = { ...me.profile };
      for (const x of f.fields.filter((y) => y.on)) {
        profile[x.key] = Array.isArray(x.value) ? [...profile[x.key], ...x.value.filter((v) => !profile[x.key].some((o) => (o.url ?? o.name) === (v.url ?? v.name)))] : x.value;
      }
      await api('/stimme/profile', { method: 'PUT', body: profile });
      f.profileDone = true;
    }
    for (const s of f.stations.filter((y) => y.on && !y.id)) {
      const { on, id, ...data } = s;
      s.id = (await api('/stimme/stations', { method: 'POST', body: data })).id;
    }
    for (const x of f.projects.filter((y) => y.on && !y.done)) {
      const { on, done, station_index, ...data } = x;
      const station = f.stations[station_index];
      await api('/stimme/projects', { method: 'POST', body: { ...data, ...(station?.on && { station_id: station.id }) } });
      x.done = true;
    }
    await loadMe();
    resetEdit(); // the typed profile follows what was taken over
    dialog.value.close();
  } catch (e) {
    message.value = e.text; // what is already saved stays saved and is skipped on the next try
  }
  busy.value = false;
}
</script>

<template>
  <dialog ref="dialog" class="card import" :aria-label="t('me_import')">
    <h3>{{ t('me_import') }}</h3>
    <template v-if="!found">
      <p class="mut">{{ t('me_importHint') }}</p>
      <label>{{ t('file') }} <input ref="file" type="file" accept=".pdf,.docx,.txt,text/plain" /></label>
      <label>{{ t('me_orPaste') }} <textarea v-model="text" rows="6" /></label>
      <p class="inline">
        <button type="button" class="p" :disabled="busy" @click="read">{{ busy ? t('me_reading') : t('me_read') }}</button>
        <button type="button" @click="dialog.close()">{{ t('cancel') }}</button>
      </p>
    </template>
    <template v-else>
      <p class="mut">{{ t('me_importPreview') }}</p>
      <template v-if="found.fields.length">
        <h4>{{ t('me_tile_person') }}</h4>
        <label v-for="x in found.fields" :key="x.key" class="check"><input v-model="x.on" type="checkbox" />
          <span><b>{{ x.label }}</b>: <span class="mut">{{ asText(x.now) || '–' }}</span> → {{ asText(x.value) }}</span></label>
      </template>
      <template v-if="found.stations.length">
        <h4>{{ t('me_stationsH') }}</h4>
        <label v-for="(s, i) in found.stations" :key="i" class="check"><input v-model="s.on" type="checkbox" />
          <span>{{ period(s) }} · {{ [s.role, s.company].filter(Boolean).join(', ') || t(`kind_${s.kind}`) }}</span></label>
      </template>
      <template v-if="found.projects.length">
        <h4>{{ t('me_tile_projects') }}</h4>
        <label v-for="(x, i) in found.projects" :key="i" class="check"><input v-model="x.on" type="checkbox" /><span>{{ x.title }}</span></label>
      </template>
      <p v-if="!found.fields.length && !found.stations.length && !found.projects.length" class="mut">{{ t('me_nothingFound') }}</p>
      <p class="inline">
        <button type="button" class="p" :disabled="busy" @click="take">{{ t('me_take') }}</button>
        <button type="button" @click="found = null">{{ t('me_back') }}</button>
        <button type="button" @click="dialog.close()">{{ t('cancel') }}</button>
      </p>
    </template>
    <p role="status">{{ message }}</p>
  </dialog>
</template>
