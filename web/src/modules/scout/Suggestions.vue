<script setup>
// "N neue Vorschläge vom Firmen-Check": take one over as a target company, or dismiss it.
import { onMounted, ref } from 'vue';
import { api } from '../../api.js';
import { t } from '../../i18n.js';

const emit = defineEmits(['changed']);
const items = ref([]);
const error = ref('');
const busy = ref(false);
// "kept" came from the old Merken button: still undecided, so it waits here too
const load = async () => { items.value = (await Promise.all(['new', 'kept'].map((s) => api(`/scout/suggestions?status=${s}`)))).flat(); };
onMounted(() => load().catch((e) => { error.value = e.text; }));
async function act(item, action) {
  if (busy.value) return;
  busy.value = true; error.value = '';
  try { await action(); await load(); emit('changed'); } catch (e) { error.value = e.text ?? t('radarError'); } finally { busy.value = false; }
}
const take = (item) => act(item, () => api(`/scout/suggestions/${item.id}/take`, { method: 'POST' }));
const dismiss = (item) => act(item, () => api(`/scout/suggestions/${item.id}`, { method: 'PATCH', body: { status: 'dismissed' } }));
const host = (url) => { try { return new URL(url).hostname; } catch { return url; } };
const word = (n) => t(n >= 85 ? 'hs_fit_a' : n >= 70 ? 'hs_fit_b' : n >= 55 ? 'hs_fit_c' : 'hs_fit_d');
</script>

<template>
  <section v-if="items.length || error" class="sec">
    <div class="sech">
      <b>{{ items.length === 1 ? t('hs_o_prop1') : t('hs_o_props').replace('{n}', items.length) }}</b>
      <a class="link" href="#/scoutProfiles">{{ t('hs_o_setup') }}</a>
    </div>
    <p v-if="error" role="alert" class="errm">{{ error }}</p>
    <div class="card list">
      <div v-for="item in items" :key="item.id" class="prow">
        <div class="grow">
          <b>{{ item.name }}</b><span v-if="item.address" class="mut"> · {{ item.address }}</span>
          <span v-if="item.fit !== null" class="fit"><b>{{ item.fit }}</b> {{ word(item.fit) }}</span><br>
          <span class="mut">{{ [item.fit === null && item.reason === 'Bewertung fehlgeschlagen' ? t('scoutRatingFailed') : item.reason, ...item.occasions.map((o) => o.text)].filter(Boolean).join(' · ') }}<template v-if="item.sources.length"> · {{ t('hs_o_src') }}: {{ item.sources.map(host).join(', ') }}</template></span>
        </div>
        <span class="btns">
          <button :disabled="busy" @click="dismiss(item)">{{ t('hs_o_reject') }}</button>
          <button :disabled="busy || !item.name?.trim()" @click="take(item)">{{ t('hs_o_accept') }}</button>
        </span>
      </div>
    </div>
  </section>
</template>

<style scoped>
.sec { margin-bottom: 24px; border-top: 0; padding: 0; }
.sech { display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 8px; }
.list { padding: 0 14px; }
.prow { display: flex; flex-wrap: wrap; gap: 8px 12px; align-items: center; padding: 10px 0; border-top: 1px solid var(--line); }
.prow:first-child { border-top: 0; }
.grow { flex: 1 1 14em; min-width: 0; overflow-wrap: anywhere; }
.fit { margin-left: 8px; font-size: 12.5px; color: var(--ok); }
.btns { display: flex; gap: 6px; }
</style>
