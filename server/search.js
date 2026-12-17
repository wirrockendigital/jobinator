// Web search, one place in the core (used by scout and company research). Providers in order: SearXNG (the user's own
// instance, the only private address the app may call, and only the one a human entered), then DuckDuckGo (reads the
// result page, off by default). The next provider is only asked when one fails; "nothing found" is a valid answer.
// Queries never contain the user's name, CV or mail content.

/**
 * @typedef {{ title: string, url: string, snippet: string, provider: 'searxng'|'duckduckgo' }} SearchHit
 * @typedef {{ search(query: string, options?: { count?: number }): Promise<SearchHit[]> }} Search
 */

import { DomUtils, parseDocument } from 'htmlparser2';

const { findAll, textContent } = DomUtils;
import { setSetting, httpError } from './records.js';

const setting = (store, key) => store.list('settings', { key })[0]?.value ?? '';
const config = (store) => ({ searxng_url: setting(store, 'search.searxng_url'), duckduckgo: setting(store, 'search.duckduckgo') === '1' });
const webUrl = (value) => {
  try { const u = new URL(value); return ['http:', 'https:'].includes(u.protocol) ? u.href : null; }
  catch { return null; }
};
const hasClass = (node, name) => node.attribs?.class?.split(/\s+/).includes(name);

function duckResults(html) {
  const doc = parseDocument(html);
  return findAll((n) => hasClass(n, 'result') && findAll((a) => a.name === 'a' && hasClass(a, 'result__a'), n.children ?? []).length, doc.children)
    .map((node) => {
      const link = findAll((n) => n.name === 'a' && hasClass(n, 'result__a'), node.children)[0];
      const snippet = findAll((n) => hasClass(n, 'result__snippet'), node.children)[0];
      let url = link.attribs.href ?? '';
      try {
        const target = new URL(url, 'https://duckduckgo.com');
        url = /(^|\.)duckduckgo\.com$/i.test(target.hostname) && target.pathname === '/l/' ? target.searchParams.get('uddg') : target.href;
      } catch { url = ''; }
      return { title: textContent(link).trim(), url, snippet: snippet ? textContent(snippet).trim() : '' };
    });
}

/** @returns {Search} */
export function createSearch({ store, fetch }) {
  return {
    async search(query, { count = 10 } = {}) {
      const c = config(store);
      const providers = [];
      if (c.searxng_url) providers.push('searxng');
      if (c.duckduckgo) providers.push('duckduckgo');
      if (!providers.length) throw Object.assign(new Error('search not configured'), { code: 'SEARCH_NOT_CONFIGURED' });
      for (const provider of providers) {
        try {
          const url = provider === 'searxng' ? new URL(`${c.searxng_url}/search`) : new URL('https://html.duckduckgo.com/html/');
          url.searchParams.set('q', query);
          if (provider === 'searxng') url.searchParams.set('format', 'json');
          const res = await fetch(url.href, provider === 'searxng' ? { trustedOrigin: new URL(c.searxng_url).origin } : {});
          if (res.status < 200 || res.status >= 300) throw new Error('search provider failed');
          let rows;
          if (provider === 'searxng') {
            const data = JSON.parse(res.text());
            if (!Array.isArray(data.results)) throw new Error('invalid results');
            rows = data.results.map((r) => ({ title: r.title, url: r.url, snippet: r.content }));
          } else rows = duckResults(res.text());
          const seen = new Set();
          return rows.flatMap((r) => {
            const url = webUrl(r.url);
            if (!url || seen.has(url)) return [];
            seen.add(url);
            return [{ title: typeof r.title === 'string' ? r.title : '', url, snippet: typeof r.snippet === 'string' ? r.snippet : '', provider }];
          }).slice(0, Math.max(0, Math.min(30, Number.isFinite(count) ? Math.floor(count) : 10)));
        } catch { /* try the next provider */ }
      }
      throw Object.assign(new Error('search failed'), { code: 'SEARCH_FAILED' });
    },
  };
}

export function searchRoutes(app, { store, search }) {
  const tags = ['search'];
  const human = { sessionOnly: true };
  app.get('/api/v1/search/settings', { schema: { tags } }, () => config(store));
  app.put('/api/v1/search/settings', { config: human, schema: { tags, body: {
    type: 'object', additionalProperties: false, properties: {
      searxng_url: { type: 'string', maxLength: 2048 }, duckduckgo: { type: 'boolean' },
    },
  } } }, (request) => {
    let { searxng_url, duckduckgo } = request.body;
    if (searxng_url !== undefined && searxng_url.trim()) {
      let url;
      try { url = new URL(searxng_url.trim()); } catch { throw httpError(400, 'Invalid SearXNG URL'); }
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw httpError(400, 'Invalid SearXNG URL');
      searxng_url = `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
    } else if (searxng_url !== undefined) searxng_url = '';
    store.tx(() => {
      if (searxng_url !== undefined) setSetting(store, 'search.searxng_url', searxng_url);
      if (duckduckgo !== undefined) setSetting(store, 'search.duckduckgo', duckduckgo ? '1' : '0');
    });
    return config(store);
  });
  app.post('/api/v1/search/test', { config: human, schema: { tags, body: { type: 'object', required: ['query'], additionalProperties: false,
    properties: { query: { type: 'string', minLength: 1, maxLength: 500 } } } } }, async (request, reply) => {
    try { return { results: await search.search(request.body.query) }; }
    catch (err) {
      const code = err.code === 'SEARCH_NOT_CONFIGURED' ? err.code : 'SEARCH_FAILED';
      return reply.code(code === 'SEARCH_NOT_CONFIGURED' ? 400 : 502).send({ error: code });
    }
  });
}
