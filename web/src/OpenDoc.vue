<script setup>
// "Bearbeiten" for a .docx: opens it at once the default way; small icon buttons beside it for the other ways
// that are set up. Only when no way is chosen yet does a dialog ask, once (see docs/wordcraft.md).
// <OpenDoc :file-id="…" :name="Lebenslauf" />  (class goes on the group, data-* and the rest on the main button)
import { computed, onMounted, ref, useAttrs } from 'vue';
import { t } from './i18n.js';
import { editor, loadEditor, appOf, ready, defaultWay, href, installWordcraft } from './editor.js';
import { api } from './api.js';
import Modal from './Modal.vue';
import WcProgress from './WcProgress.vue';

defineOptions({ inheritAttrs: false });
const attrs = useAttrs();
const own = computed(() => ({ ...attrs, class: undefined }));
const props = defineProps({ fileId: { type: String, required: true }, name: { type: String, default: '' }, label: { type: String, default: '' } });
const ICON = { wordcraft: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4', app: 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5', download: 'M12 4v11M7 10l5 5 5-5M5 20h14' };
const asking = ref(false);
const pick = ref('wordcraft');
const busy = ref(false);
const failed = ref('');

onMounted(() => { if (!editor.value) loadEditor().catch(() => {}); });
const main = computed(() => defaultWay(editor.value));
const others = computed(() => (editor.value ? ['wordcraft', 'app', 'download'].filter((w) => w !== main.value && ready(editor.value, w)) : []));
const title = (way) => (way === 'app' ? t('ed_openApp').replace('{app}', appOf(editor.value)) : t(`ed_open_${way}`));
const okLabel = computed(() => ({ wordcraft: t('ed_loadMb'), app: t('ed_continueWith').replace('{app}', appOf(editor.value) ?? ''), download: t('ed_continue') })[pick.value]);

function ask() {
  const chosen = editor.value.default;
  pick.value = chosen && chosen !== 'app' ? chosen : 'wordcraft'; // a chosen app that is gone cannot be picked
  asking.value = true;
}
async function choose() {
  busy.value = true;
  failed.value = '';
  try {
    await api('/editor', { method: 'PUT', body: { default: pick.value, ...(pick.value === 'app' && { app: appOf(editor.value) }) } });
    if (pick.value === 'wordcraft' && !editor.value.wordcraft.installed && !(await installWordcraft())) return;
    await loadEditor();
    asking.value = false;
    location.hash = href(props.fileId, pick.value);
  } catch (e) {
    failed.value = e.text;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <span class="opendoc" :class="attrs.class">
    <a v-if="main" class="btn" v-bind="own" :href="href(fileId, main)">{{ label || t('edit_') }}</a>
    <button v-else type="button" v-bind="own" :disabled="!editor" @click="ask">{{ label || t('edit_') }}</button>
    <a v-for="w in others" :key="w" class="btn icon" :href="href(fileId, w)" :title="title(w)" :aria-label="`${title(w)}${name ? `: ${name}` : ''}`">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="ICON[w]" /></svg>
    </a>
    <Modal v-if="asking" :title="t('ed_setupTitle')" :lead="t('ed_setupLead')" :ok="okLabel" :cancel="t('ed_later')" :busy="busy" @save="choose" @close="asking = false">
      <fieldset class="ways" :aria-label="t('ed_setupTitle')">
        <label class="way"><input v-model="pick" type="radio" value="wordcraft" :disabled="busy" />
          <span><b>{{ t('ed_wc') }}</b><span class="mut">{{ t('ed_wc_short') }}</span></span></label>
        <label class="way" :class="{ off: !ready(editor, 'app') }"><input v-model="pick" type="radio" value="app" :disabled="busy || !ready(editor, 'app')" />
          <span><b>{{ t('ed_app') }}</b>
            <span class="mut">{{ !editor.desktop ? t('ed_appOnlyMac') : editor.apps.length ? t('ed_appFound').replace('{apps}', editor.apps.join(t('ed_and'))) : t('ed_noApp') }}</span></span></label>
        <label class="way"><input v-model="pick" type="radio" value="download" :disabled="busy" />
          <span><b>{{ t('ed_dl') }}</b><span class="mut">{{ t('ed_dl_short') }}</span></span></label>
      </fieldset>
      <WcProgress v-if="pick === 'wordcraft'" />
      <p v-if="failed" class="errm" role="alert">{{ failed }}</p>
    </Modal>
  </span>
</template>

<style scoped>
.opendoc{display:inline-flex;gap:6px;align-items:center;flex-wrap:wrap}
.icon{display:inline-grid;place-items:center;padding:.35rem .45rem}
.icon svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;display:block}
.ways{border:0;margin:0;padding:0;display:flex;flex-direction:column;gap:8px;min-width:0}
.way{display:grid;grid-template-columns:18px minmax(0,1fr);gap:12px;border:1px solid var(--line2);border-radius:10px;padding:10px 14px;margin:0;cursor:pointer}
.way:has(input:checked){border:2px solid var(--fg);padding:9px 13px}
.way input{margin:3px 0 0;accent-color:var(--fg);width:18px;height:18px}
.way>span{display:flex;flex-direction:column}
.way.off{cursor:default}.way.off b{color:var(--mut)}
</style>
