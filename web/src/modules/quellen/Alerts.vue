<script setup>
import { onMounted, ref } from 'vue';
import { api } from '../../api.js';
import { lang, t } from '../../i18n.js';
import SettingsPage from '../../SettingsPage.vue';
import ListState from '../../ListState.vue';
import { modulesOn } from '../../settings.js';

const alerts = ref(null), error = ref('');
const when = (iso) => new Date(iso).toLocaleString(lang.value === 'de' ? 'de-DE' : 'en-GB', { dateStyle: 'short', timeStyle: 'short' });
onMounted(async () => { try { alerts.value = await api('/quellen/alerts'); } catch (e) { error.value = e.text; } });
</script>

<template>
  <SettingsPage :title="t('set_alerts')" :lead="t('sourceAlertsHint')">
    <p v-if="error" role="alert" class="errm">{{ error }}</p>
    <ListState :list="alerts" :title="t('set_alertsEmptyTitle')" :text="t('set_alertsEmpty')" :failed="!!error"><a v-if="modulesOn?.includes('postfach')" class="btn p" href="#/accounts">{{ t('set_alertsGo') }}</a></ListState>
    <div v-if="alerts?.length" class="card rows">
      <div v-for="a in alerts" :key="a.id" class="prow">
        <div class="pmain"><b>{{ a.subject || '–' }}</b><div class="mut">{{ a.received_at ? when(a.received_at) : '–' }} · {{ a.from_address }} · {{ t('sourceFound') }}: {{ a.found }}</div></div>
      </div>
    </div>
  </SettingsPage>
</template>
