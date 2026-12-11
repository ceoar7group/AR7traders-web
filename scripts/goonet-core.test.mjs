#!/usr/bin/env node
// Regression tests for the goo-net scraper core (scripts/goonet-core.mjs).
// Run: node scripts/goonet-core.test.mjs
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  manToYen, yenToUsd, kmToNumber, seatsNumber, fullWidthToHalf,
  detectMake, detectModel, detectPrefecture, detectBody, detectFuel, bodyForModel,
  MODEL_BRAND, makeFromModel, TR_RE, isTransmissionValue, transmissionAfter,
  isColourValue, colourAfter,
  extractStockFromUrl, extractCarImages, extendGallery,
  parseListingPage, parseDetailPage, mergeCardAndDetail, qualityScore,
  isDelistedPage, listingPageUrlFor, after, numberAfter, ratingAfter,
  BRAND_MAP, MODEL_MAP,
  countSpreadLinks, countDomCarLinks, looksLikeStub, botGateMarkers, pageDiagnostics, fetchPage, resetFetchState,
  relayBaseUrl, relayApiKey, relayEngine, relayProxy, relayRequestHeaders, relayFailureReason,
  llmConfigured, extractCardsWithLlm, markupSample, EVIDENCE_SAMPLE_BYTES,
  rawYen, priceTextToYen,
  FALLBACK_SEARCH_URL, JINA_RELAY, UA,
  decodeHtmlBytes, sniffCharset, charsetFromContentType, charsetFromMeta, supportedCharset,
  normalizeCharsetLabel, isUtf8Bytes, bomCharset, firstIndexOutsideScripts,
  scanCarLinks, parseJsonLdCarItems, normalizeCarUrl,
  buildParserDiagnostic, buildLlmCardWindows, scrubSecrets, structuredDataSample,
  parseGoonetCarUrl, parseGoonetCarUrls, GOONET_CAR_HOSTS,
  DEFAULT_SEARCH_URL, EXCHANGE_BASE, EXCHANGE_HOST, EXCHANGE_PAGE_SIZE,
  countExchangeCarLinks, parseExchangeListingPage, parseExchangeDetailPage,
  makeFromExchangeSlug, modelFromExchangeSlug, exchangeCarImages, translateSearchUrl,
  carPriceJpy, applyExchangePriceFilter, filterAndSortCarsByPrice,
  parseCarKeyword, modelSlug
} from './goonet-core.mjs';
import { legacyEncoder, byteResponse } from './legacy-jp.mjs';

const eucJp = legacyEncoder('euc-jp');
const shiftJis = legacyEncoder('shift_jis');

// Rough page text without markup, used only to prove the old detection path
// really did see another brand.
function stripTextOf(html) {
  return String(html).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
}

let pass = 0, fail = 0;
function ok(cond, name) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.error('  ✗ ' + name); }
}
function eq(a, b, name) {
  const same = JSON.stringify(a) === JSON.stringify(b);
  if (same) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.error(`  ✗ ${name}\n      expected ${JSON.stringify(b)}\n      received ${JSON.stringify(a)}`); }
}

// ---- Price / mileage / number helpers -------------------------------------
eq(manToYen('34.8万円'), 348000, 'manToYen 34.8万円');
eq(manToYen('311万円'), 3110000, 'manToYen 311万円');
eq(manToYen('6,200円'), null, 'manToYen rejects plain yen amounts');
eq(yenToUsd(348000), 2366, 'yenToUsd at default 0.0068');
eq(kmToNumber('13.8万km'), '138000', 'kmToNumber 13.8万km');
eq(kmToNumber('1.3万km'), '13000', 'kmToNumber 1.3万km');
eq(kmToNumber('45,000km'), '45000', 'kmToNumber plain km');
eq(seatsNumber('５名'), 5, 'seatsNumber full-width');
eq(fullWidthToHalf('５名'), '5名', 'fullWidthToHalf');

// ---- Brand / model detection ----------------------------------------------
eq(detectMake('日産'), 'Nissan', 'detectMake Nissan');
eq(detectMake('トヨタ'), 'Toyota', 'detectMake Toyota');
eq(detectMake('マツダ'), 'Mazda', 'detectMake Mazda');
eq(detectMake('BMW'), 'BMW', 'detectMake BMW latin');
ok(!detectMake('スーパーカー'), 'detectMake unknown → null');
eq(detectModel('ノート ｅ－パワー　Ｘ　６ヶ月走行距離無制限保証付', 'Nissan'), 'Note', 'detectModel Note');
eq(detectModel('アルファード ２．５Ｓ　Ｃパッケージ　６…', 'Toyota'), 'Alphard', 'detectModel Alphard');
eq(detectModel('ＣＸ－３ ＸＤ　ツーリング　６速マニュアル', 'Mazda'), 'CX-3', 'detectModel CX-3');
eq(detectPrefecture('住所：岐阜県可児市土田２５４５－２９３'), '岐阜県', 'detectPrefecture Gifu');
eq(detectBody('ミニバン・ワンボックス'), 'MPV', 'detectBody MPV');
eq(detectFuel('ハイブリッド'), 'Hybrid', 'detectFuel Hybrid');

// ---- Gallery helpers -------------------------------------------------------
eq(extendGallery(['https://picture1.goo-net.com/020/0208975/Q/0208975A20260628D00201.jpg',
  'https://picture1.goo-net.com/020/0208975/Q/0208975A20260628D00203.jpg']).length, 2,
  'extendGallery leaves sparse sets alone');
eq(extendGallery(['https://picture1.goo-net.com/020/0208975/Q/0208975A20260628D00201.jpg',
  'https://picture1.goo-net.com/020/0208975/Q/0208975A20260628D00202.jpg',
  'https://picture1.goo-net.com/020/0208975/Q/0208975A20260628D00203.jpg',
  'https://picture1.goo-net.com/020/0208975/Q/0208975A20260628D00204.jpg']).length, 4,
  'extendGallery keeps dense sets');
eq(extractStockFromUrl('https://www.goo-net.com/usedcar/spread/goo/15/988026062900208975002.html'),
  '988026062900208975002', 'extractStockFromUrl');
eq(listingPageUrlFor('https://www.goo-net.com/usedcar/price-100-300/', 1),
  'https://www.goo-net.com/usedcar/price-100-300/', 'page 1 → base URL');
eq(listingPageUrlFor('https://www.goo-net.com/usedcar/price-100-300/', 2),
  'https://www.goo-net.com/usedcar/price-100-300/index-2.html', 'page 2 → index-2');

// ---- Listing page parse ----------------------------------------------------
const listingHtml = `
<html><body>
<div class="searchResult">
  <a href="https://www.goo-net.com/usedcar/spread/goo/15/988026062900208975002.html"><img src="https://picture1.goo-net.com/9880260629/00208975/J/98802606290020897500200.jpg"></a>
  <a href="https://www.goo-net.com/usedcar/spread/goo/15/988026062900208975002.html#2"><img src="https://picture1.goo-net.com/020/0208975/Q/0208975A20260628D00201.jpg"></a>
  <a href="https://www.goo-net.com/usedcar/spread/goo/15/988026062900208975002.html#3"><img src="https://picture1.goo-net.com/020/0208975/Q/0208975A20260628D00202.jpg"></a>
  <p>日産</p>
  <h3><a href="https://www.goo-net.com/usedcar/spread/goo/15/988026062900208975002.html">ノート ｅ－パワー　Ｘ　６ヶ月走行距離無制限保証付　メモリーナビ</a></h3>
  <p>支払総額(税込)(リ済込)</p><p>43.1万円</p>
  <p>車両本体価格(税込)</p><p>34.8万円</p>
  <p>年式2018年</p><p>走行距離13.8万km</p><p>車検2028年4月</p><p>修復歴なし</p>
  <p>排気量1200cc</p><p>ミッションAT</p>
  <p>外装 <span>4</span></p><p>内装 <span>4</span></p>
  <p>住所：岐阜県可児市</p>
</div>
<div class="searchResult">
  <a href="https://www.goo-net.com/usedcar/spread/goo/15/988026081900208975001.html"><img src="https://picture1.goo-net.com/9880260819/00208975/J/98802608190020897500100.jpg"></a>
  <a href="https://www.goo-net.com/usedcar/spread/goo/15/988026081900208975001.html#2"><img src="https://picture1.goo-net.com/020/0208975/Q/0208975A20260628D00101.jpg"></a>
  <a href="https://www.goo-net.com/usedcar/spread/goo/15/988026081900208975001.html#3"><img src="https://picture1.goo-net.com/020/0208975/Q/0208975A20260628D00102.jpg"></a>
  <p>ホンダ</p>
  <h3><a href="https://www.goo-net.com/usedcar/spread/goo/15/988026081900208975001.html">Ｎ－ＢＯＸ Ｇ　ＳＳパッケージ</a></h3>
  <p>車両本体価格(税込)</p><p>44.8万円</p>
  <p>年式2014年</p><p>走行距離7.1万km</p><p>排気量660cc</p><p>ミッションCVT</p>
</div>
</body></html>`;
const page = parseListingPage(listingHtml, 'https://www.goo-net.com/usedcar/price-100-300/');
eq(page.cars.length, 2, 'listing page parses 2 cards');
const c1 = page.cars[0];
eq(c1.make, 'Nissan', 'card 1 make');
eq(c1.model, 'Note', 'card 1 model');
eq(c1.year, 2018, 'card 1 year');
eq(c1.km, '138000', 'card 1 km');
eq(c1.price_jpy, 348000, 'card 1 price_jpy (本体価格 wins)');
eq(c1.tr, 'AT', 'card 1 transmission');
eq(c1.eng, '1,200cc', 'card 1 engine formatted');
eq(c1.location, '岐阜県', 'card 1 location');
eq(c1.ext_rating, 4, 'card 1 exterior rating');
eq(c1.int_rating, 4, 'card 1 interior rating');
ok(c1.photo_count >= 3, 'card 1 has thumbnails');
ok(c1.url.includes('988026062900208975002.html'), 'card 1 url');

// ---- Live capture: goo-net listing page as served on 2026-08-31 -------------
// scripts/fixtures/goonet-listing-live.html is a trimmed copy of a real
// /usedcar/price-100-300/index-2.html. It carries the shapes the synthetic
// fixture above does not: a bare "年式2019後", a "車検車検整備付" label, an
// in-card shop block, and a shop logo under /shop/.../S/.
const liveHtml = readFileSync(fileURLToPath(new URL('./fixtures/goonet-listing-live.html', import.meta.url)), 'utf8');
const live = parseListingPage(liveHtml, 'https://www.goo-net.com/usedcar/price-100-300/index-2.html');
eq(live.cars.length, 3, 'live listing page parses all 3 cards');
const live1 = live.cars[0];
eq(live1.make, 'Mazda', 'live card 1 make');
eq(live1.model, 'Atenza', 'live card 1 model (アテンザ → Atenza)');
eq(live1.year, 2019, 'live card 1 year parses from the bare "年式2019後"');
eq(live1.km, '47000', 'live card 1 mileage');
eq(live1.price_jpy, 1999000, 'live card 1 uses 車両本体価格, not 支払総額');
eq(live1.eng, '2,200cc', 'live card 1 engine');
eq(live1.location, '愛知県', 'live card 1 prefecture comes from the shop address');
eq(live1.repair_history, 'No', 'live card 1 repair history');
ok(!live1.images.some(u => u.includes('/shop/') || /\/[PS]\//.test(u)), 'live card 1 excludes the shop logo');
eq(live1.photo_count, 4, 'live card 1 counts its 4 real photos');
const live2 = live.cars[1];
eq(live2.year, 2017, 'live card 2 year');
eq(live2.model, 'Corolla Fielder', 'live card 2 model (カローラフィールダー → Corolla Fielder)');
eq(live2.km, '94000', 'live card 2 mileage parsed past "車検車検整備付"');
eq(live.cars[2].year, 2022, 'live card 3 year');
eq(live.cars[2].model, 'N-BOX', 'live card 3 model');
ok(live.cars.every(c => qualityScore(c, { minPhotos: 4 }).reasons.every(r => !r.startsWith('no/old year'))),
  'no live card is rejected for a missing year');
eq(detectModel('カローラクロス Ｚ', 'Toyota'), 'Corolla Cross', 'longest model name wins over its prefix');
eq(detectModel('ランドクルーザープラド ＴＸ', 'Toyota'), 'Land Cruiser Prado', 'プラド is not shadowed by ランドクルーザー');

// ---- Detail page parse -----------------------------------------------------
const detailHtml = `
<html><head><title>日産 ノート</title></head><body>
<h1>日産 ノート ｅ－パワー　Ｘ　６ヶ月走行距離無制限保証付　メモリーナビ（岐阜県）の中古車販売情報</h1>
<img src="https://picture1.goo-net.com/9880260629/00208975/J/98802606290020897500200.jpg">
<img src="https://picture1.goo-net.com/020/0208975/Q/0208975A20260628D00201.jpg">
<img src="https://picture1.goo-net.com/020/0208975/Q/0208975A20260628D00202.jpg">
<img src="https://picture1.goo-net.com/020/0208975/Q/0208975A20260628D00203.jpg">
<img src="https://picture1.goo-net.com/020/0208975/Q/0208975A20260628D00204.jpg">
<img src="https://picture1.goo-net.com/020/0208975/Q/0208975A20260628D00205.jpg">
<table>
<tr><th>走行距離</th><td>13.8万km</td><th>修復歴</th><td>なし</td></tr>
<tr><th>登録済未使用車</th><td>－</td><th>禁煙車</th><td>○</td></tr>
</table>
<table>
<tr><th>年式(初度登録)</th><td>2018(平成30)年</td><th>ハンドル</th><td>右</td></tr>
<tr><th>排気量</th><td>1200cc</td><th>乗車定員</th><td>５名</td></tr>
<tr><th>駆動方式</th><td>2WD</td><th>燃料</th><td>ハイブリッド</td></tr>
<tr><th>ドア</th><td>5D</td><th>ミッション</th><td>AT</td></tr>
<tr><th>車体色</th><td>ブリリアントホワイトパール</td><th>車台番号下３桁</th><td>276</td></tr>
</table>
</body></html>`;
const d = parseDetailPage(detailHtml, 'https://www.goo-net.com/usedcar/spread/goo/15/988026062900208975002.html');
eq(d.make, 'Nissan', 'detail make');
eq(d.year, 2018, 'detail year');
eq(d.km, '138000', 'detail km');
eq(d.fuel, 'Hybrid', 'detail fuel');
eq(d.body, 'Hatchback', 'detail body derived from the model map (real goo-net pages print no ボディタイプ row)');
eq(d.st, 'RHD', 'detail steering 右');
eq(d.drv, '2WD', 'detail drivetrain');
eq(d.eng, '1,200cc', 'detail engine');
eq(d.seats, 5, 'detail seats');
eq(d.tr, 'AT', 'detail transmission');
eq(d.col, 'ブリリアントホワイトパール', 'detail colour');
eq(d.repair_history, 'No', 'detail repair history なし');
ok(d.photo_count >= 5, 'detail photo count from gallery');

// ---- Body derivation from the model map -------------------------------------
eq(bodyForModel('プリウス'), 'Sedan', 'bodyForModel: Prius is a Sedan');
eq(bodyForModel('ランドクルーザープラド'), 'SUV', 'bodyForModel: longest match wins (Prado, not Land Cruiser)');
eq(bodyForModel('Ｎ－ＢＯＸ'), 'Kei', 'bodyForModel: N-BOX is a Kei');
eq(bodyForModel('全然知らない車'), null, 'bodyForModel: unknown model stays null so the gate skips the car');
eq(bodyForModel(''), null, 'bodyForModel: empty input is null');

// ---- Make detection: the <h1> beats navigation text -------------------------
// Captured from a live page (2026-10): the nav names other brands, the card
// said Honda, and the imported car was stored as NISSAN.
eq(makeFromModel('Ｎ－ＢＯＸ カスタム Ｌ'), 'Honda', 'makeFromModel: N-BOX is a Honda');
eq(makeFromModel('ランドクルーザー ２５０ ＶＸ'), 'Toyota', 'makeFromModel: Land Cruiser is a Toyota');
eq(makeFromModel('ＣＸ－５ ＸＤ'), 'Mazda', 'makeFromModel: CX-5 is a Mazda');
eq(makeFromModel('全然知らない車'), null, 'makeFromModel: unknown model stays null (never a guess)');
eq(makeFromModel(''), null, 'makeFromModel: empty input is null');
eq(MODEL_BRAND['Ｎ－ＢＯＸ'], 'Honda', 'MODEL_BRAND maps N-BOX to Honda');

const navContaminated = `<!doctype html><html><head><title>中古車検索</title></head><body>
<header><nav><a>日産</a><a>トヨタ</a><a>マツダ</a><a>スズキ</a><a>BMW</a></nav></header>
<div class="detail"><h1>ホンダ　Ｎ－ＢＯＸ カスタム Ｌ</h1>
<img src="https://picture1.goo-net.com/7000000000/30260101/J/x00.jpg" alt="ホンダ N-BOX カスタム L 中古車">
<table>
<tr><th>年式(初度登録)</th><td>2021(令和3)年</td><th>ハンドル</th><td>右</td></tr>
<tr><th>ミッション</th><td>CVT パワーステアリングＨ　エアコン</td><th>車体色</th><td>ブラックマイカパワーステアリングＨ</td></tr>
<tr><th>燃料</th><td>ガソリン</td><th>排気量</th><td>660cc</td></tr>
<tr><th>駆動方式</th><td>2WD</td><th>乗車定員</th><td>４名</td></tr>
<tr><th>走行距離</th><td>2.3万km</td><th>修復歴</th><td>なし</td></tr>
</table></div></body></html>`;
const navDetail = parseDetailPage(navContaminated, 'https://www.goo-net.com/usedcar/spread/goo/15/988026062900208975003.html');
eq(navDetail.make, 'Honda', 'nav-contaminated detail: the <h1> brand wins over 日産 in the navigation');
eq(navDetail.model, 'N-BOX', 'nav-contaminated detail: model still parses');
eq(navDetail.tr, 'CVT', 'nav-contaminated detail: transmission does not swallow パワーステアリングＨ');
eq(navDetail.col, 'ブラックマイカ', 'nav-contaminated detail: colour does not swallow パワーステアリングＨ');

// The <h1> carries no brand, so the model→brand cross-check has to answer.
const modelOnlyH1 = navContaminated.replace('<h1>ホンダ　Ｎ－ＢＯＸ カスタム Ｌ</h1>', '<h1>Ｎ－ＢＯＸ カスタム Ｌ</h1>');
eq(parseDetailPage(modelOnlyH1, 'https://www.goo-net.com/usedcar/spread/goo/15/988026062900208975003.html').make, 'Honda',
  'nav-contaminated detail: model→brand cross-check names Honda when the <h1> omits the brand');
ok(detectMake(stripTextOf(navContaminated)) !== 'Honda',
  'sanity: the raw page text alone would not have named Honda (the old bug)');

// ---- Spec values must look like the field ----------------------------------
eq(TR_RE.test('AT'), true, 'TR_RE accepts AT');
eq(TR_RE.test('６ＭＴ'), true, 'TR_RE accepts full-width 6MT');
ok(!TR_RE.test('パワーステアリングＨ'), 'TR_RE rejects a feature-list word');
eq(isTransmissionValue('ＡＴ'), true, 'isTransmissionValue normalises full-width AT');
eq(isTransmissionValue('SEAT'), false, 'isTransmissionValue does not read AT out of SEAT');
eq(transmissionAfter('ミッション６ＭＴパワーステアリングＨ エアコン'), '6MT',
  'transmissionAfter reads 6MT before the equipment list');
eq(transmissionAfter('ミッション パワーステアリングＨ. エアコン'), null,
  'transmissionAfter invents nothing when the page states no transmission');
eq(transmissionAfter('ミッション パワーステアリングＨ. その他 ミッション 4速AT'), '4速AT',
  'transmissionAfter falls back to a bounded spec-region match');
eq(colourAfter('車体色ブラックマイカパワーステアリングＨ'), 'ブラックマイカ',
  'colourAfter cuts the equipment word off the colour');
eq(colourAfter('車体色 パワーステアリングＨ'), null, 'colourAfter invents nothing');
ok(isColourValue('ブリリアントホワイトパール'), 'isColourValue accepts a pearl colour');
ok(!isColourValue('パワーステアリングＨ'), 'isColourValue rejects a feature word');

// ---- Merge + quality gate --------------------------------------------------
const merged = mergeCardAndDetail(c1, d);
eq(merged.fuel, 'Hybrid', 'merge takes detail fuel');
eq(merged.price_jpy, 348000, 'merge keeps card price when detail lacks one');
const q = qualityScore(merged, { minPhotos: 5 });
ok(q.pass, 'quality gate passes with 5+ photos and complete data');
ok(q.score >= 60, 'quality score is high for a clean car');
eq(q.photo_count, merged.photo_count, 'quality gate reports photo count');

// ---- Delist detection ------------------------------------------------------
ok(isDelistedPage({ status: 404 }), 'delist: HTTP 404');
ok(isDelistedPage({ status: 200, html: 'ページが見つかりません。　Not,found.' }), 'delist: not-found page text');
ok(isDelistedPage({ status: 200, html: 'このクルマは2026/08/29まで掲載されていた車両です' }), 'delist: end-of-listing notice');
ok(!isDelistedPage({ status: 200, html: '<h1>日産 ノート</h1>' }), 'not delisted: live page');
ok(!isDelistedPage({ status: 0, html: '' }), 'not delisted: network failure (never unpublish on a hiccup)');

// ---- Small helpers ---------------------------------------------------------
eq(after('年式2018年 走行距離13.8万km', '年式'), '2018年', 'after() year');
eq(numberAfter('年式2018年', '年式'), 2018, 'numberAfter() year');
// Formats seen on live goo-net cards (captured 2026-08-31). A bare "2019後"
// used to parse as null, and a car with no year never passes the quality gate.
eq(numberAfter('年式2019後 走行距離4.7万km', '年式'), 2019, 'numberAfter() bare "年式2019後" from a live listing card');
eq(numberAfter('年式2017(平29) 走行距離9.4万km', '年式'), 2017, 'numberAfter() era-suffixed year');
eq(numberAfter('年式(初度登録)2022年11月', '年式(初度登録)'), 2022, 'numberAfter() detail-page first-registration year');
eq(numberAfter('年式 指定なし 走行距離', '年式'), null, 'numberAfter() ignores the search-form year selector');
eq(numberAfter('年式20199 走行距離', '年式'), null, 'numberAfter() does not clip a 5-digit number into a year');
eq(ratingAfter('外装 4 内装 4', '外装'), 4, 'ratingAfter() exterior');
eq(ratingAfter('外装 **4**内装 **4**', '内装'), 4, 'ratingAfter() interior in bold-markdown text');
ok(Object.keys(BRAND_MAP).length > 30, 'brand map is populated');
ok(Object.keys(MODEL_MAP).length > 40, 'model map is populated');

// ---- Bot gate: stub detection ----------------------------------------------
const spread = n => `<a href="https://www.goo-net.com/usedcar/spread/goo/15/70010021803026041800${n}.html">car</a>`;
const stubHtml = `<html><body>${spread(1)}</body></html>`;
const realHtml = `<html><body>${spread(1)}${spread(2)}${spread(3)}<p>年式2018年</p></body></html>`;

eq(countSpreadLinks(stubHtml), 1, 'countSpreadLinks counts the single stub link');
eq(countSpreadLinks(realHtml), 3, 'countSpreadLinks counts unique cards');
eq(countSpreadLinks(`${spread(1)}${spread(1)}`), 1, 'countSpreadLinks de-duplicates repeated links');
eq(countSpreadLinks(''), 0, 'countSpreadLinks on empty html');
ok(looksLikeStub(stubHtml), 'looksLikeStub: 1 card link is a stub');
ok(looksLikeStub(''), 'looksLikeStub: empty page is a stub');
ok(!looksLikeStub(realHtml), 'looksLikeStub: real listing page is not a stub');
// Marker wording is diagnostics only — it must never overrule a page that
// plainly contains results. Regression guard for the live false positive: a
// 1.1 MB goo-net page with 50 car links matched "cookie"/"Cookie", was called
// a stub, wasted a relay round-trip, and was reported as blocked:true.
ok(!looksLikeStub(realHtml + 'アクセスが集中しています'), 'looksLikeStub: gate wording cannot overrule real car links');
ok(!looksLikeStub(realHtml + 'Please enable cookie support'), 'looksLikeStub: cookie boilerplate cannot overrule real car links');
ok(!looksLikeStub(realHtml + 'utilized please verify reCAPTCHA captcha'),
  'looksLikeStub: no generic English marker can overrule real car links');
ok(!looksLikeStub(`<html><body>${Array.from({ length: 50 }, (_, i) => spread(i)).join('')} Cookie conditions</body></html>`),
  'looksLikeStub: the 50-link page from the live incident is not a stub');

// With nothing to read, the page is thin regardless of wording, and the gate's
// own words are reported so the caller can name the cause.
ok(looksLikeStub(stubHtml + 'Cookie conditions'), 'looksLikeStub: a 1-link page is thin whatever it says');
eq(botGateMarkers(realHtml).length, 0, 'botGateMarkers: a clean page carries no gate wording');
eq(botGateMarkers(stubHtml + 'アクセスが集中しています').length, 1, 'botGateMarkers: reports the gate wording it saw');
ok(botGateMarkers(stubHtml + 'Cookie conditions').length === 0,
  'botGateMarkers: cookie boilerplate is not gate evidence');

const diag = pageDiagnostics(stubHtml);
eq(diag.spreadLinks, 1, 'pageDiagnostics reports spread link count');
ok(diag.stub === true, 'pageDiagnostics flags a stub');
ok(diag.contentLength > 0, 'pageDiagnostics reports content length');
eq(pageDiagnostics(realHtml).markers, [], 'pageDiagnostics: no markers on a clean page');

eq(FALLBACK_SEARCH_URL, 'https://www.goo-net-exchange.com/php/search/summary.php?b_to_b_price_max=1000000',
  'fallback search url is the exchange under-¥1M search (the domestic host drops datacenter connections — probe 2026-11-04)');
eq(JINA_RELAY, 'https://r.jina.ai/', 'jina relay base');

// ---- fetchPage: cookies, headers, relay fallback ---------------------------
const realFetch = global.fetch;
// The mock hands out BYTES and exposes arrayBuffer(), like a real Response.
// text() deliberately keeps the fetch spec's behaviour (UTF-8 decode, header
// charset ignored) so a test can see the corruption production saw.
function mockFetch(handler) {
  const calls = [];
  global.fetch = async (url, opts = {}) => {
    calls.push({ url: String(url), headers: opts.headers || {} });
    const r = handler(String(url), opts) || {};
    if (r.throw) throw r.throw;
    const bytes = r.bytes instanceof Uint8Array
      ? r.bytes
      : new TextEncoder().encode(String(r.body ?? ''));
    const contentType = r.contentType === undefined ? 'text/html; charset=utf-8' : r.contentType;
    return {
      ok: (r.status || 200) < 400,
      status: r.status || 200,
      url: r.finalUrl || String(url),
      headers: {
        get: k => {
          const name = String(k).toLowerCase();
          if (name === 'set-cookie') return r.setCookie || null;
          if (name === 'content-type') return contentType;
          return null;
        }
      },
      arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
      text: async () => new TextDecoder('utf-8').decode(bytes)
    };
  };
  return calls;
}

const listUrl = 'https://www.goo-net.com/usedcar/price--100/';

// 1) direct fetch already good → no relay
resetFetchState();
let calls = mockFetch(u => (u === 'https://www.goo-net.com/' ? { body: 'home', setCookie: 'sid=abc; Path=/' } : { body: realHtml }));
let r = await fetchPage(listUrl, { timeoutMs: 2000 });
ok(r.ok && r.via === 'direct', 'fetchPage keeps the direct response when it is real');
ok(calls[0].url === 'https://www.goo-net.com/', 'fetchPage warms up against the goo-net homepage first');
ok(calls[1].headers['User-Agent'] === UA, 'fetchPage sends a browser User-Agent');
ok(calls[1].headers['Referer'] === 'https://www.goo-net.com/', 'fetchPage sends the goo-net Referer');
ok(String(calls[1].headers['Cookie']).includes('sid=abc'), 'fetchPage replays cookies captured at warm-up');
ok(Boolean(calls[1].headers['Accept-Language']), 'fetchPage sends Accept-Language');
ok(!calls.some(c => c.url.startsWith(JINA_RELAY)), 'no relay call when the direct page is fine');

// warm-up happens once per run
const before = calls.length;
await fetchPage(listUrl, { timeoutMs: 2000 });
ok(calls.filter(c => c.url === 'https://www.goo-net.com/').length === 1, 'warm-up runs only once per process');
ok(calls.length > before, 'second fetchPage still fetched the page');

// 2) stub → relay with more cards wins
resetFetchState();
calls = mockFetch(u => {
  if (u === 'https://www.goo-net.com/') return { body: 'home' };
  if (u.startsWith(JINA_RELAY)) return { body: realHtml };
  return { body: stubHtml };
});
r = await fetchPage(listUrl, { timeoutMs: 2000 });
eq(r.via, 'relay', 'stub response is retried through the relay');
ok(r.html.includes('年式'), 'relayed html replaces the stub');
ok(r.directDiagnostics.stub === true, 'relay result reports the direct diagnostics');
const relayCall = calls.find(c => c.url.startsWith(JINA_RELAY));
eq(relayCall.url, JINA_RELAY + listUrl, 'relay fetches the same url');
eq(relayCall.headers['X-Return-Format'], 'html', 'relay asks for html');
eq(relayCall.headers['X-Cache-Tolerance'], '900', 'relay accepts a recent cached crawl instead of forcing a cold one');
ok(!relayCall.headers['X-No-Cache'], 'relay no longer discards the cache (that forced a 20s cold crawl every run)');
eq(relayCall.headers['X-Respond-Timing'], 'html', 'relay snapshots the raw HTML without waiting for render/network-idle');
eq(relayCall.headers['X-Engine'], 'curl', 'relay uses the plain-HTTP engine, never the headless-browser render queue');
eq(relayCall.headers['X-With-Links-Summary'], 'false', 'relay skips the links summary');
ok(!relayCall.headers['X-Proxy'], 'proxy routing is a keyed-tier feature: not requested without a key');
ok(!relayCall.headers['Cookie'], 'goo-net cookies are not leaked to the relay host');

// 3) relay no better → keep the direct response
resetFetchState();
calls = mockFetch(u => (u === 'https://www.goo-net.com/' ? { body: 'home' } : { body: stubHtml }));
r = await fetchPage(listUrl, { timeoutMs: 2000 });
eq(r.via, 'direct', 'relay result is ignored when it has no more cars');
ok(calls.some(c => c.url.startsWith(JINA_RELAY)), 'relay was still attempted');

// 4) 404 pages are never relayed (delist detection must stay honest)
resetFetchState();
calls = mockFetch(u => (u === 'https://www.goo-net.com/' ? { body: 'home' } : { status: 404, body: 'ページが見つかりません' }));
r = await fetchPage('https://www.goo-net.com/usedcar/spread/goo/15/988026062900208975002.html', { timeoutMs: 2000 });
eq(r.status, 404, 'fetchPage reports 404');
ok(!calls.some(c => c.url.startsWith(JINA_RELAY)), '404 is not sent to the relay');
ok(isDelistedPage(r), '404 result still detected as delisted');

// 5) non-goo-net hosts get no cookies / referer
resetFetchState();
calls = mockFetch(() => ({ body: 'ok' }));
await fetchPage('https://example.com/page', { timeoutMs: 2000 });
ok(calls.length === 1 && calls[0].url === 'https://example.com/page', 'no warm-up for other hosts');
ok(!calls[0].headers['Cookie'] && !calls[0].headers['Referer'], 'cookies/referer scoped to goo-net only');

// 6) the connection itself fails (reset / refused — what a bot-filtered
//    datacenter IP gets). This must still try the relay: bailing out here is
//    exactly how the importer came to import nothing on Vercel.
resetFetchState();
calls = mockFetch(u => {
  if (u === 'https://www.goo-net.com/') return { body: 'home' };
  if (u.startsWith(JINA_RELAY)) return { body: realHtml };
  throw Object.assign(new Error('fetch failed'), { cause: { code: 'ECONNRESET' } });
});
r = await fetchPage(listUrl, { timeoutMs: 2000 });
ok(r.ok && r.via === 'relay', 'a refused connection is retried through the relay');
ok(calls.some(c => c.url === JINA_RELAY + listUrl), 'the relay was asked for the same listing url');
ok(r.html.includes('年式'), 'the relayed page replaces the failed direct response');
eq(r.diagnostics.relayAttempted, undefined, 'a successful relay is not reported as merely attempted');
eq(r.diagnostics.error, 'fetch failed', 'the report still names the direct failure');

// 7) connection fails AND the relay cannot help → honest failure, relay recorded
resetFetchState();
calls = mockFetch(u => {
  if (u === 'https://www.goo-net.com/') return { body: 'home' };
  if (u.startsWith(JINA_RELAY)) return { status: 500, body: '' };
  throw new Error('fetch failed');
});
r = await fetchPage(listUrl, { timeoutMs: 2000 });
ok(!r.ok && r.status === 0, 'an unreachable goo-net still reports a failed fetch');
ok(r.diagnostics.relayAttempted === true, 'the report records that the relay was tried');
ok(calls.some(c => c.url.startsWith(JINA_RELAY)), 'the relay really was called before giving up');
// 2026-11-25: the ladder gained a keyless tier after the keyed rungs refuse
// (the owner's reader balance went negative). The message still leads with
// both keyed rungs; the free attempts are appended, never substituted.
ok(String(r.diagnostics.relayError).startsWith('fast engine: HTTP 500 — browser engine: HTTP 500'),
  'the failure names BOTH keyed rungs of the relay ladder');
ok(!/free reader .*: HTTP 200/.test(String(r.diagnostics.relayError)), 'and never claims a free reader succeeded');

// 7a2) the relay's refusal body is read, not discarded: Jina's 422 carries
//      the actual reason as JSON, and the owner notice must show it.
eq(relayFailureReason(JSON.stringify({ readableMessage: 'AssertionFailureError: the crawler could not read the page' })),
  'AssertionFailureError: the crawler could not read the page', 'a JSON readableMessage is surfaced verbatim');
eq(relayFailureReason('{"message":"quota exhausted"}'), 'quota exhausted', 'plain message fields work too');
eq(relayFailureReason('<html><body>Service unavailable</body></html>'), 'Service unavailable', 'an HTML body is tag-stripped');
eq(relayFailureReason(''), '', 'an empty body stays empty');
ok(relayFailureReason('x'.repeat(500)).length <= 160, 'the reason is capped to one notice-sized line');

resetFetchState();
calls = mockFetch(u => {
  if (u === 'https://www.goo-net.com/') return { body: 'home' };
  if (u.startsWith(JINA_RELAY)) return { status: 422, body: JSON.stringify({ readableMessage: 'AssertionFailureError: target denied' }), contentType: 'application/json' };
  throw new Error('fetch failed');
});
r = await fetchPage(listUrl, { timeoutMs: 2000 });
ok(String(r.diagnostics.relayError).startsWith(
  'fast engine: HTTP 422 (AssertionFailureError: target denied) — browser engine: HTTP 422 (AssertionFailureError: target denied)'),
  'both keyed rungs report the relay-stated reason, not a bare status code');

// 7b) the relay engine ladder: goo-net refuses the fast no-JS engine with a
//     422, so the relay climbs to the browser engine with the time it saved.
//     This is the exact production failure of 2026-11-04 ("Relay: HTTP 422").
resetFetchState();
let relayHits = [];
calls = mockFetch((u, opts) => {
  if (u === 'https://www.goo-net.com/') return { body: 'home' };
  if (u.startsWith(JINA_RELAY)) {
    relayHits.push((opts.headers || {})['X-Engine']);
    return relayHits.length === 1 ? { status: 422 } : { body: realHtml };
  }
  throw new Error('fetch failed');
});
r = await fetchPage(listUrl, { timeoutMs: 2000 });
ok(r.ok && r.via === 'relay', 'a 422-refused fast engine is rescued by the browser rung');
eq(relayHits, ['curl', 'browser'], 'the ladder tries the fast engine first, then the browser');
ok(r.html.includes('年式'), 'the browser rung page is what the caller parses');

// 7c) a short relay budget leaves no room to climb — one rung, honest story
resetFetchState();
relayHits = [];
calls = mockFetch((u, opts) => {
  if (u === 'https://www.goo-net.com/') return { body: 'home' };
  if (u.startsWith(JINA_RELAY)) { relayHits.push((opts.headers || {})['X-Engine']); return { status: 422 }; }
  throw new Error('fetch failed');
});
r = await fetchPage(listUrl, { timeoutMs: 2000, relayTimeoutMs: 2000 });
eq(relayHits, ['curl'], 'with 2s of relay budget only the fast rung runs');
ok(String(r.diagnostics.relayError).includes('no time left for the browser engine'),
  'the report says why the browser rung was skipped');

// 7d) GOONET_RELAY_ENGINE=browser makes the browser the one and only rung
resetFetchState();
process.env.GOONET_RELAY_ENGINE = 'browser';
relayHits = [];
calls = mockFetch((u, opts) => {
  if (u === 'https://www.goo-net.com/') return { body: 'home' };
  if (u.startsWith(JINA_RELAY)) { relayHits.push((opts.headers || {})['X-Engine']); return { body: realHtml }; }
  throw new Error('fetch failed');
});
r = await fetchPage(listUrl, { timeoutMs: 2000 });
ok(r.ok && r.via === 'relay' && String(relayHits) === 'browser', 'a pinned browser engine is used directly, no ladder');
delete process.env.GOONET_RELAY_ENGINE;

// 8) allowRelay: false (delist checks) must not dial the relay on a dead socket
resetFetchState();
calls = mockFetch(u => {
  if (u === 'https://www.goo-net.com/') return { body: 'home' };
  throw new Error('fetch failed');
});
r = await fetchPage('https://www.goo-net.com/usedcar/spread/goo/15/988026062900208975002.html', { timeoutMs: 2000, allowRelay: false });
ok(!r.ok && !calls.some(c => c.url.startsWith(JINA_RELAY)), 'allowRelay:false never touches the relay');
ok(!isDelistedPage(r), 'a dead socket is never mistaken for a delisted car');

// 9) relay overrides: env-configured base URL and API key
eq(relayBaseUrl(), JINA_RELAY, 'relay base defaults to the free jina relay');
eq(relayApiKey(), '', 'no relay key by default');
process.env.GOONET_RELAY_URL = 'https://relay.example.com/reader';
eq(relayBaseUrl(), 'https://relay.example.com/reader/', 'GOONET_RELAY_URL override gains a trailing slash');
delete process.env.GOONET_RELAY_URL;
eq(relayBaseUrl(), JINA_RELAY, 'relay base falls back once the override is unset');
process.env.GOONET_RELAY_KEY = 'alt_key';
eq(relayApiKey(), 'alt_key', 'GOONET_RELAY_KEY is picked up too');
delete process.env.GOONET_RELAY_KEY;

// 9b) relay engine / proxy knobs: sensible defaults, env-overridable, 'off' silences them
eq(relayEngine(), 'curl', 'relay engine defaults to the fast plain-HTTP path');
process.env.GOONET_RELAY_ENGINE = 'browser';
eq(relayEngine(), 'browser', 'GOONET_RELAY_ENGINE can send the relay back to the browser engine');
process.env.GOONET_RELAY_ENGINE = 'off';
eq(relayEngine(), '', 'GOONET_RELAY_ENGINE=off sends no engine preference');
eq(relayRequestHeaders()['X-Engine'], undefined, 'and the header disappears accordingly');
delete process.env.GOONET_RELAY_ENGINE;
eq(relayProxy(), 'auto', 'relay proxy defaults to the auto pool');
eq(relayProxy('jp'), 'jp', 'callers can pass their own fallback (goo-net pins jp — the 2026-11-04 probe proved its geo-fence)');
process.env.GOONET_RELAY_PROXY = 'jp';
eq(relayProxy(), 'jp', 'GOONET_RELAY_PROXY can pin a proxy country');
process.env.GOONET_RELAY_PROXY = 'us';
eq(relayProxy('jp'), 'us', 'the env knob beats any caller fallback — tuning stays deploy-free');
process.env.GOONET_RELAY_PROXY = 'jp';
process.env.JINA_API_KEY = 'k';
eq(relayRequestHeaders()['X-Proxy'], 'jp', 'a pinned proxy country rides into the keyed headers');
eq(relayRequestHeaders({ proxy: 'auto' })['X-Proxy'], 'auto', 'a per-call proxy override wins (machinery keeps auto while goo-net pins jp)');
process.env.GOONET_RELAY_PROXY = 'off';
eq(relayRequestHeaders()['X-Proxy'], undefined, 'GOONET_RELAY_PROXY=off keeps proxy routing out even with a key');
delete process.env.GOONET_RELAY_PROXY;
delete process.env.JINA_API_KEY;
eq(relayRequestHeaders({ userAgent: 'AR7-Test/1.0' })['User-Agent'], 'AR7-Test/1.0',
  'callers (the machinery scraper) can present their own honest user agent to the relay');

// 10) the relay call carries the API key when one is configured
resetFetchState();
process.env.JINA_API_KEY = 'jina_secret_123';
calls = mockFetch(u => {
  if (u === 'https://www.goo-net.com/') return { body: 'home' };
  if (u.startsWith(JINA_RELAY)) return { body: realHtml };
  return { body: stubHtml };
});
r = await fetchPage(listUrl, { timeoutMs: 2000 });
const keyedRelay = calls.find(c => c.url.startsWith(JINA_RELAY));
eq(keyedRelay.headers['Authorization'], 'Bearer jina_secret_123', 'the relay call carries the configured API key');
eq(keyedRelay.headers['X-Proxy'], 'jp', 'the goo-net relay pins the Japan proxy pool (goo-net drops foreign datacenter connections — probe 2026-11-04)');
eq(r.via, 'relay', 'a keyed relay still replaces a stub listing');
delete process.env.JINA_API_KEY;

// 11) a gate-stubbed DETAIL page is relayed — a small body carrying gate
// wording can never be real detail HTML — while a healthy detail page is
// still never relayed (fix #6 holds)
resetFetchState();
const gateStub = '<html><body>セキュリティチェックを行っています。しばらくお待ちください。</body></html>';
const gatedDetailUrl = 'https://www.goo-net.com/usedcar/spread/goo/15/988026062900208975002.html';
calls = mockFetch(u => {
  if (u === 'https://www.goo-net.com/') return { body: 'home' };
  if (u.startsWith(JINA_RELAY)) return { body: detailHtml };
  return { body: gateStub };
});
r = await fetchPage(gatedDetailUrl, { timeoutMs: 2000, purpose: 'detail' });
eq(r.via, 'relay', 'a gate-stubbed detail page is retried through the relay');
ok(r.html.includes('<h1>'), 'the relayed detail page replaces the gate stub');

resetFetchState();
calls = mockFetch(u => (u === 'https://www.goo-net.com/' ? { body: 'home' } : { body: detailHtml }));
r = await fetchPage(gatedDetailUrl, { timeoutMs: 2000, purpose: 'detail' });
eq(r.via, 'direct', 'a healthy detail page is never relayed');
ok(!calls.some(c => c.url.startsWith(JINA_RELAY)), 'no relay round-trip for a readable detail page');

resetFetchState();
calls = mockFetch(u => {
  if (u === 'https://www.goo-net.com/') return { body: 'home' };
  if (u.startsWith(JINA_RELAY)) return { body: gateStub + '<p>bigger, but still the gate — セキュリティ</p>' };
  return { body: gateStub };
});
r = await fetchPage(gatedDetailUrl, { timeoutMs: 2000, purpose: 'detail' });
eq(r.via, 'direct', 'a relayed gate page is not trusted over the direct answer');

global.fetch = realFetch;
resetFetchState();

// ---- Relaxed quality gate --------------------------------------------------
const okCar = {
  images: Array.from({ length: 5 }, (_, i) => `https://picture1.goo-net.com/a/Q/p0${i}.jpg`),
  image: 'https://picture1.goo-net.com/a/Q/p00.jpg',
  price_jpy: 500000, year: 2003, km: '90000', make: 'Toyota', model: 'Corolla',
  ext_rating: 4, int_rating: 4, repair_history: 'No'
};
ok(qualityScore(okCar).pass, 'default gate passes a normal 5-photo car');
eq(qualityScore(okCar).photo_count, 5, 'default gate counts 5 photos');
ok(!qualityScore({ ...okCar, images: okCar.images.slice(0, 4) }).pass, 'fewer than 5 photos still fails');
ok(qualityScore({ ...okCar, year: 2000 }).pass, 'model year 2000 is allowed by default');
ok(qualityScore({ ...okCar, year: 1999 }).reasons.includes('no/old year'), 'pre-2000 year is flagged');
ok(qualityScore({ ...okCar, year: 1999 }, { minYear: 1990 }).pass, 'minYear is configurable');
ok(!qualityScore(okCar, { minPhotos: 8 }).pass, 'minPhotos is still configurable upwards');

// ---- Self-healing: markup-drift fallbacks --------------------------------
// Raw-yen prices and English make names are the drift shapes the strict
// parser used to miss; without the fallbacks the page below parsed as 0 cards.
eq(rawYen('￥1,999,000'), 1999000, 'rawYen reads ￥1,999,000');
eq(rawYen('1500000円'), 1500000, 'rawYen reads 1500000円');
eq(rawYen('登録料15,000円'), null, 'rawYen ignores fee-sized amounts (100,000 yen floor)');
eq(priceTextToYen('￥2,300,000'), 2300000, 'priceTextToYen falls back to raw yen');
eq(detectMake('Toyota Corolla Hybrid'), 'Toyota', 'detectMake reads the English make "Toyota"');
eq(detectMake('a hyundai tucson here'), 'Hyundai', 'detectMake reads English makes case-insensitively');
eq(detectMake('mazed'), null, 'detectMake English pass needs a whole word (no substring hits)');

const driftedHtml = `<html><body>
<div class="searchResult">
  <a href="https://www.goo-net.com/usedcar/spread/goo/15/DRIFT0001.html"><img src="https://picture1.goo-net.com/d/Q/d01_01.jpg"></a>
  <p>Toyota</p>
  <div class="carName"><a href="https://www.goo-net.com/usedcar/spread/goo/15/DRIFT0001.html">Prius S package</a></div>
  <p>車両本体価格(税込)</p><p>￥1,999,000</p><p>年式2020年</p><p>走行距離3.2万km</p><p>修復歴なし</p>
</div>
<div class="searchResult">
  <a href="https://www.goo-net.com/usedcar/spread/goo/15/DRIFT0002.html"><img alt="Note e-Power X nav" src="https://picture1.goo-net.com/d/Q/d02_01.jpg"></a>
  <p>Nissan</p><p>車両本体価格</p><p>1500000円</p><p>年式2018年</p><p>走行距離13.8万km</p>
</div>
</body></html>`;
const drifted = parseListingPage(driftedHtml, 'https://www.goo-net.com/usedcar/price--100/');
eq(drifted.cars.length, 2, 'a drift page with no <h3> titles still parses both cards');
eq(drifted.cars[0].title, 'Prius S package', 'loose title: the spread anchor text is used');
eq(drifted.cars[0].price_jpy, 1999000, 'drift price: ￥1,999,000 becomes price_jpy');
eq(drifted.cars[1].title, 'Note e-Power X nav', 'loose title: the thumbnail img alt is used');
eq(drifted.cars[1].price_jpy, 1500000, 'drift price: 1500000円 becomes price_jpy');

// ---- Self-healing: AI fallback (LLM card extraction) ----------------------
const llmPageHtml = '<html><body><a href="/policy/cookie">Cookie</a> Cookie conditions '
  + Array.from({ length: 50 }, (_, i) => `<a href="https://www.goo-net.com/usedcar/spread/goo/15/LIVE80${i}.html"></a>`).join('')
  + '<script>var gallery={"LLM8001":["https://picture1.goo-net.com/a/Q/L8001_01.jpg","https://picture1.goo-net.com/a/Q/L8001_02.jpg","https://picture1.goo-net.com/a/Q/L8001_03.jpg"],"LLM8002":["https://picture1.goo-net.com/a/Q/L8002_01.jpg","https://picture1.goo-net.com/a/Q/L8002_02.jpg","https://picture1.goo-net.com/a/Q/L8002_03.jpg"]}</script></body></html>';
// (the 50 bare links parse as 0 cards — the parseMiss incident shape)
eq(parseListingPage(llmPageHtml, 'https://www.goo-net.com/usedcar/price--100/').cars.length, 0,
  'the 50-bare-link incident page is a parse miss for the regex parser');

let llmFetchCalls = 0;
global.fetch = async () => { llmFetchCalls++; return { ok: true, status: 200, json: async () => ({}) }; };
let llmRes = await extractCardsWithLlm(llmPageHtml);
ok(llmConfigured() === false && (process.env.GEMINI_API_KEY = 'test-gemini', llmConfigured()) === true,
  'llmConfigured() is false with no key and true once a Gemini key is set');
ok(llmRes.cards.length === 0 && llmRes.skipped === 'no-llm-key' && llmFetchCalls === 0,
  'extractCardsWithLlm without a key never calls fetch');

const llmReply = JSON.stringify([
  { stock: 'LLM8001', make: 'Toyota', model: 'Prius', title: 'Prius S 2021',
    url: 'https://www.goo-net.com/usedcar/spread/goo/15/LLM8001.html', year: 2021,
    km: '4.2万km', price: '285万円', fuel: 'Hybrid', body: 'Sedan', location: '愛知県',
    images: ['https://picture1.goo-net.com/a/Q/L8001_01.jpg', 'https://picture1.goo-net.com/a/Q/L8001_02.jpg',
             'https://picture1.goo-net.com/a/Q/L8001_03.jpg', 'https://picture1.goo-net.com/a/Q/HALLUCINATED.jpg'] },
  { stock: 'LLM8002', make: 'Nissan', model: 'Note', title: 'Note X 2018',
    url: 'https://www.goo-net.com/usedcar/spread/goo/15/LLM8002.html', year: 2018,
    km: '90000', price: '￥1,500,000', images: ['https://picture1.goo-net.com/a/Q/L8002_01.jpg'] }
]);
global.fetch = async (u) => {
  llmFetchCalls++;
  if (String(u).includes('generativelanguage')) {
    return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: '```json\n' + llmReply + '\n```' }] } }] }) };
  }
  return { ok: false, status: 404, json: async () => ({}) };
};
llmRes = await extractCardsWithLlm(llmPageHtml, { baseUrl: 'https://www.goo-net.com/usedcar/price--100/' });
ok(llmRes.via === 'gemini' && llmRes.cards.length === 2, 'with a key the LLM reply (code-fenced JSON) is parsed into cards');
ok(llmRes.cards[0] && !llmRes.cards[0].images.some(x => x.includes('HALLUCINATED')) && llmRes.cards[0].images.length === 3,
  'LLM image URLs that do not occur in the source markup are dropped');
eq(llmRes.cards[0].price_jpy, 2850000, 'LLM price text is normalised through the yen parsers');
global.fetch = async (u) => {
  if (String(u).includes('generativelanguage')) {
    return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: 'Sorry, I cannot extract anything.' }] } }] }) };
  }
  return { ok: false, status: 404, json: async () => ({}) };
};
llmRes = await extractCardsWithLlm(llmPageHtml);
ok(llmRes.cards.length === 0 && /JSON array/.test(llmRes.error || ''), 'a non-JSON LLM reply yields zero cards and an error, not a crash');
delete process.env.GEMINI_API_KEY;
global.fetch = realFetch;

// ---- Self-healing: evidence sample ----------------------------------------
eq(markupSample('x'.repeat(5000)).length, 2048, 'markupSample trims to the 2 KB evidence size');
eq(markupSample('<html><body>tiny</body></html>').length, 30, 'markupSample leaves a short page untouched');

// ---- Live 2026-09-30 listing: title-anchor segmentation --------------------
// The live page links every stock in extra regions (hidden/preload grids), so
// "first spread link per stock" no longer marks the card start — 49 of 50
// cards parsed as nothing. Cards are now anchored on their <h3> title
// (readable candidate + spec block after it); make/photos are read from the
// region ABOVE the title, spec fields from BELOW it.
const liveSep30 = readFileSync(new URL('./fixtures/goonet-listing-2026-09-30.html', import.meta.url), 'utf8');
const livePage = parseListingPage(liveSep30, 'https://www.goo-net.com/usedcar/price-100-300/');
eq(livePage.cars.length, 3, 'the live 2026-09-30 page parses all 3 cards');
const lc1 = livePage.cars[0];
ok(lc1 && lc1.make === 'Toyota' && lc1.model === 'Prius', 'live card 1: make line above the <h3> + title gives the model');
eq(lc1 && lc1.price_jpy, 990000, 'live card 1: 車両本体価格 99万円 below the <h3>');
eq(lc1 && lc1.year, 2016, 'live card 1: 年式2016年');
eq(lc1 && lc1.km, '96000', 'live card 1: 走行距離9.6万km');
eq(lc1 && lc1.photo_count, 4, 'live card 1: 4 real photos, the /shop/…/S/ logo excluded');
ok(lc1 && lc1.location === '愛知県' && lc1.repair_history === 'No', 'live card 1: 住所 prefecture + 修復歴なし');
const lc2 = livePage.cars[1];
ok(lc2 && lc2.price_jpy === 1649000 && lc2.photo_count === 3, 'live card 2: 164.9万円, 3 photos (the #movie anchor is a video, not a photo)');
const lc3 = livePage.cars[2];
ok(lc3 && lc3.price_jpy === 2679000 && lc3.eng === '2,500cc' && lc3.location === null, 'live card 3: 267.9万円, 2500cc (comma-formatted), no 住所 line → null location');

// ---- Duplicate link regions (hidden mobile grid) ----------------------------
// Every stock is linked FIRST in a bare thumbnail strip, then again inside the
// full card. Old first-link segmentation cut the strip and parsed 0 of 2; the
// title anchor (readable candidate + spec block ahead) must win.
const dupGridHtml = '<html><body>'
  + '<div id="mobileStrip" style="display:none">'
  + '<a href="https://www.goo-net.com/usedcar/spread/goo/15/DUP0001.html"><img src="https://picture1.goo-net.com/d/Q/dup01_00.jpg"></a>'
  + '<a href="https://www.goo-net.com/usedcar/spread/goo/15/DUP0002.html"><img src="https://picture1.goo-net.com/d/Q/dup02_00.jpg"></a>'
  + '</div>'
  + '<div class="searchResult"><a href="https://www.goo-net.com/usedcar/spread/goo/15/DUP0001.html"><img alt="Toyota Prius S 2021" src="https://picture1.goo-net.com/d/Q/dup01_00.jpg">New</a>'
  + '<a href="https://www.goo-net.com/usedcar/spread/goo/15/DUP0001.html#2"><img src="https://picture1.goo-net.com/d/Q/dup01_01.jpg"></a>'
  + '<a href="https://www.goo-net.com/usedcar/spread/goo/15/DUP0001.html#3"><img src="https://picture1.goo-net.com/d/Q/dup01_02.jpg"></a>'
  + '<p>Toyota</p><h3><a href="https://www.goo-net.com/usedcar/spread/goo/15/DUP0001.html">Prius S 2021 package</a></h3>'
  + '<p>車両本体価格(税込)</p><p>285万円</p><p>年式2021年</p><p>走行距離4.2万km</p><p>修復歴なし</p></div>'
  + '<div class="searchResult"><a href="https://www.goo-net.com/usedcar/spread/goo/15/DUP0002.html"><img alt="Nissan Note e-Power X" src="https://picture1.goo-net.com/d/Q/dup02_00.jpg">New</a>'
  + '<a href="https://www.goo-net.com/usedcar/spread/goo/15/DUP0002.html#2"><img src="https://picture1.goo-net.com/d/Q/dup02_01.jpg"></a>'
  + '<a href="https://www.goo-net.com/usedcar/spread/goo/15/DUP0002.html#3"><img src="https://picture1.goo-net.com/d/Q/dup02_02.jpg"></a>'
  + '<p>Nissan</p><h3><a href="https://www.goo-net.com/usedcar/spread/goo/15/DUP0002.html">Note e-Power X 2019</a></h3>'
  + '<p>車両本体価格(税込)</p><p>￥1,500,000</p><p>年式2019年</p><p>走行距離6.1万km</p><p>修復歴なし</p></div>'
  + '</body></html>';
const dupPage = parseListingPage(dupGridHtml, 'https://www.goo-net.com/usedcar/price-100-300/');
ok(dupPage.cars.length === 2 && dupPage.cars.every(c => c.price_jpy && c.make !== 'Unknown'),
  'a bare thumbnail strip linking the same stocks first cannot collapse the cards');
eq(dupPage.cars[0] && dupPage.cars[0].make, 'Toyota', 'duplicate grid: the make is read from the real card region, not the strip');

// ---- AI fallback: current Gemini model ---------------------------------------
process.env.GEMINI_API_KEY = 'test-gemini';
let modelUrl = null;
global.fetch = async (u) => { modelUrl = String(u); return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: '[]' }] } }] }) }; };
await extractCardsWithLlm(llmPageHtml);
ok(modelUrl && modelUrl.includes('gemini-3.8-flash'), 'the AI fallback calls gemini-3.8-flash by default (2.5-flash 404s for new keys)');
delete process.env.GEMINI_API_KEY;
global.fetch = realFetch;

// ---- Evidence sample: centred on the first car link ---------------------------
const samplePage = '<!-- HEAD-MARKER -->' + 'z'.repeat(6000) + '<body>' + 'y'.repeat(3000)
  + '<a href="https://www.goo-net.com/usedcar/spread/goo/15/SAMP0001.html"><img src="https://picture1.goo-net.com/s/Q/s01_00.jpg">New</a>'
  + '<p>トヨタ</p><h3><a href="https://www.goo-net.com/usedcar/spread/goo/15/SAMP0001.html">Prius A 2016</a></h3>'
  + '<p>車両本体価格(税込)</p><p>99万円</p><p>年式2016年</p><p>走行距離9.6万km</p></body></html>';
const sample = markupSample(samplePage);
ok(sample.includes('年式') && sample.includes('SAMP0001') && !sample.includes('HEAD-MARKER'),
  'the 2 KB evidence sample centres on the first car link, not the page head');


// ===========================================================================
// Response decoding: real legacy bytes through the real fetch path
// ===========================================================================
// goo-net serves EUC-JP. These byte values are not a guess: decoding
// A5 C8 A5 E8 A5 BF C0 BE C5 EC B5 FE as EUC-JP gives "トヨタ西東京", and
// decoding the same bytes as UTF-8 produces the "\uFFFD\u0225\u897F\uFFFD"
// mojibake the live CRM diagnostic showed.
const incidentBytes = Uint8Array.from([0xA5, 0xC8, 0xA5, 0xE8, 0xA5, 0xBF, 0xC0, 0xBE, 0xC5, 0xEC, 0xB5, 0xFE]);
eq(new TextDecoder('euc-jp').decode(incidentBytes), 'トヨタ西東京', 'the incident byte run really is EUC-JP for トヨタ西東京');

console.log('\n-- the bug this suite exists for --');
const utf8Only = new TextDecoder('utf-8').decode(incidentBytes);
ok(utf8Only.includes('\uFFFD\u0225\u897F'),
  'UTF-8 decoding of those bytes reproduces the exact live mojibake signature ("\uFFFD\u0225\u897F")');
eq(decodeHtmlBytes(incidentBytes, { contentType: 'text/html; charset=euc-jp' }).text, 'トヨタ西東京',
  'the shared reader decodes the same bytes correctly from the Content-Type charset');
eq(decodeHtmlBytes(incidentBytes, {}).text, 'トヨタ西東京',
  'and correctly with no declaration at all (byte sniff)');
eq(decodeHtmlBytes(incidentBytes, { contentType: 'text/html' }).charsetSource, 'sniff',
  'the sniff records that it was the sniff that decided');

console.log('\n-- charset selection policy --');
const utf8Bytes = new TextEncoder().encode('<p>ホンダ Ｎ－ＢＯＸ</p>');
const asUtf8 = decodeHtmlBytes(utf8Bytes, { contentType: 'text/html; charset=utf-8' });
eq(asUtf8.text, '<p>ホンダ Ｎ－ＢＯＸ</p>', 'a UTF-8 response is not corrupted');
eq(asUtf8.replacements, 0, 'a UTF-8 response needs no replacement characters');
eq(decodeHtmlBytes(utf8Bytes, { contentType: 'text/html' }).charset, 'utf-8',
  'an undeclared body of valid UTF-8 is read as UTF-8');
const sjisBytes = shiftJis('<p>マツダ アテンザ</p>');
eq(decodeHtmlBytes(sjisBytes, { contentType: 'text/html; charset=Shift_JIS' }).text, '<p>マツダ アテンザ</p>',
  'a Shift_JIS response is decoded with its declared charset');
eq(decodeHtmlBytes(sjisBytes, {}).text, '<p>マツダ アテンザ</p>', 'Shift_JIS is also reachable by sniffing');
const metaBytes = Uint8Array.from([...new TextEncoder().encode('<html><head><meta charset="euc-jp"></head><body>'), ...incidentBytes]);
const metaDecoded = decodeHtmlBytes(metaBytes, { contentType: 'text/html' });
eq(metaDecoded.charset, 'euc-jp', 'a <meta charset> declaration is honoured');
eq(metaDecoded.charsetSource, 'meta', 'and reported as the meta declaration');
const equivBytes = Uint8Array.from([...new TextEncoder().encode('<head><meta http-equiv="Content-Type" content="text/html; charset=euc-jp"></head>'), ...incidentBytes]);
eq(decodeHtmlBytes(equivBytes, {}).charset, 'euc-jp', 'the long http-equiv form is honoured too');
const bomBytes = Uint8Array.from([0xEF, 0xBB, 0xBF, ...new TextEncoder().encode('日本語')]);
eq(decodeHtmlBytes(bomBytes, { contentType: 'text/html; charset=euc-jp' }).text, '日本語',
  'a UTF-8 BOM outranks a contradictory header');
eq(decodeHtmlBytes(bomBytes, {}).charsetSource, 'bom', 'the BOM is reported as the source');
eq(decodeHtmlBytes(metaBytes, { contentType: 'text/html; charset=x-not-a-charset-9000' }).charset, 'euc-jp',
  'an unsupported label falls through to the next signal instead of throwing');
eq(decodeHtmlBytes(incidentBytes, { contentType: 'text/html; charset=x-not-a-charset-9000' }).charset, 'euc-jp',
  'an unsupported label on an undeclared body falls through to the sniff');
eq(supportedCharset('cp932'), 'shift_jis', 'the cp932 label (which TextDecoder does not know) is aliased to Shift_JIS');
ok(supportedCharset('x-euc-jp') === 'x-euc-jp', 'the legacy x-euc-jp label is usable by the runtime decoder');
eq(decodeHtmlBytes(incidentBytes, { contentType: 'text/html; charset=x-euc-jp' }).text, 'トヨタ西東京',
  'and it really decodes EUC-JP bytes as Japanese, not as mojibake');
eq(normalizeCharsetLabel('  "EUC-JP"  '), 'euc-jp', 'labels are trimmed, unquoted and lower-cased');
eq(supportedCharset('x-not-a-charset-9000'), null, 'an unknown label resolves to nothing');
eq(charsetFromContentType('text/html; charset="Shift_JIS"'), 'Shift_JIS', 'charset parameter extraction (quoted)');
eq(charsetFromContentType('text/html'), null, 'no charset parameter → null');
eq(charsetFromMeta(new TextEncoder().encode('<meta charset=UTF-8>')), 'UTF-8', 'meta charset extraction (unquoted)');
eq(bomCharset(new TextEncoder().encode('plain')), null, 'no BOM → null');
ok(isUtf8Bytes(new TextEncoder().encode('日本語')) && !isUtf8Bytes(incidentBytes), 'UTF-8 byte validation');
eq(sniffCharset(eucJp('日本語')), 'euc-jp', 'sniff picks EUC-JP for EUC-JP bytes');
eq(sniffCharset(shiftJis('日本語')), 'shift_jis', 'sniff picks Shift_JIS for Shift_JIS bytes');
ok(decodeHtmlBytes(incidentBytes, {}).byteLength === 12 && decodeHtmlBytes(incidentBytes, {}).encodedByteLength === 12,
  'byte counts describe the bytes received, not the characters decoded');
eq(decodeHtmlBytes(new TextEncoder().encode('あ'.repeat(50)), { maxBytes: 30 }).truncated, true,
  'the size cap counts BYTES, so a multi-byte page is capped honestly');
eq(decodeHtmlBytes(new TextEncoder().encode('あ'.repeat(50)), { maxBytes: 30 }).encodedByteLength, 30,
  'the cap keeps exactly that many bytes');

console.log('\n-- the same bytes through fetchPage --');
const eucListing = eucJp(`<html><body><div class="searchResult">
<a href="https://www.goo-net.com/usedcar/spread/goo/15/EUC0001.html"><img alt="ホンダ Ｎ－ＢＯＸ" src="https://picture1.goo-net.com/a/Q/e1_00.jpg">New</a>
<a href="https://www.goo-net.com/usedcar/spread/goo/15/EUC0001.html#2"><img src="https://picture1.goo-net.com/a/Q/e1_01.jpg"></a>
<p>ホンダ</p><h3><a href="https://www.goo-net.com/usedcar/spread/goo/15/EUC0001.html">Ｎ－ＢＯＸ Ｇ　ＳＳパッケージ</a></h3>
<p>車両本体価格(税込)</p><p>99万円</p><p>年式2014年</p><p>走行距離7.1万km</p><p>排気量660cc</p><p>ミッションCVT</p>
<p>外装 <b>4</b>内装 <b>4</b></p><p>住所：愛知県春日井市</p></div>
<div class="searchResult">
<a href="https://www.goo-net.com/usedcar/spread/goo/15/EUC0002.html"><img alt="トヨタ プリウス" src="https://picture1.goo-net.com/a/Q/e2_00.jpg">New</a>
<p>トヨタ</p><h3><a href="https://www.goo-net.com/usedcar/spread/goo/15/EUC0002.html">プリウス Ａ　６ヶ月走行距離無制限保証付</a></h3>
<p>車両本体価格(税込)</p><p>108.9万円</p><p>年式2016年</p><p>走行距離9.6万km</p><p>排気量1800cc</p>
<p>外装 <b>4</b>内装 <b>4</b></p></div></body></html>`);
resetFetchState();
calls = mockFetch(u => (u === 'https://www.goo-net.com/'
  ? { bytes: new TextEncoder().encode('home'), contentType: 'text/html; charset=utf-8' }
  : { bytes: eucListing, contentType: 'text/html; charset=euc-jp' }));
r = await fetchPage('https://www.goo-net.com/usedcar/price--100/', { timeoutMs: 2000 });
ok(r.ok && r.via === 'direct', 'an EUC-JP direct response is used directly');
ok(!r.html.includes('\uFFFD'), 'the decoded listing carries no replacement characters');
ok(r.html.includes('ホンダ') && r.html.includes('Ｎ－ＢＯＸ'), 'the decoded listing carries readable Japanese');
eq(r.meta.charset, 'euc-jp', 'the fetch reports the charset it decoded with');
eq(r.meta.charsetSource, 'content-type', 'and where that charset came from');
eq(r.meta.byteLength, eucListing.length, 'the fetch reports the bytes received');
ok(r.meta.charLength < r.meta.byteLength, 'and the (smaller) character count, as a separate number');
const eucPage = parseListingPage(r.html, 'https://www.goo-net.com/usedcar/price--100/');
eq(eucPage.cars.length, 2, 'the decoded EUC-JP listing parses both cards');
eq(eucPage.cars[0].make, 'Honda', 'EUC-JP card 1 make');
eq(eucPage.cars[0].model, 'N-BOX', 'EUC-JP card 1 model');
eq(eucPage.cars[0].price_jpy, 990000, 'EUC-JP card 1 price (99万円)');
eq(eucPage.cars[0].year, 2014, 'EUC-JP card 1 year');
eq(eucPage.cars[0].km, '71000', 'EUC-JP card 1 mileage');
eq(eucPage.cars[0].photo_count, 2, 'EUC-JP card 1 photos');
eq(eucPage.cars[1].make, 'Toyota', 'EUC-JP card 2 make');
eq(eucPage.cars[1].location, null, 'a card with no 住所 line has no location, not a corrupted one');

// A relay may hand back UTF-8 even though goo-net serves EUC-JP: the decoder
// must follow the response, not the host.
resetFetchState();
calls = mockFetch(u => {
  if (u === 'https://www.goo-net.com/') return { bytes: new TextEncoder().encode('home') };
  if (u.startsWith(JINA_RELAY)) return { bytes: new TextEncoder().encode('<html><body>' + spread(1) + spread(2) + '<p>年式2018年</p></body></html>'), contentType: 'text/html; charset=utf-8' };
  return { bytes: eucJp('<html><body>ただいまアクセスが集中しております</body></html>'), contentType: 'text/html; charset=euc-jp' };
});
r = await fetchPage(listUrl, { timeoutMs: 2000 });
eq(r.via, 'relay', 'a gated direct response is still retried through the relay');
eq(r.meta.charset, 'utf-8', 'the relayed UTF-8 answer is decoded as UTF-8 (not forced to the origin charset)');
ok(r.html.includes('年式'), 'the relayed page is readable');
ok(!calls.some(c => c.url.startsWith(JINA_RELAY) && String(c.headers['Cookie'] || '').includes('goo')), 'no goo-net cookie is sent to the relay');

console.log('\n-- diagnostics keep bytes and characters apart --');
resetFetchState();
calls = mockFetch(u => (u === 'https://www.goo-net.com/' ? { bytes: new TextEncoder().encode('home') } : { bytes: eucListing, contentType: 'text/html; charset=euc-jp' }));
r = await fetchPage('https://www.goo-net.com/usedcar/price--100/', { timeoutMs: 2000 });
const d0 = r.diagnostics.directDiagnostics;
eq(typeof d0.bytes, 'number', 'pageDiagnostics carries the received byte count');
eq(typeof d0.chars, 'number', 'pageDiagnostics carries the decoded character count');
eq(d0.charset, 'euc-jp', 'pageDiagnostics carries the charset');
eq(d0.charsetSource, 'content-type', 'pageDiagnostics carries the charset source');
eq(d0.replacements, 0, 'pageDiagnostics reports zero replacement characters on a clean read');
eq(d0.domCarLinks, 2, 'pageDiagnostics separates markup car links from every other link');
eq(d0.spreadLinks, 2, 'pageDiagnostics still reports the total distinct car links');

// ===========================================================================
// Card discovery: the link shapes goo-net has served
// ===========================================================================
console.log('\n-- href shapes and canonical URLs --');
const shapePage = url => `<html><body><div class="searchResult"><a href="${url}"><img alt="トヨタ プリウス" src="https://picture1.goo-net.com/a/Q/s_00.jpg">New</a>`
  + `<a href="${url}#2"><img src="https://picture1.goo-net.com/a/Q/s_01.jpg"></a>`
  + `<p>トヨタ</p><h3><a href="${url}">プリウス Ｓ</a></h3>`
  + `<p>車両本体価格(税込)</p><p>99万円</p><p>年式2016年</p><p>走行距離9.6万km</p><p>排気量1800cc</p>`
  + `<p>外装 <b>4</b>内装 <b>4</b></p></div></body></html>`;
const hrefShapes = {
  absolute: 'https://www.goo-net.com/usedcar/spread/goo/15/SHAPE001.html',
  'protocol-relative': '//www.goo-net.com/usedcar/spread/goo/15/SHAPE002.html',
  relative: '/usedcar/spread/goo/16/SHAPE003.html',
  'no-www host': 'https://goo-net.com/usedcar/spread/goo/15/SHAPE004.html',
  'escaped slashes': 'https:\\/\\/www.goo-net.com\\/usedcar\\/spread\\/goo\\/15\\/SHAPE005.html',
  'trailing query': 'https://www.goo-net.com/usedcar/spread/goo/17/SHAPE006.html?from=list'
};
for (const [label, href] of Object.entries(hrefShapes)) {
  const page = parseListingPage(shapePage(href), 'https://www.goo-net.com/usedcar/price-100-300/');
  ok(page.cars.length === 1 && page.cars[0].make === 'Toyota' && page.cars[0].price_jpy === 990000,
    'a ' + label + ' car link is found and parses into a full card');
  eq(page.cars[0]?.url, 'https://www.goo-net.com/usedcar/spread/goo/15/' + page.cars[0]?.goonet_id + '.html',
    'the ' + label + ' link is normalised to the canonical https URL');
}
const singleQuoted = `<html><body><h3><a href='https://www.goo-net.com/usedcar/spread/goo/15/SHAPE007.html'>プリウス Ｓ</a></h3>`
  + '<p>トヨタ</p><p>車両本体価格(税込)</p><p>99万円</p><p>年式2016年</p><p>走行距離9.6万km</p></body></html>';
eq(parseListingPage(singleQuoted).cars.length, 1, 'a single-quoted href is found');
eq(countDomCarLinks(singleQuoted), 1, 'countDomCarLinks sees it too');
eq(countDomCarLinks('<html><body>' + spread(1) + spread(2) + '<script>var u="/usedcar/spread/goo/15/SCRIPT01.html";</script></body></html>'), 2,
  'a URL inside <script> is not counted as a markup car link');
eq(normalizeCarUrl('//www.goo-net.com/usedcar/spread/goo/15/SHAPE002.html', null),
  'https://www.goo-net.com/usedcar/spread/goo/15/SHAPE002.html', 'normalizeCarUrl resolves a protocol-relative link');
eq(normalizeCarUrl('/usedcar/spread/goo/16/SHAPE003.html', null),
  'https://www.goo-net.com/usedcar/spread/goo/15/SHAPE003.html', 'normalizeCarUrl resolves a relative link to the canonical form');
eq(normalizeCarUrl('', 'SHAPE009'), 'https://www.goo-net.com/usedcar/spread/goo/15/SHAPE009.html',
  'normalizeCarUrl falls back to the stock id');

console.log('\n-- structured data is a candidate source, never a shortcut past the gate --');
const itemList = JSON.stringify({
  '@context': 'https://schema.org', '@type': 'ItemList', numberOfItems: 2,
  itemListElement: [
    {
      '@type': 'ListItem', position: 1, name: 'トヨタ　プリウス　Ａ　６ヶ月走行距離無制限保証付',
      url: 'https://www.goo-net.com/usedcar/spread/goo/15/700020042130260925009.html',
      image: { '@type': 'ImageObject', contentUrl: 'https://picture1.goo-net.com/7000200421/30260925/Q/70002004213026092500900.jpg', license: 'https://www.goo-net.com/info/tos.html' },
      description: 'トヨタ　プリウス　Ａ　６ヶ月走行距離無制限保証付'
    },
    {
      '@type': 'ListItem', position: 2, name: 'トヨタ　プリウス',
      url: 'https://www.goo-net.com/usedcar/spread/goo/15/988026092600206860001.html',
      image: { '@type': 'ImageObject', contentUrl: 'https://picture1.goo-net.com/9880260926/00206860/Q/98802609260020686000100.jpg' }
    }
  ]
});
const jsonLdOnly = `<html><head><script type="application/ld+json">${itemList}</script></head><body><div id="app"></div></body></html>`;
eq(countSpreadLinks(jsonLdOnly), 2, 'structured-data links are counted as car links (the honest "50 car links" number)');
eq(countDomCarLinks(jsonLdOnly), 0, 'but they are NOT markup car links — the two numbers are different things');
const ldItems = parseJsonLdCarItems(jsonLdOnly);
eq(ldItems.length, 2, 'the ItemList entries become candidates');
eq(ldItems[0].stock, '700020042130260925009', 'candidate stock id');
eq(ldItems[0].title, 'トヨタ プリウス Ａ ６ヶ月走行距離無制限保証付', 'candidate title (readable, not mojibake)');
eq(ldItems[0].url, 'https://www.goo-net.com/usedcar/spread/goo/15/700020042130260925009.html', 'candidate canonical URL');
eq(ldItems[0].image, 'https://picture1.goo-net.com/7000200421/30260925/Q/70002004213026092500900.jpg', 'candidate cover photo');
eq(ldItems[0].via, 'json-ld', 'the candidate records that it came from JSON-LD');

const ldPage = parseListingPage(jsonLdOnly, 'https://www.goo-net.com/usedcar/');
eq(ldPage.cars.length, 2, 'a page with no markup anchors still yields its structured-data candidates');
eq(ldPage.diagnostics.cardSource, 'structured', 'and says the cards came from structured data');
eq(ldPage.cars[0].price_jpy, null, 'NO price is invented for a structured-data candidate');
eq(ldPage.cars[0].year, null, 'NO year is invented either');
eq(ldPage.cars[0].km, null, 'no mileage invented');
eq(ldPage.cars[0].make, 'Toyota', 'the make still comes from the real title');
const ldGate = qualityScore(ldPage.cars[0], { minPhotos: 5 });
ok(!ldGate.pass, 'a single photo + no price/year cannot pass the quality gate: ' + ldGate.reasons.join(', '));
ok(ldGate.reasons.some(x => x.startsWith('photos ')), 'the gate names the photo shortfall');
ok(ldGate.reasons.includes('no price'), 'the gate names the missing price');

// A structured candidate that DOES sit next to server-rendered specs reads
// those specs from the page, and still reports nothing it cannot see.
const mixed = `<html><head><script type="application/ld+json">${JSON.stringify({ '@type': 'ItemList', itemListElement: [{ '@type': 'ListItem', name: 'トヨタ　クラウン', url: 'https://www.goo-net.com/usedcar/spread/goo/15/MIXED001.html' }] })}</script></head>`
  + `<body><div class="searchResult"><a href="/usedcar/spread/goo/15/MIXED001.html"><img alt="トヨタ クラウン" src="https://picture1.goo-net.com/a/Q/mx_00.jpg">New</a>`
  + `<p>トヨタ</p><h3><a href="/usedcar/spread/goo/15/MIXED001.html">クラウン アスリート</a></h3>`
  + `<p>車両本体価格(税込)</p><p>267.9万円</p><p>年式2017年</p><p>走行距離7.3万km</p><p>排気量2500cc</p>`
  + `<img src="https://picture1.goo-net.com/a/Q/m_00.jpg"></div></body></html>`;
const mixedPage = parseListingPage(mixed, 'https://www.goo-net.com/usedcar/');
eq(mixedPage.cars.length, 1, 'the mixed page yields its one candidate');
eq(mixedPage.cars.length, 1, 'the structured candidate merges with its DOM card instead of duplicating it');
eq(mixedPage.cars[0].price_jpy, 2679000, 'the spec block next to the stock id supplies the real price');
eq(mixedPage.cars[0].year, 2017, 'and the real year');
eq(mixedPage.cars[0].model, 'Crown', 'and the model');
ok(mixedPage.cars[0].fuel == null, 'fuel is not on the listing page, so it stays empty (the detail page must supply it)');

console.log('\n-- duplicate regions, movies, shop logos and card isolation --');
const isolationPage = '<html><body>'
  + '<div id="preload" style="display:none">'
  + '<a href="//www.goo-net.com/usedcar/spread/goo/15/ISO0001.html"><img src="https://picture1.goo-net.com/a/Q/i1_00.jpg"></a>'
  + '<a href="/usedcar/spread/goo/15/ISO0002.html"><img src="https://picture1.goo-net.com/a/Q/i2_00.jpg"></a>'
  + '</div>'
  + '<div class="searchResult"><a href="/usedcar/spread/goo/15/ISO0001.html"><img alt="トヨタ プリウス" src="https://picture1.goo-net.com/a/Q/i1_00.jpg">New</a>'
  + '<a href="/usedcar/spread/goo/15/ISO0001.html#2"><img src="https://picture1.goo-net.com/a/Q/i1_01.jpg"></a>'
  + '<a href="/usedcar/spread/goo/15/ISO0001.html#3"><img src="https://picture1.goo-net.com/a/Q/i1_02.jpg"></a>'
  + '<a href="/usedcar/spread/goo/15/ISO0001.html#movie"><img src="https://movie1.goo-net.com/motion/goo/m1.mp4"></a>'
  + '<p>トヨタ</p><h3><a href="/usedcar/spread/goo/15/ISO0001.html">プリウス Ｓ　ムービー付き</a></h3>'
  + '<p>車両本体価格(税込)</p><p>99万円</p><p>年式2016年</p><p>走行距離9.6万km</p><p>外装 <b>4</b>内装 <b>4</b></p>'
  + '<a href="https://www.goo-net.com/usedcar_shop/0206860/detail.html"><img src="https://picture1.goo-net.com/shop/020/0206860/S/0206860.jpg"></a>'
  + '</div>'
  + '<div class="searchResult"><a href="/usedcar/spread/goo/15/ISO0002.html"><img alt="ホンダ Ｎ－ＢＯＸ" src="https://picture1.goo-net.com/a/Q/i2_00.jpg">UP</a>'
  + '<p>ホンダ</p><h3><a href="/usedcar/spread/goo/15/ISO0002.html">Ｎ－ＢＯＸ Ｌ</a></h3>'
  + '<p>車両本体価格(税込)</p><p>164万円</p><p>年式2022年</p><p>走行距離2.6万km</p><p>外装 <b>4</b>内装 <b>4</b></p>'
  + '</div></body></html>';
const isoPage = parseListingPage(isolationPage, 'https://www.goo-net.com/usedcar/price-100-300/');
eq(isoPage.cars.length, 2, 'the hidden preload strip does not create or collapse cards');
eq(isoPage.cars[0].stock_no, 'ISO0001', 'card order follows the real cards');
ok(isoPage.cars[0].images.every(u => !u.includes('/shop/') && !/\/(?:P|S)\//.test(u)), 'the shop logo is not a car photo');
ok(isoPage.cars[0].images.every(u => !u.includes('movie1.goo-net.com')), 'the #movie anchor is not counted as a photo');
eq(isoPage.cars[0].photo_count, 3, 'the real photographic set is what remains (cover + #2 + #3)');
eq(isoPage.cars[1].model, 'N-BOX', 'the second card still parses past its neighbour');

// ===========================================================================
// AI fallback: the payload must actually contain cards
// ===========================================================================
console.log('\n-- the AI fallback is given cards, not the page head --');
// A ~1.2 MB page whose first 120,000 characters are header + JSON-LD + the
// search form — the exact shape that made "send the first 120k chars" useless.
const bigHead = '<html><head><meta charset="utf-8"><title>中古車情報一覧</title>'
  + `<script type="application/ld+json">${itemList}</script>`
  + '<style>' + 'x'.repeat(80000) + '</style></head><body>'
  + '<nav>' + 'メーカー 車種 地域 価格 年式 走行距離 車体色 '.repeat(3200) + '</nav>'
  + '<div id="results">' + isolationPage.replace('<html><body>', '').replace('</body></html>', '') + '</div></body></html>';
ok(bigHead.length > 150000, 'the synthetic live-shaped page is bigger than one LLM window (' + bigHead.length + ' chars)');
const naiveSlice = bigHead.slice(0, 120000);
ok(!naiveSlice.includes('ムービー付き'), 'the old "first 120,000 characters" window does NOT contain the cards');
const payload = buildLlmCardWindows(bigHead, { maxChars: 120000 });
ok(payload.length <= 120000, 'the card-relevant payload stays inside the character budget');
ok(payload.includes('プリウス Ｓ　ムービー付き') && payload.includes('Ｎ－ＢＯＸ Ｌ'),
  'the payload contains both cards’ real markup');
ok(payload.includes('年式2016年') && payload.includes('走行距離2.6万km'), 'the payload contains their spec blocks');
ok(payload.includes('700020042130260925009'), 'the payload also carries the parsed structured-data stock ids');
ok(payload.includes('トヨタ プリウス Ａ ６ヶ月走行距離無制限保証付'), 'and their readable titles');
ok(/PAGE HEAD/.test(payload) && /CARD MARKUP/.test(payload), 'the payload labels its page head and card windows');
ok(payload.includes('do not invent'), 'the payload tells the model not to invent fields');
eq(buildLlmCardWindows(''), '', 'an empty page builds an empty payload');
const capped = buildLlmCardWindows(bigHead, { maxChars: 4000 });
ok(capped.length <= 4000 + 80, 'the payload respects a smaller cap');
ok(/truncated/.test(capped), 'a capped payload says so');

console.log('\n-- diagnostics show a card, not the JSON-LD in the head --');
const diagCard = buildParserDiagnostic({
  html: bigHead, page: 'https://www.goo-net.com/usedcar/price-100-300/', source: 'https://www.goo-net.com/usedcar/price-100-300/',
  via: 'direct', run: 'parseMiss',
  meta: { byteLength: 1177727, charLength: 1180000, charset: 'euc-jp', charsetSource: 'content-type', contentType: 'text/html; charset=euc-jp', replacements: 0 }
});
eq(diagCard.sample_kind, 'dom-card', 'the diagnostic sample is taken from a DOM card');
eq(diagCard.dom_card_found, true, 'and it reports that a DOM card was found');
eq(diagCard.dom_car_links, 2, 'the diagnostic separates markup car links');
eq(diagCard.structured_cars, 2, 'from structured-data candidates');
eq(diagCard.bytes, 1177727, 'the diagnostic reports raw bytes');
eq(diagCard.charset, 'euc-jp', 'and the charset');
eq(diagCard.charset_source, 'content-type', 'and where the charset came from');
eq(diagCard.via, 'direct', 'and which source the markup came from');
ok(diagCard.sample.includes('年式') || diagCard.sample.includes('車両本体価格'), 'the sample contains card spec markup');
ok(!/application\/ld\+json/.test(diagCard.sample), 'the sample is NOT the JSON-LD block from <head>');
eq(diagCard.sample.length <= EVIDENCE_SAMPLE_BYTES, true, 'the sample stays inside the 2 KB evidence budget');

const diagStructured = buildParserDiagnostic({ html: jsonLdOnly, page: 'https://www.goo-net.com/usedcar/', meta: null });
eq(diagStructured.dom_card_found, false, 'a page with no DOM card says so explicitly');
eq(diagStructured.dom_car_links, 0, 'and reports zero markup car links');
eq(diagStructured.structured_cars, 2, 'while reporting the structured data it does have');
eq(diagStructured.sample_kind, 'structured-data', 'and samples that structured data instead');
ok(diagStructured.sample.includes('application/ld+json'), 'the structured sample is the real ld+json block');
ok(scrubSecrets('Authorization: Bearer abcdefghijklmnopqrstuvwxyz123456').includes('[redacted]'),
  'a bearer token is scrubbed from a diagnostic sample');
ok(scrubSecrets('https://r.jina.ai/x?api_key=sk-TEST-KEY-abc').includes('[redacted'),
  'an api key in a URL is scrubbed');
ok(!/sk-TEST-KEY-abc/.test(scrubSecrets('key=sk-TEST-KEY-abc')), 'a sk- key never survives scrubbing');
ok(structuredDataSample(jsonLdOnly).includes('itemListElement'), 'structuredDataSample returns the ld+json block');

console.log('\n-- firstIndexOutsideScripts --');
{
  const html = '<head><script>var id="FINDME0001";</script></head><body><div id="FINDME0001">card</div></body>';
  const at = firstIndexOutsideScripts(html, 'FINDME0001');
  ok(at > html.indexOf('</script>'), 'the script mention is skipped in favour of the markup mention');
}

console.log('\n-- the parser still refuses to invent an import from nothing --');
eq(parseListingPage('<html><body><div id="app"></div></body></html>').cars.length, 0,
  'a page with no car links and no structured data yields no cars');
eq(parseListingPage('<html><body><div id="app"></div></body></html>').diagnostics.cardSource, 'none',
  'and names its source as none');
const forged = parseListingPage('<html><body><script>var x="/usedcar/spread/goo/15/FORGE001.html";</script><div id="app"></div></body></html>');
ok(forged.cars.length <= 1 && forged.cars[0]?.make === 'Unknown',
  'a stock id that exists only in a script yields a candidate with no invented make');
ok(!qualityScore(forged.cars[0] || {}, { minPhotos: 5 }).pass, 'and that candidate cannot pass the quality gate');


// ---------------------------------------------------------------------------
// Goo-net EXCHANGE — the English export portal the importer now reads.
// Fixtures mirror the live markup captured 2026-11-04 (probe-exchange-*.html).
// ---------------------------------------------------------------------------
console.log('\n-- exchange: constants and URL plumbing --');
{
  eq(DEFAULT_SEARCH_URL,
    'https://www.goo-net-exchange.com/php/search/summary.php?b_to_b_price_min=1000000&b_to_b_price_max=3000000',
    'the default search is the exchange FOB ¥1M–3M band (the old domestic default in exchange parameters)');
  // 2026-12-12: goo-net answers HTTP 500 to every summary.php request that
  // carries search_type (verified live), so nothing we build may send it.
  ok(!DEFAULT_SEARCH_URL.includes('search_type') && !FALLBACK_SEARCH_URL.includes('search_type'),
    'no search URL carries search_type — goo-net 500s every request that does');
  ok(!listingPageUrlFor(DEFAULT_SEARCH_URL, 53).includes('search_type'), 'paged URLs carry no search_type');
  ok(!listingPageUrlFor(DEFAULT_SEARCH_URL + '&search_type=price_search', 53).includes('search_type'),
    'a saved URL that still carries search_type is stripped before the fetch');
  eq(listingPageUrlFor(DEFAULT_SEARCH_URL, 1), DEFAULT_SEARCH_URL, 'page 1 of an exchange search is the search itself');
  ok(listingPageUrlFor(DEFAULT_SEARCH_URL, 3).endsWith('&offset=40'),
    'page 3 rides GET offset=40 (20 cards per page — verified live: offset returns the next cards)');
  eq(new URL(listingPageUrlFor(listingPageUrlFor(DEFAULT_SEARCH_URL, 3), 2)).searchParams.get('offset'), '20',
    'paging an already-paged URL replaces the offset instead of stacking it');
  eq(listingPageUrlFor('https://www.goo-net.com/usedcar/price-100-300/', 2),
    'https://www.goo-net.com/usedcar/price-100-300/index-2.html',
    'legacy domestic URLs still paginate the old way (owner-pinned searches keep working)');

  eq(translateSearchUrl('https://www.goo-net.com/usedcar/price-100-300/'),
    'https://www.goo-net-exchange.com/php/search/summary.php?b_to_b_price_min=1000000&b_to_b_price_max=3000000',
    'a saved domestic price search translates to the same FOB band on the exchange — no owner action needed');
  eq(translateSearchUrl('https://www.goo-net.com/usedcar/price--100/'),
    'https://www.goo-net-exchange.com/php/search/summary.php?b_to_b_price_max=1000000',
    'an open-ended domestic price band translates too');
  eq(translateSearchUrl(DEFAULT_SEARCH_URL), DEFAULT_SEARCH_URL, 'exchange URLs pass through untouched');
  eq(translateSearchUrl('https://www.goo-net.com/usedcar/brand-TOYOTA/'), DEFAULT_SEARCH_URL,
    'any other domestic search falls back to the default exchange search (that host is unreadable from here)');
  eq(translateSearchUrl(''), '', 'an empty setting stays empty so the caller applies its own default');
}

console.log('\n-- exchange: make/model naming --');
{
  eq(makeFromExchangeSlug('TOYOTA'), 'Toyota', 'TOYOTA → Toyota');
  eq(makeFromExchangeSlug('MERCEDES_BENZ'), 'Mercedes-Benz', 'MERCEDES_BENZ matches the EN brand map spelling');
  eq(makeFromExchangeSlug('BMW'), 'BMW', 'short marques stay uppercase');
  eq(makeFromExchangeSlug('ALFA_ROMEO'), 'Alfa Romeo', 'two-word marques title-case');
  eq(modelFromExchangeSlug('RAV4'), 'RAV4', 'digit-bearing badges stay verbatim');
  eq(modelFromExchangeSlug('CX_5'), 'CX-5', 'the model map supplies the site’s own spelling');
  eq(modelFromExchangeSlug('N_BOX'), 'N-BOX', 'N_BOX → N-BOX');
  eq(modelFromExchangeSlug('JIMNY_NOMADE'), 'Jimny Nomade', 'unknown models title-case word by word');
}

// One exchange card, shaped exactly like the live list view.
const exchangeCard = (id, make, model, extra = {}) => `
<li><a class="spread_link_new_tab" href="/usedcars/${make}/${model}/${id}/">
<div class="photo"><p><img data-src="https://picture1.goo-net.com/${id.slice(0,10)}/${id.slice(10,18)}/J/${id}00.jpg" alt="${make} ${model}" class="lazyload"></p></div>
<div class="sub-content"><h3 class="title">${extra.title || (make + ' ' + model + ' Z')}</h3>
<p class="location">${extra.location || 'Hyogo Japan'}</p>
<p class="price currency-jpy">¥${extra.price || '2,971,800'}</p>
<input type="hidden" name="currency-price" value='{"USD":"$18,858","JPY":"\\u00a5${extra.price || '2,971,800'}"}'>
<ul class="details"><li>${extra.ym || '2026.06'}</li><li>${extra.col || 'WHITE II'}</li><li> ${extra.km || '5'} km </li><li>1200cc</li><li>Right</li><li>AT</li></ul>
</div></a></li>`;

const exchangeListingHtml = `<!DOCTYPE html><html lang="en"><head><title>Japanese used cars</title></head><body>
<form action="/php/search/summary.php"><input type="hidden" name="total" value="124645"><input type="hidden" name="limit" value="20"></form>
<div id="list-cars"><ul class="list-listview">
${exchangeCard('700071023230260905001', 'TOYOTA', 'RAIZE')}
${exchangeCard('700070592930261030002', 'SUZUKI', 'JIMNY_NOMADE', { title: 'SUZUKI JIMNY NOMADE', location: 'Shiga Japan', price: '3,795,700', ym: '2026.01', km: '1,200' })}
</ul></div>
<img src="https://www.goo-net-exchange.com/common/assets/img/common/icon/certified-item.svg">
</body></html>`;

console.log('\n-- exchange: listing page parses into complete cards --');
{
  const r = parseListingPage(exchangeListingHtml);
  eq(r.diagnostics.cardSource, 'exchange', 'exchange markup routes to the exchange parser');
  eq(r.cars.length, 2, 'both cards parsed');
  const [raize, jimny] = r.cars;
  eq(raize.goonet_id, '700071023230260905001', 'stock id from the card link');
  eq(raize.make, 'Toyota', 'make from the URL slug');
  eq(raize.model, 'Raize', 'model from the URL slug');
  eq(raize.title, 'TOYOTA RAIZE Z', 'title from the h3');
  eq(raize.price_jpy, 2971800, 'FOB price in yen');
  eq(raize.year, 2026, 'year from the year.month detail');
  eq(raize.km, '5', 'mileage');
  eq(raize.eng, '1,200cc', 'displacement');
  eq(raize.st, 'RHD', 'steering');
  eq(raize.tr, 'AT', 'transmission');
  eq(raize.col, 'WHITE II', 'colour');
  eq(raize.location, 'Hyogo', 'location without the Japan suffix');
  eq(raize.url, 'https://www.goo-net-exchange.com/usedcars/TOYOTA/RAIZE/700071023230260905001/', 'absolute detail URL');
  ok(raize.image && raize.image.startsWith('https://picture1.goo-net.com/'), 'cover photo from the card');
  eq(jimny.model, 'Jimny Nomade', 'second card model');
  eq(jimny.km, '1200', 'comma mileage parsed');
  eq(r.pagination.total, 500, 'six-figure totals cap the page count at 500 (124,645 cars ÷ 20 would be 6,233)');
  ok(!looksLikeStub(exchangeListingHtml), 'an exchange listing page is never mistaken for a bot-gate stub');
  eq(countExchangeCarLinks(exchangeListingHtml), 2, 'the exchange car-link count sees both cards');
  eq(pageDiagnostics(exchangeListingHtml).exchangeCarLinks, 2, 'and pageDiagnostics reports it');
}

const exchangeDetailHtml = `<!DOCTYPE html><html lang="en"><head>
<script type="application/ld+json">{"@context":"https://schema.org/","@type":"Product","url":"https://www.goo-net-exchange.com/usedcars/TOYOTA/RAIZE/700071023230260905001/","name":"TOYOTA RAIZE Z","image":"https://picture1.goo-net.com/7000710232/30260905/J/70007102323026090500100.jpg","color":"WHITE II","brand":{"@type":"Brand","name":"TOYOTA"},"offers":{"@type":"Offer","priceCurrency":"JPY","price":"2971800"}}</script>
</head><body>
<img src="https://www.goo-net-exchange.com/common/assets/img/common/icon/icn_location.svg" alt="Location"> Hyogo Japan </p>
<h1>TOYOTA RAIZE Z</h1>
<dl><dt>Month/Year</dt><dd>06.2026</dd></dl>
<dl><dt>Color</dt><dd>WHITE II</dd></dl>
<dl><dt>Mileage</dt><dd> 5 km </dd></dl>
<dl><dt>Repaired</dt><dd>No Repair</dd></dl>
<dl><dt>Steering</dt><dd>Right</dd></dl>
<dl><dt>Transmission</dt><dd>AT</dd></dl>
<dl><dt>Fuel</dt><dd>GASOLINE</dd></dl>
<dl><dt>Drive System</dt><dd>2WD</dd></dl>
<dl><dt>Doors</dt><dd>5D</dd></dl>
<dl><dt>Displacement</dt><dd>1200cc</dd></dl>
<img src="https://picture1.goo-net.com/071/0710232/J/0710232A30260905W00101.jpg">
<img src="https://picture1.goo-net.com/071/0710232/J/0710232A30260905W00102.jpg">
<img src="https://picture1.goo-net.com/071/0710232/P/0710232A30260905W00101.jpg">
<img src="https://picture1.goo-net.com/7000705929/30261027/J/70007059293026102700300.jpg">
</body></html>`;

console.log('\n-- exchange: detail page parses English specs + JSON-LD --');
{
  const d = parseDetailPage(exchangeDetailHtml, 'https://www.goo-net-exchange.com/usedcars/TOYOTA/RAIZE/700071023230260905001/');
  eq(d.goonet_id, '700071023230260905001', 'stock from the URL');
  eq(d.make, 'Toyota', 'make');
  eq(d.model, 'Raize', 'model');
  eq(d.title, 'TOYOTA RAIZE Z', 'title from h1');
  eq(d.year, 2026, 'year from Month/Year');
  eq(d.km, '5', 'mileage');
  eq(d.fuel, 'Petrol', 'GASOLINE maps to the site’s Petrol');
  eq(d.st, 'RHD', 'Right → RHD');
  eq(d.drv, '2WD', 'drive system');
  eq(d.eng, '1,200cc', 'displacement formatted like the rest of the site');
  eq(d.tr, 'AT', 'transmission');
  eq(d.col, 'WHITE II', 'colour');
  eq(d.repair_history, 'No', 'No Repair → No');
  eq(d.body, 'SUV', 'body comes from the curated model map, English pass (the exchange prints no body row)');
  eq(d.location, 'Hyogo', 'location');
  eq(d.price_jpy, 2971800, 'price from the JSON-LD offer');
  eq(d.image, 'https://picture1.goo-net.com/7000710232/30260905/J/70007102323026090500100.jpg', 'JSON-LD cover first');
  eq(d.photo_count, 3, 'gallery: cover + the two /J/ shots of THIS car');
  ok(!d.images.some(u => u.includes('30261027')), 'the recommended-cars strip cannot donate another car’s photos');
  ok(!d.images.some(u => u.includes('/P/')), 'thumbnails are never imported');

  const merged = mergeCardAndDetail(parseListingPage(exchangeListingHtml).cars[0], d);
  eq(merged.make, 'Toyota', 'card+detail merge keeps the make');
  eq(merged.photo_count, 3, 'merge keeps the richer gallery');
  const gate = qualityScore({ ...merged, images: [1,2,3,4,5].map(i => `https://picture1.goo-net.com/071/0710232/J/0710232A30260905W0010${i}.jpg`) }, { minPhotos: 5 });
  ok(gate.pass, 'a complete exchange car passes the quality gate (no condition rating is forgiven): ' + gate.reasons.join(', '));
}

console.log('\n-- exchange: body type is derived, never left to a missing row --');
{
  // The 2026-11-04 production run read the exchange perfectly and then
  // skipped all 17 cars with "missing fields: body" — the exchange, like the
  // domestic site (GOONET-SYNC.md fix #5), prints no body-type row, and
  // bodyForModel only knew the Japanese model names. The English pass:
  eq(bodyForModel('TOYOTA RAIZE Z'), 'SUV', 'Raize reads as SUV from the curated map’s own English name');
  eq(bodyForModel('Toyota Yaris Cross Z'), 'SUV', 'Yaris Cross is SUV — longest match wins');
  eq(bodyForModel('Toyota Yaris G'), 'Hatchback', 'plain Yaris stays a hatchback');
  eq(bodyForModel('Toyota Roomy'), 'MPV', 'exchange-era additions cover common exports the map lacked');
  eq(bodyForModel('Suzuki Jimny Nomade'), 'SUV', 'Jimny Nomade (the 1.5L 5-door) is SUV, not Kei');
  eq(bodyForModel('Suzuki Jimny XC'), 'Kei', 'the kei Jimny stays Kei');
  eq(bodyForModel('Suzuki Solio'), 'MPV', 'Solio resolves (the map used to misspell it "Sonio")');
  eq(bodyForModel('Toyota Dyna'), 'Truck', 'work vehicles classify');
  eq(bodyForModel('Toyota Vanguard'), null, 'word boundaries: Vanguard is never read as a van');
  eq(bodyForModel('Some Convertible Thing'), 'Convertible', 'generic body words still classify');
  eq(bodyForModel('Completely Unknown Model'), null, 'an unknown model stays null — skipped honestly, never guessed');

  // Kei backstop: a kei car IS a ≤660cc engine (Japanese law, not a guess).
  const keiDetail = exchangeDetailHtml
    .replace(/RAIZE/g, 'MISTERIO').replace(/Raize/g, 'Misterio')
    .replace('<dd>1200cc</dd>', '<dd>660cc</dd>')
    .replace(/TOYOTA RAIZE Z/g, 'TOYOTA MISTERIO Z');
  const kd = parseDetailPage(keiDetail, 'https://www.goo-net-exchange.com/usedcars/TOYOTA/MISTERIO/700071023230260905001/');
  eq(kd.body, 'Kei', 'an unknown model with a 660cc engine is a kei car by definition');

  // End to end: a merged exchange car carries every required import field.
  const card = parseListingPage(exchangeListingHtml).cars[0];
  const detail = parseDetailPage(exchangeDetailHtml, card.url);
  const merged = mergeCardAndDetail(card, detail);
  const required = ['make', 'model', 'year', 'price_jpy', 'km', 'fuel', 'body'];
  eq(required.filter(f => !merged[f] || merged[f] === 'Unknown').join(','), '',
    'no required field is missing — the "missing fields: body" skip storm cannot recur for mapped models');
}

console.log('\n-- on-demand keyword → exchange search URL --');
{
  const B = 'https://www.goo-net-exchange.com';
  const u = q => parseCarKeyword(q)?.url || null;
  eq(u('Toyota Alphard 2020'), B + '/usedcars/TOYOTA/ALPHARD/', 'make + model + year → model landing');
  eq(parseCarKeyword('Toyota Alphard 2020').yearMin, 2020, 'a single year bounds both ends');
  eq(parseCarKeyword('prado 2018 2022').yearMax, 2022, 'two years make a range');
  eq(u('prado'), B + '/usedcars/TOYOTA/LAND_CRUISER_PRADO/', 'nicknames expand (prado → Land Cruiser Prado)');
  eq(u('jimny'), B + '/usedcars/SUZUKI/JIMNY/', 'a model alone announces its make');
  eq(u('alphard hybrid'), B + '/usedcars/TOYOTA/ALPHARD_HYBRID/', 'longest model name wins');
  eq(u('hiace wagon'), B + '/usedcars/TOYOTA/HIACE_WAGON/', 'hiace wagon is not rewritten to the van');
  eq(u('hiace'), B + '/usedcars/TOYOTA/HIACE_VAN/', 'bare hiace means the van everyone exports');
  eq(u('honda cr-v'), B + '/usedcars/HONDA/CR_V/', 'hyphens normalize into the slug underscore');
  eq(u('mercedes e-class'), B + '/usedcars/MERCEDES_BENZ/E_CLASS/', 'european makes resolve');
  eq(u('fairlady z'), B + '/usedcars/NISSAN/FAIRLADY_Z/', 'multi-word slugs match the live href shape');
  eq(u('toyota'), B + '/usedcars/TOYOTA/', 'make-only yields the make landing (the API asks for a model)');
  eq(parseCarKeyword('toyota')?.modelSlug, null, 'make-only carries no model slug');
  eq(parseCarKeyword('random words here'), null, 'gibberish is refused, not guessed');
  eq(modelSlug('Land Cruiser 250'), 'LAND_CRUISER_250', 'slug rule matches the live hrefs');
  // Model landings paginate by GET offset exactly like summary.php —
  // verified live 2026-11-05: /usedcars/TOYOTA/ALPHARD/?offset=20 returned
  // the next, different cards.
  eq(listingPageUrlFor(B + '/usedcars/TOYOTA/ALPHARD/', 2), B + '/usedcars/TOYOTA/ALPHARD/?offset=20',
    'model landing page 2 → ?offset=20');
  eq(listingPageUrlFor(B + '/usedcars/TOYOTA/ALPHARD/', 1), B + '/usedcars/TOYOTA/ALPHARD/',
    'model landing page 1 is the bare landing');
}

console.log('\n-- exchange: owner-pasted URLs and delisting --');
{
  const p1 = parseGoonetCarUrl('https://www.goo-net-exchange.com/usedcars/TOYOTA/RAIZE/700071023230260905001/');
  ok(p1.ok, 'an exchange detail URL is accepted');
  eq(p1.stock, '700071023230260905001', 'stock extracted');
  eq(p1.url, 'https://www.goo-net-exchange.com/usedcars/TOYOTA/RAIZE/700071023230260905001/', 'URL rebuilt from parsed segments');
  ok(!parseGoonetCarUrl('https://www.goo-net-exchange.com.evil.tld/usedcars/TOYOTA/RAIZE/700071023230260905001/').ok,
    'a lookalike host is still rejected');
  ok(!parseGoonetCarUrl('https://www.goo-net.com/usedcars/TOYOTA/RAIZE/700071023230260905001/').ok,
    'the exchange path on the domestic host is rejected (hosts and paths stay paired)');
  const legacy = parseGoonetCarUrl('https://www.goo-net.com/usedcar/spread/goo/15/988026062900208975002.html');
  ok(legacy.ok, 'legacy domestic detail URLs still validate');
  eq(extractStockFromUrl('https://www.goo-net-exchange.com/usedcars/SUZUKI/JIMNY_NOMADE/700070592930261030002/'),
    '700070592930261030002', 'stock from an exchange URL');
  ok(isDelistedPage({ ok: false, status: 404, html: '<html>Not found</html>' }),
    'the exchange answers a dead listing with a plain 404 — verified live — and 404 already means delisted');
  ok(!isDelistedPage({ ok: false, status: 0, html: '' }),
    'a network failure still never counts as delisted (old domestic rows are safe forever)');
}

console.log('\n-- exchange: fetchPage treats the exchange as a first-class host --');
{
  resetFetchState();
  let exCalls = mockFetch(u => {
    if (u.startsWith('https://www.goo-net-exchange.com/')) return { body: exchangeListingHtml };
    return { body: 'unexpected' };
  });
  const r = await fetchPage(DEFAULT_SEARCH_URL, { timeoutMs: 2000 });
  ok(r.ok, 'an exchange listing fetch succeeds directly');
  eq(r.via, 'direct', 'no relay needed — the exchange answers datacenter IPs');
  ok(!exCalls.some(c => c.url === 'https://www.goo-net.com/'), 'no domestic warm-up call for an exchange URL');
  ok(!exCalls.some(c => c.url.startsWith(JINA_RELAY)), 'and no relay call when the page is real');
  ok(!exCalls.some(c => (c.headers || {})['Cookie']), 'the domestic cookie jar never leaks to the exchange host');
  eq(parseListingPage(r.html).cars.length, 2, 'the fetched page parses into cards end-to-end');

  // A network-dead exchange fetch still earns the relay ladder.
  resetFetchState();
  exCalls = mockFetch(u => {
    if (u.startsWith(JINA_RELAY)) return { body: exchangeListingHtml };
    throw new Error('ECONNRESET');
  });
  const r2 = await fetchPage(DEFAULT_SEARCH_URL, { timeoutMs: 2000 });
  eq(r2.via, 'relay', 'a dead exchange socket still falls back to the relay');
  eq(parseListingPage(r2.html).diagnostics.cardSource, 'exchange', 'and the relayed page parses as exchange');
}

console.log('\n-- low-to-high price filter & sort helpers --');
{
  eq(carPriceJpy({ price_jpy: 450000 }), 450000, 'carPriceJpy reads direct price_jpy');
  eq(carPriceJpy({ total_price_jpy: 520000 }), 520000, 'carPriceJpy falls back to total_price_jpy');
  ok(carPriceJpy({ price_usd: 4080 }, 0.0068) === 600000, 'carPriceJpy converts USD back to JPY when needed');
  eq(carPriceJpy({}), null, 'carPriceJpy returns null when no price exists');

  const applied = applyExchangePriceFilter(
    'https://www.goo-net-exchange.com/php/search/summary.php?b_to_b_price_min=1000000&b_to_b_price_max=3000000&search_type=price_search',
    { maxPriceJpy: 1200000, minPriceJpy: 400000 }
  );
  ok(applied.includes('b_to_b_price_max=1200000') && applied.includes('b_to_b_price_min=400000'),
    'applyExchangePriceFilter updates price bounds on exchange search URLs');
  ok(!applied.includes('search_type'),
    'a search URL that still carries search_type leaves the filter without it (goo-net 500s on it)');
  const untouchedModel = applyExchangePriceFilter('https://www.goo-net-exchange.com/usedcars/TOYOTA/ALPHARD/', { maxPriceJpy: 1200000 });
  eq(untouchedModel, 'https://www.goo-net-exchange.com/usedcars/TOYOTA/ALPHARD/',
    'applyExchangePriceFilter leaves make/model landing URLs clean');

  const sample = [
    { goonet_id: 'hi', price_jpy: 1950000 },
    { goonet_id: 'na', price_jpy: null },
    { goonet_id: 'lo', price_jpy: 390000 },
    { goonet_id: 'mid', price_jpy: 890000 },
  ];
  const asc = filterAndSortCarsByPrice(sample, { maxPriceJpy: 1500000, minPriceJpy: 350000, sort: 'price_asc' });
  eq(asc.filteredOut.length, 1, 'card exceeding maxPriceJpy is filtered out');
  eq(asc.filteredOut[0].card.goonet_id, 'hi', 'highest priced card excluded cleanly');
  eq(asc.kept.map(c => c.goonet_id), ['lo', 'mid', 'na'], 'low-to-high default sorts priced cars ascending ahead of unpriced cards');

  const desc = filterAndSortCarsByPrice(sample, { sort: 'price_desc' });
  eq(desc.kept.map(c => c.goonet_id), ['hi', 'mid', 'lo', 'na'], 'price_desc reverses priced cars while keeping unpriced last');

  const src = filterAndSortCarsByPrice(sample, { sort: 'source' });
  eq(src.kept.map(c => c.goonet_id), ['hi', 'na', 'lo', 'mid'], 'source sort preserves original listing order');
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
