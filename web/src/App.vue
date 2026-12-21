<script setup>
import { ref, computed, watch, onMounted, onUnmounted } from 'vue';
import { api, session } from './api.js';
import { t, lang } from './i18n.js';
import { views as moduleViews } from './modules/index.js';
import Auth from './views/Auth.vue';
import Application from './views/Application.vue';
import Settings from './views/Settings.vue';
import General from './views/General.vue';
import Ai from './views/Ai.vue';
import Features from './views/Features.vue';
import Security from './views/Security.vue';
import Keys from './views/Keys.vue';
import Docs from './views/Docs.vue';
import SettingsNav from './SettingsNav.vue';
import { modulesOn } from './settings.js';
import Editor from './views/Editor.vue';
import NewApplication from './views/NewApplication.vue';
import TopBar from './TopBar.vue';
import SidePane from './SidePane.vue';
import { guard } from './guard.js';

const ICONS = {
  today: 'M3 11l9-8 9 8M5 10v10h14V10',
  applications: 'M3 9a2 2 0 012-2h14a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2zM8 7V5a2 2 0 012-2h4a2 2 0 012 2v2M3 13h18',
  find: 'M11 4a7 7 0 100 14 7 7 0 000-14M16 16l5 5',
  mail: 'M3 6h18v12H3zM3 7l9 7 9-7',
  settings: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 5a2 2 0 100 4 2 2 0 000-4M8 15a2 2 0 100 4 2 2 0 000-4',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  me: 'M12 4a4 4 0 100 8 4 4 0 000-8M4 21a8 8 0 0116 0',
  profiles: 'M12 4a8 8 0 100 16 8 8 0 000-16M12 8a4 4 0 100 8 4 4 0 000-8M12 11.5a.5.5 0 100 1 .5.5 0 000-1',
  calendar: 'M4 6a2 2 0 012-2h12a2 2 0 012 2v13a2 2 0 01-2 2H6a2 2 0 01-2-2zM4 10h16M8 3v4M16 3v4',
  reports: 'M4 20V4M4 20h16M8 16v-5M13 16V7M18 16v-8',
  samples: 'M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2zM8 14l3-3 2 2 3-3',
};
// areas in their order, with the order of their pages; others follow as their module lists them
const NAV = {
  today: ['today'],
  find: ['radar', 'targets'],
  applications: ['pipeline'],
  calendar: ['calendar'],
  reports: ['reports'],
  profiles: ['jobprofiles'],
  samples: ['samples'],
  me: ['me'],
  mail: ['inbox'],
  settings: ['settings'],
};
const PHONE = ['today', 'applications', 'profiles', 'me']; // bottom bar; everything else is under "more"
const WIDE = ['pipeline', 'table', 'calendar', 'editor', 'browser']; // boards, tables and the calendar use the full width, every other page stands centred

const hash = ref(location.hash);
addEventListener('hashchange', (event) => {
  // a view with unsaved work may refuse to be left: put its address back
  if (!guard.ok()) return history.replaceState(null, '', new URL(event.oldURL).hash || location.pathname);
  const from = new URL(event.oldURL).hash;
  if (location.hash.startsWith('#/studio/edit/') && !from.startsWith('#/studio/edit/')) sessionStorage.setItem('editorBack', from);
  hash.value = location.hash;
  document.querySelector('#more:popover-open')?.hidePopover();
});
const route = computed(() => hash.value.replace(/^#\/?/, '').split('/'));

const bare = computed(() => route.value[0] === 'cheatsheet'); // its own window: no navigation
const enabled = ref(null); // ids of the enabled modules
async function load() {
  const [settings, modules] = await Promise.all([api('/settings'), api('/modules')]);
  lang.value = settings.language;
  enabled.value = modulesOn.value = modules.filter((m) => m.enabled).map((m) => m.id);
}
onMounted(async () => {
  session.status = await api('/auth/status');
  lang.value = session.status.setup_required ? lang.value : session.status.language;
});
watch(() => session.status?.authenticated, (ok) => ok && load());
const mails = ref(0); // mail that belongs to no application yet: the number on the mailbox
async function countMails() {
  mails.value = enabled.value?.includes('postfach') ? (await api('/postfach/unassigned').catch(() => [])).length : 0;
}
watch(enabled, countMails);
onMounted(() => addEventListener('api:changed', countMails));
onUnmounted(() => removeEventListener('api:changed', countMails));
watch(lang, (l) => (document.documentElement.lang = l));

const views = computed(() => {
  const own = moduleViews.filter((v) => enabled.value?.includes(v.module));
  // settings leads its area: the gear opens it, not a module's page
  const core = [General, Ai, Docs, Features, Security, Keys].map((component, i) => ({ id: ['general', 'ai', 'docs', 'features', 'security', 'keys'][i], area: 'settings', component }));
  return [...own.filter((v) => v.area !== 'settings'), { id: 'settings', area: 'settings', component: Settings }, ...core, ...own.filter((v) => v.area === 'settings')];
});
const current = computed(() => {
  const [id, arg] = route.value;
  if (id === 'application') return { id, area: 'applications', component: Application, arg, step: route.value[2] };
  if (id === 'studio' && arg === 'edit') return { id: 'editor', area: 'editor', component: Editor, arg: route.value[2], step: route.value[3] };
  const view = views.value.find((v) => v.id === id);
  return view ? { ...view, arg, step: route.value[2] } : views.value[0];
});
const areas = computed(() => Object.entries(NAV).map(([id, order]) => {
  const at = (v) => (order.indexOf(v.id) + 1) || order.length + 1;
  // the settings subpages are reached from the start page and SettingsNav, not from the rail or "more"
  return { id, views: views.value.filter((v) => v.area === id && !v.hidden && (id !== 'settings' || v.id === 'settings')).sort((a, b) => at(a) - at(b)) };
}).filter((a) => a.views.length));
const sub = computed(() => areas.value.find((a) => a.id === current.value.area)?.views ?? []);
const rest = computed(() => areas.value.filter((a) => !PHONE.includes(a.id)));
// "Stelle erfassen": the form for a link; opening a page is the browser's globe in the top bar
const capture = computed(() => (views.value.some((v) => v.id === 'radar') ? '#/radar/add' : ''));
</script>

<template>
  <Auth v-if="session.status && !session.status.authenticated" />
  <template v-else-if="enabled">
    <nav v-if="!bare" class="rail" :aria-label="t('areas')">
      <div class="logo" title="Jobinator 3000" aria-hidden="true">j3</div>
      <a v-for="a in areas" :key="a.id" :href="`#/${a.views[0].id}`"
        :class="{ on: a.id === current.area, bottom: a.id === 'settings', wide: !PHONE.includes(a.id) }" :aria-current="a.id === current.area ? 'page' : undefined">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="ICONS[a.id]" /></svg>
        <i v-if="a.id === 'mail' && mails" class="no n" :aria-label="`${mails} ${t('mailsOpen')}`">{{ mails }}</i>
        <span>{{ t(`nav_${a.id}`) }}</span>
      </a>
      <button type="button" class="more" :class="{ on: !PHONE.includes(current.area) && current.area !== 'browser' }" popovertarget="more">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="ICONS.more" /></svg><i v-if="mails" class="no n" aria-hidden="true">{{ mails }}</i><span>{{ t('more') }}</span>
      </button>
    </nav>
    <nav v-if="!bare" id="more" popover :aria-label="t('more')">
      <a v-if="capture" :href="capture">{{ t('captureJob') }}</a>
      <template v-for="a in rest" :key="a.id">
        <b>{{ t(`nav_${a.id}`) }}</b>
        <a v-for="v in a.views" :key="v.id" :href="`#/${v.id}`" :class="{ on: v.id === current.id }">{{ t(v.id) }}<template v-if="v.id === 'inbox' && mails"> ({{ mails }})</template></a>
      </template>
    </nav>
    <SettingsNav v-if="!bare && current.area === 'settings' && current.id !== 'settings'" :current="current.id" />
    <aside v-if="!bare && sub.length > 1" class="sub" :class="{ wide: !PHONE.includes(current.area) }">
      <b>{{ t(`nav_${current.area}`) }}</b>
      <a v-for="v in sub" :key="v.id" :href="`#/${v.id}`" :class="{ on: v.id === current.id }">
        {{ t(v.id) }}
      </a>
    </aside>
    <main :class="{ wide: WIDE.includes(current.id) }">
      <TopBar v-if="current.id !== 'editor' && !bare" :capture="capture" />
      <component :is="current.component" :key="current.id + (current.arg ?? '') + (current.id === 'editor' ? current.step ?? '' : '')" :arg="current.arg" :step="current.step" :studio-enabled="enabled.includes('studio')" :postfach-enabled="enabled.includes('postfach')" :links-enabled="enabled.includes('links')" :gespraeche-enabled="enabled.includes('gespraeche')" :scout-enabled="enabled.includes('scout')" :recherche-enabled="enabled.includes('recherche')" @changed="load" />
    </main>
    <SidePane v-if="!bare" />
    <NewApplication />
  </template>
</template>
