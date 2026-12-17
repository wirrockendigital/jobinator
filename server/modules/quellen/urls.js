const portalHosts = {
  linkedin: /(^|\.)linkedin\.com$/i,
  indeed: /(^|\.)indeed\.(?:[a-z]{2,3}|(?:co|com)\.[a-z]{2})$/i,
  stepstone: /(^|\.)stepstone\.(?:[a-z]{2,3}|(?:co|com)\.[a-z]{2})$/i,
  xing: /(^|\.)xing\.com$/i,
};

export const portalFor = (host) => Object.keys(portalHosts).find((key) => portalHosts[key].test(host.replace(/\.$/, '')));

export function webUrl(value, base) {
  if (typeof value !== 'string' || !value.trim()) return;
  try {
    const url = new URL(value, base);
    if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) return url;
  } catch { /* Invalid external URL. */ }
}

export function careerUrl(value) {
  const url = webUrl(String(value));
  if (!url || portalFor(url.hostname)) throw new Error('sourceInvalidUrl');
  return url;
}
