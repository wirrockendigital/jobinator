<script setup>
// The start page of the settings: groups with one row each (icon, title, one sentence, status), and at most one banner.
import { computed, onMounted, ref } from 'vue';
import { api, session } from '../api.js';
import { t, lang } from '../i18n.js';
import { groups } from '../settings.js';
import { closePane } from '../pane.js';
import { ready, appOf } from '../editor.js';

const d = ref(null); // what the rows need to show their status; each part is null where it is not available
const get = (path) => api(path).catch(() => null);
onMounted(async () => {
  closePane();
  const [profiles, sites, ba, alerts, ai, scout, accounts, dav, links, hooks, modules, keys, sync, docs] = await Promise.all(
    ['/radar/profiles', '/quellen/sites', '/quellen/ba', '/quellen/alerts', '/ai', '/scout/profiles', '/postfach/accounts', '/dav/settings', '/links/settings', '/automation/hooks', '/modules', '/keys', '/abgleich/status', '/editor'].map(get));
  d.value = { profiles, sites, ba, alerts, ai, scout, accounts, dav, links, hooks, modules, keys, sync, docs };
});

const aiState = computed(() => {
  const ai = d.value?.ai;
  if (!ai) return null;
  if (ai.litellm_ready || ai.claude.signed_in) return ai.claude.signed_in ? 'in' : 'own';
  return ai.claude.available ? 'out' : 'none';
});
const mailBroken = computed(() => d.value?.accounts?.some((a) => a.last_error || !a.has_password));
const banner = computed(() => {
  if (aiState.value === 'out') return { text: 'set_bannerAi', lead: 'set_bannerAiLead', to: '#/ai', button: 'set_fixAi' };
  if (mailBroken.value) return { text: 'set_bannerMail', lead: 'set_bannerMailLead', to: '#/accounts', button: 'set_reconnect' };
  return null;
});
const n = (list, one, many) => (list?.length === 1 ? `1 ${t(one)}` : `${list?.length ?? 0} ${t(many)}`);
const features = computed(() => d.value?.modules?.filter((m) => !m.alwaysOn && m.id !== 'verwaltung') ?? []);

// { text, warn, ok }: warn and ok add a word-and-symbol, never colour alone
function status(id) {
  const x = d.value;
  if (!x) return {};
  const none = { text: t('set_none') };
  switch (id) {
    case 'jobprofiles': { const a = x.profiles?.filter((p) => p.active) ?? []; return !a.length ? none : { text: `${a.length} ${t('set_active')}` }; }
    case 'sources': return x.sites?.length || x.ba?.length ? { text: [x.sites?.length && n(x.sites, 'set_site', 'set_sites'), x.ba?.length && n(x.ba, 'set_baOne', 'set_baMany')].filter(Boolean).join(' · ') } : none;
    case 'alerts': return { text: x.alerts?.length ? n(x.alerts, 'set_alertOne', 'set_alertMany') : t('set_none') };
    case 'ai': return { in: { ok: true, text: t('set_aiIn') }, own: { ok: true, text: t('set_aiOwn') }, out: { warn: true, text: t('set_aiOut') }, none }[aiState.value] ?? {};
    case 'docs': {
      const e = x.docs;
      if (!e?.default) return none;
      if (!ready(e, e.default)) return { warn: true, text: t(e.default === 'app' ? 'ed_st_appGone' : 'ed_st_wcGone') };
      return { text: e.default === 'app' ? appOf(e) : t(`ed_st_${e.default}`) };
    }
    case 'scoutProfiles': return x.scout?.length ? { text: n(x.scout, 'set_ruleOne', 'set_ruleMany') } : none;
    case 'accounts': return !x.accounts?.length ? none : mailBroken.value ? { warn: true, text: t('set_disconnected') } : { ok: true, text: t('set_connected'), extra: ` · ${x.accounts[0].address}${x.accounts.length > 1 ? ` +${x.accounts.length - 1}` : ''}` };
    case 'davSettings': return x.dav?.last_error ? { warn: true, text: t('set_error') } : x.dav?.has_password && (x.dav.event_url || x.dav.task_url || x.dav.book_url) ? { ok: true, text: t('set_connected') } : none;
    case 'linksSettings': return x.links?.last_error ? { warn: true, text: t('set_error') } : x.links?.has_key ? { ok: true, text: t('set_setUp') } : none;
    case 'automation': { const a = x.hooks?.filter((h) => h.active) ?? []; return a.length ? { text: `${a.length} ${t('set_active')}` } : none; }
    case 'general': return { text: lang.value === 'de' ? 'Deutsch' : 'English' };
    case 'features': return features.value.length ? { text: `${features.value.filter((m) => m.enabled).length} ${t('set_of')} ${features.value.length} ${t('set_on')}` } : {};
    case 'security': return { text: t(session.status?.desktop ? 'set_secNoLogin' : 'set_sec2fa') };
    case 'keys': return { text: x.keys?.length ? n(x.keys, 'set_keyOne', 'set_keyMany') : t('set_noKeys') };
    case 'abgleich': return x.sync?.last_error ? { warn: true, text: t('set_error') } : x.sync?.role === 'client' ? { ok: true, text: t('set_connected') } : x.sync?.role === 'hub' ? { text: n({ length: x.sync.devices }, 'set_deviceOne', 'set_deviceMany') } : x.sync ? { text: t('set_syncAlone') } : {};
    default: return {};
  }
}
</script>

<template>
  <div class="sp">
    <div class="sphead"><h1>{{ t('settings') }}</h1></div>
    <div v-if="banner" class="banner" role="status">
      <span><b>{{ t(banner.text) }}</b> {{ t(banner.lead) }}</span>
      <a class="btn p" :href="banner.to">{{ t(banner.button) }}</a>
    </div>
    <section v-for="g in groups()" :key="g.id" class="sgroup">
      <h2>{{ t(`set_g_${g.id}`) }}</h2>
      <div class="card tiles">
        <a v-for="r in g.rows" :key="r.id" class="tile" :href="`#/${r.id}`">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="r.icon" /></svg>
          <span class="tt"><b>{{ t(`set_${r.id}`) }}</b><span class="mut">{{ t(`set_${r.id}_d`) }}</span></span>
          <span class="st" :class="{ ok: status(r.id).ok, warn: status(r.id).warn }">{{ status(r.id).ok ? '● ' : status(r.id).warn ? '⚠ ' : '' }}{{ status(r.id).text }}<span class="x">{{ status(r.id).extra }}</span></span>
          <span class="ch" aria-hidden="true">›</span>
        </a>
      </div>
    </section>
  </div>
</template>
