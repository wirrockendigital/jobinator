// The little WebDAV that CalDAV and CardDAV share: PROPFIND, multistatus answers, discovery.
// Every request goes to the origin the person typed in, and nowhere else.
import { httpError } from '../../records.js';

const CERT = /CERT|SELF_SIGNED|UNABLE_TO_VERIFY/;

/** `conn`: { fetch, origin, username, password }. Errors are fixed codes ('dav…' or 'HTTP <status>'), never the password. */
export async function request(conn, url, { method, headers = {}, body }) {
  let target = new URL(url);
  for (let hop = 0; hop < 4; hop++) {
    if (target.origin !== conn.origin) throw httpError(502, 'davForeign');
    let response;
    try {
      response = await conn.fetch(target.href, {
        method, body, trustedOrigin: conn.origin,
        headers: { authorization: `Basic ${Buffer.from(`${conn.username}:${conn.password}`).toString('base64')}`, ...headers },
      });
    } catch (error) {
      throw httpError(502, CERT.test(error.code ?? '') ? 'davCertificate' : 'davUnreachable');
    }
    const { status } = response;
    if (![301, 302, 307, 308].includes(status) || !response.headers.location) {
      if (status === 401 || status === 403) throw httpError(502, 'davAuth');
      return response;
    }
    target = new URL(response.headers.location, target);
  }
  throw httpError(502, 'davUnreachable');
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (text) => text.replace(/<!\[CDATA\[([\s\S]*?)\]\]>|&(#x?[0-9a-f]+|\w+);/gi, (all, cdata, entity) => {
  if (cdata !== undefined) return cdata;
  if (entity[0] !== '#') return ENTITIES[entity] ?? all;
  return String.fromCodePoint(Number(entity[1] === 'x' ? `0x${entity.slice(2)}` : entity.slice(1)));
});

// shortcut: not an XML parser; elements found by local name, enough for multistatus answers (no nesting of one name).
export const elements = (xml, name) => [...xml.matchAll(new RegExp(`<(?:[\\w.-]+:)?${name}(?=[\\s/>])[^>]*?(?:/>|>([\\s\\S]*?)</(?:[\\w.-]+:)?${name}\\s*>)`, 'g'))]
  .map((m) => m[1] ?? '');
const first = (xml, name) => elements(xml, name)[0] ?? '';
const hrefIn = (xml, name, base) => {
  const href = decode(first(first(xml, name), 'href')).trim();
  return href ? new URL(href, base).href : '';
};

const NS = 'xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:a="urn:ietf:params:xml:ns:carddav"';

async function propfind(conn, url, depth, props) {
  const response = await request(conn, url, {
    method: 'PROPFIND', headers: { depth, 'content-type': 'application/xml; charset=utf-8' },
    body: `<?xml version="1.0" encoding="utf-8"?><d:propfind ${NS}><d:prop>${props}</d:prop></d:propfind>`,
  });
  if (response.status !== 207) throw httpError(502, response.status === 404 ? 'davNotFound' : `HTTP ${response.status}`);
  return response.text();
}

/** The calendars ('caldav') or address books ('carddav') of the user behind `url`. */
export async function discover(conn, url, kind) {
  const caldav = kind === 'caldav';
  const homeSet = caldav ? 'calendar-home-set' : 'addressbook-home-set';
  const principal = hrefIn(await propfind(conn, url, '0', '<d:current-user-principal/>'), 'current-user-principal', url);
  const home = principal
    ? hrefIn(await propfind(conn, principal, '0', caldav ? '<c:calendar-home-set/>' : '<a:addressbook-home-set/>'), homeSet, principal)
    : '';
  const base = home || url; // some servers only answer at the collection home itself
  const xml = await propfind(conn, base, '1', `<d:resourcetype/><d:displayname/>${caldav ? '<c:supported-calendar-component-set/>' : ''}`);
  return elements(xml, 'response').flatMap((entry) => {
    if (!elements(first(entry, 'resourcetype'), caldav ? 'calendar' : 'addressbook').length) return [];
    const href = new URL(decode(first(entry, 'href')).trim(), base).href;
    if (new URL(href).origin !== conn.origin) return [];
    const found = { url: href.replace(/\/?$/, '/'), name: decode(first(entry, 'displayname')).trim() || decodeURIComponent(href.replace(/\/$/, '').split('/').pop()) };
    if (!caldav) return [found];
    const components = [...first(entry, 'supported-calendar-component-set').matchAll(/name\s*=\s*["'](\w+)["']/g)].map((m) => m[1]);
    // no set given means every component (RFC 4791)
    return [{ ...found, events: !components.length || components.includes('VEVENT'), todos: !components.length || components.includes('VTODO') }];
  });
}
