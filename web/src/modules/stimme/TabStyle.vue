<script setup>
import { ref, computed, onUnmounted } from 'vue';
import { api } from '../../api.js';
import { me, loadMe } from './me.js';
import { t } from '../../i18n.js';

const TYPES = ['anschreiben', 'lebenslauf', 'motivation'];
const previews = ref({}); // template id → { url } | { error }
const message = ref('');
const groups = computed(() => TYPES.map((type) => ({ type, items: me.templates.filter((x) => x.doc_type === type) })).filter((g) => g.items.length));

// first page of the template filled with the person's own data; without a PDF converter the card says so
async function preview(x) {
  if (previews.value[x.id]) return (URL.revokeObjectURL(previews.value[x.id].url), delete previews.value[x.id]);
  previews.value[x.id] = { wait: true };
  const res = await fetch(`/api/v1/studio/templates/${x.id}/preview`).catch(() => null);
  previews.value[x.id] = res?.ok ? { url: URL.createObjectURL(await res.blob()) } : { error: t('me_noPreview') };
}
onUnmounted(() => Object.values(previews.value).forEach((p) => p.url && URL.revokeObjectURL(p.url)));
async function makeDefault(x) {
  message.value = '';
  try {
    await api(`/studio/templates/${x.id}/default`, { method: 'PUT' });
    await loadMe();
  } catch (e) {
    message.value = e.text;
  }
}
</script>

<template>
  <p class="mut">{{ t('me_styleHint') }} <a href="#/templates">{{ t('me_manageTemplates') }}</a></p>
  <p v-if="!groups.length" class="mut">{{ t('noTemplates') }}</p>
  <section v-for="g in groups" :key="g.type">
    <h3>{{ t(g.type) }}</h3>
    <div class="row grid">
      <article v-for="x in g.items" :key="x.id" class="card" :class="{ now: x.is_default }">
        <h4>{{ x.name }} <span v-if="x.family" class="tag">{{ x.family }}</span> <span v-if="x.is_default" class="tag s-done">{{ t('me_default') }}</span></h4>
        <div v-if="previews[x.id]?.url" class="thumb"><iframe :src="`${previews[x.id].url}#page=1&toolbar=0&navpanes=0&view=Fit`" :title="x.name" /></div>
        <p v-else-if="previews[x.id]?.error" class="mut" role="status">{{ previews[x.id].error }}</p>
        <p class="inline">
          <button type="button" :disabled="previews[x.id]?.wait" @click="preview(x)">{{ previews[x.id]?.wait ? t('me_reading') : previews[x.id] ? t('me_closePreview') : t('me_openPreview') }}</button>
          <button v-if="!x.is_default" type="button" @click="makeDefault(x)">{{ t('me_makeDefault') }}</button>
        </p>
      </article>
    </div>
  </section>
  <p role="status">{{ message }}</p>
</template>
