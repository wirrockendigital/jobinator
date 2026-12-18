<script setup>
import { computed, onMounted, ref } from 'vue';
import { api } from '../api.js';
import { t } from '../i18n.js';
import SettingsPage from '../SettingsPage.vue';
import ListState from '../ListState.vue';

const emit = defineEmits(['changed']);
const modules = ref(null), portals = ref([]), error = ref('');
const shown = computed(() => modules.value?.filter((m) => !m.alwaysOn && m.id !== 'verwaltung'));
async function load() {
  modules.value = await api('/modules');
  portals.value = await api('/browser/portals').catch(() => []); // the browser module may be off
}
onMounted(() => load().catch((e) => { error.value = e.text; }));
// a switch saves at once
async function flip(path, body) {
  error.value = '';
  try { await api(path, { method: 'PUT', body }); await load(); emit('changed'); }
  catch (e) { error.value = e.text; }
}
</script>

<template>
  <SettingsPage :title="t('set_features')" :lead="t('set_features_d')">
    <p v-if="error" role="alert" class="errm">{{ error }}</p>
    <ListState :list="shown" :text="t('set_none')" :failed="!!error" />
    <div v-if="shown?.length" class="card switches">
      <label v-for="m in shown" :key="m.id" class="swrow">
        <span><b>{{ t(`set_mod_${m.id}`) }}</b><span class="mut">{{ t(`set_mod_${m.id}_d`) }}</span></span>
        <input type="checkbox" role="switch" :checked="m.enabled" @change="flip(`/modules/${m.id}`, { enabled: !m.enabled })" />
      </label>
    </div>
    <template v-if="portals.length">
      <h2 class="sect">{{ t('portals') }}</h2>
      <p class="mut">{{ t('portalsHint') }}</p>
      <div class="card switches">
        <label v-for="p in portals" :key="p.id" class="swrow">
          <span><b>{{ p.name }}</b><span class="mut">{{ t(p.note) }}</span></span>
          <input type="checkbox" role="switch" :checked="p.enabled" @change="flip(`/browser/portals/${p.id}`, { enabled: !p.enabled })" />
        </label>
      </div>
    </template>
  </SettingsPage>
</template>
