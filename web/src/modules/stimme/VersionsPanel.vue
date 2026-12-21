<script setup>
// Panel "Was sich geändert hat": the versions of "Was dich ausmacht" (usp) or "Schreibstimme" (voice), newest first, each with its changes.
import { ref } from 'vue';
import { api } from '../../api.js';
import { fmt, t } from '../../i18n.js';
import ListState from '../../ListState.vue';

defineOptions({ inheritAttrs: false });
const props = defineProps({ kind: { type: String, required: true } });
const list = ref(null);
const error = ref('');
api(`/stimme/versions?kind=${props.kind}`).then((x) => (list.value = x), (e) => ((error.value = e.text), (list.value = [])));
</script>

<template>
  <div class="vers">
    <p v-if="error" class="errm" role="alert">⚠ {{ error }}</p>
    <ListState :list="list" :text="t('sv_versionsEmpty')" />
    <section v-for="v in list" :key="v.id">
      <h3>{{ t('sv_version') }} {{ v.number }} <span class="mut">{{ fmt(v.created_at) }}</span></h3>
      <ul><li v-for="c in v.changes" :key="c">{{ c }}</li></ul>
    </section>
  </div>
</template>
