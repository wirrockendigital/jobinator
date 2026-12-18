<script setup>
// The few small icons of "Ich" (24×24 strokes, like the rail icons).
defineProps({ name: { type: String, required: true } });
const PATHS = {
  cv: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 100 6 3 3 0 000-6',
  off: 'M3 3l18 18M10.6 6.2A9.6 9.6 0 0112 6c6 0 10 6 10 6a17 17 0 01-3.2 3.9M6.6 7.6C3.9 9.4 2 12 2 12s4 7 10 7a9.7 9.7 0 004-.9M9.9 9.9a3 3 0 004.2 4.2',
  private: 'M6 11h12v9H6zM8 11V8a4 4 0 018 0v3',
  ai: 'M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z',
};
</script>

<template><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path :d="PATHS[name]" /></svg></template>
