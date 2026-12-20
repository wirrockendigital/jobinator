import { Parser } from 'htmlparser2';
import { setSetting } from '../../records.js';
import { createBrowser } from './playwright.js';
import { startBrowserProxy } from './proxy.js';
import { portalOpen } from '../../portals.js';
import { agentRoutes } from './agent.js';

export const id = 'browser';
export function migrate() {}

function postings(value, depth = 0) {
  if (depth > 20) return []; // a page may nest without end
  if (Array.isArray(value)) return value.flatMap((v) => postings(v, depth + 1));
  if (!value || typeof value !== 'object') return [];
  return [value, ...postings(value['@graph'], depth + 1)].filter((v) => [].concat(v['@type'] ?? []).some((type) => typeof type === 'string' && /(?:^|\/)JobPosting$/.test(type)));
}
const string = (value) => (typeof value === 'string' || typeof value === 'number' ? String(value) : '');
function plain(html) {
  let out = '';
  const block = (name) => { if (/^(p|br|div|li|ul|ol|h[1-6]|tr)$/.test(name)) out += '\n'; };
  new Parser({ onopentagname: block, ontext: (part) => { out += part; }, onclosetag: block }).end(html.slice(0, 100000)); // a hostile page may send endless tags
  return out.replace(/[^\S\n]+/g, ' ').replace(/ ?\n[ \n]*/g, '\n').trim();
}
function salary(base) {
  const value = base?.value ?? base;
  const amount = typeof value === 'object' && value
    ? string(value.value) || [string(value.minValue), string(value.maxValue)].filter(Boolean).join('–') : string(value);
  return amount && [amount, string(base?.currency), value?.unitText && `/ ${string(value.unitText)}`].filter(Boolean).join(' ').slice(0, 500);
}
function suggestion(result) {
  const found = postings(result.jobPostings)[0];
  const job = found ?? {};
  const location = [].concat(job.jobLocation ?? [])[0]?.address;
  return {
    title: (typeof job.title === 'string' ? job.title : result.title || '').slice(0, 500),
    company_name: typeof job.hiringOrganization?.name === 'string' ? job.hiringOrganization.name.slice(0, 500) : '',
    location: typeof location === 'string' ? location : [location?.addressLocality, location?.addressRegion, location?.addressCountry].filter((v) => typeof v === 'string').join(', '),
    remote: job.jobLocationType === 'TELECOMMUTE' ? 'remote' : '',
    description: typeof job.description === 'string' ? plain(job.description).slice(0, 30000) : !found ? (result.text ?? '').slice(0, 30000) : '',
  };
}
// What /parse and the live page give back: the suggestion plus salary, date, employment type (schema.org words like FULL_TIME) and whether a JobPosting was recognized.
function parsePage(page) {
  const job = postings(page.jobPostings)[0];
  const suggested = suggestion(page);
  return { ...suggested, location: suggested.location.slice(0, 500), description: (suggested.description || page.text).slice(0, 20000),
    salary: salary(job?.baseSalary), posted_at: string(job?.datePosted).slice(0, 50), employment: [].concat(job?.employmentType ?? []).map(string).join(' ').slice(0, 100), found: Boolean(job) };
}
const SAVED = 'browser.saved', SAVED_MAX = 200;
export async function routes(app, ctx) {
  const proxyPort = process.env.JOBINATOR_BROWSER_PROXY_PORT;
  if (proxyPort) await startBrowserProxy(app, Number(proxyPort), portalOpen(ctx.store));
  const browser = ctx.browser ?? (process.env.JOBINATOR_BROWSER_WS ? createBrowser(process.env.JOBINATOR_BROWSER_WS) : null);
  agentRoutes(app, ctx, browser, suggestion, parsePage);
  if (!ctx.browser && browser) app.addHook('onClose', async () => browser.close());
  // Data the person's own browser handed over (bookmarklet, Mac app): nothing fetched, nothing stored.
  app.post('/parse', { schema: { body: { type: 'object', required: ['url', 'title', 'text', 'jobPostings'], properties: {
    url: { type: 'string', maxLength: 4096 }, title: { type: 'string', maxLength: 500 }, text: { type: 'string', maxLength: 20000 }, jobPostings: { type: 'array', maxItems: 20 },
  } } } }, async (request) => parsePage(request.body));
  // "Später ansehen": a setting, so it syncs between devices. Newest first.
  const saved = () => JSON.parse(ctx.store.list('settings', { key: SAVED })[0]?.value ?? '[]');
  const human = { config: { sessionOnly: true } };
  const url = { type: 'string', maxLength: 4096, pattern: '^https?://' };
  app.get('/saved', () => saved());
  app.put('/saved', { ...human, schema: { body: { type: 'object', additionalProperties: false, required: ['url'], properties: {
    url, title: { type: 'string', maxLength: 500 }, company_name: { type: 'string', maxLength: 500 } } } } }, (request, reply) => {
    const { url: address, title = '', company_name = '' } = request.body;
    if (!URL.canParse(address) || new URL(address).username || new URL(address).password) return reply.code(400).send({ error: 'invalid_url' });
    const list = [{ url: address, title, company_name, saved_at: new Date().toISOString() }, ...saved().filter((e) => e.url !== address)].slice(0, SAVED_MAX);
    setSetting(ctx.store, SAVED, JSON.stringify(list));
    return list[0];
  });
  app.delete('/saved', { ...human, schema: { querystring: { type: 'object', required: ['url'], properties: { url: { type: 'string', maxLength: 4096 } } } } }, (request) => {
    setSetting(ctx.store, SAVED, JSON.stringify(saved().filter((e) => e.url !== request.query.url)));
    return { ok: true };
  });
}
