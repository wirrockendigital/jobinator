<script setup>
// The CV as a company gets it: the template studio would take, filled on the server, shown as page pictures.
// inline: only the pages (Vorschau page, Nachweise). Else the pane at the right edge of the app: drag its left edge, ⤢ full screen, × closes.
import { ref, computed, watch, onMounted, onUnmounted } from 'vue';
import { api } from '../../api.js';
import { me, cvUi } from './me.js';
import { t } from '../../i18n.js';

defineProps({ inline: Boolean });
const view = ref(null); // { key, pages, template }
const fail = ref('');
const empty = computed(() => !me.stations.length && !me.profile?.name);

let latest = 0; // renders take seconds and can answer out of order: only the newest one counts
async function load() {
  if (empty.value) return;
  const mine = ++latest;
  try {
    const next = await api('/stimme/cv/preview');
    if (mine !== latest) return;
    view.value = next;
    fail.value = '';
  } catch (e) {
    if (mine !== latest) return;
    fail.value = e.status === 503 ? t('me_pvNoConverter') : e.status === 409 ? t('me_pvNoTemplate') : e.text;
  }
}
const retry = () => { fail.value = ''; view.value = null; load(); };
// new data: render again a moment after the last change; the old pages stay until the new ones are there
let timer = 0;
watch(() => JSON.stringify([me.profile, me.stations]), () => { clearTimeout(timer); timer = setTimeout(load, 600); });

const width = ref(Number(localStorage.getItem('jb.cvPreviewWidth')) || 480);
const clamp = (w) => Math.round(Math.min(innerWidth * 0.6, Math.max(320, w)));
const keep = () => localStorage.setItem('jb.cvPreviewWidth', width.value);
const grab = (e) => {
  e.preventDefault(); // else a text selection starts and Chrome cancels the pointer
  e.currentTarget.setPointerCapture(e.pointerId);
};
const drag = (e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) width.value = clamp(innerWidth - e.clientX); };
const nudge = (e) => {
  const d = { ArrowLeft: 40, ArrowRight: -40 }[e.key];
  if (!d) return;
  e.preventDefault();
  width.value = clamp(width.value + d);
  keep();
};
function close() {
  if (cvUi.full) return (cvUi.full = false);
  cvUi.open = false;
  localStorage.setItem('jb.cvPreview', 'off');
}
const esc = (e) => { if (e.key === 'Escape' && cvUi.full && !document.querySelector('dialog[open]')) cvUi.full = false; };
onMounted(() => {
  load();
  addEventListener('keydown', esc);
});
onUnmounted(() => {
  clearTimeout(timer);
  removeEventListener('keydown', esc);
  cvUi.full = false;
});
</script>

<template>
  <Teleport to="#app" :disabled="inline">
    <div :class="inline ? 'cvinline' : ['cvpane', 'noprint', { full: cvUi.full, shut: !cvUi.open }]" :style="inline || cvUi.full ? undefined : { width: `${width}px` }"
      :role="inline ? undefined : 'complementary'" :aria-label="t('me_preview')">
      <template v-if="!inline">
        <div v-if="!cvUi.full" class="grip" role="separator" tabindex="0" aria-orientation="vertical" :aria-valuenow="width" :aria-label="t('me_pvGrip')"
          @pointerdown="grab" @pointermove="drag" @pointerup="keep" @keydown="nudge" />
        <header>
          <div><b>{{ t('me_preview') }}</b><span v-if="view" class="mut">{{ t('me_pvTemplate') }}: {{ view.template.name }} · <a class="link" href="#/me/stil">{{ t('me_pvChange') }}</a></span></div>
          <button v-if="!cvUi.full" type="button" class="x" :aria-label="t('me_pvFull')" :title="t('me_pvFull')" @click="cvUi.full = true">⤢</button>
          <button type="button" class="x" :aria-label="cvUi.full ? t('me_pvFullClose') : t('me_pvClose')" :title="cvUi.full ? t('me_pvFullClose') : t('me_pvClose')" @click="close">×</button>
        </header>
      </template>
      <p class="cap2">{{ t('me_previewHint') }}</p>
      <div class="cvpages">
        <div v-if="empty" class="blank"><i /><i /><i /><i /><i /><i /><p>{{ t('me_previewEmpty') }}</p></div>
        <div v-else-if="fail" class="perr" role="alert"><b>⚠ {{ t('me_pvFailed') }}</b><p>{{ fail }}</p><button type="button" @click="retry">{{ t('me_pvRetry') }}</button></div>
        <p v-else-if="!view" class="mut" role="status">{{ t('me_pvLoading') }}</p>
        <template v-else><img v-for="n in view.pages" :key="`${view.key}-${n}`" :src="`/api/v1/stimme/cv/preview/${view.key}/${n}`" :alt="`${t('me_previewLabel')}, ${t('me_pvPage')} ${n}`" /></template>
      </div>
    </div>
  </Teleport>
</template>
