<script setup>
// "So sieht eine Firma deinen Lebenslauf": a plain page from the saved data. Only fields shown in the CV, no hidden entries.
import { computed } from 'vue';
import { me } from './me.js';
import { saver } from './autosave.js';
import { t, month, fmt } from '../../i18n.js';

const GROUPS = [['work', ['job', 'self_employed']], ['education', ['apprenticeship', 'study', 'training']], ['other', ['volunteer', 'break', 'other']]];
const p = computed(() => me.profile ?? {});
const shown = (f) => (p.value.visibility?.[f] === 'cv' ? p.value[f] : '');
const lines = computed(() => {
  const x = p.value;
  const kids = x.visibility?.children === 'cv' && x.children.length;
  return [
    [shown('email'), shown('mobile'), shown('phone')].filter(Boolean).join(' · '),
    [shown('street'), [shown('postal_code'), shown('city')].filter(Boolean).join(' ')].filter(Boolean).join(', '),
    [shown('birth_date') && `${t('me_born')} ${fmt(shown('birth_date'))}${shown('birth_place') ? ` ${t('me_in')} ${shown('birth_place')}` : ''}`, shown('marital_status') && t(`me_m_${x.marital_status}`), kids && `${kids} ${t('me_children')}`].filter(Boolean).join(' · '),
    x.visibility?.links === 'cv' ? x.links.map((l) => l.label || l.url).join(' · ') : '',
  ].filter(Boolean);
});
const visible = computed(() => me.stations.filter((s) => !s.hidden));
const groups = computed(() => GROUPS.map(([id, kinds]) => ({ id, items: visible.value.filter((s) => kinds.includes(s.kind)) })).filter((g) => g.items.length));
const when = (s) => (s.end ? `${month(s.start)} – ${month(s.end)}` : `${t('me_since')} ${month(s.start)}`);
const detail = (s) => [s.role && s.company, s.place].filter(Boolean).join(', ');
const skills = computed(() => [...new Set(visible.value.flatMap((s) => (s.skills ?? '').split(/[,;\n]/).map((x) => x.trim()).filter(Boolean)))]);
const empty = computed(() => !shown('name') && !visible.value.length);
</script>

<template>
  <div class="mepreview">
    <p class="cap2">{{ t('me_previewHint') }}</p>
    <span v-if="saver.state === 'error'" class="pnote">{{ t('me_previewOld') }}</span>
    <section class="cvpage" :aria-label="t('me_previewLabel')">
      <template v-if="empty">
        <div class="ph t" /><div class="ph w38" /><div class="ph w70" />
        <div class="ph h" /><div class="ph" /><div class="ph w88" /><div class="ph w76" />
        <div class="ph h" /><div class="ph" /><div class="ph w82" />
        <div class="empt">{{ t('me_previewEmpty') }}</div>
      </template>
      <template v-else>
        <h4>{{ shown('name') }}</h4>
        <div v-if="shown('headline')" class="psub">{{ shown('headline') }}</div>
        <div v-if="lines.length" class="ct"><template v-for="(l, i) in lines" :key="i"><br v-if="i" />{{ l }}</template></div>
        <template v-for="g in groups" :key="g.id">
          <h5>{{ t(`me_pv_${g.id}`) }}</h5>
          <div v-for="s in g.items" :key="s.id" class="e">
            <span class="z">{{ when(s) }}</span>
            <span><b>{{ s.role || s.company || t(`kind_${s.kind}`) }}</b><template v-if="detail(s)"><br />{{ detail(s) }}</template></span>
          </div>
        </template>
        <template v-if="skills.length"><h5>{{ t('me_pv_skills') }}</h5><div>{{ skills.join(' · ') }}</div></template>
      </template>
    </section>
  </div>
</template>
