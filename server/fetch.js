// Fetching pages from the internet for module quellen (career sites, the BA job search) and anything else that reads
// addresses taken from mails or typed in. Only public addresses: a link in a mail must never reach the NAS, the router
// or anything else on the home network. The address is checked when the connection is made (no DNS rebinding),
// and again after every redirect.
import http from 'node:http';
import https from 'node:https';
import { lookup as dnsLookup } from 'node:dns';
import { BlockList, isIP } from 'node:net';

const LIMIT = 5 * 1024 * 1024;
const TIMEOUT = 15000;
const TOTAL_TIMEOUT = 60000;
const REDIRECTS = 5;

const blocked = new BlockList();
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]]) blocked.addSubnet(net, bits, 'ipv4');
for (const [net, bits] of [['::', 96], ['fc00::', 7], ['fe80::', 10], ['fec0::', 10], ['ff00::', 8],
  ['64:ff9b::', 96], ['64:ff9b:1::', 48], ['2001:db8::', 32], ['2002::', 16]]) blocked.addSubnet(net, bits, 'ipv6');

export const isPublicIp = (ip) => {
  const v4mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)?.[1];
  if (v4mapped) return isPublicIp(v4mapped);
  const family = isIP(ip);
  return family !== 0 && !blocked.check(ip, family === 4 ? 'ipv4' : 'ipv6');
};

// Used by the socket itself, so the address checked is the address connected to.
export function publicLookup(hostname, options, callback) {
  dnsLookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error);
    if (!addresses.length || addresses.some((a) => !isPublicIp(a.address))) {
      return callback(Object.assign(new Error('address not public'), { code: 'ENOTPUBLIC' }));
    }
    return options.all ? callback(null, addresses) : callback(null, addresses[0].address, addresses[0].family);
  });
}

function once(url, { headers = {}, method = 'GET', trustedOrigin, body, limit = LIMIT }) {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    if (!['http:', 'https:'].includes(target.protocol)) return reject(new Error('only http and https'));
    const trusted = trustedOrigin && target.origin === trustedOrigin;
    if (!trusted && isIP(target.hostname.replace(/^\[|\]$/g, '')) && !isPublicIp(target.hostname.replace(/^\[|\]$/g, ''))) {
      return reject(Object.assign(new Error('address not public'), { code: 'ENOTPUBLIC' }));
    }
    const request = (target.protocol === 'https:' ? https : http).request(target, {
      method, lookup: trusted ? dnsLookup : publicLookup, timeout: TIMEOUT, ...(trusted && { agent: false }),
      headers: { 'user-agent': 'Jobinator (job search assistant)', accept: '*/*', ...headers },
    }, (response) => {
      const chunks = [];
      let size = 0;
      response.on('data', (chunk) => {
        size += chunk.length;
        if (size > limit) request.destroy(new Error('response too large'));
        else chunks.push(chunk);
      });
      response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, body: Buffer.concat(chunks) }));
      response.on('error', reject);
    });
    const deadline = setTimeout(() => request.destroy(new Error('timeout')), TOTAL_TIMEOUT);
    request.once('close', () => clearTimeout(deadline));
    request.on('timeout', () => request.destroy(new Error('timeout')));
    request.on('error', reject);
    request.end(body);
  });
}

/**
 * GET a public page. Resolves { url, status, headers, body: Buffer, text() }; rejects on private addresses,
 * other protocols, more than 5 redirects, more than `limit` bytes (5 MB), 15 s of inactivity or 60 s per request.
 * checkUrl(url) runs before every request, redirects included, and throws to refuse one (e.g. a job portal).
 * Another method (POST with a body) is sent once and its redirect is returned, not followed.
 * @param {string} url @param {{ headers?: Record<string, string>, checkUrl?: (url: string) => void, trustedOrigin?: string, method?: string, body?: string | Buffer, limit?: number }} [options]
 */
export async function safeFetch(url, options = {}) {
  let current = url;
  for (let hop = 0; hop <= REDIRECTS; hop++) {
    options.checkUrl?.(current);
    const response = await once(current, options);
    if ((options.method ?? 'GET') === 'GET' && response.status >= 300 && response.status < 400 && response.headers.location) {
      current = new URL(response.headers.location, current).href;
      continue;
    }
    return { ...response, url: current, text: () => response.body.toString('utf8') };
  }
  throw new Error('too many redirects');
}
