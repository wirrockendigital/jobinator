<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { api } from '../../api.js';
import { pane } from '../../pane.js';
import CompanyLookup from '../browser/CompanyLookup.vue';
import { t, fmt, month, errText, lang } from '../../i18n.js';

const props = defineProps({ application: Object, company: Object });
const TOPICS = ['profile', 'culture', 'benefits', 'contacts', 'press', 'reviews', 'register', 'finance'];
const ATLAS = 'https://web.arbeitsagentur.de/entgeltatlas/';
const facts = ref([]);
const salary = ref({ facts: [], wish: null });
const find = ref(null);
const busy = ref(false);
const message = ref('');
const edit = reactive({ id: null, text: '' });
const eur = (n) => Math.round(n).toLocaleString(lang.value === 'en' ? 'en-GB' : 'de-DE');

async function load() {
  const id = props.company.id;
  [facts.value, salary.value] = await Promise.all([api(`/recherche/companies/${id}/facts`), api(`/recherche/applications/${props.application.id}/salary`)]);
  find.value = (await api('/radar/finds').catch(() => [])).find((f) => f.application_id === props.application.id) ?? null;
}
onMounted(() => load().catch((e) => { message.value = e.text ?? errText(e.message); }));
watch(() => props.application.id, () => load().catch(() => {}));
watch(pane, (open) => { if (!open) load().catch(() => {}); }); // facts taken over in the agent browser

const mine = computed(() => facts.value.filter((f) => f.topic !== 'salary'));
const groups = computed(() => TOPICS.map((topic) => ({ topic, items: mine.value.filter((f) => f.topic === topic && f.status !== 'rejected') })).filter((g) => g.items.length));
const rejected = computed(() => facts.value.filter((f) => f.status === 'rejected' && f.topic !== 'salary'));
const lastRun = computed(() => facts.value.map((f) => f.fetched_at).sort().at(-1));
const host = (url) => { try { return new URL(url).host.replace(/^www\./, ''); } catch { return ''; } };
const safe = (url) => /^https?:\/\//i.test(url ?? '');

async function patch(f, body) {
  message.value = '';
  try { await api(`/recherche/facts/${f.id}`, { method: 'PATCH', body }); await load(); } catch (e) { message.value = e.text ?? errText(e.message); }
}
const setAll = (items, status) => Promise.all(items.filter((f) => f.status === 'suggested').map((f) => patch(f, { status })));
async function saveText(f) {
  await patch(f, { text: edit.text });
  edit.id = null;
}

async function run() {
  busy.value = true;
  message.value = '';
  try {
    const found = await api(`/recherche/companies/${props.company.id}/run`, { method: 'POST', body: { application_id: props.application.id } });
    await load();
    if (!found.length) message.value = t('rec_nothing');
  } catch (e) {
    message.value = e.status === 409 ? t('rec_busy') : e.text ?? errText(e.message);
  } finally { busy.value = false; }
}

// ---------- pay: Entgeltatlas, hits from searches, the AI's estimate, and the wish on one scale
const by = (kind) => salary.value.facts.filter((f) => f.source_kind === kind && f.status !== 'rejected');
const atlas = computed(() => by('entgeltatlas')[0]);
const hits = computed(() => by('search'));
const guess = computed(() => by('ai')[0]);
// shortcut: the wish field asks for € gross per year; a figure above 20000 is read as yearly, below as monthly (old entries)
const monthly = (n) => (n > 20000 ? n / 12 : n);
const wish = computed(() => { const w = salary.value.wish; const v = w && (w.max ?? w.min); return v == null ? null : monthly(v); });
const scale = computed(() => {
  const d = atlas.value?.data;
  if (!d) return null;
  const lo = Math.min(d.q1, wish.value ?? d.q1), hi = Math.max(d.q3, wish.value ?? d.q3), pad = (hi - lo) * 0.1 || 1;
  const pos = (v) => `${(((v - lo + pad) / (hi - lo + 2 * pad)) * 100).toFixed(1)}%`;
  return { band: { left: pos(d.q1), width: `calc(${pos(d.q3)} - ${pos(d.q1)})` }, median: pos(d.median), wish: wish.value == null ? null : pos(wish.value) };
});
const verdict = computed(() => {
  const d = atlas.value?.data;
  if (!d || wish.value == null) return '';
  return t(wish.value > d.q3 ? 'rec_wishAbove' : wish.value > d.median ? 'rec_wishAboveMedian' : wish.value < d.q1 ? 'rec_wishBelow' : 'rec_wishInside');
});
</script>

<template>
  <section class="card rcheck" :aria-label="t('rec_title')">
    <h3>{{ t('rec_title') }}</h3>
    <p v-if="message" role="alert">{{ message }}</p>

    <div class="inline">
      <button type="button" :disabled="busy" @click="run">{{ busy ? t('rec_running') : facts.length ? t('rec_refresh') : t('rec_start') }}</button>
      <span v-if="lastRun" class="mut">{{ t('rec_last') }} {{ fmt(lastRun) }}</span>
    </div>
    <p v-if="!company.website" class="mut">{{ t('rec_noSite') }}</p>

    <!-- the folder -->
    <h4>{{ t('rec_folder') }}</h4>
    <p v-if="!mine.length && !rejected.length" class="mut">{{ t('rec_empty') }}</p>
    <div v-for="g in groups" :key="g.topic" class="topic">
      <div class="inline">
        <b>{{ t(`rec_t_${g.topic}`) }}</b>
        <button v-if="g.items.some((f) => f.status === 'suggested')" type="button" @click="setAll(g.items, 'accepted')">{{ t('rec_acceptAll') }}</button>
      </div>
      <div v-for="f in g.items" :key="f.id" class="fact" :class="{ sug: f.status === 'suggested' }">
        <form v-if="edit.id === f.id" class="inline" @submit.prevent="saveText(f)">
          <input v-model="edit.text" required :aria-label="t('rec_text')" />
          <button class="p">{{ t('save') }}</button> <button type="button" @click="edit.id = null">{{ t('cancel') }}</button>
        </form>
        <template v-else>
          <p>
            <span v-if="f.status === 'suggested'" class="tag w">{{ t('rec_suggestion') }}</span>
            {{ f.text }}
          </p>
          <p class="mut meta">
            <a v-if="safe(f.source_url)" :href="f.source_url" target="_blank" rel="noopener noreferrer">{{ f.source_name || host(f.source_url) }}</a>
            <span v-else>{{ f.source_name || t('rec_noSource') }}</span>
            · {{ month(f.fetched_at) }}
            · <span :title="t('rec_confidence')"><span aria-hidden="true" class="conf" :class="`c-${f.confidence}`"></span> {{ t(`rec_c_${f.confidence}`) }}</span>
          </p>
          <p class="inline">
            <template v-if="f.status === 'suggested'">
              <button type="button" @click="patch(f, { status: 'accepted' })">{{ t('rec_accept') }}</button>
              <button type="button" @click="patch(f, { status: 'rejected' })">{{ t('rec_reject') }}</button>
            </template>
            <button type="button" @click="Object.assign(edit, { id: f.id, text: f.text })">{{ t('rec_edit') }}</button>
          </p>
        </template>
      </div>
    </div>
    <details v-if="rejected.length" class="adv">
      <summary>{{ t('rec_rejected') }} ({{ rejected.length }})</summary>
      <div v-for="f in rejected" :key="f.id" class="li"><span class="mut">{{ f.text }}</span><button type="button" @click="patch(f, { status: 'suggested' })">{{ t('rec_restore') }}</button></div>
    </details>

    <CompanyLookup :company="company" :application="application" />

    <!-- pay -->
    <h4>{{ t('rec_salary') }}</h4>
    <template v-if="atlas?.data">
      <p>
        {{ t('rec_median') }} <b>{{ eur(atlas.data.median) }} €</b> {{ t('rec_perMonth') }} · {{ t('rec_range') }} {{ eur(atlas.data.q1) }}–{{ eur(atlas.data.q3) }} € · {{ atlas.data.region }}
      </p>
      <div v-if="scale" class="scale" role="img" :aria-label="verdict || t('rec_salary')">
        <i class="band" :style="scale.band"></i><i class="med" :style="{ left: scale.median }"></i><i v-if="scale.wish" class="wish" :style="{ left: scale.wish }"></i>
      </div>
      <p v-if="scale" class="mut legend"><span><i class="band"></i> {{ t('rec_range') }}</span> <span><i class="med"></i> {{ t('rec_median') }}</span> <span v-if="scale.wish"><i class="wish"></i> {{ t('rec_wish') }} {{ eur(wish) }} €</span></p>
      <p v-if="verdict"><b>{{ verdict }}</b></p>
      <p class="mut meta"><a :href="ATLAS" target="_blank" rel="noopener noreferrer">{{ t('rec_atlas') }}</a> · {{ month(atlas.fetched_at) }}</p>
    </template>
    <p v-else class="mut">{{ t('rec_noSalary') }}</p>
    <p v-if="wish == null" class="mut"><a href="#/me/wuensche">{{ t('rec_setWish') }}</a></p>
    <div v-for="f in hits" :key="f.id" class="fact">
      <p>{{ f.text }}</p>
      <p class="mut meta"><a v-if="safe(f.source_url)" :href="f.source_url" target="_blank" rel="noopener noreferrer">{{ f.source_name || host(f.source_url) }}</a> · {{ month(f.fetched_at) }}</p>
    </div>
    <div v-if="guess" class="fact">
      <p><span class="tag w">{{ t('rec_estimate') }}</span> {{ guess.text }}</p>
      <p class="mut meta">{{ t('rec_estimateNote') }}</p>
    </div>

    <!-- fit -->
    <template v-if="find && (find.score != null || find.ko_hit)">
      <h4>{{ t('rec_fit') }}</h4>
      <p>
        <b v-if="find.score != null">{{ find.score }}/100</b>
        <span v-if="find.ko_hit" class="tag w">{{ t('rec_ko') }}: {{ find.ko_hit }}</span>
      </p>
      <p v-if="find.score_reason" class="mut">{{ find.score_reason }}</p>
    </template>
  </section>
</template>

<style scoped>
.rcheck{flex-basis:100%}
.rcheck h4{margin:16px 0 6px}
.topic{margin-bottom:10px}
.fact{padding:6px 0;border-top:1px solid var(--line)}.fact p{margin:2px 0}
.fact.sug{background:var(--warns);border-radius:8px;padding:6px 8px;margin:4px 0}
.meta{font-size:12px}
.conf{display:inline-block;width:8px;height:8px;border-radius:50%;background:var(--mut)}.c-high{background:#1c6b3a}.c-medium{background:#c08a00}.c-low{background:#b53a0e}
.scale{position:relative;height:18px;margin:10px 0 4px;border-radius:9px;background:var(--soft)}
.scale i,.legend i{position:absolute;display:block}
.scale .band{top:5px;height:8px;border-radius:4px;background:var(--accs);border:1px solid var(--acc)}
.scale .med{top:1px;width:3px;height:16px;background:var(--fg)}
.scale .wish{top:0;width:4px;height:18px;border-radius:2px;background:#1f5fa8}
.legend{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:12px}.legend span{display:inline-flex;align-items:center;gap:5px}
.legend i{position:static;width:12px;height:8px;border-radius:2px}.legend .band{background:var(--accs);border:1px solid var(--acc)}.legend .med{width:3px;height:12px;background:var(--fg)}.legend .wish{width:4px;height:12px;background:#1f5fa8}
</style>
