<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { api } from '../../api.js';
import { t } from '../../i18n.js';
import { when } from './when.js';

const props = defineProps({ taskId: String, standalone: Boolean });
const sheet = ref(null);
const notes = ref('');
const error = ref('');
const busy = ref(false);
const share = ref(null);
const box = ref(null);
const pip = ref(null);
const url = `/gespraeche/meetings/${props.taskId}`;

onMounted(async () => {
  try {
    sheet.value = await api(`${url}/cheatsheet`);
    notes.value = sheet.value.notes ?? '';
  } catch (e) { error.value = e.text; }
});

// notes are saved a moment after the typing stops, and once more on leaving
let timer = null;
const saveNotes = () => { clearTimeout(timer); timer = null; return api(url, { method: 'PUT', body: { notes: notes.value || null } }).catch((e) => { error.value = e.text; }); };
const typed = () => { clearTimeout(timer); timer = setTimeout(saveNotes, 700); };
onBeforeUnmount(() => { if (timer) saveNotes(); pip.value?.close(); });

// prep is Markdown text: headings become headings, everything else stays text (no HTML is built from it)
const parts = computed(() => (sheet.value?.prep ?? '').split(/\n(?=#+ )/).filter((p) => p.trim()).map((p) => {
  const m = /^#+ (.*)\n?([\s\S]*)$/.exec(p);
  return m ? { title: m[1], text: m[2].trim() } : { title: '', text: p.trim() };
}));
const meta = computed(() => [sheet.value?.meeting.due_at && when(sheet.value.meeting.due_at), sheet.value?.meeting.mode && t(`mt_${sheet.value.meeting.mode}`),
  sheet.value?.meeting.place, sheet.value?.meeting.people].filter(Boolean).join(' · '));

async function prepare() {
  if (busy.value) return;
  busy.value = true; error.value = '';
  try {
    await api(`${url}/prepare`, { method: 'POST' });
    sheet.value = await api(`${url}/cheatsheet`);
  } catch (e) { error.value = e.text; }
  finally { busy.value = false; }
}

// Picture in picture (Chrome, Edge): the sheet moves into a small window that stays on top, and back when it closes.
const canFloat = 'documentPictureInPicture' in window;
async function floatIt() {
  if (pip.value) return pip.value.close();
  const win = await documentPictureInPicture.requestWindow({ width: 420, height: 640 });
  for (const sheetCss of document.styleSheets) {
    const style = win.document.createElement('style');
    try { style.textContent = [...sheetCss.cssRules].map((r) => r.cssText).join('\n'); } catch { continue; }
    win.document.head.append(style);
  }
  win.document.documentElement.dataset.theme = document.documentElement.dataset.theme ?? '';
  const home = box.value.parentNode, marker = document.createComment('');
  home.insertBefore(marker, box.value);
  win.document.body.append(box.value);
  pip.value = win;
  win.addEventListener('pagehide', () => { marker.replaceWith(box.value); pip.value = null; });
}
const ownWindow = () => open(`#/cheatsheet/${props.taskId}`, 'cheatsheet', 'popup,width=440,height=760');

async function phone() {
  error.value = '';
  try { share.value = await api(`${url}/share`, { method: 'POST' }); } catch (e) { error.value = e.text; }
}
async function revoke() {
  await api(`${url}/share`, { method: 'DELETE' }).catch((e) => { error.value = e.text; });
  share.value = null;
}
</script>

<template>
  <div ref="box" class="cs">
    <p v-if="error" role="alert">{{ error }}</p>
    <template v-if="sheet">
      <p class="actions">
        <button v-if="!standalone && canFloat" type="button" @click="floatIt">{{ t('csPip') }}</button>
        <button v-if="!standalone" type="button" @click="ownWindow">{{ t('csWindow') }}</button>
        <button type="button" @click="phone">{{ t('csPhone') }}</button>
      </p>
      <div v-if="share" class="share">
        <img :src="share.qr" :alt="t('csPhone')" width="180" height="180" />
        <p class="mut">{{ t('csExpires') }} {{ when(share.expires_at) }}</p>
        <button type="button" @click="revoke">{{ t('csRevoke') }}</button>
      </div>
      <h2>{{ [sheet.job.company, sheet.job.title].filter(Boolean).join(' · ') }}</h2>
      <p class="mut">{{ meta }}</p>
      <template v-if="sheet.facts.length">
        <h3>{{ t('csCompany') }}</h3>
        <p v-for="(f, n) in sheet.facts" :key="n"><b>{{ t(`csTopic_${f.topic}`) }}</b>: {{ f.text }}
          <a v-if="/^https?:\/\//.test(f.source_url ?? '')" class="mut" :href="f.source_url" target="_blank" rel="noreferrer">↗</a></p>
      </template>
      <template v-if="parts.length">
        <h3>{{ t('csPrep') }} <span class="mut">({{ t('mtCheck') }})</span></h3>
        <template v-for="(p, n) in parts" :key="n"><h4 v-if="p.title">{{ p.title }}</h4><div class="t">{{ p.text }}</div></template>
      </template>
      <template v-else>
        <p class="mut">{{ t('csNoPrep') }}</p>
        <button type="button" :disabled="busy" @click="prepare">{{ t(busy ? 'aiAsking' : 'csMakePrep') }}</button>
      </template>
      <h3>{{ t('notes') }}</h3>
      <textarea v-model="notes" rows="6" maxlength="20000" :aria-label="t('notes')" @input="typed"></textarea>
    </template>
  </div>
</template>

<style scoped>
.cs { min-width: 0 }
.t { white-space: pre-wrap }
textarea { width: 100%; box-sizing: border-box; resize: vertical }
.share { text-align: center }
h3, h4 { margin: 1em 0 .3em }
</style>
