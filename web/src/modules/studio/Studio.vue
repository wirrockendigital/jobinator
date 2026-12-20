<script setup>
import { ref, reactive, computed, onMounted } from 'vue';
import { api } from '../../api.js';
import { t, fmt, size, plural, openFields, fieldName } from '../../i18n.js';
import FieldWarning from './FieldWarning.vue';
const toSend = () => document.getElementById('senden')?.scrollIntoView({ behavior: 'smooth' });
import { vReveal } from '../../reveal.js';
import Segmented from '../../Segmented.vue';
import Picker from '../../Picker.vue';
import OpenDoc from '../../OpenDoc.vue';

// embedded: one step of the application's path (with its checklist and the way on); else the page #/mappe/<id>
const props = defineProps({ arg: String, embedded: Boolean });
const emit = defineEmits(['changed']); // the server moved the application on
const app = ref(null);
const state = ref(null);
const templates = ref([]);
const library = ref([]);
const certText = ref(''); // the explanation for missing certificates from "Ich"; empty: nothing to add
const chosen = reactive({}); // doc_type -> template id
const message = ref('');
const busy = ref('');
const sign = reactive({ page: 1, corner: 'br', x: 0.6, y: 0.82, width: 0.25 });
const CORNERS = { tl: [0.1, 0.08], tr: [0.6, 0.08], bl: [0.1, 0.82], br: [0.6, 0.82] };
const CORNER_NAMES = { tl: 'topLeft', tr: 'topRight', bl: 'bottomLeft', br: 'bottomRight' };
const base = computed(() => `/studio/applications/${props.arg}`);

async function load() {
  let profiles;
  [app.value, state.value, templates.value, library.value, profiles] = await Promise.all([
    api(`/applications/${props.arg}`), api(base.value), api('/studio/templates'), api('/studio/attachments'), api('/radar/profiles').catch(() => []),
  ]);
  certText.value = (await api('/stimme/cert-note').catch(() => null))?.text.trim() ?? '';
  library.value = library.value.filter((a) => a.file_id); // a sample without a file (a link) cannot go in the folder
  const preferred = profiles.find((p) => p.id === app.value.job_profile_id)?.template_id; // the job profile's template is the first choice for a document without a version
  for (const d of state.value.documents) {
    const own = templates.value.find((x) => x.id === preferred && x.doc_type === d.doc_type)?.id;
    chosen[d.doc_type] ??= d.current?.template_id ?? own ?? templates.value.find((x) => x.doc_type === d.doc_type && x.is_default)?.id;
  }
}
onMounted(() => {
  load().catch((e) => (message.value = e.text));
});

async function run(label, action) {
  message.value = '';
  busy.value = label;
  try {
    await action();
    await load();
  } catch (e) {
    message.value = e.text;
  }
  busy.value = '';
}
const fill = (d) => run(`fill ${d.doc_type}`, () => api(`${base.value}/documents`, { method: 'POST', body: { doc_type: d.doc_type, template_id: chosen[d.doc_type] } }));
const draft = (d) => run(`draft ${d.doc_type}`, () => api(`${base.value}/draft`, { method: 'POST', body: { doc_type: d.doc_type, template_id: chosen[d.doc_type] } }));
const signDoc = (doc) => run('sign', () => api(`/studio/documents/${doc.id}/signature`, { method: 'POST' }));
const restore = (v) => run('restore', () => api(`/studio/documents/${v.id}/restore`, { method: 'POST' }));
// an inline form, not prompt(): the desktop app's window has none
const naming = ref(null); // id of the document being saved as a template
const templateName = ref('');
const asTemplate = (doc) => run('template', async () => {
  await api(`/studio/documents/${doc.id}/template`, { method: 'POST', body: { name: templateName.value } });
  naming.value = null;
});
const templatesFor = (type) => templates.value.filter((x) => x.doc_type === type).map((x) => ({ value: x.id, label: x.name, sub: x.family }));

// attachments: selection and order are saved right away
const selected = computed(() => state.value.options.attachments.map((id) => library.value.find((a) => a.id === id)).filter(Boolean));
const rest = computed(() => library.value.filter((a) => !state.value.options.attachments.includes(a.id)));
const setOptions = (patch) => run('options', () => api(`${base.value}/options`, { method: 'PUT', body: patch }));
const order = (ids) => setOptions({ attachments: ids });
function move(i, by) {
  const ids = [...state.value.options.attachments];
  ids.splice(i + by, 0, ...ids.splice(i, 1));
  order(ids);
}
let dragged = null;
const drop = (i) => dragged !== null && dragged !== i && move(dragged, i - dragged);
const suggest = () => run('suggest', async () => {
  const { ids } = await api(`${base.value}/suggest`, { method: 'POST' });
  await api(`${base.value}/options`, { method: 'PUT', body: { attachments: ids } });
});

// the page's checklist: done when the letter, the CV and a final folder without open fields are there
const checks = computed(() => {
  const doc = (type) => state.value.documents.find((d) => d.doc_type === type)?.current;
  const latest = state.value.mappen[0];
  const open = openFields([doc('anschreiben'), doc('lebenslauf'), latest].flatMap((x) => x?.missing ?? []));
  return [
    { ok: !!doc('anschreiben'), label: 's_letter' }, { ok: !!doc('lebenslauf'), label: 's_cv' },
    { ok: !open.length, label: 's_noOpen', why: open.length ? `${open.length > 6 ? plural(open.length, t('fieldEmpty'), t('fieldsEmpty')) : open.map(fieldName).join(', ')} – ${t(open.length === 1 ? 'fieldGone' : 'fieldsGone')}` : '' },
    { ok: !!latest, label: 's_built' }, { ok: !!latest?.final, label: 's_final' },
  ];
});
const warnAgain = (name) => run('quiet', () => api('/studio/quiet-fields', { method: 'PUT', body: { names: [name], quiet: false } }));
const build = () => run('mappe', () => api(`${base.value}/mappe`, { method: 'POST' }));
function corner(name) {
  sign.corner = name;
  [sign.x, sign.y] = CORNERS[name];
}
// a click anywhere on the page picture: own position
function pick(event) {
  const box = event.currentTarget.getBoundingClientRect();
  const at = (value) => Math.round(Math.min(1, Math.max(0, value)) * 100) / 100;
  Object.assign(sign, { corner: 'own', x: at((event.clientX - box.left) / box.width), y: at((event.clientY - box.top) / box.height) });
}
const placeSignature = (m) => run('signpdf', () => api(`/studio/mappen/${m.id}/signature`, {
  method: 'POST', body: { page: Number(sign.page), x: Number(sign.x), y: Number(sign.y), width: Number(sign.width) },
}));
const finalize = (m) => confirm(t('finalConfirm')) && run('final', async () => {
  await api(`/studio/mappen/${m.id}/final`, { method: 'POST' });
  emit('changed');
});
const removeMappe = (m) => run('delete', () => api(`/studio/mappen/${m.id}`, { method: 'DELETE' }));
const stamp = (m) => `${fmt(m.created_at)} ${m.created_at.slice(11, 16)} · ${plural(m.pages, t('page'), t('pages'))} · ${size(m.size)}`;
</script>

<template>
  <p v-reveal role="alert">{{ message }}</p>
  <template v-if="state">
    <h1 v-if="!embedded"><a :href="`#/application/${app.id}`">{{ app.company_name }}<template v-if="app.job_title"> · {{ app.job_title }}</template></a> · Studio</h1>

    <ul class="checks" :aria-label="t('checklist')">
      <li v-for="c in checks" :key="c.label" :class="{ bad: !c.ok }"><span aria-hidden="true">{{ c.ok ? '✓' : '⚠' }}</span><span class="grow">{{ t(c.label) }}<span v-if="c.why" class="mut"> · {{ c.why }}</span></span><span class="sr">: {{ t(c.ok ? 'checkOk' : 'checkOpen') }}</span></li>
    </ul>

      <h3>{{ t('documents') }}</h3>
      <section v-for="d in state.documents" :key="d.doc_type" class="card doc">
        <div class="head">
          <h3>{{ t(d.doc_type) }} <span v-if="d.doc_type === 'motivation'" class="mut">({{ t('optional') }})</span></h3>
          <span v-if="!d.current" class="tag">{{ t('docNone') }}</span>
          <template v-else>
            <span class="tag" :class="{ w: d.current.missing.length }">{{ t(d.current.missing.length ? 'docDraft' : 'docDone') }} v{{ d.current.version }}</span>
            <span v-if="d.current.signed" class="tag">{{ t('signed') }}</span>
            <span v-if="d.current.missing.length" class="tag w">{{ d.current.missing.length }} {{ t('missing') }}</span>
          </template>
          <OpenDoc v-if="d.current" class="main" :file-id="d.current.file_id" :name="t(d.doc_type)" :data-focus="d.doc_type === 'anschreiben' ? 'unterlagen' : undefined" />
          <button v-else-if="d.doc_type === 'lebenslauf'" class="main" :disabled="!!busy" @click="fill(d)">{{ busy === `fill ${d.doc_type}` ? '…' : t('fill') }}</button>
          <button v-else class="main" :disabled="!!busy" :data-focus="d.doc_type === 'anschreiben' ? 'unterlagen' : undefined" @click="draft(d)">{{ busy === `draft ${d.doc_type}` ? t('drafting') : t('draft') }}</button>
        </div>
        <FieldWarning v-if="d.current?.missing.length" :label="t(d.doc_type)" :fields="d.current.missing" @changed="load" />
        <details class="adv">
          <summary :aria-label="`${t('more')}: ${t(d.doc_type)}`">⋯ {{ t('more') }}</summary>
          <Picker v-model="chosen[d.doc_type]" :label="t('template')" :options="templatesFor(d.doc_type)" :disabled="!!busy" />
          <p class="inline">
            <button v-if="d.current || d.doc_type !== 'lebenslauf'" :disabled="!!busy" @click="fill(d)">{{ t(d.current ? 'refill' : 'fillInstead') }}</button>
            <template v-if="d.current">
              <button v-if="d.doc_type !== 'lebenslauf'" :disabled="!!busy" @click="draft(d)">{{ busy === `draft ${d.doc_type}` ? t('drafting') : t('redraft') }}</button>
              <a class="btn" :href="`/api/v1/studio/documents/${d.current.id}/pdf`" target="_blank">PDF</a>
              <button v-if="!d.current.signed && d.doc_type === 'anschreiben'" :disabled="!!busy" @click="signDoc(d.current)">{{ t('insertSignature') }}</button>
              <button :disabled="!!busy" @click="naming = d.current.id; templateName = ''">{{ t('saveAsTemplate') }}</button>
            </template>
          </p>
          <form v-if="d.current && naming === d.current.id" class="inline" @submit.prevent="asTemplate(d.current)">
            <input v-model="templateName" required :aria-label="t('templateName')" :placeholder="t('templateName')" /> <button :disabled="!!busy">{{ t('save') }}</button>
          </form>
          <template v-if="d.versions.length > 1">
            <b>{{ t('versions') }}</b>
            <div v-for="v in [...d.versions].reverse()" :key="v.id" class="li">
              <span>v{{ v.version }} <span class="mut">{{ t(`src_${v.source}`) }} · {{ fmt(v.created_at) }} {{ v.created_at.slice(11, 16) }}</span></span>
              <span class="nowrap"><a class="btn" :href="`/api/v1/files/${v.file_id}`" download>.docx</a>
                <button v-if="v.id !== d.current.id" :disabled="!!busy" @click="restore(v)">{{ t('restore') }}</button></span>
            </div>
          </template>
        </details>
      </section>

      <p v-if="state.quiet.length" class="mut off">{{ t('warningsOff') }}:
        <span v-for="n in state.quiet" :key="n" class="nowrap">{{ fieldName(n) }} <button class="link" :disabled="!!busy" :aria-label="`${t('warnAgain')}: ${fieldName(n)}`" @click="warnAgain(n)">{{ t('warnAgain') }}</button> </span>
      </p>

      <h3>1. {{ t('attachments') }}</h3>
      <div class="row">
        <section class="card">
          <h3>{{ t('inFolder') }}</h3>
          <!-- the order of the folder: the documents, the explanation from "Ich", then the attachments -->
          <label v-for="d in state.documents.filter((x) => x.current || x.doc_type !== 'motivation')" :key="d.doc_type" class="li">
            <input type="checkbox" checked disabled /><span class="grow">{{ t(d.doc_type) }}</span><span class="mut">{{ t('alwaysIn') }}</span>
          </label>
          <label v-if="certText" class="li"><input type="checkbox" :checked="state.options.cert_note" @change="setOptions({ cert_note: $event.target.checked })" /><span class="grow">{{ t('me_cn_inFolder') }}</span><span class="mut">{{ t('me_cn_fromMe') }}</span></label>
          <div v-for="(a, i) in selected" :key="a.id" class="li drag" draggable="true" @dragstart="dragged = i" @dragover.prevent @drop="drop(i)">
            <span>≡ {{ a.title }} <span class="tag">{{ t(a.type) }}</span></span>
            <span class="nowrap">
              <button :disabled="i === 0" :aria-label="`${t('up')}: ${a.title}`" @click="move(i, -1)">↑</button>
              <button :disabled="i === selected.length - 1" :aria-label="`${t('down')}: ${a.title}`" @click="move(i, 1)">↓</button>
              <button :aria-label="`${t('remove')}: ${a.title}`" @click="order(state.options.attachments.filter((x) => x !== a.id))">×</button>
            </span>
          </div>
          <p class="inline"><button :disabled="!!busy || !library.length" @click="suggest">{{ busy === 'suggest' ? '…' : t('suggest') }}</button></p>
          <p class="mut">{{ t('suggestHint') }}</p>
        </section>
        <section class="card">
          <h3>{{ t('library') }}</h3>
          <div v-for="a in rest" :key="a.id" class="li">
            <span>{{ a.title }} <span class="mut">{{ [a.provider, fmt(a.date)].filter(Boolean).join(' · ') }}</span></span>
            <button :aria-label="`${t('add')}: ${a.title}`" @click="order([...state.options.attachments, a.id])">+</button>
          </div>
          <p><a class="btn" href="#/me/nachweise">{{ t('toLibrary') }}</a></p>
        </section>
      </div>

      <h3>2. {{ t('options') }}</h3>
      <section class="card new">
        <label class="check"><input type="checkbox" :checked="state.options.photo" @change="setOptions({ photo: $event.target.checked })" /> {{ t('photoInCv') }}</label>
        <label class="check"><input type="checkbox" :checked="state.options.cert_overview" @change="setOptions({ cert_overview: $event.target.checked })" /> {{ t('certOverview') }}</label>
        <Segmented :model-value="state.options.cert_sort" :label="t('certSort')" :options="[{ value: 'relevance', label: t('relevance') }, { value: 'date', label: t('date') }]" @change="(cert_sort) => setOptions({ cert_sort })" />
        <label class="check"><input type="checkbox" :checked="state.options.cover_sheet" @change="setOptions({ cover_sheet: $event.target.checked })" /> {{ t('coverSheet') }}</label>
        <p class="mut">{{ t('photoHint') }}</p>
      </section>

      <h3>3. {{ t('folder') }}</h3>
      <p><button :disabled="!!busy" data-focus="mappe" @click="build">{{ busy === 'mappe' ? '…' : t('buildFolder') }}</button></p>
      <!-- newest first; older ones stay folded away -->
      <component :is="i ? 'details' : 'section'" v-for="(m, i) in state.mappen" :key="m.id" class="card new">
        <component :is="i ? 'summary' : 'h3'">{{ stamp(m) }}
          <span v-if="m.final" class="tag">{{ t('final') }}</span>
          <span v-if="m.too_large" class="tag w">{{ t('tooLarge') }}</span>
          <span v-if="m.missing.length" class="tag w" :title="openFields(m.missing).join(', ')">{{ m.missing.length }} {{ t('missing') }}</span>
        </component>
        <p class="inline">
          <a class="btn" :href="`/api/v1/studio/mappen/${m.id}/pdf`" target="_blank">{{ t('openPdf') }}</a>
          <a class="btn" :href="`/api/v1/studio/mappen/${m.id}/zip`">{{ t('singleFiles') }}</a>
          <button v-if="!m.final" :disabled="!!busy" @click="removeMappe(m)">{{ t('delete') }}</button>
        </p>
        <template v-if="!m.final">
          <form v-if="!i" class="signature" @submit.prevent="placeSignature(m)">
            <div class="sheet" @click="pick">
              <button v-for="(name, key) in CORNER_NAMES" :key="key" type="button" :class="key" :aria-pressed="sign.corner === key" :aria-label="t(name)" :title="t(name)" @click.stop="corner(key)"></button>
              <span class="mark" :style="{ left: `${sign.x * 100}%`, top: `${sign.y * 100}%`, width: `${sign.width * 100}%` }">✍</span>
            </div>
            <div>
              <label>{{ t('page') }} <input v-model="sign.page" type="number" min="1" :max="m.pages" class="w8" /></label>
              <label>{{ t('width') }} <input v-model="sign.width" type="range" min="0.1" max="0.5" step="0.01" /></label>
              <details class="adv">
                <summary>{{ t('ownSpot') }}</summary>
                <label>x (0–1) <input v-model="sign.x" type="number" min="0" max="1" step="0.01" class="w8" @input="sign.corner = 'own'" /></label>
                <label>y (0–1) <input v-model="sign.y" type="number" min="0" max="1" step="0.01" class="w8" @input="sign.corner = 'own'" /></label>
              </details>
              <button :disabled="!!busy">{{ t('placeSignature') }}</button>
            </div>
          </form>
          <p>
            <button :disabled="!!busy" data-focus="final" @click="finalize(m)">{{ t('makeFinal') }}</button>
          </p>
        </template>
      </component>
      <p v-if="embedded" class="onward"><a class="btn" href="#senden" @click.prevent="toSend">{{ t('toSend') }} →</a></p>
  </template>
</template>

<style scoped>
.checks { list-style: none; padding: 0; margin: 0 0 12px; }
.checks li { display: flex; gap: 8px; padding: 4px 0; min-height: 28px; }
.checks li > span:first-child { color: #1c6b3a; font-weight: 700; }
.checks li.bad > span:first-child { color: var(--warn); }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
@media (prefers-color-scheme: dark) { .checks li > span:first-child { color: #7fd9a0; } }
.doc { margin-bottom: 10px; }
.doc h3 { margin: 0; }
.head { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.main { margin-left: auto; }
.doc .adv { margin: 8px 0 0; }
.off { display: flex; flex-wrap: wrap; gap: 4px 16px; }
.onward { display: flex; justify-content: flex-end; }
.signature { display: flex; flex-wrap: wrap; gap: 16px; align-items: flex-start; margin: 8px 0; }
.sheet { position: relative; width: 180px; aspect-ratio: 210 / 297; background: #fff; color: #333; border: 1px solid var(--line); border-radius: 4px; cursor: crosshair; overflow: hidden; }
.sheet button { position: absolute; width: 44px; height: 44px; padding: 0; background: #0000; border: 2px dashed #888; }
.sheet button[aria-pressed=true] { border-color: var(--acc); }
.tl { top: 4px; left: 4px; } .tr { top: 4px; right: 4px; } .bl { bottom: 4px; left: 4px; } .br { bottom: 4px; right: 4px; }
.mark { position: absolute; aspect-ratio: 3; background: var(--accs); color: var(--acc); border: 1px solid var(--acc); text-align: center; pointer-events: none; font-size: 12px; }
</style>
