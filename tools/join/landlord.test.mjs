// node --test tools/join
// nohm.app/join/landlord: the two tap questions before the account (owner,
// 2026-12-22), the landlord's sign-up (Google, a phone or email, as
// PROPERTY_MANAGER), Google from inside Facebook's browser, and the count.
// The setup after it (rental, rent, details, free month) is in
// landlord-setup.test.mjs.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  landlordSource, QUESTIONS, cleanAnswers, answersFrom, searchWithAnswers, entryStep, answerPing, signupPing,
  STEPS, stepNumber, planPriceWords, FOUNDING_CUTOFF,
} from '../../public/join/lib/landlord.js';
import { inAppBrowser, chromeLink } from '../../public/nohm/google.js';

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
  assert.match(ui, /fetch\(signupPing\(landlordSource\(search, tags\), readAnswers\(\)\), \{ method: 'HEAD'/);
});

// Owner, 2026-12-22 ("just do it like they do ... we need to get some people
// in"): easy tap questions first, the account form LAST.
test('the two questions: the owner’s words and tiles, in order', () => {
  assert.deepEqual(QUESTIONS.map((q) => [q.step, q.title, q.options.map((o) => o.label)]), [
    ['q-rentals', 'How many rentals do you have?', ['1', '2–4', '5–10', 'More than 10', 'None yet']],
    ['q-pay', 'How do your tenants pay rent now?', ['Cash or check', 'Zelle, Venmo or Cash App', 'Another app', 'I don’t have a tenant yet']],
  ]);
  // What the counts carry: short, with nothing a person typed.
  assert.deepEqual(QUESTIONS.map((q) => [q.ping, q.param, q.options.map((o) => o.v)]), [
    ['q_rentals', 'qr', ['1', '2-4', '5-10', '10plus', 'none']],
    ['q_pay', 'qp', ['cash', 'zelle', 'app', 'none']],
  ]);
  // The questions and the account are steps 1 to 3 of 7; the setup follows.
  assert.deepEqual(STEPS.map((s) => s.key), ['q-rentals', 'q-pay', 'account', 'address', 'rent', 'details', 'offer']);
  assert.deepEqual(['q-rentals', 'q-pay', 'account', 'address'].map(stepNumber), [1, 2, 3, 4]);
});

test('someone not signed in starts on the first question not answered, then the account', () => {
  assert.equal(entryStep({}), 'q-rentals');
  assert.equal(entryStep(null), 'q-rentals');
  assert.equal(entryStep({ rentals: '2-4' }), 'q-pay');
  assert.equal(entryStep({ rentals: '2-4', pay: 'zelle' }), 'account');
  assert.equal(entryStep({ rentals: 'lots', pay: 'zelle' }), 'q-rentals', 'an answer the tiles don’t offer is no answer');
});

test('the answers: only the tiles’ own values, kept for the tab, and carried in the address to Chrome', () => {
  assert.deepEqual(cleanAnswers({ rentals: '5-10', pay: '<script>', other: 'x' }), { rentals: '5-10' });
  assert.deepEqual(cleanAnswers(null), {});
  assert.deepEqual(answersFrom('{"rentals":"1","pay":"cash"}', ''), { rentals: '1', pay: 'cash' });
  assert.deepEqual(answersFrom('', '?from=lp-hero&qr=2-4&qp=zelle'), { rentals: '2-4', pay: 'zelle' });
  assert.deepEqual(answersFrom('{"rentals":"1"}', '?qr=2-4&qp=app'), { rentals: '1', pay: 'app' }, 'the tab’s own answer wins');
  assert.deepEqual(answersFrom('not json', '?qr=999'), {});
  assert.equal(searchWithAnswers('?from=lp-hero&utm_source=facebook', { rentals: '2-4', pay: 'zelle' }), '?from=lp-hero&utm_source=facebook&qr=2-4&qp=zelle');
  assert.equal(searchWithAnswers('?qr=1&from=card', { rentals: '10plus' }), '?qr=10plus&from=card');
  assert.equal(searchWithAnswers('', {}), '');
  // Google from Facebook's browser on Android opens this page in Chrome: the answers ride along, so nobody is asked twice.
  const link = chromeLink({ host: 'nohm.app', pathname: '/join/landlord/', search: searchWithAnswers('?from=lp-hero', { rentals: '2-4', pay: 'zelle' }) }, 'utm_source=facebook');
  assert.match(link, /^intent:\/\/nohm\.app\/join\/landlord\/\?from=lp-hero&qr=2-4&qp=zelle&utm_source=facebook#Intent;/);
});

test('the answers are counted, never tied to a person: a HEAD with the tile’s value and where they came from', () => {
  assert.equal(answerPing('rentals', '2-4', 'fb-landlords'), '/join/landlord/?step=q_rentals&v=2-4&src=fb-landlords');
  assert.equal(answerPing('pay', 'zelle', ''), '/join/landlord/?step=q_pay&v=zelle&src=web');
  assert.equal(answerPing('pay', 'my landlord is Bob', 'web'), null, 'nothing typed is ever counted');
  assert.equal(answerPing('email', '1', 'web'), null);
  assert.equal(signupPing('web', { rentals: '2-4', pay: 'zelle' }), '/join/landlord/?signup=done&src=web&qr=2-4&qp=zelle');
  assert.equal(signupPing('card', {}), '/join/landlord/?signup=done&src=card');
  assert.equal(signupPing('', { rentals: 'x' }), '/join/landlord/?signup=done&src=web');
  const ui = read('join/ui/landlord-screens.js');
  // Kept in sessionStorage through sign-up (never localStorage), and never sent to the server: it has no field for them.
  assert.match(ui, /sessionStorage\.setItem\(ANSWERS_KEY, JSON\.stringify\(answers\)\)/);
  assert.doesNotMatch(ui, /localStorage\.setItem\(ANSWERS_KEY/);
  assert.doesNotMatch(ui + read('nohm/api.js'), /heardFrom|answers: readAnswers|qr:|qp:/);
  assert.match(ui, /fetch\(url, \{ method: 'HEAD', cache: 'no-store' \}\)/);
  // Each tile is a button that answers and moves on: no typing on these screens.
  const q = ui.slice(ui.indexOf('export function questionScreen'), ui.indexOf('// ── Loading where the landlord is'));
  assert.match(q, /h\('button\.lp-tile'/);
  assert.doesNotMatch(q, /h\('input|h\('textarea|h\('select/);
  assert.match(q, /onClick: \(\) => \{ keepAnswer\(key, o\.v\); a\.go\(next\); \}/);
});

test('the account comes after the questions, free-led with the price beside it; a signed-in landlord skips the questions', () => {
  const app = read('join/app.js');
  assert.match(app, /a\.step = a\.state\.user \? firstStep\(\) : MODE === 'landlord' \? landlord\.entryStepNow\(\) : 'account';/);
  assert.match(app, /'q-rentals': \(app\) => landlord\.questionScreen\(app, 'rentals'\), 'q-pay': \(app\) => landlord\.questionScreen\(app, 'pay'\), account: \(app\) => accountScreen\(app, \{ role: ROLE, \.\.\.COPY\.landlord \}\)/);
  assert.match(app, /signupTitle: 'Create your free account'/);
  assert.match(app, /signupSub: 'Free to add your rentals\. No card needed to sign up\.'/);
  assert.match(app, /above: \(\) => landlord\.counter\('account'\)/);
  // The price said beside "free": pricing.js's plan, else the founding price until the cutoff, the regular price after.
  assert.equal(planPriceWords({ rentals: { plan: 7.99 } }, new Date('2026-12-22T12:00:00Z')), '$7.99');
  assert.equal(planPriceWords({ rentals: { plan: 14.99 } }, new Date('2027-04-01T12:00:00Z')), '$14.99');
  assert.equal(planPriceWords(undefined, new Date(FOUNDING_CUTOFF.getTime() - 1)), '$7.99');
  assert.equal(planPriceWords(null, FOUNDING_CUTOFF), '$14.99');
  // The account screen itself: Google first, then the phone, then email; Turnstile, the agreements and the texting consent as they were.
  const account = read('nohm/account.js');
  assert.match(account, /if \(mode === 'signup'\) body\.push\(googleRow\(\), phoneSignupButton\(\), signupForm\(\)\);/);
  assert.match(account, /const hc = humanCheck\(a\.webConfig\);/);
  assert.match(account, /hint: SMS_CONSENT/);
  assert.match(account, /By continuing you agree to NOHM’s /);
  assert.match(account, /h\('a\.b-btn\.sec\.b-google-out', \{ href: chromeLink\(location, tags\) \}, 'Continue with Google'\)/);
});
