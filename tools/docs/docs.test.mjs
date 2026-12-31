// /free-landlord-documents: nothing between a visitor and a download, only
// documents that exist, the honest lines, and the ad slots' rules.
//   Run: node --test tools/docs/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from '../seo/build.mjs';
import { SPONSORS, AD_SLOTS_ON } from '../../public/free-landlord-documents/sponsors.js';
import { SLOTS, LABEL, today, sponsorProblems, sponsorFor, fillSlots } from '../../public/free-landlord-documents/lib/slots.js';

const PUBLIC = new URL('../../public/', import.meta.url);
const DIR = 'free-landlord-documents/';
const read = (p) => fs.readFileSync(new URL(p, PUBLIC), 'utf8');
const DOCS = ['move-in-checklist', 'notice-of-entry', 'rent-increase-notice'];
const hub = read(`${DIR}index.html`);
const single = DOCS.map((d) => [d, read(`${DIR}${d}/index.html`)]);
const ads = read(`${DIR}advertise/index.html`);
const all = [['hub', hub], ...single, ['advertise', ads]];

test('nothing stands between a visitor and a download: no form, no field but the state', () => {
  for (const [n, p] of all) {
    assert.doesNotMatch(p, /<form|<input|<textarea|<dialog/i, n);
    assert.doesNotMatch(p, /to continue|enter your (email|phone|cell)/i, n);
  }
  for (const f of ['page.js', 'lib/picker.js', 'lib/states.js', 'lib/slots.js']) {
    assert.doesNotMatch(read(DIR + f), /fetch\(|XMLHttpRequest|sendBeacon|sessionStorage|\bcookie|innerHTML|["'`]https?:/, f);
  }
});

test('every PDF is linked from its page, every link is a real PDF', () => {
  for (const [d, p] of single) {
    const linked = [...p.matchAll(/class="get" href="\/([^"]+\.pdf)" download/g)].map((m) => m[1].split('/').pop()).sort();
    const files = fs.readdirSync(new URL(`${DIR}files/${d}/`, PUBLIC)).sort();
    assert.deepEqual(linked, files, d);
    for (const f of files) assert.equal(fs.readFileSync(new URL(`${DIR}files/${d}/${f}`, PUBLIC)).subarray(0, 5).toString(), '%PDF-', f);
    // The states the script sends to the app instead are exactly those with no file.
    const states = [...p.matchAll(/<option value="([a-z-]+)" data-code="[A-Z]{2}">/g)].map((m) => m[1]);
    assert.equal(states.length, 51);
    const missing = p.match(/data-missing="([^"]*)"/)[1].split(' ').filter(Boolean).sort();
    assert.deepEqual(missing, states.filter((s) => !files.includes(`${s}-${d}.pdf`)).sort(), d);
  }
});

test('the honest lines, and none of the words the site never uses', () => {
  for (const [n, p] of [['hub', hub], ...single]) {
    assert.match(p, /general templates, not legal advice\. You fill them in, check them against your own state and local rules, and send them yourself\. NOHM doesn&rsquo;t send or serve them\./, n);
    assert.match(p, /<a class="btn" href="\/join\/landlord\/\?from=free-docs">Sign up free<\/a>\s*<p class="price-line">Free to add your rentals\. Rent collection <span data-rental="plan">\$7\.99<\/span>\/mo, first month free\.<\/p>/, n);
    assert.equal([...p.matchAll(/class="btn"/g)].length, 1, `${n}: one blue button`);
  }
  assert.match(hub, /NOHM doesn&rsquo;t write leases/);
  for (const [n, p] of all) {
    const words = p.slice(p.indexOf('<main>'), p.indexOf('</main>')).replace(/<[^>]+>/g, ' ');
    assert.doesNotMatch(words, /—|&mdash;|!|lawyer|attorney|free forever|always free|free for good|verif|income|cheapest|#1/i, n);
  }
  // No traffic numbers and no price nobody set.
  assert.doesNotMatch(ads.replace(/<[^>]+>/g, ' '), /visitors|views|impressions|per month|\d+%|\$\d/i);
});

// ── The ad slots ──
const good = { slot: 'card', name: 'Pretend Paint Co.', image: '/free-landlord-documents/sponsors/pretend.png', link: 'https://www.example.com/', alt: 'Paint', start: '2027-01-01', end: '2027-01-31' };

test('a sponsor shows only from its first day to its last, in Central time', () => {
  assert.equal(sponsorFor([good], 'card', '2026-12-31'), null);
  assert.equal(sponsorFor([good], 'card', '2027-01-01'), good);
  assert.equal(sponsorFor([good], 'card', '2027-01-31'), good);
  assert.equal(sponsorFor([good], 'card', '2027-02-01'), null);
  assert.equal(sponsorFor([good], 'banner', '2027-01-10'), null);
  assert.equal(today(new Date('2027-01-01T05:59:00Z')), '2026-12-31');
  assert.equal(today(new Date('2027-01-01T06:00:00Z')), '2027-01-01');
});

test('a remote picture, a script, a bad link or a missing field is never shown', () => {
  assert.deepEqual(sponsorProblems(good), []);
  for (const bad of [
    { image: 'https://ads.example.com/a.png' }, { image: '//ads.example.com/a.png' }, { image: 'data:image/png;base64,AA' },
    { image: '/free-landlord-documents/sponsors/../a.png' }, { image: '/free-landlord-documents/sponsors/a.js' }, { image: '/free-landlord-documents/sponsors/a.svg' },
    { link: 'javascript:alert(1)' }, { link: 'http://example.com/' }, { name: '' }, { alt: '' }, { start: '' }, { end: 'soon' }, { end: '2026-01-01' }, { slot: 'popup' },
  ]) {
    assert.ok(sponsorProblems({ ...good, ...bad }).length, JSON.stringify(bad));
    assert.equal(sponsorFor([{ ...good, ...bad }], 'card', '2027-01-10'), null, JSON.stringify(bad));
  }
});

// Just enough of an element for lib/slots.js.
function el() {
  const at = {}, parts = {}, classes = new Set();
  return { at, parts, classes, kids: null, textContent: '',
    setAttribute: (k, v) => { at[k] = v; }, getAttribute: (k) => at[k], classList: { add: (c) => classes.add(c) },
    querySelector: (q) => (parts[q] ??= el()), replaceChildren(...k) { this.kids = k; } };
}
const fakeDoc = { createElement: (tag) => Object.assign(el(), { tag }) };
const boardOf = (slot) => { const b = el(); b.setAttribute('data-slot', slot); return b; };

test('a sold board says "Sponsored" and links as an ad; an empty one is left as built', () => {
  const sold = boardOf('card'), empty = boardOf('banner');
  fillSlots({ querySelectorAll: () => [sold, empty] }, [good], '2027-01-10', fakeDoc);
  assert.equal(sold.parts['.board__label'].textContent, 'Sponsored');
  assert.equal(LABEL, 'Sponsored');
  assert.equal(sold.at.rel, 'sponsored noopener');
  assert.equal(sold.at.href, good.link);
  assert.match(sold.at['aria-label'], /^Sponsored: Pretend Paint Co\./);
  assert.deepEqual(sold.parts['.board__face'].kids.map((k) => [k.tag, k.at.src]), [['img', good.image]]);
  assert.deepEqual(empty.at, { 'data-slot': 'banner' });
  assert.deepEqual(empty.parts, {});
});

// The pages with the boards switched on or off (AD_SLOTS_ON, sponsors.js),
// whichever way the switch is now.
const built = (on) => {
  const out = build(on);
  const at = (p) => out.get(fileURLToPath(new URL(`${DIR}${p}index.html`, PUBLIC)));
  return { hub: at(''), single: DOCS.map((d) => [d, at(`${d}/`)]), ads: at('advertise/') };
};

test('switched off: no billboard and no sponsor line on the documents pages, one quiet link on the hub', () => {
  const { hub, single, ads } = built(false);
  for (const [n, p] of [['hub', hub], ...single]) assert.doesNotMatch(p, /class="board|data-slot|docs__ad|YOUR AD HERE|Sponsor|billboard/i, n);
  assert.equal([...hub.matchAll(/href="\/free-landlord-documents\/advertise\/"/g)].length, 1);
  assert.ok(hub.indexOf('>Advertise here</a>') > hub.indexOf('Sign up free'));
  for (const [n, p] of single) assert.doesNotMatch(p, /advertise\//, n);
  // The Advertise page is still the size guide, and claims no spot is showing.
  assert.equal([...ads.matchAll(/class="board board--/g)].length, 3);
  assert.match(ads, /Ad space opens soon\. Tell us you&rsquo;re interested\./);
  assert.doesNotMatch(ads, /There are three billboards|could be yours|Ask for a spot/);
});

test('the site is built the way the switch says', () => {
  const want = built(AD_SLOTS_ON);
  assert.equal(hub, want.hub);
  assert.equal(ads, want.ads);
  assert.doesNotMatch(read('menu.js'), /advertise/);
});

test('switched on: empty billboards that lead to the Advertise page', () => {
  const { hub, single, ads } = built(true);
  const slots = (p) => [...p.matchAll(/<a class="board[^"]*" data-slot="([a-z]+)" href="([^"]+)" aria-label="([^"]+)">(.*?)<\/a>/g)];
  const check = (n, p, want) => {
    const found = slots(p);
    assert.deepEqual(found.map((m) => m[1]), want, n);
    for (const m of found) {
      assert.ok(SLOTS.includes(m[1]));
      assert.equal(m[2], '/free-landlord-documents/advertise/');
      assert.equal(m[3], 'Ad space available: advertise here');
      assert.match(m[4], /<b>YOUR AD HERE<\/b><span>Reach landlords on this page<\/span>/);
      assert.doesNotMatch(m[4], /<img|Sponsored/);
    }
  };
  check('hub', hub, ['card', 'banner']);
  for (const [n, p] of single) check(n, p, ['page']);
  // The card comes right after the fourth document.
  assert.equal([...hub.slice(0, hub.indexOf('data-slot="card"')).matchAll(/<article class="doc/g)].length, 4);
  assert.match(ads, /href="mailto:admin@nohm\.app/);
  assert.match(ads, /doesn&rsquo;t check or endorse sponsors[^<]*nothing about choosing tenants/);
});

test('no script or picture on these pages comes from another site', () => {
  for (const [n, p] of all) assert.doesNotMatch(p, /<(script|img|iframe|source)[^>]* src="(https?:)?\/\//i, n);
  assert.match(read(`${DIR}docs.css`), /prefers-reduced-motion: reduce\) \{ \.board__face::before \{ animation: none/);
});

test('every sponsor in the data file can be shown, and its picture is there', () => {
  for (const s of SPONSORS) {
    assert.deepEqual(sponsorProblems(s), [], s.name);
    assert.ok(fs.existsSync(new URL(`.${s.image}`, PUBLIC)), `${s.name}: ${s.image}`);
  }
});
