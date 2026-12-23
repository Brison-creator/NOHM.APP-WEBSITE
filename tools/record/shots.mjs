// Phone screenshots of /record against the stand-in server:
//   node tools/record/shots.mjs <out dir>
// The empty form's top, the filled form (whole page), the link that no
// longer opens, and the sent screen. iPhone 13 size, 2x. Also checks the
// request the page sends and that nothing runs off the side.

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { server, GOOD, USED } from './stub-server.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const OUT = process.argv[2] || 'record-shots';
const PORT = 8793;
fs.mkdirSync(OUT, { recursive: true });
await new Promise((r) => server.listen(PORT, r));
const base = `http://localhost:${PORT}`;
const url = (t) => `${base}/record/?t=${t}&api=${base}/api/v1`;

// A small real JPEG and PNG, drawn here, and a tiny PDF.
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
const problems = [];
page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error' && !/favicon|config\/web|ERR_|Failed to load resource/.test(m.text())) problems.push(`console: ${m.text()}`); });
// The site's menu asks the real server for /config/web: not from a test.
await page.route(/api\.nohm\.io/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));

const picture = async (w, h, color, type) => Buffer.from((await page.evaluate(([w, h, color, type]) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.fillStyle = color; x.fillRect(0, 0, w, h); x.fillStyle = '#fff'; x.fillRect(w * 0.2, h * 0.2, w * 0.6, h * 0.6); return c.toDataURL(type, 0.9).split(',')[1]; }, [w, h, color, type])), 'base64');
// Let the screen's fade-in finish, and for a whole-page picture keep the bar at the top (it is sticky on the real page).
const settle = async (whole) => { await page.waitForTimeout(450); if (whole) await page.addStyleTag({ content: '.bar{position:static !important}' }); };
const noOverflow = async (name) => { const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth); if (over > 0) problems.push(`${name}: the page is ${over}px wider than the phone`); };

// 1. The empty form, top.
await page.goto(url(GOOD));
await page.waitForSelector('form.r-form');
await page.evaluate(() => document.fonts.ready);
await noOverflow('empty form');
await settle();
await page.screenshot({ path: path.join(OUT, '1-form-empty-top.png') });

// Tapping Send on an empty form marks what is missing.
await page.click('button[type=submit]');
await page.waitForSelector('.b-field.bad');
await settle(true);
await page.screenshot({ path: path.join(OUT, '1b-form-errors.png'), fullPage: true });

// 2. The filled form, whole page.
await page.reload();
await page.waitForSelector('form.r-form');
await page.selectOption('#f-tradeName', 'HVAC');
if ((await page.locator('#f-workedOn option').allTextContents()).join('|') !== 'Choose one|Furnace|AC|Heat pump|Thermostat|Ductwork|Other') problems.push('HVAC did not bring its own list');
await page.selectOption('#f-tradeName', 'PLUMBING');
await page.selectOption('#f-workedOn', 'Water heater');
await page.selectOption('#f-action', 'REPLACED');
await page.fill('#f-issueFound', 'Tank was leaking at the base and the pilot would not stay lit.');
await page.fill('#f-workDone', 'Drained and removed the old 40 gallon tank. Installed a new one, new supply lines and a drip pan. Tested for leaks.');
await page.fill('#f-partsUsed', 'Rheem XG40T06EC36U1, two 3/4 inch braided supply lines');
await page.selectOption('#f-priceRange', '1000_2500');
await page.fill('#f-warranty', '1 year on labor, 6 years on the tank from the maker');
const jpg = await picture(3000, 2000, '#356ca3', 'image/jpeg');
const png = await picture(800, 1400, '#171a20', 'image/png');
await page.setInputFiles('[data-slot=invoice] input[type=file]', [{ name: 'invoice.png', mimeType: 'image/png', buffer: png }, { name: 'receipt.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%stub\n') }]);
await page.waitForSelector('.b-thumb.pdf');
await page.setInputFiles('[data-slot=photos] input[type=file]', [{ name: 'before.jpg', mimeType: 'image/jpeg', buffer: jpg }, { name: 'after.jpg', mimeType: 'image/jpeg', buffer: jpg }]);
await page.waitForFunction(() => document.querySelectorAll('.b-thumb').length === 4);
await page.fill('#f-contractorName', 'Ray Diaz');
await page.fill('#f-businessName', 'Diaz Plumbing');
await page.fill('#f-phone', '5015550134');
await page.fill('#f-email', 'ray@diazplumbing.com');
await page.fill('#f-licenseNumber', 'MP-4471');
await page.locator('#f-licenseNumber').blur();
await noOverflow('filled form');
await settle(true);
await page.screenshot({ path: path.join(OUT, '2-form-filled-full.png'), fullPage: true });
await page.locator('[data-slot=invoice]').scrollIntoViewIfNeeded();
await page.evaluate(() => window.scrollBy(0, -120));
await page.screenshot({ path: path.join(OUT, '2b-attachments.png') });

// 4. Send, and the sent screen.
await page.click('button[type=submit]');
await page.waitForSelector('.r-done');
await noOverflow('sent');
await settle();
await page.screenshot({ path: path.join(OUT, '4-sent.png') });
const join = await page.getAttribute('a.r-web', 'href');
if (join !== '/join/?from=record&name=Ray+Diaz&business=Diaz+Plumbing&phone=5015550134&trade=PLUMBING') problems.push(`join link: ${join}`);
const sent = (await (await fetch(`${base}/__log`)).json()).at(-1);
const want = { tradeName: 'PLUMBING', workedOn: 'Water heater', action: 'REPLACED', phone: '5015550134', contractorName: 'Ray Diaz', priceRange: '1000_2500' };
for (const [k, v] of Object.entries(want)) if (sent.fields[k] !== v) problems.push(`sent ${k}=${sent.fields[k]}`);
if ('submittedAt' in sent.fields) problems.push('the page sent a time of its own');
if (sent.files.map((f) => f.field).join(',') !== 'invoice,invoice,photos,photos') problems.push(`files sent: ${JSON.stringify(sent.files)}`);
const before = sent.files.find((f) => f.filename.startsWith('before'));
console.log('sent files:', sent.files.map((f) => `${f.field}:${f.filename}:${f.type}:${f.size}`).join('  '), '| the 3000px photo was', jpg.length, 'bytes before');
if (!before || before.type !== 'image/jpeg') problems.push('the photo was not sent as a JPEG');

await page.click('.r-nothanks button');
await settle();
await page.screenshot({ path: path.join(OUT, '4b-sent-done.png') });

// 3. The link that no longer opens: the one just used, and one never good.
await page.goto(url(GOOD));
await page.waitForSelector('.r-gone');
await settle();
await page.screenshot({ path: path.join(OUT, '3-link-expired.png') });
await page.goto(url(USED));
await page.waitForSelector('.r-gone');
if (!(await page.textContent('.r-gone')).includes('already been used or has expired')) problems.push('expired wording');
await page.goto(`${base}/record/`);
await page.waitForSelector('.r-gone');

await browser.close();
server.close();
if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
console.log(`ok: screenshots in ${OUT}`);
