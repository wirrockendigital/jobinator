<script setup>
import { computed, onMounted, ref } from 'vue';
import { api } from '../../api.js';
import { t } from '../../i18n.js';
import { openPane } from '../../pane.js';
import SettingsPage from '../../SettingsPage.vue';
import ListState from '../../ListState.vue';
import RowMenu from '../../RowMenu.vue';
import ProfilePanel from './ProfilePanel.vue';

const profiles = ref(null), error = ref('');
const load = async () => { profiles.value = await api('/radar/profiles'); };
onMounted(() => load().catch((e) => { error.value = e.text; }));
// the default profile (from "Ich → Wünsche") leads
const sorted = computed(() => profiles.value && [...profiles.value].sort((a, b) => Boolean(b.is_wishes) - Boolean(a.is_wishes)));
const edit = (profile) => openPane(ProfilePanel, { title: t(profile ? 'set_pfEdit' : 'set_pfNew'), profile, sheet: true, onSaved: load });
const act = (action) => async () => { error.value = ''; try { await action(); await load(); } catch (e) { error.value = e.text; } };
const toggle = (p) => act(() => api(`/radar/profiles/${p.id}`, { method: 'PATCH', body: { active: !p.active } }))();
const remove = (p) => confirm(t('radarRemoveConfirm')) && act(() => api(`/radar/profiles/${p.id}`, { method: 'DELETE' }))();
const facts = (p) => [...p.keywords, p.locations.length && `${p.locations.join(', ')}${p.radius_km ? ` +${p.radius_km} km` : ''}`, p.remote !== 'any' && t(`radarRemote_${p.remote}`), p.salary_min && `${t('set_from')} ${p.salary_min.toLocaleString('de-DE')} € / ${t('set_year')}`].filter(Boolean);
</script>

<template>
  <SettingsPage :title="t('set_profiles')" :lead="t('set_profiles_d')">
    <template v-if="profiles?.length" #action><button class="btn p" @click="edit()">{{ t('set_pfNew') }}</button></template>
    <p v-if="error" role="alert" class="errm">{{ error }}</p>
    <ListState :list="profiles" :title="t('set_pfEmptyTitle')" :text="t('set_pfEmpty')" :failed="!!error"><button class="p" @click="edit()">{{ t('set_pfNew') }}</button></ListState>
    <div v-if="sorted?.length" class="card rows">
      <div v-for="p in sorted" :key="p.id" class="prow" :class="{ off: !p.active }">
        <div class="pmain">
          <b>{{ p.is_wishes ? t('set_pfFromWishes') : p.name }}</b> <span v-if="p.is_wishes" class="badge">{{ t('set_default') }}</span>
          <a v-if="p.is_wishes" class="link" href="#/me/wuensche">{{ t('set_pfChangeWishes') }}</a>
          <div class="chipline"><span v-for="f in facts(p)" :key="f" class="chip">{{ f }}</span></div>
        </div>
        <div class="ctl">
          <label class="sw"><input type="checkbox" role="switch" :checked="p.active" :aria-label="`${p.name}: ${t(p.active ? 'radarActive' : 'radarInactive')}`" @change="toggle(p)" /> {{ t(p.active ? 'set_on1' : 'set_off1') }}</label>
          <RowMenu v-if="!p.is_wishes"><button @click="edit(p)">{{ t('edit') }}</button><button @click="remove(p)">{{ t('remove') }}</button></RowMenu>
        </div>
      </div>
    </div>
  </SettingsPage>
</template>
