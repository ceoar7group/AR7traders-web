// Japan source registry tests — the crawl step is now pluggable, so these cover
// the three promises that make that safe:
//   1. A source switch changes ONLY where cars are read from: the band, the
//      low→high order, the quality gate and the value pass are untouched.
//   2. SBT Japan is parsed from its real markup: full photo URLs, real prices,
//      real mileage, and facet links (which have no price) are not cars.
//   3. A detail page that does not print a field never erases what the listing
//      page already knew (mergeCardAndDetail spreads detail over card).
//
// Why SBT and not the obvious names: carused.jp answers with a reCAPTCHA wall
// and exportfrom.jp is a single luxury/exotic dealer ($37k–$623k) — both were
// checked live on 2026-11-25 and are unusable for a cheap-stock policy.
import {
  JP_SOURCES, DEFAULT_JP_SOURCE, normalizeJpSource, sourceNeedsRelay, jpListingUrl,
  sbtStockId, parseSbtTitle, parseSbtPrice, parseSbtKm, sbtPhotos,
  parseSbtListing, parseSbtSpecs, parseSbtDetail, jpAdapter,
  parseSbtVehiclePrice, normalizeSteering, sbtBodyFromBullets
} from '../src/jp-source.js';
import { mergeCardAndDetail, detailUrlFor } from '../scripts/goonet-core.mjs';

let passed = 0, failed = 0;
function ok(cond, label) {
  if (cond) { passed++; return; }
  failed++;
  console.error('FAIL: ' + label);
}

// ---------------------------------------------------------------------------
// Fixtures — the card shape SBT renders on /used-cars/<make>/<model>
// ---------------------------------------------------------------------------
const CARD = (id, make, model, ym, km, usd, photos = 2) => `
  <li class="car-item">
    <a class="car-item-link" href="https://www.sbtjapan.com/used-cars/${make}/${model}/${id}">
      <img src="https://img.sbtjapan.com/img/carphoto/${id}/normal/f.jpg?v=20261212&amp;imwidth=300" alt="">
    </a>
    ${Array.from({ length: photos - 1 }, (_, i) => `<img src="https://img.sbtjapan.com/img/carphoto/${id}/${i + 1}/f.jpg">`).join('')}
    <h3><a href="https://www.sbtjapan.com/used-cars/${make}/${model}/${id}">${ym} ${make.toUpperCase()} ${model.toUpperCase()}</a></h3>
    <ul>
      <li>${km}km<span>Mileage</span></li>
      <li>${make.toUpperCase()}</li>
    </ul>
    <p class="price">$ ${usd.toLocaleString()} <em>FOB</em></p>
  </li>`;

const LISTING_HTML = `<!doctype html><html><body>
  <div class="facets">
    <a href="https://www.sbtjapan.com/used-cars/maker/toyota">TOYOTA (89519)</a>
    <a href="https://www.sbtjapan.com/used-cars/toyota/vitz?page=2">2</a>
    <a href="https://www.sbtjapan.com/used-cars/cars-under-6000">Under $6,000</a>
  </div>
  <ul class="car-list">
    ${CARD('AY5871', 'toyota', 'vitz', '2015/10', '55,000', 3180, 3)}
    ${CARD('BX1180', 'honda', 'fit', '2014/03', '88,000', 2450, 2)}
    ${CARD('CZ2044', 'suzuki', 'alto', '2016/07', '61,000', 1990, 4)}
  </ul>
</body></html>`;

const DETAIL_HTML = (id) => `<!doctype html><html><body>
  <h1>2015/10 TOYOTA VITZ F</h1>
  <div class="gallery">
    <img src="https://img.sbtjapan.com/img/carphoto/${id}/normal/f.jpg?v=20261212">
    <img src="/img/carphoto/${id}/1/f.jpg">
    <img src="/img/carphoto/${id}/2/f.jpg">
    <img src="/img/carphoto/${id}/3/f.jpg">
    <img src="/img/carphoto/${id}/4/f.jpg">
    <img src="/img/carphoto/${id}/repair/280.jpg">
    <img src="/img/carphoto/${id}/sbtcs/inspect_en.jpg">
  </div>
  <table class="specs">
    <tr><th>Mileage</th><td>55,000km</td></tr>
    <tr><th>Engine</th><td>1,300cc</td></tr>
    <tr><th>Transmission</th><td>Automatic</td></tr>
    <tr><th>Fuel</th><td>Petrol</td></tr>
    <tr><th>Steering</th><td>Right Hand Drive</td></tr>
    <tr><th>Body Type</th><td>Hatchback</td></tr>
    <tr><th>Drive</th><td>2WD</td></tr>
    <tr><th>Model code</th><td>DBA-NSP130</td></tr>
  </table>
</body></html>`;

// ---------------------------------------------------------------------------
// 1. Registry
// ---------------------------------------------------------------------------
ok(DEFAULT_JP_SOURCE === 'goonet', 'goo-net stays the default source — a stored setting never changes meaning silently');
ok(normalizeJpSource('sbtjapan') === 'sbtjapan', 'sbtjapan is a known source');
ok(normalizeJpSource('SBTJapan') === 'sbtjapan', 'source keys are case-insensitive');
ok(normalizeJpSource('carused') === 'goonet', 'an unknown (or walled) source falls back to goo-net');
ok(normalizeJpSource(undefined) === 'goonet', 'no setting means goo-net');
ok(sourceNeedsRelay('goonet') === true, 'goo-net needs the reader relay (it bot-gates this host)');
ok(sourceNeedsRelay('sbtjapan') === false, 'SBT Japan is read directly — no relay, no key');
ok(JP_SOURCES.sbtjapan.bands.cheap === '/used-cars/cars-under-6000', 'SBT cheap shelf is under $6,000');

// ---------------------------------------------------------------------------
// 2. Listing URLs
// ---------------------------------------------------------------------------
ok(jpListingUrl({ source: 'sbtjapan', page: 1, band: 'cheap' }) === 'https://www.sbtjapan.com/used-cars/cars-under-6000',
  'SBT page 1 has no page parameter');
ok(jpListingUrl({ source: 'sbtjapan', page: 3, band: 'cheap' }) === 'https://www.sbtjapan.com/used-cars/cars-under-6000?page=3',
  'SBT pages 2+ carry ?page=N');
ok(jpListingUrl({ source: 'sbtjapan', band: 'value' }).endsWith('/cars-under-10000'), 'the value band maps to SBT\'s own shelf');
ok(jpListingUrl({ source: 'sbtjapan', band: 'custom', customUrl: 'https://www.sbtjapan.com/used-cars/toyota/vitz' })
  === 'https://www.sbtjapan.com/used-cars/toyota/vitz', 'a custom SBT search URL is used as-is');
ok(jpListingUrl({ source: 'sbtjapan', band: 'custom', customUrl: 'https://evil.example/x' })
  === 'https://www.sbtjapan.com/used-cars/cars-under-6000', 'a custom URL for another host is refused, not followed');
ok(jpListingUrl({ source: 'goonet', page: 1, band: 'cheap' }).includes('goo-net-exchange.com'),
  'the goo-net band URL is unchanged');

// ---------------------------------------------------------------------------
// 3. Field parsing
// ---------------------------------------------------------------------------
ok(sbtStockId('https://www.sbtjapan.com/used-cars/toyota/vitz/AY5871') === 'AY5871', 'stock id comes from the detail URL');
ok(sbtStockId('/used-cars/honda/fit/BX1180?x=1') === 'BX1180', 'stock id survives a query string');
ok(sbtStockId('https://www.sbtjapan.com/used-cars/maker/toyota') === null, 'a facet URL has no stock id');

const t = parseSbtTitle('2015/10 TOYOTA VITZ F');
ok(t.year === 2015 && t.month === 10 && t.make === 'TOYOTA', 'title gives year, month and make');
ok(t.model === 'VITZ F', 'title keeps the model (grade text is not invented away)');

ok(parseSbtPrice('$ 3,180 FOB') === 3180, 'USD price is parsed');
ok(parseSbtPrice('US$12,000') === 12000, 'US$ prefix is parsed');
ok(parseSbtPrice('TOYOTA') === null, 'no price → null (a facet block is not a car)');
ok(parseSbtKm('55,000km Mileage') === 55000, 'mileage is parsed');
ok(parseSbtKm('Automatic') === null, 'no mileage → null');

// ---------------------------------------------------------------------------
// 4. Photos — the bug this test exists for
// ---------------------------------------------------------------------------
const photos = sbtPhotos(DETAIL_HTML('AY5871'), 'AY5871');
ok(photos.length === 5, 'every gallery photo is collected (got ' + photos.length + ')');
ok(photos[0] === 'https://img.sbtjapan.com/img/carphoto/AY5871/normal/f.jpg',
  'a photo URL keeps its full path, not just the host (got ' + photos[0] + ')');
ok(photos.every(u => /^https:\/\/img\.sbtjapan\.com\/img\/carphoto\/AY5871\/.+\.jpg$/.test(u)),
  'every photo URL is a usable image URL');
ok(new Set(photos).size === photos.length, 'duplicate photo URLs collapse');
ok(!photos.some(u => /\/(repair|sbtcs)\//.test(u)),
  'auction/repair and inspection sheets are documents, not car photos');
ok(sbtPhotos(DETAIL_HTML('AY5871'), 'ZZ0000').length === 0, 'another car\'s photos are never mixed in');

// ---------------------------------------------------------------------------
// 5. Listing parse
// ---------------------------------------------------------------------------
const cards = parseSbtListing(LISTING_HTML, { baseUrl: 'https://www.sbtjapan.com/used-cars/cars-under-6000' });
ok(cards.length === 3, 'three cars on the page, facet links excluded (got ' + cards.length + ')');
const [first, second, third] = cards;
ok(first.goonet_id === 'AY5871' && first.stock_no === 'AY5871', 'the goo-net id field carries the SBT stock id');
ok(first.url === 'https://www.sbtjapan.com/used-cars/toyota/vitz/AY5871', 'the detail URL is absolute and clean');
ok(first.make === 'TOYOTA' && first.year === 2015, 'card make and year');
ok(first.price_usd === 3180 && first.price === '$3,180', 'card price in USD and as display text');
ok(first.km === 55000, 'card mileage');
ok(first.images.length === 3 && first.image === first.images[0], 'card photos, first one is the cover');
ok(second.price_usd === 2450 && third.price_usd === 1990, 'every card carries its own price');
ok(cards.every(c => c.source === 'sbtjapan'), 'every card names its source');
ok(cards.every(c => /\/used-cars\//.test(c.url) && !/\?page=/.test(c.url)), 'no listing page leaks into a card URL');

// ---------------------------------------------------------------------------
// 6. Detail parse
// ---------------------------------------------------------------------------
const detail = parseSbtDetail(DETAIL_HTML('AY5871'), 'https://www.sbtjapan.com/used-cars/toyota/vitz/AY5871');
ok(detail.images.length === 5, 'detail page contributes the full gallery');
ok(detail.year === 2015 && detail.km === 55000, 'detail page gives year and mileage');
ok(detail.title === '2015/10 TOYOTA VITZ F', 'detail page keeps its title (mergeCardAndDetail needs it)');
ok(detail.fuel === 'Petrol' && detail.body === 'Hatchback', 'detail page supplies fuel and body as flat fields');
ok(detail.steering === 'Right Hand Drive', 'detail page supplies normalised steering');
ok(sbtBodyFromBullets('<h1>2015/10 TOYOTA VITZ F</h1><ul><li>DBA-NSP130</li><li>2015</li><li>Hatchback</li></ul>') === 'Hatchback',
  'body type is read from the bare bullet list SBT prints under the heading');
const specs = parseSbtSpecs(DETAIL_HTML('AY5871'));
ok(specs.engine === '1,300cc', 'engine size');
ok(specs.transmission === 'Automatic', 'transmission');
ok(specs.steering === 'Right Hand Drive', 'steering (the LHD/RHD fact)');
ok(specs.modelCode === 'DBA-NSP130', 'model code when the page prints one');
ok(specs.body === 'Hatchback', 'body type (the importer requires it)');
ok(normalizeSteering('RHD') === 'Right Hand Drive' && normalizeSteering('LHD') === 'Left Hand Drive',
  'SBT\'s RHD/LHD shorthand is normalised, not guessed');
ok(parseSbtVehiclePrice('Estimated total to destination port USD5,938 Vehicle Price$3,600') === 3600,
  'only the labelled Vehicle Price is the car\'s price — freight is never imported as it');

const bareDetail = parseSbtDetail('<html><body><h1>2015/10 TOYOTA VITZ F</h1></body></html>',
  'https://www.sbtjapan.com/used-cars/toyota/vitz/AY5871');
ok(!('km' in bareDetail) && !('price_usd' in bareDetail),
  'missing detail fields are omitted, never null');

const merged = mergeCardAndDetail(cards[0], bareDetail);
ok(merged.km === 55000, 'a detail page without mileage does not erase the card\'s mileage');
ok(merged.price_usd === 3180, 'a detail page without a price does not erase the card\'s price');
ok(merged.make === 'TOYOTA', 'a detail page without a make does not erase the card\'s make');
ok(merged.images.length === 3, 'a detail page with no photos keeps the card\'s gallery');

const priced = mergeCardAndDetail({ ...cards[0], price_usd: 3180 }, parseSbtDetail(
  DETAIL_HTML('AY5871').replace('</body>', '<p>Vehicle Price$ 3,400</p></body>'),
  'https://www.sbtjapan.com/used-cars/toyota/vitz/AY5871'));
ok(priced.price_usd === 3400, 'a detail-page price that exists is preferred');
ok(mergeCardAndDetail(cards[0], parseSbtDetail(DETAIL_HTML('AY5871'),
  'https://www.sbtjapan.com/used-cars/toyota/vitz/AY5871')).images.length === 5,
  'the better gallery wins when the detail page has one');

// ---------------------------------------------------------------------------
// 7. The adapter — the only thing the importer talks to
// ---------------------------------------------------------------------------
const sbt = jpAdapter({ source: 'sbtjapan', band: 'cheap' });
ok(sbt.key === 'sbtjapan' && sbt.needsRelay === false, 'SBT adapter is direct');
ok(typeof sbt.listingUrlFor === 'function' && sbt.listingUrlFor(2).endsWith('?page=2'), 'adapter builds page URLs');
const sbtPage = sbt.parseListing(LISTING_HTML, 'https://www.sbtjapan.com/used-cars/cars-under-6000');
ok(Array.isArray(sbtPage.cars) && sbtPage.cars.length === 3, 'adapter returns {cars} like parseListingPage()');
ok(sbt.detailUrlFor(cards[0]) === cards[0].url, 'adapter uses the card URL for the detail page');
ok(sbt.parseDetail(DETAIL_HTML('AY5871'), cards[0].url).images.length === 5, 'adapter detail parse');

const goo = jpAdapter({ source: 'goonet', band: 'cheap' });
ok(goo.key === 'goonet' && goo.needsRelay === true, 'goo-net adapter still uses the relay');
ok(goo.listingUrlFor(1).includes('goo-net-exchange.com'), 'goo-net adapter builds the exchange URL');
ok(goo.detailUrlFor({ goonet_id: 'ABC12345' }) === detailUrlFor('ABC12345'), 'goo-net detail URL is unchanged');
ok(goo.parseListing('<html><body>no cars</body></html>', 'https://www.goo-net-exchange.com/').cars.length === 0,
  'goo-net adapter still returns {cars} (a stub page is zero cars, not a crash)');

// ---------------------------------------------------------------------------
console.log(`\njp-source: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
