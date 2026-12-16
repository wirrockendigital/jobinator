<script setup>
import { ref, reactive, shallowRef, watch, nextTick, onMounted } from 'vue';
import { api } from '../../api.js';
import { t } from '../../i18n.js';

const W = 1050;
const H = 1350; // 7:9, the frame of the templates
const photos = ref([]);
const image = shallowRef(null);
const canvas = ref(null);
const crop = reactive({ zoom: 1, x: 50, y: 50 });
const message = ref('');
let drag = null;

async function run(action) {
  message.value = '';
  try {
    photos.value = await action();
  } catch (e) {
    message.value = e.message;
  }
}
onMounted(() => run(() => api('/stimme/photos')));

async function pick(event) {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  message.value = '';
  try {
    image.value = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    message.value = t('cannotDecode');
    return;
  }
  Object.assign(crop, { zoom: 1, x: 50, y: 50 });
  await nextTick();
  draw();
}

// scale at which the picture just covers the frame, times the zoom
const scale = () => Math.max(W / image.value.width, H / image.value.height) * crop.zoom;
function draw() {
  if (!image.value || !canvas.value) return;
  const s = scale();
  const w = image.value.width * s;
  const h = image.value.height * s;
  const ctx = canvas.value.getContext('2d');
  ctx.fillStyle = '#fff'; // JPEG has no transparency
  ctx.fillRect(0, 0, W, H);
  ctx.drawImage(image.value, (W - w) * (crop.x / 100), (H - h) * (crop.y / 100), w, h);
}
watch(crop, draw);

function move(event) {
  if (!drag) return;
  const ratio = W / canvas.value.clientWidth;
  const s = scale();
  for (const [axis, delta, room] of [['x', event.clientX - drag.x, W - image.value.width * s], ['y', event.clientY - drag.y, H - image.value.height * s]]) {
    if (room) crop[axis] = Math.min(100, Math.max(0, crop[axis] + (delta * ratio * 100) / room));
  }
  drag = { x: event.clientX, y: event.clientY };
}
function start(event) {
  canvas.value.setPointerCapture(event.pointerId);
  drag = { x: event.clientX, y: event.clientY };
}

const upload = () => canvas.value.toBlob((blob) => run(async () => {
  const list = await api('/stimme/photos', { method: 'POST', body: blob, type: 'image/jpeg' });
  image.value = null;
  return list;
}), 'image/jpeg', 0.92);
const setDefault = (p) => run(() => api('/stimme/photos/default', { method: 'PUT', body: { id: p.id } }));
const remove = (p) => run(() => api(`/stimme/photos/${p.id}`, { method: 'DELETE' }));
</script>

<template>
  <section class="card">
    <h3>{{ t('photos') }}</h3>
    <p class="mut">{{ t('photosHint') }}</p>
    <div class="photos">
      <figure v-for="(p, i) in photos" :key="p.id">
        <img :src="`/api/v1/files/${p.id}`" :alt="`${t('photo')} ${i + 1}`" width="105" height="135" />
        <figcaption>
          <span v-if="p.default" class="tag">{{ t('isDefault') }}</span>
          <button v-else @click="setDefault(p)">{{ t('makeDefault') }}</button>
          <button :aria-label="`${t('delete')}: ${t('photo')} ${i + 1}`" @click="remove(p)">×</button>
        </figcaption>
      </figure>
    </div>
    <label>{{ t('uploadPhoto') }} <input type="file" accept="image/jpeg,image/png,image/heic,image/heif" @change="pick" /></label>
    <div v-if="image">
      <canvas ref="canvas" class="crop" :width="W" :height="H" role="img" :aria-label="t('cropArea')"
        @pointerdown="start" @pointermove="move" @pointerup="drag = null" @pointercancel="drag = null" />
      <label>{{ t('zoom') }} <input v-model.number="crop.zoom" type="range" min="1" max="4" step="0.01" /></label>
      <label>{{ t('horizontal') }} <input v-model.number="crop.x" type="range" min="0" max="100" /></label>
      <label>{{ t('vertical') }} <input v-model.number="crop.y" type="range" min="0" max="100" /></label>
      <button class="p" @click="upload">{{ t('usePhoto') }}</button> <button @click="image = null">{{ t('cancel') }}</button>
    </div>
    <p role="status">{{ message }}</p>
  </section>
</template>
