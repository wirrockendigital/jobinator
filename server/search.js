// Web search, one place in the core (used by scout and company research). Providers in order: SearXNG (the user's own
// instance, the only private address the app may call, and only the one a human entered), then DuckDuckGo (reads the
// result page, off by default). The next provider is only asked when one fails; "nothing found" is a valid answer.
// Queries never contain the user's name, CV or mail content.

/**
 * @typedef {{ title: string, url: string, snippet: string, provider: 'searxng'|'duckduckgo' }} SearchHit
 * @typedef {{ search(query: string, options?: { count?: number }): Promise<SearchHit[]> }} Search
 */

/** @returns {Search} */
export function createSearch({ store, fetch }) {
  return {
    async search() { throw Object.assign(new Error('search not configured'), { code: 'SEARCH_NOT_CONFIGURED' }); },
  };
}
