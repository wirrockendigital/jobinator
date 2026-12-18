<script setup>
import { ref, onMounted } from 'vue';
import { api } from '../../api.js';
import { t } from '../../i18n.js';

const profile = ref(null);
const message = ref('');
const show = (e) => (message.value = e.text);

onMounted(async () => (profile.value = await api('/stimme/profile').catch((e) => (show(e), null))));
async function save() {
  try {
    profile.value = await api('/stimme/profile', { method: 'PUT', body: profile.value });
    message.value = t('saved');
  } catch (e) {
    show(e);
  }
}
const CARDS = [
  ['person', [['name'], ['headline'], ['address', 'area'], ['city'], ['phone'], ['email', 'email'], ['birth_date', 'date'], ['birth_place']]],
  ['voice', [['usp', 'area'], ['cv_facts', 'area'], ['style', 'area'], ['taboo', 'area'], ['salutation'], ['signoff']]],
];
</script>

<template>
  <form v-if="profile" @submit.prevent="save">
    <div class="row grid">
      <fieldset v-for="[title, fields] in CARDS" :key="title" class="card">
        <legend>{{ t(`card_${title}`) }}</legend>
        <template v-for="[f, type] in fields" :key="f">
          <label>{{ t(`p_${f}`) }}
            <textarea v-if="type === 'area'" v-model="profile[f]" rows="3" />
            <input v-else v-model="profile[f]" :type="type ?? 'text'" />
          </label>
          <small v-if="f === 'usp'" class="mut">{{ t('uspHint') }}</small>
        </template>
      </fieldset>
      <fieldset class="card">
        <legend>{{ t('roles') }}</legend>
        <div v-for="(r, i) in profile.roles" :key="i" class="li">
          <span class="stack">
            <input v-model="r.name" required :aria-label="t('roleName')" :placeholder="t('roleName')" />
            <textarea v-model="r.focus" rows="2" :aria-label="t('roleFocus')" :placeholder="t('roleFocus')" />
          </span>
          <button type="button" :aria-label="`${t('delete')}: ${r.name}`" @click="profile.roles.splice(i, 1)">×</button>
        </div>
        <button type="button" @click="profile.roles.push({ name: '', focus: '' })">{{ t('add') }}</button>
      </fieldset>
    </div>
    <p class="inline"><button class="p">{{ t('saveProfile') }}</button> <span role="status">{{ message }}</span></p>
  </form>
  <p v-else role="status">{{ message }}</p>
</template>
