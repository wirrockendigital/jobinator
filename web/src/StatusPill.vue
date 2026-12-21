<script setup>
// Status label in its group's colour. Click: menu of all stages. "→ next": the common next step.
// <StatusPill :status="a.status" :name="a.company_name" :next="false" @change="(status) => …" />
// name: for the aria label; next: show the next-step button (default true); dots: a small "⋯" opens the menu instead of the label (cards).
import { ref, useId, useTemplateRef } from 'vue';
import { t, STATUSES, groupOf, nextStatus } from './i18n.js';

defineProps({ status: { type: String, required: true }, name: { type: String, default: '' }, next: { type: Boolean, default: true }, dots: Boolean });
const emit = defineEmits(['change']);
const id = useId();
const button = useTemplateRef('button');
const menu = useTemplateRef('menu');
const open = ref(false);

function toggled(event) {
  open.value = event.newState === 'open';
  if (!open.value) return;
  const at = button.value.getBoundingClientRect();
  const { offsetWidth: w, offsetHeight: h } = menu.value;
  menu.value.style.left = `${Math.max(8, Math.min(at.left, innerWidth - w - 8))}px`;
  menu.value.style.top = `${at.bottom + h + 8 < innerHeight ? at.bottom + 4 : Math.max(8, at.top - h - 4)}px`;
  menu.value.querySelector('[aria-checked=true]')?.focus();
}
function key(event) {
  const items = [...menu.value.children];
  const i = items.indexOf(event.target);
  const to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: -1 }[event.key];
  if (to === undefined) return;
  event.preventDefault();
  items.at(to % items.length).focus();
}
let lastAt = 0;
// a double click must not send the same change twice
function change(status) {
  if (Date.now() - lastAt < 800) return;
  lastAt = Date.now();
  emit('change', status);
}
function choose(status) {
  menu.value.hidePopover();
  change(status);
}
</script>

<template>
  <span class="status">
    <button v-if="dots" ref="button" type="button" class="bp-dots" :popovertarget="id" aria-haspopup="menu" :aria-expanded="open"
      :aria-label="`${t('bw_changeStage')}${name ? `: ${name}` : ''}`">⋯</button>
    <button v-else ref="button" type="button" class="pill" :class="`g-${groupOf(status)}`" :popovertarget="id" aria-haspopup="menu" :aria-expanded="open"
      :aria-label="`${t('status')}${name ? ` ${name}` : ''}: ${t(status)}`">{{ t(status) }} ▾</button>
    <button v-if="next && nextStatus(status)" type="button" class="step" :aria-label="`${name} → ${t(nextStatus(status))}`" @click="change(nextStatus(status))">→ {{ t(nextStatus(status)) }}</button>
    <div :id="id" ref="menu" popover class="menu" role="menu" @toggle="toggled" @keydown="key">
      <button v-for="s in STATUSES" :key="s" type="button" role="menuitemradio" :aria-checked="s === status" @click="choose(s)"><i class="dot" :class="`g-${groupOf(s)}`"></i>{{ t(s) }}</button>
    </div>
  </span>
</template>
