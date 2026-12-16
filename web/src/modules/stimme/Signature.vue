<script setup>
import { ref, onMounted } from 'vue';
import { api } from '../../api.js';
import { t } from '../../i18n.js';

const current = ref(null);
const pad = ref(null);
const drawn = ref(false);
const message = ref('');
let last = null;

async function run(action) {
  message.value = '';
  try {
    current.value = (await action()).id;
  } catch (e) {
    message.value = e.message;
  }
}
onMounted(() => run(() => api('/stimme/signature')));

function point(event) {
  const box = pad.value.getBoundingClientRect();
  return [((event.clientX - box.left) * pad.value.width) / box.width, ((event.clientY - box.top) * pad.value.height) / box.height];
}
function line(event) {
  if (!last) return;
  const ctx = pad.value.getContext('2d');
  const next = point(event);
  Object.assign(ctx, { lineWidth: 4, lineCap: 'round', strokeStyle: '#111' });
  ctx.beginPath();
  ctx.moveTo(...last);
  ctx.lineTo(...next);
  ctx.stroke();
  last = next;
  drawn.value = true;
}
function start(event) {
  pad.value.setPointerCapture(event.pointerId);
  last = point(event);
  line(event);
}
function clear() {
  pad.value.getContext('2d').clearRect(0, 0, pad.value.width, pad.value.height);
  drawn.value = false;
}
const save = (canvas) => canvas.toBlob((blob) => run(async () => {
  const result = await api('/stimme/signature', { method: 'PUT', body: blob, type: 'image/png' });
  clear();
  return result;
}), 'image/png');

// A photo of a signature on white paper: near-white pixels become transparent.
async function pick(event) {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  message.value = '';
  let image;
  try {
    image = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    message.value = t('cannotDecode');
    return;
  }
  const scale = Math.min(1, 1200 / image.width, 1200 / image.height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = pixels.data;
  // shortcut: fixed threshold, a greyish photo keeps its background; add a slider if that happens.
  for (let i = 0; i < d.length; i += 4) {
    if (d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11 > 180) d[i + 3] = 0;
  }
  ctx.putImageData(pixels, 0, 0);
  save(canvas);
}
const remove = () => run(() => api('/stimme/signature', { method: 'DELETE' }));
</script>

<template>
  <section class="card">
    <h3>{{ t('signature') }}</h3>
    <p class="mut">{{ t('signatureHint') }}</p>
    <p v-if="current">
      <img class="paper" :src="`/api/v1/stimme/signature/image?v=${current}`" :alt="t('signature')" />
      <button @click="remove">{{ t('delete') }}</button>
    </p>
    <canvas ref="pad" class="paper pad" width="600" height="200" role="img" :aria-label="t('drawHere')"
      @pointerdown="start" @pointermove="line" @pointerup="last = null" @pointercancel="last = null" />
    <p class="inline">
      <button class="p" :disabled="!drawn" @click="save(pad)">{{ t('save') }}</button>
      <button :disabled="!drawn" @click="clear">{{ t('clear') }}</button>
    </p>
    <label>{{ t('uploadSignature') }} <input type="file" accept="image/*" @change="pick" /></label>
    <p role="status">{{ message }}</p>
  </section>
</template>
