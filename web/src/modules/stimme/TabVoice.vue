<script setup>
// Section "Schreibstimme": how the AI writes for you. Saves by itself like the rest.
import { computed } from 'vue';
import { edit, saveProfileSoon } from './me.js';
import { t } from '../../i18n.js';
import Field from './Field.vue';

const FIELDS = [['usp', 'area'], ['cv_facts', 'area'], ['style', 'area'], ['taboo', 'area'], ['salutation'], ['signoff']];
const p = computed(() => edit.profile);
const change = () => saveProfileSoon('stimme');
const drop = (i) => { edit.profile.roles.splice(i, 1); change(); };
const add = () => { edit.profile.roles.push({ name: '', focus: '' }); change(); };
</script>

<template>
  <Field v-for="[f, type] in FIELDS" v-slot="x" :key="f" :label="t(`p_${f}`)" :hint="f === 'usp' ? t('uspHint') : ''">
    <textarea v-if="type === 'area'" :id="x.id" v-model="p[f]" rows="3" :aria-describedby="x.described" @input="change" />
    <input v-else :id="x.id" v-model="p[f]" @input="change" />
  </Field>
  <Field group :label="t('roles')">
    <div v-for="(r, i) in p.roles" :key="i" class="row2 linkrow">
      <span class="stack">
        <input v-model="r.name" :aria-label="t('roleName')" :placeholder="t('roleName')" @input="change" />
        <textarea v-model="r.focus" rows="2" :aria-label="t('roleFocus')" :placeholder="t('roleFocus')" @input="change" />
      </span>
      <button type="button" :aria-label="`${t('delete')}: ${r.name}`" @click="drop(i)">×</button>
    </div>
    <button type="button" @click="add">{{ t('add') }}</button>
  </Field>
</template>
