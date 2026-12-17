<script setup>
import { ref, reactive, computed, onMounted } from 'vue';
import { api } from '../../api.js';
import { t, fmt } from '../../i18n.js';

const props = defineProps({ arg: String, embedded: Boolean });
const app = ref(null);
const state = ref(null);
const templates = ref([]);
const library = ref([]);
const chosen = reactive({}); // doc_type -> template id
const message = ref('');
const busy = ref('');
const sign = reactive({ page: 1, corner: 'br', x: 0.6, y: 0.82, width: 0.25 });
const CORNERS = { bl: [0.1, 0.82], br: [0.6, 0.82], tr: [0.6, 0.08] };
const base = computed(() => `/studio/applications/${props.arg}`);

async function load() {
  [app.value, state.value, templates.value, library.value] = await Promise.all([
    api(`/applications/${props.arg}`), api(base.value), api('/studio/templates'), api('/studio/attachments'),
  ]);
  for (const d of state.value.documents) chosen[d.doc_type] ??= d.current?.template_id ?? templates.value.find((x) => x.doc_type === d.doc_type)?.id;
}
onMounted(() => load().catch((e) => (message.value = e.status === 404 ? t('notFound') : e.message)));

async function run(label, action) {
  message.value = '';
  busy.value = label;
  try {
    await action();
    await load();
  } catch (e) {
    message.value = e.message;
  }
  busy.value = '';
}
const fill = (d) => run('fill', () => api(`${base.value}/documents`, { method: 'POST', body: { doc_type: d.doc_type, template_id: chosen[d.doc_type] } }));
const draft = (d) => run('draft', () => api(`${base.value}/draft`, { method: 'POST', body: { doc_type: d.doc_type, template_id: chosen[d.doc_type] } }));
const signDoc = (doc) => run('sign', () => api(`/studio/documents/${doc.id}/signature`, { method: 'POST' }));
const restore = (v) => run('restore', () => api(`/studio/documents/${v.id}/restore`, { method: 'POST' }));
// an inline form, not prompt(): the desktop app's window has none
const naming = ref(null); // id of the document being saved as a template
const templateName = ref('');
const asTemplate = (doc) => run('template', async () => {
  await api(`/studio/documents/${doc.id}/template`, { method: 'POST', body: { name: templateName.value } });
  naming.value = null;
});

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

const build = () => run('mappe', () => api(`${base.value}/mappe`, { method: 'POST' }));
function placeSignature(m) {
  const [x, y] = sign.corner === 'own' ? [sign.x, sign.y] : CORNERS[sign.corner];
  run('signpdf', () => api(`/studio/mappen/${m.id}/signature`, { method: 'POST', body: { page: Number(sign.page), x: Number(x), y: Number(y), width: Number(sign.width) } }));
}
const finalize = (m) => confirm(t('finalConfirm')) && run('final', () => api(`/studio/mappen/${m.id}/final`, { method: 'POST' }));
const removeMappe = (m) => run('delete', () => api(`/studio/mappen/${m.id}`, { method: 'DELETE' }));
const shown = (names) => names.map((n) => `{{${n}}}`).join(' ');
const mb = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;
</script>

<template>
  <p role="alert">{{ message }}</p>
  <template v-if="state">
    <h1 v-if="!embedded"><a :href="`#/application/${app.id}`">{{ app.company_name }}<template v-if="app.job_title"> · {{ app.job_title }}</template></a> · Studio</h1>

    <h3>{{ t('documents') }}</h3>
    <div class="row">
      <section v-for="d in state.documents" :key="d.doc_type" class="card">
        <h3>{{ t(d.doc_type) }}
          <span v-if="d.current" class="tag">v{{ d.current.version }}</span>
          <span v-if="d.current?.signed" class="tag">{{ t('signed') }}</span>
          <span v-if="d.current?.missing.length" class="tag w" :title="d.current.missing.join(', ')">{{ d.current.missing.length }} {{ t('missing') }}</span>
        </h3>
        <p v-if="d.current?.missing.length" class="mut">{{ t('missingHint') }} {{ shown(d.current.missing) }}</p>
        <label>{{ t('template') }}
          <select v-model="chosen[d.doc_type]"><option v-for="x in templates.filter((x) => x.doc_type === d.doc_type)" :key="x.id" :value="x.id">{{ x.name }}</option></select>
        </label>
        <p class="inline">
          <button :disabled="!!busy" @click="fill(d)">{{ t('fill') }}</button>
          <button v-if="d.doc_type !== 'lebenslauf'" class="p" :disabled="!!busy" @click="draft(d)">{{ busy === 'draft' ? '…' : t('draft') }}</button>
        </p>
        <p v-if="d.current" class="inline">
          <a class="btn" :href="`#/studio/edit/${d.current.file_id}`">{{ t('openWordCraft') }}</a>
          <button v-if="!d.current.signed && d.doc_type === 'anschreiben'" :disabled="!!busy" @click="signDoc(d.current)">{{ t('insertSignature') }}</button>
          <a class="btn" :href="`/api/v1/studio/documents/${d.current.id}/pdf`" target="_blank">PDF</a>
          <button :disabled="!!busy" @click="naming = d.current.id; templateName = ''">{{ t('saveAsTemplate') }}</button>
        </p>
        <form v-if="d.current && naming === d.current.id" class="inline" @submit.prevent="asTemplate(d.current)">
          <input v-model="templateName" required :aria-label="t('templateName')" :placeholder="t('templateName')" /> <button :disabled="!!busy">{{ t('save') }}</button>
        </form>
        <details v-if="d.versions.length > 1">
          <summary class="mut">{{ t('versions') }} ({{ d.versions.length }})</summary>
          <div v-for="v in [...d.versions].reverse()" :key="v.id" class="li">
            <span>v{{ v.version }} <span class="mut">{{ t(`src_${v.source}`) }} · {{ fmt(v.created_at) }} {{ v.created_at.slice(11, 16) }}</span></span>
            <span class="nowrap"><a :href="`/api/v1/files/${v.file_id}`" download>.docx</a>
              <button v-if="v.id !== d.current.id" :disabled="!!busy" @click="restore(v)">{{ t('restore') }}</button></span>
          </div>
        </details>
      </section>
    </div>

    <h3>{{ t('attachments') }}</h3>
    <div class="row">
      <section class="card">
        <h3>{{ t('inFolder') }}</h3>
        <p v-if="!selected.length" class="mut">{{ t('empty') }}</p>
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
        <h3>{{ t('library') }} <a class="mut" href="#/attachments">↗</a></h3>
        <div v-for="a in rest" :key="a.id" class="li">
          <span>{{ a.title }} <span class="mut">{{ [a.provider, fmt(a.date)].filter(Boolean).join(' · ') }}</span></span>
          <button :aria-label="`${t('add')}: ${a.title}`" @click="order([...state.options.attachments, a.id])">+</button>
        </div>
      </section>
      <section class="card">
        <h3>{{ t('options') }}</h3>
        <label class="check"><input type="checkbox" :checked="state.options.photo" @change="setOptions({ photo: $event.target.checked })" /> {{ t('photoInCv') }}</label>
        <label class="check"><input type="checkbox" :checked="state.options.cert_overview" @change="setOptions({ cert_overview: $event.target.checked })" /> {{ t('certOverview') }}</label>
        <label>{{ t('certSort') }}
          <select :value="state.options.cert_sort" @change="setOptions({ cert_sort: $event.target.value })"><option value="relevance">{{ t('relevance') }}</option><option value="date">{{ t('date') }}</option></select>
        </label>
        <label class="check"><input type="checkbox" :checked="state.options.cover_sheet" @change="setOptions({ cover_sheet: $event.target.checked })" /> {{ t('coverSheet') }}</label>
        <p class="mut">{{ t('photoHint') }}</p>
      </section>
    </div>

    <h3>{{ t('folder') }}</h3>
    <p><button class="p" :disabled="!!busy" @click="build">{{ busy === 'mappe' ? '…' : t('buildFolder') }}</button></p>
    <section v-for="m in state.mappen" :key="m.id" class="card new">
      <h3>{{ fmt(m.created_at) }} {{ m.created_at.slice(11, 16) }} · {{ m.pages }} {{ t('pages') }} · {{ mb(m.size) }}
        <span v-if="m.final" class="tag">{{ t('final') }}</span>
        <span v-if="m.too_large" class="tag w">{{ t('tooLarge') }}</span>
        <span v-if="m.missing.length" class="tag w" :title="m.missing.join(', ')">{{ m.missing.length }} {{ t('missing') }}</span>
      </h3>
      <p class="inline">
        <a class="btn" :href="`/api/v1/studio/mappen/${m.id}/pdf`" target="_blank">{{ t('openPdf') }}</a>
        <a class="btn" :href="`/api/v1/studio/mappen/${m.id}/zip`">{{ t('singleFiles') }}</a>
        <button v-if="!m.final" @click="finalize(m)">{{ t('makeFinal') }}</button>
        <button v-if="!m.final" @click="removeMappe(m)">{{ t('delete') }}</button>
      </p>
      <form v-if="!m.final" class="inline" @submit.prevent="placeSignature(m)">
        <label>{{ t('page') }} <input v-model="sign.page" type="number" min="1" :max="m.pages" class="w8" /></label>
        <label>{{ t('position') }}
          <select v-model="sign.corner"><option value="bl">{{ t('bottomLeft') }}</option><option value="br">{{ t('bottomRight') }}</option><option value="tr">{{ t('topRight') }}</option><option value="own">{{ t('ownPosition') }}</option></select>
        </label>
        <template v-if="sign.corner === 'own'">
          <label>x (0–1) <input v-model="sign.x" type="number" min="0" max="1" step="0.01" class="w8" /></label>
          <label>y (0–1) <input v-model="sign.y" type="number" min="0" max="1" step="0.01" class="w8" /></label>
        </template>
        <label>{{ t('width') }} <input v-model="sign.width" type="range" min="0.1" max="0.5" step="0.01" /></label>
        <button :disabled="!!busy">{{ t('placeSignature') }}</button>
      </form>
    </section>
  </template>
</template>
