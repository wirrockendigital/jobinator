<script setup>
// The explanation for stations without an employment certificate. Typed text saves itself; the AI's proposal only after "Übernehmen".
import { computed, ref } from 'vue';
import { api } from '../../api.js';
import { me, cert, loadMe } from './me.js';
import { autosave, flush } from './autosave.js';
import { t, period } from '../../i18n.js';
import Field from './Field.vue';
import Ic from './Ic.vue';
import SandPage from './SandPage.vue';

const busy = ref(false);
const failed = ref('');
const missing = computed(() => me.certNote?.missing ?? []);
const written = computed(() => cert.writing || !!cert.draft?.text);

const put = async (body) => { me.certNote = await api('/stimme/cert-note', { method: 'PUT', body }); };
function save(wait) {
  cert.writing = true;
  autosave('cert', () => put({ ...cert.draft }), { section: 'nachweise', docs: false, wait });
}
const attach = (on) => {
  me.certNote.attach = on;
  autosave('cert-attach', () => put({ attach: on }), { section: 'nachweise', docs: false, wait: 0 });
};
async function suggest() {
  busy.value = true;
  failed.value = '';
  try {
    cert.proposal = (await api('/stimme/cert-note/suggest', { method: 'POST' })).text;
  } catch (e) {
    failed.value = e.text;
  }
  busy.value = false;
}
function write() {
  failed.value = '';
  cert.writing = true;
}
function take() {
  cert.draft.text = cert.proposal;
  cert.proposal = '';
  save(0);
}
const name = (s) => s.role || s.company || '–';
</script>

<template>
  <p v-if="!me.certNote || !cert.draft" class="errm" role="alert">⚠ {{ me.certError }} <button type="button" @click="loadMe()">{{ t('me_reload') }}</button></p>
  <template v-else>
    <template v-if="cert.proposal">
      <div class="ki">
        <div class="kh"><Ic name="ai" />{{ t('me_cn_ai') }}</div>
        <p><b>{{ cert.draft.title }}</b> <span class="mut">{{ cert.draft.subtitle }}</span></p>
        <p v-for="(x, i) in cert.proposal.split(/\n\s*\n/)" :key="i">{{ x }}</p>
        <div class="btns">
          <button type="button" @click="take">{{ t('me_takeIt') }}</button>
          <button type="button" @click="cert.proposal = ''">{{ t('me_drop') }}</button>
        </div>
      </div>
      <p class="mut">{{ t('me_cn_aiSees') }}</p>
    </template>

    <template v-else-if="written">
      <Field v-slot="x" :label="t('me_cn_title')"><input :id="x.id" v-model="cert.draft.title" class="w-mid" maxlength="100" @input="save()" /></Field>
      <Field v-slot="x" :label="t('me_cn_subtitle')"><input :id="x.id" v-model="cert.draft.subtitle" class="w-mid" maxlength="200" @input="save()" /></Field>
      <Field v-slot="x" :label="t('me_cn_text')" :hint="t('me_cn_textHint')">
        <textarea :id="x.id" v-model="cert.draft.text" rows="14" maxlength="5000" :aria-describedby="x.described" @input="save()" />
      </Field>
      <p v-if="me.certNote.references.length" class="mut">{{ t('me_cn_attachNote') }} <b>{{ t('me_cn_refs') }}</b> {{ t('me_cn_refsFrom') }}</p>
      <label class="swrow">
        <input type="checkbox" role="switch" :checked="me.certNote.attach" @change="attach($event.target.checked)" />
        <span><b>{{ t('me_cn_attach') }}</b><span class="mut">{{ t('me_cn_attach_d') }}</span></span>
      </label>
      <p v-if="failed" class="errbox" role="alert"><b>⚠ {{ t('me_cn_failed') }}</b> {{ failed }}</p>
      <div class="certacts">
        <button v-if="missing.length" type="button" :disabled="busy" @click="suggest">{{ busy ? t('me_aiWorking') : t('me_cn_again') }}</button>
        <a v-if="cert.draft.text.trim()" class="link" href="/api/v1/stimme/cert-note/pdf" target="_blank" @click="flush">{{ t('me_cn_pdf') }}</a>
      </div>
    </template>

    <p v-else-if="!missing.length" class="mut">{{ t(me.stations.length ? 'me_cn_all' : 'me_cn_none') }} <button type="button" class="link" @click="write">{{ t('me_cn_anyway') }}</button></p>

    <div v-else class="certbox">
      <h3>{{ t('me_cn_startH') }}</h3>
      <p class="mut">{{ missing.length === 1 ? t('me_cn_lackOne') : t('me_cn_lack').replace('{n}', missing.length) }} {{ t('me_cn_why') }}</p>
      <div v-for="s in missing" :key="s.id" class="certst">
        <div><b>{{ name(s) }}</b><span class="tag w">⚠ {{ t(s.cert_status === 'unobtainable' ? 'me_cn_unobtainable' : 'me_cn_missing') }}</span></div>
        <div>{{ [s.role && s.company, period(s)].filter(Boolean).join(' · ') }}</div>
        <div v-if="s.cert_reason">{{ t('me_reason') }}: {{ s.cert_reason }}</div>
      </div>
      <!-- a failed proposal: the message and both ways on in one box -->
      <div :class="{ errbox: failed }" :role="failed ? 'alert' : undefined">
        <template v-if="failed"><b>⚠ {{ t('me_cn_failed') }}</b> {{ failed }}</template>
        <div class="certacts">
          <button type="button" class="p" :disabled="busy" @click="suggest">{{ busy ? t('me_aiWorking') : t(failed ? 'me_cn_retry' : 'me_cn_suggest') }}</button>
          <button type="button" :class="{ link: !failed }" @click="write">{{ t('me_cn_write') }}</button>
        </div>
      </div>
    </div>

    <div v-if="cert.proposal || cert.draft.text" class="certnarrow"><SandPage /></div>
  </template>
</template>
