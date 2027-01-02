// The page's head for what it shows: its title, canonical, share tags
// and robots (lib/search.js searchHead, lib/listing.js listingHead).

export function setHead(head) {
  const tag = (sel, make) => document.head.querySelector(sel) || document.head.appendChild(make());
  const meta = (attr, name) => tag(`meta[${attr}="${name}"]`, () => {
    const m = document.createElement('meta');
    m.setAttribute(attr, name);
    return m;
  });
  tag('link[rel="canonical"]', () => {
    const c = document.createElement('link');
    c.rel = 'canonical';
    return c;
  }).href = head.canonical;
  meta('property', 'og:url').setAttribute('content', head.ogUrl);
  meta('property', 'og:title').setAttribute('content', head.title);
  meta('name', 'robots').setAttribute('content', head.robots);
  document.title = head.title;
}
