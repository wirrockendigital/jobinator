<script setup>
// Side panel "Im Portal suchen lassen": starts the AI browser on a portal (StepStone) or an own address.
import { onMounted, ref } from 'vue';
import { api } from '../../api.js';
import { t } from '../../i18n.js';
import { openPane } from '../../pane.js';
import PaneForm from '../../PaneForm.vue';
import Segmented from '../../Segmented.vue';
import AgentBrowser from '../browser/AgentBrowser.vue';

const emit = defineEmits(['close']);
const f = ref({ what: '', where: '', url: '', via: 'url' });
const stepstone = ref(false); // StepStone is switched on
const error = ref(''), busy = ref(false);
onMounted(async () => {
  const first = (await api('/radar/profiles').catch(() => [])).find((p) => p.active);
  stepstone.value = (await api('/browser/portals').catch(() => [])).some((p) => p.id === 'stepstone' && p.enabled);
  f.value = { what: first?.keywords?.[0] ?? '', where: first?.locations?.[0] ?? '', url: '', via: stepstone.value ? 'stepstone' : 'url' };
});
async function start() {
  error.value = ''; busy.value = true;
  const { what, where, url, via } = f.value;
  try {
    const { id } = await api('/browser/sessions', { method: 'POST', body: { purpose: 'jobs', params: { what, where }, ...(via === 'stepstone' ? { portal: 'stepstone' } : { start_url: url }) } });
    openPane(AgentBrowser, { title: t('agentTitle'), wide: true, sessionId: id });
  } catch (e) {
    error.value = t({ browser_unavailable: 'agentUnavailable', portal_off: 'agentPortalOff', public_url_required: 'agentAddressBad' }[e.message] ?? 'agentFailed');
    busy.value = false;
  }
}
</script>

<template>
  <PaneForm :ok="t('hs_p_start')" :busy="busy" :error="error" @save="start" @close="emit('close')">
    <p class="mut">{{ t('hs_p_sub') }}</p>
    <label>{{ t('hs_p_what') }}</label>
    <input v-model.trim="f.what" required maxlength="100" />
    <label>{{ t('hs_p_where') }}</label>
    <input v-model.trim="f.where" maxlength="100" class="mid" />
    <template v-if="stepstone">
      <label>{{ t('hs_p_via') }}</label>
      <div class="hint">{{ t('hs_p_viaHint') }}</div>
      <Segmented v-model="f.via" :label="t('hs_p_via')" bare :options="[{ value: 'stepstone', label: 'StepStone' }, { value: 'url', label: t('agentOwnUrl') }]" />
    </template>
    <p v-if="f.via === 'stepstone'" class="hint">{{ t('agentFirstPage') }} {{ t('hs_p_rules') }}</p>
    <template v-else>
      <label>{{ t('hs_p_url') }}</label>
      <input v-model.trim="f.url" type="url" required maxlength="2048" placeholder="https://" />
    </template>
  </PaneForm>
</template>

<style scoped>
label { display: block; font-weight: 600; margin: 14px 0 4px; }
p { margin: 0; }
input { width: 100%; max-width: 480px; }
input.mid { max-width: 260px; }
</style>
