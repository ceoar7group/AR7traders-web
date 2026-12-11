#!/usr/bin/env node
// AR7 Traders — standalone car scraper.
//
// This is the SAME parsing engine that runs the live Goo-net import on
// ar7traders.com (scripts/goonet-core.mjs, used by api/goonet-sync.js), wrapped
// in a command-line runner that writes the results to a JSON + CSV file
// instead of into Supabase. The build step (scripts/deliverables/build.mjs)
// bundles this file, together with the core, into ONE dependency-free .mjs —
// no npm install, no build tools, Node 20+ only.
//
// The user-facing guide (how to run it, and how to point it at another
// website) is prepended to the bundle by the build step; see
// scripts/deliverables/guides/car-scraper.txt.
//
// Design rules carried over from production, deliberately:
//   • Never invent a value. A field the page does not state is null.
//   • A car that fails the quality gate is REPORTED, not silently dropped.
//   • Polite crawling: one request at a time, a pause between them, an honest
//     User-Agent, and a relay only when the origin refuses datacenter IPs.
//   • Everything site-specific lives in an ADAPTER object, so porting to
//     another website is a new adapter file — not an edit to this logic.

import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {
  DEFAULT_SEARCH_URL, FALLBACK_SEARCH_URL, translateSearchUrl,
  fetchPage, parseListingPage, parseDetailPage, mergeCardAndDetail,
  qualityScore, detailUrlFor, listingPageUrlFor, classifyListingFailure,
  pageDiagnostics, applyExchangePriceFilter, filterAndSortCarsByPrice,
  carPriceJpy, llmConfigured, extractCardsWithLlm, yenToUsd, usdText, UA
} from '../goonet-core.mjs';

// ---------------------------------------------------------------------------
// The goo-net adapter — the reference implementation of the adapter contract.
// ---------------------------------------------------------------------------
//
// An adapter is a plain object. To scrape another website you copy this shape
// into your own file and pass it with `--adapter ./my-adapter.mjs`. See the
// "PORTING THIS SCRAPER TO ANOTHER WEBSITE" section of the guide in the built
// file for the field-by-field walk-through.
export const GOONET_ADAPTER = {
  id: 'goo-net',
  label: 'Goo-net Exchange (Japan used cars, English, FOB prices)',
  listingUrl: DEFAULT_SEARCH_URL,
  fallbackUrl: FALLBACK_SEARCH_URL,
  /** Build listing page N from the search URL the operator supplied. */
  pageUrl: (base, page) => listingPageUrlFor(base, page),
  /** HTML → [{stock_no, url, make, model, year, km, price_jpy, images…}] */
  parseListing: (html, url) => parseListingPage(html, url),
  /** HTML → the same record, filled from the car's own detail page. */
  parseDetail: (html, url) => parseDetailPage(html, url),
  /** Card + detail → one record (detail wins where it is richer). */
  merge: (card, detail) => mergeCardAndDetail(card, detail),
  /** Record → {pass, score, reasons, photo_count} */
  quality: (car, opts) => qualityScore(car, opts),
  /** Absolute URL of a car's detail page. */
  detailUrl: car => car.url || detailUrlFor(car),
  priceJpy: car => carPriceJpy(car)
};

const ADAPTER_REQUIRED = ['id', 'listingUrl', 'pageUrl', 'parseListing', 'parseDetail', 'detailUrl'];

// An adapter's parseListing may return an array of cars or an object with a
// `cars` array (the reference adapter returns {cars, pagination, diagnostics}).
const cardsFrom = parsed => {
  if (Array.isArray(parsed)) return parsed;
  if (Array.isArray(parsed?.cars)) return parsed.cars;
  if (Array.isArray(parsed?.cards)) return parsed.cards;
  return [];
};

// ---------------------------------------------------------------------------
// Small utilities
// ---------------------------------------------------------------------------

const sleep = ms => new Promise(r => setTimeout(r, Math.max(0, ms)));
const stamp = (d = new Date()) => d.toISOString().slice(0, 10);
// Never fills the last column position: a truncated value keeps one space
// before the next column instead of running into it.
const pad = (s, n) => String(s ?? '').slice(0, Math.max(0, n - 1)).padEnd(n);
const num = (v, dflt = null) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : dflt;
};

function usage() {
  return `
AR7 car scraper — crawl a car listing site, export every car to JSON + CSV.

  node car-scraper.mjs [options]

Options
  --search <url>       Listing / search URL to start from.
                       Default: the goo-net Exchange price search (¥1M–3M band).
  --pages <n>          How many listing pages to read (default 1).
  --max-cars <n>       Stop after this many cars (default 40).
  --min-photos <n>     Quality gate: photograph count (default 6).
  --min-year <yyyy>    Quality gate: earliest acceptable model year (default 2000).
  --max-price <jpy>    Drop cars priced above this (JPY).
  --min-price <jpy>    Drop cars priced below this (JPY).
  --sort <mode>        price_asc (default) | price_desc | none.
  --no-detail          Skip detail pages (fast, fewer photos/specs).
  --no-quality-gate    Export every parsed car, pass or fail.
  --delay <ms>         Pause between detail requests (default 1200).
  --out <dir>          Output directory (default ./ar7-car-export).
  --format <list>      json,csv (default both).
  --llm                Use Gemini/OpenAI card extraction when the parser finds
                       nothing on a page (needs GEMINI_API_KEY or OPENAI_API_KEY).
  --adapter <file>     Load another site adapter (.mjs, default export).
  --from-html <file>   Offline mode: parse a saved listing page, fetch nothing.
  --detail-html <file> Offline mode: merge this saved detail page into the
                       first car (tests the detail pipeline without a network).
  --dry-run            Parse and report, write no files.
  --quiet              Only print the summary lines.
  --help               This text.

Examples
  node car-scraper.mjs --pages 3 --max-cars 60 --out ./export
  node car-scraper.mjs --search "https://www.goo-net-exchange.com/php/search/summary.php?b_to_b_price_max=1500000&search_type=price_search"
  node car-scraper.mjs --from-html saved-listing.html --detail-html saved-detail.html --dry-run
  node car-scraper.mjs --adapter ./my-site-adapter.mjs --search "https://example.com/cars?page=1"
`;
}

function parseArgs(argv) {
  const out = {flags: new Set(), values: {}};
  const takesValue = new Set([
    'search', 'pages', 'max-cars', 'min-photos', 'min-year', 'max-price', 'min-price',
    'sort', 'delay', 'out', 'format', 'adapter', 'from-html', 'detail-html'
  ]);
  for (let i = 0; i < argv.length; i++) {
    const raw = argv[i];
    if (!raw.startsWith('--')) continue;
    const key = raw.slice(2);
    if (takesValue.has(key)) {
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) throw new Error(`--${key} needs a value`);
      out.values[key] = next;
      i++;
    } else {
      out.flags.add(key);
    }
  }
  return out;
}

function csvCell(value) {
  const s = value === null || value === undefined ? '' : String(value);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const CSV_COLUMNS = [
  ['stock_no', c => c.stock_no || c.goonet_id || ''],
  ['make', c => c.make || ''],
  ['model', c => c.model || ''],
  ['title', c => c.title || ''],
  ['year', c => c.year ?? ''],
  ['mileage_km', c => c.km ?? ''],
  ['fuel', c => c.fuel || ''],
  ['body', c => c.body || ''],
  ['transmission', c => c.tr || ''],
  ['drive', c => c.drv || ''],
  ['steering', c => c.st || ''],
  ['engine_cc', c => c.eng || ''],
  ['seats', c => c.seats ?? ''],
  ['colour', c => c.col || ''],
  ['location', c => c.location || ''],
  ['price_jpy', c => c.price_jpy ?? ''],
  ['price_usd', c => c.price_usd ?? ''],
  ['price_display', c => c.price || ''],
  ['photo_count', c => c.photo_count ?? (c.images || []).length],
  ['cover_image', c => c.image || ''],
  ['detail_url', c => c.url || ''],
  ['gallery', c => (c.images || []).join(' | ')],
  ['grade', c => c.grade || ''],
  ['repair_history', c => c.repair_history || ''],
  ['quality_score', c => c.quality?.score ?? ''],
  ['quality_reasons', c => (c.quality?.reasons || []).join('; ')],
  ['listed_at', c => c.listed_at || c.created_at || '']
];

function toCsv(rows) {
  const head = CSV_COLUMNS.map(([name]) => name).join(',');
  const body = rows.map(row => CSV_COLUMNS.map(([, get]) => csvCell(get(row))).join(','));
  return [head, ...body].join('\n') + '\n';
}

// ---------------------------------------------------------------------------
// Adapter loading + validation
// ---------------------------------------------------------------------------

async function loadAdapter(file) {
  if (!file) return GOONET_ADAPTER;
  const abs = path.isAbsolute(file) ? file : path.resolve(process.cwd(), file);
  if (!fs.existsSync(abs)) throw new Error(`Adapter not found: ${abs}`);
  const mod = await import(pathToFileURL(abs).href);
  const adapter = mod.default || mod.adapter || mod.ADAPTER;
  if (!adapter || typeof adapter !== 'object') {
    throw new Error(`${abs} must export a default adapter object (see the porting guide).`);
  }
  const missing = ADAPTER_REQUIRED.filter(k => !adapter[k]);
  if (missing.length) throw new Error(`Adapter ${abs} is missing: ${missing.join(', ')}`);
  return {
    merge: (card, detail) => ({...card, ...detail}),
    quality: car => ({pass: true, score: null, reasons: [], photo_count: (car.images || []).length}),
    priceJpy: car => num(car.price_jpy ?? car.price, null),
    ...adapter
  };
}

// ---------------------------------------------------------------------------
// Crawl
// ---------------------------------------------------------------------------

/**
 * Read one listing page. Returns {cards, html, diagnostics}, never throws —
 * a blocked or empty page is a reported fact, not a crash.
 */
async function readListingPage({adapter, url, opts, log}) {
  const fetched = await fetchPage(url, {
    purpose: 'listing',
    timeoutMs: num(opts.timeoutListing, 15000)
  });
  if (!fetched.ok) {
    const failure = classifyListingFailure(fetched);
    return {
      cards: [],
      error: `HTTP ${fetched.status || 'network'}${failure ? ` (${failure.kind}${failure.transient ? ', transient' : ', not transient'})` : ''}`,
      diagnostics: fetched.diagnostics || null
    };
  }
  const parsed = adapter.parseListing(fetched.html || '', url) || {};
  let cards = cardsFrom(parsed);
  let via = 'parser';

  // Markup drift rescue: the site changed and regexes found nothing. When a
  // model key is configured, ask the LLM to read the same page into the same
  // record shape. It is a fallback, never the first choice — a parser is
  // deterministic, cheap and reproducible.
  if (!cards.length && opts.llm && llmConfigured()) {
    const llm = await extractCardsWithLlm(fetched.html || '', {baseUrl: url});
    if (llm.cards?.length) {
      cards = llm.cards;
      via = `llm:${llm.via || 'unknown'}${llm.model ? `/${llm.model}` : ''}`;
      log(`  markup rescue: parser found 0 cards, LLM extracted ${cards.length}`);
    } else if (llm.error) {
      log(`  markup rescue failed: ${llm.error}`);
    }
  }

  if (!cards.length) {
    const diag = pageDiagnostics(fetched.html || '', fetched.meta || null);
    return {
      cards: [],
      error: 'page fetched but no cars parsed (markup may have changed)',
      diagnostics: fetched.diagnostics || null,
      parseStatus: diag?.parseStatus || null
    };
  }
  return {cards, via, diagnostics: fetched.diagnostics || null};
}

async function crawl(opts, adapter, log) {
  const searchUrl = translateSearchUrl(opts.search || adapter.listingUrl) || adapter.listingUrl;
  const bounded = applyExchangePriceFilter(searchUrl, {maxPriceJpy: opts.maxPrice, minPriceJpy: opts.minPrice});

  if (opts.fromHtml) {
    const html = fs.readFileSync(opts.fromHtml, 'utf8');
    const parsed = adapter.parseListing(html, opts.base || bounded) || {};
    const cards = cardsFrom(parsed);
    log(`offline: parsed ${cards.length} card(s) from ${path.basename(opts.fromHtml)}`);
    return {cars: cards, searchUrl: opts.base || bounded, pagesRead: 1, problems: [], offline: true};
  }

  const cars = [];
  const problems = [];
  const seen = new Set();
  for (let page = opts.startPage; page < opts.startPage + opts.pages; page++) {
    if (cars.length >= opts.maxCars) break;
    const url = adapter.pageUrl(bounded, page);
    log(`page ${page}: ${url}`);
    const result = await readListingPage({adapter, url, opts, log});
    if (result.error) {
      problems.push(`page ${page}: ${result.error}`);
      log(`  ${result.error}`);
      // A dead first page is worth one rescue attempt on the adapter's
      // fallback search (goo-net's price bands can come back empty).
      if (page === opts.startPage && adapter.fallbackUrl && bounded !== adapter.fallbackUrl && !opts.quiet) {
        log('  retrying with the fallback search URL');
        const rescue = await readListingPage({adapter, url: adapter.pageUrl(adapter.fallbackUrl, 1), opts, log});
        if (rescue.cards.length) {
          for (const card of rescue.cards) {
            const key = String(card.stock_no || card.goonet_id || card.url || '');
            if (!key || seen.has(key)) continue;
            seen.add(key);
            cars.push(card);
            if (cars.length >= opts.maxCars) break;
          }
          continue;
        }
      }
      continue;
    }
    let added = 0;
    const fresh = [];
    for (const card of result.cards) {
      const key = String(card.stock_no || card.goonet_id || card.url || '');
      if (!key || seen.has(key)) continue;
      seen.add(key);
      fresh.push(card);
      added++;
      if (cars.length + fresh.length >= opts.maxCars) break;
    }
    cars.push(...fresh);
    log(`  ${result.cards.length} card(s) parsed (${result.via}), ${added} new`);
    if (!fresh.length) break; // a page with nothing new means we have wrapped
    if (page < opts.startPage + opts.pages - 1) await sleep(opts.delay);
  }
  return {cars, searchUrl: bounded, pagesRead: opts.pages, problems, offline: false};
}

/** Fetch each car's own page for the full gallery and specification set. */
async function enrich(cars, adapter, opts, log) {
  const enriched = [];
  const failures = [];
  for (let i = 0; i < cars.length; i++) {
    const card = cars[i];
    const url = adapter.detailUrl(card);
    if (!url) {
      enriched.push({...card, detail_error: 'no detail URL on the card'});
      continue;
    }
    const fetched = await fetchPage(url, {purpose: 'detail', timeoutMs: num(opts.timeoutDetail, 12000)});
    if (!fetched.ok) {
      failures.push({stock_no: card.stock_no || card.goonet_id || null, url, status: fetched.status || 0});
      enriched.push({...card, detail_error: `HTTP ${fetched.status || 'network'}`});
    } else {
      const detail = adapter.parseDetail(fetched.html || '', url);
      const merged = adapter.merge(card, detail) || card;
      enriched.push({...merged, detail_url: url, detail_error: null});
    }
    if (!opts.quiet) process.stdout.write(`\r  details ${i + 1}/${cars.length}`);
    if (i < cars.length - 1) await sleep(opts.delay);
  }
  if (!opts.quiet && cars.length) process.stdout.write('\n');
  return {cars: enriched, failures};
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

export async function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  if (args.flags.has('help') || args.flags.has('h')) {
    console.log(usage());
    return {state: 'help'};
  }
  const quiet = args.flags.has('quiet');
  const log = quiet ? () => {} : (...a) => console.log(...a);

  const opts = {
    search: args.values.search || null,
    base: args.values.base || null,
    pages: Math.max(1, Math.min(50, num(args.values.pages, 1))),
    startPage: Math.max(1, num(args.values['start-page'], 1)),
    maxCars: Math.max(1, Math.min(500, num(args.values['max-cars'], 40))),
    minPhotos: Math.max(0, num(args.values['min-photos'], 6)),
    minYear: num(args.values['min-year'], 2000),
    maxPrice: num(args.values['max-price'], null),
    minPrice: num(args.values['min-price'], null),
    sort: String(args.values.sort || 'price_asc'),
    delay: Math.max(0, num(args.values.delay, 1200)),
    out: args.values.out || 'ar7-car-export',
    format: String(args.values.format || 'json,csv').split(',').map(s => s.trim()).filter(Boolean),
    details: !args.flags.has('no-detail'),
    qualityGate: !args.flags.has('no-quality-gate'),
    llm: args.flags.has('llm'),
    dryRun: args.flags.has('dry-run'),
    fromHtml: args.values['from-html'] || null,
    detailHtml: args.values['detail-html'] || null,
    quiet
  };

  const adapter = await loadAdapter(args.values.adapter);
  log(`AR7 car scraper — adapter: ${adapter.id} (${adapter.label || 'no label'})`);

  const started = Date.now();
  const crawled = await crawl(opts, adapter, log);

  let cars = crawled.cars;
  let detailFailures = [];
  if (opts.detailHtml && cars.length) {
    // Offline detail test: merge one saved detail page into the first car so
    // the gallery/spec merge path is exercised without touching the network.
    const html = fs.readFileSync(opts.detailHtml, 'utf8');
    const detail = adapter.parseDetail(html, adapter.detailUrl(cars[0]) || crawled.searchUrl);
    cars = [{...adapter.merge(cars[0], detail), detail_error: null}, ...cars.slice(1)];
    log(`offline: merged ${path.basename(opts.detailHtml)} into the first car`);
  } else if (opts.details && !crawled.offline && cars.length) {
    const result = await enrich(cars, adapter, opts, log);
    cars = result.cars;
    detailFailures = result.failures;
  }

  // Quality gate — every car is judged, and every rejection is reported with
  // the reason, so "the scraper found nothing" is never a mystery.
  const kept = [];
  const skipped = [];
  for (const car of cars) {
    const quality = adapter.quality(car, {minPhotos: opts.minPhotos, minYear: opts.minYear});
    const record = {...car, quality};
    if (!opts.qualityGate || quality.pass) kept.push(record);
    else skipped.push({stock_no: record.stock_no || record.goonet_id || null, url: record.url || null, reasons: quality.reasons, score: quality.score});
  }

  const {kept: priced} = filterAndSortCarsByPrice(kept, {
    maxPriceJpy: opts.maxPrice, minPriceJpy: opts.minPrice,
    sort: opts.sort === 'none' ? 'none' : opts.sort,
    jpyUsdRate: num(process.env.JPY_USD_RATE, 0.0068)
  });

  // A price in the owner's currency is helpful for quoting, and never replaces
  // the source price: price_jpy stays exactly as the listing states it.
  const finalCars = priced.map(car => {
    const jpy = adapter.priceJpy(car) ?? car.price_jpy ?? null;
    return {
      ...car,
      price_jpy: jpy,
      price_usd: car.price_usd ?? yenToUsd(jpy, num(process.env.JPY_USD_RATE, 0.0068)),
      price: car.price || usdText(yenToUsd(jpy, num(process.env.JPY_USD_RATE, 0.0068))),
      images: (car.images || []).filter(Boolean),
      photo_count: (car.images || []).filter(Boolean).length
    };
  });

  const report = {
    generated_at: new Date().toISOString(),
    adapter: adapter.id,
    user_agent: UA,
    search_url: crawled.searchUrl,
    pages_read: crawled.pagesRead,
    detail_pages_read: opts.details && !crawled.offline ? cars.length : 0,
    quality_gate: opts.qualityGate ? {min_photos: opts.minPhotos, min_year: opts.minYear} : 'off',
    counts: {
      parsed: cars.length,
      exported: finalCars.length,
      skipped_quality: skipped.length,
      detail_failures: detailFailures.length,
      page_problems: crawled.problems.length
    },
    problems: crawled.problems,
    detail_failures: detailFailures,
    skipped,
    cars: finalCars
  };

  // The report is written even when nothing passed the gate: the reasons are
  // the useful part of a run that imported little, and a file is where they
  // survive a closed terminal.
  if (!opts.dryRun) {
    const dir = path.resolve(process.cwd(), opts.out);
    fs.mkdirSync(dir, {recursive: true});
    const base = path.join(dir, `cars-${stamp()}`);
    if (opts.format.includes('json')) {
      fs.writeFileSync(`${base}.json`, JSON.stringify(report, null, 2));
      log(`wrote ${path.relative(process.cwd(), `${base}.json`)}`);
    }
    if (opts.format.includes('csv') && finalCars.length) {
      fs.writeFileSync(`${base}.csv`, toCsv(finalCars));
      log(`wrote ${path.relative(process.cwd(), `${base}.csv`)}`);
    }
    fs.writeFileSync(path.join(dir, 'cars-latest.json'), JSON.stringify(report, null, 2));
  }

  // Human summary — the same columns the owner reads in the CRM.
  if (!quiet && finalCars.length) {
    console.log('');
    console.log(pad('STOCK', 22) + pad('CAR', 30) + pad('YEAR', 6) + pad('KM', 10) + pad('PRICE', 16) + 'PICS');
    for (const car of finalCars.slice(0, 40)) {
      const name = [car.make, car.model].filter(Boolean).join(' ') || car.title || '';
      console.log(
        pad(car.stock_no || car.goonet_id, 22) + pad(name, 30) + pad(car.year ?? '—', 6) +
        pad(car.km ? Number(String(car.km).replace(/[^0-9]/g, '')).toLocaleString('en-US') : '—', 10) +
        pad(car.price || 'price on request', 16) + (car.photo_count ?? 0)
      );
    }
  }

  const secs = ((Date.now() - started) / 1000).toFixed(1);
  console.log('');
  console.log(`exported ${finalCars.length} car(s) of ${cars.length} parsed` +
    (skipped.length ? `, ${skipped.length} skipped by the quality gate` : '') +
    (detailFailures.length ? `, ${detailFailures.length} detail page(s) unreadable` : '') +
    ` — ${secs}s`);
  if (skipped.length && !quiet) {
    for (const row of skipped.slice(0, 10)) console.log(`  skipped ${row.stock_no || row.url}: ${row.reasons.join(', ')}`);
  }
  if (crawled.problems.length && !quiet) {
    for (const p of crawled.problems) console.log(`  problem: ${p}`);
  }
  if (!finalCars.length) {
    if (cars.length) {
      console.log(`Nothing was exported: all ${cars.length} parsed car(s) failed the quality gate ` +
        `(min ${opts.minPhotos} photos, model year ${opts.minYear}+). Lower --min-photos, or pass ` +
        '--no-quality-gate to export them anyway — the reasons are listed above and in the report file.');
    } else {
      console.log('Nothing was parsed. Re-run with --llm, or check the search URL and the adapter against a saved page (--from-html).');
    }
    return {state: 'empty', report};
  }
  return {state: 'ok', report};
}

// `node car-scraper.mjs` runs it; importing the file (tests, other scripts)
// only reads the exports.
const isMain = (() => {
  try {
    return import.meta.url === pathToFileURL(process.argv[1] || '').href;
  } catch { return false; }
})();

if (isMain) {
  main().then(r => {
    if (r?.state === 'empty') process.exitCode = 2;
  }).catch(err => {
    console.error(`\ncar-scraper failed: ${err.message}\n`);
    if (process.env.DEBUG) console.error(err);
    process.exitCode = 1;
  });
}
