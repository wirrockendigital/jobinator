<script setup>
import { onMounted, onUnmounted, ref } from 'vue';
import { api } from '../../api.js';
import { fmt, t } from '../../i18n.js';
import ListState from '../../ListState.vue';

const status = ref('new');
const suggestions = ref(null);
const profiles = ref(null);
const error = ref('');
const busy = ref(false);
const running = ref(null);
let refreshTimer;
onUnmounted(() => clearTimeout(refreshTimer));
const tabs = ['new', 'kept', 'dismissed', 'taken'];

async function update(action, tab = status.value) {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    if (action) await action();
    [suggestions.value, profiles.value] = await Promise.all([
      api(`/scout/suggestions?status=${tab}`),
      api('/scout/profiles'),
    ]);
    status.value = tab;
  } catch (e) {
    error.value = e.text;
  } finally {
    busy.value = false;
  }
}
onMounted(() => update());

function search(profile) {
  return update(async () => {
    await api(`/scout/profiles/${profile.id}/run`, { method: 'POST' });
    running.value = profile.id;
    const previous = profile.last_run_at;
    const refresh = async () => {
      try {
        const list = await api('/scout/profiles');
        profiles.value = list;
        if (!list.find((p) => p.id === profile.id) || list.find((p) => p.id === profile.id).last_run_at !== previous) {
          running.value = null;
          await update();
        } else refreshTimer = setTimeout(refresh, 2000);
      } catch (e) { running.value = null; error.value = e.text; }
    };
    refreshTimer = setTimeout(refresh, 2000);
  }, 'new');
}

function change(id, next) {
  return update(() => api(`/scout/suggestions/${id}`, { method: 'PATCH', body: { status: next } }));
}

function take(item) {
  return update(async () => {
    await api(`/scout/suggestions/${item.id}`, { method: 'PATCH', body: { name: item.name } });
    await api(`/scout/suggestions/${item.id}/take`, { method: 'POST' });
  }, 'taken');
}
</script>

<template>
  <div>
    <h1>{{ t('scout') }}</h1>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-if="running" role="status">{{ t('scoutStarted') }}</p>
    <section v-if="profiles?.length" class="card" :aria-label="t('scoutProfiles')">
      <div v-for="profile in profiles" :key="profile.id" class="search-profile">
        <div>
          <b>{{ profile.name }}</b>
          <div class="mut">{{ profile.place }} · {{ profile.radius_km }} km
            <template v-if="!profile.active"> · {{ t('radarInactive') }}</template>
            <template v-if="profile.last_run_at"> · {{ t('scoutLastRun') }} {{ fmt(profile.last_run_at) }}</template>
          </div>
          <p v-if="profile.last_error" class="mut">{{ t(profile.last_error) }}</p>
        </div>
        <button :disabled="busy || !!running" @click="search(profile)">{{ t('scoutRun') }}</button>
      </div>
    </section>
    <p v-else-if="profiles"><a class="btn" href="#/scoutProfiles">{{ t('scoutNewProfile') }}</a></p>

    <nav class="tabs" :aria-label="t('scout')">
      <button v-for="tab in tabs" :key="tab" :class="{ on: status === tab }" :aria-pressed="status === tab"
        :disabled="busy" @click="update(null, tab)">{{ t(`radar_${tab}`) }}</button>
    </nav>
    <ListState :list="suggestions" :text="t('noSuggestions')" :failed="!!error"><a class="btn" href="#/scoutProfiles">{{ t('scoutProfiles') }}</a></ListState>
    <article v-for="item in suggestions" :key="item.id" class="card suggestion">
      <h3 v-if="item.status === 'taken'">{{ item.name }}</h3>
      <label v-else>{{ t('name') }} <input v-model.trim="item.name" required maxlength="500" /></label>
      <p v-if="item.address" class="mut">{{ item.address }}</p>
      <p v-if="item.website"><a :href="item.website" target="_blank" rel="noopener noreferrer">{{ item.website }}</a></p>
      <p>
        <b v-if="item.fit !== null">{{ t('scoutFit') }} {{ item.fit }} / 100</b>
        {{ item.fit === null && item.reason === 'Bewertung fehlgeschlagen' ? t('scoutRatingFailed') : item.reason }}
      </p>
      <template v-if="item.occasions.length">
        <h4>{{ t('scoutOccasions') }}</h4>
        <ul><li v-for="(occasion, index) in item.occasions" :key="index">
          <a :href="occasion.url" target="_blank" rel="noopener noreferrer">{{ occasion.text }}</a>
        </li></ul>
      </template>
      <template v-if="item.contacts.length">
        <h4>{{ t('scoutContacts') }}</h4>
        <ul><li v-for="(contact, index) in item.contacts" :key="index">
          {{ contact.name }}<template v-if="contact.role"> · {{ contact.role }}</template>
          · <a :href="contact.url" target="_blank" rel="noopener noreferrer">{{ t('scoutSource') }}</a>
        </li></ul>
      </template>
      <div v-if="item.status !== 'taken'" class="inline">
        <button v-if="item.status !== 'kept'" :disabled="busy" @click="change(item.id, 'kept')">{{ t('radarKeep') }}</button>
        <button v-if="item.status !== 'dismissed'" :disabled="busy" @click="change(item.id, 'dismissed')">{{ t('radarDismiss') }}</button>
        <button class="p" :disabled="busy || !item.name.trim()" @click="take(item)">{{ t('radarTake') }}</button>
      </div>
    </article>
  </div>
</template>

<style scoped>
.card { margin-bottom: 12px; min-width: 0; overflow-wrap: anywhere; }
.search-profile { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
.search-profile + .search-profile { border-top: 1px solid var(--line); margin-top: 8px; padding-top: 8px; }
p { margin: 0 0 8px; }
p b { margin-right: .4rem; }
h4 { margin: 8px 0 4px; }
ul { padding-left: 1.25rem; margin-top: 0; }
.inline { margin-bottom: 0; }
</style>
