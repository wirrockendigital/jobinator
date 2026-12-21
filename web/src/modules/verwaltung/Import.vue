<script setup>
// Take over past applications from a table in three steps: choose file, assign columns, preview. Nothing is written before the last button.
import { computed, reactive, ref, useTemplateRef } from 'vue';
import { api } from '../../api.js';
import { fmt, size, t } from '../../i18n.js';
import SettingsPage from '../../SettingsPage.vue';

// the choices of the mockup; a column found as something else (e-mail, phone …) keeps that as one more choice
const FIELDS = ['company', 'title', 'applied', 'status', 'source', 'note', 'skip'];
const choices = (field) => (FIELDS.includes(field) ? FIELDS : [field, ...FIELDS]);
const input = useTemplateRef('input');
const file = ref(null);
const preview = ref(null); // answer of the dry run
const chosen = reactive({}); // column index -> field the user picked
const unreadable = ref('');
const error = ref('');
const needCompany = ref(false);
const busy = ref(false);
const done = ref(null);
const dragging = ref(false);

const columns = computed(() => preview.value?.columns ?? []);
const total = computed(() => preview.value ? preview.value.created + preview.value.duplicates + preview.value.skipped.length : 0);
const hasCompany = computed(() => columns.value.some((c) => c.field === 'company'));
const unclear = computed(() => columns.value.filter((c) => !c.recognized).length);
const open = computed(() => unclear.value > 0 || !hasCompany.value);
const companyColumn = computed(() => (columns.value.find((c) => !c.recognized) ?? columns.value[0])?.index);
const fill = (text, values) => text.replace(/\{(\w+)\}/g, (_, k) => values[k]);

const query = (extra) => {
  const params = new URLSearchParams(extra);
  if (Object.keys(chosen).length) params.set('map', JSON.stringify(chosen));
  const q = params.toString();
  return q && `?${q}`;
};
const send = (extra) => api(`/verwaltung/import${query(extra)}`, { method: 'POST', body: file.value, type: 'application/octet-stream' });

async function look() {
  busy.value = true;
  unreadable.value = error.value = '';
  needCompany.value = false;
  try {
    preview.value = await send({ dry_run: 'true' });
  } catch (e) {
    preview.value = null;
    if (e.status === 400) unreadable.value = file.value.name;
    else error.value = e.text;
  }
  busy.value = false;
}

function pick(chosenFile) {
  if (!chosenFile) return;
  file.value = chosenFile;
  for (const key of Object.keys(chosen)) delete chosen[key];
  look();
}
const dropped = (event) => { dragging.value = false; pick(event.dataTransfer.files[0]); };
function assign(index, field) {
  chosen[index] = field;
  look();
}

async function run() {
  if (!hasCompany.value) {
    needCompany.value = true;
    return document.getElementById(`imp-col-${companyColumn.value}`)?.focus();
  }
  busy.value = true;
  error.value = '';
  try {
    done.value = await send();
  } catch (e) {
    error.value = e.text;
  }
  busy.value = false;
}
function again() {
  done.value = file.value = preview.value = null;
  for (const key of Object.keys(chosen)) delete chosen[key];
  input.value.value = '';
}

const goLabel = computed(() => (!hasCompany.value || !preview.value?.created ? t('imp_go') : preview.value.created === 1 ? t('imp_go1') : fill(t('imp_goN'), { n: preview.value.created })));
const skippedCount = computed(() => (done.value ? done.value.duplicates + done.value.skipped.length : 0));
const jump = (id) => document.getElementById(id)?.focus();
</script>

<template>
  <SettingsPage :title="t('imp_title')" :lead="t('imp_lead')">
    <template v-if="preview && !done" #action>
      <button class="p" :disabled="busy" @click="run">{{ busy ? t('imp_working') : goLabel }}</button>
    </template>

    <div v-if="unreadable || needCompany || error" class="imp-sum" role="alert">
      <template v-if="unreadable || needCompany">
        <h2>{{ t('au_fix') }}</h2>
        <ul>
          <li v-if="unreadable"><a href="#" @click.prevent="jump('imp-drop')">{{ t('imp_unreadableShort') }}</a></li>
          <li v-if="needCompany"><a href="#" @click.prevent="jump(`imp-col-${companyColumn}`)">{{ t('imp_pickCompany') }}</a></li>
        </ul>
      </template>
      <p v-else>{{ error }}</p>
    </div>

    <section v-if="done" class="card imp-done" role="status">
      <div class="imp-chk" aria-hidden="true">✓</div>
      <h2>{{ fill(t('imp_done'), { a: done.created, b: skippedCount }) }}</h2>
      <p v-if="done.duplicates">{{ done.duplicates === 1 ? t('imp_doneDup1') : fill(t('imp_doneDup'), { n: done.duplicates }) }}</p>
      <p v-if="done.skipped.length">{{ fill(t('imp_doneNoCo'), { n: done.skipped.length }) }}</p>
      <p v-if="done.dateUnclear"><span class="imp-st warn">{{ fill(t('imp_doneDate'), { n: done.dateUnclear }) }}</span></p>
      <div class="imp-acts"><a class="btn p" href="#/pipeline">{{ t('imp_toApps') }}</a><a href="#" @click.prevent="again">{{ t('imp_again') }}</a></div>
    </section>

    <template v-else>
      <input ref="input" type="file" accept=".xlsx,.csv,text/csv" hidden @change="pick($event.target.files[0])" />

      <section class="card imp-step" aria-labelledby="imp-h1">
        <h2 id="imp-h1"><span class="n">1</span>{{ t('imp_s1') }}</h2>
        <div class="bd">
          <span class="imp-lbl">{{ t('imp_fileLabel') }}</span>
          <p class="imp-hint">{{ t('imp_fileHint') }}</p>
          <div v-if="file && preview" class="imp-file">
            <div class="t"><b>{{ file.name }}</b><span>{{ fill(t('imp_rowsFound'), { n: total, size: size(file.size) }) }}</span></div>
            <span class="imp-st ok">{{ t('imp_read') }}</span>
            <button type="button" @click="input.click()">{{ t('imp_other') }}</button>
          </div>
          <div v-else-if="file && busy" class="imp-file"><div class="t"><b>{{ file.name }}</b><span>{{ t('imp_reading') }}</span></div></div>
          <template v-else>
            <p v-if="unreadable" id="imp-file-e" class="imp-err">{{ fill(t('imp_unreadable'), { name: unreadable }) }}</p>
            <div id="imp-drop" class="imp-drop" :class="{ bad: unreadable, over: dragging }" tabindex="-1" @dragover.prevent="dragging = true" @dragleave="dragging = false" @drop.prevent="dropped">
              <p>{{ t('imp_drop') }}</p>
              <button type="button" class="p" @click="input.click()">{{ t('imp_pick') }}</button>
            </div>
          </template>
        </div>
      </section>

      <section class="card imp-step" :class="{ off: !preview, warn: preview && open }" aria-labelledby="imp-h2">
        <h2 id="imp-h2"><span class="n">2</span>{{ t('imp_s2') }}
          <span v-if="unclear" class="imp-st warn imp-badge">{{ unclear === 1 ? t('imp_badge1') : fill(t('imp_badgeN'), { n: unclear }) }}</span>
        </h2>
        <div class="bd">
          <p v-if="!preview">{{ t('imp_waitFile') }}</p>
          <component :is="open ? 'div' : 'details'" v-else>
            <summary v-if="!open">{{ fill(t('imp_allKnown'), { n: columns.length }) }}</summary>
            <p v-else class="imp-hint">{{ !hasCompany ? t('imp_noCompany') : unclear === 1 ? t('imp_unclear1') : fill(t('imp_unclearN'), { n: unclear }) }}</p>
            <div class="imp-maph"><span>{{ t('imp_colIn') }}</span><span>{{ t('imp_colTo') }}</span></div>
            <div v-for="c in columns" :key="c.index" class="imp-map" :class="{ unk: !c.recognized }">
              <div class="t">
                <b>{{ c.name }}</b><span v-if="c.example" class="mut">{{ fill(t('imp_eg'), { x: c.example }) }}</span>
                <span class="imp-st" :class="c.recognized ? 'ok' : 'warn'">{{ c.recognized ? t('imp_ok') : t('imp_no') }}</span>
              </div>
              <div>
                <label class="imp-to" :for="`imp-col-${c.index}`">{{ t('imp_to') }}</label>
                <select :id="`imp-col-${c.index}`" :value="c.field" :class="{ bad: needCompany && c.index === companyColumn, warn: !c.recognized }" @change="assign(c.index, $event.target.value)">
                  <option v-for="f in choices(c.field)" :key="f" :value="f">{{ t(`imp_f_${f}`) }}</option>
                </select>
                <p v-if="!c.recognized && c.field === 'note'" class="imp-hint imp-keep">{{ t('imp_keepNote') }}</p>
                <p v-if="needCompany && c.index === companyColumn" class="imp-err">{{ t('imp_pickCompany') }}</p>
              </div>
            </div>
          </component>
        </div>
      </section>

      <section class="card imp-step" :class="{ off: !preview }" aria-labelledby="imp-h3">
        <h2 id="imp-h3"><span class="n">3</span>{{ t('imp_s3') }}</h2>
        <div class="bd">
          <p v-if="!preview">{{ t('imp_waitPreview') }}</p>
          <p v-else-if="!hasCompany">{{ t('imp_needCompany') }}</p>
          <template v-else>
            <p class="imp-hint">{{ fill(t('imp_pv'), { n: total, a: preview.created }) }}{{ preview.duplicates ? fill(t('imp_pvDup'), { n: preview.duplicates }) : '' }}{{ preview.skipped.length ? fill(t('imp_pvNoCo'), { n: preview.skipped.length }) : '' }}{{ fill(t('imp_pvFirst'), { n: preview.preview.length }) }}</p>
            <div class="imp-tw">
              <table class="imp-tbl">
                <thead><tr><th>{{ t('imp_thCompany') }}</th><th>{{ t('imp_thJob') }}</th><th>{{ t('imp_thSent') }}</th><th>{{ t('imp_thStatus') }}</th><th>{{ t('imp_thNote') }}</th></tr></thead>
                <tbody>
                  <tr v-for="(r, i) in preview.preview" :key="i" :class="{ skip: r.hint === 'duplicate' || r.hint === 'no_company' }">
                    <td><b>{{ r.company }}</b></td><td>{{ r.title }}</td><td>{{ fmt(r.applied) }}</td><td>{{ t(r.status) }}</td>
                    <td><span class="imp-st" :class="r.hint === 'new' ? 'ok' : r.hint === 'date_unclear' ? 'warn' : ''">{{ t(`imp_h_${r.hint}`) }}</span></td>
                  </tr>
                </tbody>
              </table>
            </div>
            <ul class="imp-list">
              <li v-for="(r, i) in preview.preview" :key="i">
                <b>{{ r.company }}</b><span>{{ r.title }}</span><span class="mut">{{ [fmt(r.applied), t(r.status)].filter(Boolean).join(' · ') }}</span>
                <span class="imp-st" :class="r.hint === 'new' ? 'ok' : r.hint === 'date_unclear' ? 'warn' : ''">{{ t(`imp_h_${r.hint}`) }}</span>
              </li>
            </ul>
          </template>
          <details v-if="preview" class="imp-adv"><summary>{{ t('au_adv') }}</summary><p class="mut">{{ t('imp_advText') }}</p></details>
        </div>
      </section>
    </template>
  </SettingsPage>
</template>

<style scoped>
.imp-step { margin-bottom: 16px; padding: 0; }
.imp-step > h2 { font-size: 16px; display: flex; gap: 10px; align-items: center; padding: 14px 18px; margin: 0; }
.imp-step .n { width: 24px; height: 24px; border-radius: 50%; background: var(--soft); border: 1px solid var(--line2); display: grid; place-items: center; font-size: 13px; flex: none; }
.imp-step .bd { padding: 0 18px 18px; }
.imp-step.off > h2, .imp-step.off .bd { color: var(--mut); }
.imp-step.warn { border-color: var(--warn); }
.imp-step summary { cursor: pointer; font-weight: 600; padding: 2px 0 6px; }
.imp-badge { margin-left: auto; }
.imp-lbl { display: block; font-size: 13px; font-weight: 600; margin-bottom: 4px; }
.imp-hint { color: var(--mut); font-size: 12.5px; margin: 0 0 8px; }
.imp-err { color: var(--err); font-size: 13px; font-weight: 600; margin: 4px 0 8px; }
.imp-sum { border: 3px solid var(--err); border-radius: 8px; padding: 14px 16px; margin: 12px 0 20px; }
.imp-sum h2 { font-size: 16px; color: var(--err); margin: 0 0 4px; }
.imp-sum ul { margin: 6px 0 0; padding: 0; list-style: none; }
.imp-sum a { color: var(--err); font-weight: 600; text-decoration: underline; }
.imp-sum p { margin: 0; color: var(--err); font-weight: 600; }
.imp-drop { border: 2px dashed var(--line2); border-radius: 10px; padding: 28px 16px; text-align: center; background: var(--bg); }
.imp-drop.bad { border-color: var(--err); }
.imp-drop.over { background: var(--soft); border-color: var(--fg); }
.imp-drop p { margin: 0 0 12px; }
.imp-file { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; border: 1px solid var(--line); border-radius: 10px; padding: 10px 14px; }
.imp-file .t { flex: 1; min-width: 180px; overflow-wrap: anywhere; }
.imp-file .t span { display: block; color: var(--mut); font-size: 13px; }
.imp-st { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; font-weight: 600; border-radius: 12px; padding: 2px 10px; background: var(--soft); color: var(--mut); }
.imp-st::before { content: ''; width: 7px; height: 7px; border-radius: 50%; background: currentColor; flex: none; }
.imp-st.ok { background: color-mix(in srgb, var(--ok) 16%, transparent); color: var(--ok); }
.imp-st.warn { background: var(--warns); color: var(--warn); }
.imp-maph, .imp-map { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 8px 20px; align-items: center; }
.imp-maph { padding: 0 0 6px; font-size: 12px; letter-spacing: .04em; text-transform: uppercase; color: var(--mut); font-weight: 700; }
.imp-map { padding: 10px 0; border-top: 1px solid var(--line); }
.imp-map.unk { background: var(--warns); border-radius: 8px; padding: 10px 12px; margin-top: 4px; }
.imp-map .t b { display: block; overflow-wrap: anywhere; }
.imp-map .t .mut { display: block; font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.imp-map .t .imp-st { margin-top: 4px; }
.imp-map select { width: 100%; height: 38px; border-color: var(--line2); background: var(--bg); }
.imp-map select.warn { border: 2px solid var(--warn); }
.imp-map select.bad { border: 2px solid var(--err); }
.imp-keep { margin: 4px 0 0; }
.imp-to { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; margin: 0; }
.imp-tw { overflow-x: auto; }
.imp-tbl { width: 100%; border-collapse: collapse; }
.imp-tbl th { font-size: 12px; letter-spacing: .04em; text-transform: uppercase; color: var(--mut); text-align: left; padding: 8px 10px; border-bottom: 1px solid var(--line); }
.imp-tbl td { padding: 9px 10px; border-top: 1px solid var(--line); vertical-align: top; }
.imp-tbl tr:first-child td { border-top: 0; }
.imp-tbl tr.skip td:not(:last-child) { color: var(--mut); }
.imp-list { display: none; margin: 0; padding: 0; list-style: none; }
.imp-list li { padding: 10px 0; border-top: 1px solid var(--line); display: flex; flex-direction: column; gap: 3px; align-items: flex-start; }
.imp-list li:first-child { border-top: 0; }
.imp-adv { margin-top: 12px; }
.imp-adv summary { color: var(--mut); }
.imp-done { padding: 28px; text-align: center; }
.imp-chk { width: 44px; height: 44px; margin: 0 auto 12px; border-radius: 50%; background: var(--ok); color: var(--card); display: grid; place-items: center; font-size: 22px; }
.imp-done h2 { font-size: 20px; margin: 0 0 6px; }
.imp-done p { color: var(--mut); margin: 0 auto 6px; max-width: 460px; }
.imp-acts { display: flex; gap: 16px; justify-content: center; align-items: center; flex-wrap: wrap; margin-top: 18px; }
.imp-acts a:not(.btn) { text-decoration: underline; text-underline-offset: 3px; font-weight: 600; }
@media (max-width: 700px) {
  .imp-step > h2 { padding: 14px; }
  .imp-step .bd { padding: 0 14px 14px; }
  .imp-maph { display: none; }
  .imp-map { grid-template-columns: 1fr; }
  .imp-to { position: static; width: auto; height: auto; clip: auto; display: block; font-size: 13px; font-weight: 600; margin-bottom: 4px; }
  .imp-tw { display: none; }
  .imp-list { display: block; }
  .imp-done { padding: 20px; }
}
</style>
