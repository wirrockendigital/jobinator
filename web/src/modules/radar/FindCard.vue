<script setup>
// One job in full: why it fits, possible catch, sources, and what to do with it. Used in the detail column and in "go through".
import { computed, ref } from 'vue';
import { t } from '../../i18n.js';

const props = defineProps({ find: { type: Object, required: true }, busy: Boolean, review: Boolean });
const emit = defineEmits(['keep', 'dismiss', 'take', 'revert', 'company', 'rescore']);
const reasons = ['skills', 'distance', 'salary', 'company', 'other'];
const asking = ref(false);
const draft = ref('');
const needCompany = ref(false); // "Bewerben" without a company points at the field instead of being greyed out
const take = () => (props.find.company_name ? emit('take') : (needCompany.value = true));
const word = (n) => t(n >= 85 ? 'hs_fit_a' : n >= 70 ? 'hs_fit_b' : n >= 55 ? 'hs_fit_c' : 'hs_fit_d');
const tone = (n) => (n === null ? 'm' : n >= 70 ? 'ok' : n >= 55 ? 'w' : 'm');
const sources = computed(() => [...new Set(props.find.sources.map((x) => x.source))]);
// what fits (✓) and what is missing (–) from the scoring; the plain reason when there are no lists
const ticks = computed(() => [...(props.find.score_details?.fits ?? []).map((x) => ['✓', x]), ...(props.find.score_details?.missing ?? []).map((x) => ['–', x])]);
const meta = computed(() => [props.find.company_name || null, props.find.location, props.find.salary].filter(Boolean).join(' · '));
function safeLink(value) {
  try {
    const url = new URL(value);
    if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) return url.href;
  } catch { /* No usable link. */ }
}
</script>

<template>
  <div class="fc">
    <h2>{{ find.title }}</h2>
    <p class="mut">{{ meta }}<b v-if="!find.company_name" class="tag w">{{ t('hs_f_noCompany') }}</b></p>
    <template v-if="find.score !== null">
      <p class="score" :class="tone(find.score)"><span class="n">{{ find.score }}</span> {{ t('hs_f_fit').replace('{word}', word(find.score)) }}</p>
      <div class="meter" :class="tone(find.score)" role="img" :aria-label="`${find.score} / 100`"><i :style="{ width: `${find.score}%` }"></i></div>
    </template>
    <p v-else class="mut">{{ t('hs_fit_none') }} <button type="button" class="link" :disabled="busy" @click="emit('rescore')">{{ t('radarRescore') }}</button></p>
    <ul v-if="ticks.length" class="bw-ticks"><li v-for="[mark, text] in ticks" :key="mark + text"><b :class="mark === '✓' ? 'ok' : 'm'">{{ mark }}</b><span>{{ text }}</span></li></ul>
    <p v-else-if="find.score_reason" class="why">{{ find.score_reason }}</p>
    <div v-if="find.ko_hit" class="ko">{{ t('hs_f_hook') }} <span>{{ find.ko_hit }}</span></div>
    <p class="chips">
      <span v-for="s in sources" :key="s" class="tag">{{ t(`radarSource_${s}`) }}</span>
      <a v-if="safeLink(find.url)" class="link" :href="safeLink(find.url)" target="_blank" rel="noopener noreferrer">{{ t('hs_f_ad') }} ↗</a>
    </p>
    <p v-if="find.status === 'dismissed' && find.dismiss_reason" class="mut">{{ t('hs_f_dismissedWhy').replace('{reason}', t(`dismiss_${find.dismiss_reason}`)) }}</p>
    <div class="actions">
      <a v-if="find.application_id" class="btn" :href="`#/application/${find.application_id}`">{{ t('radarApplication') }}</a>
      <template v-else-if="find.status === 'dismissed'">
        <button :disabled="busy" @click="emit('revert')">{{ t('hs_f_backNew') }}</button>
      </template>
      <template v-else>
        <button class="dark" :disabled="busy" @click="take">{{ review ? t('hs_r_ok') : t('radarTake') }}</button>
        <button v-if="find.status !== 'kept'" :disabled="busy" @click="emit('keep')">{{ t('radarKeep') }}</button>
        <button :disabled="busy" :aria-expanded="asking" @click="asking = !asking">{{ t('radarDismiss') }}</button>
      </template>
    </div>
    <p v-if="review" class="hint">{{ t('hs_r_hint') }}</p>
    <form v-if="!find.company_name && !find.application_id && find.status !== 'dismissed'" class="box" @submit.prevent="emit('company', draft)">
      <label for="fc-company">{{ t('hs_f_fix') }}</label>
      <div class="hint">{{ t('hs_f_fixHint') }}</div>
      <p v-if="needCompany" id="fc-err" class="errm">{{ t('hs_f_fixErr') }}</p>
      <div class="inline"><input id="fc-company" v-model.trim="draft" required maxlength="500" :aria-invalid="needCompany" :aria-describedby="needCompany ? 'fc-err' : undefined" /><button :disabled="busy">{{ t('save') }}</button></div>
    </form>
    <div v-if="asking" class="box" role="group" :aria-label="t('dismissWhy')">
      <b>{{ t('dismissWhy') }}</b>
      <div class="inline"><button v-for="r in reasons" :key="r" :disabled="busy" @click="asking = false; emit('dismiss', r)">{{ t(`dismiss_${r}`) }}</button></div>
    </div>
  </div>
</template>

<style scoped>
.fc { min-width: 0; overflow-wrap: anywhere; }
h2 { margin: 0 0 4px; font-size: 18px; }
p { margin: 0 0 8px; }
.score { margin: 12px 0 6px; }
.score .n { font-size: 26px; font-weight: 700; margin-right: 4px; }
.ok { color: var(--ok); } .w { color: var(--warn); } .m { color: var(--mut); }
.tag.w { background: var(--warns); margin-left: 6px; }
.meter { height: 6px; border-radius: 99px; background: var(--soft); overflow: hidden; margin-bottom: 12px; }
.meter i { display: block; height: 100%; background: currentColor; border-radius: 99px; }
.why { white-space: pre-line; }
.ko { background: var(--warns); color: var(--warn); border-radius: 8px; padding: 8px 12px; margin: 8px 0; font-weight: 600; }
.chips { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin: 12px 0; }
.actions { display: flex; flex-wrap: wrap; gap: 8px; margin: 16px 0 8px; }
button.dark { background: var(--fg); color: var(--bg); border-color: var(--fg); font-weight: 600; }
.box { border: 1px solid var(--line); border-radius: 10px; padding: 10px 12px; margin-top: 8px; }
.box label { font-weight: 600; display: block; }
.box input[aria-invalid=true] { border: 2px solid var(--err); }
.inline { margin: 6px 0 0; }
</style>
