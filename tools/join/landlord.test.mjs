// node --test tools/join
// nohm.app/join/landlord: the first screen (what NOHM is, then Google, Apple,
// or a name and an email, as PROPERTY_MANAGER), "See the app first", Google
// from inside Facebook's browser, the two questions, and the counts.
// The setup after it (rental, rent, details, free month) is in
// landlord-setup.test.mjs.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import {
  VARIANT, SIGNUP_METHODS, landlordSource, adTag, stepPing, startPing, QUESTIONS, cleanAnswers, answersFrom, questionLeft, answerPing, signupPing,
  SETUP_STEPS, stepCount, countWords, adLine, DEFAULT_AD_LINE, planPriceWords, FOUNDING_CUTOFF,
} from '../../public/join/lib/landlord.js';
import { inAppBrowser, chromeLink } from '../../public/nohm/google.js';
import { createApi } from '../../public/nohm/api.js';
import { fullNameProblem } from '../../public/nohm/signup.js';

const read = (p) => readFileSync(new URL(`../../public/${p}`, import.meta.url), 'utf8');

test('where a new landlord came from: the ad, Instagram, the handout card, or the site', () => {
  assert.equal(landlordSource('?from=lp-hero', 'utm_source=facebook&utm_campaign=landlords'), 'fb-landlords');
  assert.equal(landlordSource('?fbclid=IwZ1', ''), 'fb-landlords');
  assert.equal(landlordSource('?utm_source=ig', ''), 'ig-landlords');
  assert.equal(landlordSource('?from=card', ''), 'card');
  assert.equal(landlordSource('', ''), 'web');
  assert.equal(landlordSource('?utm_source=instagram', 'utm_source=facebook'), 'ig-landlords', 'the address wins over the tab’s tags');
});

test('Facebook’s and Instagram’s own browsers are told apart from a phone’s browser', () => {
  assert.equal(inAppBrowser('Mozilla/5.0 (Linux; Android 14; SM-S918U) [FB_IAB/FB4A;FBAV/480.0.0.38.109;]'), 'facebook');
  assert.equal(inAppBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) [FBAN/FBIOS;FBAV/480.0]'), 'facebook');
  assert.equal(inAppBrowser('Mozilla/5.0 (iPhone) Instagram 350.0.0'), 'instagram');
  assert.equal(inAppBrowser('Mozilla/5.0 (Linux; Android 14) Chrome/130.0 Mobile Safari/537.36'), null);
});

test('the Chrome link opens this page in Chrome with the ad’s tags, and falls back to it', () => {
  const link = chromeLink({ host: 'nohm.app', pathname: '/join/landlord/', search: '?from=lp-hero' }, 'utm_source=facebook&utm_campaign=landlords');
  assert.equal(link, 'intent://nohm.app/join/landlord/?from=lp-hero&utm_source=facebook&utm_campaign=landlords#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=https%3A%2F%2Fnohm.app%2Fjoin%2Flandlord%2F%3Ffrom%3Dlp-hero%26utm_source%3Dfacebook%26utm_campaign%3Dlandlords;end');
});

test('the page runs the join app as a landlord, kept out of search and frames', () => {
  const page = read('join/landlord/index.html');
  assert.match(page, /<body data-join="landlord">/);
  assert.match(page, /<meta name="robots" content="noindex, follow" \/>/);
  assert.doesNotMatch(page, /rel="canonical"/, 'a noindex page has no canonical');
  assert.match(page, /<script src="\/menu\.js" defer><\/script>/);
  assert.doesNotMatch(read('../public/sitemap.xml'), /join\/landlord/);
  assert.match(readFileSync(new URL('../../customHttp.yml', import.meta.url), 'utf8'), /pattern: '\/join\/landlord\/\*'\n    headers:\n      - key: X-Frame-Options\n        value: DENY/);
  const app = read('join/app.js');
  assert.match(app, /landlord: 'PROPERTY_MANAGER'/);
  // After the account: the setup's first step not done (lib/landlord.js landlordStepFor), not straight to the stores.
  assert.match(app, /if \(MODE === 'landlord'\) return a\.state\.needsSide \? 'add-side' : a\.state\.loadError \? 'retry' : landlord\.landlordStep\(a\);/);
  assert.match(app, /if \(MODE === 'landlord' && signedUp\) landlord\.countSignup\(location\.search\);/);
});

test('the done screen (after the setup) sends them to their phone’s store through /get, and counts nothing personal', () => {
  const ui = read('join/ui/landlord-screens.js');
  assert.match(ui, /href: `\/get\/\?to=\$\{store\}&from=\$\{from\}`/);
  assert.match(ui, /count\(\(src, ad\) => signupPing\(src, ad\), search\);/);
});

// Owner, 2026-12-22. On the last screen since 2026-12-28.
test('the two questions: the owner’s words and tiles, in order', () => {
  assert.deepEqual(QUESTIONS.map((q) => [q.key, q.title, q.options.map((o) => o.label)]), [
    ['rentals', 'How many rentals do you have?', ['1', '2–4', '5–10', 'More than 10', 'None yet']],
    ['pay', 'How do your tenants pay rent now?', ['Cash or check', 'Zelle, Venmo or Cash App', 'Another app', 'I don’t have a tenant yet']],
  ]);
  // What the counts carry: short, with nothing a person typed.
  assert.deepEqual(QUESTIONS.map((q) => [q.ping, q.options.map((o) => o.v)]), [
    ['q_rentals', ['1', '2-4', '5-10', '10plus', 'none']],
    ['q_pay', ['cash', 'zelle', 'app', 'none']],
  ]);
});

test('no count of steps before the account; after it, the rental’s own optional setup of 4', () => {
  assert.deepEqual(SETUP_STEPS, ['address', 'rent', 'details', 'offer']);
  assert.equal(countWords(stepCount('address')), 'Set up your rental (optional): step 1 of 4');
  assert.equal(countWords(stepCount('verify')), 'Set up your rental (optional): step 3 of 4', 'the phone is part of the step that needs it');
  assert.equal(countWords(stepCount('checkout')), 'Set up your rental (optional): step 4 of 4');
  assert.equal(stepCount('account'), null);
  const ui = read('join/ui/landlord-screens.js');
  // Optional means optional: the address, the rent, the unproven phone and the details can each be skipped,
  // and a setup that was skipped is never counted as reaching the end.
  assert.equal(ui.split('[go, skipSetup(a)]').length - 1, 3);
  assert.equal(ui.split('skipSetup(a)').length - 1, 5, 'and on the unproven phone’s screens');
  const cell = slice(ui, 'export function cellScreen(', '/**');
  assert.doesNotMatch(cell, /skip|email:/, 'the cell of an account with none: no way past it');
  assert.match(cell, /'What’s your cell number\?'.*'We text you when a tenant pays or something needs you\.'/s);
  assert.match(ui, /if \(!skipped && !a\.state\.doneCounted\) \{ a\.state\.doneCounted = true; countStep\('done'\); \}/);
});

test('the first screen opens with the line of the ad they tapped', () => {
  const now = new Date('2026-12-25T12:00:00Z');
  const pricing = { rentals: { plan: 7.99 } };
  const line = (ad, p = pricing) => adLine(`?utm_source=facebook&utm_content=${ad}`, '', p, now);
  assert.deepEqual(line('7104-back-direct'), {
    line: '4 rentals. $7,104 a year back in your pocket.',
    note: 'Example: a manager at 10% of $1,500 rent on four rentals is $7,200 a year; NOHM rent collection is $95.88. Payment fees apply.',
  });
  assert.deepEqual(line('1147-autopilot-direct'), {
    line: '11:47 PM. Your tenant needs a plumber. You need sleep.',
    note: 'Autopilot is a paid plan. NOHM pros are limited in some areas for now; you can invite the contractors you already use.',
  });
  for (const ad of ['manager-fee-direct', 'take-back-10-direct']) assert.deepEqual(line(ad), { line: 'Why give a manager 10%?', note: 'Example: a manager at 10% of $1,500 rent is $150 a month. Payment fees apply.' });
  assert.deepEqual(line('repair-call-direct'), { line: 'Tired of the 11 PM repair call?' });
  assert.deepEqual(line('stressful-direct'), { line: 'Own the property. Get your life back.' });
  assert.deepEqual(line('founder-ask-direct'), { line: 'We need your help. Try it for a month and tell us what’s wrong with it.', note: 'We’re a startup company in Arkansas. Keep what you use now and run NOHM next to it.' });
  // No ad, or one the list doesn't know (never its own text on the page): the plain line.
  assert.equal(DEFAULT_AD_LINE.line, 'Own the property. Get your life back.', 'the home page’s own headline');
  for (const s of ['', '?utm_content=', '?utm_content=%3Cb%3Ehi', '?utm_content=constructor']) assert.equal(adLine(s, '', pricing, now), DEFAULT_AD_LINE, s);
  // The tab's tags stand in when the address has none; the address wins.
  assert.equal(adLine('', 'utm_content=stressful-direct', pricing, now).line, 'Own the property. Get your life back.');
  assert.equal(adLine('?utm_content=repair-call-direct', 'utm_content=stressful-direct', pricing, now).line, 'Tired of the 11 PM repair call?');
  // The $7,104 is only true at $7.99 a month: at another price the claim goes.
  assert.equal(line('7104-back-direct', { rentals: { plan: 14.99 } }), DEFAULT_AD_LINE);
});

test('inside Facebook on an iPhone, where Google can’t sign in, the phone is the first and blue way to sign up', () => {
  const account = read('nohm/account.js');
  assert.match(account, /if \(googleBlocked && mode === 'signup' && !a\.state\.phoneSignupOff\) return null;/);
  assert.match(account, /kind: googleBlocked \? 'main' : 'sec', key: 'phone-signup'/);
});

test('the answers: only the tiles’ own values, kept for the tab; the next one not answered', () => {
  assert.deepEqual(cleanAnswers({ rentals: '5-10', pay: '<script>', other: 'x' }), { rentals: '5-10' });
  assert.deepEqual(cleanAnswers(null), {});
  assert.deepEqual(answersFrom('{"rentals":"1","pay":"cash"}'), { rentals: '1', pay: 'cash' });
  for (const bad of ['not json', '', null, 'null', '{"rentals":"999"}']) assert.deepEqual(answersFrom(bad), {});
  assert.equal(questionLeft({}).key, 'rentals');
  assert.equal(questionLeft({ rentals: '1' }).key, 'pay');
  assert.equal(questionLeft({ rentals: '1', pay: 'cash' }), null);
});

test('the answers are counted, never tied to a person: a HEAD with the tile’s value and where they came from', () => {
  assert.equal(answerPing('rentals', '2-4', 'fb-landlords'), '/join/landlord/?step=q_rentals&v=2-4&src=fb-landlords');
  assert.equal(answerPing('pay', 'zelle', ''), '/join/landlord/?step=q_pay&v=zelle&src=web');
  assert.equal(answerPing('pay', 'my landlord is Bob', 'web'), null, 'nothing typed is ever counted');
  assert.equal(answerPing('email', '1', 'web'), null);
  assert.equal(signupPing('card'), '/join/landlord/?signup=done&src=card');
  assert.equal(signupPing(''), '/join/landlord/?signup=done&src=web');
  const ui = read('join/ui/landlord-screens.js');
  // Kept in sessionStorage (never localStorage), and never sent to the server: it has no field for them.
  assert.match(ui, /sessionStorage\.setItem\(ANSWERS_KEY, /);
  assert.doesNotMatch(ui, /localStorage\.setItem\(ANSWERS_KEY/);
  assert.doesNotMatch(ui + read('nohm/api.js'), /heardFrom|answers: readAnswers/);
  assert.match(ui, /fetch\(url, \{ method: 'HEAD', cache: 'no-store', keepalive: true \}\)/);
  // Asked on the last screen, of a new account in its own tab, with tiles and no typing.
  const q = ui.slice(ui.indexOf('function quickQuestions('), ui.indexOf('// What this browser remembers for an account'));
  assert.match(q, /if \(sessionStorage\.getItem\(NEW_KEY\) !== '1'\) return null;/);
  assert.match(q, /h\('button\.lp-tile'/);
  assert.doesNotMatch(q, /h\('input|h\('textarea|h\('select/);
  assert.equal(ui.split('quickQuestions()').length - 1, 2, 'once, on the done screen');
  assert.ok(ui.indexOf('    quickQuestions(),') > ui.indexOf('export function doneScreen'));
});

test('every count says which ad sent it: the address’s utm_content, else the one the tab kept, and only a plain name', () => {
  assert.equal(adTag('?utm_source=facebook&utm_content=stressful-direct&qr=1', 'utm_content=other'), 'stressful-direct');
  assert.equal(adTag('?from=lp-hero', 'utm_source=facebook&utm_content=repair-call-direct'), 'repair-call-direct');
  assert.equal(adTag('', ''), '');
  for (const bad of ['a@b.co', '(555) 010-0000', 'x'.repeat(61), '<b>']) assert.equal(adTag(`?utm_content=${encodeURIComponent(bad)}`, ''), '', bad);
  assert.equal(answerPing('rentals', '1', 'fb-landlords', 'x-direct'), '/join/landlord/?step=q_rentals&v=1&src=fb-landlords&utm_content=x-direct');
  assert.equal(signupPing('fb-landlords', 'x-direct'), '/join/landlord/?signup=done&src=fb-landlords&utm_content=x-direct');
  assert.equal(stepPing('account_seen', 'web', ''), '/join/landlord/?step=account_seen&src=web');
  assert.equal(stepPing('setup_skipped', 'web', 'x-direct'), '/join/landlord/?step=setup_skipped&src=web&utm_content=x-direct');
  assert.equal(startPing('google', 'web', 'x-direct'), '/join/landlord/?step=signup_started&v=google&src=web&utm_content=x-direct');
  assert.equal(startPing('apple', 'web'), '/join/landlord/?step=signup_started&v=apple&src=web');
  assert.equal(startPing('555-0100', 'web'), null, 'only the method');
  // The account screen counts for the landlord page only.
  const app = read('join/app.js');
  assert.equal(app.match(/onSignupShown/g).length, 1);
  assert.equal(app.match(/onSignupStart/g).length, 1);
});

const slice = (src, from, to) => { const i = src.indexOf(from); assert.ok(i >= 0, from); const j = src.indexOf(to, i); assert.ok(j > i, to); return src.slice(i, j); };

// 2026-12-28: 116 people saw the sign-up in a day and none started. It asked for
// a phone number (or "How many rentals do you have?") before saying what NOHM is.
test('one first screen, for every ad and for none: what NOHM is, the app, who made it and the price, before anything is asked for', () => {
  const app = read('join/app.js');
  assert.match(app, /a\.step = a\.state\.user \? firstStep\(\) : 'account';/);
  assert.match(app, /account: \(app\) => accountScreen\(app, \{ role: ROLE, \.\.\.COPY\.landlord, quick: landlord\.firstScreen\(app\) \}\)/);
  assert.doesNotMatch(app + read('join/lib/landlord.js'), /AD_START_ADS|startVariant|questionScreen|entryStep/);
  const ui = read('join/ui/landlord-screens.js');
  const first = slice(ui, 'export function firstScreen(', '// "See the app first"');
  const order = ["'Free landlord app'", 'ad().line', 'WHAT_IT_DOES', 'adScene(a) ||', "'See the app first'", 'whoMadeIt()', "'Free to sign up, no card.'", 'priceNote(a)'].map((x) => first.indexOf(x));
  assert.ok(order.every((n, i) => n > 0 && (!i || n > order[i - 1])), `in order: ${order}`);
  assert.match(ui, /const priceNote = \(a\) => `Rent collection is optional: \$\{planPriceWords\(window\.NOHM_PRICING, a\.now\(\)\)\}\/mo, first month free\.`;/);
  assert.match(ui, /WHAT_IT_DOES = 'NOHM handles rent, leases, applications, repairs and tenant messages from your phone\.';/);
  // The founder: his own photo and what /founder says, nothing made up. No rating: CLAUDE.md keeps it to two pages.
  const who = slice(ui, 'function whoMadeIt()', '/** The account screen’s'.replace('’', "'"));
  const founder = read('founder/index.html');
  assert.match(founder, /After years in the home-service industry/);
  assert.match(founder, /founder-2-240\.jpg" width="96" height="96" alt="Brison McPhail"/);
  assert.match(who, /founder-2-240\.jpg/);
  assert.match(who, /Brison McPhail/);
  assert.doesNotMatch(ui, /[“"][^”"\n]*[”"] ?— ?Brison|★|5 stars|only \d+ left|spots left/);
  // The price in the same view as every "free" on it.
  const look = slice(ui, 'export function lookScreen(', '// ── The two questions');
  assert.match(look, /button\('Sign up free', \{ key: 'look-signup', onClick: back \}\), h\('p\.lp-start-note', `Free to add your rentals\. \$\{priceNote\(a\)\}`\)/);
  assert.match(look, /'Real screens\. The landlord and tenants on them are made up\.'/);
  assert.equal(planPriceWords({ rentals: { plan: 7.99 } }, new Date('2026-12-22T12:00:00Z')), '$7.99');
  assert.equal(planPriceWords({ rentals: { plan: 14.99 } }, new Date('2027-04-01T12:00:00Z')), '$14.99');
  assert.equal(planPriceWords(undefined, new Date(FOUNDING_CUTOFF.getTime() - 1)), '$7.99');
  assert.equal(planPriceWords(null, FOUNDING_CUTOFF), '$14.99');
});

test('the screens "See the app first" shows are the app’s own files', () => {
  const ui = read('join/ui/landlord-screens.js');
  const names = [...slice(ui, 'const LOOK = [', '];').matchAll(/^ {2}\['([a-z-]+)', /gm)].map((m) => m[1]);
  assert.deepEqual(names, ['tenants', 'late-tenant', 'repairs', 'applications', 'money']);
  for (const n of names) for (const ext of ['webp', 'jpg']) assert.ok(existsSync(new URL(`../../public/img/app/landlord-${n}-660.${ext}`, import.meta.url)), n);
});

test('name and email: exactly what the server’s quick sign-up takes; the Terms ticked, the box, no decoy', async () => {
  const sent = [];
  const api = createApi({ post: async (p, body, opts) => { sent.push([p, body, opts]); return {}; }, get: async () => ({}) }, { deviceFields: () => ({ deviceId: 'd', deviceName: 'n', deviceType: 'web', appVersion: 'web-1.0' }) });
  await api.auth.landlordSignup({ fullName: 'Pat Lee', email: 'pat@example.com' }, 'tok');
  await api.auth.googleLandlordSignup('g-token');
  await api.auth.sendPhoneProof('+15015550199');
  await api.auth.checkPhoneProof('+15015550199', '123456');
  await api.auth.checkEmailProof('123456');
  const dev = { deviceId: 'd', deviceName: 'n', deviceType: 'web', appVersion: 'web-1.0' };
  assert.deepEqual(sent.slice(0, 5).map(([p, b]) => [p, b]), [
    ['/auth/landlord-signup', { fullName: 'Pat Lee', email: 'pat@example.com', acceptedTerms: true, ...dev, humanToken: 'tok' }],
    ['/auth/google/landlord-signup', { idToken: 'g-token', ...dev }],
    ['/auth/send-phone-otp', { phoneNumber: '+15015550199' }],
    ['/auth/verify-phone-otp', { phoneNumber: '+15015550199', code: '123456' }],
    ['/users/me/email/verify', { code: '123456' }],
  ]);
  const form = slice(read('nohm/account.js'), 'function startForm()', 'function startWays()');
  assert.match(form, /if \(!tick\.checked\) \{ err\.textContent = 'Tick the box/);
  assert.match(form, /if \(!humanReady\(hc\)\) return;/);
  assert.doesNotMatch(form, /trap/, 'the server refuses the decoy on this route');
  // The names the server takes (full-name.ts).
  for (const ok of ['Pat Lee', 'Cher', 'Mary Ann Smith', 'José Ñ', ' Pat  Lee ']) assert.equal(fullNameProblem(ok), null, ok);
  for (const bad of ['', '  ', '123', null, 'x'.repeat(61), `Pat ${'x'.repeat(61)}`]) assert.ok(fullNameProblem(bad), String(bad));
});

test('the switches are asked once a page, and again after a failed call', async () => {
  let calls = 0;
  const api = createApi({ get: async () => { calls += 1; if (calls === 1) throw new Error('503'); return { landlordQuickSignup: true }; } }, {});
  await assert.rejects(api.features());
  assert.equal((await api.features()).landlordQuickSignup, true);
  await api.features();
  assert.equal(calls, 2);
});

test('the cell: the phone sign-up’s own request, box, decoy and consent; and the first screen while the quick sign-up is off', () => {
  const account = read('nohm/account.js');
  const quick = slice(account, 'function quickForm()', '/** From the first screen');
  assert.match(quick, /hint: SMS_CONSENT/);
  assert.match(quick, /if \(!humanReady\(hc\)\) return;/);
  assert.match(quick, /phoneSignupSendOtp\(start, hc\.token\(\), trap\.fields\(\)\)/);
  assert.match(account, /quick\.intro\(\), quickForm\(\), quickWays\(\), quick\.fine \? quick\.fine\(\) : null, legalLine\(\)/);
  assert.equal(VARIANT, 'first-screen');
  assert.deepEqual(SIGNUP_METHODS, ['phone', 'google', 'apple', 'email']);
  assert.equal(stepPing('first_seen', 'web', ''), '/join/landlord/?step=first_seen&src=web');
  assert.equal(stepPing('look_seen', 'web', ''), '/join/landlord/?step=look_seen&src=web');
  assert.equal(stepPing('link_sent', 'web', ''), '/join/landlord/?step=link_sent&src=web');
});

test('the phone, asked just before the server needs it: why, the texting consent, the email instead, and a way to put it off', () => {
  const v = slice(read('join/ui/landlord-screens.js'), 'export function verifyScreen(', '/** A step the server refused');
  assert.match(v, /'We text you a code, once, before you start a listing or a plan, so renters know it’s really you\.'/);
  assert.match(v, /hint: SMS_CONSENT/);
  assert.match(v, /'Email me a code instead'/);
  assert.match(v, /skip: \(\) => skipSetup\(a\)/);
  assert.equal(v.split('skip()').length - 1, 2, 'on both of its screens');
  // Whatever the page thought, a refusal for want of a phone leads to it.
  const ui = read('join/ui/landlord-screens.js');
  assert.equal(ui.split('if (needsPhone(a, ex)) return;').length - 1, 2, 'the details and the plan');
});
