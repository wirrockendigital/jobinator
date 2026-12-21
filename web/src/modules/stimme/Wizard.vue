<script setup>
// The frame of the guided ways ("Was dich ausmacht", "Schreibstimme"): progress bar, title, why, the step in the slot, and the foot
// "‹ Zurück | Später weitermachen | main button". "Später weitermachen" leaves to the overview; the guide itself keeps what was answered.
import { t } from '../../i18n.js';

defineProps({ kind: { type: String, required: true }, step: { type: Number, required: true }, of: { type: Number, required: true }, title: { type: String, required: true },
  why: { type: String, default: '' }, next: { type: String, default: '' }, busy: Boolean, error: { type: String, default: '' } });
defineEmits(['back', 'next']);
</script>

<template>
  <div class="wiz">
    <div class="card">
      <div class="wsteps" role="progressbar" :aria-valuenow="step" aria-valuemin="1" :aria-valuemax="of" :aria-label="`${t('sv_stepOf')} ${step} ${t('sv_of')} ${of}`">
        <span v-for="i in of" :key="i" :class="i < step ? 'done' : i === step ? 'now' : ''" />
      </div>
      <div class="wk">{{ kind }} · {{ t('sv_stepOf') }} {{ step }} {{ t('sv_of') }} {{ of }}</div>
      <h2>{{ title }}</h2>
      <p v-if="why" class="why">{{ why }}</p>
      <slot />
      <p v-if="error" class="errm" role="alert"><span aria-hidden="true">⚠</span> {{ error }}</p>
      <div class="wf">
        <button v-if="step > 1" type="button" class="link" :disabled="busy" @click="$emit('back')">{{ t('sv_back') }}</button><span v-else />
        <span class="r"><slot name="extra" /><a class="link" href="#/me">{{ t('sv_later') }}</a><button type="button" class="p" :disabled="busy" @click="$emit('next')">{{ next || t('sv_next') }}</button></span>
      </div>
    </div>
  </div>
</template>
