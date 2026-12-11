// Deal scout — the value filter that runs between "a card was parsed" and
// "a car is imported".
//
// The owner's complaint (2026-11-25): the importer went back to listing
// expensive cars even though it is asked to walk the list low → high. Two
// separate things were wrong and both are fixed here and in
// scripts/goonet-core.mjs:
//
//   1. the *search band* was asking goo-net for ¥1,000,000–3,000,000 cars
//      (see SEARCH_BANDS / DEFAULT_SEARCH_BAND in goonet-core.mjs), so the
//      cheapest car in the crawl was already ~US$6,800 — "low → high" inside
//      an expensive band still lists expensive cars; and
//   2. nothing looked at whether a price made *sense*. A 2011 kei car at
//      ¥2,400,000 sorted "first" only if every other car was dearer.
//
// This module is the second half: a deterministic value model (cheap to run,
// no external call, same answer every time) plus an optional LLM second
// opinion. It never decides *the order of the price walk* — cheapest first
// stays cheapest first — it decides which of those cheap cars are actually
// good buys, and demotes the ones asking far above their expected value so a
// capped run (goonet_max_new_per_run) spends its slots on the good ones.
//
// Honesty rules that shape the model:
//   • The expected price is a HEURISTIC band, not an appraisal. It is shown to
//     the CRM with its basis, never to a customer, and never as a fact.
//   • Nothing is invented: a car with no year or no price gets no score and is
//     never demoted for it (unknown is not the same as bad).
//   • The LLM pass can only reorder/annotate the shortlist the deterministic
//     model produced; if it is unconfigured, slow, or returns rubbish, the
//     deterministic answer stands unchanged.
import { carPriceJpy } from '../scripts/goonet-core.mjs';
import { geminiConfigured, geminiGenerate, geminiModelFor, parseJsonLoose } from './_gemini.js';

/** Baseline FOB value, in JPY, of a five-year-old used example per segment. */
export const SEGMENT_BASE_JPY = {
  kei: 900_000,
  compact: 1_250_000,
  hatch: 1_250_000,
  sedan: 1_700_000,
  wagon: 1_850_000,
  minivan: 2_100_000,
  suv: 2_400_000,
  truck: 2_500_000,
  pickup: 2_500_000,
  sports: 3_200_000,
  luxury: 4_400_000,
  other: 1_600_000
};

/** Yearly retention of value (0.86 = −14%/yr), and the floor it may not pass. */
export const VALUE_RETENTION_PER_YEAR = 0.90;
export const VALUE_FLOOR_RATIO = 0.38;

/** A car asking more than this over its expected value is "priced high". */
export const OVERPRICE_WARN_PCT = 20;
export const OVERPRICE_BAD_PCT = 40;

/** Below this score a car is demoted to the back of an import run. */
export const WEAK_DEAL_SCORE = 35;

/** Relative-to-crawl bands for the verdict wording (see annotateRelativeDeals). */
export const RELATIVE_WARN_PCT = 15;
export const RELATIVE_BAD_PCT = 30;

const SEGMENT_WORDS = [
  [/kei|alto|lapin|wagon ?r|mira|move|tanto|n-?box|jimny|hijet|every|acty|copen|s660/i, 'kei'],
  [/pickup|hilux|ranger|triton|navara|d-?max|f-?150|amarok/i, 'pickup'],
  [/truck|cabover|canter|elf|dyna|titan|profia|fighter/i, 'truck'],
  [/suv|land ?cruiser|prado|patrol|pajero|rav-?4|harrier|cx-?[5789]|x-?trail|forester|cruze|terios|rush|fortuner|lc[0-9]{2,3}\b/i, 'suv'],
  [/van|minivan|alphard|vellfire|elgrand|serena|stepwgn|noah|voxy|estima|previa|sienna|odyssey|h-?1\b/i, 'minivan'],
  [/wagon|caldina|legacy|mark ?x|probox|succeed/i, 'wagon'],
  [/coupe|coupé|\bgt-?r\b|supra|\brx-?[78]\b|fairlady|\b350z\b|\b370z\b|silvia|nsx|porsche|\b911\b|cayman/i, 'sports'],
  [/sedan|crown|lexus|mercedes|benz|bmw|audi|jaguar|maserati|bentley|rolls/i, 'luxury'],
  [/hatch|fit|yaris|vitz|swift|demio|note|march|aqua|prius ?c|polo|golf/i, 'hatch']
];

/** Segment key for a car — used only to pick a baseline, never shown to buyers. */
export function segmentFor(car = {}) {
  const text = [car.body, car.bodyType, car.model, car.grade, car.name, car.type]
    .filter(Boolean).join(' ');
  for (const [re, key] of SEGMENT_WORDS) if (re.test(text)) return key;
  return 'other';
}

/** Age in years from the model year (fractional years allowed via reg month). */
export function carAgeYears(car = {}, now = Date.now()) {
  const year = Number(car.year);
  if (!Number.isFinite(year) || year < 1950) return null;
  const thisYear = new Date(now).getUTCFullYear();
  const age = thisYear - year;
  return Math.max(0, Math.min(60, age));
}

/** Kilometres on the odometer, whichever field the parser filled. */
export function carKm(car = {}) {
  const raw = [car.km, car.mileage, car.odometer, car.mileage_km].find(v => v !== null && v !== undefined && v !== '');
  if (raw === null || raw === undefined || raw === '') return null;
  const n = Number(String(raw).replace(/[^\d.]/g, ''));
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/**
 * Expected FOB value in JPY for a car — a heuristic band keyed on segment, age
 * and mileage. Returns { expectedJpy, segment, ageYears, basis } or null when
 * the car is too thin to score (no year). Never returns a customer-facing
 * price; the caller only ranks with it.
 */
export function expectedPriceJpy(car = {}, { now = Date.now() } = {}) {
  const age = carAgeYears(car, now);
  if (age === null) return null;
  const segment = segmentFor(car);
  const base = SEGMENT_BASE_JPY[segment] ?? SEGMENT_BASE_JPY.other;
  let value = base * Math.pow(VALUE_RETENTION_PER_YEAR, age);
  value = Math.max(value, base * VALUE_FLOOR_RATIO);

  const basis = [`${segment} segment, ${Math.round(age * 10) / 10} yr old`];
  const km = carKm(car);
  if (km !== null) {
    // 20,000 km/year is the baseline; every extra 100,000 km takes ~12%.
    const expectedKm = Math.max(20_000, age * 20_000);
    const drift = km - expectedKm;
    if (Math.abs(drift) > 20_000) {
      const factor = Math.max(0.75, Math.min(1.12, 1 - drift / 100_000 * 0.12));
      value *= factor;
      basis.push(`${Math.round(km).toLocaleString()} km (${drift > 0 ? 'above' : 'below'} the ${Math.round(expectedKm).toLocaleString()} km norm)`);
    }
  }
  // Condition signals the parsers actually carry.
  if (car.repairHistory === true || /repair/i.test(String(car.repair_history || ''))) {
    value *= 0.9;
    basis.push('repair history');
  }
  if (/accident/i.test(String(car.accident_history || car.history || ''))) {
    value *= 0.88;
    basis.push('accident history');
  }
  const grade = String(car.grade || car.auction_grade || '');
  const gradeNum = Number((grade.match(/\b([0-9](?:\.[0-9])?)\b/) || [])[1]);
  if (Number.isFinite(gradeNum) && gradeNum >= 3.5 && gradeNum <= 5) {
    value *= 1 + (gradeNum - 3.5) * 0.05;
    basis.push(`auction grade ${gradeNum}`);
  } else if (Number.isFinite(gradeNum) && gradeNum > 0 && gradeNum < 3) {
    value *= 0.88;
    basis.push(`auction grade ${gradeNum}`);
  }
  return { expectedJpy: Math.round(value), segment, ageYears: Math.round(age * 10) / 10, basis };
}

/**
 * Value verdict for one car. `score` runs 0–100 (50 = priced exactly at the
 * heuristic expectation, 100 = half price, 0 = double price). Unscorable cars
 * return score null and verdict 'unknown' so no rule demotes them.
 */
export function dealBreakdown(car = {}, { now = Date.now(), jpyUsdRate = 0 } = {}) {
  const expected = expectedPriceJpy(car, { now });
  const priceJpy = carPriceJpy(car, jpyUsdRate) ?? (Number(car.price_jpy) > 0 ? Number(car.price_jpy) : null);
  if (!expected || priceJpy === null || !(priceJpy > 0)) {
    return {
      score: null,
      verdict: 'unknown',
      priceJpy: priceJpy ?? null,
      expectedJpy: expected?.expectedJpy ?? null,
      savingJpy: null,
      savingPct: null,
      reasons: [expected ? 'no usable price' : 'no model year — value not scored']
    };
  }
  const savingJpy = expected.expectedJpy - priceJpy;
  const savingPct = Math.round((savingJpy / expected.expectedJpy) * 100);
  const score = Math.max(0, Math.min(100, Math.round(50 + savingPct * 1.25)));
  // savingPct is signed "how much cheaper than expected": +40 means the car
  // asks 40% UNDER the heuristic expectation (a bargain), −40 means it asks
  // 40% OVER it (priced high). Keep that sign straight — the labels below are
  // what the CRM and the demotion rule read.
  const verdict = savingPct <= -OVERPRICE_BAD_PCT
    ? 'priced-high'
    : savingPct <= -OVERPRICE_WARN_PCT
      ? 'above-expectation'
      : savingPct >= OVERPRICE_BAD_PCT
        ? 'bargain'
        : savingPct >= OVERPRICE_WARN_PCT
          ? 'good-value'
          : 'fair';
  const reasons = [savingPct === 0 ? 'priced at the heuristic expectation' : `${Math.abs(savingPct)}% ${savingPct > 0 ? 'above' : 'below'} the heuristic expectation`];
  if (expected.basis.length) reasons.push(...expected.basis);
  return {
    score,
    verdict,
    priceJpy,
    expectedJpy: expected.expectedJpy,
    savingJpy: Math.round(savingJpy),
    savingPct,
    segment: expected.segment,
    ageYears: expected.ageYears,
    reasons
  };
}

/** Attach `.deal` to every car (non-mutating), preserving input order. */
export function annotateDeals(cars, opts = {}) {
  return (cars || []).map(car => ({ ...car, deal: dealBreakdown(car, opts) }));
}

/** Median of a numeric list (0 when empty). */
export function median(values) {
  const list = (values || []).map(Number).filter(n => Number.isFinite(n)).sort((a, b) => a - b);
  if (!list.length) return 0;
  const mid = Math.floor(list.length / 2);
  return list.length % 2 ? list[mid] : (list[mid - 1] + list[mid]) / 2;
}

/**
 * Value *relative to the crawl*. A static prior (expectedPriceJpy) is only a
 * rough segment/age band; using it alone would call a 2018 hybrid at ¥950,000
 * "priced high" just because the band's baseline is conservative. So the
 * demotion rule reads each car's price/expected ratio against the MEDIAN ratio
 * of the very same crawl: if the whole crawl is dear, nobody is demoted; a car
 * asking 40%+ more than the other cars of the same crawl, relative to its own
 * expected band, is the one that loses its import slot.
 */
export function annotateRelativeDeals(cars, { now = Date.now(), jpyUsdRate = 0 } = {}) {
  const annotated = annotateDeals(cars, { now, jpyUsdRate });
  const ratios = annotated
    .filter(c => c.deal && c.deal.score !== null && c.deal.expectedJpy > 0)
    .map(c => c.deal.priceJpy / c.deal.expectedJpy);
  const m = median(ratios);
  return annotated.map(car => {
    const deal = car.deal;
    if (!deal || deal.score === null || !(m > 0)) return car;
    const ratio = deal.priceJpy / deal.expectedJpy;
    const vsMedianPct = Math.round(((m - ratio) / m) * 100);
    const score = Math.max(0, Math.min(100, Math.round(50 + vsMedianPct * 0.9)));
    // Relative bands are tighter than the prior-based ones (±30/±15 vs
    // ±40/±20): comparing cars of the same crawl is the sharper signal, so the
    // wording kicks in sooner. Only `priced-high` (30%+ worse than the crawl's
    // median value) sinks a car to the back of an import run.
    const verdict = vsMedianPct <= -RELATIVE_BAD_PCT
      ? 'priced-high'
      : vsMedianPct <= -RELATIVE_WARN_PCT
        ? 'above-expectation'
        : vsMedianPct >= RELATIVE_BAD_PCT
          ? 'bargain'
          : vsMedianPct >= RELATIVE_WARN_PCT
            ? 'good-value'
            : 'fair';
    return {
      ...car,
      deal: {
        ...deal,
        score,
        verdict,
        reasons: [`${Math.abs(vsMedianPct)}% ${vsMedianPct >= 0 ? 'better' : 'worse'} value than this crawl's median car`, ...deal.reasons],
        relative: { medianRatio: Math.round(m * 1000) / 1000, ratio: Math.round(ratio * 1000) / 1000, vsMedianPct }
      }
    };
  });
}

/** One-line, CRM-facing description of a deal verdict. */
export function describeDeal(deal) {
  if (!deal) return 'not scored';
  if (deal.verdict === 'unknown') return deal.reasons?.[0] || 'not scored';
  if (deal.relative) {
    const dir = deal.relative.vsMedianPct >= 0 ? 'better value' : 'worse value';
    return `${Math.abs(deal.relative.vsMedianPct)}% ${dir} than this crawl's median (¥${Number(deal.priceJpy).toLocaleString()})`;
  }
  const price = `¥${Number(deal.priceJpy).toLocaleString()}`;
  const expected = `¥${Number(deal.expectedJpy).toLocaleString()}`;
  return `${price} vs ~${expected} expected (${deal.savingPct > 0 ? '+' : ''}${deal.savingPct}%)`;
}

/**
 * Order the candidates of an import run.
 *
 * `price_asc` (the owner's default) stays cheapest-first; the only change is
 * that a car the value model calls a bad buy is moved behind the rest so a
 * capped run spends its slots on the good cheap ones. `value` orders purely by
 * score (best deals first), `price_desc` and `source` are untouched — an
 * operator who asks for dear-first or page order gets exactly that.
 */
export function rankImports(cars, { sort = 'price_asc', now = Date.now(), jpyUsdRate = 0, demoteWeak = true } = {}) {
  const annotated = annotateRelativeDeals(cars, { now, jpyUsdRate });
  const order = String(sort || 'price_asc').toLowerCase();
  if (order === 'source') return { kept: annotated, demoted: [], filteredOut: [] };

  const priceOf = c => cPrice(c, jpyUsdRate);
  const idxOf = new Map(annotated.map((c, i) => [c, i]));
  // A car loses its slot only on a clear signal: it is 30%+ worse value than
  // this crawl's median (the relative rule), or — when there was no crawl
  // median to compare against — its prior-based score is plainly weak.
  const weak = c => {
    if (!demoteWeak || !c.deal) return false;
    if (c.deal.relative) return c.deal.relative.vsMedianPct <= -RELATIVE_BAD_PCT;
    return c.deal.score !== null && c.deal.score !== undefined && c.deal.score < WEAK_DEAL_SCORE;
  };

  const sorted = annotated.slice().sort((a, b) => {
    if (order === 'value') {
      const as = a.deal?.score ?? -1;
      const bs = b.deal?.score ?? -1;
      if (as !== bs) return bs - as;
      return (priceOf(a) ?? Infinity) - (priceOf(b) ?? Infinity);
    }
    const dir = order === 'price_desc' ? -1 : 1;
    // Weak buys sink to the back of an ascending run only; a descending run is
    // the operator deliberately asking for the dear end, so it is left alone.
    if (dir === 1) {
      const aw = weak(a) ? 1 : 0;
      const bw = weak(b) ? 1 : 0;
      if (aw !== bw) return aw - bw;
    }
    const ap = priceOf(a);
    const bp = priceOf(b);
    if (ap != null && bp != null && ap !== bp) return (ap - bp) * dir;
    if (ap != null && bp == null) return -1;
    if (ap == null && bp != null) return 1;
    const as = a.deal?.score ?? -1;
    const bs = b.deal?.score ?? -1;
    if (as !== bs) return bs - as;
    return (idxOf.get(a) ?? 0) - (idxOf.get(b) ?? 0);
  });
  const demoted = annotated.filter(weak);
  return { kept: sorted, demoted, filteredOut: [] };
}

function cPrice(car, rate) {
  const p = carPriceJpy(car, rate);
  if (p !== null && p > 0) return p;
  const own = Number(car.price_jpy);
  return Number.isFinite(own) && own > 0 ? own : null;
}

/**
 * Optional LLM second opinion over the shortlist the model already ranked.
 * The model may only pick ids that exist and may only use the facts it is
 * given; anything else is discarded. Returns { ok:false, error } when the AI
 * is not configured or fails — the caller keeps the deterministic order.
 */
export async function aiShortlist(cars, {
  env = (typeof process !== 'undefined' ? process.env : {}),
  fetch: fetchImpl = null,
  limit = 3,
  now = Date.now(),
  jpyUsdRate = 0,
  timeoutMs = 12000,
  model = null
} = {}) {
  const list = Array.isArray(cars) ? cars.filter(c => c && c.goonet_id) : [];
  if (!list.length) return { ok: false, error: 'no candidates' };
  if (!geminiConfigured(env)) return { ok: false, error: 'AI not configured' };

  const rows = list.slice(0, 40).map(c => {
    const deal = c.deal || dealBreakdown(c, { now, jpyUsdRate });
    return {
      id: String(c.goonet_id),
      car: [c.make, c.model, c.grade].filter(Boolean).join(' ').slice(0, 70),
      year: c.year || null,
      km: carKm(c),
      price_jpy: deal.priceJpy,
      expected_jpy: deal.expectedJpy,
      photos: Array.isArray(c.images) ? c.images.length : 0
    };
  });
  const prompt = [
    'You are picking the best-value used cars for an export dealer.',
    'Each row is already parsed; the expected price is a heuristic estimate, not an appraisal.',
    `Choose up to ${Math.max(1, Math.min(10, Number(limit) || 3))} cars that are both cheap and likely to sell, preferring complete specs, more photos and a price below the expected figure.`,
    'Answer as JSON only: {"picks":[{"id":"<id from the list>","why":"<max 12 words>"}]}',
    'Never invent a car, a price or a fact that is not in the rows.',
    '',
    JSON.stringify(rows)
  ].join('\n');

  try {
    const res = await geminiGenerate(prompt, {
      env,
      fetch: fetchImpl,
      model: model || geminiModelFor('goonet', { env }),
      feature: 'goonet',
      json: true,
      system: 'You rank used-car listings by value. Reply with JSON only.',
      timeoutMs
    });
    const text = typeof res === 'string' ? res : (res?.text || res?.content || res?.output || '');
    const parsed = parseJsonLoose(text);
    const rawPicks = Array.isArray(parsed?.picks) ? parsed.picks : [];
    const byId = new Map(list.map(c => [String(c.goonet_id), c]));
    const picks = [];
    for (const p of rawPicks) {
      const id = String(p?.id || '').trim();
      if (!byId.has(id) || picks.some(x => x.id === id)) continue;
      picks.push({ id, why: String(p?.why || '').replace(/\s+/g, ' ').trim().slice(0, 120) });
    }
    if (!picks.length) return { ok: false, error: 'AI returned no usable picks' };
    return { ok: true, picks, model: res?.model || model || null };
  } catch (err) {
    return { ok: false, error: err?.message || String(err) };
  }
}

export default { dealBreakdown, annotateRelativeDeals, rankImports, aiShortlist, expectedPriceJpy, median };
