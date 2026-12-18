<script setup>
import { computed, ref, useTemplateRef } from 'vue';
import { api } from '../../api.js';
import { me, steps, href, TABS } from './me.js';
import { t, month } from '../../i18n.js';
import Segmented from '../../Segmented.vue';
import ImportCv from './ImportCv.vue';
import TabPerson from './TabPerson.vue';
import TabCv from './TabCv.vue';
import TabProjects from './TabProjects.vue';
import TabProofs from './TabProofs.vue';
import TabWishes from './TabWishes.vue';
import TabStyle from './TabStyle.vue';
import TabVoice from './TabVoice.vue';

const props = defineProps({ tab: { type: String, required: true } });
const PAGES = { person: TabPerson, lebenslauf: TabCv, projekte: TabProjects, nachweise: TabProofs, wuensche: TabWishes, stil: TabStyle, stimme: TabVoice };
const active = computed(() => (TABS.includes(props.tab) ? props.tab : 'person'));
const importer = useTemplateRef('importer');
const list = computed(steps);
const next = computed(() => list.value.find((s) => !s.done));
const doneCount = computed(() => list.value.filter((s) => s.done).length);
const photo = ref(null);
api('/stimme/photos').then((l) => (photo.value = l.find((p) => p.default)?.id ?? null), () => {});

const p = computed(() => me.profile);
const must = computed(() => me.findings);
// where a finding is fixed: the station, or the person tab
function fix(f) {
  if (f.station_id) {
    me.open = f.station_id;
    location.hash = href('lebenslauf');
  } else location.hash = href(f.code === 'person_missing' ? 'person' : 'lebenslauf');
}
const go = (tab) => (location.hash = href(tab));
const RING = 2 * Math.PI * 28;
</script>

<template>
  <section class="card mecard">
    <img v-if="photo" :src="`/api/v1/files/${photo}`" :alt="t('photo')" width="63" height="81" />
    <div class="grow">
      <h1>{{ p.name || t('me_noName') }}</h1>
      <p class="mut">{{ [p.headline, p.city].filter(Boolean).join(' · ') }}</p>
      <p class="mut">{{ [p.email, p.phone || p.mobile].filter(Boolean).join(' · ') }}</p>
      <p v-if="p.links.length" class="chips"><a v-for="l in p.links" :key="l.url" class="tag" :href="l.url" target="_blank" rel="noopener">{{ l.label || l.url }}</a></p>
    </div>
    <span class="meactions"><a class="btn" :href="href('person')">{{ t('me_editPerson') }}</a> <button type="button" @click="importer.open()">{{ t('me_import') }}</button></span>
  </section>
  <Segmented :model-value="active" :label="t('nav_me')" bare :options="TABS.map((v) => ({ value: v, label: t(`me_tab_${v}`) }))" @change="go" />
  <div class="meprofile">
    <div class="mebody"><component :is="PAGES[active]" :key="active" /></div>
    <aside class="card meside" :aria-label="t('me_progress')">
      <svg viewBox="0 0 64 64" width="64" height="64" role="img" :aria-label="`${doneCount} / 5`">
        <circle cx="32" cy="32" r="28" fill="none" stroke="var(--line)" stroke-width="6" />
        <circle cx="32" cy="32" r="28" fill="none" stroke="var(--acc)" stroke-width="6" stroke-linecap="round" :stroke-dasharray="`${(RING * doneCount) / 5} ${RING}`" transform="rotate(-90 32 32)" />
        <text x="32" y="37" text-anchor="middle" font-size="16" fill="currentColor">{{ doneCount }}/5</text>
      </svg>
      <p v-if="next"><b>{{ t('me_nextUp') }}</b> <a :href="next.link">{{ t(`me_step_${next.id}`) }}</a></p>
      <p v-else><b>{{ t('me_allReady') }}</b></p>
      <h3>{{ t('me_check') }}</h3>
      <p v-if="!must.length" class="mut">{{ t('me_checkOk') }}</p>
      <ul v-else class="checks">
        <li v-for="(f, i) in must" :key="i" :class="f.level">
          <span>{{ t(`chk_${f.code}`) }}<template v-if="f.data?.from"> ({{ month(f.data.from) }}{{ f.data.to ? ` – ${month(f.data.to)}` : '' }})</template></span>
          <button type="button" @click="fix(f)">{{ t('me_fix') }}</button>
        </li>
      </ul>
    </aside>
  </div>
  <ImportCv ref="importer" />
</template>
