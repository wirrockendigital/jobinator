<script setup>
// The "→ Jobinator" bookmark for the person's own browser: on the browser's start page and wherever the built-in browser cannot work.
import { t } from '../../i18n.js';
import { bookmarklet } from './bookmarklet.js';

const link = bookmarklet(location.origin);
</script>

<template>
  <div class="bw-bm">
    <p>{{ t('bookmarkDrag') }}</p>
    <!-- to be dragged: a click here would be blocked by the app's own content policy -->
    <p><a class="btn" :href="link" draggable="true" @click.prevent>→ Jobinator</a></p>
    <p>{{ t('bookmarkBrowsers') }}</p>
    <details class="adv">
      <summary>{{ t('bookmarkPhone') }}</summary>
      <p>{{ t('bookmarkIos') }}</p>
      <label>{{ t('bookmarkCode') }} <textarea readonly rows="3" :value="link" @focus="$event.target.select()" /></label>
    </details>
    <p class="mut">{{ t('bookmarkLogin') }}</p>
  </div>
</template>
