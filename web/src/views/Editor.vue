<script setup>
// One stored .docx, edited one of three ways (step): in WordCraft (an iframe, see docs/wordcraft.md), in an app on
// this Mac ('app'), or downloaded and uploaded again ('download'). App.vue makes a new instance, and so a new
// iframe, for every document: WordCraft would drop unsaved changes when a second one is opened.
import { ref, shallowRef, computed, onMounted, onUnmounted } from 'vue';
import { api } from '../api.js';
import { t, fmt } from '../i18n.js';
import { guard } from '../guard.js';
import { editor, loadEditor, appOf } from '../editor.js';

const props = defineProps({ arg: { type: String, default: '' }, step: { type: String, default: '' } });
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const FONTS = ['Lato', 'Gelasio'].flatMap((f) => ['Regular', 'Bold', 'Italic', 'BoldItalic'].map((w) => `${f}-${w}.ttf`))
  .concat('Lato-Light.ttf', 'Lato-LightItalic.ttf');
// the placeholders Jobinator fills (server/modules/stimme placeholders() and studio values())
const PH = {
  ed_phMe: ['Name', 'NAME', 'Headline', 'Strasse', 'PLZ', 'Ort', 'PLZ_Ort', 'Adresse', 'Telefon', 'Mobil', 'Email', 'Geburtsdatum', 'Geburtsort', 'Familienstand', 'Datum', 'Anrede', 'Grussformel'],
  ed_phApp: ['Stelle', 'Firma', 'Firma_Anschrift', 'Anlagen'],
};
const AUTOSAVE_MS = 2000;

const back = sessionStorage.getItem('editorBack') || '';
const frame = ref(null);
const src = ref('');
const title = ref('');
const note = ref('');
const learned = ref(0); // new questions from this save: what the person changed in the AI draft (stimme)
const changed = ref(false); // as WordCraft reports it
const pending = shallowRef(null); // the save to retry if the server refuses it
const saving = ref(false);
const savedOnce = ref(false);
const listOpen = ref(true);
const dirty = computed(() => changed.value || !!pending.value);

let target = { id: props.arg, name: '', kind: null };
let content = null;
let queue = Promise.resolve();
let timer = null;

// The web build has no system fonts: it reads added ones from its own IndexedDB.
async function addFonts() {
  const fonts = await Promise.all(FONTS.map(async (f) => {
    const res = await fetch(`/fonts/${f}`);
    if (!res.ok) throw new Error(f);
    return [f, new Uint8Array(await res.arrayBuffer())];
  }));
  await new Promise((resolve, reject) => {
    const open = indexedDB.open('wordcraft', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('fonts');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('fonts', 'readwrite');
      for (const [key, bytes] of fonts) tx.objectStore('fonts').put(bytes, key);
      tx.oncomplete = () => { open.result.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
    };
  });
}

async function load() {
  const { id } = target;
  const [meta] = await Promise.all([api(`/files/${encodeURIComponent(id)}/meta`), loadEditor()]);
  title.value = meta.name.replace(/\.docx$/i, '');
  if (!/\.docx$/i.test(meta.name)) return (note.value = t('notDocx'));
  target.name = meta.name.replace(/[/\\:]/g, '-');
  target.kind = meta.kind;
  if (props.step === 'app') return openInApp();
  if (props.step) return;
  if (!editor.value.wordcraft.installed) return (note.value = t('noEditor'));
  const file = await fetch(`/api/v1/files/${encodeURIComponent(id)}`);
  if (!file.ok) throw new Error(file.statusText);
  content = await file.arrayBuffer();
  await addFonts().catch(() => {}); // without them the editor uses its own fonts
  src.value = `/wordcraft/index.html?host=parent${editor.value.wordcraft.german ? '&dict=de-DE' : ''}`;
}

function download(file, bytes) {
  const url = URL.createObjectURL(new Blob([bytes]));
  Object.assign(document.createElement('a'), { href: url, download: file }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  note.value = `${t('downloaded')} ${file}`;
}

// source: 'editor' joins the next saves into the version this one makes; an upload by hand is a version of its own
async function upload(save, source = 'editor') {
  if (!save) return;
  const { bytes, file } = save;
  const { id, name, kind } = file;
  saving.value = true;
  // fresh: the first save of this session must not replace a version an earlier session made
  const url = id ? `/api/v1/files/${encodeURIComponent(id)}/content${savedOnce.value ? '' : '?fresh=1'}` : `/api/v1/files?${new URLSearchParams({ name, ...(kind && { kind }) })}`;
  // not api(): an expired session must not replace this view, the document only exists here
  const send = (to, method) => fetch(to, { method, headers: { 'content-type': DOCX }, body: bytes }).catch(() => null);
  let res = await send(url, id ? 'PUT' : 'POST');
  if (res?.status === 409) {
    // an application document of the studio module: a save is a new version there
    const conflict = await res.json().catch(() => null);
    if (conflict?.error === 'versioned') {
      res = await send(`/api/v1/studio/applications/${conflict.application_id}/documents/${conflict.doc_type}/versions?source=${source}`, 'POST');
    }
  }
  const row = res?.ok ? await res.json().catch(() => null) : null;
  saving.value = false;
  if (!row) return (note.value = t(res?.status === 401 ? 'sessionGone' : 'saveFailed'));
  file.id = row.file_id ?? row.id;
  if (file === target && (frame.value || props.step)) history.replaceState(null, '', `#/studio/edit/${file.id}${props.step ? `/${props.step}` : ''}`);
  if (pending.value === save) pending.value = null;
  savedOnce.value = true;
  note.value = '';
  if (row.learn > 0) learned.value = row.learn;
}

// Only a .docx is the document; anything else (PDF, PNG, a copy) is a download.
function save({ name: saved, bytes, saveAs }) {
  if (!/\.docx$/i.test(saved) || (!saveAs && saved !== target.name)) return download(saved, bytes);
  if (saved !== target.name) target = { id: null, name: saved, kind: target.kind };
  const entry = { bytes, file: target };
  pending.value = entry;
  queue = queue.then(() => upload(entry));
}

// Autosave: the host may ask WordCraft to save (docs/wordcraft.md), which answers with wordcraft:save.
function autosave() {
  clearTimeout(timer);
  timer = setTimeout(() => frame.value?.contentWindow.wordcraft?.execute('file.save', {}).catch(() => {}), AUTOSAVE_MS);
}

function onMessage(event) {
  if (!frame.value || event.source !== frame.value.contentWindow || event.origin !== location.origin) return;
  const message = event.data;
  if (message?.type === 'wordcraft:ready' && content) {
    frame.value.contentWindow.postMessage({ type: 'wordcraft:open', name: target.name, bytes: content }, location.origin, [content]);
    content = null;
    // shortcut: there is no "opened" message, so fit the page after a moment; use one when the contract has it.
    setTimeout(() => frame.value?.contentWindow.wordcraft?.execute('view.pageWidth', {}), 1500);
  } else if (message?.type === 'wordcraft:dirty') {
    changed.value = !!message.dirty;
    if (changed.value) autosave();
  } else if (message?.type === 'wordcraft:save') save(message);
  else if (message?.type === 'wordcraft:failed') note.value = `${t('editorFailed')} ${message.error ?? ''}`;
}
const mark = (name) => `{{${name}}}`;
const insert = (name) => frame.value?.contentWindow.wordcraft?.execute('text.insert', { text: mark(name) }).catch(() => {});

// ---------- in an app on this Mac: the server opens it there and takes over every save
const opened = ref(null); // { app, taken_at, error }
let poll = null;
const app = computed(() => opened.value?.app ?? (editor.value && appOf(editor.value)));
async function openInApp() {
  opened.value = await api(`/studio/open/${encodeURIComponent(target.id)}`, { method: 'POST', body: { app: appOf(editor.value) } });
  poll = setInterval(() => api(`/studio/open/${encodeURIComponent(target.id)}`).then((x) => (opened.value = x), () => {}), 2000);
}
const showAgain = () => api(`/studio/open/${encodeURIComponent(target.id)}/show`, { method: 'POST' }).catch((e) => (note.value = e.text));
async function done() {
  clearInterval(poll);
  await api(`/studio/open/${encodeURIComponent(target.id)}`, { method: 'DELETE' }).catch(() => {});
  location.hash = back || '#/templates';
}
const time = (iso) => (new Date(iso).toDateString() === new Date().toDateString() ? new Date(iso).toTimeString().slice(0, 5) : fmt(iso));

// ---------- download and upload again
const picked = ref(null);
const uploaded = ref(false);
async function uploadFile(file) {
  if (!file) return;
  if (!/\.docx$/i.test(file.name)) return (note.value = t('ed_onlyDocx'));
  uploaded.value = false;
  await upload({ bytes: await file.arrayBuffer(), file: target }, 'upload');
  uploaded.value = !note.value;
}

const leaving = () => !dirty.value || confirm(t('leaveUnsaved'));
const onUnload = (event) => dirty.value && event.preventDefault();

onMounted(() => {
  addEventListener('message', onMessage);
  addEventListener('beforeunload', onUnload);
  guard.checks.add(leaving);
  load().catch((e) => (note.value = e.text ?? t('openFailed')));
});
onUnmounted(() => {
  clearTimeout(timer);
  clearInterval(poll);
  removeEventListener('message', onMessage);
  removeEventListener('beforeunload', onUnload);
  guard.checks.delete(leaving);
});
</script>

<template>
  <div class="editor" :class="{ page: step }">
    <div class="head">
      <nav class="crumb" :aria-label="t('ed_path')"><a v-if="back" :href="back">‹ {{ t('ed_back') }}</a><span v-if="back" class="sep">·</span><b>{{ title }}</b></nav>
      <span class="state" role="status">
        <template v-if="!step">
          <span v-if="saving" class="mut">{{ t('saving') }}</span>
          <span v-else-if="dirty" class="wt">● {{ t('unsaved') }}</span>
          <span v-else-if="savedOnce" class="saved">✓ {{ t('saved') }}</span>
        </template>
        <button v-if="pending && !saving" class="p" @click="queue = queue.then(() => upload(pending))">{{ t('retry') }}</button>
        <span class="mut">{{ note || (src || !title || step ? '' : t('loadingDoc')) }}</span>
        <a v-if="note === t('noEditor')" class="btn" href="#/docs">{{ t('set_docs') }}</a>
        <span v-if="learned" class="note">{{ learned }} {{ t('ed_learn') }} <a class="link" href="#/me/stimme">{{ t('ed_learnLook') }}</a></span>
      </span>
    </div>

    <template v-if="!step">
      <div v-if="src" class="edgrid" :class="{ closed: !listOpen }">
        <iframe ref="frame" :src="src" :title="title" />
        <details class="phs" :open="listOpen" @toggle="listOpen = $event.target.open">
          <summary>{{ t('placeholders') }}</summary>
          <p class="hint">{{ t('ed_phHint') }}</p>
          <template v-for="(names, group) in PH" :key="group">
            <h4>{{ t(group) }}</h4>
            <button v-for="n in names" :key="n" type="button" class="ph" @click="insert(n)">{{ t(`ph_${n}`) }} <code>{{ mark(n) }}</code></button>
          </template>
        </details>
      </div>
      <p v-if="src" class="credit mut">{{ t('ed_credit').replace('{v}', editor?.wordcraft.version ?? '') }} <a class="link" href="https://github.com/storytold/wordcraft" target="_blank" rel="noopener">{{ t('ed_about') }}</a></p>
    </template>

    <div v-else-if="step === 'app' && opened" class="card mid">
      <h2>{{ t('ed_inApp').replace('{name}', title).replace('{app}', app) }}</h2>
      <p>{{ t('ed_inAppLead') }}</p>
      <p class="taken">
        <span v-if="opened.error" class="wt">⚠ {{ t('ed_takeFailed') }}</span>
        <span v-else-if="opened.taken_at" class="okt">✓ {{ t('ed_taken').replace('{time}', time(opened.taken_at)) }}</span>
        <span v-else class="mut">{{ t('ed_nothingYet') }}</span>
      </p>
      <p class="mut">{{ t('ed_phNote') }}</p>
      <div class="acts"><button type="button" @click="showAgain">{{ t('ed_showIn').replace('{app}', app) }}</button><span class="grow" /><button type="button" class="p" @click="done">{{ t('set_done') }}</button></div>
    </div>

    <div v-else-if="step === 'download' && title" class="card mid">
      <h2>{{ t('ed_dlTitle').replace('{name}', title) }}</h2>
      <p class="mut">{{ t('ed_dlLead') }}</p>
      <ol class="steps">
        <li><b>{{ t('ed_step1') }}</b><a class="btn" :href="`/api/v1/files/${target.id}`" download>{{ t('ed_step1b').replace('{name}', title) }}</a></li>
        <li><b>{{ t('ed_step2') }}</b><span class="mut">{{ t('ed_step2d') }}</span></li>
        <li><b>{{ t('ed_step3') }}</b>
          <div class="drop" @dragover.prevent @drop.prevent="uploadFile($event.dataTransfer.files[0])">
            <p class="mut">{{ t('ed_drop') }}</p>
            <input ref="picked" type="file" accept=".docx" hidden @change="uploadFile($event.target.files[0])" />
            <button type="button" class="p" :disabled="saving" @click="picked.click()">{{ saving ? t('saving') : t('ed_upload') }}</button>
            <p v-if="uploaded" class="okt" role="status">✓ {{ t('ed_uploaded') }}</p>
          </div>
        </li>
      </ol>
    </div>
  </div>
</template>

<style scoped>
.editor{display:flex;flex-direction:column;height:calc(100vh - 36px);height:calc(100dvh - 36px)}
.editor.page{height:auto}
.head{display:flex;flex-wrap:wrap;gap:10px 16px;align-items:center;justify-content:space-between;margin-bottom:8px;min-height:36px}
.crumb{display:flex;flex-wrap:wrap;gap:8px;align-items:center;font-size:15px;min-width:0}.crumb a{font-weight:600}.crumb .sep{color:var(--mut)}.crumb b{font-size:17px;overflow-wrap:anywhere}
.state{display:flex;flex-wrap:wrap;gap:10px;align-items:center}
.edgrid{display:grid;grid-template-columns:minmax(0,1fr) 280px;gap:12px;flex:1;min-height:0}
.edgrid.closed{grid-template-columns:minmax(0,1fr) auto}
iframe{width:100%;height:100%;min-height:0;border:1px solid var(--line);border-radius:8px}
.phs{background:var(--card);border:1px solid var(--line);border-radius:8px;overflow-y:auto;min-height:0;align-self:start;max-height:100%}
.phs summary{padding:10px 14px;font-weight:700;cursor:pointer}
.phs .hint{padding:0 14px;margin:0 0 6px}
.phs h4{margin:12px 14px 4px;font-size:11.5px;letter-spacing:.06em;text-transform:uppercase;color:var(--mut)}
.ph{display:flex;justify-content:space-between;align-items:center;gap:8px;width:100%;font-size:13px;background:none;border:0;border-top:1px solid var(--line);border-radius:0;padding:5px 14px;text-align:left;min-height:0}
.ph:hover{background:var(--soft)}
.ph code{font-size:11.5px;color:var(--mut);white-space:nowrap}
.credit{font-size:12.5px;margin:6px 0 0}
.link{text-decoration:underline;text-decoration-color:var(--mut);text-underline-offset:3px}
.mid{max-width:620px;margin:56px auto 0;padding:28px 28px 24px;flex:none}
.mid h2{font-size:19px;margin:0 0 6px}.mid p{margin:0}.taken{margin-top:12px!important}.mid>.mut{margin-top:12px}
.acts{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-top:18px}.grow{flex:1}
.steps{padding-left:20px;margin:14px 0 0}.steps li{margin-bottom:16px}.steps li>b{display:block;margin-bottom:6px}
.drop{border:2px dashed var(--line2);border-radius:10px;padding:18px;text-align:center;margin-top:8px}.drop p{margin:0 0 10px}.drop .okt{margin:10px 0 0}
@media(max-width:700px){.editor{height:calc(100dvh - 86px - env(safe-area-inset-bottom))}.editor.page{height:auto}.edgrid{grid-template-columns:1fr}.phs{display:none}.mid{margin-top:16px;padding:20px 16px}}
</style>
