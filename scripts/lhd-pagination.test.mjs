#!/usr/bin/env node
// The China car scraper has to keep finding cars.
//
// 2026-12-14, the owner's screenshot: the preview said "0 cars ready", with a
// note "Nothing came back for this run: 16 listings skipped — 16× already in the
// desk", while the desk held 16 cars. His words: "china car scrapper is not
// importing more cars may be it's not going to the next page while crawling".
//
// He was right, and the reason is in the source. bymotorcar's LHD catalogue is
// ONE page: "Showing 287 Vehicles" with a "Load More Vehicles" button, and
// https://bymotorcar.com/product-tag/lhd-left-hand-drive/page/2/ answers with the
// same first sixteen cars. So the crawl asked for page 2, got page 1 back,
// deduped it, and every run ended with the same sixteen skips. The source does
// publish all 287 product addresses in its WordPress sitemap, which needs no
// JavaScript and no button.
//
// These tests pin both halves of the fix:
//   • a page that adds no car the run has not already seen is a STALL, and the
//     walk stops instead of pretending it paged;
//   • when a run still has fewer new cars than it was asked for, it reads the
//     product sitemap and takes the addresses from there — same detail read,
//     same watermark rule, same "already in the desk" rule, same tick boxes.
import { runLhdScraper } from '../api/_lhd-scraper.js';
import {
  parseLhdSitemap, lhdSitemapCandidates, isLhdProductPath, lhdListingUrl
} from '../src/lhd-source.js';

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log('  ✓ ' + msg); } else { fail++; console.error('  ✗ ' + msg); } };
const eq = (a, b, msg) => ok(a === b, `${msg} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`);

/* ---- a desk, small enough to read --------------------------------------- */
function memDb() {
  const tables = { site_settings: [], lhd_cars: [] };
  let serial = 0;
  return {
    tables,
    storage: { from: bucket => ({
      async upload(path) { return { data: { path }, error: null }; },
      getPublicUrl(path) { return { data: { publicUrl: `https://cdn.ar7traders.com/${bucket}/${path}` } }; }
    }) },
    from(table) {
      const api = {
        _op: 'select', _rows: [],
        select() { return api; }, in() { return api; }, order() { return api; }, eqFilter() { return api; },
        insert(rows) { api._op = 'insert'; api._rows = Array.isArray(rows) ? rows : [rows]; return api; },
        update(patch) { api._op = 'update'; api._rows = [patch]; return api; },
        eq(col, val) { api._eq = [col, val]; return api; }, single() { api._single = true; return api; },
        async then(resolve, reject) { try { resolve(await api._run()); } catch (e) { reject(e); } },
        async _run() {
          if (api._op === 'update') {
            const [col, val] = api._eq || [];
            const hits = tables[table].filter(r => r[col] === val);
            for (const r of hits) Object.assign(r, api._rows[0] || {});
            return { data: hits, error: null };
          }
          if (api._op === 'insert') {
            return { data: api._rows.map(r => { serial += 1; const row = { ...r, id: serial }; tables[table].push(row); return row; }), error: null };
          }
          return { data: tables[table].slice(), error: null };
        }
      };
      return api;
    }
  };
}

/* ---- fixtures that mirror the real bymotorcar markup -------------------- */
const slugCard = (slug, title, price) => `
<li class="product">
  <a href="https://bymotorcar.com/product/${slug}/">
    <img src="https://bymotorcar.com/wp-content/uploads/2026/09/${slug}-1-768x526.webp">
    <h2 class="woocommerce-loop-product__title">${title}</h2>
    <span class="price">$${price}</span>
    <span>Steering LHD</span>
  </a>
</li>`;

const CARS = Array.from({ length: 16 }, (_, i) => ({
  slug: `archive-car-${i + 1}`,
  title: `Used 2022 Archive Car ${i + 1}`,
  price: 5000 + i * 100
}));
const archiveGrid = `<ul class="products">${CARS.map(c => slugCard(c.slug, c.title, c.price)).join('')}</ul>
<button class="load-more">Load More Vehicles</button>`;

const NEW_CARS = Array.from({ length: 5 }, (_, i) => ({
  slug: `lot-car-${i + 1}`,
  title: `Used 2023 Sitemap Car ${i + 1}`,
  price: 12000 + i * 500
}));
const MARKED_CAR = { slug: 'marked-car', title: 'Used 2023 Marked Car', price: 9000 };

const detailPage = ({ slug, title, price, marked = false }) => {
  const stem = marked ? `${slug}-watermarked` : slug;
  const photo = n => `https://bymotorcar.com/wp-content/uploads/2026/09/${stem}-${n}.webp`;
  return `<html><head>
<meta property="og:image" content="${photo(1)}">
</head><body>
<h1>${title}</h1>
<div class="woocommerce-product-gallery">
  <a href="${photo(1)}"><img src="${photo(1)}-150x150.webp" alt="front"></a>
  <a href="${photo(2)}"><img src="${photo(2)}-150x150.webp" alt="side"></a>
  <a href="${photo(3)}"><img src="${photo(3)}-150x150.webp" alt="interior"></a>
</div>
<img src="https://bymotorcar.com/wp-content/uploads/2026/09/bymotorcar-crest.jpg" class="site-logo">
<div>Vehicle TypeSUV Fuel TypeGasoline Model Year2023 Steering Type LHD</div>
<div>$${price} FOB · 21000 km</div>
</body></html>`;
};

/* ---- 1. the sitemap reader ---------------------------------------------- */
{
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>https://bymotorcar.com/product/baic-xingtan-5x-2027/</loc></url>
  <url><loc>https://bymotorcar.com/product/used-wuling-xingchi-2022-70315/</loc></url>
  <url><loc>https://bymotorcar.com/product/baic-xingtan-5x-2027/</loc></url>
  <url><loc>https://bymotorcar.com/product-tag/lhd-left-hand-drive/</loc></url>
  <url><loc>https://bymotorcar.com/about/</loc></url>
</urlset>`;
  const parsed = parseLhdSitemap(xml, { sourceKey: 'bymotorcar' });
  eq(parsed.products.length, 2, 'only product addresses are taken from a sitemap');
  eq(parsed.children.length, 0, 'a urlset has no child sitemaps');
  ok(parsed.products[0] === 'https://bymotorcar.com/product/baic-xingtan-5x-2027/', 'and they are absolute, source-side URLs');

  const index = `<sitemapindex>
    <sitemap><loc>https://bymotorcar.com/wp-sitemap-posts-product-1.xml</loc></sitemap>
    <sitemap><loc>https://bymotorcar.com/wp-sitemap-posts-page-1.xml</loc></sitemap>
  </sitemapindex>`;
  const idx = parseLhdSitemap(index, { sourceKey: 'bymotorcar' });
  eq(idx.children.length, 1, 'a sitemap index hands back the product child, not the page child');
  ok(/posts-product/.test(idx.children[0]), 'the child kept is the product one');

  const encoded = parseLhdSitemap('<urlset><url><loc>https://bymotorcar.com/product/lynk-co-03-2023-53593/</loc></url></urlset>', {});
  eq(encoded.products.length, 1, 'an entity-escaped address still reads');

  eq(isLhdProductPath('/product/baic-xingtan-5x-2027/', 'bymotorcar'), true, 'a machine product path is recognised');
  eq(isLhdProductPath('/product-tag/lhd-left-hand-drive/', 'bymotorcar'), false, 'the catalogue page is not a product');
  const seeds = lhdSitemapCandidates('bymotorcar');
  ok(seeds.includes('https://bymotorcar.com/product-sitemap.xml') && seeds.includes('https://bymotorcar.com/wp-sitemap.xml'),
    'both WordPress sitemap addresses are tried');
}

/* ---- 2. the owner's exact run: page 2 is page 1 again -------------------- */
const known = CARS.slice(0, 16);
function deskWithArchive() {
  const db = memDb();
  for (const car of known) {
    db.tables.lhd_cars.push({
      id: db.tables.lhd_cars.length + 1,
      ref: `AR7-LHD-${String(db.tables.lhd_cars.length + 1).padStart(4, '0')}`,
      source_url: `https://bymotorcar.com/product/${car.slug}/`,
      title: car.title, brand: 'Archive', model: `Car ${car.slug}`, year: 2022, km: 21000,
      fuel: 'Petrol', body: 'SUV', steering: 'LHD', price_usd: car.price,
      images: ['https://cdn.ar7traders.com/lhd-photos/old.webp'], published: true, status: 'Available'
    });
  }
  return db;
}

const seededDesk = deskWithArchive();
const requests = [];
const sitemapXml = `<?xml version="1.0"?><urlset>
${[...NEW_CARS, MARKED_CAR].map(c => `  <url><loc>https://bymotorcar.com/product/${c.slug}/</loc></url>`).join('\n')}
</urlset>`;

const stalledFetch = async url => {
  const u = String(url);
  requests.push(u);
  const html = body => ({ ok: true, status: 200, text: async () => body, headers: {} });
  if (u.endsWith('/robots.txt')) return html('User-agent: *\nAllow: /');
  if (u.includes('/product-sitemap.xml')) return html(sitemapXml);
  if (/\/page\/\d+\//.test(u)) return html(archiveGrid); // the source ignores paging
  if (/\/product-tag\/lhd-left-hand-drive\/?$/.test(u)) return html(archiveGrid);
  const slug = u.match(/\/product\/([^/]+)\/$/)?.[1];
  const car = [...NEW_CARS, MARKED_CAR].find(c => c.slug === slug);
  if (car) return html(detailPage({ ...car, marked: car.slug === MARKED_CAR.slug }));
  return { ok: false, status: 404, text: async () => '', headers: {} };
};

const run = await runLhdScraper(seededDesk, {
  fetch: stalledFetch, sleep: async () => {}, budgetMs: 20000, pages: 2, limit: 5, minPhotos: 1
});

ok(run.previews.length === 5, `the run imports five new cars instead of none (got ${run.previews.length})`);
ok(run.previews.every(p => NEW_CARS.some(c => p.url.endsWith(`/product/${c.slug}/`))),
  'every preview is a car the desk did not hold');
ok(!run.previews.some(p => known.some(c => p.url.endsWith(`/product/${c.slug}/`))),
  'no known car is re-previewed on a run without "refresh"');
eq(run.stats.deduped, 16, 'the sixteen cars already in the desk are still reported as skipped');
ok(run.stats.stalled >= 1, 'the run noticed that page 2 added nothing new (stats.stalled)');
ok(run.stats.pages === 2, `it asked for two listing pages, not more (got ${run.stats.pages})`);
ok(request('page/2') && !request('page/3'), 'it stopped asking for pages once they stopped advancing');
ok(run.stats.sitemap >= 1, 'it read the product sitemap (stats.sitemap)');
ok(run.stats.sitemapUrls >= 6, `and counted the addresses it found (got ${run.stats.sitemapUrls})`);
ok(run.warnings.some(w => /page 2 returned the same cars/.test(w) && /sitemap/.test(w)),
  'the note says why the crawl went to the sitemap, in the owner\'s language');
ok(run.previews.some(p => p.photos_rejected === 0 && p.images.length >= 2),
  'a sitemapped car still gets its clean gallery');
ok(!run.previews.some(p => p.url.includes(MARKED_CAR.slug)),
  'the watermark rule still rejects a marked gallery picked up from the sitemap');
ok(!run.warnings.some(w => /Nothing came back/.test(w)), 'and nothing claims the run came back empty');
eq(run.stats.previews, 5, 'the stats agree with the previews');
ok(run.previews.every(p => p.price_usd >= 12000), 'the price was read from each product page, since a sitemap has none');

function request(fragment) { return requests.some(u => u.includes(fragment)); }

/* ---- 3. a source that really pages does not touch the sitemap ------------ */
{
  const db = memDb();
  const log = [];
  const pageTwo = `<ul class="products">${NEW_CARS.map(c => slugCard(c.slug, c.title, c.price)).join('')}</ul>`;
  const pagingFetch = async url => {
    const u = String(url);
    log.push(u);
    const html = body => ({ ok: true, status: 200, text: async () => body, headers: {} });
    if (u.endsWith('/robots.txt')) return html('User-agent: *\nAllow: /');
    if (u.includes('/page/2/')) return html(pageTwo);
    if (u.includes('/product-tag/')) return html(archiveGrid);
    const slug = u.match(/\/product\/([^/]+)\/$/)?.[1];
    const car = NEW_CARS.find(c => c.slug === slug);
    if (car) return html(detailPage(car));
    return { ok: false, status: 500, text: async () => '', headers: {} };
  };
  const good = await runLhdScraper(db, {
    fetch: pagingFetch, sleep: async () => {}, budgetMs: 20000, pages: 2, limit: 3, minPhotos: 1
  });
  eq(good.previews.length, 3, 'a source whose page 2 is genuinely different needs no fallback');
  ok(!log.some(u => /\/(product-sitemap|wp-sitemap)[\w-]*\.xml$/.test(u)), 'the sitemap is not fetched when the pages work');
  eq(good.stats.sitemap, 0, 'and stats.sitemap stays at zero');
  ok(good.stats.pages >= 2, 'both listing pages were read');
}

/* ---- 4. robots.txt still wins over the fallback -------------------------- */
{
  const db = deskWithArchive();
  const log = [];
  const blockedFetch = async url => {
    const u = String(url);
    log.push(u);
    const html = (body, status = 200) => ({ ok: status < 400, status, text: async () => body, headers: {} });
    if (u.endsWith('/robots.txt')) return html('User-agent: *\nDisallow: /product-sitemap.xml\nAllow: /');
    if (/\/page\/\d+\//.test(u)) return html(archiveGrid);
    if (u.includes('/product-tag/')) return html(archiveGrid);
    return html('', 404);
  };
  const blocked = await runLhdScraper(db, {
    fetch: blockedFetch, sleep: async () => {}, budgetMs: 20000, pages: 2, limit: 4, minPhotos: 1
  });
  eq(blocked.previews.length, 0, 'a disallowed sitemap is not fetched behind robots.txt');
  ok(!log.some(u => u.includes('/product-sitemap.xml')), 'no request was made to the disallowed sitemap');
  ok(blocked.warnings.some(w => /Nothing came back/.test(w)), 'and the desk is still told, with its skip ledger');
  ok(blocked.diagnosis.some(d => /already in the desk/.test(d.reason)), 'including the real reason');
}

/* ---- 5. the sitemap index route works too ------------------------------- */
{
  const db = deskWithArchive();
  const indexFetch = async url => {
    const u = String(url);
    const html = body => ({ ok: true, status: 200, text: async () => body, headers: {} });
    if (u.endsWith('/robots.txt')) return html('User-agent: *\nAllow: /');
    if (u.endsWith('/product-sitemap.xml')) return { ok: false, status: 404, text: async () => '', headers: {} };
    if (u.endsWith('/wp-sitemap.xml')) {
      return html('<sitemapindex><sitemap><loc>https://bymotorcar.com/wp-sitemap-posts-product-1.xml</loc></sitemap></sitemapindex>');
    }
    if (u.endsWith('/wp-sitemap-posts-product-1.xml')) {
      return html(`<urlset>${NEW_CARS.map(c => `<url><loc>https://bymotorcar.com/product/${c.slug}/</loc></url>`).join('')}</urlset>`);
    }
    if (/\/page\/\d+\//.test(u) || u.includes('/product-tag/')) return html(archiveGrid);
    const slug = u.match(/\/product\/([^/]+)\/$/)?.[1];
    const car = NEW_CARS.find(c => c.slug === slug);
    if (car) return html(detailPage(car));
    return { ok: false, status: 404, text: async () => '', headers: {} };
  };
  const indexed = await runLhdScraper(db, {
    fetch: indexFetch, sleep: async () => {}, budgetMs: 20000, pages: 2, limit: 2, minPhotos: 1
  });
  eq(indexed.previews.length, 2, 'a missing product-sitemap.xml falls through to the core sitemap index');
  ok(indexed.stats.sitemap >= 2, 'both the index and its product child were read');
}

/* ---- 6. the name search keeps its one-page rule ------------------------- */
{
  const db = memDb();
  const log = [];
  const searchFetch = async url => {
    const u = String(url);
    log.push(u);
    const html = body => ({ ok: true, status: 200, text: async () => body, headers: {} });
    if (u.endsWith('/robots.txt')) return html('User-agent: *\nAllow: /');
    if (u.includes('?s=')) return html(archiveGrid);
    return { ok: false, status: 404, text: async () => '', headers: {} };
  };
  const search = await runLhdScraper(db, {
    fetch: searchFetch, sleep: async () => {}, budgetMs: 20000, query: 'Archive Car', limit: 2, minPhotos: 1
  });
  ok(!log.some(u => /\/(product-sitemap|wp-sitemap)[\w-]*\.xml$/.test(u)), 'a name search never falls back to the sitemap');
  ok(!log.some(u => /\/page\/\d+\//.test(u)), 'nor walks pages of its own results');
  ok(search.query === 'Archive Car', 'the search still reports the name it looked for');
}

console.log('\nlhd-pagination: ' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
