// The /rentals headless run, against tools/rentals/stub-server.mjs:
//   SHOTS=<dir> node tools/rentals/e2e.mjs
// Starts the stub three times (search on, switched off, no human check),
// walks the search at phone and desktop size (the ZIP page, a pasted
// ZIP+4, a shared and an old address, filters, List / Map, pages, empty,
// a bad ZIP, Back to the same homes and place), a listing's page (tabs,
// costs, Share and Copy link, a refused clipboard, Contact with the spam
// checks' formTrap, the phone's bottom bar) and "coming soon", and saves
// screenshots to SHOTS when it is set. Map tiles come from
// OpenStreetMap; without internet the map shows its pins on gray.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
let chromium;
try {
  ({ chromium } = require('playwright'));
} catch {
  ({ chromium } = require(path.join(execSync('npm root -g').toString().trim(), 'playwright')));
}

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ON = 8790;
const OFF = 8791;
const NO_HUMAN = 8792;
const shots = process.env.SHOTS ? path.resolve(process.env.SHOTS) : null;
if (shots) fs.mkdirSync(shots, { recursive: true });

function stub(port, env = {}) {
  const p = spawn(process.execPath, [path.join(HERE, 'stub-server.mjs'), String(port)], { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'inherit'] });
  return new Promise((resolve) => p.stdout.once('data', () => resolve(p)));
}
const servers = [await stub(ON), await stub(OFF, { STUB_RENTALS: 'off' }), await stub(NO_HUMAN, { STUB_TURNSTILE: 'off' })];
const page = (port, q) => `http://localhost:${port}/rentals/${q}${q.includes('?') ? '&' : '?'}api=http://localhost:${port}/api/v1`;
const log = () => fetch(`http://localhost:${ON}/__log`).then((r) => r.json());

const launch = { executablePath: process.env.CHROME || undefined };
const browser = await chromium.launch(launch);
const DESKTOP = { viewport: { width: 1440, height: 900 } };
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };

async function snap(p, name, full = false) {
  if (!shots) return;
  await p.waitForTimeout(400);
  await p.screenshot({ path: path.join(shots, `${name}.png`), fullPage: full });
}
async function open(ctxOpts, url, init, { clock = true } = {}) {
  const ctx = await browser.newContext({ ...ctxOpts, permissions: ['clipboard-read', 'clipboard-write'] });
  // Cloudflare's Turnstile script, stood in for: a box that passes at once.
  await ctx.route('https://challenges.cloudflare.com/**', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      // Like the real widget, a reset solves again (tokens work once).
      body: 'window.turnstile={render:function(h,o){h.textContent="I am human (stub)";window.__ts=o;setTimeout(function(){o.callback("stub-token")},0);return 1},reset:function(){setTimeout(function(){window.__ts.callback("stub-token")},0)}};',
    }),
  );
  // The fixtures' dates ("Available Nov 1") are read against this day, not
  // the day the run happens to be on. Timers keep running.
  if (clock) await ctx.clock.setFixedTime(new Date('2026-09-15T15:00:00Z'));
  if (init) await ctx.addInitScript(init);
  const p = await ctx.newPage();
  const errors = [];
  p.asked = [];
  p.on('request', (q) => p.asked.push(q.url()));
  p.on('pageerror', (e) => errors.push(String(e)));
  await p.goto(url);
  return { p, ctx, errors };
}
async function settle(p) {
  await p.waitForFunction(() => !document.querySelector('.r-loading'));
  await p.waitForLoadState('networkidle').catch(() => {});
}
const cards = (p) => p.locator('.r-grid .r-card:not(.r-card--example)');
/** What a page has asked for, the browser's cache included. (Not performance entries: the fixed clock stands in for performance.) */
const mapCode = (p) => p.asked.filter((u) => /leaflet|ui\/map\.js/.test(u)).length;
const searches = (p) => p.asked.filter((u) => u.includes('/listings/public?')).length;
const noStray = async (p) => {
  const text = await p.textContent('#rentals');
  const bare = await p.evaluate(() => {
    const walk = document.createTreeWalker(document.getElementById('rentals'), NodeFilter.SHOW_TEXT);
    const out = [];
    while (walk.nextNode()) if (/^(null|undefined|NaN|false)$/.test(walk.currentNode.data.trim())) out.push(walk.currentNode.parentElement.className);
    return out;
  });
  assert.deepEqual(bare, [], 'a stray null on the page');
  assert.ok(!/\bnull\b|\bundefined\b|NaN/.test(text), `stray value: ${text.slice(0, 300)}`);
};

try {
  // ── Search, desktop ─────────────────────────────────────────
  {
    const { p, ctx, errors } = await open(DESKTOP, page(ON, '?zip=72701'));
    await settle(p);
    assert.equal(await p.inputValue('#r-zip'), '72701', '?zip= fills the box');
    assert.equal(await cards(p).count(), 4);
    assert.equal(new URL(p.url()).pathname + new URL(p.url()).search, '/rentals/zip/72701', 'an old ?zip= link becomes the ZIP’s address');
    assert.equal(await p.textContent('h1'), 'Rentals in 72701');
    assert.equal(await p.textContent('.r-status'), 'Fayetteville, AR · 4 rentals');
    const first = cards(p).first();
    assert.equal(await first.locator('.r-rent').textContent(), '$1,550/mo');
    assert.equal(await first.locator('.r-facts').textContent(), '4 Beds · 2 Baths · 1,720 Sqft');
    assert.equal(await first.locator('.r-street').textContent(), '412 Maple Ave');
    assert.equal(await first.locator('.r-place').textContent(), 'Fayetteville, AR 72701');
    assert.deepEqual(await first.locator('.r-card-actions a').allTextContents(), ['Apply', 'Message']);
    assert.equal(await first.locator('.r-card-actions a').first().getAttribute('href'), `http://localhost:${ON}/r/MPK4X7#apply`);
    assert.equal(await first.locator('.r-btn:not(.sec)').count(), 1, 'one blue button per card');
    await noStray(p);
    await snap(p, 'rentals-search-desktop');
    // The carousel: Next shows the second photo.
    await first.hover();
    await first.locator('.r-car-next').click();
    await p.waitForFunction(() => document.querySelector('.r-card .r-car-count').textContent.startsWith('2 /'));
    // Filters live in the address bar.
    await p.selectOption('select[name="beds"]', '2');
    await settle(p);
    assert.match(p.url(), /beds=2/);
    assert.equal(await cards(p).count(), 3);
    await p.selectOption('select[name="pets"]', 'cats');
    await settle(p);
    assert.match(p.url(), /pets=cats/);
    assert.equal(await cards(p).count(), 1, 'cats OK with 2+ beds: 7 Ridge Rd');
    await p.click('.r-pill-btn');
    await p.selectOption('select[name="sort"]', 'rent');
    await settle(p);
    assert.match(p.url(), /sort=rent/);
    await p.click('text=Clear filters');
    await settle(p);
    assert.equal(await cards(p).count(), 4);
    // Map: pins at the listings' own points (one has none). Its code loads on the tap.
    assert.equal(mapCode(p), 0, 'no map code before Map is tapped');
    await p.click('.r-toggle button:has-text("Map")');
    await p.waitForSelector('.leaflet-container');
    await p.waitForTimeout(600);
    assert.equal(await p.locator('path.leaflet-interactive').count(), 3, 'three of four have a point');
    assert.match(await p.textContent('.r-results'), /1 of these has no map location yet/);
    assert.match(p.url(), /view=map/);
    await snap(p, 'rentals-search-map-desktop');
    await p.locator('path.leaflet-interactive').first().click();
    await p.waitForSelector('.leaflet-popup .r-pop');
    await snap(p, 'rentals-search-map-popup-desktop');
    // A bad ZIP, then one with nothing listed.
    await p.fill('#r-zip', '123');
    await p.click('.r-search-btn');
    assert.equal(await p.textContent('#r-zip-err'), 'Enter a 5-digit ZIP code.');
    await snap(p, 'rentals-search-bad-zip-desktop');
    await p.click('.r-toggle button:has-text("List")');
    assert.equal(await cards(p).count(), 4, 'back to List without asking again');
    await p.fill('#r-zip', '72702');
    await p.click('.r-search-btn');
    await settle(p);
    assert.equal(await p.textContent('.r-empty-title'), 'No rentals in 72702 right now');
    assert.deepEqual(await p.locator('.r-empty button').allTextContents(), ['Change ZIP']);
    assert.equal(await cards(p).count(), 0);
    // Under it, examples: each says so, and none can be applied for or messaged.
    assert.match(await p.textContent('.r-examples'), /These are examples, not real rentals\./);
    assert.equal(await p.locator('.r-card--example').count(), 6);
    assert.equal(await p.locator('.r-card--example .r-example-tag').count(), 6);
    assert.deepEqual(new Set(await p.locator('.r-card--example .r-card-actions a').allTextContents()), new Set(['See the example']));
    assert.equal(await p.getAttribute('meta[name="robots"]', 'content'), 'noindex,follow');
    await noStray(p);
    await snap(p, 'rentals-search-empty-desktop');
    await p.click('text=Change ZIP');
    assert.equal(await p.evaluate(() => document.activeElement.id), 'r-zip');
    // Filters that leave none say it's the filters.
    await p.fill('#r-zip', '72701');
    await p.keyboard.press('Enter');
    await settle(p);
    await p.selectOption('select[name="maxRent"]', '750');
    await settle(p);
    assert.equal(await p.textContent('.r-empty-title'), 'No rentals in 72701 match your filters right now');
    assert.equal(await p.locator('.r-examples').count(), 0, 'no examples when it’s the filters');
    await p.click('.r-empty button:has-text("Clear filters")');
    await settle(p);
    assert.equal(await cards(p).count(), 4);
    // An example's own page: says so first, nothing to apply for or message, never indexed.
    await p.goto(page(ON, '?l=example-ranch'));
    await p.waitForSelector('.r-example-notice');
    assert.match(await p.textContent('.r-example-notice'), /This is an example home, not a real rental\./);
    assert.equal(await p.locator('form.r-contact, .r-eho, .r-share').count(), 0);
    assert.deepEqual(await p.locator('.r-ov-actions a').allTextContents(), ['List your rental on NOHM']);
    assert.equal(await p.locator('.r-ov-actions a').getAttribute('href'), '/list-your-rental');
    assert.match(await p.textContent('#contact'), /no landlord to message and can’t be applied for/);
    assert.match(await p.textContent('#location'), /An example home has no address\./);
    assert.equal(await p.getAttribute('meta[name="robots"]', 'content'), 'noindex,follow');
    assert.match(await p.title(), /^Example home · /);
    await noStray(p);
    await snap(p, 'rentals-example-desktop');
    assert.ok(!(await log()).some((r) => /listings\/public\/example-/.test(r.path)), 'the server is never asked about an example');
    const asked = (await log()).filter((r) => r.path.startsWith('/api/v1/listings/public?'));
    assert.ok(asked.every((r) => /zip=\d{5}/.test(r.path) && /pageSize=24/.test(r.path)), 'every search sends a ZIP and 24 a page');
    assert.deepEqual(errors, []);
    await ctx.close();
  }

  // ── Search, phone ───────────────────────────────────────────
  {
    const { p, ctx, errors } = await open(PHONE, page(ON, '?zip=72701'));
    await settle(p);
    assert.equal(await cards(p).count(), 4);
    const box = await cards(p).first().boundingBox();
    assert.ok(box.width > 340 && box.width <= 390, `full width on a phone (${box.width})`);
    const wide = await p.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(wide <= 390, `no sideways scroll (${wide})`);
    await snap(p, 'rentals-search-phone');
    assert.deepEqual(errors, []);
    await ctx.close();
  }

  // ── A phone: the ZIP page, a pasted ZIP+4, a shared address, pages, Back ──
  for (const [size, opts] of [['phone', PHONE], ['desktop', DESKTOP]]) {
    const { p, ctx, errors } = await open(opts, page(ON, ''));
    await p.waitForSelector('#rentals.r-quiet');
    assert.equal(await p.textContent('h1'), 'Find your next home.');
    assert.equal(await p.locator('#rentals input').count(), 1, 'one field');
    assert.deepEqual(await p.locator('#rentals button:visible').allTextContents(), ['Search'], 'one button');
    assert.equal(await p.getAttribute('#r-zip', 'inputmode'), 'numeric');
    await snap(p, `rentals-landing-${size}`);
    // Pasted, with its +4: the first five, the zero kept.
    await p.focus('#r-zip');
    await p.evaluate(() => navigator.clipboard.writeText('02108-1234'));
    await p.keyboard.press('ControlOrMeta+v');
    assert.equal(await p.inputValue('#r-zip'), '02108-1234', 'the box takes all of it');
    await p.click('.r-search-btn');
    await settle(p);
    assert.equal(new URL(p.url()).pathname, '/rentals/zip/02108');
    assert.equal(await p.inputValue('#r-zip'), '02108');
    assert.equal(await p.textContent('h1'), 'Rentals in 02108');
    assert.equal(await p.textContent('.r-status'), 'Boston, MA · 24+ rentals', 'more follow: never a made-up total');
    assert.ok((await p.evaluate(() => document.documentElement.scrollWidth)) <= opts.viewport.width, 'no sideways scroll');
    await snap(p, `rentals-02108-${size}`);
    // Page 2, filters, then a home and Back: the same homes, the same place, the server not asked again.
    await p.click('.r-pager button:has-text("Next")');
    await settle(p);
    assert.equal(await cards(p).count(), 3);
    assert.equal(await p.textContent('.r-status'), 'Boston, MA · Page 2');
    assert.equal(await p.evaluate(() => window.scrollY), 0, 'a new page starts at its top');
    await p.goBack();
    await settle(p);
    assert.equal(await cards(p).count(), 24);
    assert.ok(await p.evaluate(() => window.scrollY) > 1000, 'Back from page 2: still at the pager');
    await p.selectOption('select[name="beds"]', '1');
    await settle(p);
    assert.equal(new URL(p.url()).search, '?beds=1');
    for (const back of ['browser', 'link']) {
      const card = cards(p).nth(9);
      await card.scrollIntoViewIfNeeded();
      const y = await p.evaluate(() => window.scrollY);
      assert.ok(y > 500, `scrolled (${y})`);
      const asks = searches(p);
      const from = p.asked.length;
      const slug = await card.getAttribute('data-slug');
      await card.locator('.r-card-link').click();
      await p.waitForSelector('.r-overview');
      assert.ok(p.asked.slice(from).some((u) => u.endsWith(`/listings/public/${slug}`)));
      if (back === 'browser') await p.goBack();
      else await p.click('.r-back');
      await p.waitForSelector('.r-grid .r-card:not(.r-skel)');
      await p.waitForTimeout(300);
      assert.equal(new URL(p.url()).pathname + new URL(p.url()).search, '/rentals/zip/02108?beds=1', back);
      const now = await p.evaluate(() => window.scrollY);
      assert.ok(Math.abs(now - y) <= 4, `${back}: the same place (${y} then ${now})`);
      assert.ok(await cards(p).nth(9).isVisible());
      assert.equal(searches(p), asks, `${back}: the same homes, not asked for again`);
      if (back === 'browser') await snap(p, `rentals-back-${size}`);
    }
    // Back through the searches, to the one question.
    await p.goBack(); // the listing
    await p.waitForSelector('.r-overview');
    for (let i = 0; i < 6 && !(await p.locator('#rentals.r-quiet').count()); i++) {
      await p.goBack();
      await p.waitForSelector('.r-overview, .r-hero .r-h1');
      await p.waitForTimeout(150);
    }
    await p.waitForSelector('#rentals.r-quiet');
    assert.equal(await p.textContent('h1'), 'Find your next home.');
    assert.deepEqual(errors, []);
    await ctx.close();
  }

  // ── A reload asks again, and keeps the place ────────────────
  {
    const { p, ctx, errors } = await open(PHONE, page(ON, '?zip=02108'), null, { clock: false });
    await settle(p);
    await p.evaluate(() => window.scrollTo(0, 3000));
    await p.waitForTimeout(400);
    const asks = searches(p);
    await p.reload();
    await p.waitForSelector('.r-grid .r-card:not(.r-skel)');
    assert.equal(searches(p), asks + 1);
    assert.equal(await p.evaluate(() => window.scrollY), 3000);
    assert.deepEqual(errors, []);
    await ctx.close();
  }

  // ── Shared and odd addresses, opened cold at the deeper path ─
  for (const [opts, size] of [[PHONE, 'phone'], [DESKTOP, 'desktop']]) {
    const at = (rest) => `http://localhost:${ON}/rentals/zip/${rest}${rest.includes('?') ? '&' : '?'}api=http://localhost:${ON}/api/v1`;
    const { p, ctx, errors } = await open(opts, at('02108?beds=2&sort=rent_desc'));
    const missed = [];
    p.on('response', (r) => { if (r.status() >= 400 && r.url().startsWith(`http://localhost:${ON}`)) missed.push(r.url()); });
    await settle(p);
    assert.equal(await p.inputValue('#r-zip'), '02108');
    assert.equal(await p.textContent('.r-status'), 'Boston, MA · 13 rentals match your filters');
    assert.equal(await p.inputValue('select[name="beds"]'), '2');
    assert.equal(await p.locator('meta[property="og:url"]').getAttribute('content'), `http://localhost:${ON}/rentals/zip/02108`);
    await snap(p, `rentals-filters-${size}`);
    for (const [rest, want] of [['02108-1234', '/rentals/zip/02108'], ['02108/', '/rentals/zip/02108']]) {
      await p.goto(at(rest));
      await settle(p);
      assert.equal(new URL(p.url()).pathname, want, rest);
      assert.equal(await cards(p).count(), 24);
    }
    await p.goto(at('7202'));
    await p.waitForSelector('#rentals.r-quiet');
    assert.equal(await p.textContent('#r-zip-err'), 'Enter a 5-digit ZIP code.');
    assert.equal(await p.inputValue('#r-zip'), '7202');
    await p.goto(at('72022'));
    await settle(p);
    assert.equal(await p.textContent('.r-empty-title'), 'No rentals in 72022 right now');
    await snap(p, `rentals-empty-${size}`);
    assert.deepEqual(missed, [], 'every file loads at the deeper path');
    assert.deepEqual(errors, []);
    await ctx.close();
  }

  // ── Share and Copy link: said only when it happened ─────────
  for (const [opts, size] of [[PHONE, 'phone'], [DESKTOP, 'desktop']]) {
    const short = `http://localhost:${ON}/r/MPK4X7`;
    {
      const { p, ctx, errors } = await open(opts, page(ON, '?l=412-maple-ave-a1b2c3'));
      await p.click('text=Copy link');
      await p.waitForSelector('#r-toast.show');
      assert.equal(await p.textContent('#r-toast'), 'Link copied');
      assert.equal(await p.evaluate(() => navigator.clipboard.readText()), short, 'the server’s short link');
      await snap(p, `rentals-copied-${size}`);
      // No fees or short link from an older server: this page's own address.
      await p.goto(page(ON, '?l=88-college-ave-2b-d4e5f6'));
      await p.click('text=Copy link');
      await p.waitForSelector('#r-toast.show');
      assert.equal(await p.evaluate(() => navigator.clipboard.readText()), `http://localhost:${ON}/rentals/?l=88-college-ave-2b-d4e5f6`);
      await noStray(p);
      await snap(p, `rentals-older-server-${size}`, true);
      assert.deepEqual(errors, []);
      await ctx.close();
    }
    {
      const refuse = () => { navigator.clipboard.writeText = () => Promise.reject(new DOMException('no', 'NotAllowedError')); navigator.share = undefined; };
      const { p, ctx, errors } = await open(opts, page(ON, '?l=412-maple-ave-a1b2c3'), refuse);
      for (const button of ['text=Copy link', '.r-ov-actions .r-share:has-text("Share")']) {
        await p.click(button);
        await p.waitForSelector('dialog[open] .r-link-box');
        assert.equal(await p.inputValue('.r-link-box'), short);
        assert.equal(await p.evaluate(() => { const i = document.activeElement; return i.value.slice(i.selectionStart, i.selectionEnd); }), short, 'selected, ready to copy');
        assert.equal(await p.locator('#r-toast').count(), 0, 'never "Link copied"');
        if (button === 'text=Copy link') await snap(p, `rentals-clipboard-denied-${size}`);
        await p.click('dialog button');
        await p.waitForSelector('dialog', { state: 'detached' });
      }
      assert.deepEqual(errors, []);
      await ctx.close();
    }
    {
      const sheet = () => { window.shared = []; navigator.share = (d) => { window.shared.push(d); return window.closeIt ? Promise.reject(new DOMException('x', 'AbortError')) : Promise.resolve(); }; };
      const { p, ctx } = await open(opts, page(ON, '?l=412-maple-ave-a1b2c3'), sheet);
      await p.click('.r-ov-actions .r-share:has-text("Share")');
      assert.deepEqual(await p.evaluate(() => window.shared), [{ title: '412 Maple Ave', url: short }]);
      await p.evaluate(() => { window.closeIt = true; });
      await p.click('.r-ov-actions .r-share:has-text("Share")');
      await p.waitForTimeout(100);
      assert.equal(await p.locator('#r-toast, dialog').count(), 0, 'closing the sheet is not a copy');
      await ctx.close();
    }
  }

  // ── A rental's page, desktop ────────────────────────────────
  {
    const { p, ctx, errors } = await open(DESKTOP, page(ON, '?l=412-maple-ave-a1b2c3'));
    await p.waitForSelector('.r-overview');
    assert.equal(await p.textContent('.r-rent-big'), '$1,550/mo');
    assert.deepEqual(await p.locator('.r-tabs a').allTextContents(), ['Overview', 'Highlights', 'Contact', 'About', 'Costs & Fees', 'Amenities', 'Requirements', 'Location']);
    assert.deepEqual(await p.locator('#highlights .r-chips li').allTextContents(), ['House', 'Dogs OK', '12-month lease', '1,720 sq ft', 'Available Nov 1']);
    assert.equal(await p.textContent('.r-ov-main .r-avail'), '$1,595/mo with required fees');
    assert.deepEqual(await p.locator('#costs h3').allTextContents(), ['Each month', 'To move in', 'To apply']);
    assert.deepEqual(await p.locator('#costs dt').allTextContents(), [
      'Monthly rent', 'Lawn care', 'Total each month', 'Storage room', 'Utilities included',
      'First month’s rent', 'Security deposit', 'Cleaning', 'Total to move in', 'Pet deposit', 'Application fee',
    ]);
    assert.deepEqual(await p.locator('#costs dt.total + dd').allTextContents(), ['$1,595', '$3,250']);
    assert.match(await p.textContent('#costs'), /Water, Trash/);
    assert.deepEqual(await p.locator('#amenities h3').allTextContents(), ['Inside', 'Outside', 'Parking', 'Amenities', 'The home', 'Lease', 'Pets']);
    assert.match(await p.textContent('#amenities'), /Washer and dryer.*New key no words/);
    assert.match(await p.textContent('#requirements'), /What the landlord asks for.*2\.5 times the rent/);
    assert.equal(await p.inputValue('#c-message'), "Hello, I'd like more information about 412 Maple Ave.");
    assert.match(await p.textContent('#about'), /View more/);
    // Its own address as canonical and share link, indexed while live.
    const head = await p.evaluate(() => ({
      canonical: document.querySelector('link[rel="canonical"]').href,
      og: document.querySelector('meta[property="og:url"]').content,
      ogTitle: document.querySelector('meta[property="og:title"]').content,
      robots: document.querySelector('meta[name="robots"]').content,
    }));
    assert.deepEqual(head, {
      canonical: `http://localhost:${ON}/rentals/?l=412-maple-ave-a1b2c3`,
      og: `http://localhost:${ON}/rentals/?l=412-maple-ave-a1b2c3`,
      ogTitle: '412 Maple Ave · $1,550/mo | NOHM Rentals',
      robots: 'index,follow',
    });
    // The tab for the section in view: aria-current="location", on one only.
    assert.equal(await p.getAttribute('.r-tabs a[aria-current]', 'aria-current'), 'location');
    assert.equal(await p.locator('.r-tabs a[aria-current]').count(), 1);
    assert.ok(!(await p.textContent('body')).match(/School|Walk Score|Places Nearby|Getting Around/i), 'no third-party sections');
    await noStray(p);
    await snap(p, 'rentals-listing-desktop');
    await p.click('.r-tabs a:has-text("Contact")');
    await p.waitForTimeout(500);
    assert.equal(await p.getAttribute('.r-tabs a[aria-current]', 'aria-current'), 'location');
    assert.equal(await p.textContent('.r-tabs a[aria-current]'), 'Contact');
    assert.equal(await p.locator('.r-tabs a[aria-current]').count(), 1);
    await p.waitForSelector('.r-contact .b-human:not([hidden])');
    await snap(p, 'rentals-listing-contact-desktop');
    // Send a message (Not now).
    await p.fill('#c-firstName', 'Ana');
    await p.fill('#c-lastName', 'Ruiz');
    await p.fill('#c-email', 'ana@example.com');
    await p.click('.r-contact button[type="submit"]');
    await p.waitForSelector('.r-done:not([hidden])');
    assert.match(await p.textContent('.r-done'), /Message sent\./);
    await noStray(p);
    const sent = (await log()).filter((r) => r.path.endsWith('/inquire')).pop();
    assert.deepEqual(Object.keys(sent.body).sort(), ['email', 'firstName', 'formTrap', 'humanToken', 'lastName', 'message', 'requestApplication'].sort());
    assert.equal(sent.body.humanToken, 'stub-token');
    assert.equal(sent.body.requestApplication, false);
    // The spam checks: the decoy left empty, whole ms on screen.
    assert.deepEqual(Object.keys(sent.body.formTrap).sort(), ['hp', 'ms']);
    assert.equal(sent.body.formTrap.hp, '');
    assert.ok(Number.isInteger(sent.body.formTrap.ms) && sent.body.formTrap.ms > 0, `ms on screen (${sent.body.formTrap.ms})`);
    assert.ok((await log()).every((r) => r.path.endsWith('/inquire') || !(r.body && 'formTrap' in r.body)), 'only the inquiry carries formTrap');
    // The Location map waits for a tap.
    await p.click('.r-tabs a:has-text("Location")');
    await p.waitForTimeout(400);
    assert.equal(mapCode(p), 0, 'no map code before Show map is tapped');
    await p.click('text=Show map');
    await p.waitForSelector('#location .leaflet-container');
    await p.waitForTimeout(500);
    await snap(p, 'rentals-listing-location-desktop');
    assert.deepEqual(errors, []);
    await ctx.close();
  }

  // ── A rental's page, phone: the bottom bar and applying ─────
  {
    const { p, ctx, errors } = await open(PHONE, page(ON, '?l=412-maple-ave-a1b2c3'));
    await p.waitForSelector('.r-overview');
    assert.ok(await p.locator('.r-dock').isVisible(), 'the bottom bar on phones');
    assert.deepEqual(await p.locator('.r-dock a').allTextContents(), ['Request to Apply', 'Send Message']);
    assert.equal(await p.locator('.r-dock a').first().getAttribute('href'), `http://localhost:${ON}/r/MPK4X7#apply`);
    const wide = await p.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(wide <= 390, `no sideways scroll (${wide})`);
    await snap(p, 'rentals-listing-phone');
    await p.evaluate(() => document.getElementById('costs').scrollIntoView());
    await snap(p, 'rentals-costs-phone');
    await p.evaluate(() => document.getElementById('amenities').scrollIntoView());
    await snap(p, 'rentals-amenities-phone');
    await p.evaluate(() => window.scrollTo(0, document.getElementById('about').offsetTop - 120));
    await p.waitForTimeout(300);
    await snap(p, 'rentals-listing-dock-phone');
    await p.click('.r-dock a:has-text("Send Message")');
    await p.waitForTimeout(500);
    await snap(p, 'rentals-listing-contact-phone');
    // Asking for the application shows the registered texting note, and needs a phone.
    await p.check('input[name="requestApplication"][value="yes"]');
    assert.ok(await p.locator('.r-consent').isVisible());
    assert.equal(await p.textContent('.r-consent'), 'By applying you agree to get texts from NOHM about this application. Msg frequency varies. Msg & data rates may apply. Reply STOP to opt out, HELP for help.');
    await p.fill('#c-firstName', 'Ann');
    await p.fill('#c-lastName', 'Applies');
    await p.click('.r-contact button[type="submit"]');
    assert.match(await p.textContent('#c-phone-err'), /comes by text/);
    await snap(p, 'rentals-listing-contact-apply-phone');
    // An application that doesn't start is said so, never "sent".
    await p.fill('#c-phone', '(501) 555-0100');
    await p.fill('#c-firstName', 'Fail');
    await p.click('.r-contact button[type="submit"]');
    await p.waitForFunction(() => /didn’t start/.test(document.querySelector('.r-form-err').textContent));
    assert.ok(await p.locator('.r-done').isHidden());
    await snap(p, 'rentals-listing-contact-failed-phone');
    await p.fill('#c-firstName', 'Ann');
    await p.click('.r-contact button[type="submit"]');
    await p.waitForSelector('.r-done:not([hidden])');
    assert.equal(await p.locator('.r-done a').getAttribute('href'), `http://localhost:${ON}/rental-application/stub-application-token`);
    assert.deepEqual(errors, []);
    await ctx.close();
  }

  // ── No "I'm human" check on the server: questions only ─────
  {
    const { p, ctx, errors } = await open(PHONE, page(NO_HUMAN, '?l=412-maple-ave-a1b2c3'));
    await p.waitForSelector('.r-overview');
    await p.waitForFunction(() => document.querySelector('.r-choice').hidden);
    assert.ok(await p.locator('text=To apply, tap Request to Apply.').isVisible());
    await p.fill('#c-firstName', 'Ana');
    await p.fill('#c-lastName', 'Ruiz');
    await p.fill('#c-email', 'ana@example.com');
    await p.click('.r-contact button[type="submit"]');
    await p.waitForSelector('.r-done:not([hidden])');
    assert.deepEqual(errors, []);
    await ctx.close();
  }

  // ── The spam checks: one decoy, out of sight; a filled one and a throwaway email are refused in the server's words ──
  {
    const { p, ctx, errors } = await open(PHONE, page(NO_HUMAN, '?l=412-maple-ave-a1b2c3'));
    await p.waitForSelector('.r-contact');
    const d = await p.$$eval('input[name=nohm_extra_field]', (els) => els.map((el) => {
      const wrap = el.closest('[aria-hidden="true"]');
      return { inForm: Boolean(el.closest('form.r-contact')), hidden: Boolean(wrap), display: wrap && getComputedStyle(wrap).display, offScreen: el.getBoundingClientRect().right <= 0, tabindex: el.getAttribute('tabindex'), autocomplete: el.getAttribute('autocomplete') };
    }));
    assert.deepEqual(d, [{ inForm: true, hidden: true, display: 'block', offScreen: true, tabindex: '-1', autocomplete: 'off' }]);
    const wide = await p.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(wide <= 390, `the decoy adds no sideways scroll (${wide})`);
    await p.fill('#c-firstName', 'Ana');
    await p.fill('#c-lastName', 'Ruiz');
    await p.fill('#c-email', 'ana@example.com');
    await p.evaluate(() => { document.querySelector('input[name=nohm_extra_field]').value = 'buy now'; });
    await p.click('.r-contact button[type="submit"]');
    await p.waitForFunction(() => /Wait a moment, then try again/.test(document.querySelector('.r-form-err').textContent));
    assert.ok(await p.locator('.r-done').isHidden(), 'never "sent"');
    await p.evaluate(() => { document.querySelector('input[name=nohm_extra_field]').value = ''; });
    await p.fill('#c-email', 'ana@mailinator.com');
    await p.click('.r-contact button[type="submit"]');
    await p.waitForFunction(() => /Throwaway addresses/.test(document.querySelector('#c-email-err').textContent));
    assert.equal(await p.textContent('.r-form-err'), '', 'said at the email field');
    await snap(p, 'rentals-contact-bad-email-phone');
    await p.fill('#c-email', 'ana@example.com');
    await p.click('.r-contact button[type="submit"]');
    await p.waitForSelector('.r-done:not([hidden])');
    assert.deepEqual(errors, []);
    await ctx.close();
  }

  // ── Gone, and switched off ──────────────────────────────────
  {
    const { p, ctx } = await open(PHONE, page(ON, '?l=gone-listing-x1'));
    await p.waitForSelector('.r-gone');
    assert.match(await p.textContent('.r-gone'), /no longer listed/);
    assert.equal(await p.getAttribute('meta[name="robots"]', 'content'), 'noindex,follow', 'a gone listing isn’t indexed');
    await ctx.close();
  }
  // The menu, /renters and /landlords link /rentals only while it's on.
  for (const [port, live] of [[ON, true], [OFF, false]]) {
    const { p, ctx } = await open(DESKTOP, `http://localhost:${port}/renters/?api=http://localhost:${port}/api/v1`);
    await p.waitForFunction(() => document.querySelector('[data-rentals="soon"]').hidden !== document.querySelector('[data-rentals="live"]').hidden);
    await p.waitForTimeout(200);
    assert.equal(await p.locator('main [data-rentals="live"]').isVisible(), live, `renters live line (${live})`);
    assert.equal(await p.locator('main [data-rentals="soon"]').isVisible(), !live, `renters soon line (${live})`);
    await p.click('.menu-btn');
    await p.waitForTimeout(300);
    assert.equal(await p.locator('#site-menu a[href="/rentals"]').isVisible(), live, `menu entry (${live})`);
    if (!live) await snap(p, 'rentals-menu-off-desktop');
    await p.goto(`http://localhost:${port}/landlords/?api=http://localhost:${port}/api/v1`);
    await p.waitForTimeout(400);
    assert.equal(await p.locator('main [data-rentals="live"]').isVisible(), live, `landlords live line (${live})`);
    assert.equal(await p.locator('main [data-rentals="soon"]').isVisible(), !live, `landlords soon line (${live})`);
    await ctx.close();
  }
  {
    const { p, ctx, errors } = await open(PHONE, page(OFF, '?zip=72701'));
    await p.waitForSelector('.r-soon');
    assert.match(await p.textContent('#rentals'), /Rentals are coming soon\./);
    assert.equal(await p.locator('#r-zip').count(), 0, 'no search while off');
    await snap(p, 'rentals-soon-phone');
    assert.deepEqual(errors, []);
    await ctx.close();
  }
  console.log('rentals e2e: ok');
} finally {
  await browser.close();
  for (const s of servers) s.kill();
}
