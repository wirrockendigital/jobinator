import { Parser } from 'saxen';
import { DomUtils, parseDocument } from 'htmlparser2';
import { convert } from 'html-to-text';
import { careerUrl, webUrl } from './urls.js';
import { robotsAllows } from '../../robots.js';

const str = (value) => typeof value === 'string' ? value.trim() || undefined : undefined;
const idOf = (value) => typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : str(value);
const htmlOptions = { wordwrap: false, selectors: [{ selector: 'a', options: { ignoreHref: true } }, { selector: 'img', format: 'skip' }] };
const plain = (value) => str(value) && str(convert(value, htmlOptions));

export function detect(value) {
  const url = careerUrl(value);
  const host = url.hostname.replace(/\.$/, '');
  const token = url.pathname.split('/')[1];
  const personio = /^([a-z0-9-]+)\.jobs\.personio\.(?:de|com)$/.exec(host);
  if (personio) return { kind: 'personio', token: personio[1] };
  const recruitee = /^([a-z0-9-]+)\.recruitee\.com$/.exec(host);
  if (recruitee) return { kind: 'recruitee', token: recruitee[1] };
  if (/^[a-z0-9_-]+$/i.test(token ?? '')) {
    if (['boards.greenhouse.io', 'job-boards.greenhouse.io'].includes(host)) return { kind: 'greenhouse', token };
    if (host === 'jobs.lever.co') return { kind: 'lever', token };
    if (host === 'jobs.smartrecruiters.com') return { kind: 'smartrecruiters', token };
  }
  return { kind: 'jsonld', token: host };
}

async function read(ctx, url, options = {}) {
  careerUrl(url);
  const response = await ctx.fetch(url, { checkUrl: careerUrl, ...options });
  if (response.url) (options.checkUrl ?? careerUrl)(response.url);
  if (response.status !== 200 || response.headers?.['content-range']) throw new Error(`HTTP ${response.status}`);
  return response;
}

function personioJobs(text, site) {
  const path = [], jobs = [];
  let job;
  let value = '';
  const invalid = () => { throw new Error('sourceInvalidListing'); };
  const append = (chunk) => { value += chunk; };
  const error = new Parser()
    .on('error', invalid).on('warn', invalid)
    .on('openTag', (tag) => {
      path.push(tag);
      if (path.length === 1 && tag !== 'positions') invalid();
      if (path.length === 2) {
        if (tag !== 'position') invalid();
        job = { descriptions: [] };
      }
      value = '';
    })
    .on('text', (chunk, decode) => append(decode(chunk)))
    .on('cdata', append)
    .on('closeTag', (tag) => {
      if (path.length === 3 && ['id', 'name', 'office', 'subcompany'].includes(tag)) job[tag] = str(value);
      if (path.length === 5 && path.slice(2).join('/') === 'jobDescriptions/jobDescription/value') {
        const description = plain(value);
        if (description) job.descriptions.push(description);
      }
      if (path.length === 2) jobs.push({ id: job.id, title: job.name, company_name: job.subcompany, location: job.office,
        description: str(job.descriptions.join('\n\n')), url: job.id && new URL(`/job/${encodeURIComponent(job.id)}`, site.url).href });
      path.pop();
      value = '';
    }).parse(text);
  if (error || path.length) invalid();
  return jobs;
}

function jsonLdJobs(html) {
  const scripts = DomUtils.findAll((node) => node.name === 'script' && node.attribs?.type?.trim().toLowerCase() === 'application/ld+json', parseDocument(html).children);
  const jobs = [];
  let listing = false;
  function collect(value) {
    if (Array.isArray(value)) {
      if (!value.length) listing = true;
      for (const item of value) collect(item);
      return;
    }
    if (!value || typeof value !== 'object') return;
    if ([].concat(value['@type'] ?? []).some((type) => /^(?:https?:\/\/schema\.org\/)?JobPosting$/.test(type))) {
      listing = true;
      jobs.push({ id: idOf(value.identifier?.value) ?? idOf(value.identifier) ?? str(value.url) ?? str(value['@id']), title: value.title,
        url: str(value.url) ?? str(value['@id']), company_name: value.hiringOrganization?.name,
        location: [].concat(value.jobLocation ?? []).map((location) => str(location?.address?.addressLocality)).filter(Boolean).join(', '),
        remote: value.jobLocationType === 'TELECOMMUTE' ? 'remote' : undefined, description: plain(value.description), posted_at: value.datePosted });
    }
    if (Array.isArray(value['@graph'])) collect(value['@graph']);
  }
  for (const script of scripts) collect(JSON.parse(DomUtils.textContent(script)));
  if (!listing) throw new Error('sourceInvalidListing');
  return jobs;
}

const careerFeeds = {
  greenhouse: { url: (token) => `https://boards-api.greenhouse.io/v1/boards/${token}/jobs?content=true`, list: (data) => data?.jobs,
    total: (data) => data.meta?.total, job: (job) => ({ id: job.id, title: job.title, url: job.absolute_url,
      location: job.location?.name, company_name: job.company_name, description: plain(plain(job.content)) }) },
  lever: { url: (token) => `https://api.lever.co/v0/postings/${token}?mode=json`, list: (data) => data,
    job: (job) => ({ id: job.id, title: job.text, url: job.hostedUrl, location: job.categories?.location,
      description: job.descriptionPlain, remote: { 'on-site': 'onsite', hybrid: 'hybrid', remote: 'remote' }[job.workplaceType] }) },
  smartrecruiters: { url: (token) => `https://api.smartrecruiters.com/v1/companies/${token}/postings`, list: (data) => data?.content,
    total: (data) => data.totalFound, job: (job, token) => ({ id: job.id, title: job.name,
      url: `https://jobs.smartrecruiters.com/${token}/${encodeURIComponent(job.id)}`, location: job.location?.city, company_name: job.company?.name,
      remote: job.location?.remote === true ? 'remote' : undefined, posted_at: job.releasedDate }) },
  recruitee: { url: (token) => `https://${token}.recruitee.com/api/offers/`, list: (data) => data?.offers,
    job: (job) => ({ id: job.id, title: job.title, url: job.careers_url, location: job.location, company_name: job.company_name,
      remote: job.remote === true ? 'remote' : undefined, description: plain(job.description) }) },
};

async function atsJobs(ctx, kind, token) {
  const feed = careerFeeds[kind];
  const url = feed.url(token);
  const jobs = [];
  let total;
  for (let page = 0; page < 10; page++) {
    const response = await read(ctx, page === 0 ? url : `${url}?offset=${jobs.length}`);
    const data = JSON.parse(response.text());
    const list = feed.list(data);
    if (!Array.isArray(list) || list.some((item) => !item || typeof item !== 'object')) throw new Error('sourceInvalidListing');
    const count = feed.total?.(data);
    if (count != null && (!Number.isSafeInteger(count) || count < 0)) throw new Error('sourceInvalidListing');
    total ??= count;
    if (count !== total) throw new Error('sourceInvalidListing');
    jobs.push(...list.map((item) => feed.job(item, token)));
    if (total == null || jobs.length === total) {
      if (total != null && new Set(jobs.map((job) => idOf(job.id))).size !== total) break;
      return jobs;
    }
    if (kind !== 'smartrecruiters' || !list.length || jobs.length > total) break;
  }
  throw new Error('sourceIncompleteListing');
}

export async function siteJobs(ctx, site) {
  const token = encodeURIComponent(site.token);
  let jobs;
  let base = site.url;
  if (site.kind === 'personio') {
    const response = await read(ctx, `https://${token}.jobs.personio.de/xml`);
    jobs = personioJobs(response.text(), site);
  } else if (site.kind === 'jsonld') {
    if (!await robotsAllows(ctx.fetch, site.url)) throw new Error('sourceInvalidUrl');
    const response = await read(ctx, site.url, { checkUrl: (value) => { careerUrl(value); if (value !== site.url) throw new Error('sourceInvalidUrl'); } });
    base = response.url ?? base;
    jobs = jsonLdJobs(response.text());
  } else jobs = await atsJobs(ctx, site.kind, token);
  return jobs.map(({ id, title, url, company_name, location, description, remote, posted_at }) => {
    const ref = idOf(id);
    if (!ref || !str(title)) throw new Error('sourceInvalidListing');
    return { source: 'career', source_ref: `${site.kind}:${site.token}:${ref}`, title: str(title),
      url: webUrl(url, base)?.href, company_name: str(company_name), location: str(location),
      description: str(description), remote, posted_at: str(posted_at) };
  });
}

const BA_ORIGIN = 'https://rest.arbeitsagentur.de';
export async function baJobs(ctx, search) {
  const q = new URLSearchParams({ was: search.was ?? '', wo: search.wo ?? '', umkreis: String(search.umkreis ?? 0), size: '50', page: '1', veroeffentlichtseit: '7' });
  const checkUrl = (value) => { if (careerUrl(value).origin !== BA_ORIGIN) throw new Error('sourceInvalidUrl'); };
  const response = await read(ctx, `${BA_ORIGIN}/jobboerse/jobsuche-service/pc/v6/jobs?${q}`, { checkUrl, headers: { 'X-API-Key': 'jobboerse-jobsuche' } });
  const data = JSON.parse(response.text());
  if (!Array.isArray(data?.stellenangebote)) throw new Error('sourceInvalidListing');
  return data.stellenangebote.map((job) => {
    const ref = idOf(job?.refnr);
    if (!ref || !str(job.titel)) throw new Error('sourceInvalidListing');
    return { source: 'ba', source_ref: `ba:${ref}`, title: str(job.titel), company_name: str(job.arbeitgeber),
      location: [idOf(job.arbeitsort?.plz), str(job.arbeitsort?.ort)].filter(Boolean).join(' ') || undefined, posted_at: str(job.aktuelleVeroeffentlichungsdatum),
      url: `https://www.arbeitsagentur.de/jobsuche/jobdetail/${encodeURIComponent(ref)}` };
  });
}
