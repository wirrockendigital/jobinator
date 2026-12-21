import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// web/src/modules/browser/job.js runs in the browser: here reactive() gives the plain object and api() is the fake server below.
const fake = (code) => ({ url: 'data:text/javascript,' + encodeURIComponent(code), shortCircuit: true });
registerHooks({ resolve(specifier, context, next) {
  if (specifier === 'vue') return fake('export const reactive = (o) => o;');
  if (specifier === '../../api.js' && context.parentURL?.endsWith('/browser/job.js')) return fake('export const api = (...a) => globalThis.fakeApi(...a);');
  return next(specifier, context);
} });
const saved = new Map();
Object.assign(globalThis, {
  localStorage: { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, String(v)), removeItem: (k) => saved.delete(k) },
  matchMedia: () => ({ matches: false }), location: { hash: '' },
});
let calls, answers; // answers: 'METHOD /path' → the answer, or a function of the body giving it (or a Promise of it)
globalThis.fakeApi = async (path, { method = 'GET', body } = {}) => {
  calls.push(`${method} ${path}`);
  const answer = answers[`${method} ${path.split('?')[0]}`];
  return typeof answer === 'function' ? answer(body) : answer;
};
const { job, leave, pageSeq, show, check, noteChanged, applyNow, take } = await import('../web/src/modules/browser/job.js');

const later = () => { let release; const promise = new Promise((r) => { release = r; }); return { promise, release }; };
const page = (n) => ({ url: `https://jobs.example.org/stelle/${n}`, title: `Stelle ${n}`, company_name: 'Beispiel GmbH', found: true });
const look = (find = null) => ({ find, application: null, company: null, duplicates: [] });
function reset() {
  calls = [];
  answers = { 'GET /radar/lookup': look(), 'GET /radar/profiles': [] };
  saved.clear();
  leave('');
}

test('a late answer for the page before fills neither the page, its lookup nor its fit', async () => {
  reset();
  // the server browser's page answer for A comes after B is open
  leave(page('A').url);
  const atA = pageSeq();
  leave(page('B').url);
  await show(page('A'), atA);
  assert.deepEqual([job.url, job.page, job.look], [page('B').url, null, null]);
  // lookup for B still running when C opens
  const slow = later();
  answers['GET /radar/lookup'] = () => slow.promise;
  const showing = show(page('B'), pageSeq());
  leave(page('C').url);
  slow.release(look({ id: 'f-b', note: 'Notiz zu B' }));
  await showing;
  assert.deepEqual([job.page, job.look, job.note], [null, null, '']);
  // a fit for B that comes after C is open
  answers['GET /radar/lookup'] = look();
  await show(page('B'), pageSeq());
  assert.equal(job.page.url, page('B').url);
  const assess = later();
  answers['POST /radar/assess'] = () => assess.promise;
  const checking = check();
  leave(page('C').url);
  assess.release({ score: 80, score_reason: 'Passt' });
  await checking;
  assert.equal(job.fit, null);
});

test('"Bewerben" right after typing sends the note first, then takes the find', async () => {
  reset();
  answers['GET /radar/lookup'] = look({ id: 'f1', note: '' });
  answers['PATCH /radar/finds/f1'] = {};
  answers['POST /radar/finds/f1/take'] = { application_id: 'a1' };
  await show(page('A'), pageSeq());
  job.note = 'Frau Beispiel anrufen';
  noteChanged();
  calls = [];
  await applyNow();
  assert.deepEqual(calls, ['PATCH /radar/finds/f1', 'POST /radar/finds/f1/take']);
  assert.equal(location.hash, '#/application/a1/uebersicht');
  await new Promise((r) => setTimeout(r, 900)); // the 800 ms timer is off: nothing sent twice
  assert.equal(calls.length, 2);
});

test('a note draft stays with its page: kept when another opens, removed only for the page taken', async () => {
  reset();
  await show(page('A'), pageSeq());
  job.note = 'Entwurf zu A';
  noteChanged();
  leave(page('B').url);
  await show(page('B'), pageSeq());
  assert.equal(job.note, '');
  job.note = 'Entwurf zu B';
  noteChanged();
  leave(page('A').url);
  await show(page('A'), pageSeq());
  assert.equal(job.note, 'Entwurf zu A');
  // "Bewerben" on A; B opens before the server answers
  const made = later();
  answers['POST /radar/finds'] = () => made.promise;
  answers['POST /radar/finds/f-a/take'] = { application_id: 'a-a' };
  const applying = applyNow();
  leave(page('B').url);
  made.release({ id: 'f-a' });
  await applying;
  await show(page('B'), pageSeq());
  assert.equal(job.note, 'Entwurf zu B');
  assert.deepEqual([...saved.keys()].filter((k) => k.startsWith('jb.note.')), [`jb.note.${page('B').url}`]);
});

test('a note typed just before another page opens still goes out', async () => {
  reset();
  answers['GET /radar/lookup'] = look({ id: 'f1', note: '' });
  await show(page('A'), pageSeq());
  job.note = 'Notiz zu A';
  noteChanged();
  leave(page('B').url);
  answers['GET /radar/lookup'] = look({ id: 'f2', note: '' });
  await show(page('B'), pageSeq());
  job.note = 'Notiz zu B';
  noteChanged();
  calls = [];
  await new Promise((r) => setTimeout(r, 900));
  assert.deepEqual(calls.sort(), ['PATCH /radar/finds/f1', 'PATCH /radar/finds/f2']);
});

test('a note of another page that cannot be saved does not stop "Bewerben" here', async () => {
  reset();
  answers['GET /radar/lookup'] = look({ id: 'f-weg', note: '' });
  answers['PATCH /radar/finds/f-weg'] = () => Promise.reject(Object.assign(new Error('not found'), { text: 'Nicht gefunden' }));
  await show(page('A'), pageSeq());
  job.note = 'Notiz zu A';
  noteChanged();
  leave(page('B').url);
  answers['GET /radar/lookup'] = look({ id: 'f2', note: '' });
  answers['POST /radar/finds/f2/take'] = { application_id: 'a2' };
  await show(page('B'), pageSeq());
  calls = [];
  await applyNow();
  assert.deepEqual([calls, location.hash], [['POST /radar/finds/f2/take'], '#/application/a2/uebersicht']);
  await new Promise((r) => setTimeout(r, 900)); // A's note is still tried by its own timer
  assert.ok(calls.includes('PATCH /radar/finds/f-weg'));
});

test('"Übernehmen" still running when another page opens: no error on the new page', async () => {
  reset();
  await show(page('A'), pageSeq());
  const made = later();
  answers['POST /radar/finds'] = () => made.promise;
  const taking = take();
  leave(page('B').url);
  made.release({ id: 'f-a' });
  await taking;
  assert.deepEqual([job.error, job.page], ['', null]);
});
