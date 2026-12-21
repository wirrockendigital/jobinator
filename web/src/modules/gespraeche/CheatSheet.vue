<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { api } from '../../api.js';
import { fmt, lang, t } from '../../i18n.js';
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
  sheet.value?.meeting.place, sheet.value?.meeting.people && `${t('csWith')} ${sheet.value.meeting.people}`].filter(Boolean));
const web = (url) => /^https?:\/\//.test(url ?? '');
const host = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; } };
const sources = computed(() => sheet.value?.facts.filter((f) => web(f.source_url)) ?? []);
const wish = computed(() => sheet.value?.wishes ?? {});
const money = (n) => `${Number(n).toLocaleString(lang.value === 'de' ? 'de-DE' : 'en-GB')} ${t('csPerYear')}`;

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
    <div v-if="error" class="cs-err" role="alert">
      <b>{{ error }}</b>
      <button v-if="sheet && !parts.length" type="button" :disabled="busy" @click="prepare">{{ t('pf_retry') }}</button>
    </div>
    <template v-if="sheet">
      <h2>{{ [sheet.job.company, sheet.job.title].filter(Boolean).join(' · ') }}</h2>
      <p v-if="meta.length" class="cs-meta"><span v-for="m in meta" :key="m">{{ m }}</span></p>
      <p class="actions">
        <button v-if="!standalone" type="button" @click="ownWindow">{{ t('csWindow') }}</button>
        <button v-if="!standalone && canFloat" type="button" @click="floatIt">{{ t('csPip') }}</button>
        <button type="button" :aria-expanded="!!share" @click="phone">{{ t('csPhone') }}</button>
      </p>
      <div v-if="share" class="share">
        <img :src="share.qr" :alt="t('csPhone')" width="180" height="180" />
        <p class="mut">{{ t('csExpires') }} {{ when(share.expires_at) }}</p>
        <button type="button" @click="revoke">{{ t('csRevoke') }}</button>
      </div>
      <section v-if="sheet.facts.length">
        <h3>{{ t('csCompany') }}</h3>
        <p v-for="(f, n) in sheet.facts" :key="n"><b>{{ t(`csTopic_${f.topic}`) }}</b>: {{ f.text }}<sup v-if="web(f.source_url)"> [{{ sources.indexOf(f) + 1 }}]</sup></p>
        <p v-if="sources.length" class="mut">{{ t('csSources') }}:
          <a v-for="(f, n) in sources" :key="n" :href="f.source_url" target="_blank" rel="noreferrer">[{{ n + 1 }}] {{ host(f.source_url) }}</a></p>
      </section>
      <template v-if="parts.length">
        <p class="mut">{{ t('mtCheck') }}</p>
        <section v-for="(p, n) in parts" :key="n"><h3>{{ p.title || t('csPrep') }}</h3><div class="t">{{ p.text }}</div></section>
      </template>
      <div v-else class="card nothing cs-empty">
        <h3>{{ t('csMakePrep') }}</h3>
        <p class="mut">{{ t('csNoPrep') }} {{ t('csMakeHint') }}</p>
        <button type="button" class="p" :disabled="busy" @click="prepare">{{ t(busy ? 'aiAsking' : 'csMakePrep') }}</button>
      </div>
      <section v-if="wish.salary_target || wish.available_from || wish.notice_period">
        <h3>{{ t('csSalary') }}</h3>
        <p><template v-if="wish.salary_target"><b>{{ money(wish.salary_target) }}</b>. </template><template v-if="wish.available_from">{{ t('csFree') }} <b>{{ fmt(wish.available_from) }}</b>. </template><template v-if="wish.notice_period">{{ t('csNotice') }}: {{ wish.notice_period }}.</template></p>
      </section>
      <section>
        <h3>{{ t('notes') }}</h3>
        <textarea v-model="notes" rows="6" maxlength="20000" :aria-label="t('notes')" @input="typed"></textarea>
        <p class="mut">{{ t('csAutosave') }}</p>
      </section>
    </template>
  </div>
</template>

<style scoped>
.cs { min-width: 0 }
.t { white-space: pre-wrap }
textarea { width: 100%; box-sizing: border-box; resize: vertical }
.share { text-align: center }
h3 { margin: 1.2em 0 .3em }
.cs-meta { display: flex; flex-wrap: wrap; gap: 4px 14px; color: var(--mut); margin: 0 0 8px }
.cs-meta span:first-child { color: var(--fg); font-weight: 600 }
.cs-err { border: 2px solid var(--bad); border-radius: 10px; padding: 10px 12px; margin-bottom: 8px; display: flex; gap: 8px; flex-wrap: wrap; align-items: center; justify-content: space-between }
.cs-err b { color: var(--bad) }
.cs-empty { margin: 12px 0 }
sup + * , a + a { margin-left: .4em }
</style>
