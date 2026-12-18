<script setup>
// Read a CV (file or text): the AI proposes, the person ticks what to take over. Nothing is saved before "Ja, übernehmen".
import { ref, reactive, useTemplateRef } from 'vue';
import { api } from '../../api.js';
import { t } from '../../i18n.js';
import { me, loadMe } from './me.js';

const dialog = useTemplateRef('dialog');
const file = useTemplateRef('file');
const text = ref('');
const busy = ref(false);
const message = ref('');
const found = ref(null); // { fields: [{ key, label, now, value, on }], stations: [{ …, on }], projects: [{ …, on }] }
const SCALAR = ['name', 'headline', 'address', 'city', 'phone', 'mobile', 'email', 'birth_date', 'birth_place', 'marital_status', 'married_since'];
const asText = (v) => (Array.isArray(v) ? v.map((x) => x.name ?? x.url).join(', ') : v);

const open = () => { found.value = null; message.value = ''; dialog.value.showModal(); };
defineExpose({ open });

async function read() {
  busy.value = true;
  message.value = '';
  try {
    const body = {};
    const picked = file.value.files[0];
    if (picked) {
      const saved = await api(`/files?kind=import&name=${encodeURIComponent(picked.name)}`, { method: 'POST', body: picked, type: picked.type || 'application/octet-stream' });
      body.file_id = saved.id;
    } else body.text = text.value;
    const r = await api('/stimme/import', { method: 'POST', body });
    if (body.file_id) await api(`/files/${body.file_id}`, { method: 'DELETE' }).catch(() => {}); // the proposal is read; keep no extra copy
    const p = me.profile;
    const fields = [...SCALAR.filter((k) => r.person[k] && r.person[k] !== p[k]).map((k) => ({ key: k, label: t(`p_${k}`), now: p[k], value: r.person[k] })),
      ...['children', 'links'].filter((k) => r.person[k].length).map((k) => ({ key: k, label: t(`me_${k}`), now: asText(p[k]), value: r.person[k] }))]
      .map((x) => reactive({ ...x, on: true }));
    found.value = { fields, stations: r.stations.map((s) => reactive({ ...s, on: true })), projects: r.projects.map((x) => reactive({ ...x, on: true })) };
  } catch (e) {
    message.value = e.text;
  }
  busy.value = false;
}

async function take() {
  busy.value = true;
  message.value = '';
  try {
    const f = found.value;
    const profile = { ...me.profile };
    for (const x of f.fields.filter((y) => y.on)) {
      profile[x.key] = Array.isArray(x.value) ? [...profile[x.key], ...x.value.filter((v) => !profile[x.key].some((o) => (o.url ?? o.name) === (v.url ?? v.name)))] : x.value;
    }
    if (f.fields.some((x) => x.on)) await api('/stimme/profile', { method: 'PUT', body: profile });
    const ids = new Map();
    for (const [i, s] of f.stations.entries()) {
      if (!s.on) continue;
      const { on, ...data } = s;
      ids.set(i, (await api('/stimme/stations', { method: 'POST', body: data })).id);
    }
    for (const x of f.projects.filter((y) => y.on)) {
      const { on, station_index, ...data } = x;
      await api('/stimme/projects', { method: 'POST', body: { ...data, ...(ids.has(station_index) && { station_id: ids.get(station_index) }) } });
    }
    await loadMe();
    dialog.value.close();
  } catch (e) {
    message.value = e.text;
  }
  busy.value = false;
}
const period = (s) => `${s.start || '?'} – ${s.end || t('me_today')}`;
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
