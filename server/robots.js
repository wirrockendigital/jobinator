// Cache robots rules per fetch implementation and origin.
const caches = new WeakMap();
const DAY = 24 * 60 * 60 * 1000;
const RETRY = 10 * 60 * 1000;
const UNREACHABLE = [{ allow: false, pattern: '/' }];

function parse(text) {
  const groups = [];
  let agents = [], rules = [], hasRules = false;
  const finish = () => { if (agents.length) groups.push({ agents, rules }); agents = []; rules = []; hasRules = false; };
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*([^:#]+)\s*:\s*([^#]*)/.exec(line);
    if (!match) continue;
    const key = match[1].trim().toLowerCase(), value = match[2].trim();
    if (key === 'user-agent') {
      if (hasRules) finish();
      agents.push(value.toLowerCase());
    } else if (['allow', 'disallow'].includes(key) && agents.length) {
      hasRules = true;
      if (value) rules.push({ allow: key === 'allow', pattern: value });
    }
  }
  finish();
  const specific = groups.filter((g) => g.agents.includes('jobinator'));
  return (specific.length ? specific : groups.filter((g) => g.agents.includes('*'))).flatMap((g) => g.rules);
}

export async function robotsAllows(fetch, url) {
  const target = new URL(url);
  let cache = caches.get(fetch);
  if (!cache) caches.set(fetch, cache = new Map());
  let entry = cache.get(target.origin);
  if (!entry || entry.expires <= Date.now()) {
    const promise = (async () => {
      try {
        const response = await fetch(`${target.origin}/robots.txt`, { checkUrl: (value) => {
          if (new URL(value).origin !== target.origin) throw new Error('robots redirect outside origin');
        } });
        // RFC 9309: missing (4xx) means all allowed; unreachable (5xx, network) means all disallowed, and is asked again soon.
        if (response.status >= 500) return UNREACHABLE;
        return response.status === 200 ? parse(response.text()) : [];
      } catch { return UNREACHABLE; }
    })();
    entry = { expires: Date.now() + DAY, promise };
    promise.then((rules) => { if (rules === UNREACHABLE) entry.expires = Date.now() + RETRY; });
    cache.set(target.origin, entry);
  }
  const rules = await entry.promise;
  const path = target.pathname + target.search;
  let winner;
  for (const rule of rules) {
    const end = rule.pattern.endsWith('$');
    const pattern = end ? rule.pattern.slice(0, -1) : rule.pattern;
    const regex = new RegExp('^' + pattern.split('*').map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*') + (end ? '$' : ''));
    const length = pattern.replaceAll('*', '').length;
    if (regex.test(path) && (!winner || length > winner.length || (length === winner.length && rule.allow))) winner = { ...rule, length };
  }
  return winner?.allow ?? true;
}
