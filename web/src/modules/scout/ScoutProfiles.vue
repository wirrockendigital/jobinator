<script setup>
import { onMounted, ref } from 'vue';
import { api } from '../../api.js';
import { t } from '../../i18n.js';
import { openPane } from '../../pane.js';
import SettingsPage from '../../SettingsPage.vue';
import ListState from '../../ListState.vue';
import RowMenu from '../../RowMenu.vue';
import ScoutPanel from './ScoutPanel.vue';
import ScoutImportPanel from './ScoutImportPanel.vue';

const profiles = ref(null), error = ref(''), message = ref('');
const path = '/scout/profiles';
const load = async () => { profiles.value = await api(path); };
onMounted(() => load().catch((e) => { error.value = e.text; }));
const edit = (profile) => openPane(ScoutPanel, { title: t(profile ? 'set_scEdit' : 'set_scNew'), profile, sheet: true, onSaved: load });
const list = (profile) => openPane(ScoutImportPanel, { title: t('scoutImport'), profile, sheet: true, onSaved: async (m) => { message.value = m; await load(); } });
const act = (action) => async () => { error.value = message.value = ''; try { await action(); await load(); } catch (e) { error.value = e.text; } };
const toggle = (p) => act(() => api(`${path}/${p.id}`, { method: 'PATCH', body: { active: !p.active } }))();
const remove = (p) => confirm(t('scoutRemoveConfirm')) && act(() => api(`${path}/${p.id}`, { method: 'DELETE' }))();
</script>

<template>
  <SettingsPage :title="t('set_scoutProfiles')" :lead="t('set_scoutProfiles_d')">
    <template v-if="profiles?.length" #action><button class="btn p" @click="edit()">{{ t('set_scNew') }}</button></template>
    <p v-if="error" role="alert" class="errm">{{ error }}</p>
    <p v-if="message" role="status" class="note">{{ message }}</p>
    <ListState :list="profiles" :title="t('set_scEmptyTitle')" :text="t('set_scEmpty')" :failed="!!error"><button class="p" @click="edit()">{{ t('set_scNew') }}</button></ListState>
    <div v-if="profiles?.length" class="card rows">
      <div v-for="p in profiles" :key="p.id" class="prow" :class="{ off: !p.active }">
        <div class="pmain"><b>{{ p.name }}</b><div class="mut">{{ p.place }} · {{ p.radius_km }} km · {{ p.per_week }} {{ t('set_perRun') }}</div></div>
        <div class="ctl">
          <label class="sw"><input type="checkbox" role="switch" :checked="p.active" :aria-label="`${p.name}: ${t(p.active ? 'radarActive' : 'radarInactive')}`" @change="toggle(p)" /> {{ t(p.active ? 'set_on1' : 'set_off1') }}</label>
          <RowMenu><button @click="edit(p)">{{ t('edit') }}</button><button @click="list(p)">{{ t('set_scList') }}</button><button @click="remove(p)">{{ t('remove') }}</button></RowMenu>
        </div>
      </div>
    </div>
  </SettingsPage>
</template>
