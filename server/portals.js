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
