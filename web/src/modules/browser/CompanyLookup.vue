<script setup>
// Buttons for the portals the person switched on: the AI browser opens beside the page and the person takes what it finds into the company folder.
import { computed, onMounted, ref } from 'vue';
import { api } from '../../api.js';
import { t } from '../../i18n.js';
import { openPane } from '../../pane.js';
import AgentBrowser from './AgentBrowser.vue';

const props = defineProps({ company: { type: Object, required: true }, application: { type: Object, default: null } });
const on = ref(null); // ids of the portals switched on
const error = ref('');
const LOOKUPS = [{ portal: 'kununu', label: 'lookupKununu' }, { portal: 'handelsregister', label: 'lookupRegister' }, { portal: 'unternehmensregister', label: 'lookupAccounts', switch: 'bundesanzeiger' },
  { portal: 'bundesanzeiger', label: 'lookupGazette' }];
const shown = computed(() => LOOKUPS.filter((l) => on.value?.includes(l.switch ?? l.portal)));
onMounted(async () => { on.value = (await api('/browser/portals').catch(() => [])).filter((p) => p.enabled).map((p) => p.id); });

async function start(portal) {
  error.value = '';
  try {
    const { id } = await api('/browser/sessions', { method: 'POST', body: { purpose: 'company', portal, company_id: props.company.id, application_id: props.application?.id } });
    openPane(AgentBrowser, { title: t('agentTitle'), wide: true, sessionId: id, purpose: 'company' });
  } catch (e) { error.value = t({ browser_unavailable: 'agentUnavailable', portal_off: 'agentPortalOff', start_not_found: 'lookupNotFound' }[e.message] ?? 'agentFailed'); }
}
</script>

<template>
  <div v-if="on">
    <p v-if="!shown.length" class="mut">{{ t('lookupNone') }} <a href="#/settings">{{ t('settings') }}</a></p>
    <p v-else class="inline"><button v-for="l in shown" :key="l.portal" @click="start(l.portal)">{{ t(l.label) }}</button></p>
    <p v-if="error" role="alert">{{ error }}</p>
  </div>
</template>
