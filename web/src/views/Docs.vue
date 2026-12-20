<script setup>
// Settings → Dokumente bearbeiten (mockups/ui-entwurf-dokument-editor.html): the ways to edit a Word file, one of them
// the default, and the PDF converter. All of it holds for this installation only, not for synced devices.
import { onMounted, ref } from 'vue';
import { api } from '../api.js';
import { t } from '../i18n.js';
import { editor, loadEditor, appOf, installWordcraft } from '../editor.js';
import SettingsPage from '../SettingsPage.vue';
import WcProgress from '../WcProgress.vue';

const error = ref('');
const saved = ref(false);
const latest = ref(null); // the newest release, after "check for updates"
const checking = ref(false);
const updateFailed = ref(false);
onMounted(() => loadEditor().catch((e) => (error.value = e.text)));

async function put(body) {
  error.value = '';
  try { await api('/editor', { method: 'PUT', body }); await loadEditor(); saved.value = true; }
  catch (e) { error.value = e.text; }
}
async function load(version) {
  error.value = '';
  try { await installWordcraft(version); latest.value = null; }
  catch (e) { error.value = e.text; }
}
async function check() {
  checking.value = true;
  updateFailed.value = false;
  latest.value = await api('/editor/wordcraft/latest').then((x) => x.version, () => { updateFailed.value = true; return null; });
  checking.value = false;
}
async function remove() {
  if (!confirm(t('ed_removeQ'))) return;
  try { await api('/editor/wordcraft', { method: 'DELETE' }); await loadEditor(); }
  catch (e) { error.value = e.text; }
}
const newer = (a, b) => a.split('.').map(Number).reduce((r, n, i) => r || Math.sign(n - Number(b.split('.')[i])), 0) > 0;
</script>

<template>
  <SettingsPage :title="t('set_docs')" :lead="t('ed_lead')">
    <template #action><span v-if="saved" class="saved">✓ {{ t('saved') }}</span></template>
    <p v-if="error" class="errm" role="alert">{{ error }}</p>
    <div v-if="!editor && !error" class="card"><span class="sk" style="width:40%" /><span class="sk" /><span class="sk" style="width:70%" /></div>
    <div v-else-if="!editor" class="card"><button type="button" @click="loadEditor().then(() => (error = ''), () => {})">{{ t('me_retry') }}</button></div>
    <template v-else>
      <p class="hintbar phone-only">ⓘ {{ t('ed_mobile') }}</p>
      <fieldset class="ways" :aria-label="t('ed_defaultLabel')">
        <label class="way">
          <input type="radio" name="way" value="wordcraft" :checked="editor.default === 'wordcraft'" @change="put({ default: 'wordcraft' })" />
          <span class="wb">
            <span class="wtitle"><b>{{ t('ed_wc') }}</b><span v-if="editor.default === 'wordcraft'" class="tag">{{ t('ed_default') }}</span></span>
            <span>{{ t('ed_wc_d') }} <a class="link" href="https://github.com/storytold/wordcraft" target="_blank" rel="noopener">{{ t('ed_about') }}</a></span>
            <WcProgress v-if="editor.wordcraft.job" retry @retry="load(editor.wordcraft.job.german ? undefined : editor.wordcraft.job.version)" />
            <span v-else-if="!editor.wordcraft.installed" class="acts"><span class="mut">{{ t('ed_notLoaded') }}</span><button type="button" class="p" @click.prevent="load()">{{ t('ed_load') }}</button></span>
            <span v-else class="acts">
              <template v-if="latest && newer(latest, editor.wordcraft.version ?? '0.0.0')">
                <span class="wt">● {{ t(editor.wordcraft.german ? 'ed_updateNoDe' : 'ed_updateAvail').replace('{v}', latest) }}</span><span class="mut">{{ t('ed_youHave').replace('{v}', editor.wordcraft.version) }}</span>
                <a class="link" :href="`https://github.com/storytold/wordcraft/releases/tag/v${latest}`" target="_blank" rel="noopener">{{ t('ed_whatsNew') }}</a>
                <span class="grow" /><button type="button" :class="{ p: !editor.wordcraft.german }" @click.prevent="load(latest)">{{ t(editor.wordcraft.german ? 'ed_updateAnyway' : 'ed_update') }}</button>
              </template>
              <template v-else>
                <span :class="editor.wordcraft.german ? 'okt' : 'wt'">● {{ t(editor.wordcraft.german ? 'ed_versionDe' : 'ed_versionOfficial').replace('{v}', editor.wordcraft.version ?? '?') }}</span>
                <button v-if="editor.wordcraft.bundled && (!editor.wordcraft.german || editor.wordcraft.version !== editor.wordcraft.bundled)" type="button" class="p" @click.prevent="load()">{{ t('ed_reloadDe') }}</button>
                <span v-if="latest" class="mut">{{ t('ed_upToDate') }}</span>
                <span v-if="updateFailed" class="mut">{{ t('ed_updateFailed') }}</span>
                <span class="grow" /><button type="button" :disabled="checking" @click.prevent="check">{{ checking ? '…' : t('ed_checkUpdate') }}</button>
              </template>
              <button type="button" @click.prevent="remove">{{ t('ed_remove') }}</button>
            </span>
          </span>
        </label>
        <label class="way" :class="{ off: !editor.desktop || !editor.apps.length }">
          <input type="radio" name="way" value="app" :checked="editor.default === 'app'" :disabled="!editor.desktop || !editor.apps.length" @change="put({ default: 'app', app: appOf(editor) })" />
          <span class="wb">
            <span class="wtitle"><b>{{ t('ed_app') }}</b><span v-if="editor.default === 'app'" class="tag">{{ t('ed_default') }}</span></span>
            <span>{{ t('ed_app_d') }}</span>
            <span v-if="!editor.desktop" class="why">ⓘ {{ t('ed_appOnlyMac') }}</span>
            <span v-else-if="!editor.apps.length" class="why">ⓘ {{ t('ed_noApp') }}</span>
            <template v-else>
              <span class="field"><span class="lbl" id="ed-app">{{ t('ed_appLabel') }}</span><span class="hint">{{ t('ed_appHint') }}</span>
                <select aria-labelledby="ed-app" :value="appOf(editor)" @change="put({ app: $event.target.value })" @click.stop>
                  <option v-for="a in editor.apps" :key="a" :value="a">{{ a }}</option>
                </select></span>
              <span class="mut">{{ t('ed_phNote') }}</span>
            </template>
          </span>
        </label>
        <label class="way">
          <input type="radio" name="way" value="download" :checked="editor.default === 'download'" @change="put({ default: 'download' })" />
          <span class="wb">
            <span class="wtitle"><b>{{ t('ed_dl') }}</b><span v-if="editor.default === 'download'" class="tag">{{ t('ed_default') }}</span></span>
            <span>{{ t('ed_dl_d') }}</span>
          </span>
        </label>
      </fieldset>

      <section class="blk">
        <h2>{{ t('ed_pdf') }}</h2>
        <p class="mut">{{ t('ed_pdf_d') }}</p>
        <div class="card acts">
          <span v-if="editor.pdf.found" class="okt">● {{ t(editor.pdf.builtIn ? 'ed_pdfBuiltIn' : 'ed_pdfApp').replace('{v}', editor.pdf.version) }}</span>
          <span v-else class="wt">⚠ {{ t('ed_pdfMissing') }}</span>
          <span class="grow" />
          <a class="btn" href="/api/v1/editor/pdf-test" target="_blank" rel="noopener">{{ t('ed_pdfTest') }}</a>
        </div>
      </section>
    </template>
  </SettingsPage>
</template>

<style scoped>
.ways{border:0;margin:0;padding:0;display:flex;flex-direction:column;gap:10px;min-width:0}
.way{display:grid;grid-template-columns:20px minmax(0,1fr);gap:12px;background:var(--card);border:1px solid var(--line2);border-radius:10px;padding:14px 16px;margin:0;cursor:pointer}
.way:has(input:checked){border:2px solid var(--fg);padding:13px 15px}
.way input{margin:3px 0 0;accent-color:var(--fg);width:18px;height:18px}
.way.off{cursor:default}.way.off b{color:var(--mut)}
.wb{display:flex;flex-direction:column;gap:6px;min-width:0}
.wtitle{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.wtitle b{font-size:15px}
.acts{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;margin-top:4px}
.card.acts{margin-top:0}
.grow{flex:1}
.why{font-weight:600}
.field{display:flex;flex-direction:column;margin:4px 0 2px}.field select{width:260px;max-width:100%}.lbl{font-size:13px;font-weight:600;margin-bottom:5px}
.link{text-decoration:underline;text-decoration-color:var(--mut);text-underline-offset:3px}
.blk{margin-top:28px}.blk h2{font-size:17px;margin:0 0 4px}.blk>.mut{margin:0 0 10px}
.hintbar{border:1px solid var(--line2);background:var(--card);border-radius:8px;padding:8px 12px;margin:0 0 12px}
.phone-only{display:none}@media(max-width:700px){.phone-only{display:block}}
.sk{display:block;height:12px;border-radius:6px;background:var(--soft);margin-bottom:8px}
</style>
