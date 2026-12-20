<script setup>
// "Infos zur Stelle" beside the page (mockups/ui-entwurf-browser.html), on a phone a sheet from below; or the form to fill a job in by hand.
// Its width works like the CV preview's (grip.js).
import { computed } from 'vue';
import { t, fmt, lang } from '../../i18n.js';
import { useGrip } from '../../grip.js';
import { job, check, noteChanged, applyNow, saveForm } from './job.js';
import JobFields from './JobFields.vue';

const emit = defineEmits(['go']);
const inApp = /Electron/.test(navigator.userAgent); // only the Mac app has the page itself, to mark it
const { width, grab, drag, keep, nudge } = useGrip('jb.browserPaneWidth', 420);
const p = computed(() => job.page ?? {});
const fit = computed(() => (job.fit?.scored_at && Number.isFinite(job.fit.score) ? job.fit : null));
const word = computed(() => {
  const f = fit.value;
  if (!f) return null;
  if (f.ko_hit) return ['bwNo', 'bad'];
  return f.score >= 70 ? ['bwGood', 'okt'] : f.score >= 40 ? ['bwPart', 'wt'] : ['bwBad', 'bad'];
});
const stand = computed(() => {
  const a = job.look?.application;
  if (a) return { text: a.sent_at ? t('bwStSent').replace('{d}', fmt(a.sent_at)) : t('bwStDraft'), href: `#/application/${a.id}/uebersicht` };
  return job.look?.find ? { text: t('bwStTaken'), href: '#/radar' } : null;
});
const EMPLOYMENT = ['FULL_TIME', 'PART_TIME', 'TEMPORARY', 'INTERN'];
// the server gives schema.org words ("52000–60000 EUR / YEAR"); unknown units stay as they are
const money = (s) => s && s.replace(/\d{4,}/g, (n) => Number(n).toLocaleString(lang.value === 'de' ? 'de-DE' : 'en-GB'))
  .replace(/\bEUR\b/, '€').replace(/\/ (YEAR|MONTH|HOUR)$/, (_, u) => t(`bwPer_${u}`));
const chips = computed(() => [money(p.value.salary), { onsite: t('browserOnsite'), hybrid: 'Hybrid', remote: 'Remote' }[p.value.remote],
  ...(p.value.employment ?? '').split(/[\s,]+/).filter((v) => EMPLOYMENT.includes(v)).map((v) => t(`bwEmp_${v}`))].filter(Boolean));
// the server words a knock-out term as "K.-o.-Begriff: …"; the interface calls them "Ausschlüsse"
const koText = computed(() => {
  const hit = fit.value?.ko_hit ?? '';
  const term = /^K\.-o\.-Begriff: (.*)$/.exec(hit)?.[1];
  return term ? t('bwKoTerm').replace('{x}', term) : hit;
});
const when = (iso) => new Date(iso).toLocaleString(lang.value === 'de' ? 'de-DE' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' });
const host = (url) => URL.parse(url)?.hostname ?? url;
const setMarks = (on) => { job.marks = on; localStorage.setItem('jb.browserMarks', on ? 'on' : 'off'); };
const close = () => { job.pane = null; job.form = null; job.error = ''; };
const title = computed(() => (job.pane === 'form' ? t(job.form.mode === 'apply' ? 'bwFormApply' : 'bwFormTake') : t('bwPane')));
</script>

<template>
  <div class="bw-veil" aria-hidden="true" @click="close" />
  <aside class="bw-pane" :style="{ width: `${width}px` }" :aria-label="title">
    <div class="grip" role="separator" tabindex="0" aria-orientation="vertical" :aria-valuenow="width" :aria-label="t('bwGrip')"
      @pointerdown="grab" @pointermove="drag" @pointerup="keep" @keydown="nudge" />
    <header class="bw-ph">
      <div><b>{{ title }}</b><span v-if="job.pane === 'form'" class="mut">{{ t(job.page ? 'bwFormWhyNo' : 'bwFormWhyErr') }}</span></div>
      <button type="button" class="bw-x" :aria-label="job.pane === 'info' ? t('bwPaneClose') : t('closeIt')" :title="job.pane === 'info' ? t('bwPaneClose') : t('closeIt')" @click="close">×</button>
    </header>

    <form v-if="job.pane === 'form'" class="bw-form" @submit.prevent="saveForm">
      <div class="bw-pb">
        <JobFields :form="job.form.fields" hints :company-required="job.form.mode === 'apply'" />
        <p v-if="job.error" class="errm" role="alert">{{ job.error }}</p>
      </div>
      <footer class="bw-pf">
        <button type="button" @click="close">{{ t('cancel') }}</button>
        <button class="p" :disabled="job.busy">{{ t(job.form.mode === 'apply' ? 'bwFormApplyBtn' : 'bwFormSave') }}</button>
      </footer>
    </form>

    <div v-else class="bw-pb">
      <section class="bw-sec bw-head">
        <h2>{{ p.title }}</h2>
        <p class="mut">{{ [p.company_name, p.location].filter(Boolean).join(' · ') }}</p>
        <div v-if="chips.length" class="chipline"><span v-for="c in chips" :key="c" class="chip">{{ c }}</span></div>
        <p class="bw-pst">
          <a v-if="stand" class="bw-state" :href="stand.href">✓ {{ stand.text }} · <u>{{ t('bwOpenIt') }}</u></a>
          <template v-else><span class="bw-new">{{ t('bwNew') }}</span><span class="mut">{{ t('bwNotIn') }}</span></template>
        </p>
        <form v-if="job.needCompany" class="bw-need" @submit.prevent="applyNow">
          <div class="field"><label for="bw-company">{{ t('browserCompany') }}</label><div class="hint">{{ t('bwNeedCompany') }}</div>
            <input id="bw-company" v-model="job.company" required pattern=".*\S.*" maxlength="500" /></div>
          <button :disabled="job.busy">{{ t('bwCompanyApply') }}</button>
        </form>
        <p v-if="job.error" class="errm" role="alert">{{ job.error }}</p>
      </section>

      <section id="bw-fit" class="bw-sec">
        <h3>{{ t('bwSecFit') }}</h3>
        <div v-if="job.fit === 'busy'" role="status">
          <div class="bw-busy"><span class="bw-spin" />{{ t('bwFitBusy') }}</div>
          <p class="mut">{{ t('bwFitBusyText') }}</p>
        </div>
        <template v-else-if="job.fit?.error === 'no_profile'"><p>{{ t('bwNoProfile') }}</p><p><a class="btn" href="#/jobprofiles">{{ t('bwNoProfileLink') }}</a></p></template>
        <template v-else-if="job.fit?.error === 'radar_disabled'"><p>{{ t('bwRadarOff') }}</p><p><a class="btn" href="#/features">{{ t('bwRadarOffLink') }}</a></p></template>
        <template v-else-if="!fit">
          <p v-if="job.fit" class="errm" role="alert">{{ t('bwFitFailed') }}</p>
          <p class="mut">{{ t('bwFitIntro') }}</p>
          <p><button type="button" @click="check()">{{ t('bwFitCheck') }}</button></p>
        </template>
        <template v-else>
          <div class="bw-score"><span class="n">{{ fit.score }}</span><span class="mut">{{ t('bwOf') }}</span><b :class="word[1]">{{ t(word[0]) }}</b></div>
          <div class="bw-meter" :class="word[1]" aria-hidden="true"><i :style="{ width: `${Math.max(fit.score, 1)}%` }" /></div>
          <p>{{ fit.ko_hit ? t('bwKoText') : fit.score_reason }}</p>
          <div v-if="job.profiles.length" class="field bw-prof">
            <label for="bw-prof">{{ t('bwProfile') }}</label><div class="hint">{{ t('bwProfileHint') }}</div>
            <select id="bw-prof" :value="fit.profile_id" @change="check($event.target.value)">
              <option v-for="pr in job.profiles" :key="pr.id" :value="pr.id">{{ pr.name }}</option>
            </select>
          </div>
          <template v-if="fit.ko_hit">
            <h4>{{ t('bwKoHit') }}</h4>
            <div class="bw-kobox"><b>{{ koText }}</b> <a class="link" :href="`#/jobprofile/${fit.profile_id}`">{{ t('bwEditProfile') }}</a></div>
          </template>
          <template v-else>
            <h4>{{ t('bwFits') }}</h4>
            <ul class="bw-ticks"><li v-for="x in fit.fits" :key="x"><b class="okt" aria-hidden="true">✓</b><span>{{ x }}</span></li><li v-if="!fit.fits?.length" class="mut">–</li></ul>
            <h4>{{ t('bwMissing') }}</h4>
            <ul class="bw-ticks"><li v-for="x in fit.missing" :key="x"><b class="wt" aria-hidden="true">–</b><span>{{ x }}</span></li><li v-if="!fit.missing?.length" class="mut">–</li></ul>
            <h4>{{ t('bwKo') }}</h4>
            <p class="mut">{{ t('bwKoNone') }}</p>
          </template>
          <p class="bw-ki">{{ t(fit.ko_hit ? 'bwByKo' : 'bwByAi').replace('{d}', when(fit.scored_at)) }}
            <template v-if="!fit.ko_hit"> · <button type="button" class="link" @click="check(fit.profile_id)">{{ t('bwRecheck') }}</button></template></p>
        </template>
      </section>

      <section class="bw-sec">
        <h3>{{ t(inApp ? 'bwSecMarks' : 'bwSecReqs') }}</h3>
        <label v-if="inApp" class="bw-sw"><input type="checkbox" role="switch" :checked="job.marks" @change="setMarks($event.target.checked)" />
          <span>{{ t('bwMarksSwitch') }}<span class="mut">{{ t('bwMarksHint') }}<template v-if="!fit?.requirements?.length">{{ ' ' + t('bwMarksAfter') }}</template></span></span></label>
        <ul v-if="fit?.requirements?.length" class="bw-reqs">
          <li v-for="r in fit.requirements" :key="r.quote"><span class="lv" :class="{ warn: !r.ok }">{{ r.ok ? `✓ ${t('bwCan')}` : t('bwLacks') }}</span><span>{{ r.quote }}</span></li>
        </ul>
        <p v-else-if="!inApp" class="mut">{{ t(fit ? 'bwReqsNone' : 'bwReqsAfter') }}</p>
      </section>

      <section class="bw-sec">
        <h3>{{ t('bwSecFirm') }}</h3>
        <p><b v-if="job.look?.company?.name || p.company_name">{{ job.look?.company?.name || p.company_name }}<br></b>
          <span class="mut">{{ job.look?.company ? t('bwFirmKnown').replace('{n}', job.look.company.applications) : t('bwFirmNew') }}</span></p>
        <p v-if="job.firmApp"><a class="btn" :href="`#/application/${job.firmApp}/uebersicht`">{{ t('bwFirmOpen') }}</a></p>
      </section>

      <section v-if="job.look?.duplicates?.length" class="bw-sec">
        <h3>{{ t('bwSecDup') }}</h3>
        <ul class="bw-ticks">
          <li v-for="d in job.look.duplicates" :key="`${d.url}${d.seen_at}`"><span>{{ t('bwDupAlso') }}
            <a v-if="d.url" class="link" :href="d.url" @click.prevent="emit('go', d.url)">{{ host(d.url) }}</a> ({{ t(`radarSource_${d.source}`) }}), {{ t('bwDupSeen') }} {{ fmt(d.seen_at) }}</span></li>
        </ul>
        <p class="mut">{{ t('bwDupNote') }}</p>
      </section>

      <section class="bw-sec">
        <h3>{{ t('bwSecNote') }}</h3>
        <div class="field">
          <label for="bw-note">{{ t('bwNote') }} <span class="mut">({{ t('optional') }})</span></label>
          <div class="hint">{{ t(job.look?.find ? 'bwNoteAuto' : 'bwNoteDraft') }}</div>
          <textarea id="bw-note" v-model="job.note" rows="3" maxlength="5000" @input="noteChanged" />
          <span v-if="job.noteSaved" class="saved" role="status">{{ t('saved') }}</span>
        </div>
      </section>
    </div>
  </aside>
</template>
