import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { chromium } from 'playwright-core';
import { isPublicIp } from '../../fetch.js';
import { publicHost } from './proxy.js';

export async function publicUrl(value, resolve = lookup, open) {
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return false;
    const host = publicHost(url.hostname, open);
    if (!host) return false;
    const addresses = isIP(host) ? [{ address: host }] : await resolve(host, { all: true });
    return addresses.length > 0 && addresses.every(({ address }) => isPublicIp(address));
  } catch { return false; }
}

// What a page shows, for the suggestion and the snapshot file.
async function snapshot(page) {
  const title = await page.title();
  const text = (await page.locator('body').innerText()).slice(0, 30000);
  const jobPostings = await page.locator('script[type="application/ld+json"]').allTextContents();
  const height = await page.evaluate(() => Math.min(document.documentElement.scrollHeight, 10000));
  const png = await page.screenshot({ clip: { x: 0, y: 0, width: 1280, height: Math.max(1, height) } });
  return { url: page.url(), title, text, png, jobPostings: jobPostings.flatMap((s) => { try { return [JSON.parse(s)]; } catch { return []; } }) };
}

const CAPTCHA_REQUEST = /recaptcha|hcaptcha\.com|challenges\.cloudflare\.com|turnstile/i;
const ELEMENTS = 'a[href],button,input,select,textarea,[role=button],[role=link],[role=tab],[role=checkbox]';
// Runs in the page: marks up to 80 visible controls with data-j3 and reads what the AI needs to choose one.
function readPage(selector) {
  document.querySelectorAll('[data-j3]').forEach((e) => e.removeAttribute('data-j3'));
  const visible = (e) => {
    const r = e.getBoundingClientRect(), css = getComputedStyle(e);
    return r.width > 0 && r.height > 0 && css.visibility !== 'hidden' && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
  };
  const elements = [...document.querySelectorAll(selector)].filter((e) => visible(e) && e.type !== 'hidden').slice(0, 80).map((e, i) => {
    e.setAttribute('data-j3', String(i + 1));
    const tag = e.tagName.toLowerCase();
    const label = (e.getAttribute('aria-label') || e.innerText || e.placeholder || e.getAttribute('name') || e.value || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    return { id: i + 1, kind: e.getAttribute('role') || tag, type: (e.getAttribute('type') || '').toLowerCase(), autocomplete: (e.getAttribute('autocomplete') || '').toLowerCase(),
      name: `${e.getAttribute('name') ?? ''} ${e.id ?? ''}`.trim(), label, href: tag === 'a' ? e.href : undefined, textarea: !!e.form?.querySelector('textarea') };
  });
  return { text: document.body.innerText.slice(0, 6000), elements };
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
        return await snapshot(page);
      } finally { await context.close(); }
    },
    // A visible session: one page the person sees and the AI drives. hooks: { open(host), guard(url, redirect) → boolean, count(url) → boolean, blocked() }.
    // guard runs for every navigation of the main page, count for scripted POSTs (xhr/fetch); blocked for a captcha or an HTTP 403/429.
    async session({ open, guard, count, blocked }) {
      const browser = await connect();
      const proxy = process.env.JOBINATOR_BROWSER_PROXY;
      const context = await browser.newContext({
        viewport: { width: 1280, height: 800 }, serviceWorkers: 'block', acceptDownloads: false,
        ...(proxy && { proxy: { server: proxy } }),
      });
      let page;
      try {
        await context.route('**/*', async (route) => {
          const request = route.request(), url = request.url();
          if (!await publicUrl(url, lookup, open)) return route.abort();
          if (CAPTCHA_REQUEST.test(url)) blocked();
          if (request.method() === 'POST' && ['xhr', 'fetch'].includes(request.resourceType()) && !await count(url)) return route.abort();
          if (!request.isNavigationRequest() || request.frame().parentFrame()) return route.continue();
          if (request.frame().page() !== page) { // a popup or new tab: open its address in the main page instead
            await route.abort();
            request.frame().page().close().catch(() => {});
            page.goto(url).catch(() => {});
            return;
          }
          if (await guard(url)) await route.continue();
          else await route.abort();
        });
        await context.routeWebSocket(/.*/, (socket) => socket.close());
        page = await context.newPage();
        page.setDefaultTimeout(8000);
        // route() sees only the first address of a redirect chain: check each later hop here (it is already requested, so undo it).
        page.on('request', async (request) => {
          if (!request.redirectedFrom() || !request.isNavigationRequest() || request.frame() !== page.mainFrame()) return;
          if (!await guard(request.url(), true)) { await page.goBack().catch(() => {}); }
        });
        page.on('response', (response) => { if (response.request().isNavigationRequest() && response.frame() === page.mainFrame() && [403, 429].includes(response.status())) blocked(); });
      } catch (error) { await context.close(); throw error; }
      const settle = () => page.waitForLoadState('domcontentloaded', { timeout: 8000 }).then(() => page.waitForLoadState('networkidle', { timeout: 2000 })).catch(() => {});
      const element = (id) => page.locator(`[data-j3="${Number(id)}"]`);
      return {
        async goto(url) { await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 20000 }).catch(() => {}); await settle(); },
        where: async () => ({ url: page.url(), title: await page.title().catch(() => '') }),
        async state() { return { url: page.url(), title: await page.title(), ...await page.evaluate(readPage, ELEMENTS) }; },
        async click(id) { await element(id).click({ timeout: 5000 }); await settle(); },
        async type(id, text, enter) { await element(id).fill(text, { timeout: 5000 }); if (enter) { await page.keyboard.press('Enter'); await settle(); } },
        async clickAt(x, y) { await page.mouse.click(x, y); await settle(); },
        async typeText(text) { await page.keyboard.type(text); },
        async key(key) { await page.keyboard.press(key); await settle(); },
        async scroll(dy) { await page.mouse.wheel(0, dy); },
        async back() { await page.goBack({ waitUntil: 'domcontentloaded' }).catch(() => {}); await settle(); },
        frame: () => page.screenshot({ type: 'jpeg', quality: 60 }),
        snapshot: () => snapshot(page),
        close: () => context.close().catch(() => {}),
      };
    },
    async close() { if (connection) await (await connection).close(); },
  };
}
