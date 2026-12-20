<script setup>
// Ich → Stil & Vorlagen: one card per template family with example pages of every type; a click opens the big preview.
// One family is used for all documents (studio.family); "Für Fortgeschrittene" lets a single type differ.
import { computed, nextTick, onMounted, reactive, ref, useTemplateRef } from 'vue';
import { api } from '../../api.js';
import { me, loadMe } from './me.js';
import { t } from '../../i18n.js';
import Modal from '../../Modal.vue';
import RowMenu from '../../RowMenu.vue';
import OpenDoc from '../../OpenDoc.vue';

const TYPES = ['anschreiben', 'lebenslauf', 'motivation', 'erklaerung'];
const chosen = ref('Sand'); // the family for all documents
const failed = reactive({}); // template id → its example could not be drawn
const flash = ref(null); // { title, text } on top after a change
const message = ref('');
const big = useTemplateRef('big');
const view = reactive({ family: '', type: 'anschreiben', pages: null, error: false, pdfFailed: false });
const dialog = ref(null); // { kind: 'copy' | 'rename' | 'delete', from, name, uses, error }
const busy = ref(false);
const say = (key, values) => Object.entries(values).reduce((s, [k, v]) => s.replaceAll(`{${k}}`, v), t(key));

const families = computed(() => {
  const map = new Map();
  for (const x of [...me.templates].sort((a, b) => b.builtin - a.builtin)) if (x.family) (map.get(x.family) ?? map.set(x.family, []).get(x.family)).push(x);
  return [...map].map(([name, rows]) => ({ name, builtin: rows[0].builtin, of: (type) => rows.find((r) => r.doc_type === type), types: TYPES.filter((type) => rows.some((r) => r.doc_type === type)) }));
});
const sand = (type) => me.templates.find((x) => x.family === 'Sand' && x.doc_type === type);
const shown = (f, type) => f.of(type) ?? sand(type); // what this family uses for a type
const apart = computed(() => me.templates.filter((x) => x.override).length);
const fam = computed(() => families.value.find((f) => f.name === view.family));
const pic = (x, page = 1) => `/api/v1/studio/templates/${x.id}/sample/${page}?rev=${x.rev}`;
const noPictures = computed(() => Object.keys(failed).length > 0);
const describe = (f) => (f.builtin ? (t(`tpl_d_${f.name}`) === `tpl_d_${f.name}` ? '' : t(`tpl_d_${f.name}`)) : t('tpl_own'));
const count = (f) => (f.types.length === TYPES.length ? `${f.types.length} ${t('tpl_typeN')}` : `${f.types.length} ${t(f.types.length === 1 ? 'tpl_type1' : 'tpl_typeN')}: ${f.types.map((x) => t(x)).join(', ')}`);

async function load() {
  chosen.value = (await api('/studio/settings')).family;
}
onMounted(() => load().catch((e) => (message.value = e.text)));
async function run(action) {
  message.value = '';
  busy.value = true;
  try {
    await action();
    await Promise.all([loadMe(), load()]);
    return true;
  } catch (e) {
    message.value = e.text;
    return false;
  } finally {
    busy.value = false;
  }
}

// ---- the big preview
async function open(f, type = 'anschreiben') {
  Object.assign(view, { family: f.name, pdfFailed: false });
  await nextTick();
  big.value.showModal();
  show(type);
}
async function show(type) {
  Object.assign(view, { type, pages: null, error: false });
  const x = shown(fam.value, type);
  try {
    const { pages } = await api(`/studio/templates/${x.id}/sample`);
    if (view.type === type) view.pages = pages;
  } catch {
    if (view.type === type) view.error = true;
  }
}
// "Mit deinen Angaben als PDF ansehen": a new tab with the PDF; when it cannot be made, the error shows here
async function asPdf() {
  view.pdfFailed = false;
  const tab = window.open('about:blank', '_blank');
  const res = await fetch(`/api/v1/studio/templates/${shown(fam.value, view.type).id}/preview`).catch(() => null);
  if (res?.ok) tab.location = URL.createObjectURL(await res.blob());
  else (tab?.close(), (view.pdfFailed = true));
}
async function useFamily() {
  const name = view.family;
  if (await run(() => api('/studio/templates/family', { method: 'PUT', body: { family: name } }))) {
    big.value.close();
    flash.value = { title: `${name} ${t('tpl_nowAll')}`, text: t('tpl_nowAllHint') };
  }
}

// ---- copy, rename, duplicate, delete
function startCopy(f) {
  dialog.value = { kind: 'copy', from: f.name, name: f.builtin ? `${f.name} – ${t('tpl_myVersion')}` : `${f.name} (${t('tpl_copySuffix')})`, n: f.types.length, error: '' };
}
const startRename = (f) => (dialog.value = { kind: 'rename', from: f.name, name: f.name, error: '' });
async function startDelete(f) {
  const uses = await api(`/studio/templates/families/${encodeURIComponent(f.name)}/uses`).catch((e) => ((message.value = e.text), null));
  if (uses) dialog.value = { kind: 'delete', from: f.name, uses, next: uses.chosen ? 'Sand' : chosen.value };
}
const usage = (d) => {
  const lines = [];
  if (d.uses.applications) lines.push(d.uses.applications === 1 ? say('tpl_usedApp', { next: d.next }) : say('tpl_usedApps', { n: d.uses.applications, next: d.next }));
  if (d.uses.profiles) lines.push(say('tpl_usedProfiles', { n: d.uses.profiles, next: d.next }));
  if (d.uses.chosen) lines.push(t('tpl_usedChosen'));
  return lines.length ? lines : [t('tpl_usedNone')];
};
async function confirm() {
  const d = dialog.value;
  if (d.kind !== 'delete' && !d.name.trim()) return (d.error = t('tpl_nameEmpty'));
  busy.value = true;
  try {
    const family = encodeURIComponent(d.from);
    if (d.kind === 'copy') await api('/studio/templates/families', { method: 'POST', body: { from: d.from, name: d.name.trim() } });
    if (d.kind === 'rename') await api(`/studio/templates/families/${family}`, { method: 'PATCH', body: { name: d.name.trim() } });
    if (d.kind === 'delete') await api(`/studio/templates/families/${family}`, { method: 'DELETE' });
    await Promise.all([loadMe(), load()]);
    dialog.value = null;
    if (d.kind === 'copy') {
      big.value?.close();
      flash.value = { title: t('tpl_copied'), text: say('tpl_copiedHint', { name: d.name.trim(), chosen: chosen.value }) };
    }
  } catch (e) {
    if (d.kind === 'delete') (dialog.value = null, (message.value = e.text));
    else d.error = e.text === 'name_taken' || e.status === 409 ? t('tpl_nameTaken') : e.text;
  } finally {
    busy.value = false;
  }
}
const pick = (type, id) => run(() => api(`/studio/templates/${id}/default`, { method: 'PUT' }));
</script>

<template>
  <div v-if="flash" class="card tplflash" role="status"><b>✓ {{ flash.title }}</b><span class="mut">{{ flash.text }}</span></div>
  <p v-if="message" class="fail" role="alert">⚠ {{ message }}</p>
  <p v-if="noPictures" class="card tplhint" role="status">⚠ {{ t('tpl_noPictures') }} <span class="mut">{{ t('tpl_noConverter') }}</span></p>

  <div class="tplgal">
    <article v-for="f in families" :key="f.name" class="card tplcard" :class="{ on: f.name === chosen }">
      <button type="button" class="tplopen" :aria-label="f.name" @click="open(f)">
        <span class="tplthumbs">
          <span v-for="type in TYPES" :key="type" class="tplpage" :class="{ fall: !f.of(type) }">
            <img v-if="shown(f, type) && !failed[shown(f, type).id]" :src="pic(shown(f, type))" :alt="t(type)" loading="lazy" @error="failed[shown(f, type).id] = true" />
            <span v-else class="tplph">{{ t(type) }}</span>
          </span>
        </span>
      </button>
      <div class="tplmeta">
        <h3><button type="button" class="tplname" @click="open(f)">{{ f.name }}</button>
          <span v-if="f.name === chosen" class="tag tplon">✓ {{ t('tpl_chosen') }}<template v-if="apart"> · {{ apart }} {{ t(apart === 1 ? 'tpl_type1' : 'tpl_typeN') }} {{ t('tpl_apart') }}</template></span></h3>
        <p v-if="describe(f)">{{ describe(f) }}</p>
        <p class="mut">{{ count(f) }}</p>
        <p v-if="f.types.length < TYPES.length" class="tpllack">{{ t('tpl_lacks') }}</p>
      </div>
      <RowMenu v-if="!f.builtin" class="tplmenu">
        <button type="button" @click="startRename(f)">{{ t('tpl_rename') }}</button>
        <button type="button" @click="startCopy(f)">{{ t('tpl_duplicate') }}</button>
        <button type="button" @click="startDelete(f)">{{ t('tpl_delete') }}</button>
      </RowMenu>
    </article>
  </div>
  <p class="mut">{{ t('tpl_elsewhere') }}</p>
  <a class="btn phoneonly tplup" href="#/templates">{{ t('uploadTemplate') }}</a>

  <details class="card tpladv">
    <summary>{{ t('tpl_adv') }}</summary>
    <p class="mut">{{ t('tpl_advHint') }}</p>
    <div class="tplsel">
      <label v-for="type in TYPES" :key="type">{{ t(type) }}
        <select :value="me.templates.find((x) => x.doc_type === type && x.is_default)?.id" :disabled="busy" @change="pick(type, $event.target.value)">
          <option v-for="x in me.templates.filter((y) => y.doc_type === type)" :key="x.id" :value="x.id">{{ x.family || x.name }}</option>
        </select>
      </label>
    </div>
  </details>

  <dialog ref="big" class="modal tplview" :aria-label="view.family" @close="view.family = ''">
    <template v-if="fam">
      <header>
        <h2>{{ fam.name }}</h2><p v-if="!fam.builtin" class="mut">{{ t('tpl_ownLead') }}</p>
        <button type="button" class="tplx" :aria-label="t('closeIt')" @click="big.close()">×</button>
        <nav class="tpltabs" role="tablist">
          <button v-for="type in TYPES" :key="type" type="button" role="tab" :aria-selected="view.type === type" @click="show(type)">{{ t(type) }}</button>
          <span class="tplsoon" aria-disabled="true"><i>{{ t('tpl_project') }}</i><small>{{ t('tpl_later') }}</small></span>
        </nav>
      </header>
      <div class="mbody tplbody">
        <p v-if="!fam.of(view.type)" class="tplnote">ⓘ {{ t('tpl_missing') }}</p>
        <div v-else-if="!fam.builtin" class="tpledit">
          <span class="mut">{{ t(view.type) }} {{ t('tpl_thisType') }}</span>
          <OpenDoc :file-id="fam.of(view.type).file_id" :name="t(view.type)" :label="`${t(view.type)} ${t('tpl_editType')}`" />
        </div>
        <p v-if="view.error" class="tplph big">{{ t('tpl_noPictures') }} {{ t('tpl_noConverter') }}</p>
        <p v-else-if="!view.pages" class="mut tplwait" role="status">{{ t('tpl_drawing') }}</p>
        <img v-for="n in view.pages ?? 0" v-else :key="n" class="tplsheet" :src="pic(shown(fam, view.type), n)" :alt="`${t(view.type)} ${n}`" />
        <p class="mut tplc">{{ t('tpl_example') }}<br /><a href="#" @click.prevent="asPdf">{{ t('tpl_asPdf') }}</a></p>
        <div v-if="view.pdfFailed" class="tplerr" role="alert"><b>⚠ {{ t('tpl_pdfFailed') }}</b> {{ t('tpl_noConverter') }}</div>
      </div>
      <footer>
        <template v-if="fam.builtin"><button type="button" class="wideonly" @click="startCopy(fam)">{{ t('tpl_copyEdit') }}</button><span class="mut wideonly tplstay">{{ t('tpl_builtinStays') }}</span></template>
        <span class="tplgap" />
        <button type="button" @click="big.close()">{{ t('closeIt') }}</button>
        <span v-if="fam.name === chosen && !apart" class="tplused">✓ {{ t('tpl_inUse') }}</span>
        <button v-else type="button" class="p" :disabled="busy" @click="useFamily">{{ t('tpl_useAll') }}</button>
      </footer>
    </template>
  </dialog>

  <Modal v-if="dialog?.kind === 'copy' || dialog?.kind === 'rename'" :title="dialog.kind === 'copy' ? say('tpl_copyOf', { name: dialog.from }) : t('tpl_renameTitle')"
    :ok="dialog.kind === 'copy' ? t('tpl_copyMake') : t('tpl_rename')" :busy="busy" @save="confirm" @close="dialog = null">
    <label for="tplname">{{ t('name') }}</label>
    <p v-if="dialog.error" id="tplname-error" class="errm">{{ dialog.error }}</p>
    <input id="tplname" v-model="dialog.name" maxlength="100" :aria-describedby="dialog.error ? 'tplname-error' : undefined" />
    <p v-if="dialog.kind === 'copy'" class="mut">{{ say('tpl_copyN', { n: dialog.n }) }}</p>
  </Modal>
  <Modal v-if="dialog?.kind === 'delete'" :title="say('tpl_deleteTitle', { name: dialog.from })" :ok="t('tpl_deleteOk')" :busy="busy" @save="confirm" @close="dialog = null">
    <p v-for="line in usage(dialog)" :key="line">{{ line }}</p>
  </Modal>
</template>

<style scoped>
.tplgal{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:16px;margin-bottom:16px}
.tplcard{position:relative;min-width:0;padding:12px;display:flex;flex-direction:column;gap:10px}
.tplcard.on{border:2px solid var(--fg);padding:11px}
.tplopen{border:0;padding:0;background:none;display:block;width:100%}
.tplthumbs{display:grid;grid-template-columns:1fr 1fr;gap:6px;background:var(--soft);border-radius:8px;padding:8px}
.tplpage{aspect-ratio:210/297;background:#fff;border:1px solid var(--line);overflow:hidden;display:block}
.tplpage img{width:100%;height:100%;object-fit:cover;object-position:top;display:block}
.tplpage.fall{opacity:.45;border:1px dashed var(--mut)}
.tplph{display:grid;place-items:center;height:100%;padding:4px;font-size:11px;color:#62666d;text-align:center}
.tplmeta h3{display:flex;flex-wrap:wrap;align-items:center;gap:8px;font-size:16px;margin:0 0 4px}
.tplmeta p{margin:0 0 2px}
.tplname{border:0;padding:0;background:none;font-weight:700;font-size:16px}
.tplon{border:1px solid var(--line2,var(--line));background:var(--soft);font-weight:600}
.tpllack{color:var(--warn);font-weight:600}
.tplmenu{position:absolute;top:18px;right:18px}
.tplflash{display:flex;flex-direction:column;gap:2px;margin-bottom:16px;border-left:4px solid var(--ok,#1e7a45)}
.tplhint{margin-bottom:16px}
.tplup{text-align:center}
.tpladv{margin-top:16px}.tpladv summary{cursor:pointer;font-weight:600}.tpladv[open] summary{margin-bottom:8px}
.tplsel{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px 24px}.tplsel select{max-width:260px}
dialog.tplview{width:min(780px,calc(100vw - 28px));height:min(940px,92vh);flex-direction:column}
.tplview header{position:relative;padding:16px 20px 0;border-bottom:1px solid var(--line)}
.tplx{position:absolute;top:10px;right:12px;border:0;background:none;font-size:22px;line-height:1;padding:6px 10px}
.tpltabs{display:flex;gap:4px;overflow-x:auto;margin-top:8px;scrollbar-width:none}
.tpltabs button{flex:none;border:0;border-bottom:3px solid transparent;border-radius:0;background:none;padding:8px 8px 10px;white-space:nowrap;color:var(--mut)}
.tpltabs button[aria-selected=true]{border-bottom-color:var(--fg);color:var(--fg);font-weight:700}
.tplsoon{flex:none;display:flex;flex-direction:column;align-items:center;padding:4px 8px;color:var(--mut);white-space:nowrap}.tplsoon small{border:1px dashed var(--mut);border-radius:4px;padding:0 6px;font-size:11px}
.tplbody{background:var(--soft);display:flex;flex-direction:column;align-items:center;gap:12px}
.tplsheet{width:min(440px,100%);background:#fff;box-shadow:0 2px 10px var(--shadow,#0002)}
.tpledit{display:flex;justify-content:space-between;align-items:center;gap:12px;width:min(440px,100%)}
.tplnote{width:min(440px,100%);margin:0;padding:8px 12px;border-radius:8px;background:var(--warns);color:var(--warn)}
.tplwait{padding:80px 0}
.tplph.big{width:min(440px,100%);aspect-ratio:210/297;background:var(--card);border:1px dashed var(--mut);padding:24px;font-size:14px;color:var(--mut)}
.tplc{text-align:center;margin:0}.tplc a{text-decoration:underline;color:var(--fg)}
.tplerr{width:min(440px,100%);padding:8px 12px;border-radius:8px;background:var(--card);border:1px solid var(--line)}
.tplview footer{align-items:center}.tplgap{flex:1}.tplstay{max-width:14em;font-size:13px;line-height:1.3}
.tplused{font-weight:600;padding:0 8px}
@media(max-width:700px){
  .tplgal{grid-template-columns:1fr 1fr;gap:10px}
  .tplcard{padding:8px}.tplcard.on{padding:7px}.tplmeta p:not(.mut):not(.tpllack){display:none}
  .tplsel{grid-template-columns:1fr}
  dialog.tplview{width:100%;height:96vh;max-height:96vh}
  .tplview footer button.p{flex:1}
}
</style>
