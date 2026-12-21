<script setup>
// One calendar entry in the side panel: when, where, which application, note; mark a task done, move it, open the cheat sheet.
import { ref } from 'vue';
import { t, fmt } from '../../i18n.js';
import { openPane } from '../../pane.js';
import CheatSheet from '../gespraeche/CheatSheet.vue';

defineOptions({ inheritAttrs: false });
const props = defineProps({ entry: { type: Object, required: true }, kindLabel: String, kindClass: String, gespraecheEnabled: Boolean, onMove: Function, onDone: Function });
const emit = defineEmits(['close']);
const e = props.entry;
const target = ref(e.day);
const finish = async (action) => { if (await action()) emit('close'); };
</script>

<template>
  <div class="pf">
    <div class="pb">
      <p><span class="pill" :class="kindClass">{{ kindLabel }}</span> <span v-if="e.done" class="tag">{{ t('done') }}</span></p>
      <dl class="bp-dl">
        <dt>{{ t('bw_when') }}</dt><dd>{{ fmt(e.day) }}<template v-if="e.time">, {{ e.time }} {{ t('bw_clock') }}</template></dd>
        <template v-if="e.location"><dt>{{ t('bw_place') }}</dt><dd>{{ e.location }}</dd></template>
        <template v-if="e.application_id"><dt>{{ t('bw_application') }}</dt><dd><a :href="`#/application/${e.application_id}`">{{ [e.company_name, e.job_title].filter(Boolean).join(' · ') }}</a></dd></template>
        <template v-if="e.notes"><dt>{{ t('note') }}</dt><dd>{{ e.notes }}</dd></template>
      </dl>
      <form class="inline" @submit.prevent="finish(() => onMove(e, target))">
        <label>{{ t('calMoveTo') }} <input v-model="target" type="date" required /></label>
        <button :disabled="target === e.day">{{ t('calMove') }}</button>
      </form>
    </div>
    <footer>
      <button type="button" @click="emit('close')">{{ t('closeIt') }}</button>
      <button v-if="e.type !== 'followup' && !e.done" type="button" @click="finish(() => onDone(e))">{{ t('calDone') }}</button>
      <button v-if="gespraecheEnabled && e.type === 'appointment'" type="button" class="p" @click="openPane(CheatSheet, { title: t('cheatSheet'), taskId: e.id })">{{ t('cheatSheet') }}</button>
    </footer>
  </div>
</template>
