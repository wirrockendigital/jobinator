<script setup>
// Overview: four numbers, the way from created to accepted, and the split by job profile and source. See server/modules/verwaltung/report.js for how things are counted.
import { computed } from 'vue';
import { t } from '../../i18n.js';
import ListState from '../../ListState.vue';

const props = defineProps({ stats: { type: Object, default: null } });
const rate = computed(() => (props.stats.sent ? Math.round((props.stats.answered / props.stats.sent) * 100) : 0));
const funnel = computed(() => [['bw_fCreated', props.stats.total], ['bw_fSent', props.stats.sent], ['bw_fReply', props.stats.answered], ['bw_fTalk', props.stats.interviews], ['bw_fOffer', props.stats.accepted]]);
const kpis = computed(() => [[props.stats.total, 'bw_kTotal'], [`${rate.value} %`, 'bw_kRate'], [props.stats.interviews, 'bw_kTalks'], [props.stats.accepted, 'bw_kOffers']]);
const bars = (list, max, name) => list.map((g) => ({ label: name(g), n: g.total, width: max ? Math.round((g.total / max) * 100) : 0, extra: `${g.answered} ${t('bw_withReply')}` }));
</script>

<template>
  <ListState v-if="!stats" :list="null" :text="''" />
  <template v-else>
    <div class="bp-kpis">
      <div v-for="[n, label] in kpis" :key="label" class="card bp-kpi"><b>{{ n }}</b><span>{{ t(label) }}</span></div>
    </div>
    <section class="bp-sec">
      <h3>{{ t('bw_funnel') }}</h3>
      <div class="card bp-pad">
        <div v-for="[label, n] in funnel" :key="label" class="bp-fun"><span>{{ t(label) }}</span><div class="bp-bar" role="img" :aria-label="`${t(label)}: ${n}`"><i :style="{ width: `${stats.total ? Math.round((n / stats.total) * 100) : 0}%` }"></i></div><b>{{ n }}</b></div>
      </div>
    </section>
    <div class="bp-two">
      <section class="bp-sec">
        <h3>{{ t('bw_byProfile') }}</h3>
        <div class="card bp-pad">
          <div v-for="g in bars(stats.by_profile, stats.total, (x) => x.name || t('bw_noProfile'))" :key="g.label" class="bp-fun"><span>{{ g.label }}</span><div class="bp-bar" role="img" :aria-label="`${g.label}: ${g.n}`"><i :style="{ width: `${g.width}%` }"></i></div><span><b>{{ g.n }}</b> <span class="mut">({{ g.extra }})</span></span></div>
        </div>
      </section>
      <section class="bp-sec">
        <h3>{{ t('bw_bySource') }}</h3>
        <div class="card bp-pad">
          <div v-for="g in bars(stats.by_source, stats.total, (x) => x.name || t('bw_noSource'))" :key="g.label" class="bp-fun"><span>{{ g.label }}</span><div class="bp-bar" role="img" :aria-label="`${g.label}: ${g.n}`"><i :style="{ width: `${g.width}%` }"></i></div><span><b>{{ g.n }}</b> <span class="mut">({{ g.extra }})</span></span></div>
        </div>
      </section>
    </div>
    <p class="mut bp-hint">{{ t('bw_rateHint') }}</p>
  </template>
</template>
