<script setup>
import Profile from './Profile.vue';
import Evidence from './Evidence.vue';
import Photos from './Photos.vue';
import Signature from './Signature.vue';
import { t } from '../../i18n.js';
</script>

<template>
  <h1>{{ t('stimme') }}</h1>
  <Profile />
  <div class="row grid">
    <Evidence />
    <Photos />
    <Signature />
  </div>
</template>
