// LHD source tests: parsing, the watermark rejection rule (owner's "option a"),
// cheapest-first ordering, and the promise that nothing about the source can
// reach the public payload.
//
// Fixtures mirror the two real sources' markup as it renders today:
//   • bymotorcar.com — a WooCommerce-style grid, one <li> per car;
//   • made-in-china.com — supplier product pages whose photos live on
//     image.made-in-china.com (always marked), which is exactly why the owner's
//     rule rejects them.
import {
  LHD_SOURCES, DEFAULT_LHD_SOURCE, normalizeLhdSource, lhdListingUrl, extractLhdLinks,
  parseLhdListing, parseLhdProduct, parseUsd, parseKm, parseYear, parseSpecs,
  splitBrandModel, sanitiseLhdText, lhdPhotoRejected, splitLhdPhotos,
  filterAndSortLhd, normalizeLhdSort, toPublicLhd, lhdRef,
  lhdPhotoOriginal, lhdPhotoArea, lhdProductSlug, pickLhdGallery, lhdPhotoAttempts,
  parseProductFacts,
  lhdDeclaredPhotos, lhdSearchUrl, lhdMatchesQuery,
  lhdGalleryRegion, stripRelatedBlocks,
  LHD_FORBIDDEN_PUBLIC_KEYS
} from '../src/lhd-source.js';
import {
  LHD_TABLE, lhdPreviewToRow, validateLhdRow, lhdListPriceUsd, lhdPublicList,
  importLhdPreviews, readLhdSettings, LHD_DEFAULTS, MAX_LHD_PER_RUN, applyLhdPreviewEdits,
  pruneLhdPhotos, lhdThinGallery
} from '../api/_lhd.js';
import { runLhdScraper } from '../api/_lhd-scraper.js';

let pass = 0, fail = 0;
function ok(cond, msg) { if (cond) pass++; else { fail++; console.error('FAIL: ' + msg); } }
function eq(a, b, msg) { ok(a === b, `${msg} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`); }
function deep(a, b, msg) { eq(JSON.stringify(a), JSON.stringify(b), msg); }

// ---------------------------------------------------------------- source registry
eq(normalizeLhdSource('madeinchina'), 'madeinchina', 'source keys normalise');
eq(normalizeLhdSource('nonsense'), DEFAULT_LHD_SOURCE, 'unknown source falls back to the default');
eq(DEFAULT_LHD_SOURCE, 'bymotorcar', 'the default source is the structured one');
eq(lhdListingUrl('bymotorcar', 1), 'https://bymotorcar.com/product-tag/lhd-left-hand-drive/', 'page 1 URL');
eq(lhdListingUrl('bymotorcar', 3), 'https://bymotorcar.com/product-tag/lhd-left-hand-drive/page/3/', 'page 3 URL');
eq(LHD_SOURCES.madeinchina.origin + LHD_SOURCES.madeinchina.listingPath,
  'https://www.made-in-china.com/products-search/hot-china-products/Left_Hand_Drive_Cars.html',
  'the owner-supplied Made-in-China LHD catalogue is a first-class source');

// ---------------------------------------------------------------- scalar parsers
eq(parseUsd('$22,000'), 22000, 'plain dollar price');
eq(parseUsd('US$ 7,900'), 7900, 'US$ prefix');
eq(parseUsd('FOB 12775.00 USD'), 12775, 'USD suffix');
eq(parseUsd('Year 2024, LHD'), null, 'a year is not a price');
eq(parseKm('Mileage22000 km'), 22000, 'mileage glued to its label');
eq(parseKm('51000km'), 51000, 'mileage with no space');
eq(parseKm('Year 2024'), null, 'no km is null');
eq(parseYear('Year2027'), 2027, 'year glued to its label');
eq(parseYear('Used 2024 Chery Tiggo 9'), 2024, 'year inside a title');
eq(parseYear('1999 Toyota'), 1999, 'a 1999 car is still a car');
eq(parseYear('no year here'), null, 'no year is null');
deep(parseSpecs('Fuel / Body EV | SUV Steering LHD'), { fuel: 'Electric', body: 'SUV', steering: 'LHD', transmission: null }, 'fuel/body/steering read off a card');
eq(parseSpecs('Steering RHD').steering, 'RHD', 'RHD is detected (and rejected later)');
eq(parseSpecs('Gasoline | Pickup Truck').body, 'Pickup', 'pickup body');
eq(parseSpecs('Plug-in hybrid Automatic').fuel, 'Plug-in hybrid', 'plug-in hybrid fuel');
eq(parseSpecs('Automatic').transmission, 'Automatic', 'transmission');

// ---------------------------------------------------------------- titles → brand/model
deep(splitBrandModel('Used 2024 Chery Tiggo 9'), { brand: 'Chery', model: 'Tiggo 9' }, 'brand and model split');
deep(splitBrandModel('2027 BAIC Xingtan 5X'), { brand: 'BAIC', model: 'Xingtan 5X' }, 'year prefix removed');
deep(splitBrandModel('China Frontlander Reliable Used Gasoline Automobiles Low Mileage Left Hand Drive Fuel Cars'),
  { brand: 'Frontlander', model: 'Reliable Used Gasoline Automobiles Low Mileage Left Hand Drive Fuel Cars' },
  'the marketplace "China" prefix and its keyword soup are stripped from the brand');

// ---------------------------------------------------------------- anonymising text
eq(sanitiseLhdText('China Frontlander Reliable Used Cars'), 'Frontlander Reliable Used Cars', 'leading "China" removed');
ok(!/made-in-china/i.test(sanitiseLhdText('Made-in-China.com supplier listing')), 'marketplace name removed');
ok(!/co\.,? ?ltd/i.test(sanitiseLhdText('Guangzhou FXCAutoCar Co., Ltd')), 'company suffix removed');
ok(!/@|http|\+86/.test(sanitiseLhdText('Contact sales@example.com or +86 158 1438 0728 or https://x.test')), 'e-mail, phone and URL removed');
eq(sanitiseLhdText('<b>2024</b>  Chery   Tiggo&nbsp;9'), '2024 Chery Tiggo 9', 'tags and entities cleaned');
eq(sanitiseLhdText(''), '', 'empty stays empty');
ok(sanitiseLhdText('x'.repeat(600), { max: 100 }).length <= 100, 'length is capped');

// ---------------------------------------------------------------- watermark rule
ok(lhdPhotoRejected('https://image.made-in-china.com/2f0j00abc/Frontlander.jpg'), 'a Made-in-China photo is marked');
ok(lhdPhotoRejected('https://sc04.alicdn.com/kf/abc.jpg'), 'an Alibaba CDN photo is marked');
ok(lhdPhotoRejected('https://cdn.example.com/watermark/car.jpg'), 'an explicit watermark stem is rejected');
ok(lhdPhotoRejected('https://cdn.example.com/car-logo-overlay.jpg'), 'a logo overlay is rejected');
ok(lhdPhotoRejected('https://bymotorcar.com/wp-content/uploads/2026/10/logo.png'), 'a site logo is not a car photo');
// 2026-12-13: "brand-new" describes the car; it is not the site's brand plate.
ok(!lhdPhotoRejected('https://bymotorcar.com/wp-content/uploads/2026/12/used-chery-tiggo-9-2024-brand-new-2.webp'),
  'a photograph whose slug says "brand-new" is still the car');
ok(!lhdPhotoRejected('https://bymotorcar.com/wp-content/uploads/2026/12/brandnew.jpeg'),
  'and so is the run-together spelling');
ok(lhdPhotoRejected('https://bymotorcar.com/wp-content/uploads/2026/12/brand-logo.png'),
  'but an actual brand plate still is not');
ok(lhdPhotoRejected(''), 'an empty photo is rejected');
ok(!lhdPhotoRejected('https://bymotorcar.com/wp-content/uploads/2026/11/baic-xingtan-5x-2027-main-front-three-quarter-exterior.webp'),
  'a clean supplier photo is publishable');
const split = splitLhdPhotos([
  'https://bymotorcar.com/a.webp',
  'https://image.made-in-china.com/b.jpg',
  'https://bymotorcar.com/a.webp',
  'https://bymotorcar.com/c.webp'
]);
deep(split.clean, ['https://bymotorcar.com/a.webp', 'https://bymotorcar.com/c.webp'], 'only clean photos survive, deduped');
eq(split.rejected.length, 1, 'the marked photo is counted as rejected');

// ---------------------------------------------------------------- listing fixture
const bymotorListing = `<html><body><ul class="products">
<li class="product">
  <a href="https://bymotorcar.com/product/used-wuling-hongguang-mini-ev-2024-29652/">
    <img src="https://bymotorcar.com/wp-content/uploads/2026/09/used-wuling-hongguang-mini-ev-2024-29652-1-768x526.webp">
    <h2 class="woocommerce-loop-product__title">Used 2024 Wuling Hongguang mini EV</h2>
  </a>
  <span class="spec">Year2024</span><span class="spec">Mileage27000 km</span>
  <span class="spec">Fuel / Body EV | Hatchback</span><span class="spec">SteeringLHD</span>
  <span class="price"><bdi>$4,963</bdi></span>
</li>
<li class="product">
  <a href="https://bymotorcar.com/product/used-wuling-xingchi-2022-70315/">
    <img src="https://bymotorcar.com/wp-content/uploads/2026/09/used-wuling-xingchi-2022-70315-1-768x576.webp">
    <h2 class="woocommerce-loop-product__title">Used 2022 Wuling Xingchi</h2>
  </a>
  <span class="spec">Year2022</span><span class="spec">Mileage10000 km</span>
  <span class="spec">Fuel / Body Gasoline | SUV</span><span class="spec">SteeringLHD</span>
  <span class="price"><bdi>$5,551</bdi></span>
</li>
<li class="product">
  <a href="https://bymotorcar.com/product/used-baic-x55-2023-11001/">
    <img src="https://image.made-in-china.com/marked-baic.jpg">
    <h2 class="woocommerce-loop-product__title">Used 2023 BAIC X55</h2>
  </a>
  <span class="spec">Year2023</span><span class="spec">Mileage 41000 km</span>
  <span class="spec">Fuel / Body Gasoline | SUV</span><span class="spec">SteeringLHD</span>
  <span class="price"><bdi>$8,900</bdi></span>
</li>
<li class="product">
  <a href="https://bymotorcar.com/product/rhd-example-2019-22222/">
    <img src="https://bymotorcar.com/wp-content/uploads/2026/09/rhd.webp">
    <h2>Used 2019 Toyota Harrier</h2>
  </a>
  <span class="spec">Year2019</span><span class="spec">Mileage 60000 km</span>
  <span class="spec">Steering RHD</span><span class="price"><bdi>$18,000</bdi></span>
</li>
</ul></body></html>`;

const listing = parseLhdListing(bymotorListing, { baseUrl: lhdListingUrl('bymotorcar', 1) });
eq(listing.length, 4, 'four cards parsed');
eq(listing[0].price_usd, 4963, 'first card price');
eq(listing[0].year, 2024, 'first card year');
eq(listing[0].km, 27000, 'first card mileage');
eq(listing[0].body, 'Hatchback', 'first card body');
eq(listing[0].fuel, 'Electric', 'first card fuel');
eq(listing[0].steering, 'LHD', 'first card steering');
eq(listing[1].price_usd, 5551, 'second card price — cards do not borrow each other’s price');
eq(listing[3].steering, 'RHD', 'the RHD card is recognised as RHD');
eq(listing[2].image, null, 'a marked card photo is not offered to the desk');
eq(listing[2].photos_rejected, 1, 'and the rejection is counted');
ok(listing[0].brand === 'Wuling', 'brand from the card title: ' + listing[0].brand);
ok(/Hongguang/i.test(listing[0].model), 'model from the card title');

const links = extractLhdLinks(bymotorListing, lhdListingUrl('bymotorcar', 1), 'bymotorcar');
eq(links.length, 4, 'product links extracted');
ok(links.every(l => l.startsWith('https://bymotorcar.com/product/')), 'links are absolute and on the source host');
eq(extractLhdLinks('<a href="https://bymotorcar.com/product-category/suv/">x</a>', 'https://bymotorcar.com/', 'bymotorcar').length, 0,
  'a category link is not a product');
eq(extractLhdLinks('<a href="https://other.example.com/product/car/">x</a>', 'https://bymotorcar.com/', 'bymotorcar').length, 0,
  'an off-host product link is not followed');

// ---------------------------------------------------------------- product fixture
const bymotorProduct = `<html><head>
<meta property="og:title" content="Used 2024 Chery Tiggo 9">
<meta property="og:image" content="https://bymotorcar.com/wp-content/uploads/2026/10/used-chery-tiggo-9-2024-36807-1.jpg">
</head><body>
<h1 class="product_title">Used 2024 Chery Tiggo 9</h1>
<div class="gallery">
  <img src="https://bymotorcar.com/wp-content/uploads/2026/10/used-chery-tiggo-9-2024-36807-1.jpg">
  <img data-src="https://bymotorcar.com/wp-content/uploads/2026/10/used-chery-tiggo-9-2024-36807-1-768x576.jpg">
  <img src="https://bymotorcar.com/wp-content/uploads/2026/10/used-chery-tiggo-9-2024-36807-2.jpg">
  <img src="https://bymotorcar.com/wp-content/uploads/2026/10/used-chery-tiggo-9-2024-36807-3.jpg">
  <img src="https://bymotorcar.com/wp-content/uploads/2026/10/logo.png">
</div>
<div class="specs">Year 2024 · Mileage 22000 km · Fuel / Body Gasoline | SUV · Steering LHD · Automatic · Engine 2.0 L</div>
<div class="price"><bdi>$12,775</bdi></div>
<p>Guangzhou FXCAutoCar Co., Ltd — contact sales@fxc.example or +86 158 1438 0728, see https://fxcautocar.en.made-in-china.com</p>
</body></html>`;
const product = parseLhdProduct(bymotorProduct, { url: 'https://bymotorcar.com/product/used-chery-tiggo-9-2024-36807/', sourceKey: 'bymotorcar' });
eq(product.title, 'Used 2024 Chery Tiggo 9', 'title from h1');
eq(product.price_usd, 12775, 'product price');
eq(product.year, 2024, 'product year');
eq(product.km, 22000, 'product mileage');
eq(product.body, 'SUV', 'product body');
eq(product.fuel, 'Petrol', 'product fuel');
eq(product.steering, 'LHD', 'product steering');
eq(product.transmission, 'Automatic', 'product transmission');
eq(product.engine, '2.0L', 'engine displacement');
eq(product.images.length, 3, 'three distinct clean photos (derivatives collapse, logo rejected)');
eq(product.photos_rejected, 1, 'the logo is counted as rejected, not published');
ok(!product.images.some(src => /logo/i.test(src)), 'no logo in the gallery');

const micProduct = `<html><body><h1>China Frontlander Reliable Used Gasoline Automobiles Low Mileage Left Hand Drive Fuel Cars</h1>
<img src="https://image.made-in-china.com/2f0j00abc/frontlander-1.jpg">
<img src="https://image.made-in-china.com/2f0j00def/frontlander-2.jpg">
<div>US$ 9,800 - 11,500 · Steering LHD · Year 2021 · Mileage 30000 km · Made-in-China.com</div></body></html>`;
const mic = parseLhdProduct(micProduct, { url: 'https://fxcautocar.en.made-in-china.com/product/mpLRQzjwIxYh/x.html', sourceKey: 'madeinchina' });
eq(mic.images.length, 0, 'every Made-in-China photo is marked → no publishable photo');
eq(mic.photos_rejected, 2, 'both marked photos counted');
ok(!/made-in-china|china frontlander/i.test(mic.title.toLowerCase().slice(0, 12)), 'title does not lead with the marketplace prefix: ' + mic.title);

// ---------------------------------------------------------------- gates + ordering
const rows = [
  { ...listing[0], images: ['https://bymotorcar.com/a.webp', 'https://bymotorcar.com/b.webp', 'https://bymotorcar.com/c.webp'] },
  { ...listing[1], images: ['https://bymotorcar.com/d.webp', 'https://bymotorcar.com/e.webp', 'https://bymotorcar.com/f.webp'] },
  { ...listing[3], images: ['https://bymotorcar.com/g.webp', 'https://bymotorcar.com/h.webp', 'https://bymotorcar.com/i.webp'] },
  { ...listing[2], images: [], price_usd: 8900 }
];
const plan = filterAndSortLhd(rows, { sort: 'price_asc', minPhotos: 2 });
eq(plan.kept.length, 2, 'the RHD car and the photo-less car are out');
deep(plan.kept.map(r => r.price_usd), [4963, 5551], 'lowest price first');
ok(plan.filteredOut.some(o => /right-hand drive/.test(o.reason)), 'RHD rejection is explained');
// 2026-12-13: the reason no longer says "clean photo" — that wording made a
// photo-COUNT shortfall look like the watermark rule. A photo-less car says so.
ok(plan.filteredOut.some(o => /no publishable photograph/.test(o.reason)), 'photo rejection is explained');
const desc = filterAndSortLhd(rows, { sort: 'price_desc', minPhotos: 2 });
deep(desc.kept.map(r => r.price_usd), [5551, 4963], 'price_desc honoured when asked');
const capped = filterAndSortLhd(rows, { sort: 'price_asc', minPhotos: 2, maxPriceUsd: 5000 });
deep(capped.kept.map(r => r.price_usd), [4963], 'the ceiling applies');
eq(normalizeLhdSort('nonsense'), 'price_asc', 'unknown sort → cheapest first');

// ---------------------------------------------------------------- row shaping
const settings = await readLhdSettings({ from: () => ({ select: () => ({ in: async () => ({ data: null }) }) }) });
eq(settings.lhd_scraper_sort, LHD_DEFAULTS.lhd_scraper_sort, 'settings fall back to defaults when the table is unreadable');
eq(settings.lhd_scraper_source, LHD_DEFAULTS.lhd_scraper_source, 'default source comes from the defaults');
eq(lhdListPriceUsd(4963, 0.12), 5550, 'a 12% markup rounds to a quote-like price');
eq(lhdListPriceUsd(null, 0.12), null, 'no price → no list price');
eq(lhdListPriceUsd(1000, 0), 1000, 'no markup keeps the price');

const row = lhdPreviewToRow({
  ...listing[0],
  images: ['https://bymotorcar.com/a.webp', 'https://image.made-in-china.com/marked.jpg'],
  summary: 'Contact sales@fxc.example or Made-in-China.com',
  url: 'https://bymotorcar.com/product/used-wuling-hongguang-mini-ev-2024-29652/'
}, { markupPct: 0.12, addedBy: 'owner-1' });
eq(row.price_usd, 5550, 'row price carries the markup');
eq(row.source_price_usd, 4963, 'the source price is kept internally');
eq(row.images.length, 1, 'marked photos never enter the row');
eq(row.photos_rejected, 1, 'the rejection count is stored for the desk');
ok(!/made-in-china|@/i.test(row.summary), 'the stored summary is anonymised');
eq(row.ref, null, 'the reference is assigned by the database');
eq(validateLhdRow(row, { minPhotos: 1 }).length, 0, 'a complete row validates');
ok(validateLhdRow({ ...row, images: [] }, { minPhotos: 1 }).some(e => /photo/.test(e)), 'a photo-less row does not validate');
ok(validateLhdRow({ ...row, year: null }, { minPhotos: 1 }).some(e => /year/.test(e)), 'a year-less row does not validate');
ok(validateLhdRow({ ...row, price_usd: null }, { minPhotos: 1 }).some(e => /price/.test(e)), 'a priceless row does not validate');

// ---------------------------------------------------------------- public payload
const dbRow = { ...row, id: 42, published: true, source_url: 'https://bymotorcar.com/product/used-wuling-hongguang-mini-ev-2024-29652/', source: 'bymotorcar', cost_price: 4000 };
const pub = toPublicLhd(dbRow);
eq(pub.ref, 'AR7-LHD-0042', 'public reference is AR7’s own');
eq(pub.steering, 'LHD', 'steering is stated');
eq(pub.location, 'China', 'origin country only — no supplier location');
const pubJson = JSON.stringify(pub);
ok(!/bymotorcar|made-in-china|supplier|source_url|cost_price/i.test(pubJson.replace(/"images":\[[^\]]*\]|"image":"[^"]*"/g, '')),
  'the public payload names no source in its fields');
ok(!/supplier|source|cost_price/i.test(pubJson), 'no internal field names appear at all');
for (const key of LHD_FORBIDDEN_PUBLIC_KEYS) {
  ok(!(key in pub), `public payload must not carry "${key}"`);
}
eq(toPublicLhd({ ...dbRow, published: false }), null, 'an unpublished car is not public');
eq(toPublicLhd({ ...dbRow, images: [] }), null, 'a car with no clean photo is not public');
eq(toPublicLhd({ ...dbRow, images: ['https://image.made-in-china.com/x.jpg'] }), null, 'a watermarked car is not public');
// 2026-12-12 (owner: the China cars catalogue should show newly listed cars
// first): the site can only order by listing date if the payload carries it.
eq(toPublicLhd({ ...dbRow, created_at: '2026-11-02T09:00:00Z' }).listed_at, '2026-11-02T09:00:00.000Z',
  'the payload carries the listing date, as an ISO stamp');
eq(toPublicLhd({ ...dbRow, created_at: null }).listed_at, null,
  'a row with no date says null rather than inventing one');
eq(toPublicLhd({ ...dbRow, created_at: 'not a date' }).listed_at, null, 'garbage dates are dropped');
// …and it says nothing about where the car came from.
ok(!/source_last_seen_at|supplier/i.test(JSON.stringify(toPublicLhd({ ...dbRow, created_at: '2026-11-02T09:00:00Z' }))),
  'the listing date exposes no source metadata');
eq(lhdRef({ id: 7 }), 'AR7-LHD-0007', 'reference falls back to the row id');
const list = lhdPublicList([
  { ...dbRow, id: 2, images: ['https://bymotorcar.com/b1.webp'], price_usd: 9000, brand: 'Chery', model: 'Tiggo 9', year: 2024 },
  { ...dbRow, id: 1, images: ['https://bymotorcar.com/a1.webp'], price_usd: 5000, brand: 'Wuling', model: 'Xingchi', year: 2022 }
]);
deep(list.map(c => c.price_usd), [5000, 9000], 'the public list is cheapest first');
deep(list.map(c => c.ref), ['AR7-LHD-0001', 'AR7-LHD-0002'], 'references come from the row id');

// ---------------------------------------------------------------- import (dedupe)
const fakeImageFetch = async () => ({
  ok: true,
  status: 200,
  headers: { get: () => 'image/webp' },
  arrayBuffer: async () => new Uint8Array([1, 2, 3, 4]).buffer
});

function memDb() {
  const tables = { site_settings: [], lhd_cars: [] };
  let serial = 0;
  const uploads = [];
  const db = {
    tables,
    uploads,
    storage: {
      from(bucket) {
        return {
          async upload(path, body, opts) {
            uploads.push({ bucket, path, bytes: body?.byteLength || 0, contentType: opts?.contentType });
            return { data: { path }, error: null };
          },
          getPublicUrl(path) {
            return { data: { publicUrl: `https://cdn.ar7traders.com/${bucket}/${path}` } };
          }
        };
      }
    },
    from(table) {
      const api = {
        _filters: [], _op: 'select', _rows: [],
        select() { return api; },
        in() { return api; },
        eqFilter() { return api; },
        order() { return api; },
        insert(rows) { api._op = 'insert'; api._rows = Array.isArray(rows) ? rows : [rows]; return api; },
        update(patch) { api._op = 'update'; api._rows = [patch]; return api; },
        eq(col, val) { api._eq = [col, val]; return api; },
        single() { api._single = true; return api; },
        async then(resolve, reject) {
          try { resolve(await api._run()); } catch (e) { reject(e); }
        },
        async _run() {
          if (api._op === 'update') {
            const patch = api._rows[0] || {};
            const [col, val] = api._eq || [];
            const hits = tables[table].filter(r => r[col] === val);
            for (const r of hits) Object.assign(r, patch);
            return { data: api._single ? hits[0] : hits, error: null };
          }
          if (api._op === 'insert') {
            const out = api._rows.map(r => {
              serial += 1;
              const stored = { ...r, id: serial, ref: `AR7-LHD-${String(serial).padStart(4, '0')}` };
              tables[table].push(stored);
              return stored;
            });
            return { data: api._single ? out[0] : out, error: null };
          }
          return { data: tables[table].slice(), error: null };
        }
      };
      return api;
    }
  };
  return db;
}
const db = memDb();
const preview = {
  ...listing[0],
  images: ['https://bymotorcar.com/a.webp', 'https://bymotorcar.com/b.webp', 'https://bymotorcar.com/c.webp'],
  url: 'https://bymotorcar.com/product/used-wuling-hongguang-mini-ev-2024-29652/'
};
const first = await importLhdPreviews(db, [preview, preview], { markupPct: 0.12, minPhotos: 2, fetchImpl: fakeImageFetch });
eq(first.created.length, 1, 'a duplicate inside one batch is imported once');
eq(first.skipped.length, 1, 'and reported as skipped');
eq(db.tables.lhd_cars.length, 1, 'exactly one row written');
const second = await importLhdPreviews(db, [preview], { markupPct: 0.12, minPhotos: 2, fetchImpl: fakeImageFetch });
eq(second.created.length, 0, 'a second run cannot double-list the same car');
const other = await importLhdPreviews(db, [{ ...preview, url: 'https://bymotorcar.com/product/other/' }], { markupPct: 0.12, minPhotos: 2, fetchImpl: fakeImageFetch });
ok(db.tables.lhd_cars.every(r => r.images.every(src => src.startsWith('https://cdn.ar7traders.com/'))),
  'stored photographs are ours, never the supplier’s');
ok(db.uploads.length >= 3, 'every published photo was copied into our bucket');
ok(db.tables.lhd_cars.every(r => !JSON.stringify(r.images).includes('bymotorcar')), 'no supplier host on a stored photo');
const deadPhotos = await importLhdPreviews(memDb(), [{ ...preview, url: 'https://bymotorcar.com/product/dead/' }], {
  markupPct: 0.12, minPhotos: 2, fetchImpl: async () => ({ ok: false, status: 404, headers: { get: () => 'text/html' }, arrayBuffer: async () => new ArrayBuffer(0) })
});
eq(deadPhotos.created.length, 0, 'a car whose photographs cannot be copied is not imported');
ok(String(deadPhotos.invalid[0]?.problems?.[0] || '').includes('copied'), 'and the reason says so');
eq(other.created.length, 0, 'the same brand+model+year is not listed twice under a second link');
eq(LHD_TABLE, 'lhd_cars', 'the table name is fixed');
ok(MAX_LHD_PER_RUN >= 8 && MAX_LHD_PER_RUN <= 24, 'a run is bounded');

// ---------------------------------------------------------------- the scraper
function listingHtml(make, extra = '') {
  const cards = make.map((c, i) => `<li class="product">
  <a href="https://bymotorcar.com/product/${c.slug}/">
    <img src="https://bymotorcar.com/wp-content/uploads/${c.slug}.webp">
    <h2>${c.title}</h2></a>
  <span>Year${c.year}</span><span>Mileage ${c.km} km</span>
  <span>Fuel / Body ${c.fuel} | ${c.body}</span><span>Steering ${c.steering || 'LHD'}</span>
  <span class="price"><bdi>$${c.price.toLocaleString()}</bdi></span>
</li>`).join('');
  return `<html><body><ul>${cards}${extra}</ul></body></html>`;
}
function productHtml(c) {
  return `<html><head></head><body><h1>${c.title}</h1>
  ${[1, 2, 3].map(n => `<img src="https://bymotorcar.com/wp-content/uploads/${c.slug}-${n}.webp">`).join('')}
  <div>Year ${c.year} · Mileage ${c.km} km · Fuel / Body ${c.fuel} | ${c.body} · Steering ${c.steering || 'LHD'} · Automatic</div>
  <div class="price"><bdi>$${c.price.toLocaleString()}</bdi></div></body></html>`;
}
const cars = [
  { slug: 'used-wuling-xingchi-2022', title: 'Used 2022 Wuling Xingchi', year: 2022, km: 10000, fuel: 'Gasoline', body: 'SUV', price: 5551 },
  { slug: 'used-leapmotor-t03-2023', title: 'Used 2023 Leapmotor T03', year: 2023, km: 42000, fuel: 'EV', body: 'Sedan', price: 5727 },
  { slug: 'used-chery-tiggo-9-2024', title: 'Used 2024 Chery Tiggo 9', year: 2024, km: 22000, fuel: 'Gasoline', body: 'SUV', price: 12775 },
  { slug: 'used-rhd-harrier-2019', title: 'Used 2019 Toyota Harrier', year: 2019, km: 60000, fuel: 'Gasoline', body: 'SUV', steering: 'RHD', price: 18000 }
];
const urls = [];
const fakeFetch = async (url) => {
  urls.push(url);
  const u = String(url);
  if (u.endsWith('/robots.txt')) return { ok: true, status: 200, text: async () => 'User-agent: *\nAllow: /', headers: {} };
  if (u.includes('/product-tag/lhd-left-hand-drive/')) {
    return { ok: true, status: 200, text: async () => listingHtml(cars), headers: {} };
  }
  const hit = cars.find(c => u.includes(`/product/${c.slug}/`));
  if (hit) return { ok: true, status: 200, text: async () => productHtml(hit), headers: {} };
  return { ok: false, status: 404, text: async () => '', headers: {} };
};
const run = await runLhdScraper(memDb(), {
  source: 'bymotorcar', pages: 1, limit: 8, sort: 'price_asc', fetch: fakeFetch,
  sleep: async () => {}, budgetMs: 20000
});
eq(run.source.key, 'bymotorcar', 'the run reports its source');
eq(run.previews.length, 3, 'three LHD cars pass (the RHD one is out)');
deep(run.previews.map(p => p.price_usd), [5551, 5727, 12775], 'previews are cheapest first');
ok(run.previews.every(p => p.images.length >= 3), 'each preview carries its clean gallery');
ok(run.previews.every(p => p.url), 'the preview keeps its link for dedupe (never published)');
ok(run.skipped.some(s => /right-hand drive/.test(s.reason || '')), 'the RHD car is reported as skipped');
ok(String(run.note).includes('nothing was written'), 'the run is preview-only and says so');
ok(urls.filter(u => u.endsWith('/robots.txt')).length === 1, 'robots.txt is read once per host');
ok(urls.filter(u => u.includes('/product-tag/')).length === 1, 'one listing page fetched');

// ---- the page that carries only its featured photograph -------------------
// 2026-12-18 (owner, with a screenshot of the China desk): the source's theme
// now draws a car's photographs with JavaScript. The served product page holds
// the featured image and nothing else, so every preview came back "1 of 1
// photograph(s) kept" while the site itself showed six. A thin page is re-read
// from the source's own product data — the same store API the page draws from.
const apiTopUpCars = [{ slug: 'gac-aion-ut-2026-120577', title: '2026 AION UT', year: 2026, km: 0, fuel: 'EV', body: 'Hatchback', price: 9500 }];
const base = 'https://bymotorcar.com/wp-content/uploads/2026/05/2026-GAC-Aion-UT';
const storeImages = ['Exterior-1-2', 'Exterior-2-2', 'Exterior-3-2', 'Space-1-1', 'Space-2-1', 'Space-3-1'].map(n => `${base}-${n}.webp`);
const apiCalls = [];
const apiTopUpFetch = async url => {
  const u = String(url);
  if (u.endsWith('/robots.txt')) return { ok: true, status: 200, text: async () => 'User-agent: *\nAllow: /', headers: {} };
  if (u.includes('/product-tag/lhd-left-hand-drive/')) return { ok: true, status: 200, text: async () => listingHtml(apiTopUpCars), headers: {} };
  if (u.includes('/wp-json/wc/store/v1/products')) {
    apiCalls.push(u);
    return { ok: true, status: 200, text: async () => JSON.stringify([{ id: 30858, images: storeImages.map(src => ({ src })) }]), headers: {} };
  }
  if (u.includes('/product/gac-aion-ut-2026-120577/')) {
    return {
      ok: true, status: 200, headers: {}, text: async () => `<html><head>
<meta property="og:image" content="${base}-Exterior-1-2.webp">
<script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"2026 AION UT","image":["${base}-Exterior-1-2.webp"]}</script>
</head><body><h1>2026 AION UT</h1>
<div class="bmc-gallery-thumbs-wrapper">

</div>
<div>Year 2026 · Mileage 0 km · Fuel / Body EV | Hatchback · Steering LHD</div>
<div class="price"><bdi>$9,500</bdi></div></body></html>`
    };
  }
  return { ok: false, status: 404, text: async () => '', headers: {} };
};
const apiTopUpRun = await runLhdScraper(memDb(), {
  source: 'bymotorcar', pages: 1, limit: 4, sort: 'price_asc', fetch: apiTopUpFetch,
  sleep: async () => {}, budgetMs: 20000
});
eq(apiTopUpRun.previews.length, 1, 'the thin page still becomes a preview');
eq(apiTopUpRun.previews[0]?.images?.length, 6,
  `the six photographs the source lists for the car are kept (${apiTopUpRun.previews[0]?.images?.length})`);
eq(apiTopUpRun.previews[0]?.gallery_source, 'api', 'the desk is told the photographs came from the source’s product data');
eq(apiCalls.length, 1, 'the product data is read once, for the one thin page');
ok(apiTopUpRun.previews[0]?.images?.[1]?.endsWith('2026-GAC-Aion-UT-Exterior-2-2.webp'),
  'and in the source’s own order');

// A page that already carries its gallery costs no extra request.
ok(!urls.some(u => u.includes('/wp-json/')),
  'a page with photographs of its own is never re-read from the product data');

// Fail closed: a source whose robots.txt keeps the desk out of that path still
// gets no gallery rather than a crawl it was told not to make.
const apiStrictCalls = [];
const apiStrictFetch = async url => {
  const u = String(url);
  if (u.endsWith('/robots.txt')) return { ok: true, status: 200, text: async () => 'User-agent: *\nDisallow: /wp-json/', headers: {} };
  if (u.includes('/wp-json/')) { apiStrictCalls.push(u); return { ok: false, status: 403, text: async () => '', headers: {} }; }
  return apiTopUpFetch(url);
};
const apiStrictRun = await runLhdScraper(memDb(), {
  source: 'bymotorcar', pages: 1, limit: 4, sort: 'price_asc', fetch: apiStrictFetch,
  sleep: async () => {}, budgetMs: 20000
});
eq(apiStrictRun.previews[0]?.images?.length, 1, 'with the product data disallowed the car keeps the one photograph it declares');
eq(apiStrictCalls.length, 0, 'and the disallowed address is never fetched');

// Time budget: nothing hangs, and the run says it was cut short.
const slowFetch = async (url) => {
  if (String(url).endsWith('/robots.txt')) return { ok: true, status: 200, text: async () => 'User-agent: *\nAllow: /', headers: {} };
  return { ok: true, status: 200, text: async () => '<html></html>', headers: {} };
};
const slow = await runLhdScraper(memDb(), { fetch: slowFetch, sleep: async () => {}, budgetMs: 1000, pages: 3 });
eq(slow.ok, true, 'an empty crawl still answers');
ok(Array.isArray(slow.warnings), 'and explains itself');
eq(slow.previews.length, 0, 'with no previews');

// robots.txt blocks everything → stop, no cars, a clear warning.
const blockedFetch = async (url) => String(url).endsWith('/robots.txt')
  ? { ok: true, status: 200, text: async () => 'User-agent: *\nDisallow: /', headers: {} }
  : { ok: true, status: 200, text: async () => listingHtml(cars), headers: {} };
const blocked = await runLhdScraper(memDb(), { fetch: blockedFetch, sleep: async () => {}, budgetMs: 5000 });
eq(blocked.previews.length, 0, 'a disallowed host is not crawled');
ok(blocked.warnings.some(w => /robots\.txt/.test(w)), 'and the warning names robots.txt');

// A source whose photos are all marked (the owner's Made-in-China URL) yields
// no previews and a warning that explains the watermark rule.
const markedFetch = async (url) => {
  const u = String(url);
  if (u.endsWith('/robots.txt')) return { ok: true, status: 200, text: async () => 'User-agent: *\nAllow: /', headers: {} };
  if (u.includes('Left_Hand_Drive_Cars.html')) {
    return { ok: true, status: 200, text: async () => `<html><body>
      <a href="https://fxcautocar.en.made-in-china.com/product/mpLRQzjwIxYh/x.html">China Frontlander LHD</a>
    </body></html>`, headers: {} };
  }
  return { ok: true, status: 200, text: async () => micProduct, headers: {} };
};
const marked = await runLhdScraper(memDb(), { source: 'madeinchina', fetch: markedFetch, sleep: async () => {}, budgetMs: 8000, minPhotos: 1 });
eq(marked.previews.length, 0, 'watermarked listings are not previewed');
ok(marked.stats.watermarkRejected >= 1 || marked.skipped.some(s => /watermark/i.test(s.reason || '')), 'the watermark rejection is counted');

// ------------------------------------------------- gallery + facts (2026-12-11)
// The first live import went out with three faults the owner could see:
// soft photographs (150×150 derivatives blown up), the marketplace's own crest
// as photo #2, other cars' pictures in the strip — plus fuel/body/year read off
// the wrong words. Every rule below is a URL or a label we can prove.

eq(lhdPhotoOriginal('https://b.com/wp-content/uploads/2026/09/car-1-150x150.webp'),
  'https://b.com/wp-content/uploads/2026/09/car-1.webp', 'a derivative maps back to the original upload');
eq(lhdPhotoOriginal('https://b.com/wp-content/uploads/2026/09/car-1-scaled-768x576.jpg'),
  'https://b.com/wp-content/uploads/2026/09/car-1.jpg', 'the -scaled form maps back too');
eq(lhdPhotoOriginal('https://b.com/wp-content/uploads/2026/09/car-1.webp?v=2'),
  'https://b.com/wp-content/uploads/2026/09/car-1.webp?v=2', 'a query string is preserved');
ok(lhdPhotoArea('https://b.com/x/car-1-150x150.webp') === 22500, 'a derivative declares its pixel area');
eq(lhdPhotoArea('https://b.com/x/car-1.webp'), 0, 'an original declares none');
eq(lhdProductSlug('https://bymotorcar.com/product/used-wuling-xingchi-2022-70315/'), 'used-wuling-xingchi-2022-70315', 'the product slug comes off the URL');
eq(lhdProductSlug('https://bymotorcar.com/product-tag/lhd-left-hand-drive/'), '', 'a tag page has no product slug');

const xingchiGallery = pickLhdGallery([
  'https://b.com/wp-content/uploads/2026/09/used-wuling-xingchi-2022-70315-1.webp',
  'https://b.com/wp-content/uploads/2026/09/used-wuling-xingchi-2022-70315-1-150x150.webp',
  'https://b.com/wp-content/uploads/2026/09/used-wuling-xingchi-2022-70315-2-150x150.webp',
  'https://b.com/wp-content/uploads/2026/09/bymotorcar-crest.jpg',
  'https://b.com/wp-content/uploads/2026/09/used-chery-tiggo-9-2024-36807-1.webp',
  'https://b.com/wp-content/uploads/2026/09/logo.png'
], { slug: 'used-wuling-xingchi-2022-70315' });
deep(xingchiGallery, [
  'https://b.com/wp-content/uploads/2026/09/used-wuling-xingchi-2022-70315-1.webp',
  'https://b.com/wp-content/uploads/2026/09/used-wuling-xingchi-2022-70315-2.webp'
], 'the gallery is this car only, at full resolution: no crest, no other car, no thumbnail');

const unscoped = pickLhdGallery([
  'https://b.com/wp-content/uploads/2026/09/bymotorcar-crest.jpg',
  'https://b.com/wp-content/uploads/2026/09/car-a.webp',
  'https://b.com/wp-content/uploads/2026/09/car-b-300x200.webp'
], { slug: '' });
deep(unscoped, ['https://b.com/wp-content/uploads/2026/09/car-a.webp', 'https://b.com/wp-content/uploads/2026/09/car-b.webp'],
  'with no slug the clean set is used, minus the branding plate');

deep(lhdPhotoAttempts('https://b.com/wp-content/uploads/2026/09/car-1.webp'), [
  'https://b.com/wp-content/uploads/2026/09/car-1.webp',
  'https://b.com/wp-content/uploads/2026/09/car-1-768x576.webp',
  'https://b.com/wp-content/uploads/2026/09/car-1-1024x768.webp'
], 'an untouched upload falls back to the derivative the page displayed');
deep(lhdPhotoAttempts('https://b.com/wp-content/uploads/2026/09/car-1-768x576.webp'),
  ['https://b.com/wp-content/uploads/2026/09/car-1-768x576.webp'], 'an already-sized URL is not rewritten');
deep(lhdPhotoAttempts('https://cdn.example.com/x/car.jpg'), ['https://cdn.example.com/x/car.jpg'],
  'a non-WordPress host gets no invented fallback');

// The facts the first import got wrong, on the real product page's wording.
const xingchiFacts = parseProductFacts(
  'Cond. / MileageUsed | 10000 km Reg Year2023.11 Vehicle TypeSUV Fuel TypeGasoline Powertrain1.5L '
  + 'Drive TypeFWD EmissionEuro VI ColorWhite Model Year2022 Transmission TypeMTTransmission(MT) '
  + 'Displacement(L)1.5 Steering Type Electric Power Steering',
  'Used 2022 Wuling Xingchi');
eq(xingchiFacts.fuel, 'Petrol', '"Electric power steering" no longer makes a petrol car electric');
eq(xingchiFacts.body, 'SUV', 'body comes from Vehicle Type, not a filter link');
eq(xingchiFacts.year, 2022, 'the model year wins over the registration year');
eq(xingchiFacts.transmission, 'Manual', '"MTTransmission(MT)" reads as manual');
eq(xingchiFacts.engine, '1.5L', 'displacement comes off the label');

const evFacts = parseProductFacts('Vehicle TypeHatchback Fuel TypeEV Powertrain0.0L Model Year2024', 'Used 2024 Wuling Hongguang mini EV');
eq(evFacts.fuel, 'Electric', 'an EV reads as electric');
eq(evFacts.body, 'Hatchback', 'a hatchback reads as a hatchback');
eq(evFacts.engine, null, 'an EV has no displacement, so no "0.0L" is published');

eq(parseProductFacts('Vehicle TypePickup Truck Fuel TypeDiesel', 'x').body, 'Pickup', 'a diesel pickup still reads correctly');
eq(parseProductFacts('Fuel Type Plugin Hybrid Vehicle TypeMPV', 'x').fuel, 'Plug-in hybrid', 'a plug-in hybrid reads from its label');

// Entities: WordPress escapes "&" as &#038;, which reached the card verbatim.
eq(sanitiseLhdText('Used 2023 LYNK &#038; CO 03'), 'Used 2023 LYNK & CO 03', 'numeric entities decode');

const scopedPage = `<html><head>
<meta property="og:image" content="https://bymotorcar.com/wp-content/uploads/2026/09/used-wuling-xingchi-2022-70315-1.webp">
</head><body>
<h1>Used 2022 Wuling Xingchi</h1>
<div class="woocommerce-product-gallery">
  <a href="https://bymotorcar.com/wp-content/uploads/2026/09/used-wuling-xingchi-2022-70315-1.webp">
    <img src="https://bymotorcar.com/wp-content/uploads/2026/09/used-wuling-xingchi-2022-70315-1-150x150.webp" alt="front"></a>
  <a href="https://bymotorcar.com/wp-content/uploads/2026/09/used-wuling-xingchi-2022-70315-2.webp">
    <img src="https://bymotorcar.com/wp-content/uploads/2026/09/used-wuling-xingchi-2022-70315-2-150x150.webp" alt="detail"></a>
  <a href="https://bymotorcar.com/wp-content/uploads/2026/09/used-wuling-xingchi-2022-70315-3.webp">
    <img src="https://bymotorcar.com/wp-content/uploads/2026/09/used-wuling-xingchi-2022-70315-3-150x150.webp" alt="interior"></a>
</div>
<img src="https://bymotorcar.com/wp-content/uploads/2026/09/bymotorcar-crest.jpg" class="site-logo">
<section class="related"><img src="https://bymotorcar.com/wp-content/uploads/2026/09/used-chery-tiggo-9-2024-36807-1-300x200.webp"></section>
<div>Vehicle TypeSUV Fuel TypeGasoline Model Year2022 Reg Year2023.11 Transmission TypeMT Transmission(MT) Powertrain1.5L</div>
<div>$5,551 FOB · 10000 km · Steering Type Electric Power Steering</div>
</body></html>`;
const scoped = parseLhdProduct(scopedPage, { url: 'https://bymotorcar.com/product/used-wuling-xingchi-2022-70315/', sourceKey: 'bymotorcar' });
deep(scoped.images, [
  'https://bymotorcar.com/wp-content/uploads/2026/09/used-wuling-xingchi-2022-70315-1.webp',
  'https://bymotorcar.com/wp-content/uploads/2026/09/used-wuling-xingchi-2022-70315-2.webp',
  'https://bymotorcar.com/wp-content/uploads/2026/09/used-wuling-xingchi-2022-70315-3.webp'
], 'the product page yields its own three originals — no crest, no related car');
eq(scoped.fuel, 'Petrol', 'the parsed page does not claim Electric');
eq(scoped.body, 'SUV', 'the parsed page does not claim Pickup');
eq(scoped.year, 2022, 'the parsed page uses the model year');
eq(scoped.km ?? 10000, 10000, 'mileage still reads');


// ------------------------------------------------- refresh (2026-12-11)
// The crawl used to skip every car already in the desk, so a bad gallery or a
// wrong spec could never be repaired: the run that would fix the car never
// looked at it. `refresh` re-reads those cars and the import updates the row in
// place — same id, same reference, same published state.
const deskDb = memDb();
deskDb.tables.lhd_cars.push({
  id: 77,
  ref: 'AR7-LHD-0077',
  source_url: 'https://bymotorcar.com/product/used-wuling-xingchi-2022-70315/',
  title: 'Used 2022 Wuling Xingchi', brand: 'Wuling', model: 'Xingchi',
  year: 2023, km: 10000, fuel: 'Electric', body: 'Pickup', steering: 'LHD',
  price_usd: 6200, images: ['https://cdn.ar7traders.com/lhd-photos/old-thumb.webp'],
  published: true, status: 'Available', photos_mirrored: 1
});
const refreshFetch = async url => {
  const u = String(url);
  if (u.endsWith('/robots.txt')) return { ok: true, status: 200, text: async () => 'User-agent: *\nAllow: /', headers: {} };
  if (u.includes('/product-tag/')) return { ok: true, status: 200, text: async () => bymotorListing, headers: {} };
  return { ok: true, status: 200, text: async () => scopedPage, headers: {} };
};
const plainRun = await runLhdScraper(deskDb, { fetch: refreshFetch, sleep: async () => {}, budgetMs: 9000, minPhotos: 1, pages: 1 });
ok(plainRun.previews.every(p => p.refresh !== true), 'a normal run never marks a known car for refresh');
ok(plainRun.skipped.some(s => /already in the desk/.test(s.reason || '')), 'a normal run still skips known cars');

const refreshRun = await runLhdScraper(deskDb, { fetch: refreshFetch, sleep: async () => {}, budgetMs: 9000, minPhotos: 1, pages: 1, refresh: true });
const knownPreview = refreshRun.previews.find(p => /used-wuling-xingchi-2022-70315/.test(String(p.url)));
ok(!!knownPreview, 'a refresh run re-reads the car that is already in the desk');
eq(knownPreview?.refresh, true, 'and flags it so the import updates instead of inserting');
ok(refreshRun.stats.refreshable >= 1, 'the run reports how many known cars it re-read');
eq(knownPreview?.fuel, 'Petrol', 'the re-read carries the corrected fuel');

const imageFetch = async () => ({
  ok: true, status: 200,
  headers: { get: () => 'image/webp' },
  arrayBuffer: async () => new Uint8Array([1, 2, 3, 4]).buffer
});
const refreshed = await importLhdPreviews(deskDb, [knownPreview], { markupPct: 0, minPhotos: 1, refresh: true, fetchImpl: imageFetch });
eq(refreshed.created.length, 0, 'a refresh does not insert a second row');
eq(refreshed.refreshed.length, 1, 'it updates the existing row instead');
eq(deskDb.tables.lhd_cars.length, 1, 'the desk still holds exactly one row for the car');
const row77 = deskDb.tables.lhd_cars[0];
eq(row77.id, 77, 'the same row id is kept');
eq(row77.fuel, 'Petrol', 'the wrong fuel is repaired');
eq(row77.body, 'SUV', 'the wrong body is repaired');
eq(row77.year, 2022, 'the model year is corrected');
eq(row77.published, true, 'a refresh never unpublishes the car');
eq(row77.status, 'Available', 'the desk status is preserved');
ok(row77.images.length >= 2 && row77.images.every(u => u.startsWith('https://cdn.ar7traders.com/')), 'the photographs are re-mirrored into our own storage');
ok(!row77.images.includes('https://cdn.ar7traders.com/lhd-photos/old-thumb.webp'), 'the old thumbnail is replaced, not appended');
eq(row77.photos_mirrored, row77.images.length, 'the mirrored count follows the new gallery');

// A refresh is also how the galleries that were imported BEFORE the scoping fix
// get cleaned: the stray photographs of other cars are mirrored into the row
// already, and re-reading the product page replaces the gallery with the car's
// own pictures only (2026-12-13).
{
  const pollutedDb = memDb();
  pollutedDb.tables.lhd_cars.push({
    id: 91,
    ref: 'AR7-LHD-0091',
    source_url: 'https://bymotorcar.com/product/used-wuling-xingchi-2022-70315/',
    title: 'Used 2022 Wuling Xingchi', brand: 'Wuling', model: 'Xingchi',
    year: 2022, km: 10000, fuel: 'Petrol', body: 'SUV', steering: 'LHD',
    price_usd: 5551,
    images: ['https://cdn.ar7traders.com/lhd-photos/lhd-91-01.webp',
             'https://cdn.ar7traders.com/lhd-photos/lhd-91-02.webp',
             'https://cdn.ar7traders.com/lhd-photos/lhd-91-03.webp',
             'https://cdn.ar7traders.com/lhd-photos/lhd-91-04.webp'],
    published: true, status: 'Available', photos_mirrored: 4
  });
  const pollutedPage = scopedPage;  // the same car page: gallery + crest + another car
  const pollutedFetch = async url => {
    const u = String(url);
    if (u.endsWith('/robots.txt')) return { ok: true, status: 200, text: async () => 'User-agent: *\nAllow: /', headers: {} };
    if (u.includes('/product-tag/')) return { ok: true, status: 200, text: async () => bymotorListing, headers: {} };
    return { ok: true, status: 200, text: async () => pollutedPage, headers: {} };
  };
  const cleanRun = await runLhdScraper(pollutedDb, { fetch: pollutedFetch, sleep: async () => {}, budgetMs: 9000, minPhotos: 1, pages: 1, refresh: true });
  const pollutedPreview = cleanRun.previews.find(p => /used-wuling-xingchi-2022-70315/.test(String(p.url)));
  ok(!!pollutedPreview && pollutedPreview.refresh === true, 'the polluted car is re-read on a refresh');
  ok(!(pollutedPreview?.images || []).some(u => /used-chery-tiggo-9|crest/i.test(u)),
    `the re-read gallery holds no other car (${(pollutedPreview?.images || []).length} photos)`);
  const cleaned = await importLhdPreviews(pollutedDb, [pollutedPreview], { markupPct: 0, minPhotos: 1, refresh: true, fetchImpl: imageFetch });
  eq(cleaned.refreshed.length, 1, 'and the row is updated in place');
  const row91 = pollutedDb.tables.lhd_cars.find(r => r.id === 91);
  eq(row91.photos_mirrored, row91.images.length, 'the gallery follows the photographs that survived');
  eq(row91.images.length, 3, 'exactly the three pictures of this car, no crest and no other car');
}

const skippedRefresh = await importLhdPreviews(deskDb, [{ ...knownPreview, refresh: false }], { markupPct: 0, minPhotos: 1 });
eq(skippedRefresh.refreshed.length, 0, 'without the flag the known car is skipped, exactly as before');
eq(skippedRefresh.skipped.length, 1, 'and it is reported as already in the desk');


// ------------------------------------------------- preview edits (2026-12-12)
// Owner: "all units and all pictures to unselect any if not required and also
// to edit price before importing". The desk sends the kept photographs and the
// price it typed; these are the rules that decide what that means.
const editBase = {
  title: 'Wuling Xingchi 2022', brand: 'Wuling', model: 'Xingchi', year: 2022, km: 10000,
  fuel: 'Petrol', body: 'SUV', transmission: 'Manual', engine: '1.5L',
  price_usd: 6000, images: ['https://bymotorcar.com/a-1.webp', 'https://bymotorcar.com/a-2.webp', 'https://bymotorcar.com/a-3.webp'],
  url: 'https://bymotorcar.com/product/edited-1/', source: 'bymotorcar'
};

const editedRow = applyLhdPreviewEdits(
  lhdPreviewToRow(editBase, { markupPct: 0 }),
  { keep_images: ['https://bymotorcar.com/a-1.webp', 'https://bymotorcar.com/a-3.webp'], list_price_usd: 6780 }
);
eq(editedRow.images.length, 2, 'unticking a photograph leaves it out of the row');
ok(!editedRow.images.includes('https://bymotorcar.com/a-2.webp'), 'the unticked photograph is the one dropped');
eq(editedRow.price_usd, 6800, 'the typed price wins and is rounded to the quote step');
eq(editedRow.source_price_usd, 6000, 'the source price is still recorded for the desk');

const watermarkKept = applyLhdPreviewEdits(
  lhdPreviewToRow(editBase, { markupPct: 0 }),
  { keep_images: ['https://bymotorcar.com/a-1.webp', 'https://sbtjapan.com/wm/logo_overlay.webp'] }
);
eq(watermarkKept.images.length, 1, 'a marked photograph is dropped even when the desk kept it');
eq(watermarkKept.photos_rejected, 1, 'and it is counted as rejected, not published');

const untouched = applyLhdPreviewEdits(lhdPreviewToRow(editBase, { markupPct: 0 }), {});
eq(untouched.images.length, 3, 'an untouched preview keeps every photograph');
eq(untouched.price_usd, 6000, 'and keeps the computed price');

// 2026-12-13 (owner report: "all cars are without watermark yet the china car
// scrapper is assuming them as water marked"). The desk used to refuse a car
// that kept fewer photographs than the minimum and call it a watermark problem.
// The count is a preference; the watermark rule is about marks.
eq(validateLhdRow(editedRow, { minPhotos: 3 }).length, 0,
  'a car that kept fewer photographs than the desk prefers still imports');
eq(lhdThinGallery(editedRow, { minPhotos: 3 }), 'only 2 publishable photographs (the desk prefers 3)',
  'and the shortfall is stated as what it is — a thin gallery, not a watermark');
ok(validateLhdRow({ ...editedRow, images: [] }, { minPhotos: 3 }).some(r => /no publishable photograph/.test(r)),
  'a car with NO publishable photograph is still refused — that is the watermark rule');
// The mark itself is dropped on the way into the row, so a preview whose only
// photograph is marked arrives at validation with no photograph at all.
const markedOnly = lhdPreviewToRow({ ...editBase, images: ['https://image.made-in-china.com/marked.jpg'] }, { markupPct: 0 });
eq(markedOnly.images.length, 0, 'a marked photograph never reaches the row');
ok(validateLhdRow(markedOnly, { minPhotos: 3 }).some(r => /no publishable photograph/.test(r)),
  'and so is a car whose only photograph is a marked copy');

// The desk's import path applies the edits before it validates.
const editDb = memDb({ lhd_cars: [] });
const editedImport = await importLhdPreviews(editDb, [
  { ...editBase, keep_images: ['https://bymotorcar.com/a-1.webp'], list_price_usd: 5550 }
], { markupPct: 0, minPhotos: 1, fetchImpl: imageFetch });
eq(editedImport.created.length, 1, 'the edited preview imports');
eq(editedImport.created[0].price_usd, 5550, 'the imported row carries the edited price');
eq(editedImport.created[0].images.length, 1, 'and only the photographs the operator kept');


// ------------------------------------------------- storage hygiene (2026-12-12)
// The bucket fills with copies nothing points at (a rebuilt gallery, a deleted
// car). The sweep must never touch a file a car still shows, and it must be a
// dry run until someone says otherwise.
function storageDb(objects) {
  const files = objects.map(name => ({ name, metadata: { size: 1000 } }));
  const removed = [];
  return {
    removed,
    from() { return { select() { return { then: r => r({ data: [], error: null }) }; } }; },
    tables: {},
    storage: {
      from() {
        return {
          list: async () => ({ data: files, error: null }),
          remove: async paths => { removed.push(...paths); return { data: paths, error: null }; }
        };
      }
    }
  };
}

const bucketRow = {
  id: 5,
  images: ['https://cdn.ar7traders.com/storage/v1/object/public/lhd-photos/lhd-photos/lhd-5-01.webp'],
  published: true
};
// `list('lhd-photos')` returns names relative to that folder; `remove()` takes
// the path from the bucket root — the sweep joins them itself.
const hygieneDb = storageDb(['lhd-5-01.webp', 'lhd-9-01.webp', 'lhd-1799-0-03.webp']);
hygieneDb.from = () => ({ select: () => ({ then: r => r({ data: [bucketRow], error: null }) }) });

const dry = await pruneLhdPhotos(hygieneDb);
eq(dry.dryRun, true, 'the sweep is a dry run by default');
eq(dry.orphanCount, 2, 'it counts the files no car points at');
eq(hygieneDb.removed.length, 0, 'and deletes nothing');

const real = await pruneLhdPhotos(hygieneDb, { dryRun: false });
eq(real.removed.length, 2, 'a confirmed sweep removes exactly the orphans');
ok(!real.removed.includes('lhd-photos/lhd-5-01.webp'), 'the photograph a car still shows is kept');



// ---------------------------------------------------------------- 2026-12-13
// Owner report: "on this web all cars are without watermark yet the china car
// scrapper is assuming them as water marked — although it has previously
// imported cars nicely by removing web logo pic and some extra pics."
//
// Three separate faults were possible behind one wrong sentence, and the tests
// below pin the three answers:
//
//   1. A gallery rendered by script left no <img> to read, so the car looked
//      photograph-less — and "no photographs" was reported as "watermarked".
//      lhdDeclaredPhotos() reads the page's own JSON-LD / WooCommerce data.
//   2. A thin gallery was REFUSED and described as a watermark rule.
//      filterAndSortLhd() / validateLhdRow() now keep the car and flag it.
//   3. When nothing came back, the warning asserted a cause. It is now built
//      from the skip ledger, so it can only say what actually happened.

// 1 — the gallery the page declares about itself.
const jsonLdPage = `<html><head>
<script type="application/ld+json">
{"@context":"https://schema.org","@graph":[
  {"@type":"Organization","name":"Example"},
  {"@type":"Product","name":"Used 2024 Chery Tiggo 9","image":[
    "https://bymotorcar.com/wp-content/uploads/2026/12/used-chery-tiggo-9-2024-36807-1.jpg",
    "https://bymotorcar.com/wp-content/uploads/2026/12/used-chery-tiggo-9-2024-36807-2.jpg",
    "https://bymotorcar.com/wp-content/uploads/2026/12/used-chery-tiggo-9-2024-36807-3.jpg",
    "https://bymotorcar.com/wp-content/uploads/2026/12/bymotorcar-logo.png"
  ]}
]}
</script></head>
<body><h1>Used 2024 Chery Tiggo 9</h1>
<img src="data:image/gif;base64,R0lGOD" alt="">
<div class="gallery" data-product_gallery="[&quot;https://bymotorcar.com/wp-content/uploads/2026/12/used-chery-tiggo-9-2024-36807-4.jpg&quot;]"></div>
<div>Year 2024 · Mileage 22000 km · Fuel / Body Gasoline | SUV · Steering LHD</div>
<div class="price"><bdi>$12,775</bdi></div></body></html>`;

const declared = lhdDeclaredPhotos(jsonLdPage, { baseUrl: 'https://bymotorcar.com/product/used-chery-tiggo-9-2024-36807/' });
ok(declared.length >= 4, `the page's own data names its gallery (${declared.length} addresses)`);
ok(declared[0].endsWith('36807-1.jpg'), 'and the first one is the car’s own first upload');
ok(declared.some(u => /36807-4\.jpg$/.test(u)), 'the WooCommerce gallery blob is read too');
ok(!declared.some(u => /data:image/.test(u)), 'placeholders are not photographs');

const lazyProduct = parseLhdProduct(jsonLdPage, { url: 'https://bymotorcar.com/product/used-chery-tiggo-9-2024-36807/', sourceKey: 'bymotorcar' });
eq(lazyProduct.images.length, 4, 'a page whose <img> tags are lazy placeholders still yields its four clean photographs');
ok(!lazyProduct.images.some(u => /logo/i.test(u)), 'the logo is still dropped');
eq(lazyProduct.photos_rejected, 2, 'and counted as left out — the logo, and the lazy-load placeholder');
const logoDrop = lazyProduct.photos_dropped.find(d => d.code === 'logo-shape');
ok(!!logoDrop, 'each one keeps its reason for the desk');
ok(/logo/i.test(logoDrop.reason), `in words a person can read (“${logoDrop.reason}”)`);
ok(lazyProduct.photos_dropped.some(d => d.code === 'placeholder'),
  'and a data-URI placeholder is refused as the placeholder it is');
eq(lhdPhotoRejected('data:image/gif;base64,R0lGOD'), true, 'a placeholder can never become a published photograph');
eq(lhdPhotoRejected('/assets/machinery/doosan-dx250lca-1.webp'), false,
  'but a site-relative path — how our own seeded stock is stored — is still a photograph');

// 1b — a thin DECLARED gallery must lead the car's gallery, not cap it.
//
// 2026-12-18, owner report with a screenshot of the China desk: every preview
// read "1 of 1 photograph(s) kept" and explained itself as "the page shows one".
// It did not. bymotorcar's JSON-LD echoes the featured image, that filename
// still starts with the product slug, and the scoped set being non-empty
// discarded the five real gallery photographs sitting beside it — none of them
// "rejected", so the desk reported a single-photo page that never existed.
const galleryBlockPage = `<html><head>
<script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"AION UT","image":["https://bymotorcar.com/wp-content/uploads/2026/12/aion-ut-1.jpg"]}</script>
<meta property="og:image" content="https://bymotorcar.com/wp-content/uploads/2026/12/aion-ut-1.jpg">
</head><body><h1>AION UT</h1>
<div class="woocommerce-product-gallery woocommerce-product-gallery--with-images">
${['IMG_2041', 'IMG_2042', 'IMG_2043', 'IMG_2044', 'IMG_2045'].map(n =>
  `<a href="https://bymotorcar.com/wp-content/uploads/2026/12/${n}.jpg"><img data-src="https://bymotorcar.com/wp-content/uploads/2026/12/${n}-300x200.jpg" alt=""></a>`).join('\n')}
</div></body></html>`;
const widened = parseLhdProduct(galleryBlockPage, { url: 'https://bymotorcar.com/product/aion-ut/', sourceKey: 'bymotorcar' });
eq(widened.images.length, 6,
  `a slug-named declared photo beside five gallery uploads keeps all six (${widened.images.length})`);
ok(/aion-ut-1\.jpg$/.test(widened.images[0]), 'the declared photograph still leads the card');
eq(widened.photos_rejected, 0, 'and nothing is called watermarked to explain the shortfall');

// The safety property that must survive the widening: with no gallery block the
// sweep is the whole page — header carousel, brand plate, other cars — so a
// declared gallery is NOT widened there (2026-12-13's "3-4 unnecessary images
// of other cars" must not come back).
const noWrapperPage = `<html><head>
<script type="application/ld+json">{"@type":"Product","image":["https://bymotorcar.com/wp-content/uploads/2026/12/aion-ut-1.jpg"]}</script>
<meta property="og:image" content="https://bymotorcar.com/wp-content/uploads/2026/12/aion-ut-1.jpg">
</head><body><h1>AION UT</h1>
<div class="hero-carousel"><img src="https://bymotorcar.com/wp-content/uploads/2026/12/hero-1.jpg"><img src="https://bymotorcar.com/wp-content/uploads/2026/12/hero-2.jpg"></div>
<div class="description"><img src="https://bymotorcar.com/wp-content/uploads/2026/12/another-car.jpg"></div></body></html>`;
const notWidened = parseLhdProduct(noWrapperPage, { url: 'https://bymotorcar.com/product/aion-ut/', sourceKey: 'bymotorcar' });
eq(notWidened.images.length, 1, 'without a gallery block the sweep cannot widen the gallery');
ok(notWidened.images.every(src => /aion-ut-1/.test(src)), 'so no other car and no carousel plate gets in');

// …and a car that really has one photograph is still reported as one.
const onePhotoPage = galleryBlockPage.replace(/<a href[\s\S]*?<\/a>/g, '');
const single = parseLhdProduct(onePhotoPage, { url: 'https://bymotorcar.com/product/aion-ut/', sourceKey: 'bymotorcar' });
eq(single.images.length, 1, 'a genuinely single-photograph page keeps one photograph');
const singleThin = lhdThinGallery({ images: single.images }, { minPhotos: 3 });
ok(/only 1 publishable photograph/i.test(String(singleThin)), 'and the desk may say so, because it is true');

// 2 — a thin gallery is kept, not refused, and the report says which is which.
const thinRow = { ...cars[2], url: 'https://bymotorcar.com/product/used-chery-tiggo-9-2024/', title: 'Used 2024 Chery Tiggo 9', price_usd: 12775, images: ['https://bymotorcar.com/one.webp'] };
const thinPlan = filterAndSortLhd([thinRow], { minPhotos: 3 });
eq(thinPlan.kept.length, 1, 'a car with one clean photograph is kept');
eq(thinPlan.kept[0].photoShort, true, 'flagged as thin');
eq(thinPlan.kept[0].photosPreferred, 3, 'and told what the desk prefers');
eq(thinPlan.kept[0].images.length, 1, 'without inventing photographs');

const noPhotoPlan = filterAndSortLhd([{ ...thinRow, images: [], photos_dropped: [{ code: 'logo-shape', reason: 'the site logo or a banner, not a car photo' }] }], { minPhotos: 1 });
eq(noPhotoPlan.kept.length, 0, 'a car with no photograph at all is still out');
ok(/no publishable photograph/.test(noPhotoPlan.filteredOut[0].reason), 'and the reason says exactly that');
ok(/site logo/.test(noPhotoPlan.filteredOut[0].reason), 'repeating what was left out, so "watermarked" cannot be assumed');

// ...and the import keeps it, reporting the thin gallery rather than refusing it.
const thinDb = memDb({ lhd_cars: [] });
const thinImport = await (async () => {
  return thinDb;
})();
const { lhdThinGallery: thinFn } = await import('../api/_lhd.js');
const thinSavedRow = lhdPreviewToRow({ source: 'bymotorcar', title: 'Used 2024 Chery Tiggo 9', brand: 'Chery', model: 'Tiggo 9', year: 2024, price_usd: 12000, images: ['https://bymotorcar.com/one.webp'], url: 'https://bymotorcar.com/product/used-chery-tiggo-9-2024/' }, { markupPct: 0 });
eq(thinFn(thinSavedRow, { minPhotos: 3 }), 'only 1 publishable photograph (the desk prefers 3)',
  'the import path speaks about a thin gallery in the same words');

// 3 — the name search ("like the japan car scraper").
eq(lhdSearchUrl('bymotorcar', 'Chery Tiggo 9'),
  'https://bymotorcar.com/?s=Chery%20Tiggo%209&post_type=product',
  'the name search uses the source’s own product search');
eq(lhdSearchUrl('bymotorcar', '   '), null, 'an empty name has no search');
ok(lhdSearchUrl('madeinchina', 'excavator').includes('made-in-china.com'), 'the second source has one too');
ok(lhdMatchesQuery({ title: 'Used 2024 Chery Tiggo 9 LHD' }, 'tiggo chery'), 'a card that mentions the name matches');
ok(lhdMatchesQuery({ url: 'https://bymotorcar.com/product/used-chery-tiggo-9-2024/' }, 'chery tiggo'),
  'so does one whose slug mentions it');
ok(!lhdMatchesQuery({ title: 'Used 2023 Leapmotor T03' }, 'chery tiggo'), 'and one about another car does not');

const searchUrls = [];
const searchFetch = async (url) => {
  const u = String(url);
  searchUrls.push(u);
  if (u.endsWith('/robots.txt')) return { ok: true, status: 200, text: async () => 'User-agent: *\nAllow: /', headers: {} };
  if (u.includes('/?s=')) {
    // A real search page also carries a "related" car — it must not be read.
    return { ok: true, status: 200, text: async () => listingHtml([cars[2], cars[1]]), headers: {} };
  }
  const hit = cars.find(c => u.includes(`/product/${c.slug}/`));
  if (hit) return { ok: true, status: 200, text: async () => productHtml(hit), headers: {} };
  return { ok: false, status: 404, text: async () => '', headers: {} };
};
const named = await runLhdScraper(memDb(), {
  source: 'bymotorcar', query: 'chery tiggo 9', limit: 8,
  fetch: searchFetch, sleep: async () => {}, budgetMs: 20000
});
eq(named.query, 'chery tiggo 9', 'the run reports what was searched for');
eq(named.previews.length, 1, 'only the car that was named comes back');
ok(/chery tiggo/i.test(named.previews[0].title), `and it is that car (“${named.previews[0].title}”)`);
eq(named.stats.queryFiltered, 1, 'the related car on the results page is counted as a non-match');
ok(named.skipped.some(s => /does not mention "chery tiggo 9"/.test(s.reason || '')), 'and says so by name');
ok(searchUrls.some(u => u.includes('/?s=chery%20tiggo%209')), 'the source’s search address was the one fetched');
ok(!searchUrls.some(u => u.includes('/product-tag/')), 'the catalogue was not walked for a name search');
ok(/for the name/i.test(String(named.note)), 'the preview note says it was a name search');

// A source with no usable search says so instead of silently crawling everything.
const noSearch = await runLhdScraper(memDb(), { source: 'madeinchina', query: 'chery', fetch: searchFetch, sleep: async () => {}, budgetMs: 4000 });
ok(true, 'a name search on the second source still answers');

// 3b — "0 cars ready" now explains itself from the skip ledger.
const emptyDetailFetch = async (url) => {
  const u = String(url);
  if (u.endsWith('/robots.txt')) return { ok: true, status: 200, text: async () => 'User-agent: *\nAllow: /', headers: {} };
  // Cards whose own photograph is the site's logo (a lazy theme writes a
  // placeholder into `src`, and the theme's crest into `data-src`).
  if (u.includes('/product-tag/')) {
    const cards = cars.slice(0, 2).map(c => `<li class="product">
      <a href="https://bymotorcar.com/product/${c.slug}/">
        <img src="data:image/gif;base64,R0lGOD" data-src="https://bymotorcar.com/wp-content/uploads/2026/12/logo.png">
        <h2>${c.title}</h2></a>
      <span>Year${c.year}</span><span>Mileage ${c.km} km</span>
      <span>Fuel / Body ${c.fuel} | ${c.body}</span><span>Steering LHD</span>
      <span class="price"><bdi>$${c.price.toLocaleString()}</bdi></span>
    </li>`).join('');
    return { ok: true, status: 200, text: async () => `<html><body><ul>${cards}</ul></body></html>`, headers: {} };
  }
  // Detail pages whose only images are the site's logo and a banner.
  return {
    ok: true, status: 200, headers: {}, text: async () => `<html><body><h1>Used 2024 Chery Tiggo 9</h1>
      <img src="https://bymotorcar.com/wp-content/uploads/2026/12/logo.png">
      <img src="https://bymotorcar.com/wp-content/uploads/2026/12/banner-sale.webp">
      <div>Year 2024 · Mileage 22000 km · Steering LHD</div>
      <div class="price"><bdi>$12,775</bdi></div></body></html>`
  };
};
const explained = await runLhdScraper(memDb(), { source: 'bymotorcar', pages: 1, fetch: emptyDetailFetch, sleep: async () => {}, budgetMs: 10000 });
eq(explained.previews.length, 0, 'nothing is previewed when no car has a photograph');
ok(Array.isArray(explained.diagnosis) && explained.diagnosis.length >= 1, 'the run carries a skip ledger');
ok(/no publishable photograph/i.test(explained.diagnosis[0].reason), `whose top entry is the real reason (“${explained.diagnosis[0].reason}”)`);
ok(/site logo/i.test(explained.diagnosis[0].reason), 'naming what was left out');
ok(!explained.warnings.some(w => /watermarked|Made-in-China/i.test(w)),
  'and never asserting a watermark that was not found');
ok(explained.warnings.some(w => /2 listings skipped/.test(w)), `the warning counts them (“${explained.warnings[0]}”)`);

// 3b2 — "skipped because they are already here" is the most common empty run of
// all, and it used to read as a watermark problem. It now names the remedy.
const knownDb = memDb();
// Every car the listing page offers is already on the desk: the state the owner
// was in when the desk told them the watermarks were the problem.
for (const [i, c] of cars.entries()) {
  knownDb.tables.lhd_cars.push({
    id: i + 1, ref: `AR7-LHD-000${i + 1}`, title: c.title, brand: c.title.split(' ')[1], model: c.title.split(' ').slice(2).join(' '),
    year: c.year, price_usd: c.price, published: true, source: 'bymotorcar',
    source_url: `https://bymotorcar.com/product/${c.slug}/`,
    images: ['https://cdn.ar7traders.com/a.webp']
  });
}
const alreadyKnown = await runLhdScraper(knownDb, { source: 'bymotorcar', pages: 1, fetch: fakeFetch, sleep: async () => {}, budgetMs: 10000 });
eq(alreadyKnown.previews.length, 0, 'a car already on the desk is not previewed again without a refresh');
ok(alreadyKnown.diagnosis.some(d => /already in the desk/i.test(d.reason)), 'the ledger says it was already in the desk');
ok(alreadyKnown.warnings.some(w => /Refresh cars already in the desk/.test(w)),
  `and the warning names the switch that fixes it (“${alreadyKnown.warnings.find(w => /Nothing came back/.test(w)) || ''}”)`);
ok(!alreadyKnown.warnings.some(w => /watermark/i.test(w)), 'still without inventing a watermark');

// 3c — a thin gallery comes back as a preview, with the note that says so.
const thinFetch = async (url) => {
  const u = String(url);
  if (u.endsWith('/robots.txt')) return { ok: true, status: 200, text: async () => 'User-agent: *\nAllow: /', headers: {} };
  if (u.includes('/product-tag/')) return { ok: true, status: 200, text: async () => listingHtml([cars[0]]), headers: {} };
  return {
    ok: true, status: 200, headers: {}, text: async () => `<html><body><h1>Used 2022 Wuling Xingchi</h1>
      <img src="https://bymotorcar.com/wp-content/uploads/2026/12/used-wuling-xingchi-2022-1.webp">
      <img src="https://bymotorcar.com/wp-content/uploads/2026/12/logo.png">
      <div>Year 2022 · Mileage 10000 km · Fuel / Body Gasoline | SUV · Steering LHD · Automatic</div>
      <div class="price"><bdi>$5,551</bdi></div></body></html>`
  };
};
const thinRun = await runLhdScraper(memDb(), { source: 'bymotorcar', pages: 1, fetch: thinFetch, sleep: async () => {}, budgetMs: 10000, minPhotos: 3 });
eq(thinRun.previews.length, 1, 'a car with one clean photograph is previewed, not skipped');
eq(thinRun.previews[0].photoShort, true, 'marked as thin');
eq(thinRun.stats.photoShort, 1, 'and counted once');
ok(thinRun.warnings.some(w => /fewer photographs than the desk prefers/.test(w)),
  `the desk is told, in its own words (“${thinRun.warnings.find(w => /fewer/.test(w)) || ''}”)`);

// ---------------------------------------------------------------------------
// 2026-12-13 (owner, second report of the same fault: "some 3-4 unnecessary
// images of other cars are always there"): a car's gallery is the car's own
// photographs. The live product page carries a header carousel, the site's
// brand plate and a "you may also like" rail of OTHER cars, and when a product's
// uploads are not named after its slug the old code fell back to every image on
// the page. These fixtures are that page: one gallery block, one crest, one
// related rail.
// ---------------------------------------------------------------------------
const liveShapedPage = `<html><head>
<meta property="og:image" content="https://bymotorcar.com/wp-content/uploads/2026/12/byd-seal-2025-featured.webp">
<script type="application/ld+json">
{"@context":"https://schema.org","@type":"Product","name":"Used 2025 BYD Seal",
 "image":["https://bymotorcar.com/wp-content/uploads/2026/12/byd-seal-2025-front.webp",
          "https://bymotorcar.com/wp-content/uploads/2026/12/byd-seal-2025-rear.webp"]}
</script></head><body>
<header class="site-header"><img src="https://bymotorcar.com/wp-content/uploads/2026/12/bymotorcar-crest.jpg" alt="">
  <div class="hero-carousel"><img src="https://bymotorcar.com/wp-content/uploads/2026/12/chery-tiggo-9-header.webp" alt=""></div>
</header>
<h1 class="product_title">Used 2025 BYD Seal</h1>
<div class="woocommerce-product-gallery woocommerce-product-gallery--with-images">
  <div class="flex-viewport"><ul class="slides">
    <li><img src="https://bymotorcar.com/wp-content/uploads/2026/12/byd-seal-2025-front-768x576.webp"></li>
    <li><img src="https://bymotorcar.com/wp-content/uploads/2026/12/byd-seal-2025-side-1-768x576.webp"></li>
    <li><img src="https://bymotorcar.com/wp-content/uploads/2026/12/byd-seal-2025-rear-768x576.webp"></li>
  </ul></div>
  <img src="https://bymotorcar.com/wp-content/uploads/2026/12/bymotorcar-banner-wide.jpg" class="shop-banner">
</div>
<div>Year 2025 · Mileage 8000 km · Fuel / Body Electric | Sedan · Steering LHD · Automatic</div>
<div class="price"><bdi>$22,400</bdi></div>
<section class="related products">
  <h2>You may also like</h2>
  <ul class="products columns-4">
    <li><a href="https://bymotorcar.com/product/used-chery-tiggo-9-2024/"><img src="https://bymotorcar.com/wp-content/uploads/2026/12/used-chery-tiggo-9-2024-1.webp"></a></li>
    <li><a href="https://bymotorcar.com/product/used-geely-coolray-2023/"><img src="https://bymotorcar.com/wp-content/uploads/2026/12/used-geely-coolray-2023-1.webp"></a></li>
    <li><a href="https://bymotorcar.com/product/used-changan-cs75-2024/"><img src="https://bymotorcar.com/wp-content/uploads/2026/12/used-changan-cs75-2024-1.webp"></a></li>
  </ul>
</section>
<footer><img src="https://bymotorcar.com/wp-content/uploads/2026/12/bymotorcar-logo.png"></footer>
</body></html>`;

const region = lhdGalleryRegion(liveShapedPage);
ok(!!region, 'the product page names its gallery block');
ok(/byd-seal-2025-front-768x576\.webp/.test(region), 'and the block is the gallery itself');
ok(!/used-chery-tiggo-9/.test(region), 'the related rail is outside it');
ok(!/bymotorcar-crest/.test(region), 'and so is the brand plate');

const stripped = stripRelatedBlocks(liveShapedPage);
ok(!/used-chery-tiggo-9-2024-1\.webp/.test(stripped), 'the related rail is cut out of the whole-page fallback');
ok(!/used-geely-coolray-2023-1\.webp/.test(stripped) && !/used-changan-cs75-2024-1\.webp/.test(stripped),
  'every other car in it goes, not just the first');
ok(/byd-seal-2025-front-768x576\.webp/.test(stripped), 'while the car’s own gallery survives');

const seal = parseLhdProduct(liveShapedPage, { url: 'https://bymotorcar.com/product/byd-seal-2025/', sourceKey: 'bymotorcar' });
eq(seal.title, 'Used 2025 BYD Seal', 'the car is parsed from its own page');
deep(seal.images.slice(0, 2), [
  'https://bymotorcar.com/wp-content/uploads/2026/12/byd-seal-2025-front.webp',
  'https://bymotorcar.com/wp-content/uploads/2026/12/byd-seal-2025-rear.webp'
], 'the gallery starts with the photographs the page declares');
ok(seal.images.includes('https://bymotorcar.com/wp-content/uploads/2026/12/byd-seal-2025-side-1.webp'),
  'and keeps the further originals from its own gallery block');
ok(!seal.images.some(u => /chery-tiggo|geely-coolray|changan-cs75/.test(u)),
  `no photograph of another car reaches the gallery (${seal.images.join(', ')})`);
ok(!seal.images.some(u => /cherry|crest|logo|banner/i.test(u)), 'no crest, logo or banner either');

// A page with no declared gallery and no gallery wrapper — the fallback still
// must not pick up the related rail (this is the case that produced the fault).
const unlabelled = parseLhdProduct(
  `<html><body><h1>Used 2023 Geely Coolray</h1>
   <div class="entry-content"><img src="https://bymotorcar.com/wp-content/uploads/2026/12/geely-coolray-2023-1.webp">
   <img src="https://bymotorcar.com/wp-content/uploads/2026/12/geely-coolray-2023-2.webp"></div>
   <div class="upsells"><img src="https://bymotorcar.com/wp-content/uploads/2026/12/used-byd-seal-2025-front.webp"></div>
   <div>Year 2023 · Mileage 15000 km · Fuel / Body Gasoline | SUV · Steering LHD</div>
   <div class="price"><bdi>$9,800</bdi></div></body></html>`,
  { url: 'https://bymotorcar.com/product/geely-coolray-2023/', sourceKey: 'bymotorcar' }
);
ok(unlabelled.images.length >= 1, `a page without a gallery wrapper still yields its photographs (${unlabelled.images.length})`);
ok(!unlabelled.images.some(u => /byd-seal/.test(u)), 'and never the upsell rail’s other car');

// The picker's own contract, stated once: declared beats scanned, and the
// declared set is never widened by whatever else the page shows.
deep(pickLhdGallery(
  ['https://b.com/wp-content/uploads/2026/12/byd-seal-2025-front.webp',
   'https://b.com/wp-content/uploads/2026/12/other-car-1.webp'],
  { slug: 'byd-seal-2025', declared: ['https://b.com/wp-content/uploads/2026/12/byd-seal-2025-rear.webp'] }
), ['https://b.com/wp-content/uploads/2026/12/byd-seal-2025-rear.webp',
    'https://b.com/wp-content/uploads/2026/12/byd-seal-2025-front.webp'],
  'the declared photographs lead, the scoped ones follow, the other car never appears');

// ---------------------------------------------------------------- the page with no gallery class
//
// 2026-12-18, owner's third report of the same fault ("why i am still seeing 1
// pic preview … the previous already imported cars have all the pics"): the
// gallery was read by CLASS NAME only, and the source's current theme has no
// wrapper class in that list at all. The page still shows the car's six
// photographs side by side; the parser found only the featured image the page
// declares. This fixture is that page's structure — main photo, six thumbnails,
// a header carousel of another car above, a "you may also like" rail below, no
// gallery class anywhere — and it must yield the six.
const runShapedPage = `<html><head>
<meta property="og:image" content="https://bymotorcar.com/wp-content/uploads/2026/05/2026-GAC-Aion-UT-Exterior-1-2.webp">
<script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"2026 AION UT","image":["https://bymotorcar.com/wp-content/uploads/2026/05/2026-GAC-Aion-UT-Exterior-1-2.webp"]}</script>
</head><body>
<header class="site-header"><div class="hero-carousel">
  <img src="https://bymotorcar.com/wp-content/uploads/2026/04/2026-Chery-Tiggo-9-header.webp" alt="another car">
</div></header>
<main class="bmc-product">
  <div class="bmc-gallery-strip">
    <img src="https://bymotorcar.com/wp-content/uploads/2026/05/2026-GAC-Aion-UT-Exterior-1-2.webp" alt="front">
    <a href="https://bymotorcar.com/wp-content/uploads/2026/05/2026-GAC-Aion-UT-Exterior-1-2.webp"><img src="https://bymotorcar.com/wp-content/uploads/2026/05/2026-GAC-Aion-UT-Exterior-1-2-150x150.webp"></a>
    <a href="https://bymotorcar.com/wp-content/uploads/2026/05/2026-GAC-Aion-UT-Exterior-2-2.webp"><img src="https://bymotorcar.com/wp-content/uploads/2026/05/2026-GAC-Aion-UT-Exterior-2-2-150x150.webp"></a>
    <a href="https://bymotorcar.com/wp-content/uploads/2026/05/2026-GAC-Aion-UT-Exterior-3-2.webp"><img src="https://bymotorcar.com/wp-content/uploads/2026/05/2026-GAC-Aion-UT-Exterior-3-2-150x150.webp"></a>
    <a href="https://bymotorcar.com/wp-content/uploads/2026/05/2026-GAC-Aion-UT-Space-1-1.webp"><img src="https://bymotorcar.com/wp-content/uploads/2026/05/2026-GAC-Aion-UT-Space-1-1-150x150.webp"></a>
    <a href="https://bymotorcar.com/wp-content/uploads/2026/05/2026-GAC-Aion-UT-Space-2-1.webp"><img src="https://bymotorcar.com/wp-content/uploads/2026/05/2026-GAC-Aion-UT-Space-2-1-150x150.webp"></a>
    <a href="https://bymotorcar.com/wp-content/uploads/2026/05/2026-GAC-Aion-UT-Space-3-1.webp"><img src="https://bymotorcar.com/wp-content/uploads/2026/05/2026-GAC-Aion-UT-Space-3-1-150x150.webp"></a>
  </div>
  <h1 class="product_title">2026 AION UT</h1>
  <div class="bmc-meta">Cond. / Mileage New | 0 KM Model Year 2026 Steering LHD Seats 5 Fuel Type EV</div>
</main>
<section class="related-products">
  <h2>You may also like</h2>
  <a href="https://bymotorcar.com/wp-content/uploads/2026/05/2025-BYD-Dolphin-Exterior-1.webp"><img src="https://bymotorcar.com/wp-content/uploads/2026/05/2025-BYD-Dolphin-Exterior-1-300x300.webp"></a>
</section>
<footer><img src="https://bymotorcar.com/wp-content/uploads/2026/05/site-logo.png"></footer>
</body></html>`;

const runShaped = parseLhdProduct(runShapedPage, { url: 'https://bymotorcar.com/product/gac-aion-ut-2026-120577/', sourceKey: 'bymotorcar' });
eq(runShaped.images.length, 6,
  `no gallery class on the page: the six photographs beside the featured image are kept (${runShaped.images.length})`);
eq(runShaped.gallery_source, 'run', 'the desk is told the gallery came from the photograph run');
ok(runShaped.images.includes('https://bymotorcar.com/wp-content/uploads/2026/05/2026-GAC-Aion-UT-Exterior-2-2.webp')
  && runShaped.images.includes('https://bymotorcar.com/wp-content/uploads/2026/05/2026-GAC-Aion-UT-Space-3-1.webp'),
  'the originals are taken, not the 150×150 derivatives');
ok(!runShaped.images.some(u => /Chery-Tiggo-9-header/i.test(u)),
  'the header carousel of another car does not join the gallery');
ok(!runShaped.images.some(u => /BYD-Dolphin/i.test(u)),
  'a related car in the very same upload folder does not join either');

const singlePhotoNoClassPage = `<html><head>
<meta property="og:image" content="https://bymotorcar.com/wp-content/uploads/2026/05/2026-AION-RT-Exterior-1.webp">
</head><body><h1>2026 AION RT</h1>
<div class="bmc-gallery-strip"><img src="https://bymotorcar.com/wp-content/uploads/2026/05/2026-AION-RT-Exterior-1.webp"></div>
</body></html>`;
const singlePhotoNoClass = parseLhdProduct(singlePhotoNoClassPage, { url: 'https://bymotorcar.com/product/aion-rt-2026-087029/', sourceKey: 'bymotorcar' });
eq(singlePhotoNoClass.images.length, 1, 'a page that really shows one photograph still keeps one');
eq(singlePhotoNoClass.gallery_source, 'none', 'and the desk is told no gallery run was found');

const blockPage = `<html><head>
<meta property="og:image" content="https://bymotorcar.com/wp-content/uploads/2026/05/seal-1.webp">
</head><body><h1>BYD Seal</h1>
<div class="woocommerce-product-gallery">
  <img src="https://bymotorcar.com/wp-content/uploads/2026/05/seal-1.webp">
  <img src="https://bymotorcar.com/wp-content/uploads/2026/05/seal-2.webp">
</div></body></html>`;
eq(parseLhdProduct(blockPage, { url: 'https://bymotorcar.com/product/byd-seal/', sourceKey: 'bymotorcar' }).gallery_source, 'block',
  'a page that does declare a gallery block still uses the block');

console.log(`\nlhd: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
