<script setup>
import { ref, reactive } from 'vue';
import { me, saveProfile } from './me.js';
import { t } from '../../i18n.js';
import Photos from './Photos.vue';
import Signature from './Signature.vue';
import StaleHint from './StaleHint.vue';

const draft = reactive(JSON.parse(JSON.stringify(me.profile)));
const message = ref('');
const saved = ref(false);
const seen = ref(Boolean(localStorage.getItem('me.visSeen')));
const FIELDS = [['name'], ['headline'], ['address', 'area'], ['city'], ['phone'], ['mobile'], ['email', 'email'], ['birth_date', 'date'], ['birth_place']];
const MARITAL = ['', 'single', 'married', 'partnership', 'divorced', 'widowed'];
const VIS = ['cv', 'ai', 'private'];
const understood = () => { localStorage.setItem('me.visSeen', '1'); seen.value = true; };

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
    <p v-if="!seen" class="note">{{ t('me_visHint') }} <button type="button" @click="understood">{{ t('me_understood') }}</button></p>
    <div class="row grid">
      <fieldset class="card">
        <legend>{{ t('card_person') }}</legend>
        <div v-for="[f, type] in FIELDS" :key="f" class="vis">
          <label>{{ t(`p_${f}`) }}
            <textarea v-if="type === 'area'" v-model="draft[f]" rows="2" />
            <input v-else v-model="draft[f]" :type="type ?? 'text'" :required="f === 'name'" />
          </label>
          <select v-model="draft.visibility[f]" :aria-label="`${t('me_visibility')}: ${t(`p_${f}`)}`"><option v-for="v in VIS" :key="v" :value="v">{{ t(`me_vis_${v}`) }}</option></select>
        </div>
      </fieldset>
      <fieldset class="card">
        <legend>{{ t('me_family') }}</legend>
        <div class="vis">
          <label>{{ t('me_marital') }} <select v-model="draft.marital_status"><option v-for="m in MARITAL" :key="m" :value="m">{{ m ? t(`me_m_${m}`) : '–' }}</option></select></label>
          <select v-model="draft.visibility.marital_status" :aria-label="`${t('me_visibility')}: ${t('me_marital')}`"><option v-for="v in VIS" :key="v" :value="v">{{ t(`me_vis_${v}`) }}</option></select>
        </div>
        <label>{{ t('me_since') }} <input v-model="draft.married_since" type="date" /></label>
        <div class="vis"><b>{{ t('me_children') }}</b>
          <select v-model="draft.visibility.children" :aria-label="`${t('me_visibility')}: ${t('me_children')}`"><option v-for="v in VIS" :key="v" :value="v">{{ t(`me_vis_${v}`) }}</option></select></div>
        <div v-for="(c, i) in draft.children" :key="i" class="li">
          <span class="inline"><input v-model="c.name" required :aria-label="t('name')" :placeholder="t('name')" /><input v-model="c.birth_date" type="date" :aria-label="t('p_birth_date')" /></span>
          <button type="button" :aria-label="`${t('delete')}: ${c.name}`" @click="draft.children.splice(i, 1)">×</button>
        </div>
        <button type="button" @click="draft.children.push({ name: '', birth_date: '' })">{{ t('me_addChild') }}</button>
      </fieldset>
      <fieldset class="card">
        <legend>{{ t('me_links') }}</legend>
        <div class="vis"><span class="mut">{{ t('me_linksHint') }}</span>
          <select v-model="draft.visibility.links" :aria-label="`${t('me_visibility')}: ${t('me_links')}`"><option v-for="v in VIS" :key="v" :value="v">{{ t(`me_vis_${v}`) }}</option></select></div>
        <div v-for="(l, i) in draft.links" :key="i" class="li">
          <span class="inline"><input v-model="l.label" :aria-label="t('me_linkLabel')" :placeholder="t('me_linkLabel')" /><input v-model="l.url" type="url" required pattern="https?://\S+" :aria-label="t('me_linkUrl')" placeholder="https://example.org" /></span>
          <button type="button" :aria-label="`${t('delete')}: ${l.label || l.url}`" @click="draft.links.splice(i, 1)">×</button>
        </div>
        <button type="button" @click="draft.links.push({ label: '', url: '' })">{{ t('add') }}</button>
      </fieldset>
    </div>
    <p class="inline"><button class="p">{{ t('saveProfile') }}</button> <span role="status">{{ message }}</span></p>
    <StaleHint :show="saved" />
  </form>
  <div class="row grid"><Photos /><Signature /></div>
</template>
