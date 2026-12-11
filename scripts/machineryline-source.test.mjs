// MachineryLine adapter tests — the second (non-walled, priced) machinery source.
//
// The fixture mirrors the real category-page markup as it rendered on
// 2026-11-25 (excavators, c163): an <a> wrapping the photos, an <h3> title
// link, a $ price, the machine type, the year, running hours, the country and
// the seller. Nothing here fetches: the parsers are pure.
import {
  MACHINERYLINE_ORIGIN, MACHINERYLINE_CATEGORIES, machinerylineCategoryUrl, machinerylineCovers,
  machinerylineStockId, parseMachinerylineListing, parseMachinerylineDetail,
  parseMachinerylinePrice, parseMachinerylineHours, machinerylinePhotos
} from '../api/_machineryline.js';

let pass = 0, fail = 0;
const ok = (cond, name) => { if (cond) pass++; else { fail++; console.error('FAIL: ' + name); } };

const IMG = (id, n) => `https://img.linemedia.com/img/s/construction-equipment-tracked-excavator-Caterpillar-CAT-320GC---17514221${n}_common--${id}.jpg`;

const card = (id, title, price, type, year, hours, extra = '') => `
  <li class="product-item">
    <a href="https://machineryline.com/-/sale/tracked-excavators/Caterpillar/CAT-320GC--${id}">
      <img src="${IMG(id, 57608)}" alt="${title}">
      <img src="${IMG(id, 67376)}" alt="${title}">
    </a>
    <h3><a href="https://machineryline.com/-/sale/tracked-excavators/Caterpillar/CAT-320GC--${id}" title="${title}">${title}</a></h3>
    <p class="price">${price}</p>
    <p>${type}</p>
    <p>${year}</p>
    <p>${hours}</p>
    <p>Power90 kW (122.45 HP)Fueldiesel</p>
    <p>USA, Onalaska</p>
    <p>Shanghai Jiangchun Machinery Co., Ltd.</p>
    ${extra}
  </li>`;

const LISTING = `<html><body>
  <div class="filters"><a href="https://machineryline.com/-/excavators/new--c163st13177">new excavators</a></div>
  <ul class="results">
    ${card('25042511295329803100', 'Caterpillar CAT 320GC', '$58,000', 'Tracked excavator', '2019', '6,750 m/h')}
    ${card('24110411035779375800', 'Caterpillar 320D2L 320DL', '$25,000', 'Tracked excavator', '2024', '231 m/h')}
    ${card('24110411035779999999', 'Komatsu PC200-8', '€41,500', 'Tracked excavator', '2016', '9,100 m/h')}
    <li class="product-item"><h3><a href="https://machineryline.com/-/sale/tracked-excavators/Volvo/EC210--24110411035779111111">Volvo EC210</a></h3><p>Price on request</p></li>
  </ul>
</body></html>`;

// ---- categories: only what was verified live ------------------------------
ok(machinerylineCategoryUrl('excavators') === MACHINERYLINE_ORIGIN + '/-/excavators--c163', 'excavators URL');
ok(machinerylineCategoryUrl('loaders') === MACHINERYLINE_ORIGIN + '/-/construction-loaders--c179', 'loaders URL');
ok(machinerylineCategoryUrl('cranes') === MACHINERYLINE_ORIGIN + '/-/cranes--c119', 'cranes URL');
ok(machinerylineCategoryUrl('trucks') === null, 'an uncovered type returns null — never a substitute category');
ok(machinerylineCovers('excavators') && !machinerylineCovers('trucks'), 'coverage is stated, not assumed');
ok(Object.keys(MACHINERYLINE_CATEGORIES).length === 3, 'exactly the three verified categories are declared');

// ---- ids and fields -------------------------------------------------------
ok(machinerylineStockId('https://machineryline.com/-/sale/tracked-excavators/Caterpillar/CAT-320GC--25042511295329803100') === '25042511295329803100', 'ad id from the URL');
ok(machinerylineStockId('https://machineryline.com/-/excavators--c163') === null, 'a category URL has no ad id');
ok(parseMachinerylinePrice('$58,000')?.amount === 58000, 'USD price');
ok(parseMachinerylinePrice('€41,500')?.currency === 'EUR', 'EUR price keeps its currency');
ok(parseMachinerylinePrice('Price on request') === null, 'no price → null');
ok(parseMachinerylineHours('6,750 m/h') === 6750, 'running hours');
ok(parseMachinerylineHours('2019') === null, 'a year is not hours');

const photos = machinerylinePhotos(`<img src="${IMG('1', 111)}"><img src="${IMG('2', 222)}"><img src="${IMG('1', 111)}">`);
ok(photos.length === 2, 'every distinct image is collected; a repeated URL collapses (got ' + photos.length + ')');
ok(photos.every(u => u.startsWith('https://img.linemedia.com/')), 'photo URLs are absolute and usable');

// ---- the listing ----------------------------------------------------------
const cards = parseMachinerylineListing(LISTING, { type: 'excavators' });
ok(cards.length === 3, 'three PRICED ads are parsed; "price on request" and facet links are not ads (got ' + cards.length + ')');
const [first, second, third] = cards;
ok(first.source === 'machineryline' && first.source_id === '25042511295329803100', 'the ad carries its source and id');
ok(first.title === 'Caterpillar CAT 320GC' && first.brand === 'Caterpillar', 'title and brand');
ok(first.model === 'CAT 320GC', 'model is the rest of the title');
ok(first.year === 2019 && first.hours === 6750, 'year and running hours');
ok(first.price_usd === 58000 && first.price_text === 'USD 58000', 'USD price is usable as a number');
ok(third.currency === 'EUR' && third.price_usd === null, 'a EUR ad never pretends to be a USD price');
ok(first.images.length >= 2 && first.image === first.images[0], 'card photos, first is the cover');
ok(cards.every(c => !/\?c163/.test(c.url)), 'no category URL leaks into a card');
ok(cards.some(c => c.title === 'Komatsu PC200-8'), 'a non-Caterpillar ad is parsed too');

// ---- the detail page ------------------------------------------------------
const detailHtml = `<html><body>
  <h1>Caterpillar CAT 320GC tracked excavator</h1>
  ${[1, 2, 3].map(n => `<img src="${IMG('25042511295329803100', n)}">`).join('')}
  <p>$58,000</p><p>Tracked excavator</p><p>2019</p><p>6,750 m/h</p>
  <p>USA</p><p>Shanghai Jiangchun Machinery Co., Ltd.</p>
</body></html>`;
const detail = parseMachinerylineDetail(detailHtml, 'https://machineryline.com/-/sale/tracked-excavators/Caterpillar/CAT-320GC--25042511295329803100');
ok(detail.title === 'Caterpillar CAT 320GC tracked excavator', 'detail title');
ok(detail.country === 'USA', 'country');
ok(detail.price_usd === 58000, 'detail price');
ok(detail.images.length === 3, 'detail gallery');
ok(/Jiangchun/.test(detail.seller_internal_only || ''), 'the seller is captured for the desk (internal only)');

const bare = parseMachinerylineDetail('<html><body><h1>Komatsu PC200</h1></body></html>', '');
ok(!('price_usd' in bare) && !('images' in bare), 'a detail page with no price or photos omits them, never nulls them');

console.log(`\nmachineryline-source: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
