import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { chromium } from 'playwright-core';
import { isPublicIp } from '../../fetch.js';
import { publicHost } from './proxy.js';

export async function publicUrl(value, resolve = lookup) {
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return false;
    const host = publicHost(url.hostname);
    if (!host) return false;
    const addresses = isIP(host) ? [{ address: host }] : await resolve(host, { all: true });
    return addresses.length > 0 && addresses.every(({ address }) => isPublicIp(address));
  } catch { return false; }
}

export function createBrowser(ws) {
  let connection;
  async function connect() {
    if (!connection) {
      connection = chromium.connect(ws).catch((error) => { connection = null; throw error; });
      const browser = await connection;
      browser.on('disconnected', () => { connection = null; });
    }
    return connection;
  }
  return {
    async capture(url) {
      const browser = await connect();
      const proxy = process.env.JOBINATOR_BROWSER_PROXY;
      const context = await browser.newContext({
        viewport: { width: 1280, height: 900 }, serviceWorkers: 'block',
        ...(proxy && { proxy: { server: proxy } }),
      });
      try {
        // Routes are an early check. The proxy checks the socket destination, including after redirects.
        await context.route('**/*', async (route) => {
          if (await publicUrl(route.request().url())) await route.continue();
          else await route.abort();
        });
        await context.routeWebSocket(/.*/, (socket) => socket.close());
        const page = await context.newPage();
        page.setDefaultTimeout(20000);
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 20000 });
        await page.waitForLoadState('networkidle', { timeout: 3000 }).catch(() => {});
        const title = await page.title();
        const text = (await page.locator('body').innerText()).slice(0, 30000);
        const jobPostings = await page.locator('script[type="application/ld+json"]').allTextContents();
        const height = await page.evaluate(() => Math.min(document.documentElement.scrollHeight, 10000));
        const png = await page.screenshot({ clip: { x: 0, y: 0, width: 1280, height: Math.max(1, height) } });
        return { url: page.url(), title, text, png, jobPostings: jobPostings.flatMap((s) => { try { return [JSON.parse(s)]; } catch { return []; } }) };
      } finally { await context.close(); }
    },
    async close() { if (connection) await (await connection).close(); },
  };
}
