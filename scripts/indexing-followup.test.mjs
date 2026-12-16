import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { auditDocument } from '../src/seo-audit.js';
import { CATALOGUE_LINKS } from '../src/catalogue-links.js';
import { DEST, destinationHref } from '../src/destinations.js';
import { NEWS, articleSlug } from '../src/news-data.js';
import { editorialPlan } from '../src/editorial-plan.js';
import { syncFailure } from './check-sync-report.mjs';
assert.equal(syncFailure({ inserted: 0, alreadyKnown: 12 }), null);
assert.ok(syncFailure({ blocked: true, inserted: 0 }));
assert.ok(syncFailure({ parseMiss: true, inserted: 0 }));
assert.equal(syncFailure({ parseMiss: true, inserted: 2 }), null);
assert.ok(syncFailure({ job: 'machinery', failed: [{}] }));
assert.ok(syncFailure({}));
assert.equal(editorialPlan(new Date('2026-10-09'), 100).length, 4);
assert.equal(editorialPlan(new Date('2026-10-09'), 1).length, 2);
assert.ok(editorialPlan(new Date('2026-10-09')).every(x=>x.status==='review-required' && x.due.startsWith('2026-10-')));
const config = JSON.parse(readFileSync('vercel.json'));
const paths = [...DEST.map(d=>destinationHref(d[0])), ...NEWS.map(a=>'/news/'+(a.slug||articleSlug(a)))];
for (const path of paths) {
  const rule = config.rewrites.find(r=>r.source===path);
  assert.equal(rule?.destination, path+'/index.html');
  assert.ok(config.rewrites.indexOf(rule) < config.rewrites.findIndex(r=>r.destination==='/index.html'));
  const dom = new JSDOM(readFileSync('dist'+path+'/index.html', 'utf8'));
  const d=dom.window.document;
  assert.equal(d.querySelectorAll('h1').length, 1, path);
  assert.equal(d.querySelectorAll('link[rel="canonical"]').length, 1);
  assert.equal(d.querySelector('link[rel="canonical"]').href, 'https://ar7traders.com'+path);
  assert.ok(d.querySelector('main').textContent.length > 400);
  assert.ok(d.querySelector('script[type="module"][src^="/assets/"]'));
  assert.ok(!d.querySelector('meta[name="robots"]').content.includes('noindex'));
  if(path.startsWith('/destinations/')) assert.equal(JSON.parse(d.getElementById('destination-faq-jsonld').textContent).mainEntity.length, 5);
  dom.window.close();
}
// ---------------------------------------------------------------------------
// 2026-11-10 (SEO report: 460/493 live pages failed "Canonical URL"): every
// static public route now ships a prerendered HEAD — same applySeo() output
// the client produces, body left as the untouched shell so hydration is
// byte-for-byte what these routes always served. Pins: the rewrite exists and
// sits BEFORE the SPA catch-all, the baked canonical is the route itself, the
// page stays indexable, and the shell boot element is still in the body.
// The homepage '/' and per-vehicle routes intentionally stay shell-served
// (runtime canonical): Vercel serves /index.html from the filesystem before
// rewrites, and the shell must keep NO canonical for client-rendered routes.
// ---------------------------------------------------------------------------
import { MACHINES, machineHref, MACHINE_TYPES } from '../src/machinery-data.js';
const staticHeadRoutes = [
  '/inventory', '/auction', '/services', '/brands', '/destinations', '/tools',
  '/world', '/howbuy', '/news', '/about', '/reviews', '/faq', '/contact',
  '/shipping', '/machinery', '/privacy', '/cookies', '/terms',
  // 2026-12-15: the two catalogue landings were shell-served, so the first
  // HTML pass for the richest pages on the site was the home page's head.
  '/left-hand-drive', '/japan-cars',
  ...MACHINE_TYPES.map(t => '/machinery/' + t.toLowerCase()),
  ...MACHINES.map(machineHref)
];
const catchAllIndex = config.rewrites.findIndex(r => r.destination === '/index.html');
for (const path of staticHeadRoutes) {
  const rule = config.rewrites.find(r => r.source === path);
  assert.equal(rule?.destination, path + '/index.html', `${path} needs a rewrite to its prerendered file`);
  assert.ok(config.rewrites.indexOf(rule) < catchAllIndex, `${path} rewrite must sit before the SPA catch-all`);
  const dom = new JSDOM(readFileSync('dist' + path + '/index.html', 'utf8'));
  const d = dom.window.document;
  assert.equal(d.querySelectorAll('link[rel="canonical"]').length, 1, path);
  assert.equal(d.querySelector('link[rel="canonical"]').href, 'https://ar7traders.com' + path, path);
  assert.ok(!d.querySelector('meta[name="robots"]').content.includes('noindex'), path);
  assert.ok(d.title.length > 10 && d.querySelector('meta[name="description"]').content.length > 40, path);
  assert.ok(d.getElementById('ar7-boot'), path + ' keeps the untouched shell body (head-only prerender)');
  // A prerendered page carries its own route copy, so the JS-less notice must
  // not be there — it was crawlable text on every one of these pages and the
  // line a search engine can end up quoting as the snippet.
  assert.equal(d.querySelectorAll('noscript').length, 0, `${path} carries no JS-less notice`);
  assert.ok(!/This site needs JavaScript enabled/.test(readFileSync('dist' + path + '/index.html', 'utf8')),
    `${path} does not invite a crawler to quote "needs JavaScript"`);
  const nav = d.querySelector('#ar7-static-preview nav[aria-label="Browse the catalogue"]');
  assert.ok(nav, `${path} has crawlable catalogue navigation`);
  const hrefs = [...nav.querySelectorAll('a[href]')].map(a => a.getAttribute('href'));
  assert.deepEqual(hrefs, CATALOGUE_LINKS.map(([href]) => href).filter(href => href !== path), `${path} links to the public footer destinations without self-links`);
  assert.equal(auditDocument(d, {route:path, url:'https://ar7traders.com'+path}).checks.find(c=>c.id==='links').status, 'pass', `${path} has enough raw HTML links`);

  dom.window.close();
}

// ---------------------------------------------------------------------------
// 2026-11-12 (R38, owner backlog "sitemap xhtml:link alternates"): the static
// sitemap now announces every page's 15 language variants + x-default, so
// Google discovers the ?lang= URLs from the sitemap instead of having to
// crawl and render each page first. Pins: the xhtml namespace is declared,
// every <url> carries exactly 16 alternates, en and x-default point at the
// clean URL, and the variant URLs use the ?lang= parameter R36 shipped.
// ---------------------------------------------------------------------------
{
  const sm = readFileSync('public/sitemap.xml', 'utf8');
  assert.ok(sm.includes('xmlns:xhtml="http://www.w3.org/1999/xhtml"'),
    'the urlset declares the xhtml namespace for the alternate links');
  const urlBlocks = sm.split('<url>').slice(1);
  assert.ok(urlBlocks.length >= 60, `the sitemap still lists the full site (${urlBlocks.length} URLs)`);
  for (const block of urlBlocks) {
    const loc = block.match(/<loc>([^<]+)<\/loc>/)[1];
    const alts = [...block.matchAll(/<xhtml:link rel="alternate" hreflang="([^"]+)" href="([^"]+)"\/>/g)];
    assert.equal(alts.length, 16, `${loc} carries 15 language alternates + x-default`);
    const byLang = Object.fromEntries(alts.map(a => [a[1], a[2]]));
    assert.equal(byLang.en, loc, `${loc}: the en alternate is the clean URL`);
    assert.equal(byLang['x-default'], loc, `${loc}: x-default is the clean URL`);
    assert.ok(byLang.ur.includes('lang=ur') && byLang.sw.includes('lang=sw'),
      `${loc}: variants use the ?lang= parameter`);
  }
}

console.log(`Indexing follow-up: ${paths.length + staticHeadRoutes.length} HTML routes, sitemap alternates, sync health and editorial cadence pass.`);

// ---------------------------------------------------------------------------
// 2026-12-15 (owner forwarded an outside SEO read: "all indexed subpages share
// the exact same meta description"). That is not true of the prerendered HTML —
// and this block is what proves it and keeps it true. Every HTML file the build
// emits must carry its own <title> and its own meta description: no two pages
// may share either, and none may inherit the home page's pair. A duplicate cost
// every one of these pages its own snippet.
// ---------------------------------------------------------------------------
{
  const files = [];
  const walk = dir => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = dir + '/' + entry.name;
      if (entry.isDirectory()) { if (entry.name !== 'assets') walk(full); }
      else if (entry.name === 'index.html' || entry.name === '404.html') files.push(full);
    }
  };
  walk('dist');
  assert.ok(files.length > 50, `the build emits the prerendered routes (${files.length} files)`);

  const titles = new Map(), descriptions = new Map(), clashes = [], inherited = [];
  const home = new JSDOM(readFileSync('dist/index.html', 'utf8')).window.document;
  const homeTitle = home.title;
  const homeDescription = home.querySelector('meta[name="description"]').content;
  for (const file of files) {
    const dom = new JSDOM(readFileSync(file, 'utf8'));
    const doc = dom.window.document;
    const title = doc.title;
    const description = doc.querySelector('meta[name="description"]')?.content || '';
    const route = file === 'dist/index.html' ? '/'
      : '/' + file.replace(/^dist\//, '').replace(/\/(index\.html|404\.html)$/, '');
    dom.window.close();
    assert.ok(title.length > 10, `${route} has a title`);
    assert.ok(description.length > 40, `${route} has a meta description`);
    if (route !== '/' && route !== '/404') {
      if (title === homeTitle && description === homeDescription) inherited.push(route);
      if (titles.has(title)) clashes.push(`title ${route} == ${titles.get(title)}`);
      if (descriptions.has(description)) clashes.push(`description ${route} == ${descriptions.get(description)}`);
    }
    titles.set(title, route);
    descriptions.set(description, route);
  }
  assert.deepEqual(inherited, [], 'no prerendered page may publish the home page title and description');
  assert.deepEqual(clashes, [], 'every prerendered page names itself');
  console.log(`  ✓ ${files.length} prerendered pages, ${titles.size} distinct titles, ${descriptions.size} distinct descriptions`);
}
