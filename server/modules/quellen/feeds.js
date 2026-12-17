// Remote responses are data. A failed or malformed response must never look like an empty listing.
const clean = (value) => String(value ?? '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/gi, ' ')
  .replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
  .replace(/&quot;/gi, '"').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/\s+/g, ' ').trim();
const tag = (text, name) => clean(new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`, 'i').exec(text)?.[1]?.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1'));

export function detect(url) {
  const u = new URL(url);
  if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password) throw new Error('invalid_url');
  const host = u.hostname.toLowerCase();
  const path = u.pathname.split('/').filter(Boolean);
  let m = /^([a-z0-9-]+)\.jobs\.personio\.(?:de|com)$/.exec(host);
  if (m) return { kind: 'personio', token: m[1] };
  if (['boards.greenhouse.io', 'job-boards.greenhouse.io'].includes(host) && /^[a-z0-9_-]+$/i.test(path[0] ?? '')) return { kind: 'greenhouse', token: path[0] };
  if (host === 'jobs.lever.co' && /^[a-z0-9_-]+$/i.test(path[0] ?? '')) return { kind: 'lever', token: path[0] };
  if (host === 'jobs.smartrecruiters.com' && /^[a-z0-9_-]+$/i.test(path[0] ?? '')) return { kind: 'smartrecruiters', token: path[0] };
  m = /^([a-z0-9-]+)\.recruitee\.com$/.exec(host);
  return m ? { kind: 'recruitee', token: m[1] } : { kind: 'jsonld', token: host };
}

function objects(value) {
  if (Array.isArray(value)) return value.flatMap(objects);
  if (!value || typeof value !== 'object') return [];
  return [value, ...objects(value['@graph'])];
}

export async function siteJobs(ctx, site) {
  const t = encodeURIComponent(site.token);
  const urls = { personio: `https://${site.token}.jobs.personio.de/xml`, greenhouse: `https://boards-api.greenhouse.io/v1/boards/${t}/jobs?content=true`,
    lever: `https://api.lever.co/v0/postings/${t}?mode=json`, smartrecruiters: `https://api.smartrecruiters.com/v1/companies/${t}/postings`,
    recruitee: `https://${site.token}.recruitee.com/api/offers/`, jsonld: site.url };
  const response = await ctx.fetch(urls[site.kind]);
  if (response.status < 200 || response.status >= 300) throw new Error(`HTTP ${response.status}`);
  const text = response.text();
  let jobs;
  if (site.kind === 'personio') {
    if (!/<positions(?:\s|>)/i.test(text) || !/<\/positions\s*>/i.test(text)) throw new Error('invalid XML');
    if ((text.match(/<position\b/gi) || []).length !== (text.match(/<\/position\s*>/gi) || []).length) throw new Error('incomplete XML');
    jobs = [...text.matchAll(/<position\b[^>]*>([\s\S]*?)<\/position>/gi)].map(([, p]) => ({ id: tag(p, 'id'), title: tag(p, 'name'), location: tag(p, 'office'), description: tag(p, 'jobDescriptions') }));
  } else if (site.kind === 'jsonld') {
    jobs = [];
    if (!/<script\b(?=[^>]*\btype\s*=\s*["']application\/ld\+json["'])/i.test(text)) throw new Error('no JSON-LD listing');
    for (const match of text.matchAll(/<script\b(?=[^>]*\btype\s*=\s*["']application\/ld\+json["'])[^>]*>([\s\S]*?)<\/script\s*>/gi)) {
      for (const item of objects(JSON.parse(match[1]))) {
        if ([].concat(item['@type'] ?? []).includes('JobPosting')) jobs.push({ id: item.identifier?.value || item.identifier || item.url, title: item.title, url: item.url, company_name: item.hiringOrganization?.name, location: item.jobLocation?.address?.addressLocality, description: clean(item.description), posted_at: item.datePosted });
      }
    }
  } else {
    const data = JSON.parse(text);
    const list = site.kind === 'lever' ? data : data[{ greenhouse: 'jobs', smartrecruiters: 'content', recruitee: 'offers' }[site.kind]];
    if (!Array.isArray(list)) throw new Error('invalid listing');
    jobs = list.map((j) => ({ id: j.id, title: j.title || j.text || j.name, url: j.absolute_url || j.hostedUrl || j.careers_url || (site.kind === 'smartrecruiters' ? `https://jobs.smartrecruiters.com/${t}/${encodeURIComponent(j.id)}` : undefined),
      location: typeof j.location === 'string' ? j.location : j.location?.name || j.location?.city || j.categories?.location,
      remote: j.remote === true || j.location?.remote === true || j.workplaceType === 'remote' ? 'remote' : undefined,
      description: clean(clean(j.content || j.descriptionPlain || j.description)), posted_at: j.releasedDate }));
    if (site.kind === 'smartrecruiters' && data.totalFound > list.length) throw new Error('incomplete listing');
  }
  if (jobs.some((j) => !j.id || typeof j.title !== 'string' || !j.title.trim())) throw new Error('invalid job');
  return jobs.map(({ id, ...job }) => ({ ...job, source: 'career', source_ref: `${site.kind}:${site.token}:${id}` }));
}

export async function baJobs(ctx, search) {
  const q = new URLSearchParams({ was: search.was || '', wo: search.wo || '', umkreis: String(search.umkreis || 0), size: '50', page: '1', veroeffentlichtseit: '7' });
  const response = await ctx.fetch(`https://rest.arbeitsagentur.de/jobboerse/jobsuche-service/pc/v6/jobs?${q}`, { headers: { 'X-API-Key': 'jobboerse-jobsuche' } });
  if (response.status < 200 || response.status >= 300) throw new Error(`HTTP ${response.status}`);
  const data = JSON.parse(response.text());
  if (!Array.isArray(data.stellenangebote)) throw new Error('invalid listing');
  return data.stellenangebote.map((j) => {
    if (!j.refnr || !j.titel) throw new Error('invalid job');
    return { source: 'ba', source_ref: `ba:${j.refnr}`, title: j.titel, company_name: j.arbeitgeber, location: [j.arbeitsort?.plz, j.arbeitsort?.ort].filter(Boolean).join(' '), posted_at: j.aktuelleVeroeffentlichungsdatum, url: `https://www.arbeitsagentur.de/jobsuche/jobdetail/${encodeURIComponent(j.refnr)}` };
  });
}
