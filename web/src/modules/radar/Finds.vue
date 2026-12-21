<script setup>
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { api } from '../../api.js';
import { t } from '../../i18n.js';
import { openPane } from '../../pane.js';
import ListState from '../../ListState.vue';
import FindCard from './FindCard.vue';
import FindCapture from './FindCapture.vue';
import PortalSearch from './PortalSearch.vue';

const props = defineProps({ arg: { type: String, default: '' } }); // 'add': the capture button of the top bar opens the panel
const tabs = ['new', 'kept', 'dismissed']; // taken finds live on as applications
const lists = ref(null); // { new: [], kept: [], dismissed: [] }
const error = ref('');
const busy = ref(false);
const tab = ref('new');
const selId = ref(null);
const detailOpen = ref(false); // phone: the detail covers the list
const review = ref(false); // "go through new ones": one job at a time
const skipped = ref([]);
const later = ref('kept'); // list shown under the review card

async function load() {
  lists.value = Object.fromEntries(await Promise.all(tabs.map(async (s) => [s, await api(`/radar/finds?status=${s}`)])));
}
async function run(action) {
  if (busy.value) return;
  busy.value = true; error.value = '';
  try { if (action) await action(); await load(); } catch (e) { error.value = e.text ?? t('radarError'); } finally { busy.value = false; }
}
const capture = () => openPane(FindCapture, { title: t('hs_c_title'), sheet: true, onSaved: async () => { tab.value = 'new'; await load(); } });
// the capture panel may outlive this page (#/radar/add → #/radar mounts it anew): reload on any save
const reload = () => load().catch(() => {});
onUnmounted(() => removeEventListener('api:changed', reload));
onMounted(() => {
  addEventListener('api:changed', reload);
  run();
  if (props.arg === 'add') { capture(); location.hash = '#/radar'; } // leave #/radar/add so the capture button opens it again
});

const total = computed(() => (lists.value ? tabs.reduce((n, s) => n + lists.value[s].length, 0) : null));
const list = computed(() => lists.value?.[tab.value] ?? null);
const sel = computed(() => list.value?.find((f) => f.id === selId.value) ?? list.value?.[0]);
const queue = computed(() => { // new jobs, skipped ones at the end
  const n = lists.value?.new ?? [];
  return [...n.filter((f) => !skipped.value.includes(f.id)), ...n.filter((f) => skipped.value.includes(f.id))];
});
const pick = (f) => { selId.value = f.id; detailOpen.value = true; };
const setTab = (s) => { tab.value = s; selId.value = null; detailOpen.value = false; };
const word = (n) => t(n >= 85 ? 'hs_fit_a' : n >= 70 ? 'hs_fit_b' : n >= 55 ? 'hs_fit_c' : 'hs_fit_d');
const tone = (n) => (n === null ? 'm' : n >= 70 ? 'ok' : n >= 55 ? 'w' : 'm');

const patch = (f, body) => run(() => api(`/radar/finds/${f.id}`, { method: 'PATCH', body })).then(() => { detailOpen.value = false; });
const keep = (f) => patch(f, { status: 'kept' });
const dismiss = (f, reason) => patch(f, { status: 'dismissed', dismiss_reason: reason });
const revert = (f) => patch(f, { status: 'new' });
const company = (f, name) => run(() => api(`/radar/finds/${f.id}`, { method: 'PATCH', body: { company_name: name } }));
const rescore = (f) => run(() => api(`/radar/finds/${f.id}/score`, { method: 'POST' }));
const take = (f) => run(async () => { const taken = await api(`/radar/finds/${f.id}/take`, { method: 'POST' }); location.hash = `#/application/${taken.application_id}/uebersicht`; });
const skip = (f) => skipped.value.push(f.id);
const open = (f) => { review.value = false; tab.value = f.status; selId.value = f.id; detailOpen.value = true; };
</script>

<template>
  <div class="finds">
    <div class="sphead">
      <div><h1>{{ t('radarTitle') }}</h1><p class="mut">{{ t('hs_f_lead') }}</p></div>
      <span class="head2">
        <button v-if="total" @click="review = !review">{{ review ? t('hs_f_list') : t('hs_f_review') }}</button>
        <button @click="openPane(PortalSearch, { title: t('hs_p_title'), sheet: true })">{{ t('hs_f_portal') }}</button>
        <button class="p" @click="capture">{{ t('hs_f_capture') }}</button>
      </span>
    </div>
    <div v-if="error" class="card errc" role="alert">
      <h2>{{ t('hs_f_errT') }}</h2><p class="mut">{{ lists ? error : t('hs_f_errP') }}</p>
      <button @click="run()">{{ t('hs_retry') }}</button>
    </div>
    <p v-else-if="!lists" class="mut" role="status">{{ t('loading') }}</p>
    <ListState v-else-if="!total" :list="[]" :title="t('hs_f_emptyT')" :text="t('hs_f_emptyP')"><a class="btn" href="#/sources">{{ t('hs_f_emptyBtn') }}</a></ListState>

    <template v-else-if="review">
      <section class="card stack">
        <template v-if="queue.length">
          <div class="sech"><span>{{ t('hs_r_title').replace('{n}', queue.length) }}</span><button v-if="queue.length > 1" class="link" @click="skip(queue[0])">{{ t('hs_r_skip') }}</button></div>
          <FindCard :key="queue[0].id" :find="queue[0]" :busy="busy" review @take="take(queue[0])" @keep="keep(queue[0])" @dismiss="dismiss(queue[0], $event)"
            @company="company(queue[0], $event)" @rescore="rescore(queue[0])" />
        </template>
        <div v-else class="done"><h2>{{ t('hs_r_done') }}</h2><p class="mut">{{ t('hs_r_doneP') }}</p></div>
      </section>
      <h3>{{ t('hs_r_next') }}</h3>
      <nav class="tabs"><button v-for="s in ['kept', 'dismissed']" :key="s" :class="{ on: later === s }" :aria-pressed="later === s" @click="later = s">{{ t(`radar_${s}`) }} <span class="num">{{ lists[s].length }}</span></button></nav>
      <div class="card flist">
        <p v-if="!lists[later].length" class="mut">{{ t('hs_f_tabEmpty') }}</p>
        <button v-for="f in lists[later]" :key="f.id" class="srow" @click="open(f)">
          <span class="t">{{ f.title }}</span><span class="m">{{ f.company_name || t('hs_f_noCompany') }}<template v-if="f.location"> · {{ f.location }}</template></span>
          <span v-if="f.score !== null" class="r" :class="tone(f.score)"><b>{{ f.score }}</b> {{ word(f.score) }}</span>
        </button>
      </div>
    </template>

    <template v-else>
      <nav class="tabs" role="tablist" :aria-label="t('radarTitle')">
        <button v-for="s in tabs" :key="s" role="tab" :class="{ on: tab === s }" :aria-selected="tab === s" @click="setTab(s)">{{ t(`radar_${s}`) }} <span class="num">{{ lists[s].length }}</span></button>
      </nav>
      <div class="split" :class="{ open: detailOpen }">
        <div class="card flist">
          <p v-if="!list.length" class="mut">{{ t('hs_f_tabEmpty') }}</p>
          <button v-for="f in list" :key="f.id" class="srow" :class="{ sel: sel?.id === f.id }" :aria-current="sel?.id === f.id" @click="pick(f)">
            <span class="t">{{ f.title }}</span>
            <span class="m">{{ f.company_name || t('hs_f_noCompany') }}<template v-if="f.location"> · {{ f.location }}</template></span>
            <span class="r" :class="tone(f.score)"><template v-if="f.score !== null"><b>{{ f.score }}</b> {{ word(f.score) }}</template><span v-else>{{ t('hs_fit_none') }}</span>
              <span v-if="f.sources[0]" class="mut"><br>{{ t(`radarSource_${f.sources[0].source}`) }}</span></span>
          </button>
        </div>
        <div class="card det">
          <button class="back" @click="detailOpen = false">‹ {{ t('hs_f_back') }}</button>
          <FindCard v-if="sel" :key="sel.id" :find="sel" :busy="busy" @take="take(sel)" @keep="keep(sel)" @dismiss="dismiss(sel, $event)" @revert="revert(sel)"
            @company="company(sel, $event)" @rescore="rescore(sel)" />
          <p v-else class="mut">{{ t('hs_f_pick') }}</p>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.sphead p { margin: 0 0 12px; }
.head2 { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.errc { border-color: var(--err); margin-bottom: 12px; }
.errc h2 { margin: 0 0 4px; font-size: 18px; }
.num { background: var(--soft); border-radius: 99px; padding: 0 .45rem; font-size: 12px; margin-left: 2px; }
.tabs button.on { border-color: var(--fg); color: var(--fg); font-weight: 600; }
.split { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr); gap: 16px; align-items: start; }
.flist { padding: 0; overflow: hidden; }
.flist p { margin: 12px 14px; }
.srow { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 2px 12px; width: 100%; text-align: left; border: 0; border-top: 1px solid var(--line); border-radius: 0; padding: 10px 14px; background: none; }
.srow:first-child { border-top: 0; }
.srow.sel { background: var(--soft); }
.srow .t { font-weight: 600; overflow-wrap: anywhere; }
.srow .m { grid-column: 1; color: var(--mut); overflow-wrap: anywhere; }
.srow .r { grid-column: 2; grid-row: 1 / span 2; text-align: right; font-size: 12.5px; }
.srow .r b { font-size: 16px; }
.ok { color: var(--ok); } .w { color: var(--warn); } .m { color: var(--mut); }
.det { position: sticky; top: 12px; }
.det .back { display: none; }
.stack { margin-bottom: 24px; }
.sech { display: flex; justify-content: space-between; align-items: baseline; font-weight: 600; margin-bottom: 8px; }
.done { text-align: center; padding: 20px 0; }
.done h2 { margin: 0 0 4px; font-size: 18px; }
h3 { margin: 16px 0 8px; }
@media (max-width: 760px) {
  .split { grid-template-columns: minmax(0, 1fr); }
  .det { display: none; }
  .split.open .det { display: block; position: fixed; inset: 0; z-index: 30; overflow-y: auto; border-radius: 0; padding: 12px 14px calc(24px + env(safe-area-inset-bottom)); }
  .det .back { display: block; border: 0; background: none; padding: 8px 0 12px; color: var(--mut); }
}
</style>
