<script setup>
// One job in full: why it fits, possible catch, sources, and what to do with it. Used in the detail column and in "go through".
import { computed, ref } from 'vue';
import { t } from '../../i18n.js';

const props = defineProps({ find: { type: Object, required: true }, busy: Boolean, review: Boolean });
const emit = defineEmits(['keep', 'dismiss', 'take', 'revert', 'company', 'rescore']);
const reasons = ['skills', 'distance', 'salary', 'company', 'other'];
const asking = ref(false);
const draft = ref('');
const word = (n) => t(n >= 85 ? 'hs_fit_a' : n >= 70 ? 'hs_fit_b' : n >= 55 ? 'hs_fit_c' : 'hs_fit_d');
const tone = (n) => (n === null ? 'm' : n >= 70 ? 'ok' : n >= 55 ? 'w' : 'm');
const sources = computed(() => [...new Set(props.find.sources.map((x) => x.source))]);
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
    <p v-if="find.score_reason" class="why">{{ find.score_reason }}</p>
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
        <button class="dark" :disabled="busy || !find.company_name" @click="emit('take')">{{ review ? t('hs_r_ok') : t('radarTake') }}</button>
        <button v-if="find.status !== 'kept'" :disabled="busy" @click="emit('keep')">{{ t('radarKeep') }}</button>
        <button :disabled="busy" :aria-expanded="asking" @click="asking = !asking">{{ t('radarDismiss') }}</button>
      </template>
    </div>
    <p v-if="review" class="hint">{{ t('hs_r_hint') }}</p>
    <form v-if="!find.company_name && !find.application_id && find.status !== 'dismissed'" class="box" @submit.prevent="emit('company', draft)">
      <label>{{ t('hs_f_fix') }}</label>
      <div class="hint">{{ t('hs_f_fixHint') }}</div>
      <div class="inline"><input v-model.trim="draft" required maxlength="500" /><button :disabled="busy">{{ t('save') }}</button></div>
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
.inline { margin: 6px 0 0; }
</style>
