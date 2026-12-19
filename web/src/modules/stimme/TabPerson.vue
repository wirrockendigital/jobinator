<script setup>
// Section "Person": contact data, links, signature; the voluntary details (birth, family, photo) are folded away.
import { computed } from 'vue';
import { edit, saveProfileSoon, visOf, setVis, PERSON, VOLUNTARY } from './me.js';
import { t } from '../../i18n.js';
import Field from './Field.vue';
import Photos from './Photos.vue';
import Signature from './Signature.vue';

const MARITAL = ['', 'single', 'married', 'partnership', 'divorced', 'widowed'];
const VIS = ['cv', 'ai', 'private'];
const p = computed(() => edit.profile); // replaced after an import
const change = () => saveProfileSoon('person');
const own = (field, value) => { edit.profile.visibility[field] = value; change(); };
const addLink = () => { edit.profile.links.push({ label: '', url: '' }); change(); };
const addChild = () => { edit.profile.children.push({ name: '', birth_date: '' }); change(); };
const drop = (list, i) => { list.splice(i, 1); change(); };
</script>

<template>
  <div class="svis">
    <label>{{ t('me_whoGets') }}
      <select :value="visOf(PERSON)" @change="setVis(PERSON, $event.target.value, 'person')">
        <option v-if="visOf(PERSON) === 'mixed'" value="mixed" disabled>{{ t('me_vis_mixed') }}</option>
        <option v-for="v in VIS" :key="v" :value="v">{{ t(`me_vis_${v}`) }}</option>
      </select>
    </label>
    <p class="hint">{{ t('me_whoGetsHint') }}</p>
  </div>

  <Field v-slot="f" :label="t('me_f_name')" :vis="p.visibility.name" :section-vis="visOf(PERSON)" @vis="own('name', $event)">
    <input :id="f.id" v-model="p.name" autocomplete="name" @input="change" />
  </Field>
  <Field v-slot="f" :label="t('me_f_headline')" :vis="p.visibility.headline" :section-vis="visOf(PERSON)" @vis="own('headline', $event)">
    <input :id="f.id" v-model="p.headline" @input="change" />
  </Field>
  <Field v-slot="f" :label="t('me_f_email')" :error="edit.errors.email" :vis="p.visibility.email" :section-vis="visOf(PERSON)" @vis="own('email', $event)">
    <input :id="f.id" v-model="p.email" type="text" inputmode="email" autocomplete="email" :aria-invalid="!!edit.errors.email" :aria-describedby="f.described" @input="change" />
  </Field>
  <Field v-slot="f" :label="t('me_f_mobile')" :hint="t('me_f_mobileHint')" :vis="p.visibility.mobile" :section-vis="visOf(PERSON)" narrow @vis="own('mobile', $event)">
    <input :id="f.id" v-model="p.mobile" type="tel" autocomplete="tel" :aria-describedby="f.described" @input="change" />
  </Field>
  <Field v-slot="f" :label="t('me_f_phone')" :vis="p.visibility.phone" :section-vis="visOf(PERSON)" narrow @vis="own('phone', $event)">
    <input :id="f.id" v-model="p.phone" type="tel" @input="change" />
  </Field>
  <Field v-slot="f" :label="t('me_f_street')" :vis="p.visibility.street" :section-vis="visOf(PERSON)" @vis="own('street', $event)">
    <input :id="f.id" v-model="p.street" autocomplete="address-line1" @input="change" />
  </Field>
  <Field v-slot="f" :label="t('me_f_postal')" :vis="p.visibility.postal_code" :section-vis="visOf(PERSON)" narrow @vis="own('postal_code', $event)">
    <input :id="f.id" v-model="p.postal_code" class="w-xs" inputmode="numeric" autocomplete="postal-code" @input="change" />
  </Field>
  <Field v-slot="f" :label="t('me_city')" :hint="t('me_f_cityHint')" :vis="p.visibility.city" :section-vis="visOf(PERSON)" narrow @vis="own('city', $event)">
    <input :id="f.id" v-model="p.city" autocomplete="address-level2" :aria-describedby="f.described" @input="change" />
  </Field>

  <Field group :label="t('me_links')" :hint="t('me_linksHint')" :vis="p.visibility.links" :section-vis="visOf(PERSON)" @vis="own('links', $event)">
    <div v-for="(l, i) in p.links" :key="i" class="row2 linkrow">
      <div class="grow">
        <p v-if="edit.errors[`link${i}`]" class="errm"><span aria-hidden="true">⚠</span> {{ edit.errors[`link${i}`] }}</p>
        <span class="inline">
          <input v-model="l.label" :aria-label="t('me_linkLabel')" :placeholder="t('me_linkLabel')" @input="change" />
          <input v-model="l.url" type="text" inputmode="url" :aria-label="t('me_linkUrl')" placeholder="https://example.org" :aria-invalid="!!edit.errors[`link${i}`]" @input="change" />
        </span>
      </div>
      <button type="button" :aria-label="`${t('delete')}: ${l.label || l.url}`" @click="drop(p.links, i)">×</button>
    </div>
    <button type="button" @click="addLink">{{ t('me_addLink') }}</button>
  </Field>

  <Signature />

  <details class="adv vol">
    <summary>{{ t('me_voluntary') }}</summary>
    <div class="svis">
      <label>{{ t('me_whoGets') }}
        <select :value="visOf(VOLUNTARY)" @change="setVis(VOLUNTARY, $event.target.value, 'person')">
          <option v-if="visOf(VOLUNTARY) === 'mixed'" value="mixed" disabled>{{ t('me_vis_mixed') }}</option>
          <option v-for="v in VIS" :key="v" :value="v">{{ t(`me_vis_${v}`) }}</option>
        </select>
      </label>
    </div>
    <Field v-slot="f" :label="t('p_birth_date')" :vis="p.visibility.birth_date" :section-vis="visOf(VOLUNTARY)" narrow @vis="own('birth_date', $event)">
      <input :id="f.id" v-model="p.birth_date" type="date" @input="change" />
    </Field>
    <Field v-slot="f" :label="t('p_birth_place')" :vis="p.visibility.birth_place" :section-vis="visOf(VOLUNTARY)" narrow @vis="own('birth_place', $event)">
      <input :id="f.id" v-model="p.birth_place" @input="change" />
    </Field>
    <Field v-slot="f" :label="t('me_marital')" :vis="p.visibility.marital_status" :section-vis="visOf(VOLUNTARY)" narrow @vis="own('marital_status', $event)">
      <select :id="f.id" v-model="p.marital_status" @change="change"><option v-for="m in MARITAL" :key="m" :value="m">{{ m ? t(`me_m_${m}`) : '–' }}</option></select>
    </Field>
    <Field v-slot="f" :label="t('p_married_since')" :vis="p.visibility.married_since" :section-vis="visOf(VOLUNTARY)" narrow @vis="own('married_since', $event)">
      <input :id="f.id" v-model="p.married_since" type="date" @input="change" />
    </Field>
    <Field group :label="t('me_children')" :vis="p.visibility.children" :section-vis="visOf(VOLUNTARY)" @vis="own('children', $event)">
      <div v-for="(c, i) in p.children" :key="i" class="row2 linkrow">
        <span class="inline grow"><input v-model="c.name" :aria-label="t('name')" :placeholder="t('name')" @input="change" /><input v-model="c.birth_date" type="date" :aria-label="t('p_birth_date')" @input="change" /></span>
        <button type="button" :aria-label="`${t('delete')}: ${c.name}`" @click="drop(p.children, i)">×</button>
      </div>
      <button type="button" @click="addChild">{{ t('me_addChild') }}</button>
    </Field>
    <Photos />
  </details>
</template>
