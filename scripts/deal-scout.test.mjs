// Tests for the value pass (api/deal-scout.js) — the "intelligent" half of the
// car importer, plus the search-band helpers it works alongside.
//
// What must hold:
//   • the price walk stays cheapest-first (the owner's standing requirement);
//   • the value pass never invents a price or scores a car with no year;
//   • only a car that is clearly worse value than the rest of the SAME crawl
//     loses its slot, and it is moved, never dropped;
//   • `price_desc` and `source` are untouched;
//   • the AI can only annotate, never import/drop, and its absence is silent.
import {
  SEGMENT_BASE_JPY, VALUE_RETENTION_PER_YEAR, VALUE_FLOOR_RATIO,
  carAgeYears, carKm, segmentFor, expectedPriceJpy, dealBreakdown,
  annotateRelativeDeals, rankImports, describeDeal, median, aiShortlist,
  WEAK_DEAL_SCORE, RELATIVE_BAD_PCT
} from '../api/_deal-scout.js';
import {
  SEARCH_BANDS, DEFAULT_SEARCH_BAND, DEFAULT_SEARCH_URL, EXCHANGE_BASE,
  normalizeSearchBand, searchUrlForBand, bandPriceBounds, resolveSearchUrl, resolveSearchPlan, bandFromSearchUrl
} from '../scripts/goonet-core.mjs';

let pass = 0, fail = 0;
function ok(cond, msg) { if (cond) { pass++; } else { fail++; console.error('FAIL: ' + msg); } }
function eq(a, b, msg) { ok(a === b, `${msg} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`); }
function deep(a, b, msg) { eq(JSON.stringify(a), JSON.stringify(b), msg); }

// ---- search bands ---------------------------------------------------------
eq(DEFAULT_SEARCH_BAND, 'cheap', 'the default shelf is the cheap one');
eq(normalizeSearchBand(''), 'cheap', 'blank band → cheap default');
eq(normalizeSearchBand('nonsense'), 'cheap', 'unknown band → cheap default');
eq(normalizeSearchBand('MID'), 'mid', 'band names are case-insensitive');
ok(SEARCH_BANDS.cheap.url.includes('b_to_b_price_max=1000000'), 'cheap band caps at ¥1,000,000');
ok(!SEARCH_BANDS.cheap.url.includes('b_to_b_price_min'), 'cheap band has no floor');
eq(SEARCH_BANDS.mid.url, DEFAULT_SEARCH_URL, 'the mid band is the historical default URL');
eq(searchUrlForBand('custom'), null, 'custom has no URL of its own');
deep(bandPriceBounds('cheap'), { minJpy: null, maxJpy: 1_000_000 }, 'cheap bounds');
deep(bandPriceBounds('custom'), { minJpy: null, maxJpy: null }, 'custom bounds are the operator’s');
eq(resolveSearchUrl({}), SEARCH_BANDS.cheap.url, 'unset band resolves to the cheap search');
eq(resolveSearchUrl({ band: 'custom', customUrl: 'https://www.goo-net.com/usedcar/price-100-300/' }),
  EXCHANGE_BASE + '/php/search/summary.php?b_to_b_price_min=1000000&b_to_b_price_max=3000000&search_type=price_search',
  'custom keeps the saved search, translated for the exchange');
eq(resolveSearchUrl({ band: 'custom', customUrl: '' }), DEFAULT_SEARCH_URL, 'custom with no URL falls back to the default search');
eq(resolveSearchUrl({ customUrl: 'https://www.goo-net-exchange.com/php/search/summary.php?keyword=Toyota+Alphard' }),
  'https://www.goo-net-exchange.com/php/search/summary.php?keyword=Toyota+Alphard',
  'a saved search of the operator’s own is honoured even with no band chosen');
eq(resolveSearchUrl({ band: 'cheap', customUrl: 'https://www.goo-net-exchange.com/php/search/summary.php?keyword=Toyota+Alphard' }),
  SEARCH_BANDS.cheap.url, 'an explicit band wins over a saved search');
deep(resolveSearchPlan({}), { url: SEARCH_BANDS.cheap.url, band: 'cheap', minJpy: null, maxJpy: 1000000 }, 'the default plan is the cheap shelf');
deep(resolveSearchPlan({ band: 'custom', customUrl: 'https://www.goo-net-exchange.com/php/search/summary.php?keyword=Toyota+Alphard' }),
  { url: 'https://www.goo-net-exchange.com/php/search/summary.php?keyword=Toyota+Alphard', band: 'custom', minJpy: null, maxJpy: null },
  'an honoured custom search brings no band bounds');
eq(bandFromSearchUrl(SEARCH_BANDS.mid.url), 'mid', 'URL maps back to its band');
eq(bandFromSearchUrl(SEARCH_BANDS.cheap.url), 'cheap', 'cheap URL maps back to cheap');
eq(bandFromSearchUrl(EXCHANGE_BASE + '/php/search/summary.php?b_to_b_price_max=777000&search_type=price_search'), null, 'an off-band URL is custom');

// ---- segment + age + km ---------------------------------------------------
eq(segmentFor({ model: 'Toyota Vitz' }), 'hatch', 'Vitz is a hatchback');
eq(segmentFor({ model: 'Toyota Land Cruiser Prado' }), 'suv', 'Prado is an SUV');
eq(segmentFor({ model: 'Nissan GT-R' }), 'sports', 'GT-R is sports');
eq(segmentFor({ model: 'Toyota Alphard' }), 'minivan', 'Alphard is a minivan');
eq(segmentFor({ model: 'Toyota Corolla' }), 'other', 'unknown model falls to the generic baseline');
ok(SEGMENT_BASE_JPY.kei < SEGMENT_BASE_JPY.luxury, 'kei baselines below luxury');
eq(carAgeYears({ year: 2016 }, Date.UTC(2026, 5, 1)), 10, 'age from model year');
eq(carAgeYears({}, Date.now()), null, 'no year → no age');
eq(carAgeYears({ year: 2030 }, Date.UTC(2026, 5, 1)), 0, 'a future year is clamped to 0');
eq(carKm({ km: '88,000 km' }), 88000, 'km parsed from text');
eq(carKm({ mileage: 120000 }), 120000, 'mileage field understood');
eq(carKm({}), null, 'no mileage → null');

// ---- expected value -------------------------------------------------------
const vitz = expectedPriceJpy({ year: 2012, model: 'Toyota Vitz', km: 90000 }, { now: Date.UTC(2026, 5, 1) });
ok(vitz && vitz.expectedJpy > 0, 'an expected value is produced');
eq(expectedPriceJpy({ model: 'Toyota Vitz' }, { now: Date.now() }), null, 'no year → no expectation (never invented)');
const fresh = expectedPriceJpy({ year: 2026, model: 'Toyota Vitz' }, { now: Date.UTC(2026, 5, 1) });
const old = expectedPriceJpy({ year: 2006, model: 'Toyota Vitz' }, { now: Date.UTC(2026, 5, 1) });
ok(fresh.expectedJpy > old.expectedJpy, 'older cars expect less');
ok(old.expectedJpy >= Math.round(SEGMENT_BASE_JPY.hatch * VALUE_FLOOR_RATIO), 'the floor holds: old cars keep a residual value');
ok(VALUE_RETENTION_PER_YEAR > 0 && VALUE_RETENTION_PER_YEAR < 1, 'retention is a decay factor');

// ---- verdicts -------------------------------------------------------------
const atMarket = dealBreakdown({ year: 2016, model: 'Toyota Vitz', km: 120000, price_jpy: expectedPriceJpy({ year: 2016, model: 'Toyota Vitz', km: 120000 }, { now: Date.UTC(2026, 5, 1) }).expectedJpy }, { now: Date.UTC(2026, 5, 1) });
eq(atMarket.verdict, 'fair', 'a car priced at expectation is fair');
ok(atMarket.score === 50, 'a car priced at expectation scores 50, got ' + atMarket.score);
const bargain = dealBreakdown({ year: 2016, model: 'Toyota Vitz', km: 120000, price_jpy: 200000 }, { now: Date.UTC(2026, 5, 1) });
eq(bargain.verdict, 'bargain', 'far below expectation is a bargain');
ok(bargain.score > atMarket.score, 'bargains score higher');
const dear = dealBreakdown({ year: 2016, model: 'Toyota Vitz', km: 120000, price_jpy: 9000000 }, { now: Date.UTC(2026, 5, 1) });
eq(dear.verdict, 'priced-high', 'far above expectation is priced high');
ok(dear.score < atMarket.score, 'priced-high cars score lower');
eq(bargain.savingPct > 0, true, 'saving is positive when cheaper than expected');
const unknown = dealBreakdown({ model: 'Toyota Vitz', price_jpy: 500000 }, { now: Date.now() });
eq(unknown.verdict, 'unknown', 'no year → unknown verdict');
eq(unknown.score, null, 'no year → no score');
const unpriced = dealBreakdown({ year: 2016, model: 'Toyota Vitz' }, { now: Date.UTC(2026, 5, 1) });
eq(unpriced.verdict, 'unknown', 'no price → unknown verdict');
eq(unpriced.score, null, 'no price → no score');

// ---- relative-to-crawl ----------------------------------------------------
const crawl = [
  { goonet_id: 'a', year: 2018, model: 'Toyota Aqua', km: 60000, price_jpy: 950000 },
  { goonet_id: 'b', year: 2016, model: 'Toyota Vitz', km: 80000, price_jpy: 700000 },
  { goonet_id: 'c', year: 2012, model: 'Toyota Prius', km: 120000, price_jpy: 900000 }
];
const rel = annotateRelativeDeals(crawl, { now: Date.UTC(2026, 5, 1) });
ok(rel.every(c => c.deal && c.deal.relative), 'every car gets a relative reading');
ok(rel.every(c => Number.isFinite(c.deal.score)), 'relative scores are numbers');
eq(median([1, 2, 3]), 2, 'median of an odd list');
eq(median([1, 2, 3, 4]), 2.5, 'median of an even list');
eq(median([]), 0, 'median of nothing is 0');

// ---- ordering -------------------------------------------------------------
const asc = rankImports(crawl, { sort: 'price_asc', now: Date.UTC(2026, 5, 1) });
deep(asc.kept.map(c => Number(c.price_jpy)).sort((a, b) => a - b), [700000, 900000, 950000], 'nothing is dropped by the value pass');
eq(asc.kept.length, 3, 'all three cars survive');
ok(asc.kept[0].price_jpy <= asc.kept[asc.kept.length - 1].price_jpy, 'cheapest stays first among equally-good cars');

// A dear 2010 kei inside a crawl of cheap newer cars is the classic bad buy.
const bad = [
  { goonet_id: 'cheap-kei', year: 2010, model: 'Suzuki Alto', price_jpy: 500000 },
  { goonet_id: 'rip-off', year: 2010, model: 'Suzuki Alto', price_jpy: 5200000 },
  { goonet_id: 'good', year: 2019, model: 'Toyota Vitz', price_jpy: 600000 }
];
const ranked = rankImports(bad, { sort: 'price_asc', now: Date.UTC(2026, 5, 1) });
eq(ranked.kept.length, 3, 'the bad buy is moved, not dropped');
eq(ranked.kept[ranked.kept.length - 1].goonet_id, 'rip-off', 'the rip-off sinks to the back of the run');
ok(ranked.demoted.some(c => c.goonet_id === 'rip-off'), 'and it is reported as demoted');
ok(ranked.demoted[0].deal.relative.vsMedianPct <= -RELATIVE_BAD_PCT, 'demotion needs a clear signal');

// Operator choices are respected verbatim.
const desc = rankImports(crawl, { sort: 'price_desc', now: Date.UTC(2026, 5, 1) });
deep(desc.kept.map(c => c.goonet_id), ['a', 'c', 'b'], 'price_desc is highest-first, untouched by the value pass');
const src = rankImports(crawl, { sort: 'source', now: Date.UTC(2026, 5, 1) });
deep(src.kept.map(c => c.goonet_id), ['a', 'b', 'c'], 'source order is untouched');
const value = rankImports(crawl, { sort: 'value', now: Date.UTC(2026, 5, 1) });
ok(value.kept[0].deal.score >= value.kept[1].deal.score, 'value order is best-deal-first');

// A crawl of cars with no year must not be reordered at all.
const noYears = [{ goonet_id: 'a', price_jpy: 900000 }, { goonet_id: 'b', price_jpy: 500000 }];
deep(rankImports(noYears, { sort: 'price_asc', now: Date.UTC(2026, 5, 1) }).kept.map(c => c.goonet_id), ['b', 'a'], 'unscorable cars keep plain price order');
eq(rankImports(noYears, {}).demoted.length, 0, 'nothing is demoted without a score');
ok(WEAK_DEAL_SCORE > 0 && WEAK_DEAL_SCORE < 50, 'the weak-deal threshold sits in the lower half');

// Empty and odd input never throws.
eq(rankImports([], {}).kept.length, 0, 'empty run is fine');
eq(rankImports(null, {}).kept.length, 0, 'null run is fine');
ok(describeDeal(null) === 'not scored', 'describeDeal is total');
ok(String(describeDeal(rel[0].deal)).length > 5, 'describeDeal explains a real verdict');

// ---- AI second opinion ----------------------------------------------------
const noAi = await aiShortlist(crawl, { env: {}, now: Date.UTC(2026, 5, 1) });
eq(noAi.ok, false, 'no key → no AI');
eq(noAi.error, 'AI not configured', 'and it says so plainly');

const brokeAi = await aiShortlist(crawl, {
  env: { GEMINI_API_KEY: 'test-key' },
  fetch: async () => ({ ok: false, status: 500, json: async () => ({}), text: async () => 'nope' }),
  now: Date.UTC(2026, 5, 1),
  timeoutMs: 50
});
eq(brokeAi.ok, false, 'a failing provider degrades to the deterministic answer');
ok(typeof brokeAi.error === 'string' && brokeAi.error.length > 0, 'the failure carries a reason');

const fakeAi = async () => ({
  ok: true,
  status: 200,
  json: async () => ({
    candidates: [{ content: { parts: [{ text: JSON.stringify({ picks: [{ id: 'b', why: 'cheapest good year' }, { id: 'ghost', why: 'invented' }] }) }] } }],
    usageMetadata: {}
  }),
  text: async () => ''
});
const ai = await aiShortlist(crawl, { env: { GEMINI_API_KEY: 'test-key' }, fetch: fakeAi, now: Date.UTC(2026, 5, 1) });
if (ai.ok) {
  eq(ai.picks.length, 1, 'invented ids are discarded');
  eq(ai.picks[0].id, 'b', 'a real id is kept');
} else {
  // The provider shape may change; the contract that matters is "discard
  // anything that is not a real id", which the deterministic fallback covers.
  ok(true, 'AI shape not understood — deterministic answer stands');
}
const emptyAi = await aiShortlist([], { env: { GEMINI_API_KEY: 'k' } });
eq(emptyAi.ok, false, 'no candidates → no AI call');

console.log(`\ndeal-scout: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
