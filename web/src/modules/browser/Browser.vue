<script setup>
// The built-in browser (mockups/ui-entwurf-browser.html): open a job ad, see what Jobinator knows, check the fit, take it, apply.
// Mac app: the page itself in a <webview> (desktop/main.js keeps it apart). Web: the browser on the server, shown as a picture.
import { computed, nextTick, onMounted, ref, useTemplateRef, watch } from 'vue';
import { api } from '../../api.js';
import { t, fmt } from '../../i18n.js';
import { READ_PAGE, MARK_CSS, markPage } from './bookmarklet.js';
import { useRemote } from './remote.js';
import { job, recognized, recent, leave, read, show, check, take, applyNow, openForm, toggleSaved } from './job.js';
import JobPane from './JobPane.vue';
import BookmarkHelp from './BookmarkHelp.vue';

const inApp = /Electron/.test(navigator.userAgent);
const address = ref('');
const fail = ref(null); // { title, text }: the page could not be shown
const noBrowser = ref(false); // web without a browser on the server: only the bookmark works
const bookmark = ref(false);
const recentList = ref(recent());
const phase = computed(() => (noBrowser.value ? 'nobrowser' : fail.value ? 'error' : !job.url ? 'start' : job.page ? 'page' : 'loading'));
const host = (url) => URL.parse(url)?.hostname ?? url;
const unreachable = () => ({ title: t('bwErrTitle'), text: t('bwErrText').replace('{host}', host(job.url)) });
const notAllowed = (code) => ({ title: t('bwBlockedTitle'), text: t({ portal_off: 'agentPortalOff', blocked: 'bwBlocked' }[code] ?? 'agentAddressBad') });

onMounted(async () => {
  leave('');
  job.pane = null;
  job.toast = '';
  job.saved = await api('/browser/saved').catch(() => []);
});

// The same rule as local() in desktop/main.js, which enforces it (the server browser has its own). Here only to say so at once:
// a page main.js refuses just does not load, without an error event.
function local(url) {
  const host = (URL.parse(url)?.hostname ?? '').replace(/^\[|\]$/g, '').toLowerCase();
  return host === 'localhost' || /\.(localhost|local|ts\.net)$/.test(host) || /^(0|10|127)\.|^169\.254\.|^192\.168\.|^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|^172\.(1[6-9]|2\d|3[01])\./.test(host)
    || (host.includes(':') && /^(::1?$|f[cd]|fe[89ab]|::ffff:)/.test(host));
}
function go(input) {
  const text = String(input ?? '').trim();
  if (!text) return;
  const url = /^[a-z][a-z\d+.-]*:/i.test(text) ? text : `https://${text}`;
  if (!/^https?:\/\/[^/]/i.test(url)) return (fail.value = notAllowed());
  address.value = url;
  fail.value = null;
  noBrowser.value = false;
  leave(url);
  if (local(url)) return (fail.value = notAllowed('blocked'));
  return inApp ? open(url) : remoteGo(url);
}

// ---------- Mac app: the page in a webview
const wv = useTemplateRef('wv');
const first = ref(''); // the webview's src; every later address goes through loadURL
const nav = ref({ back: false, fwd: false });
function open(url) {
  if (!first.value) first.value = url;
  else wv.value.loadURL(url).catch(() => {}); // did-fail-load shows the error
}
function moved(url) {
  nav.value = { back: wv.value.canGoBack(), fwd: wv.value.canGoForward() };
  if (url === job.url && job.page) return;
  address.value = url;
  leave(url);
}
async function readPage() {
  if (fail.value) return;
  const page = await wv.value.executeJavaScript(READ_PAGE).catch(() => null);
  const url = wv.value.getURL(); // not the page's own word for it: a page could claim any address
  if (page && /^https?:/.test(url)) read({ ...page, url }).catch(() => {});
}
function failed(e) {
  if (!e.isMainFrame || e.errorCode === -3) return; // -3: stopped, e.g. by a new address
  fail.value = e.errorCode === -20 ? notAllowed('blocked') : unreachable(); // -20: refused by desktop/main.js (home network, this computer)
}
// the marks follow the switch, the fit and every newly read page
watch(() => [job.marks, job.fit, job.page], async () => {
  if (!inApp || !wv.value || !job.page) return;
  const reqs = job.marks && job.fit?.requirements ? job.fit.requirements : [];
  if (reqs.length) await wv.value.insertCSS(MARK_CSS).catch(() => {});
  wv.value.executeJavaScript(markPage(reqs)).catch(() => {});
});

// ---------- web: the browser on the server
const sid = ref('');
const remote = useRemote(() => sid.value);
async function remoteGo(url) {
  try {
    if (sid.value && !remote.gone.value) await api(`/browser/sessions/${sid.value}/input`, { method: 'POST', body: { type: 'goto', url } });
    else sid.value = (await api('/browser/sessions', { method: 'POST', body: { purpose: 'browse', start_url: url } })).id;
    remote.refresh();
  } catch (e) {
    if (e.message === 'browser_unavailable') noBrowser.value = true;
    else fail.value = ['public_url_required', 'portal_off'].includes(e.message) ? notAllowed(e.message) : unreachable();
  }
}
let pageTimer;
watch(() => remote.view.value.url, (url) => {
  if (!sid.value || !url || url === 'about:blank') return;
  if (!/^https?:/.test(url)) return (fail.value = unreachable());
  if (url !== job.url) { address.value = url; leave(url); }
  clearTimeout(pageTimer);
  const mine = sid.value;
  pageTimer = setTimeout(() => api(`/browser/sessions/${mine}/page`).then((page) => mine === sid.value && show(page)).catch(() => {}), 600);
});
watch(remote.gone, (gone) => { if (gone) fail.value = { title: t('agentGone'), text: t('bwGoneText') }; });

// ---------- the bar
const back = () => { fail.value = null; return inApp ? wv.value.goBack() : remote.send({ type: 'back' }); };
const forward = () => wv.value.goForward();
const reload = () => (fail.value ? go(job.url) : inApp ? wv.value.reload() : remote.send({ type: 'goto', url: job.url }));
const canBack = computed(() => (inApp ? nav.value.back : Boolean(sid.value) && phase.value !== 'start'));
const saved = computed(() => job.saved.some((e) => e.url === job.page?.url));

async function fitNow() {
  if (!recognized()) return openForm('take');
  job.pane = 'info';
  if (!job.fit || job.fit.error) check();
  await nextTick();
  document.getElementById('bw-fit')?.scrollIntoView({ block: 'start' });
}
const actions = computed(() => {
  const dim = !recognized(), find = job.look?.find, app = job.look?.application;
  return [
    { id: 'fit', label: t('bwFit'), dim, run: fitNow },
    { id: 'take', label: t('bwTake'), short: t('bwTakeShort'), dim, off: !dim && Boolean(find || app), tip: t('bwTakenTip'), run: () => (dim ? openForm('take') : take()) },
    { id: 'apply', label: t('bwApply'), aria: t('bwApplyLabel'), dim, p: !dim, off: !dim && Boolean(app), tip: t('bwAppliedTip'), run: () => (dim ? openForm('apply') : applyNow()) },
  ];
});
const togglePane = () => { job.pane = job.pane === 'info' ? null : 'info'; };
</script>

<template>
  <div class="bw">
    <h1 class="vh">{{ t('browser') }}</h1>
    <div class="bw-chrome">
      <button type="button" class="bw-ib" :disabled="!canBack" :aria-label="t('bwBack')" :title="t('bwBack')" @click="back">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg></button>
      <button v-if="inApp" type="button" class="bw-ib bw-fwd" :disabled="!nav.fwd" :aria-label="t('bwFwd')" :title="t('bwFwd')" @click="forward">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18l6-6-6-6" /></svg></button>
      <button type="button" class="bw-ib bw-reload" :disabled="!job.url" :aria-label="t('bwReload')" :title="t('bwReload')" @click="reload">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5" /></svg></button>
      <form class="bw-addr" role="search" @submit.prevent="go(address)">
        <label class="vh" for="bw-addr">{{ t('bwAddr') }}</label>
        <input id="bw-addr" v-model="address" type="text" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="go" :placeholder="t('bwAddrPh')" @focus="$event.target.select()" />
        <button v-if="job.page" type="button" class="bw-ib" :aria-pressed="saved" :aria-label="saved ? t('bwUnsave') : t('bwSave')" :title="saved ? t('bwUnsave') : t('bwSave')" @click="toggleSaved">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h12v18l-6-4-6 4z" :fill="saved ? 'currentColor' : 'none'" /></svg></button>
        <button v-if="phase === 'start'" class="btn bw-sm">{{ t('bwOpen') }}</button>
      </form>
      <template v-if="phase === 'page'">
        <span class="bw-found" :class="{ no: !recognized() }"><i />{{ t(recognized() ? 'bwFound' : 'bwNotFound') }}</span>
        <div class="bw-acts">
          <button v-for="a in actions" :key="a.id" type="button" :class="{ p: a.p && !a.off, dim: a.dim }" :disabled="a.off || job.busy" :title="a.off ? a.tip : undefined" :aria-label="a.aria" @click="a.run">{{ a.label }}</button>
        </div>
        <button v-if="recognized()" type="button" class="bw-ib bw-side" :aria-pressed="job.pane === 'info'" :aria-label="t(job.pane === 'info' ? 'bwPaneClose' : 'bwPaneOpen')" :title="t(job.pane === 'info' ? 'bwPaneClose' : 'bwPaneOpen')" @click="togglePane">
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M14 4v16" /></svg></button>
      </template>
    </div>
    <div v-if="!inApp && sid && ['page', 'loading'].includes(phase)" class="bw-webnote">
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 11v6M12 7.5v.5" /></svg>
      <p>{{ t('bwWebNote') }}<span class="bw-wide">{{ ' ' + t('bwWebNoteFast') }}</span></p>
      <button type="button" class="link bw-wide" :aria-expanded="bookmark" @click="bookmark = !bookmark">{{ t('bwBookmarkSetup') }}</button>
    </div>
    <BookmarkHelp v-if="bookmark && !inApp && sid" class="bw-webbm" />

    <div class="bw-work">
      <div class="bw-view">
        <!-- the page in the Mac app: its own partition, no Node, only http(s) (desktop/main.js) -->
        <webview v-if="inApp && first" ref="wv" class="bw-page" :src="first" partition="persist:browse" allowpopups
          @did-navigate="moved($event.url)" @did-navigate-in-page="$event.isMainFrame && (moved($event.url), readPage())" @dom-ready="readPage" @did-fail-load="failed" />
        <div v-if="!inApp && sid && !remote.gone.value" class="bw-remote">
          <div class="bw-shotlbl">{{ t('bwShotLabel') }}</div>
          <img class="bw-shot" tabindex="0" :src="remote.frame()" :alt="t('agentShot')" @click="remote.click" @wheel.prevent="remote.wheel" @keydown="remote.keydown" />
        </div>

        <div v-if="phase === 'start'" class="bw-blank">
          <div class="bw-inner">
            <div class="card bw-empty"><h2>{{ t('bwStartTitle') }}</h2><p>{{ t('bwStartText') }}</p></div>
            <div v-if="recentList.length" class="bw-lst">
              <h3>{{ t('bwRecent') }}</h3>
              <div class="card bw-rows">
                <button v-for="e in recentList" :key="e.url" type="button" class="bw-lrow" @click="go(e.url)">
                  <b>{{ e.title || host(e.url) }}</b><span class="mut">{{ [e.company_name, host(e.url)].filter(Boolean).join(' · ') }}</span><span class="r">{{ fmt(e.at) }}</span></button>
              </div>
            </div>
            <div v-if="job.saved.length" class="bw-lst">
              <h3>{{ t('bwLater') }}</h3>
              <div class="card bw-rows">
                <button v-for="e in job.saved" :key="e.url" type="button" class="bw-lrow" @click="go(e.url)">
                  <b>{{ e.title || host(e.url) }}</b><span class="mut">{{ [e.company_name, host(e.url)].filter(Boolean).join(' · ') }}</span><span class="r">{{ t('bwSavedAt') }} {{ fmt(e.saved_at) }}</span></button>
              </div>
            </div>
            <details class="adv bw-lst">
              <summary>{{ t('bwBookmarkTitle') }}</summary>
              <BookmarkHelp />
            </details>
          </div>
        </div>
        <div v-else-if="phase === 'loading' && !inApp" class="bw-blank bw-over"><p class="mut bw-inner" role="status">{{ t('loading') }}</p></div>
        <div v-else-if="phase === 'error'" class="bw-blank bw-over">
          <div class="bw-inner">
            <div class="card bw-err" role="alert">
              <h2>⚠ {{ fail.title }}</h2><p>{{ fail.text }}</p>
              <div class="bw-row"><button type="button" @click="reload">{{ t('bwRetry') }}</button><button type="button" class="link" @click="openForm('take')">{{ t('bwSelf') }}</button></div>
            </div>
          </div>
        </div>
        <div v-else-if="phase === 'nobrowser'" class="bw-blank bw-over">
          <div class="bw-inner"><div class="card bw-empty"><h2>{{ t('bwNoBrowserTitle') }}</h2><p>{{ t('bwNoBrowserText') }}</p><BookmarkHelp /></div></div>
        </div>
      </div>
      <JobPane v-if="job.pane === 'form' || (job.pane && !fail)" @go="go" />
      <div v-if="job.toast || (job.error && !job.pane)" class="bw-toast" :role="job.error ? 'alert' : 'status'">
        <span>{{ job.error || t(job.toast === 'saved' ? 'bwSavedToast' : 'bwTakenToast') }}</span>
        <a v-if="job.toast === 'taken' && !job.error" class="link" href="#/radar">{{ t('bwOpenIt') }}</a>
        <button type="button" class="bw-x" :aria-label="t('bwCloseMsg')" @click="job.toast = ''; job.error = ''">×</button>
      </div>
    </div>

    <div v-if="phase === 'page'" class="bw-abar" role="group" :aria-label="t('bwActions')">
      <button v-if="recognized()" type="button" class="bw-info" :aria-label="t('bwPaneOpen')" @click="job.pane = 'info'">
        <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M14 4v16" /></svg><span>{{ t('bwInfos') }}</span></button>
      <button v-for="a in actions" :key="a.id" type="button" :class="{ p: a.p && !a.off, dim: a.dim }" :disabled="a.off || job.busy" :title="a.off ? a.tip : undefined" :aria-label="a.aria" @click="a.run">{{ a.short ?? a.label }}</button>
    </div>
  </div>
</template>
