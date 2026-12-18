// Job and company portals the AI browser may read, only when the person switched the portal on (setting portal.<id> = '1').
// LinkedIn, Xing and Indeed are never reachable (see browser/proxy.js).
// delay: seconds between two pages the AI opens; perHour: page loads per hour, the person's own clicks included.
export const PORTALS = [
  { id: 'stepstone', name: 'StepStone', hosts: /(^|\.)stepstone\.de$/i, delay: [10, 30], perHour: 60, note: 'portalNote_stepstone' },
  { id: 'kununu', name: 'kununu', hosts: /(^|\.)kununu\.com$/i, delay: [10, 30], perHour: 60, note: 'portalNote_kununu' },
  { id: 'handelsregister', name: 'Handelsregister', hosts: /(^|\.)handelsregister\.de$/i, delay: [5, 10], perHour: 50, note: 'portalNote_handelsregister' },
  { id: 'bundesanzeiger', name: 'Bundesanzeiger', hosts: /(^|\.)(bundesanzeiger|unternehmensregister)\.de$/i, delay: [5, 10], perHour: 60, note: 'portalNote_bundesanzeiger' },
];

export const portalFor = (hostname) => PORTALS.find((p) => p.hosts.test(hostname.replace(/\.$/, '')));
export const portalOn = (store, portal) => store.list('settings', { key: `portal.${portal.id}` })[0]?.value === '1';
// Read at every connection, not at start: switching a portal on or off applies at once.
export const portalOpen = (store) => (hostname) => { const p = portalFor(hostname); return !!p && portalOn(store, p); };

// Recipes: what the AI browser does at a portal. start() gives the first address, task() the order for the AI, topics the facts a take may keep.
// Only job or company words go in, never anything about the person. The Unternehmensregister forbids searching by robots.txt: handOver gives the page to the person.
const slug = (s) => String(s).toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const clean = (value = '') => String(value).replace(/["\r\n]+/g, ' ').trim();
const READ = 'Only read; mark each page that fits with found, and finish with done.';
const profile = (what) => async ({ name }, { search }) => { // kununu forbids its own search: the first web hit on the site is the way in
  const hits = await search.search(`${what} "${name}"`, { count: 10 });
  const hit = hits.map((h) => h?.url).find((u) => { try { const l = new URL(u); return portalFor(l.hostname)?.id === 'kununu' && /^\/de\/[^/]+/.test(l.pathname); } catch { return false; } });
  if (!hit) throw Object.assign(new Error('start_not_found'), { statusCode: 404 });
  return hit;
};
export const RECIPES = {
  stepstone: { portal: 'stepstone', purpose: 'jobs', name: 'StepStone',
    start: ({ what, where }) => `https://www.stepstone.de/jobs/${slug(what)}${where ? `/in-${slug(where)}` : ''}`,
    task: ({ what, where }) => `Find job ads for "${clean(what)}"${where ? ` in "${clean(where)}"` : ''} on this first page of results only (never open page 2 or filters). Open fitting ads and mark them with found. ${READ}` },
  kununu: { portal: 'kununu', purpose: 'company', name: 'kununu', topics: ['reviews', 'salary', 'benefits', 'culture'],
    start: profile('kununu'),
    task: ({ name }) => `Open the kununu profile of "${clean(name)}", then its reviews page (first page only) and its salary page. ${READ}` },
  handelsregister: { portal: 'handelsregister', purpose: 'company', name: 'Handelsregister', topics: ['register'],
    start: () => 'https://www.handelsregister.de/rp_web/normalesuche.xhtml',
    task: ({ name }) => `Use the normal search to look up the company "${clean(name)}": enter the name, search, open the best matching entry. ${READ}` },
  bundesanzeiger: { portal: 'bundesanzeiger', purpose: 'company', name: 'Bundesanzeiger', topics: ['finance'],
    start: () => 'https://www.bundesanzeiger.de/pub/de/start',
    task: ({ name }) => `Search for the annual accounts of "${clean(name)}" (older financial years only). Open the newest matching report. ${READ}` },
  unternehmensregister: { portal: 'bundesanzeiger', purpose: 'company', name: 'Unternehmensregister', topics: ['finance'],
    start: () => 'https://www.unternehmensregister.de/de',
    task: ({ name }) => `Help find the annual accounts of "${clean(name)}" on the pages the person opened. ${READ}`,
    handOver: { de: 'robots.txt verbietet mir die Suche im Unternehmensregister – bitte such selbst, öffne den Jahresabschluss und drücke dann „In die Firmenmappe übernehmen“.',
      en: 'robots.txt forbids me to search the Unternehmensregister – please search yourself, open the annual accounts, then press “Add to the company folder”.' } },
};

// StepStone's robots.txt lets "?q=x&page=2" through (its Allow rule is longer than its Disallow); the AI reads only the first result page and the ads.
export const aiAllows = (url) => {
  const u = new URL(url);
  if (portalFor(u.hostname)?.id !== 'stepstone') return true;
  return (/^\/jobs\/[^/]+(\/in-[^/]+)?\/?$/.test(u.pathname) && [...u.searchParams.keys()].every((k) => k === 'q')) || /^\/stellenangebote--.*-inline\.html$/.test(u.pathname);
};
