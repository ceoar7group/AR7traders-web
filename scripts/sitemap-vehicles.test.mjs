// Dynamic vehicle sitemap regression suite (npm run test:sitemap-vehicles).
//
// Pins the contract of the vehicle sitemap in api/site-content.js —
// dispatched on GET ?sitemap=vehicles, publicly reachable at
// /api/sitemap-vehicles.xml via a vercel.json rewrite:
//   • only published rows, sold/private/delisted stock excluded;
//   • imported dealer cars (japan_dealer_stock) are listed too, because they
//     open the same live /inventory/<ref> detail page;
//   • URLs follow carRef (stock_no, else row id) and are XML-safe;
//   • <lastmod> only for real timestamps;
//   • empty result is still a valid urlset;
//   • success is publicly cacheable in the minutes range;
//   • database failure → honest non-200, never 200 with malformed XML;
//   • GET only.
//
// No real database, no secrets: an in-memory Supabase-shaped client, the
// same pattern as scripts/settings-api.test.mjs.
let pass = 0, fail = 0;
const say = s => process.stdout.write(s + '\n');
const bad = s => process.stderr.write(s + '\n');
const ok = (cond, msg) => { if (cond) { pass++; say('  ✓ ' + msg); } else { fail++; bad('  ✗ ' + msg); } };

// ---- in-memory Supabase-shaped client ---------------------------------------
// `dealerRows` stands in for japan_dealer_stock. Passing `dealerError` makes
// that table read fail, which is how the graceful-degradation path is tested.
function memDb(seedRows, opts = {}) {
  const rows = seedRows.map(r => ({ ...r }));
  const tables = {
    site_listings: rows,
    japan_dealer_stock: (opts.dealerRows || []).map(r => ({ ...r })),
    machinery: (opts.machineryRows || []).map(r => ({ ...r })),
    site_articles: (opts.articleRows || []).map(r => ({ ...r }))
  };
  return {
    from(name) {
      if (!(name in tables)) {
        throw new Error(`unexpected table ${name}`);
      }
      const isDealer = name === 'japan_dealer_stock';
      const table = tables[name];
      const ctx = { filters: [], columns: null, limit: null, range: null };
      const api = {
        select: columns => { ctx.columns = columns; return api; },
        eq: (k, v) => { ctx.filters.push(r => r[k] === v); return api; },
        order: () => api,
        limit: n => { ctx.limit = n; return api; },
        range: (a,b) => { ctx.range = [a,b]; return api; },
        then(resolve) {
          if (isDealer && opts.onDealerQuery) opts.onDealerQuery(ctx);
          if (isDealer && opts.strictDealer && ctx.columns !== '*') {
            return resolve({ data: null, error: { message: 'column does not exist' } });
          }
          if (isDealer && ctx.range && ctx.range[0] === opts.dealerErrorAt) return resolve({ data:null, error:{ message:'page failed' } });
          if (isDealer && opts.dealerError) {
            return resolve({ data: null, error: { message: opts.dealerError } });
          }
          if (opts.error) return resolve({ data: null, error: { message: opts.error } });
          let result = table.filter(r => ctx.filters.every(f => f(r)));
          if (ctx.range) result = result.slice(ctx.range[0], ctx.range[1] + 1);
          return resolve({ data: result, error: null });
        }
      };
      return api;
    }
  };
}

function fakeRes() {
  return {
    statusCode: 0, body: null, headers: {},
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
    end(b) { this.body = String(b); }
  };
}

const { sitemapVehicles: handler, buildXml, buildDealerXml, buildVehicleXml, esc, lastmodOf } =
  await import('../api/site-content.js');

async function run(req, db) {
  const res = fakeRes();
  const realError = console.error;
  console.error = () => {};   // expected failure paths log; keep output readable
  try { await handler(req, res, db ? { db } : {}); }
  finally { console.error = realError; }
  return res;
}

const locs = xml => [...String(xml).matchAll(/<loc>([^<]*)<\/loc>/g)].map(m => m[1]);
// Decode XML entities (the five predefined ones) for round-trip checks.
const unesc = s => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

const SEED = [
  { id: 'r1', stock_no: 'AR7-26001', status: 'In Stock', published: true, updated_at: '2026-09-20T10:00:00Z', sort_order: 1 },
  { id: 'r2', stock_no: 'AR7-26002', status: 'Auction', published: true, updated_at: '2026-09-21T10:00:00Z', sort_order: 2 },
  { id: 'r3', stock_no: 'AR7-26003', status: 'New Arrival', published: true, updated_at: null, sort_order: 3 },
  { id: 'r4', stock_no: 'AR7-26004', status: 'Sold', published: true, updated_at: '2026-09-22T10:00:00Z', sort_order: 4 },
  { id: 'r5', stock_no: 'AR7-26005', status: 'In Stock', published: false, updated_at: '2026-09-22T10:00:00Z', sort_order: 5 },
  { id: 'r6', stock_no: 'AR7-26006', status: 'Delisted', published: true, updated_at: '2026-09-22T10:00:00Z', sort_order: 6 },
  { id: 'r7', stock_no: 'AR7-26007', status: 'Private', published: true, updated_at: '2026-09-22T10:00:00Z', sort_order: 7 }
];

// ---- happy path: filtering, URLs, cache -------------------------------------
{
  const res = await run({ method: 'GET' }, memDb(SEED));
  ok(res.statusCode === 200, 'GET responds 200');
  ok(String(res.headers['content-type']).startsWith('application/xml'), 'response is application/xml');
  ok(res.headers['cache-control'] === 'public, max-age=120, s-maxage=600',
    'success is publicly cached in the minutes range (like goonet-stock)');
  const body = String(res.body);
  ok(body.startsWith('<?xml version="1.0" encoding="UTF-8"?>') && body.trimEnd().endsWith('</urlset>'),
    'body is a complete urlset document');
  const found = locs(body);
  ok(found.length === 3, `only the 3 public, available cars are listed (found ${found.length})`);
  ok(found.includes('https://ar7traders.com/inventory/AR7-26001') &&
     found.includes('https://ar7traders.com/inventory/AR7-26002') &&
     found.includes('https://ar7traders.com/inventory/AR7-26003'),
    'URLs use the stock number via carRef');
  ok(!found.some(l => l.includes('AR7-26004')) && !found.some(l => l.includes('AR7-26005')) &&
     !found.some(l => l.includes('AR7-26006')) && !found.some(l => l.includes('AR7-26007')),
    'sold, unpublished, delisted and private stock is excluded');
  ok(found.every(l => l.startsWith('https://ar7traders.com/inventory/')),
    'every loc is an absolute https vehicle URL');
}

// ---- lastmod only for real timestamps ---------------------------------------
{
  const res = await run({ method: 'GET' }, memDb(SEED));
  const body = String(res.body);
  const blocks = body.match(/<url>[\s\S]*?<\/url>/g) || [];
  const withLastmod = blocks.filter(b => b.includes('<lastmod>'));
  ok(withLastmod.length === 2, `lastmod only where a real updated_at exists (found ${withLastmod.length})`);
  ok(withLastmod.every(b => /<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/.test(b)), 'lastmod is YYYY-MM-DD');
  const blocks2 = body.match(/<url>[\s\S]*?<\/url>/g) || [];
  const b3 = blocks2.find(b => b.includes('AR7-26003')) || '';
  ok(b3 !== '' && !b3.includes('<lastmod>'),
    'a row with updated_at null gets no lastmod');
}

// ---- escaping: hostile stock numbers stay well-formed ------------------------
{
  const hostile = [{ id: 'r9', stock_no: "AR7-X & <Y> 'Z' \"Q\"", status: 'In Stock', published: true, updated_at: '2026-09-28T00:00:00Z' }];
  const res = await run({ method: 'GET' }, memDb(hostile));
  ok(res.statusCode === 200, 'hostile stock number still responds 200');
  const body = String(res.body);
  const raw = body.match(/<loc>([^<]*)<\/loc>/)?.[1] || '';
  ok(raw !== '' && !raw.includes('<Y>') && !raw.includes('"Q"'), 'special characters never break the XML structure');
  ok(!/(^|[^&])</.test(body.replace(/<url>|<\/url>|<urlset[^>]*>|<\/urlset>|<loc>|<\/loc>|<lastmod>|<\/lastmod>|<\?xml[^?]*\?>|\n| /g, '')),
    'no unescaped angle brackets outside the tags themselves');
  const decoded = decodeURIComponent(unesc(raw));
  ok(decoded === 'https://ar7traders.com/inventory/AR7-X & <Y> \'Z\' "Q"',
    `round-trip decodes to the original ref (${decoded})`);
  ok(esc('a&b<c>d"e\'f') === 'a&amp;b&lt;c&gt;d&quot;e&apos;f', 'esc() covers all five XML entities');
}

// ---- carRef fallbacks ---------------------------------------------------------
{
  const noStock = [{ id: 'row-9', stock_no: null, status: 'In Stock', published: true, updated_at: 'bogus-date' }];
  const res = await run({ method: 'GET' }, memDb(noStock));
  const found = locs(res.body);
  ok(found.length === 1 && found[0] === 'https://ar7traders.com/inventory/row-9',
    'row id is used when no stock number exists');
  ok(!String(res.body).includes('<lastmod>'), 'an unparseable updated_at gets no lastmod');
  const neither = buildXml([{ status: 'In Stock', published: true }]);
  ok(neither.startsWith('<?xml') && locs(neither).length === 0 && neither.includes('</urlset>'),
    'a row with neither stock_no nor id is skipped, not published as /undefined');
}

// ---- empty result is still a valid sitemap ------------------------------------
{
  const res = await run({ method: 'GET' }, memDb([]));
  ok(res.statusCode === 200, 'empty table responds 200');
  const body = String(res.body);
  ok(body.includes('<urlset') && body.includes('</urlset>') && locs(body).length === 0,
    'empty result is a valid urlset with zero entries');
}

// ---- failure modes: honest errors, never 200 + garbage -------------------------
{
  const res = await run({ method: 'GET' }, memDb(SEED, { error: 'relation does not exist' }));
  ok(res.statusCode === 503, 'database error responds 503, not 200');
  ok(!String(res.body).includes('<urlset'), 'error response carries no XML that could be mistaken for a sitemap');
  ok(res.headers['cache-control'] === 'no-store', 'error responses are not cached');
}
{
  const res = await run({ method: 'POST' }, memDb(SEED));
  ok(res.statusCode === 405, 'POST responds 405');
  ok(res.headers['allow'] === 'GET', '405 advertises GET');
}

// ---- method/sanity: buildXml is idempotent for repeat rows ---------------------
{
  const xml1 = buildXml(SEED.filter(r => r.published));
  const xml2 = buildXml(SEED.filter(r => r.published));
  ok(xml1 === xml2, 'buildXml is deterministic for the same rows');
  ok(lastmodOf('') === null && lastmodOf(undefined) === null && lastmodOf('nope') === null,
    'lastmodOf rejects empty and invalid timestamps');
}

// ---- imported dealer cars are listed too ------------------------------------
// An imported car is not a second catalogue: mapDealerRows puts it in the same
// `cars` array and it opens the same /inventory/<ref> detail page (asserted by
// scripts/imported-stock-render.test.jsx, which navigates to
// /inventory/1001974A30260726W001). So it belongs in the sitemap.
const DEALER_SEED = [
  // live, no stock number of its own -> the site serves /inventory/9001
  { goonet_id: '9001', stock_no: '', make: 'Toyota', model: 'Aqua', available: true, rotation_state: 'live', updated_at: '2026-09-25T08:00:00Z' },
  // live, with the dealer's own stock number -> /inventory/JDK-777
  { goonet_id: '9002', stock_no: 'JDK-777', make: 'Honda', model: 'Vezel', available: true, rotation_state: 'live', updated_at: '2026-09-26T08:00:00Z' },
  // the importer has delisted it
  { goonet_id: '9003', stock_no: 'JDK-888', make: 'Nissan', model: 'Note', available: false, rotation_state: 'live', updated_at: '2026-09-26T08:00:00Z' },
  // parked out of the live rotation window
  { goonet_id: '9004', stock_no: 'JDK-999', make: 'Suzuki', model: 'Swift', available: true, rotation_state: 'parked', updated_at: '2026-09-26T08:00:00Z' },
  // already promoted into site_listings -- listed from its own listing row instead
  { goonet_id: '9005', stock_no: 'AR7-26001', make: 'Mazda', model: 'CX-5', available: true, rotation_state: 'live', promoted: 'listings', updated_at: '2026-09-26T08:00:00Z' },
  // no id at all -- cannot be skipped cleanly otherwise
  { goonet_id: '', stock_no: '', make: 'Mazda', model: 'CX-9', available: true, rotation_state: 'live', updated_at: '2026-09-26T08:00:00Z' },
  // a real timestamp is absent -- must not invent one
  { goonet_id: '9006', stock_no: 'JDK-111', make: 'Daihatsu', model: 'Move', available: true, rotation_state: 'live', updated_at: null }
];

{
  const res = await run({ method: 'GET' }, memDb(SEED, { dealerRows: DEALER_SEED }));
  ok(res.statusCode === 200, 'imported cars still respond 200');
  const body = String(res.body);
  const found = locs(body);
  ok(found.includes('https://ar7traders.com/inventory/9001'),
    'an imported car with no stock number of its own is listed under its goo-net id');
  ok(found.includes('https://ar7traders.com/inventory/JDK-777'),
    "an imported car with the dealer's own stock number is listed under it");
  ok(!found.some(l => l.endsWith('/JDK-888')), 'a delisted imported car is excluded');
  ok(!found.some(l => l.endsWith('/JDK-999')), 'a parked imported car is excluded');
  ok(!found.some(l => l.includes('/jdk-')) && !found.some(l => l.includes('9005')),
    'a promoted imported car is not listed twice');
  ok(found.filter(l => l.endsWith('/AR7-26001')).length === 1,
    'a promoted imported car appears exactly once, from its own site_listings row');
  ok(found.filter(l => l.endsWith('/9001')).length === 1 &&
     found.filter(l => l.endsWith('/JDK-777')).length === 1,
    'no imported car is duplicated');
  // 2026-10-03 (SEO): the combined sitemap now opens with derived landing
  // pages (/cars/<make>, /cars/<make>/<model>), so the vehicle assertions
  // count vehicle URLs explicitly instead of the whole document.
  const vehicleLocs = found.filter(l => l.startsWith('https://ar7traders.com/inventory/'));
  ok(vehicleLocs.length === 6, `the combined sitemap lists both catalogues (found ${vehicleLocs.length} vehicle URLs)`);
  ok(vehicleLocs.every(l => l.startsWith('https://ar7traders.com/inventory/')),
    'every imported loc is an absolute https vehicle URL');

  // ---- derived landing pages ------------------------------------------------
  ok(found.includes('https://ar7traders.com/cars/toyota'),
    'a live brand gets its own /cars/<make> landing page');
  ok(found.includes('https://ar7traders.com/cars/toyota/aqua'),
    'a live model gets its own /cars/<make>/<model> landing page');
  ok(found.includes('https://ar7traders.com/cars/honda/vezel'),
    "an imported car's model is a crawl target too");
  ok(!found.some(l => l.includes('/cars/nissan')), 'a delisted car creates no landing page');
  ok(!found.some(l => l.includes('/cars/suzuki')), 'a parked car creates no landing page');
  ok(!found.some(l => l.includes('/cars/mazda')), 'a promoted imported car is not a second landing page');
  ok(found.filter(l => l === 'https://ar7traders.com/cars/toyota').length === 1,
    'a brand landing page appears exactly once');
  // Landing entries are emitted before detail pages: they are the pages that
  // are supposed to rank.
  ok(body.indexOf('https://ar7traders.com/cars/toyota') < body.indexOf('https://ar7traders.com/inventory/9001'),
    'landing pages lead the sitemap');
  const toyotaLanding = (body.match(/<url>[\s\S]*?<\/url>/g) || [])
    .find(b => b.includes('https://ar7traders.com/cars/toyota<')) || '';
  ok(/<lastmod>2026-09-25<\/lastmod>/.test(toyotaLanding),
    "a landing page's lastmod is the newest updated_at in its group");

  // lastmod comes from the raw dealer row, never invented
  const b777 = (body.match(/<url>[\s\S]*?<\/url>/g) || []).find(b => b.includes('JDK-777')) || '';
  ok(/<lastmod>2026-09-26<\/lastmod>/.test(b777), "an imported car's lastmod is its row's updated_at");
  const b111 = (body.match(/<url>[\s\S]*?<\/url>/g) || []).find(b => b.includes('JDK-111')) || '';
  ok(b111 !== '' && !b111.includes('<lastmod>'),
    'an imported car with no updated_at gets no lastmod');
}

// ---- buildDealerXml on its own ---------------------------------------------
{
  const xml = buildDealerXml(DEALER_SEED);
  const found = locs(xml);
  ok(xml.startsWith('<?xml') && xml.includes('</urlset>'), 'buildDealerXml returns a urlset');
  ok(found.length === 3, `buildDealerXml lists only the live, unpromoted cars (found ${found.length})`);
  ok(found.includes('https://ar7traders.com/inventory/9001') &&
     found.includes('https://ar7traders.com/inventory/JDK-777') &&
     found.includes('https://ar7traders.com/inventory/JDK-111'),
    'buildDealerXml emits the live imported cars');
  ok(buildDealerXml([]).includes('</urlset>'), 'buildDealerXml handles an empty table');
  ok(buildDealerXml(null).includes('</urlset>'), 'buildDealerXml handles null');
}

// ---- the two catalogues are de-duplicated by <loc> ---------------------------
{
  // Same stock number on both sides, but NOT flagged as promoted: the sitemap
  // must publish that URL once.
  const dup = [{ id: 'd1', stock_no: 'DUP-1', status: 'In Stock', published: true, updated_at: null }];
  const xml = buildVehicleXml(dup, [{ goonet_id: 'g1', stock_no: 'DUP-1', available: true, rotation_state: 'live', updated_at: null }]);
  ok(locs(xml).length === 1, 'a car present in both catalogues is published once');
}

// ---- a broken dealer table degrades, it does not break the sitemap -----------
{
  const res = await run({ method: 'GET' }, memDb(SEED, { dealerError: 'relation "japan_dealer_stock" does not exist' }));
  ok(res.statusCode === 200, 'an unavailable japan_dealer_stock table still responds 200');
  ok(locs(res.body).length === 3, 'and the sitemap falls back to site_listings only');
  ok(!String(res.body).includes('9001'), 'no imported URLs are fabricated on the fallback path');
}

// ---- buildXml alone is unchanged: still site_listings only -------------------
{
  const xml = buildXml(SEED);
  ok(locs(xml).length === 3, 'buildXml still lists only site_listings rows');
  ok(!locs(xml).some(l => l.includes('9001')), 'buildXml does not read dealer stock itself');
  const { hrefFor } = await import('../src/sitemap-helpers.js');
  ok(hrefFor('news', 'how-online-bidding-works-with-ar7') === '/news/how-online-bidding-works-with-ar7',
    'sitemap-helpers hrefFor builds /news/<slug> paths');
}

// ============================================================================
// OG car cards (GET ?head=<ref>) — the social link-preview head that
// vercel.json serves to crawler user-agents for /inventory/<ref>.
// ============================================================================
const { vehicleHead, buildVehicleHeadHtml } = await import('../api/site-content.js');

async function runHead(req, db) {
  const res = fakeRes();
  const realError = console.error;
  console.error = () => {};
  try { await vehicleHead(req, res, db ? { db } : {}); }
  finally { console.error = realError; }
  return res;
}

const HEAD_SEED = [
  { id: 7, stock_no: 'AR7-0007', make: 'Toyota', model: 'Vezel "Z"', year: 2019,
    km: '42,000', fuel: 'Hybrid', tr: 'AT', grade: '4.5', price: 12500,
    image: '/assets/inventory/700052000730260404001.webp', status: 'In Stock', published: true },
  { id: 8, stock_no: 'AR7-SOLD', make: 'Nissan', model: 'Note', year: 2017,
    price: 6000, image: '/assets/ar7-mark-256.webp', status: 'Sold', published: true },
  { id: 9, stock_no: 'AR7-DRAFT', make: 'Honda', model: 'Fit', year: 2018,
    price: 7000, image: '/assets/ar7-mark-128.webp', status: 'In Stock', published: false },
];
const HEAD_DEALER = [
  { goonet_id: '700912345', stock_no: 'GN-700912345', make: 'Suzuki', model: 'Every',
    year: 2020, km: 31000, price_usd: 5400, images: ['https://cdn.example.jp/every.jpg'],
    available: true },
];

say('\n-- OG car card: a published listing renders its own card --');
{
  const res = await runHead({ method: 'GET', query: { head: 'AR7-0007' } }, memDb(HEAD_SEED));
  ok(res.statusCode === 200, 'the card responds 200');
  ok(/text\/html/.test(res.headers['content-type'] || ''), 'as HTML');
  ok(/public/.test(res.headers['cache-control'] || ''), 'publicly cacheable for the crawlers');
  ok(res.body.includes('2019 Toyota Vezel &quot;Z&quot; — Japan export | AR7 Traders'),
    'og:title carries year, make and the HTML-escaped model');
  ok(res.body.includes('42,000 km · Hybrid · AT · price $12,500.'),
    'the description lists the spec line with the formatted FOB price');
  // 2026-11-26: og:image is now the generated 1200×630 share card for this
  // ref, not the raw yard photo — a forwarded link shows the car's name,
  // specs and price at a fixed size on every phone.
  ok(res.body.includes('content="https://ar7traders.com/api/og/AR7-0007"'),
    'og:image is the vehicle\'s share card, keyed by the ref');
  ok(res.body.includes('<meta property="og:image:width" content="1200"/>') &&
    res.body.includes('<meta property="og:image:height" content="630"/>') &&
    res.body.includes('<meta property="og:image:type" content="image/jpeg"/>'),
    'the card declares the size and encoding it really has');
  ok(res.body.includes('<meta property="product:price:amount" content="12500"/>') &&
    res.body.includes('<meta property="product:price:currency" content="USD"/>'),
    'the published price is machine-readable for the platforms that read it');
  ok(!res.body.includes('700052000730260404001.webp'),
    'the lean card publishes no raw photo URL — the image IS the card');
  ok(!res.body.includes('api/og/AR7-SOLD') && !res.body.includes('api/og/NOPE-404'),
    'no card URL is published for a car that is not public');
  ok(res.body.includes('https://ar7traders.com/inventory/AR7-0007'),
    'og:url/canonical point at the real vehicle page');
  ok(res.body.includes('summary_large_image'), 'Twitter renders the large card');
  ok(res.body.includes('http-equiv="refresh"'),
    'a stray human still lands on the real page via the refresh fallback');
}

say('\n-- search bots get the full content-parity render (2026-11-12) --');
{
  // Why: GSC left vehicle pages "Crawled, currently not indexed" — the SPA
  // shell has no canonical/title and the head-only social card would read as
  // thin content. render=full serves the same vehicle the hydrated page
  // shows: h1 + specs + photo + Product JSON-LD, and NO meta refresh (a
  // 0-second refresh to the page's own URL reads as a redirect loop).
  const res = await runHead({ method: 'GET', query: { head: 'AR7-0007', render: 'full' } }, memDb(HEAD_SEED));
  ok(res.statusCode === 200, 'the full render responds 200');
  ok(!res.body.includes('http-equiv="refresh"'),
    'the full render carries NO meta refresh (self-refresh = redirect loop)');
  ok(res.body.includes('<h1>2019 Toyota Vezel &quot;Z&quot; — Japan export | AR7 Traders</h1>'),
    'the vehicle name is a real h1, not meta-only');
  ok(res.body.includes('aria-label="Browse the catalogue"') && res.body.includes('href="/machinery/excavators"') && res.body.includes('href="/cars/toyota"'),
    'full vehicle crawler render includes public catalogue navigation');
  ok(res.body.includes('<li>Mileage: 42,000 km</li>') && res.body.includes('<li>Fuel: Hybrid</li>'),
    'the spec list mirrors what the hydrated page shows (content parity)');
  ok(res.body.includes('<img src="https://ar7traders.com/assets/inventory/700052000730260404001.webp"'),
    'the cover photo is in the body, not just og:image');
  const ld = res.body.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  ok(ld, 'the full render carries JSON-LD');
  const product = JSON.parse(ld[1]);
  ok(product['@type'] === 'Product' && product.offers.price === 12500 &&
     product.offers.priceCurrency === 'USD' && product.brand.name === 'Toyota',
    'JSON-LD is a Product with the USD offer and the brand');
  ok(res.body.includes('<link rel="canonical" href="https://ar7traders.com/inventory/AR7-0007"/>'),
    'the canonical still points at the real vehicle page');
  ok(res.body.includes('href="https://ar7traders.com/inventory"'),
    'the body links back to the inventory (crawl path out of the leaf)');
  // and the social card is untouched by the new flag:
  const social = await runHead({ method: 'GET', query: { head: 'AR7-0007' } }, memDb(HEAD_SEED));
  ok(social.body.includes('http-equiv="refresh"') && !social.body.includes('<h1>'),
    'without render=full the lean OG card (with refresh fallback) is unchanged');
}

say('\n-- the card never breaks a share: unknown, sold, draft, DB-down --');
{
  const generic = 'AR7 Traders | Car Exporter from Japan &amp; China';
  for (const [label, ref, db] of [
    ['an unknown ref', 'NOPE-404', memDb(HEAD_SEED)],
    ['a sold car', 'AR7-SOLD', memDb(HEAD_SEED)],
    ['an unpublished draft', 'AR7-DRAFT', memDb(HEAD_SEED)],
  ]) {
    const res = await runHead({ method: 'GET', query: { head: ref } }, db);
    ok(res.statusCode === 200 && res.body.includes(generic),
      `${label} degrades to the generic AR7 card, still HTTP 200`);
  }
  const broken = await runHead({ method: 'GET', query: { head: 'AR7-0007', render:'full' } }, memDb(HEAD_SEED, {error:'boom'}));
  ok(broken.statusCode === 503 && !broken.body.includes('noindex'), 'database outages do not create false noindex pages');
  const sold = await runHead({ method: 'GET', query: { head: 'AR7-SOLD' } }, memDb(HEAD_SEED));
  ok(!sold.body.includes('Nissan'), 'a sold car leaks nothing about itself');
}

{
  const formatted = buildVehicleHeadHtml({make:'Toyota', model:'Prius', price:'$5,400'}, 'P1', {full:true});
  ok(formatted.includes('List price: US$5,400') && !formatted.includes('\"offers\"'), 'formatted list price is visible without an unverified discounted offer');
  const nonUsd = buildVehicleHeadHtml({make:'Toyota', model:'Prius', price:'¥540,000'}, 'P1', {full:true});
  ok(!nonUsd.includes('US$540,000'), 'non-USD prices are not labelled as USD');
}
say('\n-- imported dealer cars share the same card endpoint --');
{
  const res = await runHead({ method: 'GET', query: { head: '700912345' } },
    memDb([], { dealerRows: HEAD_DEALER }));
  ok(res.statusCode === 200 && res.body.includes('2020 Suzuki Every — Japan export'),
    'a goonet ref resolves through japan_dealer_stock');
  ok(res.body.includes('content="https://ar7traders.com/api/og/700912345"'),
    'the imported car gets its own card, keyed by the ref that resolved it');
  const full = await runHead({ method: 'GET', query: { head: '700912345', render: 'full' } },
    memDb([], { dealerRows: HEAD_DEALER }));
  ok(full.body.includes('<img src="https://cdn.example.jp/every.jpg"'),
    'an already-absolute dealer photo URL is still the listing photo in the body');
}

say('\n-- method and escaping discipline --');
{
  const post = await runHead({ method: 'POST', query: { head: 'AR7-0007' } }, memDb(HEAD_SEED));
  ok(post.statusCode === 405, 'POST is refused');
  const html = buildVehicleHeadHtml(
    { make: '<script>', model: 'x"y', year: 2020, price: 1 }, 'R<EF>');
  ok(!html.includes('<script>') && !html.includes('R<EF>'),
    'row fields and the ref are HTML-escaped everywhere they appear');
}

// Browser and crawler must describe the same record with the same snippet.
{
  const { vehicleSeo } = await import('../src/vehicle-seo.js');
  const record = { year: 2023, make: 'Toyota', model: 'Harrier', km: '24,204', fuel: 'Petrol', tr: 'AT', price: '$21,000' };
  const [title, description] = vehicleSeo(record);
  const html = buildVehicleHeadHtml(record, 'PARITY', {full:true});
  ok(html.includes(`<title>${title}</title>`) && html.includes(`<meta name="description" content="${description}"/>`),
    'crawler vehicle title and description use the shared browser metadata');
  ok(description.length <= 165 && description.includes('Toyota Harrier') && description.includes('$21,000'),
    'vehicle snippet includes the model and published price within a practical length');
  ok(!vehicleSeo({...record, price:'Contact us 24 hours'})[1].includes('price Contact'),
    'non-price text does not become a price claim');
  const { buildNewsHeadHtml } = await import('../api/_crawler-render.js');
  const { articleSeo } = await import('../src/news-data.js');
  const article = {title:'A detailed vehicle export guide with a deliberately longer headline', excerpt:'Clear export advice '.repeat(12), body:'Useful guidance'};
  const seo = articleSeo(article);
  const newsHtml = buildNewsHeadHtml(article, {full:true});
  ok(newsHtml.includes(`<title>${seo.title}</title>`) && newsHtml.includes(`<meta name="description" content="${seo.description}"/>`),
    'crawler guide metadata matches the browser title and description');
}

say('\n-- dynamic crawler parity: vehicles noindex, cars make/model, DB machinery & DB news --');
{
  const { default: siteContentHandler } = await import('../api/site-content.js');
  const runSite = async (query, db) => {
    const res = fakeRes();
    await siteContentHandler({ method: 'GET', query }, res, { db });
    return res;
  };

  // Sold/unknown vehicle in full mode emits noindex,follow; valid vehicle includes BreadcrumbList + /cars/<make>
  const missingVehicle = await runSite({ head: 'AR7-SOLD', render: 'full' }, memDb(HEAD_SEED));
  ok(missingVehicle.body.includes('<meta name="robots" content="noindex,follow"/>'),
    'missing/sold vehicle full render marks noindex,follow');
  const validVehicle = await runSite({ head: 'AR7-0007', render: 'full' }, memDb(HEAD_SEED));
  ok(validVehicle.body.includes('<meta name="robots" content="index,follow"/>') &&
     validVehicle.body.includes('"@type":"BreadcrumbList"') &&
     validVehicle.body.includes('/cars/toyota'),
    'valid vehicle full render adds index,follow, BreadcrumbList JSON-LD and /cars/toyota link');

  // /cars/:make and /cars/:make/:model
  const carsDb = memDb([
    { id: 10, stock_no: 'AR7-0010', make: 'Toyota', model: 'Land Cruiser', year: 2022,
      km: '18,000', fuel: 'Diesel', tr: 'AT', price: 68000, image: '/assets/japan-used-car-export-inventory-toyota-h-1.webp',
      status: 'In Stock', published: true },
    ...HEAD_SEED
  ]);
  const makeFull = await runSite({ carsmake: 'toyota', render: 'full' }, carsDb);
  ok(makeFull.statusCode === 200 &&
     makeFull.body.includes('<h1>Toyota from Japan') &&
     makeFull.body.includes('"@type":"CollectionPage"') &&
     makeFull.body.includes('/inventory/AR7-0010') &&
     makeFull.body.includes('/cars/toyota/land-cruiser') &&
     makeFull.body.includes('<meta name="robots" content="index,follow"/>'),
    '/cars/toyota full render lists matching stock, links to model pages and sets CollectionPage JSON-LD');
  const emptyMake = await runSite({ carsmake: 'bugatti', render: 'full' }, carsDb);
  ok(emptyMake.body.includes('aria-label="Browse the catalogue"'), 'full landing crawler HTML has catalogue navigation');
  ok(emptyMake.body.includes('<meta name="robots" content="noindex,follow"/>'),
    'empty make page full render marks noindex,follow instead of indexing a thin 0-car shell');

  // DB machinery unit beyond AR7-MC-001..012
  const mchDb = memDb([], {
    machineryRows: [{
      id: 99, ref: 'AR7-MC-045', type: 'Excavators', brand: 'Caterpillar', model: 'CAT 320D',
      year: 2019, hours: 3100, price_usd: 42000, location: 'Shanghai', origin: 'China',
      summary: 'Inspected 20-tonne hydraulic excavator ready for quotation.',
      specs: [['Operating weight', '20,800 kg']],
      images: [{ src: 'https://cdn.example.cn/cat320d.jpg', rights: 'verified-public' }],
      published: true
    }]
  });
  const mchFull = await runSite({ machhead: 'AR7-MC-045', machtype: 'excavators', render: 'full' }, mchDb);
  ok(mchFull.statusCode === 200 &&
     mchFull.body.includes('<h1>Caterpillar CAT 320D') &&
     mchFull.body.includes('https://ar7traders.com/machinery/excavators/AR7-MC-045') &&
     mchFull.body.includes('Operating weight: 20,800 kg') &&
     mchFull.body.includes('<meta name="robots" content="index,follow"/>'),
    'DB machinery detail route renders full specification parity and canonical');
  const mchMiss = await runSite({ machhead: 'AR7-MC-999', machtype: 'excavators', render: 'full' }, mchDb);
  ok(mchMiss.body.includes('<meta name="robots" content="noindex,follow"/>'),
    'missing machinery ref marks noindex,follow');

  // DB /news/:slug article beyond the 6 built-in guides
  const newsDb = memDb([], {
    articleRows: [{
      id: 41, title: 'How JEVIC Inspection Works For Kenya Imports',
      category: 'EXPORT GUIDE', date: 'Nov 10, 2026', read_min: 4,
      image: '/assets/japanese-car-auction-inspection-shipping-1.webp',
      excerpt: 'Pre-export inspection rules before shipping a vehicle to Mombasa.',
      body: 'Every used passenger vehicle destined for Mombasa requires roadworthiness inspection.\n\nBook inspection before vessel loading.',
      published: true
    }]
  });
  const newsFull = await runSite({ newshead: 'how-jevic-inspection-works-for-kenya-imports', render: 'full' }, newsDb);
  ok(newsFull.statusCode === 200 &&
     newsFull.body.includes('<h1>How JEVIC Inspection Works For Kenya Imports</h1>') &&
     newsFull.body.includes('"@type":"Article"') &&
     newsFull.body.includes('Every used passenger vehicle destined for Mombasa') &&
     newsFull.body.includes('https://ar7traders.com/news/how-jevic-inspection-works-for-kenya-imports'),
    'CRM-published news article renders full Article HTML, body and JSON-LD');
  const newsMiss = await runSite({ newshead: 'does-not-exist-anywhere', render: 'full' }, newsDb);
  ok(newsMiss.body.includes('<meta name="robots" content="noindex,follow"/>'),
    'unknown news slug marks noindex,follow');
}

say('\n-- live dealer schema and Prius discoverability --');
{
  const dealerRows = [
    {goonet_id:'P-1', stock_no:'P-1', make:'Toyota', model:'Prius', year:2018, available:true, images:['https://example.com/prius.jpg']},
    {goonet_id:'P-2', stock_no:'P-2', make:'Toyota', model:'Prius S', year:2019, available:true},
    {goonet_id:'H-1', stock_no:'H-1', make:'Honda', model:'Prius', year:2020, available:true}
  ];
  const queries=[];
  const db=memDb([], {dealerRows, strictDealer:true, onDealerQuery: q => queries.push({...q})});
  const sitemap=await run({method:'GET'},db);
  ok(sitemap.body.includes('/inventory/P-1') && sitemap.body.includes('/cars/toyota/prius'), 'sitemap includes visible Japan stock and its Prius model page without optional columns');
  const {carsLandingHead}=await import('../api/_crawler-render.js');
  const res=fakeRes();
  await carsLandingHead({method:'GET',query:{carsmake:'toyota',carsmodel:'prius',render:'full'}},res,{db});
  ok(res.body.includes('/inventory/P-1') && res.body.includes('/inventory/P-2') && !res.body.includes('/inventory/H-1'), 'crawler model page links Prius and its trim for the selected make only');
  ok(res.body.includes('Toyota Prius for Sale from Japan'), 'Prius crawler title reflects buyer intent');
  ok(res.body.includes('rel="canonical" href="https://ar7traders.com/cars/toyota/prius"') && res.body.includes('index,follow'), 'Prius crawler page remains indexable at its own canonical');
  ok(queries.length===2 && queries.every(q=>q.columns==='*' && q.range?.[0]===0 && q.range?.[1]===499), 'sitemap and crawler read the same paginated public dealer window without nonexistent columns');
}

say('\n-- multi-page dealer stock --');
{
  const rows = Array.from({length:1201}, (_,i) => ({id:String(i),goonet_id:'JP-'+i,stock_no:'JP-'+i,make:'Toyota',model:'Prius',available:true}));
  const pages=[];
  const db=memDb([], {dealerRows:rows,onDealerQuery:q=>pages.push(q.range)});
  const res=await run({method:'GET'},db);
  ok(res.statusCode===200 && res.body.includes('/inventory/JP-1200'), 'sitemap contains dealer stock after the first 1,000 rows');
  ok(pages.length===3 && pages[2][0]===1000, 'sitemap reads all three pages');
  const broken=await run({method:'GET'},memDb([], {dealerRows:rows,dealerErrorAt:500}));
  ok(broken.statusCode===503, 'later-page failure does not publish a partial sitemap');
  const {carsLandingHead}=await import('../api/_crawler-render.js');
  const crawler=fakeRes();
  const original=console.error; console.error=()=>{};
  try { await carsLandingHead({method:'GET',query:{carsmake:'toyota',carsmodel:'prius',render:'full'}},crawler,{db:memDb([], {dealerRows:rows,dealerErrorAt:500})}); }
  finally { console.error=original; }
  ok(crawler.statusCode===503, 'later-page failure does not serve a partial or noindex crawler landing');
}

say('\n-- crawler detail data failures --');
{
  const { machineryHead, newsHead } = await import('../api/_crawler-render.js');
  const broken = { from() { throw new Error('database offline'); } };
  const old = console.error; console.error = () => {};
  try {
    for (const [handler, query] of [[machineryHead, {machhead:'AR7-MC-006',machtype:'excavators',render:'full'}],
                                    [newsHead, {newshead:'how-online-bidding-works-with-ar7',render:'full'}]]) {
      const res = fakeRes();
      await handler({method:'GET',query}, res, {db:broken});
      ok(res.statusCode === 503 && res.headers['cache-control'] === 'no-store', 'detail crawler returns uncached 503 when data is unavailable');
    }
  } finally { console.error = old; }
}

// ---- the model landings a make page links ---------------------------------
// 2026-12-18: topVehicleModels() emitted the model AND its first word, so every
// trim got a landing page of its own and "Land Cruiser Prado TX" produced
// /cars/toyota/land. These pin the family rule.
{
  const { topVehicleModels, carLandingPath } = await import('../src/sitemap-helpers.js');
  const stock = [
    { make: 'Toyota', model: 'Alphard Z' },
    { make: 'Toyota', model: 'Alphard 2.5S C Package' },
    { make: 'Toyota', model: 'Alphard 2.5S C Package' },
    { make: 'Toyota', model: 'Land Cruiser Prado TX' },
    { make: 'Toyota', model: 'Land Cruiser 250 VX' },
    { make: 'Toyota', model: 'Harrier' },
    { make: 'Toyota', model: 'Harrier S' },
    { make: 'Toyota', model: 'Harrier Z Leather Package' },
    { make: 'Toyota', model: 'Hilux Z GR Sport' },
    { make: 'Mazda', model: 'CX-30 20S L Package' }
  ];
  const models = topVehicleModels(stock, 16);
  ok(!models.includes('Land'), 'a first word is never invented as a model ("Land")');
  ok(!models.includes('Alphard Z') && !models.includes('Alphard 2.5S C Package'),
    'trims roll up into their base model');
  ok(models.includes('Alphard') && models.includes('Harrier'), 'the base model is the landing');
  ok(models.includes('Land Cruiser') && !models.includes('Land Cruiser Prado TX'),
    'a two-word family ("Land Cruiser") rolls up as two words');
  ok(models.includes('Hilux Z GR Sport'),
    'a model with no sibling keeps its whole listed name (nothing is invented)');
  ok(models.includes('CX-30 20S L Package'), 'a model whose first word matches no sibling stays whole');
  ok(models[0] === 'Alphard' || models[0] === 'Harrier',
    `the ranking counts the whole family, so a trim-heavy model leads (${models[0]})`);
  ok(topVehicleModels([{ make: 'Toyota', model: 'Land Cruiser Prado TX' }])[0] === 'Land Cruiser Prado TX',
    'one car, no sibling: the page keeps the name that is actually listed');
  ok(models.every(m => !m.includes('  ') && carLandingPath('Toyota', m).startsWith('/cars/toyota/')),
    'every model produces one clean landing path');
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
