// After Publish. "Your rental is live!" only once the page renters open
// answered 200 (lib/live.js). Then one link to share: copied for real, or
// shown selected so it can be copied by hand.

import { h, clear, button } from '../../nohm/dom.js';
import { copyText, nativeShare, manualCopy } from '../../nohm/clipboard.js';
import { streetOf } from '../../join/lib/landlord.js';
import { pageAnswers } from '../lib/live.js';
import { shareLink, shareExtra, hiddenWords } from '../lib/facts.js';
import { screen, icon, errLine, inline, friendly, actionButton } from './parts.js';

export function shareScreen(a) {
  const l = a.draft.listing;
  const link = shareLink(l);
  const head = h('div', { role: 'status' });
  const main = h('div.ly-actions');
  // The next one is a real button, not a small link (owner, 2027-01-02).
  const next = h('div.ly-actions.ly-another', [button('List another rental', { kind: 'sec', key: 'another', onClick: () => a.restart({ pick: true }) })]);
  const more = h('div.ly-foot', [
    inline('Edit listing', 'edit', () => a.openStep('preview')),
    inline('Pause listing', 'pause', async () => {
      if (!window.confirm('Pause this listing? Renters won’t see it until you publish it again.')) return;
      try { await a.pause(); } catch (ex) { a.toast(friendly(ex)); }
    }),
  ]);
  const say = (title, line, ok = false) => clear(head).append(...[ok ? icon('check', 'lp-ic-ok') : null, h('h1.b-h1', title), line ? h('p.b-sub', line) : null].filter(Boolean));
  let gone = false;
  a.onLeave(() => { gone = true; });

  async function check() {
    clear(main);
    if (l.live === false) return say('Published, but not showing.', `${hiddenWords(l.hiddenBecause)}.`);
    if (!link) return say('Published.', 'The link isn’t ready yet. Reload this page in a minute.');
    say('Publishing…', 'Checking that renters can open your page.');
    const is = await pageAnswers(link);
    if (gone) return;
    if (is === 'live') {
      say('Your rental is live!', `Share the link to ${streetOf(a.rental)}.`, true);
      main.append(tools(a, l, link));
    } else if (is === 'down') {
      say('Published, but the page isn’t open yet.', 'Your listing is saved. Check again in a minute before you share it.');
      main.append(button('Check again', { key: 'check-again', onClick: check }));
    } else {
      say('Published.', 'This browser couldn’t check the page. Open it to make sure before you share it.');
      main.append(h('a.b-btn', { href: link, target: '_blank', rel: 'noopener', dataset: { key: 'open-page' } }, 'View listing'), button('Check again', { kind: 'sec', key: 'check-again', onClick: check }), tools(a, l, link, { second: true }));
    }
  }
  check();
  return screen([head, main, next, more]);
}

function tools(a, l, link, { second = false } = {}) {
  const out = h('div', { role: 'status', dataset: { key: 'copy-result' } });
  const err = errLine();
  const copy = async (text, did, byHand) => {
    err.textContent = '';
    const ok = await copyText(text);
    clear(out).append(ok ? h('p.ly-copied', [icon('check', 'ly-ok'), did]) : manualCopy(text, byHand));
    if (!ok) out.scrollIntoView({ block: 'nearest' });
  };
  const copyLink = button('Copy listing link', { kind: second ? 'sec' : 'main', key: 'copy-link', onClick: () => copy(link, 'Link copied.', 'This browser didn’t let us copy. Hold or press Ctrl+C to copy the link:') });

  // Fetched now, so the tap itself can copy (a phone allows that only right on the tap).
  const post = button('Copy Facebook post', { kind: 'sec', key: 'copy-post' });
  post.hidden = true;
  a.listings.facebookPost(l.id).then((text) => {
    if (!text) return;
    post.hidden = false;
    post.addEventListener('click', () => copy(text, 'Post copied. Paste it in your Facebook group.', 'This browser didn’t let us copy. Hold or press Ctrl+C to copy the post:'));
  }).catch(() => { /* no post from this server: the link still works */ });

  const share = typeof navigator.share === 'function' ? button('Share', { kind: 'sec', key: 'share', onClick: async () => {
    const how = await nativeShare({ title: `${streetOf(a.rental)} for rent`, url: link });
    if (how === 'none') copy(link, 'Sharing didn’t open, so the link is copied.', 'Sharing didn’t open. Copy the link:');
  } }) : null;

  const flyer = shareExtra(l, 'flyer');
  const qr = shareExtra(l, 'qr.png');
  const qrBox = h('div.ly-qr', { hidden: true });
  // Fetched, so it can be saved as a file too (a download link doesn't cross sites).
  const showQr = qr ? actionButton('QR code', { kind: 'sec', key: 'qr', busy: 'One moment…', err, fn: async () => {
    if (!qrBox.hidden) { qrBox.hidden = true; return; }
    if (!qrBox.firstChild) {
      let res = null;
      try { res = await fetch(qr, { credentials: 'omit' }); } catch { /* said below */ }
      if (!res || !res.ok) throw new Error('The QR code didn’t load. Try again.');
      const src = URL.createObjectURL(await res.blob());
      qrBox.append(h('img', { src, alt: 'QR code that opens this listing', width: 220, height: 220 }), h('a.b-inline', { href: src, download: `nohm-${l.shareCode || 'listing'}.png` }, 'Save the QR code'));
    }
    qrBox.hidden = false;
  } }) : null;

  return h('div.ly-share', [
    h('p.ly-link', { dataset: { key: 'link' } }, link.replace(/^https?:\/\//, '')),
    copyLink, out,
    h('div.ly-grid', [
      post, share,
      second ? null : h('a.b-btn.sec', { href: link, target: '_blank', rel: 'noopener', dataset: { key: 'view' } }, 'View listing'),
      showQr,
      flyer ? h('a.b-btn.sec', { href: flyer, target: '_blank', rel: 'noopener', dataset: { key: 'flyer' } }, 'Print flyer') : null,
    ]),
    err, qrBox,
    h('div.ly-app', { dataset: { key: 'app' } }, [
      h('p', 'When someone applies, we’ll email you. Read and answer applications in the NOHM app: sign in the same way.'),
      h('div.store-cta', [h('ul.store-cta__badges', stores().map(badge))]),
    ]),
  ]);
}

/** This phone's store, or both on a computer. */
const stores = () => {
  const ua = navigator.userAgent;
  return /Android/i.test(ua) ? ['android'] : /iPhone|iPad|Mobi/i.test(ua) ? ['ios'] : ['ios', 'android'];
};

function badge(store) {
  const ios = store === 'ios';
  return h('li', [h(`a.store-badge.store-badge--${ios ? 'app-store' : 'google-play'}`, { href: `/get/?to=${store}&from=list-your-rental`, 'aria-label': ios ? 'Download NOHM on the App Store' : 'Get NOHM on Google Play' }, [
    h('img', { src: ios ? '/img/badges/app-store.svg' : '/img/badges/google-play.png', width: ios ? 144 : 161, height: 48, alt: '' }),
  ])]);
}
