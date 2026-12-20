<script setup>
// Empty template fields: a warning, never a block. They are left out of the PDF.
import { computed, ref } from 'vue';
import { api } from '../../api.js';
import { t, plural, openFields, fieldName } from '../../i18n.js';

const props = defineProps({ label: { type: String, required: true }, fields: { type: Array, required: true } });
const emit = defineEmits(['changed']);
const names = computed(() => openFields(props.fields));
const STATION = /^(zeitraum|position|firma_\d|zusatz|aufgabe|abschluss|schule|station|detail|weiterbildung|kompetenz|jahre)/i;
const section = computed(() => (names.value.every((n) => STATION.test(n)) ? 'lebenslauf' : 'person'));
const error = ref('');
async function quiet(list) {
  try {
    await api('/studio/quiet-fields', { method: 'PUT', body: { names: list, quiet: true } });
    emit('changed');
  } catch (e) {
    error.value = e.text;
  }
}
</script>

<template>
  <div class="fieldwarn" role="status">
    <p><span aria-hidden="true">⚠ </span>{{ label }}: {{ plural(names.length, t('fieldEmpty'), t('fieldsEmpty')) }} – {{ names.map(fieldName).join(', ') }}. {{ t(names.length === 1 ? 'fieldGone' : 'fieldsGone') }}</p>
    <p class="inline">
      <a :href="`#/me/${section}`">{{ t('fieldsFill') }}</a>
      <button type="button" @click="quiet(names)">{{ t('warnOff') }}</button>
    </p>
    <details v-if="names.length > 1" class="adv">
      <summary>{{ t('warnOffSingle') }}</summary>
      <p class="inline"><button v-for="n in names" :key="n" type="button" :aria-label="`${t('warnOff')}: ${fieldName(n)}`" @click="quiet([n])">{{ fieldName(n) }} ×</button></p>
    </details>
    <p v-if="error" role="alert">{{ error }}</p>
  </div>
</template>

<style scoped>
.fieldwarn { border-left: 3px solid var(--warn); padding-left: 8px; margin: 8px 0; hyphens: none; overflow-wrap: anywhere; }
.fieldwarn p { margin: 4px 0; }
</style>
