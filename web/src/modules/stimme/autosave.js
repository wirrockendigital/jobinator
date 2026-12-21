// Saving of "Ich": no buttons. Every edit queues a job; it runs 800 ms after the last edit of the same key.
// The page shows `saver`: saved | dirty | saving | error, and which sections are not saved.
import { reactive } from 'vue';
import { t } from '../../i18n.js';

export const saver = reactive({ state: 'saved', reason: '', bad: [], done: 0 }); // done: counts finished saves of data that documents use
const jobs = new Map(); // key → { fn, timer, running, fail, section, docs }

function refresh() {
  const all = [...jobs.values()];
  const failed = all.filter((j) => j.fail);
  saver.state = failed.length ? 'error' : all.some((j) => j.running) ? 'saving' : all.length ? 'dirty' : 'saved';
  saver.reason = failed[0]?.fail ?? '';
  saver.bad = failed.map((j) => j.section);
}

async function run(key) {
  const job = jobs.get(key);
  if (!job) return;
  clearTimeout(job.timer);
  job.timer = 0;
  if (job.running) return (job.timer = setTimeout(() => run(key), 100)); // one request per key at a time, in order
  const mine = job.fn;
  Object.assign(job, { running: true, fail: '' });
  refresh();
  try {
    job.inFlight = Promise.resolve().then(mine);
    await job.inFlight;
    if (job.docs) saver.done++;
    job.running = false;
    if (job.fn === mine && !job.timer) jobs.delete(key); // nothing newer waits
  } catch (e) {
    job.running = false;
    job.fail = e.status === 0 ? t('me_noConnection') : (e.text ?? String(e));
  }
  refresh();
}

/** Queue `fn` (an async save) under `key`; a newer call with the same key replaces it. */
export function autosave(key, fn, { section = '', docs = true, wait = 800 } = {}) {
  const job = jobs.get(key) ?? {};
  jobs.set(key, job);
  clearTimeout(job.timer);
  Object.assign(job, { fn, section, docs, fail: '', timer: setTimeout(() => run(key), wait) });
  refresh();
}

let fresh = 0;
/** The key of one thing for its whole time in a form: a new one gets its own, which stays after it was created, so its saves run in order. */
export const keyFor = (kind, id) => `${kind}-${id ?? `new${++fresh}`}`;

/** A deleted thing must not be saved afterwards. */
export const cancel = (key) => { clearTimeout(jobs.get(key)?.timer); jobs.delete(key); refresh(); };
export const pending = (key) => jobs.has(key);
export async function settle(key) {
  while (pending(key)) {
    const job = jobs.get(key);
    if (job.running) await job.inFlight.catch(() => {});
    else await run(key);
    if (jobs.get(key)?.fail) throw { text: jobs.get(key).fail };
  }
}
export const retry = () => [...jobs.keys()].filter((k) => jobs.get(k).fail).forEach(run);
export const flush = () => [...jobs.keys()].filter((k) => jobs.get(k).timer).forEach(run);

/** A field the person typed into that cannot be saved yet (shown with its error). */
export const invalid = () => Boolean(document.querySelector('[aria-invalid="true"]'));

/** For guard.js: waiting saves start at once; a failed save or a field that cannot be saved asks the person. */
export function leave() {
  flush();
  if (saver.state !== 'error' && !invalid()) return true;
  if (!confirm(t('leaveUnsaved'))) return false;
  jobs.clear();
  refresh();
  return true;
}
