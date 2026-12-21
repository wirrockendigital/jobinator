<script setup>
import { computed, onMounted, ref } from 'vue';
import { api } from '../../api.js';
import { t } from '../../i18n.js';
import { openPane } from '../../pane.js';
import ListState from '../../ListState.vue';
import Suggestions from '../scout/Suggestions.vue';
import TargetNew from './TargetNew.vue';
import TargetPanel from './TargetPanel.vue';

defineProps({ scoutEnabled: Boolean });
const tabs = ['new', 'researching', 'ready', 'applied', 'dropped'];
const status = ref('new');
const lists = ref(null); // one list per status
const error = ref('');
async function load(tab) {
  error.value = '';
  try {
    lists.value = Object.fromEntries(await Promise.all(tabs.map(async (s) => [s, await api(`/initiativ/targets?status=${s}`)])));
    if (tab) status.value = tab;
  } catch (e) { error.value = e.text ?? t('radarError'); }
}
onMounted(() => load());
const total = computed(() => lists.value && tabs.reduce((n, s) => n + lists.value[s].length, 0));
const create = () => openPane(TargetNew, { title: t('hs_o_add'), sheet: true, onSaved: () => load('new') });
const view = (target) => openPane(TargetPanel, { title: target.company_name, sheet: true, target, onChanged: load });
const next = { new: ['researching', 'hs_o_research'], researching: ['ready', 'initiativ_ready'] };
const advance = async (target) => {
  try { await api(`/initiativ/targets/${target.id}`, { method: 'PATCH', body: { status: next[target.status][0] } }); await load(next[target.status][0]); } catch (e) { error.value = e.text ?? t('radarError'); }
};
const apply = async (target) => {
  try { await api(`/initiativ/targets/${target.id}/apply`, { method: 'POST' }); await load('applied'); } catch (e) { error.value = e.text ?? t('radarError'); }
};
</script>

<template>
  <div>
    <div class="sphead">
      <div><h1>{{ t('hs_o_title') }}</h1><p class="mut">{{ t('hs_o_lead') }}</p></div>
      <button class="btn p" @click="create">{{ t('hs_o_add') }}</button>
    </div>
    <div v-if="error" class="card errc" role="alert">
      <h2>{{ t('hs_o_errT') }}</h2><p class="mut">{{ lists ? error : t('hs_o_errP') }}</p>
      <button @click="load()">{{ t('hs_retry') }}</button>
    </div>
    <p v-else-if="!lists" class="mut" role="status">{{ t('loading') }}</p>
    <template v-else>
      <Suggestions v-if="scoutEnabled" @changed="load()" />
      <ListState v-if="!total" :list="[]" :title="t('hs_o_emptyT')" :text="t('hs_o_emptyP')">
        <button @click="create">{{ t('hs_o_add') }}</button>
        <p v-if="scoutEnabled" class="mut"><a class="link" href="#/scoutProfiles">{{ t('hs_o_setup') }}</a> {{ t('hs_o_setupTail') }}</p>
      </ListState>
      <template v-else>
        <nav class="tabs" role="tablist" :aria-label="t('hs_o_title')">
          <button v-for="s in tabs" :key="s" role="tab" :class="{ on: status === s }" :aria-selected="status === s" @click="status = s">{{ t(`initiativ_${s}`) }} <span class="num">{{ lists[s].length }}</span></button>
        </nav>
        <div class="card list">
          <p v-if="!lists[status].length" class="mut">{{ t('hs_o_tabEmpty') }}</p>
          <div v-for="target in lists[status]" :key="target.id" class="trow">
            <button class="grow open" @click="view(target)">
              <b>{{ target.company_name }}</b>
              <span class="mut">{{ target.occasions[0]?.text || target.reason || '' }}</span>
            </button>
            <span class="tag">{{ t(`initiativ_${target.status}`) }}</span>
            <button v-if="next[target.status]" @click="advance(target)">{{ t(next[target.status][1]) }}</button>
            <button v-else-if="target.status === 'ready'" @click="apply(target)">{{ t('initiativApply') }}</button>
            <button v-else @click="view(target)">{{ t('hs_o_view') }}</button>
          </div>
        </div>
      </template>
    </template>
  </div>
</template>

<style scoped>
.sphead p { margin: 0 0 12px; }
.errc { border-color: var(--err); margin-bottom: 12px; }
.errc h2 { margin: 0 0 4px; font-size: 18px; }
.num { background: var(--soft); border-radius: 99px; padding: 0 .45rem; font-size: 12px; margin-left: 2px; }
.tabs button.on { border-color: var(--fg); color: var(--fg); font-weight: 600; }
.list { padding: 0 14px; }
.list p { margin: 12px 0; }
.trow { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; padding: 10px 0; border-top: 1px solid var(--line); }
.trow:first-child { border-top: 0; }
.grow { flex: 1 1 14em; min-width: 0; }
button.open { display: flex; flex-direction: column; align-items: flex-start; border: 0; background: none; padding: 0; text-align: left; overflow-wrap: anywhere; }
</style>
