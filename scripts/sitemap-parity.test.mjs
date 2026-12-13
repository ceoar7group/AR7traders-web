#!/usr/bin/env node
// Sitemap ↔ catalogue ↔ llms.txt parity.
//
// 2026-12-12 (audit §4.4 item 14). The expensive bug of this project was §1.1:
// the China cars catalogue existed, rendered, and was invisible to search
// engines because nothing that advertises pages had been told about it. Three
// files advertise this site:
//
//   • public/sitemap.xml      — what crawlers read;
//   • public/llms.txt         — what AI answer engines read;
//   • src/routing.js          — what the app can actually render.
//
// Nothing asserted that the three agree. This does, in both directions:
//
//   1. every URL in the sitemap resolves to a real route (a sitemap that
//      advertises a dead path is worse than none);
//   2. every public catalogue the app renders is in the sitemap and in
//      llms.txt (the §1.1 bug class);
//   3. staff/private routes are in neither (a leaked /crm in a sitemap is an
//      invitation to index an internal tool);
//   4. the sitemap is canonical, unique, and well-formed.
//
// Add a public page to `src/routing.js` without advertising it and this fails.
import { readFileSync } from 'node:fs';
import { PAGES, parseRoute } from '../src/routing.js';
import { isStaffNoindexPath } from '../src/seo-url.js';
import { MACHINE_TYPES } from '../src/machinery-data.js';

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log('  \u2713 ' + msg); } else { fail++; console.error('  \u2717 ' + msg); } };

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const sitemap = read('public/sitemap.xml');
const llms = read('public/llms.txt');

const locs = [...sitemap.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/g)].map(m => m[1]);
const paths = locs.map(url => {
  try { return new URL(url).pathname.replace(/\/+$/, '') || '/'; } catch { return null; }
});

console.log('\n-- the sitemap is canonical and well formed --');
ok(/^<\?xml version="1\.0" encoding="UTF-8"\?>/.test(sitemap.trim()), 'it declares itself as XML');
ok(/<urlset[^>]+xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9"/.test(sitemap), 'with the sitemaps.org urlset');
ok(locs.length > 0 && locs.length === paths.length, `every <loc> parses into a URL (${locs.length})`);
ok(locs.every(u => u.startsWith('https://ar7traders.com/')), 'every URL is https on the canonical domain');
ok(!locs.some(u => u.includes('://www.')), 'and never on www');
ok(!locs.some(u => /[?#]/.test(u)), 'no query strings or fragments are submitted');
ok(new Set(locs).size === locs.length, 'no URL is submitted twice');

console.log('\n-- every sitemap URL is a route the app resolves --');
{
  const dead = [];
  for (const path of paths) {
    const route = parseRoute({ pathname: path, search: '', hash: '' });
    if (!route?.page) dead.push(path);
  }
  ok(dead.length === 0, dead.length ? `dead paths in the sitemap: ${dead.join(', ')}` : 'all sitemap URLs resolve to a page');
  ok(!paths.some(isStaffNoindexPath), 'and none of them is a staff or noindex route');
  const external = paths.filter(p => p.startsWith('/api') || p.endsWith('.xml') || p.endsWith('.txt'));
  ok(external.length === 0, external.length ? `non-page URLs in the sitemap: ${external.join(', ')}` : 'nothing but pages are listed');
}

console.log('\n-- every public catalogue is advertised in both files --');
{
  // The three lanes plus the machinery type pages. These are the surfaces a
  // buyer searches for, and the ones §1.1 lost.
  const catalogue = ['/inventory', '/japan-cars', '/left-hand-drive', '/machinery',
    ...MACHINE_TYPES.map(t => '/machinery/' + String(t).toLowerCase())];
  for (const path of catalogue) {
    ok(paths.includes(path), `${path} is in sitemap.xml`);
    ok(llms.includes('https://ar7traders.com' + path),
      `${path} is in llms.txt`);
  }
}

console.log('\n-- the pages the app knows about are accounted for --');
{
  // Every page in the router must be either advertised or deliberately
  // private. A new public page that is in neither list fails here.
  const PRIVATE = new Set(['crm', 'account', 'portal', 'studio', 'seo', 'call']);
  const advertisedPages = new Set(paths.map(p => parseRoute({ pathname: p, search: '', hash: '' })?.page).filter(Boolean));
  const missing = [...PAGES].filter(page => !PRIVATE.has(page) && !advertisedPages.has(page));
  ok(missing.length === 0, missing.length
    ? `routes the router knows, the sitemap does not advertise: ${missing.join(', ')}`
    : 'every non-private route the router knows is in the sitemap');
}

console.log('\n-- llms.txt points at the catalogues, not at the desks --');
{
  ok(!/ar7traders\.com\/(crm|studio|seo|account|portal)/.test(llms), 'no staff tool is named in llms.txt');
  ok(!/ar7traders\.com\/call\//.test(llms), 'no private call room is named either');
  const sitemapUrls = new Set(locs);
  const llmsUrls = [...llms.matchAll(/https:\/\/ar7traders\.com[^\s)\]]*/g)]
    .map(m => m[0].replace(/[.,;:]$/, '').replace(/\/+$/, '') || '/');
  // Everything llms.txt calls a full catalogue URL must be a URL the sitemap
  // also submits — otherwise an answer engine is being sent somewhere crawlers
  // are not told about.
  const cataloguesInLlms = llmsUrls.filter(u => /\/(inventory|japan-cars|left-hand-drive|machinery)$/.test(u));
  ok(cataloguesInLlms.length >= 4, `llms.txt names all four catalogue entry points (${cataloguesInLlms.length})`);
  const unlisted = cataloguesInLlms.filter(u => !sitemapUrls.has(u));
  ok(unlisted.length === 0, unlisted.length
    ? `llms.txt names catalogues the sitemap omits: ${unlisted.join(', ')}`
    : 'every catalogue llms.txt names is in the sitemap too');
  ok(/sitemap/i.test(llms), 'llms.txt tells an agent where the sitemaps are');
}

console.log('\n-- the editorial content is advertised too --');
{
  // repair-crawl.mjs (which runs before every production build) only ever ADDS
  // destination and news routes, so the file must already contain them all:
  // a destination page or an article that nobody can crawl is the same bug as
  // the invisible catalogue, one lane over.
  const { DEST, destinationHref } = await import('../src/destinations.js');
  const { NEWS } = await import('../src/news-data.js');
  const missingDest = DEST.map(d => destinationHref(d[0])).filter(p => !paths.includes(p));
  ok(missingDest.length === 0, missingDest.length
    ? `destination pages missing from the sitemap: ${missingDest.join(', ')}`
    : `all ${DEST.length} destination pages are in the sitemap`);
  const missingNews = NEWS.map(a => '/news/' + a.slug).filter(p => !paths.includes(p));
  ok(missingNews.length === 0, missingNews.length
    ? `articles missing from the sitemap: ${missingNews.join(', ')}`
    : `all ${NEWS.length} articles are in the sitemap`);
  ok(paths.includes('/destinations') && paths.includes('/news'), 'and their index pages are advertised as well');
}

console.log(`\nsitemap-parity: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
