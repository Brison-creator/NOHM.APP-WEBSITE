import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { readFileSync } from 'node:fs';

const PUBLIC = new URL('../../public/', import.meta.url);
const read = (p) => readFile(new URL(p, PUBLIC), 'utf8');
const readSync = (p) => readFileSync(new URL(p, PUBLIC), 'utf8');
const pricing = await read('pricing.js');
const landlords = await read('landlords/index.html');
const renters = await read('renters/index.html');
const ad = await read('go/landlords/index.html');
const adOld = await read('go/landlords/old/index.html');
const role = await read('for/landlords/index.html');

// The landlord plan (owner, 2026-11-16: "7.99 a month to add as many rentals
// as you want then we keep all the other fees in place the same way ok that
// makes sense also first month is free"). One price per landlord account per
// month, however many rentals, with the first month free; the tenant's bank
// payment fee and the walkthrough are as they were. Applying is
// free for the renter, and background checks (Certn) are not live for renters
// (2026-11-19): a page may say they are coming soon and nothing more, never a
// price, a provider or an income check (the last tests here).
// The earlier founding-partner program (free for the first 10,000
// landlords) is closed (owner, 2026-11-16: "forget the founding members stuff
// ok that isnt working ok lets completely shift the model"): no landlord page
// offers it, shows a count, or calls a landlord's rentals free.
// Owner, 2026-12-22, overriding his earlier wording rules ("just do it like
// they do, I don't care what I have said in the past, we need to get some
// people in"): free-led wording is allowed ("Sign up free", "Free landlord
// app", "Free to add your rentals", "Create your free account"), because
// NOHM has a Free plan (the server's plan terms: add and keep rentals,
// publish listings, inquiries and applications, invite tenants, maintenance
// requests, messages and emergency reports, no monthly charge). It always
// carries the rent-collection price in the same view, and rent collection is
// never said to be free beyond its first month ("free for good", "forever").
const PLAN = Number(pricing.match(/^\s*plan:\s*([\d.]+)/m)[1]);
const PLAN_TEXT = `$${PLAN}`;
const YEAR_TEXT = `$${(Math.round(PLAN * 12 * 100) / 100).toFixed(2)}`;
// The founding price (owner, 2026-12-15: "website price says 7.99 it needs to
// say till the date and 14.99 crossed out"), a 24-month lock: PLAN for 24
// months to a landlord who joins before March 20, 2027, then REGULAR. The
// struck-through regular price is always beside the line that says so, and
// nothing counts down.
const REGULAR = Number(pricing.match(/^\s*regular:\s*([\d.]+)/m)[1]);
const D = '<span data-rental-date="regularFrom">March 20, 2027</span>';
const R = '<span data-rental="regular">\\$14\\.99</span>';
const P = '<span data-rental="plan">\\$7\\.99</span>';
// A 24-month lock (owner, 2026-12-15): join before March 20, 2027 and keep
// $7.99 a month for 24 months from the day you join, then $14.99.
const UNTIL = `Founding price: join before ${D} and keep ${P}/mo for 24&nbsp;months\\. Then ${R}/mo\\.`;
const LOCK = `locked for 24 months when you join before ${D}`;
// The card on file is charged for booked work, for NOHM Autopilot (the server
// bills it to the rental card even when the plan was bought in a store) and,
// on the web, for the plan. Never "charged only for".
const CARD_LINE = /We ask for a card on file to keep fake accounts out\. It&rsquo;s charged for work you book, and for NOHM Autopilot if you turn it on\. If you start your plan on the web, it is also charged for the plan after your free month\./;

// Every built page under /landlords/ (topics, forms, guides) and the
// hand-written landlord pages. The privacy, terms and SMS pages are left out
// on purpose: they describe a welcome text that really goes to the few
// existing founding partners, and are not marketing.
async function walk(dir) {
  const out = [];
  for (const e of await readdir(new URL(dir, PUBLIC), { withFileTypes: true })) {
    const rel = `${dir}${e.name}`;
    if (e.isDirectory()) out.push(...(await walk(`${rel}/`)));
    else if (e.name.endsWith('.html')) out.push(rel);
  }
  return out;
}
const BUILT = await walk('landlords/');
const HAND = ['go/landlords/index.html', 'go/landlords/old/index.html', 'for/landlords/index.html', 'join/landlord/index.html', 'start/index.html', 'ig/index.html', 'landlords/index.html'];

test('pricing.js has the plan: $7.99 a month, 30 days free, and no "free" key for rentals', () => {
  assert.equal(PLAN, 7.99);
  assert.equal(REGULAR, 14.99);
  assert.match(pricing, /regularFrom:\s*'2027-03-20'/);
  assert.match(pricing, /data-rental-date/);
  assert.match(pricing, /trialDays:\s*30/);
  assert.doesNotMatch(pricing, /^\s*free:/m);
  assert.doesNotMatch(pricing, /incomeCheck:|membership|manager:|\bfounding[A-Za-z]*:/i);
  // Everything else is as it was.
  // Autopilot, $10 before regularFrom and $19.99 after (owner, 2026-12-27).
  assert.match(pricing, /^\s*autopilot:\s*10,/m);
  assert.match(pricing, /^\s*autopilotRegular:\s*19\.99,/m);
  assert.match(pricing, /walkthrough:\s*79/);
  assert.match(pricing, /application:\s*50/);
  assert.match(pricing, /achFee:\s*7/);
  assert.doesNotMatch(pricing, /applicationIncome|applicationPremium|achRatePercent|achCap/);
  // The ways a page shows it: the plan, twelve months of it, the free days.
  assert.match(pricing, /data-rental-year/);
  assert.match(pricing, /data-rental-days/);
  assert.equal(YEAR_TEXT, '$95.88');
});

test('no landlord page offers the closed founding-partner program, or says rent collection is free beyond its first month', async () => {
  const BANNED = [
    /first 10,000|10,000 landlords|of 10,000/i,
    // "founding memberships" is allowed in the line under the home button since 2026-12-25 (the owner's words; the test of that button holds them).
    /founding (partner|member(?!ships are available for a select few))|founders partners/i,
    /free for good|free for the first|free for landlords|free for founding/i,
    // "Sign up free" is allowed since 2026-12-22 (the next test holds how); these still are not.
    /sign up for nohm free|free to sign up|why is it free|how nohm is free/i,
    /free forever|forever free|always free|free for life|free for ever/i,
    /rent collection (is|are|stays) (always )?free|free rent collection|collect(ing)? (your )?rent (is |for )?free\b|no cost to collect rent/i,
    /direct line to the founder/i,
    /no (monthly fee|subscription|plan)\b|never (a|charged a) subscription/i,
    /rentals? (are|is) free|free (rental|landlord) software|list (your|a) rental for free|data-rental="free"/i,
    /cheapest|lowest price|lowest-priced|lowest cost/i,
  ];
  for (const f of [...HAND, ...BUILT]) {
    const page = await read(f);
    for (const re of BANNED) assert.doesNotMatch(page, re, `${f}: ${re}`);
  }
  // No count, no "spots left", on the pages people read.
  const COUNT = /spots? (left|remaining)|of 10,000 (taken|claimed|left)|data-(founding|partners?)-(count|left)|foundingPartnerCount|\/rentals\/plans/i;
  for (const f of HAND) assert.doesNotMatch(await read(f), COUNT, f);
  // The one "free" that may attach to rent collection (the paid plan) is its first month.
  for (const [name, page] of [['/landlords', landlords], ['/for/landlords', role], ['/go/landlords', ad], ['/go/landlords/old', adOld]]) {
    assert.match(page, /first month (is )?free|free month/i, name);
    assert.doesNotMatch(page, /free to use/i, name);
  }
});

test('the plan is on every landlord page that prices things, from pricing.js, with matching typed fallbacks', () => {
  for (const [name, page] of [['/landlords', landlords], ['/for/landlords', role], ['/go/landlords', ad], ['/go/landlords/old', adOld]]) {
    assert.match(page, /<script src="\/pricing\.js"><\/script>/, name);
    const spans = [...page.matchAll(/data-rental="plan">([^<]+)</g)].map((m) => m[1]);
    assert.ok(spans.length >= 2, `${name} shows the plan`);
    for (const s of spans) assert.equal(s, PLAN_TEXT, name);
    for (const m of page.matchAll(/data-rental-year="plan">([^<]+)</g)) assert.equal(m[1], YEAR_TEXT, name);
    // The words a crawler reads without running a script.
    const meta = page.match(/<meta name="description" content="([^"]+)"/)[1];
    assert.ok(meta.includes(PLAN_TEXT), `${name}: the description says ${PLAN_TEXT}`);
    // (/landlords keeps its search title: what it is, not what it costs.)
    if (name !== '/landlords') assert.ok(page.match(/<title>([^<]+)<\/title>/)[1].includes(PLAN_TEXT), `${name}: the title says ${PLAN_TEXT}`);
    // No price typed outside a price span: every "$7.99" in the body sits in one.
    const body = page.slice(page.indexOf('<body'));
    for (const m of body.matchAll(/\$7\.99/g)) {
      assert.ok(/data-rental(-year)?="plan">$/.test(body.slice(Math.max(0, m.index - 24), m.index)), `${name}: a typed ${PLAN_TEXT} outside a price span`);
    }
  }
});

test('/landlords, /for/landlords and /go/landlords say what the plan is, how it is billed and that the payment fees are unchanged', () => {
  for (const [name, page] of [['/landlords', landlords], ['/for/landlords', role], ['/go/landlords', ad]]) {
    assert.match(page, /for as many rentals as you add/i, name);
    assert.match(page, /First month free|first month is free|Your first month is free/i, name);
    assert.match(page, /cancel any time/i, name);
    assert.match(page, /billed by the App Store or Google Play when you (buy it )?in the app/i, name);
    assert.match(page, /(to|on) your card (when you buy it )?on the web/i, name);
    assert.match(page, new RegExp(`one price(: | however many rentals you add: )${P} a month, ${LOCK}, then ${R} a month`), name);
    assert.doesNotMatch(page, /never (pay )?more than <span data-rental="plan">\$7\.99<\/span> a month for (it|the plan), however/i, name);
    assert.match(page, /Financial Management on every rental: rent collection and tracking, ledgers and financial records, payment reminders and financial reporting/, name);
    // The card on file is still there, charged for booked work and (on the web) the plan.
    assert.match(page, /card on file/i, name);
    assert.doesNotMatch(page, /only charged for work you book\b/, name);
  }
  for (const [name, page] of [['/landlords', landlords], ['/for/landlords', role], ['/go/landlords', ad], ['/go/landlords/old', adOld]]) {
    assert.doesNotMatch(page, /charged only for (work|repairs)/i, name);
    assert.match(page, /NOHM Autopilot if you turn it on\. If you start your plan on the web, it is also charged for the plan after your free month\./, name);
  }
  for (const [name, page] of [['/landlords', landlords], ['/go/landlords', ad]]) assert.match(page, /Schedule E/, name);
  assert.match(landlords, CARD_LINE);
  assert.match(role, CARD_LINE);
  // Payment fees: the tenant's bank fee (about $5 the processor's, about $2 NOHM's). Applications are free.
  assert.match(landlords, /<h3>Your tenant pays<\/h3>\s*<div class="price"><b data-rental="achFee">\$7<\/b><\/div>/);
  assert.match(landlords, /When they pay rent by bank \(or you can cover it for them\)\. About \$5 of it is the bank processor&rsquo;s cost\. NOHM keeps about \$2\./);
  assert.match(role, /when they pay rent by bank \(or you can cover it for them\)/i);
  assert.match(role, /About \$5 of it is the bank processor&rsquo;s cost\. NOHM keeps about \$2\./);
  assert.match(ad, /About \$5 of it is the bank processor&rsquo;s cost, and NOHM keeps about \$2\./);
  assert.match(landlords, /<h3>Applications<\/h3>\s*<div class="price"><b>\$0<\/b><\/div>\s*<p>Applying is free for your applicant\. Your applicant pays for the background and credit check\.<\/p>/);
  assert.match(role, /<p class="name">Applications<\/p>\s*<p class="price">\$0<\/p>\s*<p class="per">for you and for your applicant<\/p>\s*<p>Your applicant pays for the background and credit check\.<\/p>/);
  assert.match(ad, /<dt>Applications<\/dt><dd>Applying is free for you and for your applicant\. Your applicant pays for the background and credit check\.<\/dd>/);
  assert.match(adOld, /<dt>Applications<\/dt><dd>Applying is free for you and for your applicant\. Your applicant pays for the background and credit check\.<\/dd>/);
  // A returned bank payment, in the words of the app's own plan terms.
  for (const [name, page] of [['/landlords', landlords], ['/go/landlords', ad]]) {
    assert.match(page, /If a tenant&rsquo;s bank payment is returned, the bank&rsquo;s return fee \(about \$4\) is taken from your next payout\./, name);
  }
  // Work the landlord books is still theirs to pay, priced first.
  assert.match(landlords, /If you book a pro for a repair or a NOHM walkthrough, you pay for that work, and you see the price before you book[.:]/);
  assert.match(role, /If you book a pro for a repair or a NOHM walkthrough, you pay for that work, and you see the price before you book[.:]/);
  assert.doesNotMatch(landlords + role + ad, /you pay neither|not yours|never sell|don&rsquo;t sell|do not sell/i);
});

test('"What does it cost?": the plan, the free month, cancel any time, and the unchanged fees in one short list', () => {
  for (const [name, page] of [['/landlords', landlords], ['/go/landlords', ad]]) {
    const at = page.indexOf('<summary>What does ');
    assert.ok(at > 0, name);
    const faq = page.slice(at, page.indexOf('</details>', at));
    assert.match(faq, /What does (NOHM|it) cost\?/, name);
    assert.match(faq, new RegExp(`${P} a month per landlord account, ${LOCK} \\(the founding price\\), then ${R} a month, for as many rentals as you add\\. Your first month is free, and you can cancel any time\\.`), name);
    assert.match(faq, new RegExp(`<li>The plan: ${P} a month, ${LOCK} \\(then ${R}\\), however many rentals\\.`), name);
    assert.match(faq, /<li>Your tenant&rsquo;s bank payment: <span data-(rental|price)="(achFee|ACH_RENT_FEE)">\$7<\/span> each time, paid by the tenant or covered by you\./, name);
    assert.match(faq, /<li>Applications: free\. Background and credit checks: paid by the applicant\.<\/li>/, name);
    assert.match(faq, /<li>NOHM Walkthrough: <span data-rental="walkthrough">\$79<\/span>, only if you order one\./, name);
    assert.match(faq, new RegExp(`<li>NOHM Autopilot, optional: ${AP_ONE}</li>`), name);
  }
  // The old questions are gone.
  assert.doesNotMatch(ad, /data-q="(why-free|after)"|What if I&rsquo;m not in/);
  // What NOHM is paid by.
  assert.match(landlords, /<summary>How does NOHM make money\?<\/summary><p>From the plan\. And when your tenant pays rent by bank, they pay a <span data-rental="achFee">\$7<\/span> fee/);
  assert.match(ad, /NOHM is paid by the plan and about \$2 of each \$7 bank payment fee\. NOHM takes no cut of your rent\./);
});

// Owner, 2026-12-22 ("just do it like they do"): the buttons that lead to
// /join/landlord say "Sign up free" (they said "Add your rental free" for a
// day, 2026-12-21). Signing up and adding rentals cost nothing (the Free
// plan); rent collection is the paid plan, and its price is said in the same
// view as every "free".
const FREE_LED = /sign up free|free landlord app|free to add your rentals|create your free account/i;
const HERO_NOTE = `Free to add your rentals, take applications, message tenants and track repairs\\. Rent collection is ${P}/mo, first month free\\.`;
const TOP_NOTE = `Free to add your rentals\\. Rent collection ${P}/mo, first month free\\.`;
const HOME_NOTE = `<b class="top-start__club">NOHM Landlord Founders Club</b>Try NOHM for a week\\. If you like how it works, we&rsquo;ll make you a Founding Landlord: your first year of the ${P}/mo plan on us, and the badge\\. For the first 50 landlords\\. Founding Landlords are also eligible for exclusive invites to Formula 1 events, concerts and NOHM events\\.`;

test('the ad pages: the button says "Sign up free", and the sign-up tags stay', () => {
  for (const from of ['lp-hero', 'lp-final', 'lp-ps']) {
    assert.match(ad, new RegExp(`<a class="btn btn--big" href="/join/landlord/\\?from=${from}">Sign up free</a>`), from);
  }
  for (const from of ['old-hero', 'old-final']) {
    assert.match(adOld, new RegExp(`<a class="btn" href="/join/landlord/\\?from=${from}">Sign up free</a>`), from);
  }
  assert.match(ad, /<h1>Rent paid straight to your bank\. Every rental run from your phone\.<\/h1>/);
  assert.match(adOld, /<h1>Rental software\. <span data-rental="plan">\$7\.99<\/span> a month, first month free\.<\/h1>/);
  assert.match(adOld, /<meta name="robots" content="noindex, follow" \/>/);
  assert.match(ad, /<meta name="robots" content="noindex, follow" \/>/);
  // No button anywhere still says the old words.
  for (const f of [...HAND, 'index.html']) assert.doesNotMatch(readSync(f), /Add your rental free/, f);
});

test('the top of the ad page leads with free: the kicker, the headline, ONE button, and the price in the line under it', () => {
  const at = ad.indexOf('<section data-seen="hero">');
  const hero = ad.slice(at, ad.indexOf('</section>', at));
  assert.match(hero, new RegExp(`<p class="tag">Free landlord app</p>\\s*<h1>Rent paid straight to your bank\\. Every rental run from your phone\\.</h1>\\s*<div class="start">\\s*<a class="btn btn--big" href="/join/landlord/\\?from=lp-hero">Sign up free</a>\\s*</div>\\s*<p class="hero-note">${HERO_NOTE}</p>`));
  // One button: one link, no store badges, nothing else to tap.
  assert.equal([...hero.matchAll(/<a /g)].length, 1, 'one link at the top');
  assert.doesNotMatch(hero, /store-badge|store-cta/);
  // The head says the same: free first, the price with it.
  assert.match(ad, /<title>Free landlord app\. Rent collection \$7\.99 a month, first month free \| NOHM<\/title>/);
  assert.match(ad, /<meta name="description" content="Free to add your rentals, take applications, message tenants and track repairs\. Rent collection is \$7\.99 a month, first month free, locked for 24 months when you join before March 20, 2027 \(then \$14\.99\)\./);
});

test('the home page and /landlords: the blue button says "Join today", the founding-membership line under it, the price in the link below', async () => {
  const home = await read('index.html');
  for (const [name, page] of [['/landlords', landlords], ['/', home]]) {
    const at = page.indexOf('<section class="top">');
    const top = page.slice(at, page.indexOf('</section>', at));
    assert.match(top, new RegExp(`<p class="top-start"><a class="top-start__btn" href="/join/landlord/\\?from=home-hero">Join today</a><span class="top-start__note">${HOME_NOTE}</span></p>`), name);
    // The price stays visible at the top, with the founding line (the next-to-last test holds its words).
    // Like the ad page, the opening carries no big price: the price is in the line under the button and in the plan card below (owner, 2026-12-22: "just do it like they do").
    assert.doesNotMatch(top, /class="plan-price"/, name);
    assert.match(top, new RegExp(`<a href="#cost">See what&rsquo;s free and what&rsquo;s in the ${P} plan</a>`), name);
    // No "Free landlord app" line over the headline (owner, 2026-12-25: "Not free landlord app").
    assert.doesNotMatch(top, /Free landlord app/, name);
    assert.match(top, /<p class="kicker">Step your landlord game up<\/p>\s*<h1>Own the property\. Get your life back\.<\/h1>/, name);
    assert.equal([...top.matchAll(/class="top-start__btn"/g)].length, 1, `${name}: one blue button`);
  }
  // The handout card's page: the same button, with the price in its own line.
  const start = await read('start/index.html');
  assert.match(start, new RegExp(`<li><a href="/join/landlord/\\?from=card"><b>Landlord</b><span>${TOP_NOTE}</span><i>Sign up free</i></a></li>`));
  assert.match(start, /<script src="\/pricing\.js"><\/script>/);
});

test('wherever a landlord page says "free" about signing up, the same page says the rent-collection price and that only its first month is free', async () => {
  let said = 0;
  for (const f of [...HAND, ...BUILT, 'index.html']) {
    const page = await read(f);
    const body = page.slice(page.indexOf('<body'));
    if (!FREE_LED.test(body)) continue;
    said += 1;
    assert.match(body, /data-rental="plan">\$7\.99</, `${f}: says free without the rent-collection price`);
    assert.match(body, /first month (is )?free/i, `${f}: says free without "first month free"`);
    // Every "Sign up free" has the price within the same block (a few hundred characters), not somewhere down the page.
    for (const m of body.matchAll(/Sign up free(?!\.&rdquo;)/g)) {
      const near = body.slice(Math.max(0, m.index - 900), m.index + 900);
      assert.match(near, /data-rental="plan">\$7\.99</, `${f}: a "Sign up free" with no price beside it`);
    }
  }
  // /landlords and the home page stopped leading with free on 2026-12-25 (the owner took "Sign up free" and "Free landlord app" off them).
  assert.ok(said >= 3, 'the ad page, the old one and the card page');
  // The sign-up itself (/join/landlord): its head, and the account screen's own words.
  const join = await read('join/landlord/index.html');
  assert.match(join, /<title>Landlords: sign up free \| NOHM<\/title>/);
  assert.match(join, /<meta name="description" content="Free to add your rentals[^"]*Rent collection is \$7\.99\/month, first month free/);
  assert.match(join, /<script src="\/pricing\.js"><\/script>/, 'the account screen reads the price from pricing.js');
  const app = await read('join/app.js');
  assert.match(app, /signupTitle: 'Create your free account',\s*signupSub: 'Free to add your rentals\. No card needed to sign up\.',\s*signupNote: `Rent collection is optional: \$\{planPriceWords\(window\.NOHM_PRICING, new Date\(\)\)\}\/mo, first month free\.`,/);
  for (const f of ['join/app.js', 'join/ui/landlord-screens.js', 'join/lib/landlord.js']) {
    assert.doesNotMatch((await read(f)).replace(/^\s*\/\/.*$/gm, ''), /free for good|forever|rent collection is free|free rent collection|no card (needed|required)\.'/i, f);
  }
});

// What is free and what the plan adds, on the ad page, in the words of the
// server's plan terms (plan-terms.ts): "Free: add and keep rentals, publish
// listings, receive inquiries and applications, invite tenants, maintenance
// requests, messages and emergency reports. No monthly charge." and the NOHM
// Rental plan's "rent collection and tracking, ledgers and financial records,
// payment reminders and financial reporting". Nothing else is put in a column.
test('the ad page: "What you get" split into Free and With rent collection ($7.99/mo), then the founding price', () => {
  const at = ad.indexOf('<section data-seen="what">');
  const what = ad.slice(at, ad.indexOf('</section>', at));
  assert.match(what, /<h2>What you get\.<\/h2>/);
  const cols = [...what.matchAll(/<h3>([\s\S]*?)<\/h3>\s*<ul>([\s\S]*?)<\/ul>/g)].map((m) => [m[1], [...m[2].matchAll(/<li>([\s\S]*?)<\/li>/g)].map((x) => x[1])]);
  assert.deepEqual(cols.map((c) => c[0]), ['Free', 'With rent collection (<span data-rental="plan">$7.99</span>/mo)']);
  assert.deepEqual(cols[0][1], ['Add and keep your rentals', 'Publish listings', 'Take inquiries and applications', 'Invite your tenants', 'Repair requests from your tenants', 'Messages with your tenants', 'Emergency reports', 'Your state&rsquo;s landlord notices, filled in for you', 'NOHM reads your lease for you', 'Landlord laws for your state']);
  assert.deepEqual(cols[1][1], ['Rent by bank, straight to your account', 'Rent tracking: paid up, due or late', 'Payment reminders sent for you', 'Ledgers and financial records', 'Financial reports, your Schedule E report included', 'One price for as many rentals as you add', 'First month free. Cancel any time']);
  // Rent collection and the books are never in the Free column.
  assert.doesNotMatch(cols[0][1].join(' '), /rent (by bank|collection|tracking)|ledger|financial|Schedule E|reminder/i);
  assert.match(what, new RegExp(`<p class="founding">${UNTIL}</p>`));
  assert.doesNotMatch(what, /income (check|verif)|verif(y|ies|ied|ication)|checks? (the |their |your )?bank/i);
  // The costs said plainly lower down start with what is free.
  assert.match(ad, /<div><dt>Free<\/dt><dd>Adding and keeping your rentals, publishing listings, inquiries and applications, inviting tenants, repair requests, messages and emergency reports\. You don&rsquo;t need a card to sign up\.<\/dd><\/div>\s*<div><dt>The plan<\/dt><dd>Rent collection and the financial tools: /);
});

// The ad page's property-manager comparison: the same sourced figures as the
// comparison on /landlords (the test after next), on the same $1,450 rent,
// with its own dated source line. No other app is named on the ad page.
test('the ad page: a property manager beside NOHM, with the same sourced figures as /landlords and a dated source line', () => {
  const at = ad.indexOf('<section data-seen="compare">');
  const cmp = ad.slice(at, ad.indexOf('</section>', at));
  assert.match(cmp, /example rent of \$1,450 a month/);
  const pm = '8&ndash;12% of the rent, plus a leasing fee for each new tenant: about 71% of a month&rsquo;s rent on average, about $1,024.';
  assert.ok(cmp.includes(`<p class="big">$116&ndash;$174/mo</p>\n          <p>${pm}</p>`), 'the property manager figures');
  assert.ok(landlords.includes(`<b class="big">$116&ndash;$174/mo</b><span class="cmp-note">${pm}</span>`), 'the same words as /landlords');
  assert.match(cmp, new RegExp(`<p class="big">${P}/mo <s><span class="sr">Regular price </span>${R}</s></p>\\s*<p>For rent collection, however many rentals you have\\. Join before ${D}: locked 24 months, then ${R}/mo\\. First month free\\.</p>`));
  assert.match(cmp, /<span data-price="ACH_RENT_FEE">\$7<\/span> fee a payment: your tenant pays it, or you cover it\./);
  const note = cmp.match(/<p class="sources">([\s\S]*?)<\/p>/)[1];
  assert.match(note, /^Property manager range from .* and .*, Dec 2026\.$/);
  for (const name of ['iPropertyManagement', 'BiggerPockets']) assert.ok(note.includes(`<a href="${SOURCES[name]}" target="_blank" rel="noopener">${name}</a>`), name);
  assert.doesNotMatch(cmp, /cheapest|lowest|#1|number one|\d[\d,]* landlords/i);
});

test('the role page and /landlords: "One plan. Every rental.", the plan card, and the vent box with no perk wording', () => {
  assert.match(role, new RegExp(`<p class="sub">${P}/month, ${LOCK} \\(then ${R}\\)\\. Unlimited rentals\\. First month free\\.</p>`));
  assert.match(role, new RegExp(`<p class="price">${P}<span class="mo">/mo</span> <s><span class="sr">Regular price </span>${R}</s></p>\\s*<p class="per until">${UNTIL}</p>`));
  assert.match(role, /<h2>One plan\.<br \/>Every rental\.<\/h2>/);
  assert.match(role, /<p class="name">Your plan<\/p>/);
  assert.match(role, /<p class="name">Your tenant pays<\/p>/);
  assert.match(role, /<p class="name">Applications<\/p>/);
  assert.match(role, /<h2>Vent to us\.<\/h2>/);
  assert.match(role, /Tell the founder\. We&rsquo;ll help you solve it\./);
  assert.match(landlords, /<h2>One plan\.<br \/>Every rental\.<\/h2>/);
  assert.match(landlords, new RegExp(`<h3>Your plan</h3>\\s*<div class="price"><b data-rental="plan">\\$7\\.99</b><span class="per">/mo</span> <s><span class="sr">Regular price </span>${R}</s></div>\\s*<p class="until">${UNTIL}</p>`));
});

test('the landlord topic pages and every forms and guide page end on the plan, built from pricing.js', async () => {
  const ASK = `<p><span data-rental="plan">${PLAN_TEXT}</span>/month, locked for 24 months when you join before <span data-rental-date="regularFrom">March 20, 2027</span> (then <span data-rental="regular">$${REGULAR}</span>). Unlimited rentals. First month free.</p>`;
  for (const slug of ['rent-collection', 'tenant-screening', 'lease-signing', 'rental-listings', 'maintenance', 'accounting', 'autopilot']) {
    const page = await read(`landlords/${slug}/index.html`);
    assert.ok(page.includes(ASK), slug);
    assert.match(page, /<script src="\/pricing\.js" defer><\/script>/, slug);
  }
  for (const slug of ['rent-collection', 'accounting']) {
    const page = await read(`landlords/${slug}/index.html`);
    assert.match(page, /<h2>One plan\. Every rental\.<\/h2>/, slug);
    assert.match(page, new RegExp(`<p class="lede">${P} a month per landlord account, ${LOCK} \\(then ${R}\\), for as many rentals as you add\\. First month free\\. Cancel any time\\.</p>`), slug);
    assert.match(page, /<p class="name">Your tenant pays<\/p>/, slug);
    assert.match(page, /About \$5 of it is the bank processor&rsquo;s cost\. NOHM keeps about \$2\./, slug);
  }
  assert.match(await read('landlords/rent-collection/index.html'), /<meta name="description" content="[^"]*\$7\.99 a month, locked 24 months when you join before March 20, 2027\./);
  const autopilot = await read('landlords/autopilot/index.html');
  assert.match(autopilot, new RegExp(`<p class="name">Your plan</p>\\s*<p class="price">${P}</p>\\s*<p class="per">a month, unlimited rentals\\. ${UNTIL}</p>`));
  // Forms, guides and the hubs: the same ask.
  for (const f of ['landlords/forms/index.html', 'landlords/forms/arkansas/index.html', 'landlords/forms/late-rent-notice/index.html', 'landlords/guides/arkansas/index.html']) {
    const page = await read(f);
    assert.ok(page.includes(ASK), f);
    assert.match(page, /<script src="\/pricing\.js" defer><\/script>/, f);
  }
  const guides = BUILT.filter((f) => f.startsWith('landlords/guides/arkansas/') && f.split('/').length === 5);
  assert.ok(guides.length >= 8, 'the Arkansas guides');
  for (const f of guides) assert.ok((await read(f)).includes(ASK), f);
});

test('the landlords page lists the topics without calling listings free', () => {
  assert.match(landlords, /<li><a href="\/landlords\/rental-listings\/">Rental listings<span>Photos, an Apply button, unlimited applications<\/span><\/a><\/li>/);
  assert.doesNotMatch(landlords, /<span>Free, with unlimited applications<\/span>/);
});

test('landlord page shows customer prices and comparison sources', () => {
  assert.match(landlords, /data-rental="plan">\$7\.99/);
  assert.match(landlords, /data-rental="achFee">\$7/);
  assert.match(landlords, /data-rental="walkthrough">\$79/);
  assert.doesNotMatch(landlords, /0\.8%|data-rental="membership"|data-rental="manager"|data-rental="free"/);
  assert.match(landlords, /Your tenant pays the <span data-rental="achFee">\$7<\/span> bank payment fee, or you can cover it for them\./);
  assert.doesNotMatch(landlords, /wholesale cost|platform margin/i);
  // Applications, told as the story's scene, in the order the app runs them:
  // sent from the app, filled in on the applicant's phone, the check seen in
  // the app, the renter picked, the lease signed.
  assert.match(landlords, /<h3>Your next tenant applies from her phone\.<\/h3>\s*<p>You send the application with one tap\. She fills it in, in English or Spanish\. You see her background and credit check, pick your renter, and the lease is signed on both phones\./);
  assert.match(landlords, /<li>Applications are free for applicants<\/li>\s*<li>Background and credit checks<\/li>/);
  assert.doesNotMatch(landlords, /Instant Income|applicationIncome|applicationPremium/);
});

// The comparison (owner, 2026-12-15: "compare it to property manager per home
// and the other top 3 with features"): NOHM, a typical property manager (8-12%
// of rent plus a leasing fee, on a $1,450 rent) and the three self-manage
// apps, feature by feature. Every competitor figure is from that company's own
// pricing page, fetched 2026-12-15, linked in the one dated line under the
// table; a cell its page doesn't support is a dash. Never "cheapest".
// Checked 2026-12-15: TurboTenant Essentials $149 a year for 1-10 units;
// RentRedi $12 a month billed annually, $29.95 month to month; Avail Unlimited
// Plus $9 per unit a month (Avail moved from avail.co to avail.com in 2026).
// Property manager: iPropertyManagement (8-12%, updated 2026-07-28) and
// BiggerPockets (leasing fee 70.6% of a month's rent on average, 2026-10-30).
const SOURCES = {
  TurboTenant: 'https://www.turbotenant.com/pricing/',
  RentRedi: 'https://rentredi.com/pricing',
  Avail: 'https://www.avail.com/pricing',
  iPropertyManagement: 'https://ipropertymanagement.com/research/property-management-fees',
  BiggerPockets: 'https://www.biggerpockets.com/blog/what-a-property-manager-really-costs-and-how-to-self-manage-for-less',
};
const ROWS = ['Monthly price', 'Rent collection and its fee', 'Applications', 'Background and credit checks', 'State legal forms and notices', 'Repairs with a booked pro', 'Tenant messages', 'Books and taxes', 'Unlimited units'];
const COLS = ['NOHM', 'Property manager', 'TurboTenant', 'RentRedi', 'Avail'];

test('the comparison: NOHM, a property manager and three apps, feature by feature, each figure sourced and dated', () => {
  const at = landlords.indexOf('<section class="compare"');
  const compare = landlords.slice(at, landlords.indexOf('</section>', at));
  const head = compare.match(/<thead>([\s\S]*?)<\/thead>/)[1];
  assert.deepEqual([...head.matchAll(/<th scope="col"[^>]*>([^<]+)<\/th>/g)].map((m) => m[1]), ['NOHM', 'Property manager', 'TurboTenant Essentials', 'RentRedi', 'Avail Unlimited Plus']);
  const rows = [...compare.matchAll(/<tr>\s*<th scope="row">([^<]+)<\/th>([\s\S]*?)<\/tr>/g)];
  assert.deepEqual(rows.map((m) => m[1]), ROWS);
  for (const [, name, cells] of rows) {
    // Every row has a cell per company, labelled for the phone's cards.
    assert.deepEqual([...cells.matchAll(/<td[^>]* data-label="([^"]+)">/g)].map((m) => m[1]), COLS, name);
  }
  const row = (name) => rows.find((m) => m[1] === name)[2];
  // NOHM's price: the founding price big, the regular price struck through
  // and explained beside it, from /pricing.js.
  assert.match(row('Monthly price'), new RegExp(`<b class="big">${P}/mo</b> <s><span class="sr">Regular price </span>${R}</s><span class="cmp-note">Join before ${D}: locked 24 months, then ${R}/mo\\. First month free\\.</span>`));
  // A property manager on a $1,450 rent: 8-12% is $116-$174, the leasing fee about 71%.
  assert.match(row('Monthly price'), /\$116&ndash;\$174\/mo<\/b><span class="cmp-note">8&ndash;12% of the rent, plus a leasing fee for each new tenant: about 71% of a month&rsquo;s rent on average, about \$1,024\./);
  assert.match(compare, /example rent of \$1,450 a month/);
  // The figures as each page showed them on 2026-12-15.
  assert.match(row('Monthly price'), /<b>\$149 a year<\/b> for 1&ndash;10 units, about \$12\.42\/mo\. More units cost more\. Free plan too\./);
  assert.match(row('Monthly price'), /<b>\$12\/mo<\/b> billed yearly, or \$29\.95 month to month\./);
  assert.match(row('Monthly price'), /<b>\$9 per unit<\/b> a month\. Free plan too\./);
  assert.match(row('Rent collection and its fee'), /<span data-rental="achFee">\$7<\/span> a payment: your tenant pays it, or you cover it\./);
  assert.match(row('Background and credit checks'), /Your renter pays \$45&ndash;\$55, or you can\./);
  assert.match(row('Background and credit checks'), /Your tenant pays \$39\.99\./);
  // The one dated line under the table, readable, with each source linked.
  const note = compare.match(/<p class="compare-sources">([\s\S]*?)<\/p>/)[1];
  assert.match(note, /^Prices from each company&rsquo;s website \(.*\), Dec 2026\. Property manager range from .*\.$/);
  for (const [name, url] of Object.entries(SOURCES)) assert.ok(note.includes(`<a href="${url}" target="_blank" rel="noopener">${name}</a>`), name);
  // NOHM never verifies income or checks banks; never "cheapest".
  assert.doesNotMatch(compare, /income (check|verif)|verif(y|ies|ied|ication)|checks? (the |their |your )?bank|cheapest|lowest/i);
  // Other companies are named only inside this component.
  const rest = landlords.slice(0, at) + landlords.slice(landlords.indexOf('</section>', at));
  for (const co of ['RentRedi', 'TurboTenant', 'TenantCloud', 'Baselane', 'Avail']) {
    assert.doesNotMatch(rest, new RegExp(`\\b${co}\\b`), co);
    for (const [name, page] of [['/for/landlords', role], ['/go/landlords', ad], ['/go/landlords/old', adOld]]) assert.doesNotMatch(page, new RegExp(`\\b${co}\\b`), `${name}: ${co}`);
  }
});

// The founding price (owner, 2026-12-15). Wherever the regular price is
// struck through, the line that says it starts March 20, 2027 is beside it,
// so it reads as the price to come, not a made-up former price. A fixed date:
// no countdown, no "only X left", no "hurry".
test('the founding price: $7.99/mo locked 24 months when you join before March 20, 2027, the struck-through $14.99 always explained, and no countdown', async () => {
  // The plan card on /landlords (and so the home page); the opening no longer carries the big price.
  assert.match(landlords, new RegExp(`<div class="price"><b data-rental="plan">\\$7\\.99</b><span class="per">/mo</span> <s><span class="sr">Regular price </span>${R}</s></div>\\s*<p class="until">${UNTIL}</p>`));
  // "What you get", beside the plan's price.
  const card = landlords.slice(landlords.indexOf('<div class="fee fee--plan">'), landlords.indexOf('<h3>Your tenant pays</h3>'));
  assert.match(card, /<h4>What you get<\/h4>/);
  const gets = [...card.matchAll(/<li>([\s\S]*?)<\/li>/g)].map((m) => m[1]);
  assert.ok(gets.length >= 8, 'the list');
  assert.ok(gets.includes('Background and credit checks (your applicant pays)'));
  assert.ok(gets.some((g) => g.includes('<span data-rental="achFee">$7</span> a payment: your tenant pays it, or you cover it')));
  assert.doesNotMatch(card, /income (check|verif)|verif(y|ies|ied|ication)|checks? (the |their |your )?bank/i);
  for (const f of [...HAND, ...BUILT, 'index.html']) {
    const page = await read(f);
    const body = page.slice(page.indexOf('<body'));
    // Every struck-through price is the regular price, and the page says when it starts.
    for (const m of body.matchAll(/<s>([\s\S]*?)<\/s>/g)) {
      // Autopilot's regular price is the other one (owner, 2026-12-27): its own dated line is right under it.
      if (m[1] === '<span class="sr">Regular price </span><span data-rental="autopilotRegular">$19.99</span>') {
        assert.match(body.slice(m.index), new RegExp(`^<s>[\\s\\S]*?</s></(div|p)>\\s*<p class="(per )?until">${AP_BIG}</p>`), `${f}: Autopilot's struck-through price explained`);
        continue;
      }
      assert.equal(m[1], '<span class="sr">Regular price </span><span data-rental="regular">$14.99</span>', `${f}: a struck-through price`);
      assert.ok((body.includes('Founding price: join before <span data-rental-date="regularFrom">March 20, 2027</span> and keep <span data-rental="plan">$7.99</span>/mo for 24&nbsp;months. Then <span data-rental="regular">$14.99</span>/mo.') || body.includes('Join before <span data-rental-date="regularFrom">March 20, 2027</span>: locked 24 months, then <span data-rental="regular">$14.99</span>/mo.')), `${f}: the struck-through price explained`);
    }
    // $14.99 is never typed outside its span, and the date never counts down.
    for (const m of body.matchAll(/\$14\.99/g)) assert.ok(/data-rental="regular">$/.test(body.slice(Math.max(0, m.index - 24), m.index)), `${f}: a typed $14.99`);
    assert.doesNotMatch(body, /countdown|days? left|only \d+ left|hurry|ends soon|limited time/i, f);
  }
});

test('renter page: applying is free, the bank fee is said, and the background and credit check is not priced', () => {
  assert.match(renters, /<span data-rental="achFee">\$7<\/span> bank payment fee, shown before you pay; your landlord may cover it\. Applying is free\. Your landlord pays for the repairs they approve\./);
  assert.match(renters, /<summary>How much is a rental application\?<\/summary><p>Nothing\. Applying is free\.<\/p>/);
  assert.match(renters, /<summary>Is there a background and credit check\?<\/summary><p>Your landlord can ask for one with your application\. You fill in the application on your phone and pay for the background and credit check there\./);
  assert.doesNotMatch(renters, /your landlord pays for it/);
  assert.doesNotMatch(renters, /Instant Income|applicationIncome|applicationPremium/);
  assert.doesNotMatch(renters, /wholesale cost|platform margin/i);
});

test('renter pages: a free app and a free application, with the bank fee said where it applies', async () => {
  for (const f of ['renters/index.html', 'for/renters/index.html', 'invite/renter/index.html']) {
    const page = await read(f);
    // The app and applying cost nothing; paying rent by bank has a fee.
    assert.doesNotMatch(page, /Free for renters|NOHM costs renters nothing|Always\.</, f);
  }
  const renterRole = await read('for/renters/index.html');
  assert.match(renterRole, /One application, right from your phone\. Applying is free\.<\/p>/);
  assert.match(renterRole, /<span data-price="ACH_RENT_FEE">\$7<\/span> bank payment fee, shown before you pay; your landlord may cover it\. Applying is free\.<\/p>/);
});

// NOHM Autopilot is not free. Owner, 2026-12-27 ("Make Nohm autopilot 10 bucks
// a month for a limited time only"): $10 a month per rental when turned on
// before March 20, 2027 (the plan's date), kept for 24 months, then $19.99.
// Shown beside what a property manager takes (about 10%).
const AUTOPILOT_FREE = /Autopilot too|and (NOHM )?Autopilot\.|the books and (NOHM )?Autopilot|Autopilot[^<.]{0,40}\b(free|included)\b|Optional, and free/i;
const A = '<span data-rental="autopilot">\\$10</span>';
const AR = '<span data-rental="autopilotRegular">\\$19\\.99</span>';
const AP_ONE = `${A}/month per rental when you turn it on before ${D}, kept for 24 months \\(then ${AR}\\)\\.`;
const AP_BIG = `Turn it on before ${D} and keep ${A}/mo per rental for 24&nbsp;months\\. Then ${AR}/mo\\.`;
const AP_SHARE = '<span data-rental-share="autopilot" data-share-of="1500">0\\.7%</span>';
const PM = `A property manager takes about 10% of the rent: \\$150 a month on a \\$1,500 home\\. Autopilot is ${A}, about ${AP_SHARE}`;
const PM_DATED = `${PM}, for 24 months when you turn it on before ${D} \\(then ${AR}\\)\\.`;

test('Autopilot is priced, never free, with the property manager line beside it', async () => {
  const autopilotTopic = await read('landlords/autopilot/index.html');
  const home = await read('index.html');
  const free = await read('go/free/index.html');
  for (const [name, page] of [['/landlords', landlords], ['/', home], ['/go/landlords', ad], ['/for/landlords', role], ['/landlords/autopilot', autopilotTopic]]) {
    assert.doesNotMatch(page, AUTOPILOT_FREE, name);
    assert.doesNotMatch(page, /15%/, name);
  }
  // Shown big: $10, the regular $19.99 struck through, the dated line right under it.
  for (const [name, page] of [['/landlords', landlords], ['/', home]]) {
    assert.match(page, new RegExp(`<h3>NOHM Autopilot</h3>\\s*<div class="price"><b data-rental="autopilot">\\$10</b><span class="per">/mo</span> <s><span class="sr">Regular price </span>${AR}</s></div>\\s*<p class="until">${AP_BIG}</p>`), name);
    assert.match(page, new RegExp(`${PM}\\.`), name);
    assert.match(page, new RegExp(`It&rsquo;s optional: ${AP_ONE}`), name);
    assert.match(page, /NOHM Autopilot is optional, priced below\./, name);
  }
  assert.match(autopilotTopic, new RegExp(`<p class="name">NOHM Autopilot</p>\\s*<p class="price">${A}<span class="mo">/mo</span> <s><span class="sr">Regular price </span>${AR}</s></p>\\s*<p class="per until">${AP_BIG}</p>`));
  // On its own line the share carries the date too.
  assert.match(autopilotTopic, new RegExp(PM_DATED));
  assert.match(role, new RegExp(PM_DATED));
  // In one line.
  for (const [name, page] of [['/go/landlords', ad], ['/go/landlords/old', adOld], ['/go/free', free]]) {
    assert.match(page, new RegExp(`<dt>Autopilot</dt><dd>Optional\\. ${AP_ONE}`), name);
  }
  assert.match(ad, /A property manager takes about 10% of the rent: \$150 a month on a \$1,500 home\./);
  // The plan card keeps Autopilot optional and priced.
  assert.match(role, new RegExp(`NOHM Autopilot is optional, and it runs the rental for you: ${AP_ONE}`));
});

test('the typed fallbacks match /pricing.js: $10, the regular $19.99, and its share of $1,500', async () => {
  const autopilot = Number(pricing.match(/^\s*autopilot:\s*([\d.]+)/m)[1]);
  const regular = Number(pricing.match(/^\s*autopilotRegular:\s*([\d.]+)/m)[1]);
  const share = `${Math.round((autopilot / 1500) * 1000) / 10}%`;
  assert.equal(share, '0.7%');
  let shown = 0;
  for (const f of await walk('')) {
    if (f.startsWith('vendor/')) continue;
    const page = await read(f);
    for (const m of page.matchAll(/data-rental="autopilot">([^<]+)</g)) { shown += 1; assert.equal(m[1], `$${autopilot}`, f); }
    for (const m of page.matchAll(/data-rental="autopilotRegular">([^<]+)</g)) assert.equal(m[1], `$${regular}`, f);
    for (const m of page.matchAll(/data-(?:rental|price)-share="[^"]+" data-share-of="\d+">([^<]+)</g)) assert.equal(m[1], share, f);
  }
  assert.ok(shown >= 15, 'the pages show it');
});

test('Autopilot: $19.99 is only ever the price to come, with the date beside it, and nothing hurries anyone', async () => {
  // One date for both prices, never a second one.
  assert.deepEqual(pricing.match(/'\d{4}-\d{2}-\d{2}'/g).filter((d) => d !== "'2027-03-20'"), []);
  assert.doesNotMatch(pricing, /autopilot(Regular)?(From|Until|Date)\s*:/i);
  for (const f of await walk('')) {
    if (f.startsWith('vendor/')) continue;
    const page = await read(f);
    // Every $19.99 is the regular price's span, said as struck through or "then".
    for (const m of page.matchAll(/\$19\.99/g)) {
      const before = page.slice(Math.max(0, m.index - 90), m.index);
      assert.match(before, /(<span class="sr">Regular price <\/span>|\bthen )<span data-rental="autopilotRegular">$/i, `${f}: $19.99 as a current price`);
    }
    // The server's one-price key can't say both prices: a page that read it would show $19.99 as today's.
    assert.doesNotMatch(page, /data-price(-share)?="RENTAL_AUTOPILOT_PER_RENTAL_MONTHLY"/, f);
    if (!/data-rental="autopilot"/.test(page)) continue;
    assert.match(page, new RegExp(D), f);
    assert.match(page, /24(&nbsp;| )months/, f);
    assert.match(page, /<script src="\/pricing\.js"( defer)?><\/script>/, f);
    const body = page.slice(page.indexOf('<body'));
    assert.doesNotMatch(body, /limited[ -]time|\bhurry\b|act now|act fast|countdown|only \d+ (left|days)|ends soon|last chance/i, f);
    assert.doesNotMatch(page, /1\.3%/, f);
  }
});

test('the founding-partner line is on no page of the site except the SMS, privacy and terms pages', async () => {
  // Those three describe the founder's welcome text that really goes to the
  // few existing founding partners (compliance wording): left as they are.
  const allowed = new Set(['sms/index.html', 'privacy/index.html', 'terms/index.html']);
  const files = (await walk('')).filter((f) => !f.startsWith('vendor/') && !f.startsWith('landlords/forms/') && !f.startsWith('landlords/guides/'));
  for (const f of files) {
    if (allowed.has(f)) continue;
    assert.doesNotMatch(await read(f), /founding partner|first 10,000|free for good/i, f);
  }
  for (const f of allowed) assert.match(await read(f), /Founding Partner/, f);
});

// Background and credit checks (owner, 2026-11-20: "On the site just put
// background and credit check it's ok we will get it done before the signup
// starts don't want to forget to go back"). The site said "coming soon" from
// 2026-11-19, while they were not live for real renters; it now says a
// landlord gets a background and credit check, in those words, paid by the
// applicant, and nothing more: no price, no provider, no income or bank
// check. THEY MUST BE ON before sign-ups and ads start; if they are not, the
// "coming soon" wording comes back (git show 3d4c1e3). The Terms' section C.2
// ("NOHM may offer ... background checks of service providers") and the
// Privacy Policy's Plaid section are legal wording, not marketing.
const SAID = [/background and credit checks?/gi];
const NOT_SAID = /Certn|RENTAL_APPLICATION_FEE|data-rental="application"|paidScreening|Income Check|W-2|credit and criminal|checks the bank|fake paperwork|adverse-action|coming soon to NOHM|Background checks are (coming soon|not on yet)/i;

test('background and credit checks: said in those words, with no price, provider or income check', async () => {
  const legal = new Set(['terms/index.html', 'privacy/index.html']);
  const files = (await walk('')).filter((f) => !f.startsWith('vendor/') && !f.startsWith('landlords/forms/') && !f.startsWith('landlords/guides/'));
  for (const f of files) {
    if (legal.has(f)) continue;
    let page = await read(f);
    assert.doesNotMatch(page, NOT_SAID, f);
    for (const re of SAID) page = page.replace(re, '');
    assert.doesNotMatch(page, /background check|credit check/i, `${f}: said some other way`);
  }
  // No $50 on a landlord or renter page (it was the background check's price).
  for (const f of [...HAND, 'renters/index.html', 'for/renters/index.html', 'landlords/tenant-screening/index.html', 'landlords/rental-listings/index.html']) {
    assert.doesNotMatch(await read(f), /\$50\b/, f);
  }
  // The topic page keeps its address; the tiles follow.
  const topic = await read('landlords/tenant-screening/index.html');
  assert.match(topic, /<title>Tenant Screening for Landlords: Background and Credit Checks \| NOHM<\/title>/);
  assert.match(topic, /<h1>Tenant screening\.<\/h1>/);
  assert.match(landlords, /<li><a href="\/landlords\/tenant-screening\/">Tenant screening<span>Background and credit checks<\/span><\/a><\/li>/);
  assert.match(role, /<h3>Screen applicants\.<\/h3>\s*<p>They apply on their phone\. You see their background and credit check in the app\.<\/p>/);
  // The landlord page's story names it where the next tenant applies.
  assert.match(landlords, /You see her background and credit check, pick your renter/);
  // The ad page shows two app pictures; the third said "Rent collection is free".
  assert.equal([...ad.matchAll(/<figure>/g)].length, 2);
  assert.doesNotMatch(ad, /tools\.webp/);
});

// No landlord page promises a complete list of costs. The app's plan terms
// also list Stripe's payment processing fees (payout fees, a monthly account
// fee, dispute and returned payment fees, taken from rent collected), and
// whether the payout and account fees reach a landlord depends on the kind of
// payout account the server gives them. Until that is settled the pages say
// how NOHM gets paid and what a landlord pays NOHM, and no more than that.
test('no landlord page claims to list every cost', () => {
  const COMPLETE = /every way|all of it|exactly what it costs|every cost|here(&rsquo;s| is) what it costs|the whole catch/i;
  for (const [name, page] of [['/landlords', landlords], ['/for/landlords', role], ['/go/landlords', ad], ['/go/landlords/old', adOld]]) {
    // The words people read: the head's description and the body, not the CSS comments.
    const read = page.match(/<meta name="description" content="([^"]+)"/)[1] + page.slice(page.indexOf('<body'));
    assert.doesNotMatch(read, COMPLETE, name);
  }
  assert.match(ad, /<h2>What&rsquo;s the catch\?<\/h2>\s*<p>Here is how NOHM gets paid, and what you pay NOHM\.<\/p>/);
  assert.match(ad, /<meta name="description" content="[^"]*No cut of your rent\. Here is how NOHM gets paid\." \/>/);
  assert.match(landlords, /Your first month is free, and you can cancel any time\. Here is how NOHM gets paid, and what you pay NOHM\.<\/p>/);
});
