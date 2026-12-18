<script setup>
// One stored .docx in WordCraft (an iframe, see docs/wordcraft.md). App.vue makes a new instance, and so a
// new iframe, for every document: WordCraft would drop unsaved changes when a second one is opened.
import { ref, shallowRef, computed, onMounted, onUnmounted } from 'vue';
import { api } from '../api.js';
import { t, lang } from '../i18n.js';
import { guard } from '../guard.js';

const props = defineProps({ arg: { type: String, default: '' } });
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const FONTS = ['Lato', 'Gelasio'].flatMap((f) => ['Regular', 'Bold', 'Italic', 'BoldItalic'].map((w) => `${f}-${w}.ttf`))
  .concat('Lato-Light.ttf', 'Lato-LightItalic.ttf');

// set by App.vue when the editor was opened from an application
const back = sessionStorage.getItem('editorBack');
const frame = ref(null);
const src = ref('');
const title = ref('');
const note = ref('');
const changed = ref(false); // as WordCraft reports it
const pending = shallowRef(null); // the save to retry if the server refuses it
const saving = ref(false);
const dirty = computed(() => changed.value || !!pending.value);

let target = { id: props.arg, name: '', kind: null };
let content = null;
let queue = Promise.resolve();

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
  const meta = await api(`/files/${encodeURIComponent(id)}/meta`);
  title.value = meta.name;
  if (!/\.docx$/i.test(meta.name)) return (note.value = t('notDocx'));
  target.name = meta.name.replace(/[/\\:]/g, '-');
  target.kind = meta.kind;
  const [file, editor] = await Promise.all([fetch(`/api/v1/files/${encodeURIComponent(id)}`), fetch('/wordcraft/index.html', { method: 'HEAD' })]);
  if (!editor.ok) return (note.value = t('noEditor'));
  if (!file.ok) throw new Error(file.statusText);
  content = await file.arrayBuffer();
  if (lang.value === 'de') await api('/wordcraft/dictionary', { method: 'POST' }).catch(() => (note.value = t('noDictionary')));
  await addFonts().catch(() => {}); // without them the editor uses its own fonts
  src.value = `/wordcraft/index.html?host=parent${lang.value === 'de' ? '&dict=de-DE' : ''}`;
}

function download(file, bytes) {
  const url = URL.createObjectURL(new Blob([bytes]));
  Object.assign(document.createElement('a'), { href: url, download: file }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  note.value = `${t('downloaded')} ${file}`;
}

async function upload(save) {
  if (!save) return;
  const { bytes, file } = save;
  const { id, name, kind } = file;
  saving.value = true;
  const url = id ? `/api/v1/files/${encodeURIComponent(id)}/content` : `/api/v1/files?${new URLSearchParams({ name, ...(kind && { kind }) })}`;
  // not api(): an expired session must not replace this view, the document only exists here
  const send = (to, method) => fetch(to, { method, headers: { 'content-type': DOCX }, body: bytes }).catch(() => null);
  let res = await send(url, id ? 'PUT' : 'POST');
  if (res?.status === 409) {
    // an application document of the studio module: each save is a new version there
    const conflict = await res.json().catch(() => null);
    if (conflict?.error === 'versioned') {
      res = await send(`/api/v1/studio/applications/${conflict.application_id}/documents/${conflict.doc_type}/versions`, 'POST');
    }
  }
  const row = res?.ok ? await res.json().catch(() => null) : null;
  saving.value = false;
  if (!row) return (note.value = t(res?.status === 401 ? 'sessionGone' : 'saveFailed'));
  file.id = row.file_id ?? row.id;
  if (file === target && frame.value) history.replaceState(null, '', `#/studio/edit/${file.id}`);
  if (pending.value === save) pending.value = null;
  note.value = '';
}

// Only a .docx is the document; anything else (PDF, PNG, a copy) is a download.
function save({ name: saved, bytes, saveAs }) {
  if (!/\.docx$/i.test(saved) || (!saveAs && saved !== target.name)) return download(saved, bytes);
  if (saved !== target.name) target = { id: null, name: title.value = saved, kind: target.kind };
  const entry = { bytes, file: target };
  pending.value = entry;
  queue = queue.then(() => upload(entry));
}

function onMessage(event) {
  if (!frame.value || event.source !== frame.value.contentWindow || event.origin !== location.origin) return;
  const message = event.data;
  if (message?.type === 'wordcraft:ready' && content) {
    frame.value.contentWindow.postMessage({ type: 'wordcraft:open', name: target.name, bytes: content }, location.origin, [content]);
    content = null;
    // shortcut: there is no "opened" message, so fit the page after a moment; use one when the contract has it.
    setTimeout(() => frame.value?.contentWindow.wordcraft?.execute('view.pageWidth', {}), 1500);
  } else if (message?.type === 'wordcraft:dirty') changed.value = !!message.dirty;
  else if (message?.type === 'wordcraft:save') save(message);
  else if (message?.type === 'wordcraft:failed') note.value = `${t('editorFailed')} ${message.error ?? ''}`;
}
const leaving = () => !dirty.value || confirm(t('leaveUnsaved'));
const onUnload = (event) => dirty.value && event.preventDefault();

onMounted(() => {
  addEventListener('message', onMessage);
  addEventListener('beforeunload', onUnload);
  guard.checks.add(leaving);
  load().catch(() => (note.value = t('openFailed')));
});
onUnmounted(() => {
  removeEventListener('message', onMessage);
  removeEventListener('beforeunload', onUnload);
  guard.checks.delete(leaving);
});
</script>

<template>
  <div class="editor">
    <div class="head">
      <a v-if="back" class="btn" :href="back">{{ t('backToApplication') }}</a>
      <h1>{{ title }}</h1>
      <span v-if="saving" class="tag">{{ t('saving') }}</span>
      <span v-else-if="dirty" class="tag w dirty">● {{ t('unsaved') }}</span>
      <button v-if="pending && !saving" class="p" @click="queue = queue.then(() => upload(pending))">{{ t('retry') }}</button>
      <span role="status" class="mut">{{ note || (src || !title ? '' : t('loadingDoc')) }}</span>
    </div>
    <iframe v-if="src" ref="frame" :src="src" :title="title" />
  </div>
</template>

<style scoped>
.editor{display:flex;flex-direction:column;height:calc(100vh - 36px);height:calc(100dvh - 36px)}
.head{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-bottom:8px}.head h1{margin:0;overflow-wrap:anywhere}
iframe{flex:1;width:100%;min-height:0;border:1px solid var(--line);border-radius:8px}
@media(max-width:700px){.editor{height:calc(100dvh - 86px - env(safe-area-inset-bottom))}}
</style>
