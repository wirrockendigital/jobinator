<script setup>
import { ref, computed, watch, onMounted } from 'vue';
import { api, session } from './api.js';
import { t, lang } from './i18n.js';
import { views as moduleViews } from './modules/index.js';
import Auth from './views/Auth.vue';
import Application from './views/Application.vue';
import Settings from './views/Settings.vue';
import Editor from './views/Editor.vue';
import { guard } from './guard.js';

const ICONS = {
  today: 'M3 11l9-8 9 8M5 10v10h14V10',
  applications: 'M3 9a2 2 0 012-2h14a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2zM8 7V5a2 2 0 012-2h4a2 2 0 012 2v2M3 13h18',
  stimme: 'M12 3a3 3 0 013 3v5a3 3 0 01-6 0V6a3 3 0 013-3zM5 11a7 7 0 0014 0M12 18v3',
  settings: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 5a2 2 0 100 4 2 2 0 000-4M8 15a2 2 0 100 4 2 2 0 000-4',
};

const hash = ref(location.hash);
addEventListener('hashchange', (event) => {
  // a view with unsaved work may refuse to be left: put its address back
  if (!guard.ok()) return history.replaceState(null, '', new URL(event.oldURL).hash || location.pathname);
  hash.value = location.hash;
});
const route = computed(() => hash.value.replace(/^#\/?/, '').split('/'));

const enabled = ref(null); // ids of the enabled modules
async function load() {
  const [settings, modules] = await Promise.all([api('/settings'), api('/modules')]);
  lang.value = settings.language;
  enabled.value = modules.filter((m) => m.enabled).map((m) => m.id);
}
onMounted(async () => {
  session.status = await api('/auth/status');
  lang.value = session.status.setup_required ? lang.value : session.status.language;
});
watch(() => session.status?.authenticated, (ok) => ok && load());
watch(lang, (l) => (document.documentElement.lang = l));

const views = computed(() => {
  const own = moduleViews.filter((v) => enabled.value?.includes(v.module));
  // settings leads its area: the gear opens it, not a module's page
  return [...own.filter((v) => v.area !== 'settings'), { id: 'settings', area: 'settings', component: Settings }, ...own.filter((v) => v.area === 'settings')];
});
const current = computed(() => {
  const [id, arg] = route.value;
  if (id === 'application') return { id, area: 'applications', component: Application, arg };
  if (id === 'studio' && arg === 'edit') return { id: 'editor', area: 'editor', component: Editor, arg: route.value[2] };
  const view = views.value.find((v) => v.id === id);
  return view ? { ...view, arg } : views.value[0];
});
const areas = computed(() => ['today', 'applications', 'stimme', 'settings']
  .map((id) => ({ id, views: views.value.filter((v) => v.area === id) }))
  .filter((a) => a.views.length));
const sub = computed(() => areas.value.find((a) => a.id === current.value.area)?.views.filter((v) => !v.hidden) ?? []);
// on a phone the sub navigation scrolls sideways: keep the open entry in sight
watch([current, sub], () => document.querySelector('.sub a.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }), { flush: 'post' });
</script>

<template>
  <Auth v-if="session.status && !session.status.authenticated" />
  <template v-else-if="enabled">
    <nav class="rail" :aria-label="t('areas')">
      <div class="logo" title="Jobinator 3000" aria-hidden="true">j3</div>
      <a v-for="a in areas" :key="a.id" :href="`#/${a.views[0].id}`" :title="t(a.id)" :aria-label="t(a.id)"
        :class="{ on: a.id === current.area, bottom: a.id === 'settings' }" :aria-current="a.id === current.area ? 'page' : undefined">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="ICONS[a.id]" /></svg>
      </a>
    </nav>
    <aside v-if="sub.length > 1" class="sub">
      <b>{{ t(current.area) }}</b>
      <a v-for="v in sub" :key="v.id" :href="`#/${v.id}`" :class="{ on: v.id === current.id }">{{ t(v.id) }}</a>
    </aside>
    <main>
      <component :is="current.component" :key="current.id + (current.arg ?? '')" :arg="current.arg" :studio-enabled="enabled.includes('studio')" :postfach-enabled="enabled.includes('postfach')" :links-enabled="enabled.includes('links')" :gespraeche-enabled="enabled.includes('gespraeche')" @changed="load" />
    </main>
  </template>
</template>
