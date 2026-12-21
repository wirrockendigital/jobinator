import { test } from 'node:test';
import assert from 'node:assert/strict';
import { signedIn } from './helpers.js';
import { profileForAi, checkText, takeOver, addLearn } from '../server/modules/stimme/index.js';
import { createStore, openDb } from '../server/db.js';

const API = '/api/v1/stimme';
const storeOf = (t, dataDir) => {
  const db = openDb(dataDir);
  t.after(() => db.close());
  return createStore(db);
};

test('takeover of the old fields: style, taboo, cv_facts, roles; a second run changes nothing', async (t) => {
  const { call, dataDir } = await signedIn(t);
  const store = storeOf(t, dataDir);
  await call('POST', `${API}/stations`, { kind: 'job', start: '2015-01', end: '2018-12', company: 'Alt GmbH' });
  const newest = (await call('POST', `${API}/stations`, { kind: 'job', start: '2019-01', company: 'Muster Logistik GmbH', description: 'Abläufe im Lager.' })).body;
  store.insert('radar_profiles', { name: 'Prozesse', message: 'schon da', active: 1 });
  store.insert('stimme_profile', { name: 'Erika Beispiel', style: 'klar und freundlich', taboo: 'Synergien, hochmotiviert\n Teamplayer ,',
    cv_facts: '- Staplerschein', roles: JSON.stringify([{ name: 'Prozesse', focus: 'Abläufe' }, { name: 'Einkauf', focus: 'Lieferanten bündeln' }]) });

  takeOver(store);
  const p = (await call('GET', `${API}/profile`)).body;
  assert.equal(p.voice.tone_line, 'klar und freundlich');
  assert.deepEqual(p.voice.never, ['Synergien', 'hochmotiviert', 'Teamplayer']);
  assert.deepEqual([p.voice.tone, p.voice.length, p.voice.rules.evidence, p.voice.structure.length], ['ausgewogen', 'mittel', true, 5]);
  assert.deepEqual([p.cv_facts, p.roles], ['', []]);
  assert.equal(store.get('stimme_stations', newest.id).description, 'Abläufe im Lager.\n\nAus „Lebenslauf in Stichpunkten“: - Staplerschein');
  const profiles = store.list('radar_profiles').map((x) => [x.name, x.message]);
  assert.deepEqual(profiles, [['Prozesse', 'schon da'], ['Prozesse (2)', 'Abläufe'], ['Einkauf', 'Lieferanten bündeln']]);

  const count = () => store.list('stimme_profile').concat(store.list('stimme_stations'), store.list('radar_profiles')).map((r) => r.updated_at).join();
  const before = count();
  takeOver(store);
  assert.equal(count(), before, 'second run changes nothing');
});

test('cv_facts stay without a station and are still given to the AI', async (t) => {
  const { dataDir } = await signedIn(t);
  const store = storeOf(t, dataDir);
  store.insert('stimme_profile', { name: 'Erika Beispiel', cv_facts: 'Staplerschein' });
  takeOver(store);
  assert.equal(store.list('stimme_profile')[0].cv_facts, 'Staplerschein');
  assert.match(profileForAi(store), /Further CV facts\nStaplerschein/);
});

test('profileForAi: two blocks, only what is filled; usp private keeps both usp and usp_doc out', async (t) => {
  const { call, dataDir } = await signedIn(t);
  const store = storeOf(t, dataDir);
  const voice = { tone_line: 'Persönlich und klar.', tone: 'persoenlich', rules: { conditional: false }, prefer: [{ yes: 'verantwortet', no: 'zuständig gewesen' }],
    never: ['Hiermit bewerbe ich mich'], opening: 'als ich die Aufgaben gelesen habe, war mir klar: Da bewerbe ich mich.', closing: 'Über ein Gespräch würde ich mich freuen.', salutation_named: 'Guten Tag Frau Muster,' };
  const put = await call('PUT', `${API}/profile`, { name: 'Erika Beispiel', usp: 'Ich baue Abläufe, die man gern benutzt.', salutation: 'Guten Tag,', signoff: 'Freundliche Grüße',
    usp_doc: { perspectives: ['Kundendienst von innen'], principles: ['Erst zuhören, dann bauen.'], short: 'Vom Kunden her gedacht.' }, voice });
  assert.equal(put.status, 200);
  assert.deepEqual(put.body.voice.rules, { evidence: true, no_retell: true, true_only: true, conditional: false });
  assert.deepEqual((await call('PUT', `${API}/profile`, { voice: { length: 'knapp' } })).body.voice, { ...put.body.voice, length: 'knapp' }, 'a part keeps the rest');
  await call('PUT', `${API}/profile`, { voice: { length: 'mittel' } });
  const text = profileForAi(store);
  assert.match(text, /## What makes this person stand out\nCore statement: Ich baue Abläufe[^\n]*\nPerspectives[^\n]*\n- Kundendienst von innen\nPrinciples:\n- Erst zuhören, dann bauen\.\nIn one sentence: Vom Kunden her gedacht\./);
  assert.doesNotMatch(text, /Questions they ask|Summary:/);
  for (const part of ['## Writing voice (binding rules)', 'Tone and attitude: Persönlich und klar.', 'Tone: personal. Length: medium.', 'Evidence first',
    'write "verantwortet", not "zuständig gewesen"', '- Hiermit bewerbe ich mich', 'do not copy it word for word', '- Warum genau diese Stelle',
    'never write it yourself): "Über ein Gespräch würde ich mich freuen."', 'Salutation without a name: Guten Tag,', 'Salutation with a name (pattern): Guten Tag Frau Muster,', 'Sign-off: Freundliche Grüße']) {
    assert.ok(text.includes(part), part);
  }
  assert.doesNotMatch(text, /conditional/);

  await call('PUT', `${API}/profile`, { visibility: { usp: 'private' } });
  assert.doesNotMatch(profileForAi(store), /Ich baue Abläufe|Kundendienst von innen|stand out/);
});

test('checkText: never-phrases in any case, "…" as a start, closing only for a cover letter', async (t) => {
  const { call, dataDir } = await signedIn(t);
  const store = storeOf(t, dataDir);
  await call('PUT', `${API}/profile`, { voice: { never: ['spannend', 'Mit großem Interesse habe ich …'], closing: 'Über ein Gespräch würde ich mich freuen.' } });
  const text = 'mit großem Interesse habe ich gelesen. Eine spannende Aufgabe.';
  assert.deepEqual(checkText(store, text), { rules: 2, problems: [{ rule: 'never', found: 'Mit großem Interesse habe ich …' }] }, '"spannende" is not "spannend"');
  assert.deepEqual(checkText(store, 'Das ist SPANNEND.', { cover: true }), { rules: 3, problems: [{ rule: 'never', found: 'spannend' }, { rule: 'closing', found: 'Das ist SPANNEND.' }] });
  const res = await call('POST', `${API}/check`, { text: 'Klar.\nÜber ein Gespräch würde ich mich freuen.\n', cover: true });
  assert.deepEqual(res.body, { rules: 3, problems: [] });
});

test('own texts, versions and learned rules', async (t) => {
  const { call, app, cookies, dataDir } = await signedIn(t);
  const store = storeOf(t, dataDir);
  const made = await call('POST', `${API}/texts`, { title: 'Mail an eine Kundin', text: 'Guten Tag,\nanbei die Unterlagen.' });
  assert.equal(made.status, 201);
  assert.deepEqual([made.body.source, made.body.words, 'text' in made.body], ['pasted', 5, false]);
  const odd = await app.inject({ method: 'POST', url: `${API}/texts/file?title=x`, payload: Buffer.from('%PDX-'), headers: { 'content-type': 'application/pdf' }, cookies });
  assert.equal(odd.statusCode, 415);
  assert.equal((await call('GET', `${API}/texts`)).body.length, 1);
  assert.equal((await call('DELETE', `${API}/texts/${made.body.id}`)).status, 204);
  await call('POST', `${API}/texts`, { title: 'Privat', text: 'Geheimwort Zebrafink' });
  await call('PUT', `${API}/profile`, { name: 'Erika Beispiel' });
  assert.doesNotMatch(profileForAi(store), /Zebrafink/, 'own texts never go to the AI as content');

  await call('PUT', `${API}/profile`, { usp: 'Kernsatz eins' });
  assert.equal((await call('POST', `${API}/versions`, { kind: 'usp', changes: ['Kernsatz geschrieben'] })).body.number, 1);
  await call('PUT', `${API}/profile`, { usp: 'Kernsatz zwei' });
  const v2 = (await call('POST', `${API}/versions`, { kind: 'usp', changes: ['Kernsatz geschärft'] })).body;
  assert.deepEqual([v2.number, v2.changes, 'snapshot' in v2], [2, ['Kernsatz geschärft'], false]);
  assert.equal(JSON.parse(store.get('stimme_versions', v2.id).snapshot).usp, 'Kernsatz zwei');
  assert.deepEqual((await call('GET', `${API}/versions?kind=usp`)).body.map((x) => x.number), [2, 1]);

  const never = addLearn(store, { kind: 'never', yes: 'spannend', source: 'in 2 Anschreiben gestrichen' });
  const prefer = addLearn(store, { kind: 'prefer', yes: 'Mein Wissen habe ich mir selbst erarbeitet', no: 'Als Autodidakt', source: 'Anschreiben an Muster Logistik GmbH' });
  const here = addLearn(store, { kind: 'never', yes: 'toll' });
  assert.equal((await call('GET', `${API}/learn?status=open`)).body.length, 3);
  assert.equal((await call('POST', `${API}/learn/${never.id}/resolve`, { as: 'rule' })).body.status, 'rule');
  assert.equal((await call('POST', `${API}/learn/${never.id}/resolve`, { as: 'rule' })).status, 409);
  await call('POST', `${API}/learn/${prefer.id}/resolve`, { as: 'rule' });
  await call('POST', `${API}/learn/${here.id}/resolve`, { as: 'here' });
  const again = addLearn(store, { kind: 'never', yes: 'Spannend' });
  await call('POST', `${API}/learn/${again.id}/resolve`, { as: 'rule' });
  const { voice } = (await call('GET', `${API}/profile`)).body;
  assert.deepEqual(voice.never, ['spannend'], 'no duplicates, "here" stays out');
  assert.deepEqual(voice.prefer, [{ yes: 'Mein Wissen habe ich mir selbst erarbeitet', no: 'Als Autodidakt', note: 'Anschreiben an Muster Logistik GmbH' }]);
  const versions = (await call('GET', `${API}/versions?kind=voice`)).body;
  assert.deepEqual(versions.map((x) => x.changes[0]), ['Lieber „Mein Wissen habe ich mir selbst erarbeitet“ statt „Als Autodidakt“', '„spannend“ auf die Liste „Nie so“']);
  assert.deepEqual((await call('GET', `${API}/learn?status=open`)).body, []);
});


test('takeover keeps private legacy facts private', async (t) => {
  const { dataDir } = await signedIn(t);
  const store = storeOf(t, dataDir);
  store.insert('stimme_profile', { name: 'Erika Beispiel', cv_facts: 'Vertraulicher Lebenslauf', style: 'Geheimer Ton', taboo: 'Geheimes Wort',
    roles: JSON.stringify([{ name: 'Geheime Rolle', focus: 'Geheimer Fokus' }]), visibility: JSON.stringify({ cv_facts: 'private', style: 'private', taboo: 'private', roles: 'private' }) });
  store.insert('stimme_stations', { kind: 'job', role: 'Sachbearbeitung' });
  takeOver(store);
  assert.equal(store.list('stimme_profile')[0].cv_facts, 'Vertraulicher Lebenslauf');
  assert.doesNotMatch(profileForAi(store), /Vertraulicher Lebenslauf|Geheimer Ton|Geheimes Wort/);
  assert.deepEqual(store.list('radar_profiles'), []);
});

test('only sessions can submit own texts for analysis and resolve learned rules', async (t) => {
  const { call, dataDir } = await signedIn(t);
  const rule = addLearn(storeOf(t, dataDir), { kind: 'never', yes: 'Top Leistung' });
  const { key } = (await call('POST', '/api/v1/keys', { name: 'Fiktiver Agent' })).body;
  const headers = { authorization: `Bearer ${key}` };
  assert.equal((await call('GET', `${API}/profile`, undefined, headers)).status, 200);
  assert.equal((await call('POST', `${API}/texts`, { title: 'Brief', text: 'Beste Grüße.' }, headers)).status, 403);
  assert.equal((await call('GET', `${API}/texts`, undefined, headers)).status, 403);
  assert.equal((await call('POST', `${API}/assist/style`, undefined, headers)).status, 403);
  assert.equal((await call('POST', `${API}/learn/${rule.id}/resolve`, { as: 'rule' }, headers)).status, 403);
  assert.deepEqual((await call('GET', `${API}/profile`)).body.voice.never, []);
});
