// Walks /list-your-rental in Chromium against the stub server, on a phone
// and on a desktop:  node tools/list-your-rental/e2e.mjs [folder for pictures]
// A new landlord start to finish (with a photo that fails, a reload halfway,
// the email code and a denied clipboard), a returning one, a second rental
// that needs a card, and a server from before the new listing fields.

import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createStub } from './stub-server.mjs';

const { chromium } = createRequire(`${execSync('npm root -g').toString().trim()}/`)('playwright');
const SHOTS = process.argv[2] || null;
const IMG = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public/img');
const VIEWS = {
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  desktop: { viewport: { width: 1440, height: 900 } },
};
const STRIPE = `window.Stripe = () => ({ elements: () => ({ create: () => { let cb; return { mount(host) { const i = document.createElement('input'); i.id = 'fake-card'; i.placeholder = 'Card number'; i.style.cssText = 'border:0;width:100%;font-size:16px'; i.oninput = () => cb && cb({ complete: i.value.length > 3 }); host.append(i); }, on(_, fn) { cb = fn; }, destroy() {} }; } }), confirmCardSetup: async () => ({}) });`;

let port = 8795;
let passed = 0;
let failed = 0;
const browser = await chromium.launch();

async function scenario(name, view, fn, { clipboard = 'ok' } = {}) {
  const stub = createStub({ port: port += 1 });
  const base = await stub.listen();
  const ctx = await browser.newContext({ ...VIEWS[view], ...(clipboard === 'ok' ? { permissions: ['clipboard-read', 'clipboard-write'] } : {}) });
  await ctx.route('https://js.stripe.com/**', (r) => r.fulfill({ contentType: 'text/javascript', body: STRIPE }));
  if (clipboard === 'denied') await ctx.addInitScript(() => { Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new DOMException('denied', 'NotAllowedError')) } }); document.execCommand = () => false; });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(8000);
  const t = {
    page, stub, base, view,
    url: `${base}/list-your-rental/?api=${base}/api/v1`,
    key: (k) => page.locator(`[data-key="${k}"]`),
    at: (step) => page.waitForSelector(`#list[data-step="${step}"]`),
    set: (o) => fetch(`${base}/__set`, { method: 'POST', body: JSON.stringify(o) }),
    calls: (method, re) => stub.db.log.filter((x) => x.method === method && re.test(x.path)),
    async shot(n, full = true) {
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(wide <= 0, `${n}: the page is ${wide}px too wide`);
      if (!SHOTS) return;
      fs.mkdirSync(SHOTS, { recursive: true });
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(SHOTS, `landlord-${view}-${n}.png`), fullPage: full });
    },
    async seed(body) {
      const r = await (await fetch(`${base}/__seed`, { method: 'POST', body: JSON.stringify(body || {}) })).json();
      await ctx.addInitScript((tok) => { if (!localStorage.getItem('nohm.book.tokens')) localStorage.setItem('nohm.book.tokens', tok); }, JSON.stringify({ accessToken: r.tokens.accessToken, refreshToken: r.tokens.refreshToken }));
      return r;
    },
  };
  try {
    await fn(t);
    assert.deepEqual(errors, [], 'page errors');
    passed += 1;
    console.log(`ok   ${view}: ${name}`);
  } catch (ex) {
    failed += 1;
    console.log(`FAIL ${view}: ${name}\n     ${ex.message.split('\n').slice(0, 6).join('\n     ')}`);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `landlord-${view}-FAILED-${port}.png`), fullPage: true }).catch(() => {});
  } finally {
    await ctx.close();
    await stub.close();
  }
}

async function newLandlord(t) {
  const { page, key, at, stub } = t;
  await page.goto(t.url);
  await at('start');
  assert.equal(await page.locator('h1').innerText(), 'List your rental. Free.');
  await t.shot('01-start');
  await key('start').click();
  await page.getByText('Type the rental’s street address.').waitFor();
  await page.fill('#f-address', '412 Maple');
  await page.locator('.b-match').first().waitFor(); // suggestions before any account
  await t.shot('01b-suggestions');
  await page.locator('.b-match').first().click();
  assert.match(await page.inputValue('#f-address'), /^412 Maple Ave, /);
  assert.equal(await page.locator('.b-match').first().isVisible(), false);
  await key('start').click();
  await at('account');
  assert.equal(stub.db.log.some((x) => /places\/(?!public)|properties|rentals/.test(x.path)), false, 'nothing about the rental is sent before the account');
  await page.waitForSelector('#f-fullName');
  await t.shot('02-account');
  await page.fill('#f-fullName', 'Ana Cole');
  await page.fill('#f-email', 'ana@example.com');
  await page.check('#f-terms');
  await key('start-create').click();
  await at('address');
  await page.locator('.lp-picked b').waitFor(); // picked on the first screen: not asked twice
  await t.shot('03-address');
  await key('add-rental').click();
  await at('prove');
  assert.equal(await page.evaluate(() => localStorage.getItem('nohm.list.start')), null, 'the typed address is taken up once');
  await t.shot('04-prove');
  await page.reload(); // still the code, not a rental it can't save yet
  await at('prove');
  await key('prove-email').click();
  await page.fill('#f-code', '123456');
  await key('prove-check').click();
  await at('home');
  await key('next').click();
  await page.getByText('Pick the bedrooms.').waitFor();
  // One Tab stop, the arrows choose.
  const stops = (label) => page.locator(`[role=radiogroup][aria-label="${label}"] [role=radio][tabindex="0"], [role=radiogroup][aria-labelledby="${label}"] [role=radio][tabindex="0"]`);
  assert.equal(await stops('l-type').count(), 1);
  await key('type-HOUSE').focus();
  await page.keyboard.press('ArrowLeft');
  assert.equal(await page.evaluate(() => document.activeElement.dataset.key), 'type-TOWNHOUSE');
  await page.keyboard.press('ArrowRight');
  assert.equal(await key('type-HOUSE').getAttribute('aria-checked'), 'true');
  assert.equal(await stops('l-type').getAttribute('data-key'), 'type-HOUSE');
  await page.selectOption('#f-beds', '3');
  await page.selectOption('#f-baths', '2');
  await page.fill('#f-sqft', '1,400');
  await t.shot('05-home');
  await key('next').click();
  await at('costs');
  assert.equal(stub.db.listings.length, 0);

  // A reload before the server has a draft: the home's facts are still here.
  await page.reload();
  await at('costs');
  await key('back').click();
  await at('home');
  assert.equal(await page.inputValue('#f-beds'), '3');
  await key('next').click();
  await at('costs');
  await page.fill('#f-rent', '1,450');
  await page.fill('#f-deposit', '1450');
  await key('available-now').click();
  await key('add-fee').click();
  await page.fill('#f-fee-1', 'Trash pickup');
  await key('next').click();
  await page.getByText('Enter the amount.').waitFor();
  await page.fill('#f-fee-1-amount', '25');
  await key('utility-WATER').click();
  await t.shot('06-costs');
  await key('next').click();
  await at('photos');
  assert.equal(stub.db.listings.length, 1, 'one draft');
  const l = stub.db.listings[0];
  assert.deepEqual([l.beds, l.rentCents, l.fees.length, l.utilitiesIncluded], [3, 145000, 1, ['WATER']]);

  // The second of three uploads fails; the others land, and it goes on a second try.
  const files = ['home-960.jpg', 'door-960.jpg', 'renter-960.jpg'].map((f) => path.join(IMG, f));
  assert.equal(await page.getAttribute('#f-photos', 'accept'), 'image/jpeg,image/png,image/webp');
  await page.setInputFiles('#f-photos', files[0]);
  await page.locator('.ly-photo:not(.wait)').waitFor();
  await t.set({ failPhotos: 1 });
  await page.setInputFiles('#f-photos', files.slice(1));
  await page.locator('.ly-photo.bad').waitFor();
  await page.waitForFunction(() => document.querySelectorAll('.ly-photo:not(.bad):not(.wait)').length === 2);
  await t.shot('07-photo-failed');
  await key('photo-again').click();
  await page.waitForFunction(() => document.querySelectorAll('.ly-photo:not(.bad):not(.wait)').length === 3);
  const before = [...l.photos];
  await page.getByLabel('Make photo 2 the cover').click();
  await page.getByText('That’s the cover now.').waitFor();
  assert.equal(l.photos[0], before[1]);
  await t.shot('08-photos');

  // Halfway, the page is reloaded: the same step, everything still there.
  await page.reload();
  await at('photos');
  await page.waitForFunction(() => document.querySelectorAll('.ly-nopic').length === 3); // a draft's photos are private: said to be saved
  await key('next').click();
  await at('amenities');
  await key('amenity-CENTRAL_AIR').click();
  await key('amenity-FENCED_YARD').click();
  await t.shot('09-amenities');
  await key('next').click();
  await at('about');
  await page.fill('#f-description', 'Great yard, no kids please.');
  await key('next').click();
  await page.getByText(/Fair housing/).waitFor();
  await t.shot('10-about-refused');
  await page.fill('#f-description', 'Brick home on a quiet street.\nNew floors and a fenced yard.');
  await key('next').click();
  await at('renters');
  await page.locator('#f-notice').waitFor();
  await key('next').click();
  await page.getByText('Read the notice and tick the box').waitFor();
  await t.shot('11-who-can-apply');
  assert.equal(await page.locator('.lp-count-text').innerText(), 'Step 6 of 7: Who can apply');
  await key('method-NOHM_RECOMMENDED').focus();
  await page.keyboard.press('ArrowDown');
  assert.equal(await page.evaluate(() => document.activeElement.dataset.key), 'method-CUSTOM');
  assert.equal(await stops('Who can apply').getAttribute('data-key'), 'method-CUSTOM');
  await page.selectOption('#f-income', '3');
  await page.fill('#f-other', 'No smoking inside');
  await page.check('#f-notice');
  await t.shot('12-own-requirements');
  await key('next').click();
  await at('preview');
  const saved = [...stub.db.criteria.values()][0];
  assert.deepEqual([saved.method, saved.requirements.income.minIncomeToRent, saved.requirements.other], ['CUSTOM', 3, ['No smoking inside']]);
  await page.getByText('$1,475').first().waitFor(); // the server's monthly total
  await t.shot('13-preview');
  await key('next').click();
  await page.getByText('Tick the box to say you may list this home and agree to the Terms.').waitFor();
  assert.equal(l.status, 'DRAFT');
  await page.check('#f-authority');
}

for (const view of Object.keys(VIEWS)) {
  await scenario('a new landlord, start to live', view, async (t) => {
    await newLandlord(t);
    const { page, key, at, stub } = t;
    // The page isn't up at first: nothing says live.
    await t.set({ page: 503 });
    await key('next').click();
    await at('share');
    await key('check-again').waitFor({ timeout: 15000 });
    assert.equal(await page.getByText('Your rental is live!').count(), 0);
    assert.equal(await key('copy-link').count(), 0);
    await t.shot('14-not-yet');
    await t.set({ page: null });
    await key('check-again').click();
    await page.getByText('Your rental is live!').waitFor();
    assert.equal(t.calls('GET', /^\/r\/[A-Z0-9]{6}$/).length, 0, 'checking the page is not a view');
    assert.deepEqual(t.calls('POST', /\/publish$/)[0].body, { authorityConfirmed: true });
    const link = `${t.base}/r/${stub.db.listings[0].shareCode}`;
    await key('copy-link').click();
    await page.getByText('Link copied.').waitFor();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), link);
    await key('qr').click();
    await page.getByText('Save the QR code').waitFor();
    await t.shot('15-live');
    await key('copy-post').click();
    await page.getByText(/Post copied/).waitFor();
    assert.equal((await page.evaluate(() => navigator.clipboard.readText())).split(link).length, 2);
    assert.equal(await key('flyer').getAttribute('href'), `${link}/flyer`);
    assert.equal(await key('view').getAttribute('href'), link);
    // Another, then another, from the big button (rentals are free: no card).
    stub.db.users[0].card = true;
    for (const unit of ['1', '2']) {
      if (unit === '1') await key('another').click(); else await key('back').click();
      await at('pick');
      await key('add-another').click();
      await at('address');
      await page.fill('#f-address', '19 Oak');
      await page.locator('.b-match').first().click();
      await page.fill('#f-unit', unit);
      await key('add-rental').click();
      await at('home');
    }
    assert.deepEqual(stub.db.properties.map((p) => p.unit || ''), ['', '1', '2']);
    await key('back').click();
    await at('pick');
    await page.locator('[data-key="rental"]', { hasText: '412 Maple' }).click();
    await at('share');
    // Live: its photos show again, from their public copies.
    await key('edit').click();
    await at('preview');
    await page.waitForFunction(() => [...document.querySelectorAll('.ly-strip img')].filter((i) => i.complete && i.naturalWidth > 1).length >= 2);
  });

  await scenario('a returning landlord, and a denied clipboard', view, async (t) => {
    const { page, key, at } = t;
    const { rentals } = await t.seed();
    await page.goto(t.url);
    await at('pick');
    await page.getByText('Continue', { exact: true }).waitFor();
    assert.equal(await page.locator('[data-key=rental]').count(), 3);
    await t.shot('20-pick');
    // The draft opens where it was left: photos and costs done, the rest not.
    await page.locator(`[data-rental="${rentals[1]}"]`).click();
    await at('amenities');
    await page.goBack();
    await at('pick');
    // The live one opens on its link.
    await page.locator(`[data-rental="${rentals[0]}"]`).click();
    await page.getByText('Your rental is live!').waitFor();
    await key('copy-link').click();
    await page.getByText('This browser didn’t let us copy.', { exact: false }).waitFor();
    assert.equal(await page.getByText('Link copied.').count(), 0);
    // The box selects its words just after it appears.
    await page.waitForFunction(() => { const b = document.querySelector('.manual-copy textarea'); return b && b.selectionEnd > b.selectionStart; });
    const sel = await page.evaluate(() => { const b = document.querySelector('.manual-copy textarea'); return b.value.slice(b.selectionStart, b.selectionEnd); });
    assert.match(sel, /\/r\/GHJK2/);
    await t.shot('21-copy-denied');
    // An edit to a live listing goes with the button, not while typing.
    await key('edit').click();
    await at('preview');
    await key('edit-about').click();
    await page.fill('#f-description', 'Three bedrooms, new roof.');
    await page.locator('h1').click();
    assert.equal(t.calls('PATCH', /listings/).length, 0);
    await key('next').click();
    await at('renters');
    assert.equal(t.calls('PATCH', /listings/).length, 1);
  }, { clipboard: 'denied' });

  await scenario('a second rental asks for a card', view, async (t) => {
    const { page, key, at, stub } = t;
    await t.seed();
    await page.goto(t.url);
    await at('pick');
    await key('add-another').click();
    await at('address');
    await page.fill('#f-address', '19 Oak');
    await page.locator('.b-match').first().click();
    await page.fill('#f-unit', '4');
    await key('add-rental').click();
    await at('card');
    await page.getByText('Add a card to finish setting up your rental.', { exact: false }).waitFor();
    await page.fill('#fake-card', '4242');
    await t.shot('30-card');
    await key('save-card').click();
    await at('home');
    const made = stub.db.properties.filter((p) => p.placeId === 'place-oak');
    assert.deepEqual([made.length, made[0].unit], [1, '4']);
    assert.equal(t.calls('POST', /confirm-card$/).length, 1);
    // Someone else's address.
    await key('back').click();
    await at('pick');
    await key('add-another').click();
    await page.fill('#f-address', '7 Taken');
    await page.locator('.b-match').first().click();
    await key('add-rental').click();
    await page.getByText(/already on NOHM under another account/).waitFor();
  });
}

await scenario('an account not confirmed yet: the code first, and typing never moves them', 'phone', async (t) => {
  const { page, key, at, stub } = t;
  const { rentals } = await t.seed({ unproven: true });
  await page.goto(`${t.url}#${rentals[1]}/costs`);
  await at('prove');
  await page.goBack();
  await at('costs');
  const refused = page.waitForResponse((r) => r.request().method() === 'PATCH' && r.status() === 403);
  await page.fill('#f-rent', '1600');
  await page.locator('#f-deposit').focus();
  await refused;
  await page.getByText('Not saved yet').waitFor();
  await page.waitForTimeout(300);
  assert.equal(await page.getAttribute('#list', 'data-step'), 'costs');
  await key('next').click();
  await at('prove');
  await key('prove-email').click();
  await page.fill('#f-code', '123456');
  await key('prove-check').click();
  await at('costs');
  assert.equal(await page.inputValue('#f-rent'), '1600');
  await key('next').click();
  await at('photos');
  assert.equal(stub.db.listings.find((l) => l.propertyId === rentals[1]).rentCents, 160000);
});

await scenario('who can apply won’t load: said, never skipped', 'phone', async (t) => {
  const { page, key, at } = t;
  await t.set({ noCriteria: true });
  const { rentals } = await t.seed();
  await page.goto(t.url);
  await at('pick');
  await page.locator(`[data-rental="${rentals[1]}"]`).click();
  await page.getByText('We couldn’t load who can apply', { exact: false }).waitFor();
  await page.goto(`${t.url}#${rentals[1]}/preview`);
  await page.reload();
  await at('retry');
  await page.getByText('We couldn’t load who can apply', { exact: false }).waitFor();
  await t.set({ noCriteria: false });
  await key('retry').click();
  await at('preview');
  await page.getByText('Choose who can apply.').waitFor();
});

await scenario('an older server, and one that is down', 'phone', async (t) => {
  const { page, key, at, stub } = t;
  await t.set({ older: true });
  const { rentals } = await t.seed();
  await page.goto(`${t.url}#${rentals[2]}/preview`); // a step not reached yet
  await at('home');
  await key('type-CONDO').click();
  await page.selectOption('#f-beds', '1');
  await page.selectOption('#f-baths', '1');
  await key('next').click();
  await at('costs');
  assert.equal(await key('add-fee').count(), 0);
  await page.fill('#f-rent', '900');
  await page.fill('#f-available', '2027-03-01');
  await t.set({ down: true });
  await key('next').click();
  await page.getByText('NOHM didn’t answer just now.', { exact: false }).waitFor();
  await page.reload();
  await at('retry');
  await t.shot('40-server-down');
  await t.set({ down: false });
  await key('retry').click();
  await page.waitForSelector('#list[data-step="photos"], #list[data-step="costs"]');
  await page.goto(`${t.url}#${rentals[2]}/photos`);
  await page.reload();
  await at('photos');
  assert.equal(stub.db.listings.filter((l) => l.propertyId === rentals[2]).length, 1);
  await page.setInputFiles('#f-photos', path.join(IMG, 'home-960.jpg'));
  await page.locator('.ly-photo:not(.wait)').waitFor();
  await key('next').click();
  await at('about');
  await key('next').click();
  await at('preview');
  await page.check('#f-authority');
  await key('next').click();
  await key('open-page').or(key('check-again')).first().waitFor({ timeout: 15000 }); // its page is /l/…, which this stub doesn't have
  assert.equal(await page.getByText('Your rental is live!').count(), 0);
});

await browser.close();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
