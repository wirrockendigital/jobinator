// How Word files are edited on this installation (GET /api/v1/editor), shared by OpenDoc, the settings page and the editor.
import { ref } from 'vue';
import { api } from './api.js';

export const editor = ref(null);
export const loadEditor = () => api('/editor').then((x) => (editor.value = x));

/** The Mac app in use: the chosen one if it is still there, else the first one found. */
export const appOf = (e) => (e.apps.includes(e.app) ? e.app : e.apps[0]);

/** Whether a way works here now: WordCraft loaded, a Mac app found (Mac app only); downloading always. */
export const ready = (e, way) => ({ wordcraft: e.wordcraft.installed, app: e.desktop && !!appOf(e), download: true })[way];

/** The default way if it works, else null (then the setup dialog asks). */
export const defaultWay = (e) => (e?.default && ready(e, e.default) ? e.default : null);

export const href = (fileId, way) => `#/studio/edit/${fileId}${way === 'wordcraft' ? '' : `/${way}`}`;

/** Downloads WordCraft (version: an update) and waits until it is checked and in place. True when it worked. */
export async function installWordcraft(version) {
  await api('/editor/wordcraft', { method: 'POST', body: version ? { version } : {} });
  do {
    await new Promise((resolve) => setTimeout(resolve, 500));
    await loadEditor();
  } while (editor.value.wordcraft.job && !editor.value.wordcraft.job.error);
  return !editor.value.wordcraft.job;
}
