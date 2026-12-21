<script setup>
// A dialog (on a phone a sheet from below) with × at the top and the fixed foot "Abbrechen | <main button>".
// <Modal :title :lead :ok="t('…')" :busy @save="…" @close="…"> fields … </Modal>; errors: a list of { text, field } shown on top with jump links.
import { onMounted, useTemplateRef } from 'vue';
import { t } from './i18n.js';

// slot "foot": an action at the left of the foot (e.g. delete); cancel: another word for "Abbrechen" (e.g. "Verwerfen"); single: no cancel button
defineProps({ title: { type: String, required: true }, lead: { type: String, default: '' }, ok: { type: String, required: true }, cancel: { type: String, default: '' }, single: Boolean, busy: Boolean, errors: { type: Array, default: () => [] } });
const emit = defineEmits(['save', 'close']);
const dialog = useTemplateRef('dialog');
onMounted(() => dialog.value.showModal());
const jump = (field) => document.getElementById(field)?.focus();
</script>

<template>
  <dialog ref="dialog" class="modal" :aria-label="title" @close="emit('close')">
    <form @submit.prevent="emit('save')">
      <header><h2>{{ title }}</h2><button type="button" class="mx" :aria-label="t('closeIt')" :title="t('closeIt')" @click="dialog.close()">×</button><p v-if="lead" class="mut">{{ lead }}</p></header>
      <div class="mbody">
        <div v-if="errors.length" class="sum" role="alert">
          <h3>{{ t('set_failed') }}</h3>
          <ul><li v-for="e in errors" :key="e.text"><a v-if="e.field" href="#" @click.prevent="jump(e.field)">{{ e.text }}</a><template v-else>{{ e.text }}</template></li></ul>
        </div>
        <slot />
      </div>
      <footer><slot name="foot" /><button v-if="!single" type="button" @click="dialog.close()">{{ cancel || t('cancel') }}</button><button class="p" :disabled="busy">{{ ok }}</button></footer>
    </form>
  </dialog>
</template>
