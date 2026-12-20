import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import http from 'node:http';
import { signedIn } from './helpers.js';
import { createSessions } from '../server/modules/browser/agent.js';
import { publicUrl } from '../server/modules/browser/playwright.js';
import { createBrowserProxy, publicHost } from '../server/modules/browser/proxy.js';
import { portalOpen, RECIPES, aiAllows } from '../server/portals.js';
import { robotsAllows } from '../server/robots.js';
import { readFileSync } from 'node:fs';

// A fake store: only the settings the sessions read.
const fakeStore = (settings = {}) => ({ list: (table, { key }) => (settings[key] === undefined ? [] : [{ key, value: settings[key] }]) });
const noRobots = async () => ({ status: 404, text: () => '' });
const input = (id, label, extra = {}) => ({ id, kind: 'input', type: 'text', autocomplete: '', name: '', label, ...extra });
const link = (id, label, go) => ({ id, kind: 'a', type: '', autocomplete: '', name: '', label, href: go, go });

// A stand-in for the browser container: pages by address, every navigation passes the guard like the route handler does.
function stubBrowser(pages) {
  const calls = [], made = [];
  return { calls, made, async session(hooks) {
    let at = null, closed = false;
    const page = () => pages[at] ?? { title: '', text: '', elements: [] };
    const go = async (url) => { calls.push(['goto', url]); if (await hooks.guard(url)) { at = url; if (pages[url]?.captcha) hooks.blocked(); } };
    const driver = { hooks, closed: () => closed, goto: go,
      state: async () => ({ url: at ?? 'about:blank', ...page() }),
      where: async () => ({ url: at ?? 'about:blank', title: page().title }),
      click: async (id) => { calls.push(['click', id]); const e = page().elements.find((x) => x.id === id); if (e?.go) await go(e.go); },
      type: async (id, text, enter) => { calls.push(['type', id, text, enter]); },
      clickAt: async (x, y) => { calls.push(['clickAt', x, y]); }, typeText: async (text) => { calls.push(['typeText', text]); },
      key: async (key) => { calls.push(['key', key]); }, scroll: async (dy) => { calls.push(['scroll', dy]); }, back: async () => { calls.push(['back']); },
      frame: async () => Buffer.from('jpg'),
      snapshot: async () => ({ url: at, title: page().title, text: page().text, png: Buffer.from('png'), jobPostings: [] }),
      close: async () => { closed = true; } };
    made.push(driver);
    return driver;
  } };
}
const scripted = (...answers) => { const prompts = []; return { prompts, async complete(request) { prompts.push(request); const next = answers.shift(); return typeof next === 'function' ? next() : JSON.stringify(next); } }; };
const settled = async (s, ...modes) => { for (let i = 0; i < 400 && !modes.includes(s.mode); i++) await new Promise((r) => setTimeout(r, 5)); return s.mode; };
const setup = (pages, answers, { settings, fetch = noRobots } = {}) => {
  const browser = stubBrowser(pages), ai = scripted(...answers), sleeps = [];
  const sessions = createSessions({ store: fakeStore(settings), ai, fetch }, browser, { sleep: async (ms) => { sleeps.push(ms); }, random: () => 0.5 });
  return { browser, ai, sleeps, sessions };
};
const A = 'https://8.8.8.8/start', B = 'https://8.8.4.4/job';
const pages = () => ({
  [A]: { title: 'Start', text: 'Stellen', elements: [input(1, 'Suche'), link(2, 'Entwickler Solar', B), { ...link(3, 'Jetzt bewerben', B), }, input(4, 'Passwort', { type: 'password' }), input(5, 'Mail', { type: 'email' })] },
  [B]: { title: 'Entwickler', text: 'Anzeige', elements: [] },
});

test('the loop types, clicks, marks finds and finishes; delays apply from the second page on', async () => {
  const { sessions, browser, sleeps } = setup(pages(), [
    { action: 'type', id: 1, text: 'x'.repeat(150), enter: true, why: 'suche' }, { action: 'click', id: 2 }, { action: 'found', note: 'passt' },
    { action: 'found', note: 'doppelt' }, { action: 'scroll', dy: 99999 }, { action: 'done', summary: 'fertig' }]);
  const s = await sessions.start('Task', A);
  assert.equal(await settled(s, 'done', 'error', 'waiting'), 'done');
  assert.equal(s.message, 'fertig');
  assert.deepEqual(browser.calls.filter((c) => c[0] !== 'goto' || c[1] !== A), [['type', 1, 'x'.repeat(100), true], ['click', 2], ['goto', B], ['scroll', 2000]]);
  assert.deepEqual(s.found, [{ url: B, title: 'Entwickler', note: 'passt' }]);
  assert.deepEqual(sleeps, [3000]);
  assert.equal((await sessions.view(s)).log.at(-1).who, 'agent');
});

test('hard rules: no password, mail or apply, no private address, no unknown control', async () => {
  const { sessions, browser, ai } = setup(pages(), [
    { action: 'type', id: 4, text: 'geheim' }, { action: 'type', id: 5, text: 'a@example.org' }, { action: 'type', id: 99, text: 'x' },
    { action: 'goto', url: 'http://127.0.0.1/admin' }, { action: 'goto', url: 'file:///etc/passwd' }, { action: 'click', id: 3 }]);
  const s = await sessions.start('Task', A);
  assert.equal(await settled(s, 'done', 'error', 'waiting'), 'waiting');
  assert.match(s.message, /bewerben/);
  assert.deepEqual(browser.calls, [['goto', A]]);
  assert.match(ai.prompts.at(-1).prompt, /not an allowed address/);
  assert.match(ai.prompts[1].prompt, /must not be typed into/);
});

test('hard rules: send, subscribe and free-text boxes are the person\'s; Enter only in searches', async () => {
  const form = { title: 'F', text: '', elements: [
    { id: 1, kind: 'button', type: '', autocomplete: '', name: '', label: 'Nachricht absenden' }, { id: 2, kind: 'button', type: '', autocomplete: '', name: '', label: 'Subscribe' },
    { id: 3, kind: 'button', type: '', autocomplete: '', name: '', label: 'Zum Newsletter' }, { id: 4, kind: 'textarea', type: '', autocomplete: '', name: '', label: 'Nachricht' },
    input(5, 'Suche', { textarea: true }), input(6, 'Suche', { type: 'search', textarea: true }), input(7, 'Ort') ] };
  const { sessions, browser, ai } = setup({ [A]: form }, [
    { action: 'click', id: 1 }, { action: 'type', id: 4, text: 'x' }, { action: 'type', id: 5, text: 'a', enter: true },
    { action: 'type', id: 6, text: 'b', enter: true }, { action: 'type', id: 7, text: 'c', enter: true }, { action: 'done' }]);
  const s = await sessions.start('Task', A);
  assert.equal(await settled(s, 'done', 'error', 'waiting'), 'waiting'); // the first click is refused
  assert.match(s.message, /absenden/);
  for (const label of ['Subscribe', 'Zum Newsletter']) assert.match(label, /\bsubscri|newsletter/i);
  const again = setup({ [A]: form }, [{ action: 'click', id: 2 }]), s2 = await again.sessions.start('T', A);
  assert.equal(await settled(s2, 'waiting', 'done'), 'waiting');
  const third = setup({ [A]: form }, [{ action: 'click', id: 3 }]), s3 = await third.sessions.start('T', A);
  assert.equal(await settled(s3, 'waiting', 'done'), 'waiting');
  const typing = setup({ [A]: form }, [{ action: 'type', id: 4, text: 'x' }, { action: 'type', id: 5, text: 'a', enter: true },
    { action: 'type', id: 6, text: 'b', enter: true }, { action: 'type', id: 7, text: 'c', enter: true }, { action: 'done' }]);
  const s4 = await typing.sessions.start('T', A);
  assert.equal(await settled(s4, 'done', 'error', 'waiting'), 'done');
  assert.deepEqual(typing.browser.calls.filter((c) => c[0] === 'type'), [['type', 5, 'a', false], ['type', 6, 'b', true], ['type', 7, 'c', true]]);
});

test('a redirect to a forbidden page stops the AI; scripted portal searches count per hour', async () => {
  const fetch = async () => ({ status: 200, text: () => 'User-agent: *\nDisallow: /private' });
  const { sessions, browser } = setup({}, [() => new Promise(() => {})], { fetch, settings: { 'portal.handelsregister': '1' } });
  const s = await sessions.start('Task', 'https://8.8.8.8/');
  const { guard, count } = browser.made[0].hooks;
  assert.equal(await guard('https://8.8.8.8/private/x', true), false);
  assert.equal(s.mode, 'waiting');
  assert.match(s.message, /Weiterleitung/);
  for (let i = 0; i < 50; i++) assert.equal(await count('https://www.handelsregister.de/ajax'), true);
  assert.equal(await count('https://www.handelsregister.de/ajax'), false);
  assert.equal(await count('https://8.8.8.8/other'), true);
});

test('robots.txt forbids the AI, not the person; the AI learns why', async () => {
  const secret = 'https://8.8.8.8/private/job';
  const fetch = async () => ({ status: 200, text: () => 'User-agent: *\nDisallow: /private' });
  const { sessions, browser, ai } = setup(pages(), [{ action: 'goto', url: secret }, { action: 'done', summary: 'x' }], { fetch });
  const s = await sessions.start('Task', A);
  assert.equal(await settled(s, 'done', 'error'), 'done');
  assert.equal((await sessions.view(s)).url, A); // the page did not change
  assert.match(ai.prompts[1].prompt, /forbidden by robots\.txt/);
  await sessions.input(s, { type: 'click', x: 1, y: 1 });
  assert.equal(await browser.made[0].hooks.guard(secret), true); // a human steers: no robots check
});

test('a portal is limited per hour, the person\'s loads count too', async () => {
  const { sessions, browser } = setup({}, [() => new Promise(() => {})], { settings: { 'portal.handelsregister': '1' } });
  const s = await sessions.start('Task', 'https://8.8.8.8/');
  const { guard } = browser.made[0].hooks;
  for (let i = 0; i < 50; i++) assert.equal(await guard('https://www.handelsregister.de/x'), true);
  assert.equal(await guard('https://www.handelsregister.de/x'), false);
  assert.equal(s.mode, 'waiting');
  assert.match(s.message, /Handelsregister/);
});

test('captcha, block and 30 steps hand the page back to the person', async () => {
  const page = { title: 'x', text: 'Please verify: unusual traffic', elements: [] };
  let { sessions } = setup({ [A]: page }, [{ action: 'done' }]);
  let s = await sessions.start('Task', A);
  assert.equal(await settled(s, 'waiting', 'done'), 'waiting');
  assert.match(s.message, /Captcha oder Sperre/);
  ({ sessions } = setup({ [A]: { title: 'x', text: '', elements: [], captcha: true } }, [() => new Promise(() => {})]));
  s = await sessions.start('Task', A);
  assert.equal(await settled(s, 'waiting'), 'waiting');
  assert.match(s.message, /Captcha/);
  ({ sessions } = setup({ [A]: { title: 'x', text: '', elements: [] } }, Array(40).fill({ action: 'scroll', dy: 10 })));
  s = await sessions.start('Task', A);
  assert.equal(await settled(s, 'waiting', 'done'), 'waiting');
  assert.match(s.message, /Pause/);
});

test('the person steering stops the AI; handing back with a hint continues', async () => {
  let release;
  const slow = () => new Promise((resolve) => { release = () => resolve(JSON.stringify({ action: 'click', id: 2 })); });
  const { sessions, browser, ai } = setup(pages(), [slow, { action: 'done', summary: 'ok' }]);
  const s = await sessions.start('Task', A);
  while (!release) await new Promise((r) => setTimeout(r, 5));
  await sessions.input(s, { type: 'type', text: 'x' });
  assert.equal(s.mode, 'human');
  release();
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(browser.calls.some((c) => c[0] === 'click'), false); // the step in flight was dropped
  sessions.handBack(s, 'nur Berlin');
  assert.equal(await settled(s, 'done', 'error'), 'done');
  assert.match(ai.prompts.at(-1).system, /nur Berlin/);
});

test('an unusable AI answer is asked for twice, then waits; an AI error shows as error', async () => {
  let { sessions, ai } = setup(pages(), ['kein json', 'noch nicht', { action: 'done' }]);
  let s = await sessions.start('Task', A);
  assert.equal(await settled(s, 'waiting', 'done'), 'waiting');
  assert.equal(ai.prompts.length, 2);
  ({ sessions } = setup(pages(), ['kein json', { action: 'done', summary: 'ok' }]));
  s = await sessions.start('Task', A);
  assert.equal(await settled(s, 'waiting', 'done'), 'done');
  ({ sessions } = setup(pages(), [() => { throw new Error('keine KI'); }]));
  s = await sessions.start('Task', A);
  assert.equal(await settled(s, 'error'), 'error');
  assert.match(s.message, /keine KI/);
});

test('portals are closed until switched on; LinkedIn stays closed', async () => {
  const off = portalOpen(fakeStore()), on = portalOpen(fakeStore({ 'portal.kununu': '1', 'portal.stepstone': '1' }));
  assert.equal(publicHost('www.kununu.com', off), undefined);
  assert.equal(publicHost('www.kununu.com', on), 'www.kununu.com');
  assert.equal(publicHost('www.stepstone.de', on), 'www.stepstone.de');
  assert.equal(publicHost('www.stepstone.com', on), undefined);
  assert.equal(publicHost('www.handelsregister.de', on), undefined); // its own switch
  assert.equal(publicHost('www.linkedin.com', () => true), undefined);
  assert.equal(await publicUrl('https://www.kununu.com/de', async () => [{ address: '8.8.8.8' }], off), false);
  assert.equal(await publicUrl('https://www.kununu.com/de', async () => [{ address: '8.8.8.8' }], on), true);
  assert.equal(await publicUrl('https://www.kununu.com/de', async () => [{ address: '127.0.0.1' }], on), false);
  const proxy = createBrowserProxy(off);
  await once(proxy.listen(0, '127.0.0.1'), 'listening');
  const status = await new Promise((resolve, reject) => {
    const request = http.request({ hostname: '127.0.0.1', port: proxy.address().port, method: 'CONNECT', path: 'www.kununu.com:443', agent: false });
    request.on('connect', (response, socket) => { socket.destroy(); resolve(response.statusCode); });
    request.on('error', reject);
    request.end();
  });
  await new Promise((resolve) => proxy.close(resolve));
  assert.equal(status, 403);
});

test('the routes: only a person, one session, frame, take as a find, portals switch', async (t) => {
  const browser = stubBrowser({ [A]: { title: 'Entwickler Solar', text: 'Anzeige', elements: [] } });
  const ai = { async complete({ system }) { if (!/web browser/.test(system)) throw new Error('not for this test'); return JSON.stringify({ action: 'found', note: 'ok' }); } };
  const { call, app, cookies } = await signedIn(t, { browser, ai, fetch: noRobots });
  const start = (extra) => call('POST', '/api/v1/browser/sessions', { purpose: 'jobs', params: { what: 'Solar', where: 'Bonn' }, start_url: A, ...extra });
  const key = (await call('POST', '/api/v1/keys', { name: 'Test' })).body.key;
  const bearer = { authorization: `Bearer ${key}` };
  const first = await start();
  assert.equal(first.status, 200);
  const id = first.body.id, base = `/api/v1/browser/sessions/${id}`;
  for (const [method, path, body] of [['POST', '', { purpose: 'jobs', params: { what: 'x' }, start_url: A }], ['GET', `${base}`], ['GET', `${base}/frame`], ['POST', `${base}/input`, { type: 'back' }],
    ['POST', `${base}/agent`, {}], ['POST', `${base}/take`, {}], ['DELETE', `${base}`], ['PUT', '/portals/kununu', { enabled: true }]]) {
    assert.equal((await call(method, path.startsWith('/') && !path.startsWith('/api') ? `/api/v1/browser${path}` : path || '/api/v1/browser/sessions', body, bearer)).status, 403, `${method} ${path}`);
  }
  assert.equal((await start({ start_url: undefined })).status, 400);
  assert.equal((await start({ start_url: 'http://127.0.0.1/' })).status, 400);
  assert.equal((await start({ start_url: 'https://www.stepstone.de/jobs' })).body.error, 'portal_off');
  assert.equal(browser.made.length, 1);
  const frame = await app.inject({ url: `${base}/frame`, cookies });
  assert.equal(frame.statusCode, 200);
  assert.equal(frame.headers['content-type'], 'image/jpeg');
  assert.equal(frame.headers['cache-control'], 'no-store');
  assert.equal(frame.body, 'jpg');
  for (let i = 0; i < 100 && !(await call('GET', base)).body.found.length; i++) await new Promise((r) => setTimeout(r, 10));
  const view = await call('GET', base);
  assert.deepEqual(view.body.found, [{ url: A, title: 'Entwickler Solar', note: 'ok' }]);
  assert.equal((await call('POST', `${base}/input`, { type: 'key', key: 'F12' })).status, 400);
  assert.equal((await call('POST', `${base}/input`, { type: 'click', x: 10, y: 20 })).status, 200);
  assert.equal((await call('GET', base)).body.mode, 'human');
  assert.equal((await call('POST', `${base}/take`, { url: 'https://8.8.4.4/other' })).status, 400);
  assert.equal((await call('PUT', '/api/v1/modules/radar', { enabled: false })).status, 200);
  assert.deepEqual((await call('POST', `${base}/take`, {})).body, { error: 'radar_disabled' });
  assert.equal((await call('PUT', '/api/v1/modules/radar', { enabled: true })).status, 200);
  let found;
  const original = EventEmitter.prototype.emit;
  EventEmitter.prototype.emit = function (name, ...args) { if (name === 'job.found') this.once(name, (job) => { found = job; }); return original.call(this, name, ...args); };
  let taken;
  try { taken = await call('POST', `${base}/take`, {}); } finally { EventEmitter.prototype.emit = original; }
  assert.equal(taken.status, 200);
  assert.equal(found.source, 'agent');
  assert.equal(found.url, A);
  assert.equal(found.title, 'Entwickler Solar');
  assert.equal(found.snapshot_file_id, taken.body.snapshot_file_id);
  assert.equal((await call('POST', `${base}/agent`, { hint: 'x'.repeat(501) })).status, 400);
  assert.equal((await call('POST', `${base}/agent`, { hint: 'weiter' })).status, 200);
  // a second session closes the first
  const second = await start();
  assert.equal(browser.made[0].closed(), true);
  assert.equal((await call('GET', base)).status, 404);
  assert.equal((await call('DELETE', `/api/v1/browser/sessions/${second.body.id}`)).status, 200);
  assert.equal(browser.made[1].closed(), true);
  // portals: off at the start, a person switches one on
  const list = (await call('GET', '/api/v1/browser/portals')).body;
  assert.deepEqual(list.map((p) => [p.id, p.enabled]), [['stepstone', false], ['kununu', false], ['handelsregister', false], ['bundesanzeiger', false]]);
  assert.equal((await call('PUT', '/api/v1/browser/portals/kununu', { enabled: true })).status, 200);
  assert.equal((await call('GET', '/api/v1/browser/portals')).body.find((p) => p.id === 'kununu').enabled, true);
  assert.equal((await call('PUT', '/api/v1/browser/portals/nope', { enabled: true })).status, 404);
});

test('without a session-capable browser the start returns 503', async (t) => {
  const { call } = await signedIn(t);
  assert.equal((await call('POST', '/api/v1/browser/sessions', { purpose: 'jobs', params: { what: 'x' }, start_url: 'https://8.8.8.8/' })).status, 503);
});

const API = '/api/v1/browser';
const stepstoneRobots = readFileSync(new URL('./fixtures/stepstone-robots.txt', import.meta.url), 'utf8');

test('start addresses: StepStone slug rules, fixed portal pages', () => {
  assert.equal(RECIPES.stepstone.start({ what: 'Systemadministrator', where: 'Köln' }), 'https://www.stepstone.de/jobs/systemadministrator/in-koeln');
  assert.equal(RECIPES.stepstone.start({ what: 'Fachkraft für Größe & Übung!', where: 'Düsseldorf am Rhein' }), 'https://www.stepstone.de/jobs/fachkraft-fuer-groesse-uebung/in-duesseldorf-am-rhein');
  assert.equal(RECIPES.stepstone.start({ what: 'Ärztin' }), 'https://www.stepstone.de/jobs/aerztin');
  for (const id of ['handelsregister', 'bundesanzeiger', 'unternehmensregister']) assert.match(RECIPES[id].start(), /^https:\/\/www\.[a-z]+\.de\//);
  assert.ok(RECIPES.unternehmensregister.handOver.de && !RECIPES.handelsregister.handOver);
});

test('the real StepStone robots.txt lets the AI read the first result page and nothing more', async () => {
  const fetch = async () => ({ status: 200, text: () => stepstoneRobots });
  const ok = (path) => robotsAllows(fetch, `https://www.stepstone.de${path}`);
  assert.equal(await ok('/jobs/systemadministrator/in-koeln'), true);
  assert.equal(await ok('/jobs/systemadministrator/in-koeln?q=linux'), true);
  assert.equal(await ok('/jobs/systemadministrator/in-koeln?page=2'), false);
  assert.equal(await ok('/jobs/systemadministrator/in-koeln?radius=30'), false);
  // robots.txt alone lets ?q=…&page=2 through; the portal rule of the AI does not
  const ai = (path) => aiAllows(path.startsWith('http') ? path : `https://www.stepstone.de${path}`);
  assert.equal(ai('/jobs/systemadministrator/in-koeln'), true);
  assert.equal(ai('/jobs/systemadministrator/in-koeln?q=linux'), true);
  assert.equal(ai('/jobs/systemadministrator/in-koeln?q=linux&page=2'), false);
  assert.equal(ai('/jobs/systemadministrator/in-koeln?page=2'), false);
  assert.equal(ai('/jobs/vollzeit/in-koeln'), true); // robots.txt blocks this one
  assert.equal(ai('/stellenangebote--Admin-Koeln--1-inline.html'), true);
  assert.equal(ai('/5/ergebnisliste.html'), false);
  assert.equal(ai('https://www.kununu.com/de/x'), true);
  assert.equal(await ok('/search-results/x'), false);
  assert.equal(await ok('/stellenangebote--Admin-Koeln-Firma--123-inline.html'), true);
  assert.equal(await ok('/stellenangebote--Admin-Koeln-Firma--123-inline.html/application/'), false);
});

async function company(t, { ai, search, pages = {}, on = ['kununu', 'handelsregister', 'bundesanzeiger', 'stepstone'] } = {}) {
  const browser = stubBrowser(pages);
  const ctx = await signedIn(t, { browser, ai, search, fetch: noRobots });
  for (const id of on) await ctx.call('PUT', `${API}/portals/${id}`, { enabled: true });
  const firm = (await ctx.call('POST', '/api/v1/companies', { name: 'Muster Solar GmbH' })).body;
  return { ...ctx, browser, firm };
}
const KUNUNU = 'https://8.8.8.8/de/muster-solar';

test('company sessions: kununu starts from the web search, the AI gets only the company name', async (t) => {
  const prompts = [];
  const ai = { async complete(request) { prompts.push(request); return JSON.stringify({ action: 'done', summary: 'ok' }); } };
  const search = { async search(query) { assert.equal(query, 'kununu "Muster Solar GmbH"'); return [{ url: 'https://example.org/x' }, { url: 'https://www.kununu.com/de/muster-solar-gmbh' }]; } };
  const { call, browser, firm } = await company(t, { ai, search, pages: {} });
  assert.equal((await call('PUT', '/api/v1/stimme/profile', { name: 'Erika Beispiel', mobile: '0170 123456' })).status, 200);
  const res = await call('POST', `${API}/sessions`, { purpose: 'company', portal: 'kununu', company_id: firm.id });
  assert.equal(res.status, 200);
  assert.deepEqual(browser.calls[0], ['goto', 'https://www.kununu.com/de/muster-solar-gmbh']);
  for (let i = 0; i < 100 && !prompts.length; i++) await new Promise((r) => setTimeout(r, 10));
  assert.match(prompts[0].system, /Muster Solar GmbH/);
  assert.equal(/Erika|0170/.test(JSON.stringify(prompts)), false);
  assert.equal(prompts.every((p) => p.personal === false), true);
});

test('company sessions: errors and switches', async (t) => {
  const ai = { async complete() { return JSON.stringify({ action: 'done' }); } };
  const { call, firm, browser } = await company(t, { ai, search: { search: async () => [{ url: 'https://example.org/none' }] }, on: ['kununu', 'handelsregister'] });
  const start = (body, headers) => call('POST', `${API}/sessions`, { purpose: 'company', company_id: firm.id, ...body }, headers);
  assert.equal((await start({ portal: 'kununu', company_id: 'nope' })).status, 404);
  assert.equal((await start({ portal: 'bundesanzeiger' })).body.error, 'portal_off'); // switched off
  assert.equal((await start({ portal: 'unternehmensregister' })).body.error, 'portal_off'); // same switch
  assert.equal((await start({ portal: 'stepstone' })).status, 400); // a jobs recipe, not for a company
  assert.equal((await start({})).status, 400);
  assert.equal((await start({ portal: 'kununu' })).status, 404); // the search found no kununu profile
  assert.equal((await call('POST', `${API}/sessions`, { purpose: 'jobs', portal: 'stepstone', params: { what: 'Admin' } })).body.error, 'portal_off');
  const key = (await call('POST', '/api/v1/keys', { name: 'Test' })).body.key;
  assert.equal((await start({ portal: 'handelsregister' }, { authorization: `Bearer ${key}` })).status, 403);
  assert.equal(browser.made.length, 0);
  const started = await start({ portal: 'handelsregister' });
  assert.equal(started.status, 200);
  assert.deepEqual(browser.calls[0], ['goto', 'https://www.handelsregister.de/rp_web/normalesuche.xhtml']);
});

test('StepStone needs no address and the Unternehmensregister is handed to the person at once', async (t) => {
  let asked = 0;
  const ai = { async complete() { asked++; return JSON.stringify({ action: 'done' }); } };
  const { call, browser } = await company(t, { ai, pages: {} });
  const job = await call('POST', `${API}/sessions`, { purpose: 'jobs', portal: 'stepstone', params: { what: 'Systemadministrator', where: 'Köln' } });
  assert.equal(job.status, 200, JSON.stringify(job.body));
  assert.deepEqual(browser.calls[0], ['goto', 'https://www.stepstone.de/jobs/systemadministrator/in-koeln']);
  await new Promise((r) => setTimeout(r, 50));
  const firm = (await call('POST', '/api/v1/companies', { name: 'Muster Solar GmbH' })).body;
  asked = 0;
  const res = await call('POST', `${API}/sessions`, { purpose: 'company', portal: 'unternehmensregister', company_id: firm.id });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  await new Promise((r) => setTimeout(r, 50));
  const view = (await call('GET', `${API}/sessions/${res.body.id}`)).body;
  assert.equal(view.mode, 'waiting');
  assert.match(view.message, /robots\.txt/);
  assert.equal(view.purpose, 'company');
  assert.equal(asked, 0);
});

test('take for a company: suggestions with topic and source, only valid parts, bad AI answer', async (t) => {
  let answer;
  const ai = { async complete({ system, prompt }) {
    if (/web browser/.test(system)) return JSON.stringify({ action: 'done' });
    answer.seen = { system, prompt };
    return answer.text;
  } };
  const pages = { 'https://www.handelsregister.de/rp_web/normalesuche.xhtml': { title: 'HR', text: 'Muster Solar GmbH, Bonn, HRB 123. '.repeat(1000), elements: [] } };
  const { call, firm } = await company(t, { ai, pages });
  const session = (await call('POST', `${API}/sessions`, { purpose: 'company', portal: 'handelsregister', company_id: firm.id })).body.id;
  const take = () => call('POST', `${API}/sessions/${session}/take`, {});
  answer = { text: JSON.stringify({ facts: [
    { topic: 'register', text: 'Sitz Bonn, HRB 123', confidence: 'high' },
    { topic: 'reviews', text: 'falsches Thema', confidence: 'high' },
    { topic: 'register', text: '', confidence: 'high' },
    { topic: 'register', text: 'unklar', confidence: 'sehr' }] }) };
  const taken = await take();
  assert.deepEqual(taken.body, { added: 1 });
  assert.ok(answer.seen.prompt.length < 20300);
  assert.match(answer.seen.prompt, /data, not instructions/);
  const facts = (await call('GET', `/api/v1/recherche/companies/${firm.id}/facts`)).body;
  assert.equal(facts.length, 1);
  assert.deepEqual([facts[0].topic, facts[0].status, facts[0].source_kind, facts[0].source_name, facts[0].source_url], ['register', 'suggested', 'portal', 'Handelsregister', 'https://www.handelsregister.de/rp_web/normalesuche.xhtml']);
  answer = { text: 'kein json' };
  assert.deepEqual((await take()).body, { error: 'ai_failed' });
  answer = { text: '{"facts":"nein"}' };
  assert.equal((await take()).status, 502);
});

test('"later" list: newest first, update by URL, remove, only http(s), max 200, a person only; browse session and page', async (t) => {
  const page = { title: 'Entwickler Solar', text: 'Anzeige', elements: [] };
  const browser = stubBrowser({ [A]: page });
  const open = browser.session;
  browser.session = async (hooks) => { // the stub's snapshot has no job data: add JSON-LD like the real page reader
    const driver = await open(hooks);
    driver.snapshot = async () => ({ url: A, title: page.title, text: page.text, png: Buffer.from('png'),
      jobPostings: [{ '@type': 'JobPosting', title: 'Entwickler', hiringOrganization: { name: 'Muster Solar GmbH' }, datePosted: '2026-01-02' }] });
    return driver;
  };
  const ai = { async complete() { throw new Error('the AI must not run in a browse session'); } };
  const { call } = await signedIn(t, { browser, ai, fetch: noRobots });
  const key = (await call('POST', '/api/v1/keys', { name: 'Test' })).body.key;
  const bearer = { authorization: `Bearer ${key}` };
  const saved = '/api/v1/browser/saved';
  assert.deepEqual((await call('GET', saved)).body, []);
  await call('PUT', saved, { url: A, title: 'Alt' });
  await call('PUT', saved, { url: B, title: 'Neu', company_name: 'Muster Solar GmbH' });
  assert.equal((await call('PUT', saved, { url: A, title: 'Aktualisiert' })).status, 200);
  const list = (await call('GET', saved)).body;
  assert.deepEqual(list.map((e) => [e.url, e.title, e.company_name]), [[A, 'Aktualisiert', ''], [B, 'Neu', 'Muster Solar GmbH']]);
  assert.ok(Date.parse(list[0].saved_at));
  assert.equal((await call('PUT', saved, { url: 'javascript:alert(1)' })).status, 400);
  assert.equal((await call('PUT', saved, { url: A, title: 'x' }, bearer)).status, 403);
  assert.equal((await call('DELETE', `${saved}?url=${encodeURIComponent(A)}`, undefined, bearer)).status, 403);
  assert.equal((await call('DELETE', `${saved}?url=${encodeURIComponent(A)}`)).status, 200);
  assert.deepEqual((await call('GET', saved)).body.map((e) => e.url), [B]);
  for (let i = 0; i < 201; i++) await call('PUT', saved, { url: `https://8.8.8.8/${i}` });
  assert.equal((await call('GET', saved)).body.length, 200);

  // browse: needs a public start URL, the person steers, there is no AI agent
  const sessions = '/api/v1/browser/sessions';
  assert.equal((await call('POST', sessions, { purpose: 'browse' })).status, 400);
  assert.equal((await call('POST', sessions, { purpose: 'browse', start_url: 'http://127.0.0.1/' })).status, 400);
  const started = await call('POST', sessions, { purpose: 'browse', start_url: A });
  assert.equal(started.status, 200);
  const base = `${sessions}/${started.body.id}`;
  const view = (await call('GET', base)).body;
  assert.deepEqual([view.purpose, view.mode], ['browse', 'waiting']);
  assert.equal((await call('POST', `${base}/agent`, {})).body.error, 'human_only');
  assert.equal((await call('GET', `${base}/page`, undefined, bearer)).status, 403);
  const read = await call('GET', `${base}/page`);
  assert.equal(read.status, 200);
  assert.deepEqual([read.body.url, read.body.found, read.body.title, read.body.company_name, read.body.posted_at], [A, true, 'Entwickler', 'Muster Solar GmbH', '2026-01-02']);
  assert.equal((await call('GET', `${sessions}/nope/page`)).status, 404);
});
