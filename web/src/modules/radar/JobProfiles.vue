<script setup>
import { computed, onMounted, ref } from 'vue';
import { api } from '../../api.js';
import { t, plural } from '../../i18n.js';
import { openPane } from '../../pane.js';
import ListState from '../../ListState.vue';
import ProfilePanel from './ProfilePanel.vue';
import { whereText, lateralText, jobProfiles } from './jp.js';

const profiles = ref(null), error = ref('');
const load = async () => { profiles.value = jobProfiles(await api('/radar/profiles')); };
onMounted(() => load().catch((e) => { error.value = e.text; }));
const sorted = computed(() => profiles.value && [...profiles.value].sort((a, b) => Number(b.active) - Number(a.active)));
const create = () => openPane(ProfilePanel, { title: t('jpNew'), sheet: true, onSaved: load });
const chips = (p) => [whereText(p), lateralText(p)].filter(Boolean);
</script>

<template>
  <div>
    <div class="sphead"><h1>{{ t('jobprofiles') }}</h1><button v-if="profiles?.length" class="btn p" @click="create">{{ t('jpNew') }}</button></div>
    <p class="mut lead">{{ t('jpLead') }}</p>
    <p v-if="error" role="alert" class="errm">{{ error }}</p>
    <ListState :list="profiles" :title="t('jpEmptyTitle')" :text="t('jpEmpty')" :failed="!!error"><button class="p" @click="create">{{ t('jpNew') }}</button></ListState>
    <div v-if="sorted?.length" class="grid">
      <a v-for="p in sorted" :key="p.id" class="card jpc" :href="`#/jobprofile/${p.id}`">
        <span class="top"><b>{{ p.name }}</b><span class="st" :class="{ on: p.active }">{{ p.active ? '● ' : '' }}{{ t(p.active ? 'jpOn' : 'jpOff') }}</span></span>
        <span v-if="p.description" class="mut">{{ p.description }}</span>
        <span class="chipline"><span v-for="c in chips(p)" :key="c" class="chip">{{ c }}</span></span>
        <span class="foot mut">
          <span>{{ plural(p.counts.finds, t('jpFind1'), t('jpFindN')) }}</span>
          <span>{{ plural(p.counts.applications, t('jpApp1'), t('jpAppN')) }}</span>
          <span>{{ plural(p.counts.samples, t('jpSample1'), t('jpSampleN')) }}</span>
        </span>
      </a>
      <button class="card newcard" @click="create"><b>＋ {{ t('jpNew') }}</b><span class="mut">{{ t('jpNewSub') }}</span></button>
    </div>
  </div>
</template>

<style scoped>
.lead { margin: 0 0 14px; }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 12px; }
.jpc { display: flex; flex-direction: column; gap: 8px; min-width: 0; text-decoration: none; color: inherit; }
.jpc:hover { border-color: var(--acc); }
.top { display: flex; justify-content: space-between; gap: 8px; align-items: baseline; }
.top b { font-size: 16px; overflow-wrap: anywhere; }
.st { color: var(--mut); font-size: 13px; font-weight: 600; white-space: nowrap; }
.st.on { color: var(--ok); }
.chipline { margin-top: 0; }
.foot { display: flex; flex-wrap: wrap; gap: 4px 14px; margin-top: auto; padding-top: 8px; border-top: 1px solid var(--line); font-size: 13px; }
.newcard { display: flex; flex-direction: column; border-style: dashed; background: none; justify-content: center; align-items: center; text-align: center; gap: 4px; min-height: 90px; }
</style>
