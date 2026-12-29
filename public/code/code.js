// What /code reads from its address: "#347179", and "#347179-web" when the
// code is typed into a web page (the admin panel, a shared application), so
// the page doesn't offer the app. Anything else is no code: a made-up link
// can never make this page say something of its own.
export function readCode(hash) {
  const m = /^#(\d{6})(-web)?$/.exec(hash || '');
  return m ? { code: m[1], web: Boolean(m[2]) } : null;
}

/** An iPhone or iPad: where nohm:// brings the app back. */
export const onApplePhone = (nav) => /iPhone|iPad|iPod/.test(nav.userAgent || '');

export const WORDS = {
  tap: 'Tap Copy code, then paste it where you’re signing in.',
  copied: 'Copied. Go back to where you’re signing in and paste it.',
  copiedApp: 'Copied. Go back to NOHM and tap Paste code.',
  hold: 'Press and hold the code above to copy it.',
  none: 'Open this page with the Copy code button in your email.',
};
