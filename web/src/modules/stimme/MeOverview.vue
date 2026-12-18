<script setup>
import { computed, useTemplateRef } from 'vue';
import { me, steps, href } from './me.js';
import { t } from '../../i18n.js';
import ImportCv from './ImportCv.vue';

const importer = useTemplateRef('importer');
const list = computed(steps);
const next = computed(() => list.value.find((s) => !s.done));
const left = computed(() => list.value.slice(0, 4).filter((s) => !s.done).length);
const first = computed(() => (me.profile?.name ?? '').trim().split(/\s+/)[0]);
const fill = (values) => values.filter(Boolean).length / values.length;
const done = (id) => list.value.find((s) => s.id === id).done;

const tiles = computed(() => {
  const p = me.profile ?? {};
  const w = me.wishes ?? {};
  const lack = (pairs) => pairs.filter(([, v]) => !v).map(([k]) => t(k));
  const lacks = (names) => (names.length ? `${t('me_lacks')} ${names.join(', ')}` : t('me_allThere'));
  const cvHits = me.findings;
  const withProject = me.stations.filter((s) => me.projects.some((x) => x.station_id === s.id)).length;
  const cvMust = cvHits.find((f) => f.level === 'must');
  const out = [
    { id: 'person', step: 'person', tab: 'person', pct: fill([p.name, p.email, p.city, p.phone, p.headline, p.address]),
      line: lacks(lack([['name', p.name], ['email', p.email], ['me_city', p.city]])),
      button: t('me_btn_person') },
    { id: 'cv', step: 'cv', tab: 'lebenslauf', pct: me.stations.length ? (me.stations.length - new Set(cvHits.map((f) => f.station_id).filter(Boolean)).size) / me.stations.length : 0,
      line: !me.stations.length ? t('me_noStations') : cvMust ? t(`chk_${cvMust.code}`) : cvHits.length ? `${cvHits.length} ${t('me_hints')}` : `${me.stations.length} ${t('me_stations')}`,
      button: me.stations.length ? t('me_btn_cvFix') : t('me_btn_cv') },
    { id: 'projects', tab: 'projekte', pct: me.stations.length ? withProject / me.stations.length : 0,
      line: me.projects.length ? `${me.projects.length} ${t('me_projectsN')}` : t('me_noProjects') },
    { id: 'proofs', tab: 'nachweise', pct: Math.min(1, (me.attachments.length + me.evidence.length) / 3),
      line: `${me.attachments.length} ${t('me_attachmentsN')}, ${me.evidence.length} ${t('me_proofsN')}` },
    { id: 'wishes', step: 'wishes', tab: 'wuensche', pct: fill([w.keywords?.length, w.locations?.length, w.salary_min || w.salary_target, w.contract?.length]),
      line: me.wishes ? lacks(lack([['me_keywords', w.keywords?.length], ['me_locations', w.locations?.length]])) : t('me_wishesNeedRadar'),
      button: t('me_btn_wishes') },
    { id: 'style', step: 'style', tab: 'stil', pct: ['anschreiben', 'lebenslauf'].filter((type) => me.templates.some((x) => x.doc_type === type && x.is_default)).length / 2,
      line: done('style') ? t('me_styleSet') : t('me_styleLack'), button: t('me_btn_style') },
  ];
  return out.map((x) => ({ ...x, state: (x.step ? done(x.step) : x.pct >= 1) ? 'done' : x.pct > 0 ? 'part' : 'open', now: x.step && x.step === next.value?.id }));
});
</script>

<template>
  <div class="mehead">
    <div>
      <h1>{{ first ? `${t('me_hello')} ${first}` : t('me_helloNoName') }}</h1>
      <p class="mut">{{ left ? t(left === 1 ? 'me_left1' : 'me_leftN').replace('{n}', left) : t('me_allReady') }}</p>
    </div>
    <span class="meactions">
      <a v-if="next?.id === 'first'" class="btn p" :href="next.link">{{ t('me_btn_first') }}</a>
      <button type="button" @click="importer.open()">{{ t('me_import') }}</button>
    </span>
  </div>
  <ol class="mesteps" :aria-label="t('me_steps')">
    <li v-for="s in list" :key="s.id" :class="{ done: s.done, now: s.id === next?.id }">
      <a :href="s.link"><i aria-hidden="true">{{ s.done ? '✓' : list.indexOf(s) + 1 }}</i> {{ t(`me_step_${s.id}`) }}</a>
    </li>
  </ol>
  <div class="row grid">
    <section v-for="x in tiles" :key="x.id" class="card mtile" :class="{ now: x.now }">
      <h3><a :href="href(x.tab)">{{ t(`me_tile_${x.id}`) }}</a> <span class="tag" :class="`s-${x.state}`">{{ t(`me_state_${x.state}`) }}</span></h3>
      <p class="mut">{{ x.line }}</p>
      <meter :value="x.pct" min="0" max="1" :aria-label="t(`me_tile_${x.id}`)" />
      <button v-if="x.now && x.id === 'cv' && !me.stations.length" type="button" class="p" @click="importer.open()">{{ x.button }}</button>
      <a v-else-if="x.now" class="btn p" :href="href(x.tab)">{{ x.button }}</a>
    </section>
  </div>
  <ImportCv ref="importer" />
</template>
