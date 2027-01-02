// nohm.app/go/free: the landlord ad page that SHOWS what a landlord gets when
// they sign up free, each with the app's own screen (owner, 2026-12-23: "we
// need a hook", "the point is we give free shit away", "don't you think you
// need to show people that", "should we put how do we offer this free to
// you?"). Wording follows CLAUDE.md's "Landlord pages lead with free": the
// button to /join/landlord is "Sign up free", the rent-collection price is in
// the same view as every button, nothing is free "forever", and the page
// promises nothing the app doesn't do (NOHM fills in a notice; the landlord
// delivers it).  Run: node --test tools/free/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const PUBLIC = new URL('../../public/', import.meta.url);
const read = (p) => readFileSync(new URL(p, PUBLIC), 'utf8');
const page = read('go/free/index.html');
const landlords = read('go/landlords/index.html');
const report = readFileSync(new URL('../ads/report.py', import.meta.url), 'utf8');
// What a visitor reads: no head, styles, scripts or comments; tags and entities out.
const words = page
  .replace(/<head>[\s\S]*?<\/head>|<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<!--[\s\S]*?-->/g, ' ')
  .replace(/<\/?(span|a|b)\b[^>]*>/g, '')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&rsquo;/g, '’').replace(/&ldquo;/g, '“').replace(/&rdquo;/g, '”').replace(/&trade;/g, '™').replace(/&copy;/g, '©').replace(/&amp;/g, '&')
  .replace(/\s+/g, ' ');

const PRICE_LINE = 'No card to sign up. Rent collection is extra if you want it: $7.99/month. Unlimited rentals. First 7 days free.';
const LEGAL = 'The notices and forms are tools to help you get the paperwork done. General information, not legal advice. NOHM isn’t a law firm. Check your state’s current law, or ask a local attorney, before you serve or file anything.';

test('kept out of search, the sitemap and the menu', () => {
  assert.match(page, /<meta name="robots" content="noindex, follow" \/>/);
  assert.doesNotMatch(page, /rel="canonical"|property="og:/);
  assert.doesNotMatch(read('sitemap.xml'), /\/go\/free/);
  assert.doesNotMatch(read('menu.js'), /\/go\/free/);
});

test('the same top bar and footer as /go/landlords', () => {
  assert.ok(page.includes('<header class="bar"><a href="/">NOHM</a><span class="role">landlord</span></header>'));
  assert.ok(landlords.includes('<header class="bar"><a href="/">NOHM</a><span class="role">landlord</span></header>'));
  for (const bit of ['<span>NOHM&trade; &copy; 2027</span>', 'Equal Housing Opportunity', '<a href="/privacy">Privacy</a>', '<a href="/terms">Terms</a>', '<a href="/support">Support</a>']) {
    assert.ok(page.includes(bit), bit);
    assert.ok(landlords.includes(bit), bit);
  }
  assert.match(page, /<meta name="theme-color" content="#ffffff" \/>/);
  assert.match(page, /<script src="\/menu\.js" defer><\/script>/);
});

test('the top, word for word: the kicker, the headline, the seven things, one button, the price line', () => {
  const hero = page.slice(page.indexOf('<section data-seen="hero">'), page.indexOf('</section>'));
  assert.match(hero, /<p class="tag">Free landlord app<\/p>/);
  assert.match(hero, /<h1>Sign up free and get all of this\.<\/h1>/);
  assert.equal((page.match(/<h1[ >]/g) || []).length, 1);
  const items = [...hero.matchAll(/<li>([^<]*)<\/li>/g)].map((m) => m[1].replace(/&rsquo;/g, '’'));
  assert.deepEqual(items, [
    'Your state’s landlord notices, filled in for you',
    'Rental applications by text link',
    'Rental listings',
    'Tenant messages',
    'Repair requests and tracking',
    'NOHM reads your lease for you',
    'Landlord laws for your state',
  ]);
  assert.equal((hero.match(/class="btn/g) || []).length, 1);
  assert.match(hero, /<a class="btn btn--big" href="\/join\/landlord\/\?from=free-hero">Sign up free<\/a>/);
  // No picture and no store badge at the top: the list and the button fit a phone's first screen.
  assert.doesNotMatch(hero, /<img|store-badge/);
  assert.ok(hero.replace(/<[^>]+>/g, '').includes(PRICE_LINE), 'the price line under the button');
  // The number comes from pricing.js, as everywhere.
  assert.match(hero, /<span data-rental="plan">\$7\.99<\/span>\/month\. Unlimited rentals\. First 7 days free\./);
  assert.match(read('pricing.js'), /^\s*plan:\s*7\.99/m);
});

test('"How is this free?" comes right after the top, word for word', () => {
  const at = page.indexOf('<section class="how" data-seen="how">');
  assert.ok(at > 0 && at < page.indexOf('data-seen="notices"'), 'before the first feature');
  assert.equal(page.slice(page.indexOf('</section>') + 10, at).trim(), '', 'directly under the top');
  const how = page.slice(at, page.indexOf('</section>', at));
  assert.match(how, /<h2>How is this free\?<\/h2>/);
  const lines = [...how.matchAll(/<li>([\s\S]*?)<\/li>/g)].map((m) => m[1].replace(/<[^>]+>/g, ''));
  assert.deepEqual(lines, [
    'NOHM gets paid when you choose rent collection: $7.99/month. Unlimited rentals. First 7 days free.',
    'Rent paid by bank has a $7 fee a payment. NOHM keeps about $2 of it.',
    'Applications are free for you, and free for your applicant to fill in. Your applicant pays for the background and credit check.',
    'You pay only for repairs you book, and you see the price first.',
    'Everything in the list above works without rent collection. No ads. No spam.',
  ]);
  // Each is a fact /go/landlords already states in "What's the catch?".
  for (const fact of ['NOHM keeps about $2', 'Applications are free for you, and free for your applicant to fill in. Your applicant pays for the background and credit check.', 'you see the price first', 'None. No spam.']) {
    assert.ok(landlords.replace(/<[^>]+>/g, '').includes(fact), fact);
  }
});

test('one part per thing they get, in the list’s order, each with the app’s own screen', () => {
  const parts = [...page.matchAll(/<section class="feature" data-seen="([a-z]+)">\s*<h2>([^<]*)<\/h2>/g)].map((m) => [m[1], m[2].replace(/&rsquo;/g, '’')]);
  assert.deepEqual(parts, [
    ['notices', 'Your state’s landlord notices, filled in for you.'],
    ['applications', 'Rental applications by text link.'],
    ['listings', 'Rental listings.'],
    ['messages', 'Tenant messages.'],
    ['repairs', 'Repair requests and tracking.'],
    ['lease', 'NOHM reads your lease for you.'],
    ['laws', 'Landlord laws for your state.'],
  ]);
  for (const [key] of parts) {
    const at = page.indexOf(`data-seen="${key}"`);
    const part = page.slice(at, page.indexOf('</section>', at));
    assert.match(part, /<img /, `${key}: a picture`);
    assert.match(part, /<p>[^<]{20,}/, `${key}: a sentence`);
  }
  assert.ok(words.includes('Every picture is the app itself on sample data. Names, addresses and amounts are made up.'));
});

test('every picture exists, is lazy, has its size and real alt text', () => {
  const imgs = [...page.matchAll(/<img [^>]*>/g)].map((m) => m[0]);
  assert.ok(imgs.length >= 7, `${imgs.length} pictures`);
  for (const img of imgs) {
    const src = img.match(/src="([^"]+)"/)[1];
    assert.ok(src.startsWith('/go/free/img/'), src);
    assert.ok(existsSync(new URL(src.slice(1), PUBLIC)), `${src} is missing`);
    assert.match(img, /loading="lazy"/, src);
    assert.match(img, /width="\d+" height="\d+"/, src);
    assert.ok((img.match(/alt="([^"]*)"/) || [])[1].length > 30, `${src}: alt text`);
  }
  for (const m of page.matchAll(/srcset="([^"]+)"/g)) assert.ok(existsSync(new URL(m[1].slice(1), PUBLIC)), `${m[1]} is missing`);
});

test('every button goes to the landlord sign-up, marked free-*, with the price under the first', () => {
  const btns = [...page.matchAll(/<a class="btn[^"]*" href="([^"]+)">([^<]*)<\/a>(?:\s*<p class="hero-note">([\s\S]*?)<\/p>)?/g)];
  assert.equal(btns.length, (page.match(/class="btn/g) || []).length, 'every button');
  assert.deepEqual(btns.map((b) => b[1]), ['/join/landlord/?from=free-hero', '/join/landlord/?from=free-mid', '/join/landlord/?from=free-mid2', '/join/landlord/?from=free-end']);
  for (const b of btns) {
    assert.match(b[1], /^\/join\/landlord\/\?from=free-[a-z0-9]+$/);
    assert.equal(b[2], 'Sign up free');
  }
  // Said once, under the first button (owner, 2027-01-02: repeated, it "seems begging").
  assert.deepEqual(btns.map((b) => (b[3] || '').replace(/<[^>]+>/g, '')), [PRICE_LINE, '', '', '']);
  // Nothing else on the page leads to a sign-up or a download.
  assert.doesNotMatch(page, /href="\/get\/|store-badge|Download Now|Get NOHM/);
  // The ad's tags ride along to the sign-up.
  assert.match(page, /'utm_source', 'utm_medium', 'utm_campaign', 'utm_content'/);
  assert.match(page, /a\[href\^="\/join\/landlord\/\?from=free-"\]/);
});

test('"What costs money" repeats the facts on /go/landlords, no price of its own', () => {
  const at = page.indexOf('data-seen="costs"');
  const costs = page.slice(at, page.indexOf('</section>', at));
  assert.match(costs, /<h2>What costs money\.<\/h2>/);
  const theirs = landlords.replace(/\s+/g, ' ');
  for (const fact of [
    'Tenants pay by bank, straight to your account. NOHM takes no part of the rent. Each bank payment has a <span data-price="ACH_RENT_FEE">$7</span> fee: the tenant pays it, or you can. About $5 of it is the bank processor&rsquo;s cost, and NOHM keeps about $2.',
    'If a tenant&rsquo;s bank payment is returned, the bank&rsquo;s return fee (about $4) is taken from your next payout.',
    'Applications are free for you, and free for your applicant to fill in. Your applicant pays for the background and credit check.',
    'You pay only for repairs and walkthroughs you book, and you see the price first.',
    'Optional, <span data-price="RENTAL_AUTOPILOT_PER_RENTAL_MONTHLY">$19.99</span> a month per rental. It answers your tenants and handles repairs up to a limit you set.',
    'You don&rsquo;t need one to sign up or to add your rentals. You add it when you invite a contractor to a job. It&rsquo;s charged for repairs you approve, work you book, and NOHM Autopilot if you turn it on. If you start your plan on the web, it is also charged for the plan after your 7 free days.',
    'locked for 24 months when you join before <span data-rental-date="regularFrom">March 20, 2027</span> (the founding price), then <span data-rental="regular">$14.99</span> a month, for as many rentals as you add. The first 7 days are free, and you can cancel any time.',
  ]) {
    assert.ok(costs.includes(fact), `costs: ${fact.slice(0, 40)}`);
    assert.ok(theirs.includes(fact), `/go/landlords: ${fact.slice(0, 40)}`);
  }
  // Every dollar figure on the page is one /go/landlords shows.
  const known = new Set(landlords.match(/\$\d[\d,.]*\d|\$\d/g));
  for (const d of page.match(/\$\d[\d,.]*\d|\$\d/g)) assert.ok(known.has(d), `${d} is not a price on /go/landlords`);
  assert.match(page, /<script src="\/pricing\.js"><\/script>/);
  assert.match(page, /<script src="\/for\/live\.js" defer><\/script>/);
});

test('the notices and forms are tools, not legal advice: under the notices and by the footer', () => {
  assert.equal(words.split(LEGAL).length - 1, 2);
  const at = page.indexOf('data-seen="notices"');
  const notices = page.slice(at, page.indexOf('</section>', at));
  assert.match(notices, /<p class="legal" role="note">The notices and forms are tools/);
  assert.match(page.slice(page.indexOf('<footer>')), /<p class="legal" role="note">The notices and forms are tools/);
  // The two sentences are the site's own: the ad page's answer and the forms hub's note.
  assert.ok(landlords.includes('They&rsquo;re tools to help you get the paperwork done.'));
  assert.ok(read('landlords/forms/index.html').includes('General information, not legal advice. NOHM isn&rsquo;t a law firm. Check your state&rsquo;s current law, or ask a local attorney, before you serve or file anything.'));
  // NOHM fills it in; the landlord delivers it.
  assert.ok(words.includes('NOHM fills it in from your lease and makes the finished PDF. You check every field, then print it and deliver it yourself.'));
  assert.ok(words.includes('NOHM does not write your lease.'));
  assert.ok(words.includes('It is general information, not legal advice.'));
});

test('nothing the app doesn’t do, and nothing CLAUDE.md forbids', () => {
  const BANNED = [
    /legal documents?/i, /free lease/i, /verif(y|ied|ies)/i, /we send/i,
    /NOHM (sends|serves|delivers|mails|files)|(sent|served|delivered|filed) for you|we (serve|deliver|file)/i,
    /free forever|forever|free for good|always free|free for life|free for landlords/i,
    /free to use|no (monthly fee|subscription)|free rent collection|rent collection (is|are|stays) free/i,
    /#1|cheapest|lowest price|\d[\d,]* (landlords|users|downloads)|stars?\b|rated|reviews?\b|testimonial/i,
    /income|checks? (their )?banks?|free (screening|background|credit)|screens? (your )?tenants/i,
    /\$7\.99[^.]*(per rental|for every rental|a rental)/i,
    /Certn|Plaid|TurboTenant|RentRedi|Avail|Zillow/i,
    /lawyer[- ]reviewed|attorney[- ]reviewed|guarantee/i,
    /\u2014|\u2013|&mdash;|&ndash;/,
    /\b(he|she|his|her|him)\b/i,
  ];
  for (const re of BANNED) assert.doesNotMatch(words, re, String(re));
  // "Free" is said only of signing up, the first month, and what the server's
  // plan terms put on Free (applying). Never of the notices, the lease
  // reader or the laws, which the plan terms don't list.
  const frees = [...words.matchAll(/[^.?!]*\bfree\b[^.?!]*[.?!]/gi)].map((m) => m[0].trim());
  const OK = [/^Free landlord app Sign up free and get all of this\.$/, /Sign up free/, /^First 7 days free\.$/, /Applications are free for you, and free for your applicant to fill in\.$/, /^How is this free\?$/, /^The first 7 days are free, and you can cancel any time\.$/, /after your 7 free days\.$/];
  for (const s of frees) assert.ok(OK.some((re) => re.test(s)), `"free" in: ${s}`);
});

test('white, black and NOHM blue, nothing else', () => {
  const colors = new Set((page.match(/#[0-9a-fA-F]{3,6}\b/g) || []).map((c) => c.toLowerCase()));
  const PALETTE = ['#fff', '#ffffff', '#171a20', '#393c41', '#6e6e73', '#356ca3', '#2b5885', '#d0d1d2', '#e6e7e9', '#e3e4e6', '#f4f4f4'];
  for (const c of colors) assert.ok(PALETTE.includes(c), `${c} is not in the site's palette`);
  // Each is a colour /go/landlords already uses.
  for (const c of colors) assert.ok(landlords.toLowerCase().includes(c), `${c} is not on /go/landlords`);
  assert.doesNotMatch(page, /font-family:(?!\s*var\()/);
});

test('counted like /go/landlords: the same track.js, and every part the report names is marked, in order', () => {
  assert.match(page, /<script src="\/go\/landlords\/track\.js" defer><\/script>/);
  assert.match(report, /'\/go\/free': 'Landlord free page/);
  assert.match(report, /LANDING = \([^)]*'\/go\/free'/);
  assert.match(report, /'\/go\/free': PARTS_FREE/);
  const from = report.indexOf('PARTS_FREE = [');
  const named = [...report.slice(from, report.indexOf('\n]', from)).matchAll(/\('([a-z0-9-]+)', '[^']+'\)/g)].map((m) => m[1]);
  const marked = [...page.matchAll(/data-seen="([a-z0-9-]+)"/g)].map((m) => m[1]);
  assert.deepEqual(marked, named);
  assert.deepEqual(marked, ['hero', 'how', 'notices', 'applications', 'listings', 'mid', 'messages', 'repairs', 'lease', 'mid2', 'laws', 'costs', 'end']);
});
