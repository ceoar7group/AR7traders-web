// Smoke test for the SEO head manager (src/seo.js): per-page title/description/
// canonical, noindex on staff pages, BreadcrumbList and the Car/Offer JSON-LD
// that powers vehicle rich results. Also covers vehicle-specific metadata,
// missing-vehicle behaviour, FAQ scoping and sitemap consistency. Run:
//   npm run test:seo
import { JSDOM } from 'jsdom';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const dir = path.dirname(fileURLToPath(import.meta.url));

const dom = new JSDOM(
  '<!doctype html><html><head><title>old</title></head><body></body></html>',
  { url: 'https://ar7traders.com/' }
);
globalThis.window = dom.window;
globalThis.document = dom.window.document;

const { applySeo, brandSeo, carsLandingSeo, MACHINERY_SEO, MACHINERY_FAQS, PAGE_SEO, FAQ_ITEMS, FAQ_TOPICS } = await import('../src/seo.js');
const { NEWS, articleSlug, articleSeo } = await import('../src/news-data.js');

let failed = 0;
const ok = (cond, msg) => {
  if (!cond) { failed++; process.stderr.write('FAIL: ' + msg + '\n'); }
  else console.log('ok  :', msg);
};

const meta = (sel) => document.head.querySelector(sel)?.getAttribute('content');
const jsonld = (id) => {
  const el = document.getElementById(id);
  return el ? JSON.parse(el.textContent) : null;
};

// Read a JPEG's real pixel size from its SOF marker — used to prove that
// declared og:image:width/height always match the actual asset file.
const jpegSize = (buf) => {
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) { i++; continue; }
    const marker = buf[i + 1];
    if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2 || marker === 0xc3) {
      return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
    }
    if (marker === 0xda) break; // start of scan — no SOF found
    i += 2 + buf.readUInt16BE(i + 2);
  }
  return null;
};

// ---- home -----------------------------------------------------------------
applySeo('home', null);
ok(document.title.includes('Car Exporter from Japan & China'), 'home title is the Japan & China exporter headline');
ok(meta('meta[name="description"]')?.includes('Japanese auctions'), 'home description meta is set');
ok(!meta('meta[name="description"]')?.includes('35+'), 'home description no longer claims 35+ countries');
ok(document.head.querySelector('link[rel="canonical"]')?.href === 'https://ar7traders.com/', 'home canonical is the root URL');
ok(meta('meta[name="robots"]')?.startsWith('index,follow'), 'home is indexable');
let bc = jsonld('breadcrumb-jsonld');
ok(bc?.['@type'] === 'BreadcrumbList', 'BreadcrumbList is injected');
ok(bc?.itemListElement.length === 1 && bc.itemListElement[0].name === 'Home', 'home breadcrumb has just Home');
ok(jsonld('vehicle-jsonld') === null, 'no Car JSON-LD on the home page');
ok(jsonld('faq-jsonld') === null, 'no FAQPage JSON-LD on the home page');

// ---- inner page -----------------------------------------------------------
applySeo('contact', null);
ok(document.title.includes('Contact AR7 Traders'), 'contact title is per-page');
ok(document.head.querySelector('link[rel="canonical"]')?.href === 'https://ar7traders.com/contact', 'contact canonical is /contact');
bc = jsonld('breadcrumb-jsonld');
ok(bc?.itemListElement.length === 2 && bc.itemListElement[1].name === 'Contact', 'contact breadcrumb is Home → Contact');

// ---- reviews page has keyword-researched SEO metadata ---------------------
applySeo('reviews', null);
ok(document.title.includes('Customer Reviews & Buyer Stories') && document.title.includes('Japanese Car Exporter'),
  'reviews title carries researched Japanese car exporter keywords');
ok(meta('meta[name="description"]')?.includes('auction sheet translations') &&
   meta('meta[name="description"]')?.includes('RoRo & container shipping'),
  'reviews description highlights auction sheet translations and RoRo & container shipping');
ok(document.head.querySelector('link[rel="canonical"]')?.href === 'https://ar7traders.com/reviews', 'reviews canonical is /reviews');

// ---- shipping has its own metadata (was falling back to home) -------------
applySeo('shipping', null);
ok(PAGE_SEO.shipping, 'PAGE_SEO has a shipping entry');
ok(document.title === PAGE_SEO.shipping[0] && document.title.includes('Vehicle Shipping from Japan'),
  'shipping title is unique, not the homepage fallback');
ok(meta('meta[name="description"]') === PAGE_SEO.shipping[1], 'shipping description is its own');
ok(meta('meta[property="og:title"]') === PAGE_SEO.shipping[0] && meta('meta[name="twitter:title"]') === PAGE_SEO.shipping[0],
  'shipping OG/Twitter titles match the page title');
ok(document.head.querySelector('link[rel="canonical"]')?.href === 'https://ar7traders.com/shipping', 'shipping canonical is /shipping');

// ---- brand-filtered inventory metadata and breadcrumbs --------------------
const toyotaSeo = brandSeo('Toyota');
ok(toyotaSeo?.title.includes('Toyota Used & Luxury Cars for Export from Japan'),
  'brandSeo returns a Toyota-specific inventory title');
ok(toyotaSeo?.description.includes('FOB or CIF') && toyotaSeo.description.includes('RoRo and container') &&
   toyotaSeo.description.includes('auction-sourced vehicles'),
  'brandSeo explains Japan sourcing, quote/shipping options and source-appropriate condition information');
ok(brandSeo('not-a-known-make') === null, 'brandSeo ignores unknown make filters');
applySeo('inventory', null, null, { make: 'Toyota', vehicleCount: 12 });
const toyotaLanding = carsLandingSeo('Toyota', null, 12);
ok(toyotaLanding?.title.includes('Used Toyota Cars for Export from Japan'),
  'the Toyota landing page gets its own indexable title');
ok(toyotaLanding?.description.includes('12 vehicles in stock'),
  'the Toyota landing page description carries the live vehicle count');
ok(document.title === toyotaLanding.title, 'Toyota landing page uses the landing title');
ok(meta('meta[name="description"]') === toyotaLanding.description,
  'Toyota landing page uses the landing description');
// 2026-10-03: a brand-filtered view now canonicalises to the real landing path
// (/cars/toyota) instead of a query string — query-string canonicals are what
// kept these pages from ranking. The old ?make= expectations were replaced.
ok(document.head.querySelector('link[rel="canonical"]')?.href === 'https://ar7traders.com/cars/toyota',
  'Toyota inventory canonical is the /cars/toyota landing path');
ok(meta('meta[property="og:url"]') === 'https://ar7traders.com/cars/toyota',
  'Toyota inventory og:url matches the landing canonical');
bc = jsonld('breadcrumb-jsonld');
ok(bc?.itemListElement.length === 3 && bc.itemListElement.map(x => x.name).join(' → ') === 'Home → Inventory → Toyota',
  'Toyota inventory breadcrumb is Home → Inventory → Toyota');
ok(bc?.itemListElement[2]?.item === 'https://ar7traders.com/cars/toyota',
  'Toyota breadcrumb points to the canonical landing URL');
ok(jsonld('list-jsonld')?.['@type'] === 'ItemList' &&
   jsonld('list-jsonld').numberOfItems === 12,
  'Toyota landing page emits an ItemList with the stock count');
applySeo('inventory', null, null, { make: 'All' });
ok(document.head.querySelector('link[rel="canonical"]')?.href === 'https://ar7traders.com/inventory',
  'All inventory keeps the plain /inventory canonical');
ok(jsonld('list-jsonld') === null, 'ItemList is removed off the landing pages');

// ---- model landing pages (/cars/toyota/land-cruiser) -----------------------
applySeo('inventory', null, null, { make: 'Toyota', model: 'land cruiser', vehicleCount: 4 });
const modelLanding = carsLandingSeo('Toyota', 'land cruiser', 4);
ok(document.title === modelLanding.title && modelLanding.title.includes('Toyota Land Cruiser for Sale'),
  'model landing page titles name make and model');
ok(document.head.querySelector('link[rel="canonical"]')?.href === 'https://ar7traders.com/cars/toyota/land-cruiser',
  'model landing canonical uses the slugged path');
ok(jsonld('breadcrumb-jsonld')?.itemListElement[2]?.name === 'Toyota Land Cruiser',
  'model landing breadcrumb names the model');

// ---- machinery type pages (/machinery/excavators) --------------------------
applySeo('machinery', null, null, { machineType: 'excavators' });
ok(document.title === MACHINERY_SEO.excavators[0],
  '/machinery/excavators uses the excavator title');
ok(meta('meta[name="description"]') === MACHINERY_SEO.excavators[1],
  '/machinery/excavators uses the excavator description');
ok(document.head.querySelector('link[rel="canonical"]')?.href === 'https://ar7traders.com/machinery/excavators',
  '/machinery/excavators canonical is the type path');
ok(jsonld('breadcrumb-jsonld')?.itemListElement.map(x => x.name).join(' → ') === 'Home → Machinery → excavators',
  'machinery type breadcrumb is Home → Machinery → type');

// FAQ markup on the type page: the page renders these questions, the schema
// describes them — and it is the TYPE's own questions, not the site /faq set.
{
  const mFaq = jsonld('machinery-faq-jsonld');
  ok(mFaq?.['@type'] === 'FAQPage' && mFaq.mainEntity.length === MACHINERY_FAQS.excavators.length,
    '/machinery/excavators carries its own FAQPage markup');
  ok(mFaq.mainEntity[0].name === MACHINERY_FAQS.excavators[0][0],
    'the type page FAQ is the excavator question set');
  ok(mFaq.mainEntity.every(q => Object.keys(q).length === 3 && Object.keys(q.acceptedAnswer).length === 2),
    'machinery FAQ JSON-LD carries only Question/Answer pairs');
  ok(mFaq.mainEntity[0].name !== FAQ_ITEMS[0][0], 'it is not the /faq page content riding along');
}

applySeo('machinery', null, null, {});
ok(document.head.querySelector('link[rel="canonical"]')?.href === 'https://ar7traders.com/machinery',
  'the machinery hub keeps its own canonical');
{
  const mFaq = jsonld('machinery-faq-jsonld');
  ok(mFaq?.['@type'] === 'FAQPage' && mFaq.mainEntity.length === MACHINERY_FAQS.all.length,
    'the machinery hub carries the general FAQ markup');
}
for (const key of ['excavators', 'loaders', 'trucks', 'cranes']) {
  ok(Array.isArray(MACHINERY_FAQS[key]) && MACHINERY_FAQS[key].length >= 3
      && MACHINERY_FAQS[key].every(([q, a]) => q && a),
    `the ${key} FAQ set is complete (${(MACHINERY_FAQS[key] || []).length} questions)`);
}
const discountedMachine = {
  ref: 'MACH-SEO-1', name: 'PC210', type: 'Excavators', year: 2024,
  brand: 'Komatsu', summary: 'Tracked excavator', hours: 1200, price: 100000, images: []
};
applySeo('machinery', null, null, {
  machine: discountedMachine, machineOfferPercent: 10, machineOfferUntil: '2026-12-31'
});
const machineOffer = jsonld('machine-jsonld')?.offers;
ok(machineOffer?.price === '90000' && machineOffer.priceCurrency === 'USD',
  'machine structured price uses the same per-stock discount as the public page');
ok(machineOffer?.priceValidUntil === '2026-12-31',
  'machine structured offer expires on its per-stock end date');

// External machinery photos must not be prefixed with the site origin.
// 2026-11-26: og:image is now the generated machinery card (/api/og/m/<ref>) —
// a hot-linked supplier photo is the kind of URL a messenger refuses, and it
// never said what the machine was. External absolute URLs still have to stay
// untouched everywhere a real photo is used, which is what the JSON-LD below
// keeps proving.
applySeo('machinery', null, null, { machine: { ...discountedMachine, images: ['https://cdn.example.com/machine.jpg', '/assets/ar7-mark.png'] } });
ok(meta('meta[property="og:image"]') === 'https://ar7traders.com/api/og/m/MACH-SEO-1',
  'machine og:image is that machine\'s share card');
ok(meta('meta[property="og:image:width"]') === '1200' && meta('meta[property="og:image:height"]') === '630' &&
  meta('meta[property="og:image:type"]') === 'image/jpeg',
  'the machinery card declares its real size and encoding');
ok(JSON.stringify(jsonld('machine-jsonld')?.image) === JSON.stringify(['https://cdn.example.com/machine.jpg', 'https://ar7traders.com/assets/ar7-mark.png']),
  'machine structured images use absolute URLs without duplicating the origin');
applySeo('machinery', null, null, { machine: { ...discountedMachine, ref: '' }, machineRef: '' });
ok(meta('meta[property="og:image"]') !== 'https://ar7traders.com/api/og/m/',
  'a machine without a reference never produces an empty card URL');


// ---- FAQ markup is scoped to /faq -----------------------------------------
applySeo('faq', null);
let faq = jsonld('faq-jsonld');
ok(faq?.['@type'] === 'FAQPage', 'FAQPage JSON-LD is injected on /faq');
ok(FAQ_ITEMS.length === 14 && FAQ_ITEMS.every(x => x.length === 3 && FAQ_TOPICS.includes(x[2])),
  'FAQ_ITEMS has 14 entries, each with a valid topic in FAQ_TOPICS');
ok(Array.isArray(faq?.mainEntity) && faq.mainEntity.length === FAQ_ITEMS.length, 'FAQ markup covers the rendered questions');
ok(faq.mainEntity.every(q => Object.keys(q).length === 3 && Object.keys(q.acceptedAnswer).length === 2 && !('topic' in q)),
  'FAQPage JSON-LD destructures only [q, a] and never leaks the topic tuple element');
applySeo('contact', null);
ok(jsonld('faq-jsonld') === null, 'FAQPage JSON-LD is removed when leaving /faq');
ok(jsonld('machinery-faq-jsonld') === null, 'machinery FAQ markup does not ride along to other routes');

// ---- per-guide SEO at /news/<slug> and noindex on unknown slugs -----------
for (const a of NEWS) {
  const slug = articleSlug(a);
  applySeo('news', slug);
  // 2026-11-07: the brand suffix is conditional (dropped past 60 chars so
  // Google shows the full title) — src/news-data.js articleSeo.
  const expectedTitle = `${a.title} | AR7 Traders`.length > 60 ? a.title : `${a.title} | AR7 Traders`;
  ok(document.title === expectedTitle, `/news/${slug} gets its own title`);
  ok(meta('meta[name="description"]') === a.ex, `/news/${slug} gets its own description`);
  ok(document.head.querySelector('link[rel="canonical"]')?.href === `https://ar7traders.com/news/${slug}`,
    `/news/${slug} canonical points at the guide URL`);
  ok(meta('meta[property="og:image"]') === 'https://ar7traders.com' + a.img,
    `/news/${slug} og:image uses the guide image`);
  ok(meta('meta[name="robots"]')?.startsWith('index,follow'), `/news/${slug} is indexable`);
  bc = jsonld('breadcrumb-jsonld');
  ok(bc?.itemListElement.length === 3 && bc.itemListElement[2].name === a.title,
    `/news/${slug} breadcrumb is Home → News & Guides → ${a.title}`);
  const articleData = jsonld('article-jsonld');
  ok(meta('meta[property="og:type"]') === 'article', 'guide uses article OG type');
  const articleMetadata = articleSeo(a);
  ok(articleData?.['@type'] === 'Article', `/news/${slug} injects Article JSON-LD`);
  ok(articleData?.headline === a.title && articleData.description === articleMetadata.description,
    `/news/${slug} Article JSON-LD matches the guide headline and SEO description`);
  ok(articleData?.url === 'https://ar7traders.com' + articleMetadata.canonicalPath &&
     articleData?.image === 'https://ar7traders.com' + a.img,
    `/news/${slug} Article JSON-LD uses its canonical URL and guide image`);
  ok(articleData?.publisher?.['@type'] === 'Organization' && articleData.publisher.name === 'AR7 Traders' &&
     articleData.publisher.url === 'https://ar7traders.com/' &&
     articleData.publisher.logo?.['@type'] === 'ImageObject' &&
     articleData.publisher.logo.url === 'https://ar7traders.com/assets/ar7-logo.png',
    `/news/${slug} Article JSON-LD has the AR7 Traders publisher and logo`);
  ok(articleData?.author?.name === 'AR7 Traders' && articleData.articleSection === a.cat,
    `/news/${slug} Article JSON-LD includes the organization author and section`);
}
applySeo('news', null);
ok(jsonld('article-jsonld') === null, 'Article JSON-LD is removed when leaving a guide for /news');
applySeo('news', 'unknown-guide-slug');
ok(jsonld('article-jsonld') === null, 'unknown /news/<slug> does not keep or emit Article JSON-LD');
ok(meta('meta[name="robots"]') === 'noindex,nofollow', 'unknown /news/<slug> is noindex,nofollow');
ok(document.head.querySelector('link[rel="canonical"]')?.href === 'https://ar7traders.com/news',
  'unknown /news/<slug> canonical falls back to /news');

// ---- vehicle detail page with car data ------------------------------------
const car43 = {
  id: 43, make: 'Toyota', model: 'Harrier S', year: 2023,
  km: '24,204', fuel: 'Petrol', tr: 'AT', eng: '2,000cc', seats: 5,
  price: '$21,000', image: '/assets/inventory/700071023230260801001.webp'
};
applySeo('inventory', '43', car43);
ok(document.title.includes('2023 Toyota Harrier S'), 'vehicle title names the car');
ok(!document.title.includes('Japanese Cars for Export'), 'vehicle title is not the listing-level default');
ok(document.title.includes('Japan export'), 'vehicle title describes the export offer');
ok(document.title.endsWith('AR7 Traders'), 'vehicle title ends with the brand');
ok(meta('meta[name="description"]')?.includes('24,204 km'), 'vehicle description includes mileage');
ok(meta('meta[name="description"]')?.includes('$21,000'), 'vehicle description includes the published price');
ok(meta('meta[property="og:title"]') === document.title && meta('meta[property="og:description"]') === meta('meta[name="description"]'),
  'vehicle OG tags match the page title/description');
ok(meta('meta[name="twitter:title"]') === document.title, 'vehicle Twitter title matches');
ok(meta('meta[property="og:type"]') === 'website', 'vehicle pages reset the article OG type');
ok(document.head.querySelector('link[rel="canonical"]')?.href === 'https://ar7traders.com/inventory/43', 'vehicle canonical includes the stock ref');
const v = jsonld('vehicle-jsonld');
ok(v?.['@type'] === 'Car', 'Car JSON-LD is injected on the detail page');
ok(v?.name === '2023 Toyota Harrier S', 'Car name is year + make + model');
ok(v?.brand?.name === 'Toyota' && v?.model === 'Harrier S', 'Car carries brand and model');
ok(v?.vehicleTransmission === 'Automatic transmission', 'AT maps to schema transmission');
ok(v?.fuelType === 'Gasoline', 'Petrol maps to Gasoline');
ok(v?.mileageFromOdometer?.value === 24204 && v.mileageFromOdometer.unitCode === 'KMT', 'odometer is numeric km');
ok(v?.vehicleEngine?.engineDisplacement?.value === 2000, 'engine displacement is parsed from "2,000cc"');
ok(v?.offers?.price === '21000' && v.offers.priceCurrency === 'USD', 'offer price is numeric USD for a $ string');
ok(v?.offers?.availability === 'https://schema.org/InStock', 'in-stock status maps to InStock');
ok(v?.offers?.url === 'https://ar7traders.com/inventory/43', 'offer points at the vehicle URL');
applySeo('inventory', '43', car43, {vehicleOfferPercent: 20, vehicleOfferUntil: '2026-12-31'});
const discountedVehicle = jsonld('vehicle-jsonld');
ok(discountedVehicle?.offers?.price === '16800' && discountedVehicle.offers.priceCurrency === 'USD',
  'vehicle structured price uses the same rounded per-stock discount as its public card');
ok(discountedVehicle?.offers?.priceValidUntil === '2026-12-31',
  'vehicle structured offer expires on the published per-stock end date');
applySeo('inventory', '43', car43);
ok(jsonld('vehicle-jsonld')?.offers?.price === '21000', 'removing a stock discount restores the vehicle list price in JSON-LD');
ok(v?.image === 'https://ar7traders.com/assets/inventory/700071023230260801001.webp', 'image is made absolute');
bc = jsonld('breadcrumb-jsonld');
ok(bc?.itemListElement.length === 3 && bc.itemListElement.map(x => x.name).join(' → ') ===
   'Home → Inventory → 2023 Toyota Harrier S', 'vehicle breadcrumb includes Home → Inventory → the car name');
const rollsRoyceGhost = {
  make: 'Rolls-Royce', model: 'Ghost', year: 2023,
  image: '/assets/lux/rolls-royce-ghost.webp', status: 'In Stock'
};
applySeo('inventory', 'AR7-26001', rollsRoyceGhost);
bc = jsonld('breadcrumb-jsonld');
ok(bc?.itemListElement.length === 3 && bc.itemListElement.map(x => x.name).join(' → ') ===
   'Home → Inventory → 2023 Rolls-Royce Ghost',
  'vehicle detail breadcrumb is Home → Inventory → 2023 Rolls-Royce Ghost');
ok(bc?.itemListElement[1]?.item === 'https://ar7traders.com/inventory' &&
   bc.itemListElement[2]?.item === 'https://ar7traders.com/inventory/AR7-26001',
  'vehicle breadcrumb parent and detail URLs are canonical');

// ---- async arrival: the same route re-applies once the car data lands -----
applySeo('inventory', '43');           // before the data arrives: listing-level SEO
ok(document.title.includes('Japanese Cars for Export'), 'loading vehicle keeps honest listing metadata');
ok(jsonld('vehicle-jsonld') === null, 'no Car JSON-LD before the vehicle data arrives');
applySeo('inventory', '43', car43);    // data lands
ok(document.title.includes('2023 Toyota Harrier S'), 'late vehicle data updates the title');
ok(jsonld('vehicle-jsonld')?.name === '2023 Toyota Harrier S', 'late vehicle data injects the Car JSON-LD');

// ---- statuses, currencies, missing fields ---------------------------------
{
  applySeo('inventory', '43', { ...car43, status: 'Sold' });
  ok(jsonld('vehicle-jsonld')?.offers?.availability === 'https://schema.org/SoldOut', 'sold status maps to SoldOut');
  applySeo('inventory', '43', { ...car43, status: 'Auction' });
  let av = jsonld('vehicle-jsonld');
  ok(av?.offers && !('availability' in av.offers), 'auction status keeps the offer but omits availability');
  applySeo('inventory', '43', { ...car43, status: 'Reserved' });
  ok(jsonld('vehicle-jsonld')?.offers?.availability === 'https://schema.org/InStock', 'reserved status maps to InStock');
  applySeo('inventory', '43', { ...car43, price: '\u00a52,980,000' });
  let jp = jsonld('vehicle-jsonld');
  ok(jp?.offers?.price === '2980000' && jp.offers.priceCurrency === 'JPY', '\u00a5 price keeps JPY currency');
}
// Missing / zero / non-numeric prices → no offer (never a false price).
for (const price of [null, '', 0, 'POA', 'Price on request', 'Call 24/7', '$10,000–$15,000']) {
  applySeo('inventory', '43', { ...car43, price });
  const o = jsonld('vehicle-jsonld');
  ok(o && !('offers' in o), `price ${JSON.stringify(price)} omits the offer instead of publishing a false one`);
}
// Missing image → the image key is omitted entirely (never BASE + undefined).
applySeo('inventory', '43', { ...car43, image: null });
const noImg = jsonld('vehicle-jsonld');
ok(noImg && !('image' in noImg), 'missing image omits the image field (no /undefined URL)');
ok(!JSON.stringify(noImg).includes('undefined'), 'no "undefined" leaks anywhere in the vehicle JSON-LD');
// Demo record with formatted units but no price.
applySeo('inventory', 'demo-1', { make: 'Nissan', model: 'Note', year: 2018, km: '138,000', eng: '1,200cc' });
const demo = jsonld('vehicle-jsonld');
ok(demo?.mileageFromOdometer?.value === 138000 && demo.vehicleEngine?.engineDisplacement?.value === 1200,
  'formatted units (138,000 km / 1,200cc) still parse');
ok(!('offers' in demo), 'demo record without a price publishes no offer');

// ---- confirmed-missing vehicle: honest metadata, noindex -------------------
applySeo('inventory', 'gone-ref', null, { vehicleMissing: true });
ok(document.title.includes('no longer listed'), 'missing vehicle gets an honest title');
ok(meta('meta[name="robots"]') === 'noindex,nofollow', 'missing vehicle is noindex');
ok(jsonld('vehicle-jsonld') === null, 'missing vehicle publishes no Car JSON-LD');
applySeo('inventory', 'gone-ref', null); // still loading (not confirmed missing)
ok(meta('meta[name="robots"]')?.startsWith('index,follow'), 'a vehicle that is merely loading stays indexable');

// ---- a machine that is no longer listed -----------------------------------
// Unpublishing a machine must take it out of the index, the same way a
// delisted car does. Before this the URL fell through to the type catalogue's
// title and stayed indexable, so a removed machine kept its search result
// while showing the visitor "That machine is not on the site any more".
applySeo('machinery', null, null, { machineType: 'Excavators', machineRef: 'AR7-GONE-001', machine: null });
ok(document.title.includes('no longer listed'), 'a machine that is not listed gets an honest title');
ok(meta('meta[name="robots"]') === 'noindex,nofollow', 'a machine that is not listed is noindex');
ok(document.head.querySelector('link[rel="canonical"]')?.href === 'https://ar7traders.com/machinery',
  'its canonical points at the catalogue, not at a page for a machine that is gone');
ok(jsonld('machinery-faq-jsonld') === null, 'the "no longer listed" state carries no FAQ markup');
applySeo('machinery', null, null, { machineType: 'Excavators', machineRef: 'AR7-MC-001', machine: null, machineOfferPercent: 0 });
ok(meta('meta[name="robots"]') === 'noindex,nofollow', 'a machine that is merely loading stays out of the index too');
// A machine that IS published keeps its own page and stays indexable.
applySeo('machinery', null, null, {
  machineType: 'Excavators', machineRef: 'AR7-MC-001',
  machine: { id: 'm1', ref: 'AR7-MC-001', type: 'Excavators', brand: 'Doosan', model: 'DX300LC-9C',
             year: 2019, hours: 6800, price: 62500, summary: '30-tonne class crawler excavator.',
             images: ['/assets/machinery/doosan-dx300lc-1.webp'], specs: [['Operating weight', '30,200 kg']],
             status: 'Available', origin: 'China', location: 'Hunan' }
});
ok(!/no longer listed/.test(document.title), 'a published machine keeps its own title');
ok(meta('meta[name="robots"]')?.startsWith('index,follow'), 'a published machine stays indexable');
ok(jsonld('machinery-faq-jsonld') === null, 'a single machine page carries no catalogue FAQ markup');

// ---- leaving the detail page removes the Car block ------------------------
applySeo('inventory', null);
ok(jsonld('vehicle-jsonld') === null, 'Car JSON-LD is removed when leaving the detail page');
bc = jsonld('breadcrumb-jsonld');
ok(bc?.itemListElement[1]?.name === 'Vehicle Inventory', 'inventory breadcrumb uses the page label');

// ---- staff pages stay noindex ---------------------------------------------
for (const page of ['crm', 'account', 'portal', 'studio']) {
  applySeo(page, null);
  ok(meta('meta[name="robots"]') === 'noindex,nofollow', `${page} is noindex,nofollow`);
  ok(jsonld('vehicle-jsonld') === null, `no stray Car JSON-LD on ${page}`);
}

// ---- sitemap consistency ----------------------------------------------------
{
  const xml = readFileSync(path.join(dir, '..', 'public', 'sitemap.xml'), 'utf8');
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
  // 2026-10-03: +4 machinery type pages (/machinery/<type>), then +12 machine
  // detail pages (/machinery/<type>/<REF>) — a unit nobody can find in a
  // search result is a unit nobody quotes.
  // 2026-10-08: +6 market pages (/destinations/<market>) — one indexable URL
  // per market we ship to, because "import a used car from japan to kenya" has
  // to be answerable by a page of its own. The count stays hard-coded on
  // purpose: every URL added to the sitemap should make someone update it.
  // 2026-10-09: Australia, USA and two document/quotation guides.
  // 2026-11-03: /japan-stock retired (merged into /inventory) — 47 → 46.
  // 2026-11-07: /privacy, /cookies and /terms — the footer's legal links now
  // reach real pages instead of /faq — 46 → 49.
  // 2026-11-08: market expansion (owner direction) — 19 new destination
  // guides (East/Southern Africa, Caribbean, Pacific, South Asia, Gulf,
  // RHD Europe, Mongolia) — 49 → 68.
  // 2026-12-12: /japan-cars (the Japan car desk's own public page) — 68 → 69.
  // 2026-12-12: /left-hand-drive (the China cars catalogue) was never in the
  // sitemap at all — 69 → 70. It is one URL: an open car is a ?ref= on it.
  ok(locs.length === 70, `sitemap lists 70 URLs (found ${locs.length})`);
  ok(locs.includes('https://ar7traders.com/japan-cars'), 'the Japan cars page is in the sitemap');
  ok(locs.filter(u => u === 'https://ar7traders.com/japan-cars').length === 1,
    'and it is listed exactly once');
  {
    const { DEST, destinationHref } = await import('../src/destinations.js');
    for (const d of DEST) {
      const u = 'https://ar7traders.com' + destinationHref(d[0]);
      ok(locs.includes(u), `sitemap includes the market page ${destinationHref(d[0])}`);
      ok(locs.filter(x => x === u).length === 1, `and lists ${destinationHref(d[0])} exactly once — one canonical per market`);
    }
    ok(new Set(locs).size === locs.length, `no URL appears twice in the sitemap (${locs.length} entries, ${new Set(locs).size} unique)`);
  }
  {
    const { MACHINES, machineHref } = await import('../src/machinery-data.js');
    for (const m of MACHINES) {
      ok(locs.includes('https://ar7traders.com' + machineHref(m)), `sitemap includes ${machineHref(m)}`);
    }
  }
  ok(locs.includes('https://ar7traders.com/shipping'), 'sitemap includes /shipping');
  for (const a of NEWS) {
    const u = `https://ar7traders.com/news/${articleSlug(a)}`;
    ok(locs.includes(u), `sitemap includes guide URL ${u}`);
  }
  for (const staff of ['/crm', '/account', '/portal', '/studio']) {
    ok(!locs.some(l => l.includes(staff)), `sitemap has no staff route ${staff}`);
  }
  const { PAGES } = await import('../src/routing.js');
  // /left-hand-drive is spelled the way a buyer says it, but its page id is
  // 'lhd'; map the path back to the id before asking PAGES about it.
  const PATH_TO_PAGE = { 'left-hand-drive': 'lhd' };
  for (const l of locs) {
    const segment = new URL(l).pathname.replace(/^\//, '').split('/')[0] || 'home';
    const p = PATH_TO_PAGE[segment] || segment;
    ok(PAGES.has(p), `sitemap path /${segment} is a real route`);
  }
  // Every indexable public page in PAGE_SEO that the sitemap can represent is
  // present (vehicle detail URLs are dynamic and intentionally excluded).
  const sitemapPages = locs.map(l => new URL(l).pathname.replace(/^\//, '').split('/')[0] || 'home');
  for (const p of ['home', 'inventory', 'auction', 'services', 'brands', 'destinations', 'tools',
    'world', 'howbuy', 'news', 'about', 'reviews', 'faq', 'contact', 'shipping']) {
    ok(sitemapPages.includes(p), `sitemap covers /${p === 'home' ? p : p}`);
  }
}

// ---- per-page Open Graph images ---------------------------------------------
{
  // Route → mapped asset for all 16 public PAGE_SEO routes. Keep in sync with
  // PAGE_OG in src/seo.js — this deliberately re-states the map so an
  // accidental re-grouping has to be a conscious, reviewed change.
  const EXPECTED = {
    home: '/assets/used-japanese-cars-auction-export-toyota-3.jpg',
    inventory: '/assets/og/inventory.jpg', brands: '/assets/og/inventory.jpg',
    auction: '/assets/og/auction.jpg', services: '/assets/og/auction.jpg', howbuy: '/assets/og/auction.jpg',
    shipping: '/assets/og/shipping.jpg', destinations: '/assets/og/shipping.jpg', world: '/assets/og/shipping.jpg',
    faq: '/assets/og/help.jpg', news: '/assets/og/help.jpg', reviews: '/assets/og/help.jpg',
    contact: '/assets/og/help.jpg', about: '/assets/og/help.jpg', tools: '/assets/og/help.jpg',
    // 2026-12-15: both catalogue landings share the inventory card rather than
    // falling back to the home page's photo.
    lhd: '/assets/og/inventory.jpg', 'japan-cars': '/assets/og/inventory.jpg'
  };
  ok(Object.keys(EXPECTED).length === 17, 'the OG map covers all 17 public routes');
  ok(Object.keys(EXPECTED).every(p => PAGE_SEO[p]), 'every OG-mapped route has PAGE_SEO metadata');
  for (const [page, asset] of Object.entries(EXPECTED)) {
    applySeo(page, null);
    const img = meta('meta[property="og:image"]');
    ok(img === 'https://ar7traders.com' + asset, `${page} og:image is its mapped absolute asset`);
    ok(meta('meta[name="twitter:image"]') === img, `${page} twitter:image is synced with og:image`);
    const w = Number(meta('meta[property="og:image:width"]'));
    const h = Number(meta('meta[property="og:image:height"]'));
    const actual = jpegSize(readFileSync(path.join(dir, '..', 'public', asset.slice(1))));
    ok(!!actual && w === actual.width && h === actual.height,
      `${page} declared og:image dimensions (${w}x${h}) match the actual asset file`);
    ok((meta('meta[property="og:image:alt"]') || '').length > 10, `${page} og:image:alt describes the image`);
  }
  // Staff routes are noindex but must still get a sane default, never a
  // stale image from a previously visited route.
  applySeo('crm', null);
  ok(meta('meta[property="og:image"]') === 'https://ar7traders.com/assets/used-japanese-cars-auction-export-toyota-3.jpg',
    'staff route falls back to the default image');
}

// ---- vehicle pages: og:image = the generated 1200×630 share card -----------
// 2026-11-26: a shared car link is forwarded between buyers; the raw listing
// photo arrived with no name, no price and a different shape for every car.
// /api/og/<ref> now draws that photo with the vehicle's own name, specs and
// price at a fixed size. The crawler rewrite (api/site-content.js) publishes
// the identical URL — see sitemap-vehicles.test.mjs for the server half.
{
  const card = 'https://ar7traders.com/api/og/43';
  applySeo('inventory', '43', car43);
  ok(meta('meta[property="og:image"]') === card,
    'vehicle og:image is that vehicle\'s share card, keyed by the ref in the URL');
  ok(meta('meta[name="twitter:image"]') === card,
    'vehicle twitter:image is synced with the share card');
  ok(meta('meta[property="og:image:width"]') === '1200' &&
    meta('meta[property="og:image:height"]') === '630',
    'the card publishes the dimensions it is actually rendered at');
  ok(meta('meta[property="og:image:type"]') === 'image/jpeg',
    'the card declares its real encoding');
  ok(meta('meta[property="og:image:alt"]') === '2023 Toyota Harrier S at AR7 Traders',
    'vehicle og:image:alt names the car');
  // Leaving the detail page restores the page image and its real dimensions.
  applySeo('shipping', null);
  ok(meta('meta[property="og:image"]') === 'https://ar7traders.com/assets/og/shipping.jpg' &&
    meta('meta[property="og:image:width"]') === '1200' &&
    meta('meta[property="og:image:height"]') === '630',
    'navigating away restores the page image and its real dimensions');
  ok(!meta('meta[property="og:image:type"]'),
    'and drops the card\'s image type rather than leaving it stale');
  // A vehicle with no photo still gets a card: the renderer falls back to the
  // brand backdrop on the server instead of the page losing its preview.
  applySeo('inventory', '43', { ...car43, image: null });
  ok(meta('meta[property="og:image"]') === card && meta('meta[property="og:image:width"]') === '1200',
    'a vehicle without a photo still shares its own card');
  // Still loading (or confirmed missing): the default image until a car lands.
  applySeo('inventory', '43');
  ok(meta('meta[property="og:image"]') === 'https://ar7traders.com/assets/used-japanese-cars-auction-export-toyota-3.jpg' &&
    meta('meta[property="og:image:width"]') === '1240',
    'a vehicle page still loading uses the default image until the car arrives');
}

// ---- static shell: homepage business graph only, no sitewide FAQ ----------
{
  const html = readFileSync(path.join(dir, '..', 'index.html'), 'utf8');
  const m = html.match(/<script type="application\/ld\+json" id="business-jsonld">([\s\S]*?)<\/script>/);
  ok(!!m, 'static business JSON-LD is present and addressable');
  const graph = JSON.parse(m[1])['@graph'].map(n => n['@type']);
  ok(graph.includes('AutoDealer') && graph.includes('WebSite'), 'static graph keeps AutoDealer + WebSite');
  ok(m[1].includes('"SearchAction"') && m[1].includes('/inventory?q={search_term_string}'),
    'the static shell WebSite node carries the same SearchAction crawlers read without JS');
  ok(!graph.includes('FAQPage'), 'static graph no longer ships FAQPage on every route');
  ok(!html.includes('35+ countries'), 'static shell no longer claims 35+ countries');
  // The static shell keeps the default og:image and declares its true size.
  const shellImg = html.match(/property="og:image" content="([^"]+)"/);
  ok(shellImg?.[1] === 'https://ar7traders.com/assets/used-japanese-cars-auction-export-toyota-3.jpg',
    'static shell keeps the default og:image');
  const shellW = html.match(/property="og:image:width" content="(\d+)"/);
  const shellH = html.match(/property="og:image:height" content="(\d+)"/);
  const shellActual = jpegSize(readFileSync(path.join(dir, '..', 'public', 'assets',
    'used-japanese-cars-auction-export-toyota-3.jpg')));
  ok(!!shellActual && Number(shellW?.[1]) === shellActual.width && Number(shellH?.[1]) === shellActual.height,
    `static shell og:image dimensions (${shellW?.[1]}x${shellH?.[1]}) match the actual asset file`);
}

// ---- hreflang / URL-addressable languages (2026-11 international SEO) ------
// Every indexable page publishes the same 16-link cluster (15 languages +
// x-default) built from its clean canonical; non-English renders are
// self-canonical at their ?lang= variant. Noindex pages carry none.
{
  const alts = () => [...document.head.querySelectorAll('link[rel="alternate"][hreflang]')]
    .map(el => [el.getAttribute('hreflang'), el.href]);
  const altFor = (code) => alts().find(([c]) => c === code)?.[1];
  const canonical = () => document.head.querySelector('link[rel="canonical"]')?.href;

  applySeo('contact', null);
  ok(alts().length === 16, 'contact publishes 15 language alternates + x-default');
  ok(altFor('en') === 'https://ar7traders.com/contact', 'the English alternate is the clean URL');
  ok(altFor('ur') === 'https://ar7traders.com/contact?lang=ur', 'the Urdu alternate is the ?lang=ur variant');
  ok(altFor('x-default') === 'https://ar7traders.com/contact', 'x-default is the clean English URL');
  ok(meta('meta[property="og:locale"]') === 'en', 'og:locale names the rendered language');

  // The provider stamps <html data-lang>; applySeo reads it.
  document.documentElement.setAttribute('data-lang', 'ur');
  applySeo('contact', null);
  ok(canonical() === 'https://ar7traders.com/contact?lang=ur',
    'an Urdu render is self-canonical at its ?lang=ur variant, never an alternate of English');
  ok(meta('meta[property="og:url"]') === 'https://ar7traders.com/contact?lang=ur', 'og:url follows the language canonical');
  ok(meta('meta[property="og:locale"]') === 'ur', 'og:locale follows the rendered language');
  ok(alts().length === 16 && altFor('ur') === 'https://ar7traders.com/contact?lang=ur' &&
     altFor('x-default') === 'https://ar7traders.com/contact',
    'the Urdu variant publishes the SAME cluster — bidirectional confirmation holds');

  // Landing paths keep their path canonical and gain the language variant.
  applySeo('inventory', null, null, { make: 'Toyota', vehicleCount: 12 });
  ok(canonical() === 'https://ar7traders.com/cars/toyota?lang=ur',
    'a brand landing in Urdu canonicalises to /cars/toyota?lang=ur');
  ok(altFor('sw') === 'https://ar7traders.com/cars/toyota?lang=sw', 'landing alternates are built from the landing path');

  // Staff pages: noindex, clean canonical, no cluster — nothing to rank.
  applySeo('crm', null);
  ok(meta('meta[name="robots"]')?.startsWith('noindex'), 'crm stays noindex with a language stamped');
  ok(alts().length === 0, 'noindex pages publish no hreflang cluster');
  ok(canonical() === 'https://ar7traders.com/crm', 'noindex pages keep the clean URL — no ?lang= canonical');

  // A missing vehicle is noindex: no cluster either.
  applySeo('inventory', '999999', null, { vehicleMissing: true });
  ok(alts().length === 0, 'a missing vehicle page publishes no hreflang cluster');

  // An unsupported stamp falls back to English cleanly.
  document.documentElement.setAttribute('data-lang', 'xx');
  applySeo('contact', null);
  ok(canonical() === 'https://ar7traders.com/contact', 'an unknown language stamp falls back to the clean canonical');

  document.documentElement.setAttribute('data-lang', 'en');
  applySeo('contact', null);
  ok(canonical() === 'https://ar7traders.com/contact' && meta('meta[property="og:locale"]') === 'en',
    'switching back to English restores the clean canonical');
}

// ---- localized titles & descriptions (2026-11-12, R38) ----------------------
// The ?lang= variants used to repeat the English snippet on Google's results
// page. Static public routes now serve hand-written translations from
// src/seo-i18n.js; dynamic pages compose from live data and stay English.
{
  console.log('\n-- localized titles & descriptions --');
  const canonical = () => document.head.querySelector('link[rel="canonical"]')?.href;
  const { PAGE_SEO_I18N, DYN_SEO_I18N, localizedPageSeo } = await import('../src/seo-i18n.js');
  const LOCALIZED_PAGES = ['home', 'inventory', 'auction', 'services', 'brands',
    'destinations', 'tools', 'world', 'howbuy', 'news', 'about', 'reviews',
    'faq', 'contact', 'shipping', 'machinery',
    // 2026-12-15: the two catalogue landings shipped without a localized
    // snippet at all — /left-hand-drive had no PAGE_SEO entry either, so its
    // head carried the home page's copy in every language.
    'lhd', 'japan-cars'];
  const langs = Object.keys(PAGE_SEO_I18N);
  ok(langs.length === 14, `all 14 non-English languages carry SEO strings (found ${langs.length})`);
  let holes = 0, english = 0, overlong = 0;
  for (const l of langs) {
    for (const p of LOCALIZED_PAGES) {
      const e = PAGE_SEO_I18N[l][p];
      if (!Array.isArray(e) || e.length !== 2 || !e[0] || !e[1]) { holes++; continue; }
      if (e[0] === PAGE_SEO[p][0] || e[1] === PAGE_SEO[p][1]) english++;
      if (e[1].length > 200) overlong++;
    }
  }
  ok(holes === 0, `every language covers all ${LOCALIZED_PAGES.length} static public routes (${holes} hole(s))`);
  ok(english === 0, `no localized entry is still identical to English (${english} found)`);
  ok(overlong === 0, `descriptions stay within results-page length (${overlong} over 200 chars)`);
  // The brand name stays untranslated wherever the English title carries it
  // (the English 'reviews' title leads with the service, not the brand).
  ok(langs.every(l => LOCALIZED_PAGES.every(p =>
    !/AR7 Traders/.test(PAGE_SEO[p][0]) || /AR7 Traders/.test(PAGE_SEO_I18N[l][p][0]))),
    'the brand name stays untranslated in every title that names it in English');

  // The strings ride the lazy language chunk (first-load JS budget): until
  // the provider registers them, a non-English render serves English.
  const { registerSeoI18n, registerDynSeoI18n } = await import('../src/seo.js');
  document.documentElement.setAttribute('data-lang', 'de');
  applySeo('about', null);
  ok(document.title === PAGE_SEO.about[0],
    'before the lazy chunk registers, the English snippet serves (no half-loaded state)');

  // Rendering: German /about shows the German snippet…
  // Both maps ride the same lazy chunk in the app, so the test registers both —
  // the dynamic wrappers arrived 2026-12-16.
  registerSeoI18n(PAGE_SEO_I18N);
  registerDynSeoI18n(DYN_SEO_I18N);
  applySeo('about', null);
  ok(document.title === PAGE_SEO_I18N.de.about[0], 'German /about serves the German title');
  ok(meta('meta[name="description"]') === PAGE_SEO_I18N.de.about[1], '…and the German description');
  ok(meta('meta[property="og:title"]') === PAGE_SEO_I18N.de.about[0] &&
     meta('meta[name="twitter:title"]') === PAGE_SEO_I18N.de.about[0],
    'og:/twitter: titles follow the localized title');
  ok(canonical() === 'https://ar7traders.com/about?lang=de', 'the localized render keeps its ?lang= canonical');

  // …a dynamic page (brand landing) keeps its own facts but takes the wrapper
  // from the dictionary (2026-12-16): "Toyota — Export aus Japan".
  applySeo('inventory', null, null, { make: 'Toyota', vehicleCount: 12 });
  ok(/Toyota/.test(document.title) && /Export aus Japan/.test(document.title),
    `a German brand landing names the brand and reads German (${document.title})`);

  // …a noindex page never localizes (it is not in the index at all)…
  applySeo('crm', null);
  ok(document.title === PAGE_SEO.crm[0], 'noindex staff pages keep the English title');

  // 2026-12-15: the China catalogue used to publish the home page's head —
  // PAGE_SEO carried no 'lhd' entry, so /left-hand-drive competed with / for
  // the same queries and its ?lang= variants said nothing about China.
  ok(PAGE_SEO.lhd && PAGE_SEO.lhd[0] !== PAGE_SEO.home[0] && PAGE_SEO.lhd[1] !== PAGE_SEO.home[1],
    '/left-hand-drive has its own title and description, not the home page copy');
  ok(PAGE_SEO.lhd[0].length <= 65,
    `the LHD title fits a results page (${PAGE_SEO.lhd[0].length} chars)`);
  ok(PAGE_SEO.lhd[1].length <= 165,
    `the LHD description fits (${PAGE_SEO.lhd[1].length} chars)`);
  // ---- dynamic wrappers (2026-12-16) --------------------------------------
  // One car, a brand, a model and a model×market used to compose an English
  // head in every language. The wrapper is translated; the make, the model and
  // the facts are not.
  console.log('\n-- localized heads for the dynamic pages --');
  {
    const dynLangs = Object.keys(DYN_SEO_I18N);
    ok(dynLangs.length === 14, `all 14 languages carry the dynamic wrappers (found ${dynLangs.length})`);
    let holes = 0, broken = 0;
    for (const l of dynLangs) {
      for (const kind of ['veh', 'land', 'market']) {
        const pat = DYN_SEO_I18N[l][kind];
        if (!pat || !pat.title || !pat.desc) { holes++; continue; }
        const need = kind === 'veh' ? ['{name}', '{facts}'] : kind === 'land' ? ['{label}'] : ['{make}', '{model}', '{market}'];
        if (!need.every(t => pat.title.includes(t) || pat.desc.includes(t))) broken++;
      }
    }
    ok(holes === 0, `no language is missing a dynamic wrapper (${holes} hole(s))`);
    ok(broken === 0, `every wrapper keeps its placeholders (${broken} broken)`);

    registerDynSeoI18n(DYN_SEO_I18N);
    document.documentElement.setAttribute('data-lang', 'ru');
    applySeo('inventory', '43', car43);
    ok(document.title === '2023 Toyota Harrier S — экспорт из Японии | AR7 Traders',
      `a Russian car page gets a Russian title (${document.title})`);
    ok(/экспорт/.test(meta('meta[name="description"]')) && /24,204 km/.test(meta('meta[name="description"]')),
      '…whose description keeps the listing facts');
    ok(canonical() === 'https://ar7traders.com/inventory/43?lang=ru',
      '…and its own ?lang=ru canonical');

    applySeo('inventory', null, null, { make: 'Toyota', model: 'harrier', market: 'kenya', vehicleCount: 7 });
    ok(/Toyota Harrier/.test(document.title),
      `a model×market page still names the model (${document.title})`);

    // English is untouched: the same titles as before the change.
    document.documentElement.setAttribute('data-lang', 'en');
    applySeo('inventory', '43', car43);
    ok(document.title === '2023 Toyota Harrier S — Japan export | AR7 Traders',
      'English keeps the car title it always had');
    registerDynSeoI18n(null);
    document.documentElement.setAttribute('data-lang', 'de');
  }

  document.documentElement.setAttribute('data-lang', 'ru');
  applySeo('lhd', null);
  ok(document.title === PAGE_SEO_I18N.ru.lhd[0],
    'the China catalogue serves its Russian title on ?lang=ru');
  ok(meta('meta[name="description"]') === PAGE_SEO_I18N.ru.lhd[1],
    '…and its Russian description');
  ok(canonical() === 'https://ar7traders.com/left-hand-drive?lang=ru',
    `…as its own canonical (${canonical()})`);

  // …and English stays byte-for-byte what it always was.
  document.documentElement.setAttribute('data-lang', 'en');
  applySeo('home', null);
  ok(document.title === PAGE_SEO.home[0], 'the English title is unchanged');
  ok(localizedPageSeo('home', 'en') === null && localizedPageSeo('privacy', 'de') === null,
    'localizedPageSeo: English and un-localized routes fall back to PAGE_SEO');
}

// ---- AEO structured data (2026-11, R39) -----------------------------------
// /howbuy carries a HowTo built from the same eight i18n steps the page
// renders; the home page carries the Organization + WebSite identity graph.
// Both are scoped to their route and removed everywhere else.
{
  const { translate, LANGUAGES } = await import('../src/i18n.js');
  document.documentElement.setAttribute('data-lang', 'en');

  applySeo('howbuy', null);
  const howto = jsonld('howto-jsonld');
  ok(howto?.['@type'] === 'HowTo', '/howbuy carries HowTo JSON-LD');
  ok(howto?.step?.length === 8, 'the HowTo has exactly 8 steps');
  ok(howto?.step?.every((s, i) =>
      s['@type'] === 'HowToStep' && s.position === i + 1 &&
      s.name === translate('en', `hb.s${i + 1}t`) && s.text === translate('en', `hb.s${i + 1}p`)),
    'every step mirrors the visible hb.sNt/hb.sNp copy in order');
  ok(howto?.name === document.title && howto?.description === meta('meta[name="description"]'),
    'the HowTo name/description reuse the stamped head, never a second copy');
  ok(jsonld('org-jsonld') === null, 'the Organization graph does not ride along to /howbuy');

  applySeo('home', null);
  const graph = jsonld('org-jsonld')?.['@graph'];
  ok(Array.isArray(graph) && graph.length === 2, 'home carries an Organization + WebSite graph');
  const [org, site] = graph || [{}, {}];
  ok(org['@type'] === 'Organization' && org.name === 'AR7 Traders' &&
     org.url === 'https://ar7traders.com/' && org.logo === 'https://ar7traders.com/assets/ar7-mark-256.webp',
    'Organization identity: name, url and logo');
  ok(org.contactPoint?.email === 'ar7tradersinfo@gmail.com' &&
     org.contactPoint?.telephone === '+44 7347 132624',
    'Organization contact facts mirror llms.txt (no invented data)');
  ok(org.contactPoint?.availableLanguage?.length === LANGUAGES.length,
    'the contact point lists all supported languages');
  ok(site['@type'] === 'WebSite' && site.publisher?.['@id'] === org['@id'] &&
     site.inLanguage?.length === LANGUAGES.length,
    'WebSite links back to the Organization and declares all languages');
  ok(site.potentialAction?.['@type'] === 'SearchAction' &&
     site.potentialAction?.target?.urlTemplate === 'https://ar7traders.com/inventory?q={search_term_string}' &&
     site.potentialAction?.['query-input'] === 'required name=search_term_string',
    'WebSite advertises the /inventory?q= SearchAction (sitelinks search box)');
  ok(jsonld('howto-jsonld') === null, 'the HowTo is removed when leaving /howbuy');

  applySeo('contact', null);
  ok(jsonld('org-jsonld') === null && jsonld('howto-jsonld') === null,
    'neither AEO block rides along to other routes');
}

// ---- route-level Suspense fallbacks hold the viewport (2026-11, CLS fix) ---
// Lazy page chunks used to swap in under a short fallback, shoving the footer
// down for a 0.35 layout shift on /howbuy. Every route-level fallback must
// carry .route-fallback, and the CSS must reserve viewport height for it.
{
  const mainSrc = readFileSync(path.join(dir, '../src/main.jsx'), 'utf8');
  const bad = [...mainSrc.matchAll(/fallback=\{<div className="empty-state(?! route-fallback)"/g)];
  ok(bad.length === 0, `route-level Suspense fallbacks all carry .route-fallback (${bad.length} missing)`);
  const css = readFileSync(path.join(dir, '../src/expanded.css'), 'utf8');
  ok(/\.route-fallback\{[^}]*min-height:calc\(100vh/.test(css),
    '.route-fallback reserves (at least) the viewport height');
}

// ---------------------------------------------------------------------------
// The whole-site sweep's findings, pinned (2026-12-18)
// ---------------------------------------------------------------------------
// A jsdom crawl of every page the site publishes (scripts/route-sweep.test.jsx)
// found three heads that described the wrong page. Each gets its test here.
console.log('\n-- one URL per page: the sweep’s findings --');
{
  const canonical = () => document.head.querySelector('link[rel="canonical"]')?.href;
  const robots = () => document.head.querySelector('meta[name="robots"]')?.getAttribute('content') || '';
  document.documentElement.setAttribute('data-lang', 'en');

  // 1. A car reached by its internal id must canonicalise to its public stock
  //    ref: the same car is reachable as /inventory/43 and
  //    /inventory/0710232A30260801W001, and both used to canonicalise to
  //    themselves — one car, two indexable URLs, half the ranking each.
  const withStockRef = { ...car43, stock_no: '0710232A30260801W001' };
  applySeo('inventory', '43', withStockRef);
  ok(canonical() === 'https://ar7traders.com/inventory/0710232A30260801W001',
    `a car opened by its internal id canonicalises to its stock ref (${canonical()})`);
  ok(jsonld('vehicle-jsonld')?.url === 'https://ar7traders.com/inventory/0710232A30260801W001',
    '…and the Car JSON-LD names that same URL');
  ok(jsonld('breadcrumb-jsonld')?.itemListElement?.[2]?.item === 'https://ar7traders.com/inventory/0710232A30260801W001',
    '…and so does the breadcrumb leaf');
  applySeo('inventory', '0710232A30260801W001', withStockRef);
  ok(canonical() === 'https://ar7traders.com/inventory/0710232A30260801W001',
    'the stock-ref URL is its own canonical');
  ok(document.title === '2023 Toyota Harrier S — Japan export | AR7 Traders',
    'and it is the same car page, not a second one');
  // A row with neither a stock ref nor an id must not publish "undefined".
  applySeo('inventory', 'AR7-26001', { make: 'Rolls-Royce', model: 'Ghost', year: 2023, image: '/assets/lux/rolls-royce-ghost.webp' });
  ok(canonical() === 'https://ar7traders.com/inventory/AR7-26001',
    'a row with no stock ref falls back to the ref it was opened on');

  // 2. `/cars/aston-martin` — a URL a car page links — used to render the whole
  //    inventory under the inventory title, because the head kept its own short
  //    brand list. There is one list now, and every make in stock has a landing.
  for (const make of ['Aston Martin', 'MINI', 'Volkswagen', 'Ford', 'Chevrolet', 'Hyundai', 'Kia', 'Volvo', 'Jeep']) {
    const seo = brandSeo(make);
    ok(!!seo && seo.make === make, `${make} has a brand landing of its own`);
  }
  ok(brandSeo('Notabrand') === null, 'an unknown make still gets no landing — nothing thin is invented');
  const aston = carsLandingSeo('Aston Martin', null, 1);
  ok(!!aston && /Aston Martin/.test(aston.title) && aston.canonicalPath === '/cars/aston-martin',
    `the Aston Martin landing has its own head and canonical (${aston?.title})`);

  // 3. /call/<room> is open in a tab during a call; it used to borrow the home
  //    page's title (and its share preview).
  applySeo('call', 'room-abc');
  ok(document.title === PAGE_SEO.call[0] && document.title !== PAGE_SEO.home[0],
    `the call room has its own title (${document.title})`);
  ok(/noindex/.test(robots()), '…and stays out of the index');
}

console.log(failed ? `\n${failed} FAILURES` : '\nALL PASS');
process.exit(failed ? 1 : 0);
