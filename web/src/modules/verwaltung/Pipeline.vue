<script setup>
import { ref, onMounted } from 'vue';
import { api } from '../../api.js';
import { t, fmt, STATUSES } from '../../i18n.js';
import NewApplication from '../../views/NewApplication.vue';

const columns = [
  { key: 'interesting', statuses: ['new', 'interesting'] },
  { key: 'in_progress', statuses: ['in_progress', 'ready'] },
  { key: 'sent', statuses: ['sent', 'reply'] },
  { key: 'interview', statuses: ['interview', 'offer'] },
  { key: 'closing', statuses: ['accepted', 'rejected', 'discarded'] },
];
const apps = ref([]);
const error = ref('');
const load = async () => (apps.value = await api('/applications'));
onMounted(load);

async function move(id, status) {
  error.value = '';
  try {
    await api(`/applications/${id}`, { method: 'PATCH', body: { status } });
  } catch (e) {
    error.value = e.message;
  }
  await load();
}
const drag = (event, a) => event.dataTransfer.setData('text/plain', a.id);
const drop = (event, column) => {
  const app = apps.value.find((a) => a.id === event.dataTransfer.getData('text/plain'));
  if (app && column.key !== 'closing' && !column.statuses.includes(app.status)) move(app.id, column.statuses[0]);
};
</script>

<template>
  <h1>{{ t('pipeline') }}</h1>
  <NewApplication />
  <p role="alert">{{ error }}</p>
  <div class="kan">
    <section v-for="column in columns" :key="column.key" class="col" @dragover.prevent @drop.prevent="drop($event, column)">
      <b>{{ t(column.key) }}</b> <span class="mut">{{ apps.filter((a) => column.statuses.includes(a.status)).length }}</span>
      <article v-for="a in apps.filter((x) => column.statuses.includes(x.status))" :key="a.id" class="card" draggable="true" @dragstart="drag($event, a)">
        <a :href="`#/application/${a.id}`" draggable="false"><b>{{ a.company_name }}</b><br /><span class="mut">{{ a.job_title }}</span></a>
        <p v-if="a.follow_up_at" class="tag w">{{ fmt(a.follow_up_at) }}</p>
        <!-- dragging does not work on touch screens or by keyboard -->
        <select :value="a.status" :aria-label="`${t('status')}: ${a.company_name}`" @change="move(a.id, $event.target.value)">
          <option v-for="o in STATUSES" :key="o" :value="o">{{ t(o) }}</option>
        </select>
      </article>
    </section>
  </div>
</template>
