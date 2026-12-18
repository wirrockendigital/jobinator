<script setup>
import { ref, reactive } from 'vue';
import { me, saveProfile } from './me.js';
import { t } from '../../i18n.js';
import StaleHint from './StaleHint.vue';

const draft = reactive(JSON.parse(JSON.stringify(me.profile)));
const message = ref('');
const saved = ref(false);
const FIELDS = [['usp', 'area'], ['cv_facts', 'area'], ['style', 'area'], ['taboo', 'area'], ['salutation'], ['signoff']];

async function save() {
  message.value = '';
  saved.value = false;
  try {
    me.profile = draft;
    await saveProfile();
    message.value = t('saved');
    saved.value = true;
  } catch (e) {
    message.value = e.text;
  }
}
</script>

<template>
  <form @submit.prevent="save">
    <div class="row grid">
      <fieldset class="card">
        <legend>{{ t('card_voice') }}</legend>
        <template v-for="[f, type] in FIELDS" :key="f">
          <label>{{ t(`p_${f}`) }}
            <textarea v-if="type === 'area'" v-model="draft[f]" rows="3" />
            <input v-else v-model="draft[f]" />
          </label>
          <small v-if="f === 'usp'" class="mut">{{ t('uspHint') }}</small>
        </template>
      </fieldset>
      <fieldset class="card">
        <legend>{{ t('roles') }}</legend>
        <div v-for="(r, i) in draft.roles" :key="i" class="li">
          <span class="stack">
            <input v-model="r.name" required :aria-label="t('roleName')" :placeholder="t('roleName')" />
            <textarea v-model="r.focus" rows="2" :aria-label="t('roleFocus')" :placeholder="t('roleFocus')" />
          </span>
          <button type="button" :aria-label="`${t('delete')}: ${r.name}`" @click="draft.roles.splice(i, 1)">×</button>
        </div>
        <button type="button" @click="draft.roles.push({ name: '', focus: '' })">{{ t('add') }}</button>
      </fieldset>
    </div>
    <p class="inline"><button class="p">{{ t('saveProfile') }}</button> <span role="status">{{ message }}</span></p>
    <StaleHint :show="saved" />
  </form>
</template>
