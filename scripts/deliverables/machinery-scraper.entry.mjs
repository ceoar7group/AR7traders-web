#!/usr/bin/env node
// AR7 Traders — standalone machinery scraper.
//
// This is the machinery importer that runs on ar7traders.com, unchanged:
//   • api/_machinery-scraper.js  — the crawl (robots.txt first, paced fetches,
//                                  dedupe, price filter, per-run cap)
//   • api/_machinery-import.js   — previewMachine(): link → machine record
//   • src/machinery-source.js    — product extraction, adapters, photo rights
//
// The production copy writes previews into the CRM. This runner writes the
// same previews to a JSON + CSV file instead, so it needs no database: the
// crawl loop is handed a read-only empty catalogue, which is exactly the state
// a first import starts from.
//
// Bundled into ONE dependency-free .mjs by scripts/deliverables/build.mjs.
// The user-facing guide is prepended by that build; see
// scripts/deliverables/guides/machinery-scraper.txt.
//
// Three ways to run it:
//   1. --category all|excavators|loaders|trucks|cranes   (built-in crawl)
//   2. --links urls.txt                                  (any site: your own list
//                                                         of product pages)
//   3. --from-html page.html [--from-product-html p.html] (offline test)
//
// Rule carried over verbatim: a machine is a PREVIEW until a human confirms it.
// This file writes files, never catalogue rows, and it never invents a model
// year, an hour meter or a price.

import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {
  runScraper, parseRobotsTxt, robotsAllowed, extractProductCandidates,
  describeFetchFailure, fetchWithRetry, SCRAPER_ORIGIN, SCRAPER_CATEGORIES,
  SCRAPER_DELAY_MS, MAX_SCRAPER_MACHINES, filterAndSortMachinePreviews,
  machinePriceUsd, normalizeScraperSort
} from '../../api/_machinery-scraper.js';
import {previewMachine, toRow, nextAutoRef, dedupeKey} from '../../api/_machinery-import.js';

// ---------------------------------------------------------------------------
// A read-only stand-in for Supabase.
// ---------------------------------------------------------------------------
//
// The production crawl loop asks the database two questions before it starts:
// "what settings apply?" and "what is already in the catalogue?". Here the
// answers are "the defaults" and "nothing", which is precisely what a first
// import sees. Every write path in the production importer lives behind the
// operator's confirm click, and this runner never calls it.
function emptyCatalogueDb() {
  const query = () => {
    const q = {
      select: () => q,
      like: () => q,
      eq: () => q,
      order: () => q,
      range: () => q,
      limit: () => q,
      maybeSingle: () => Promise.resolve({data: null, error: null}),
      then: (resolve, reject) => Promise.resolve({data: [], error: null, count: 0}).then(resolve, reject)
    };
    return q;
  };
  return {from: query};
}

// ---------------------------------------------------------------------------
// Output
// ---------------------------------------------------------------------------

const num = (v, dflt = null) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : dflt;
};
// Never fills the last column position: a truncated value keeps one space
// before the next column instead of running into it.
const pad = (s, n) => String(s ?? '').slice(0, Math.max(0, n - 1)).padEnd(n);
const stamp = (d = new Date()) => d.toISOString().slice(0, 10);
const sleep = ms => new Promise(r => setTimeout(r, Math.max(0, ms)));

function csvCell(value) {
  const s = value === null || value === undefined ? '' : String(value);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const CSV_COLUMNS = [
  ['ref', r => r.ref || ''],
  ['type', r => r.type || ''],
  ['brand', r => r.brand || ''],
  ['model', r => r.model || ''],
  ['year', r => r.year ?? ''],
  ['hours', r => r.hours ?? ''],
  ['supplier_price_usd', r => r.supplier_price_usd ?? ''],
  ['list_price_usd', r => r.price_usd ?? ''],
  ['price_basis', () => 'Indicative FOB'],
  ['origin', r => r.origin || ''],
  ['location', r => r.location || ''],
  ['status', r => r.status || ''],
  ['photo_count', r => (r.images || []).length],
  ['watermarked_photos', r => r.watermarked_photos ?? ''],
  ['cover_image', r => (r.images || [])[0]?.src || ''],
  ['images', r => (r.images || []).map(i => i?.src).filter(Boolean).join(' | ')],
  ['specs', r => (r.specs || []).join(' | ')],
  ['source_url', r => r.source_url || ''],
  ['rights_basis', r => r.rights_basis || ''],
  ['summary', r => r.summary || '']
];

function toCsv(rows) {
  const head = CSV_COLUMNS.map(([name]) => name).join(',');
  const body = rows.map(row => CSV_COLUMNS.map(([, get]) => csvCell(get(row))).join(','));
  return [head, ...body].join('\n') + '\n';
}

function usage() {
  return `
AR7 machinery scraper — crawl supplier listings, export machines to JSON + CSV.
Reads robots.txt first, paces every request, and never writes to a database.

  node machinery-scraper.mjs [options]

Modes
  --category <name>    excavators | loaders | trucks | cranes | all   (default all)
  --links <file>       A text file of product-page URLs, one per line (# = comment).
                       This is the mode to use for ANY other supplier website.
  --link <url>         A single product-page URL (repeatable).
  --from-html <file>   Offline: treat this saved category page as the crawl source.
  --from-product-html <file>
                       Offline: treat this saved product page as every product.

Options
  --limit <n>          Machines this run may collect (default 24, hard ceiling 24).
  --sort <mode>        price_asc (default) | price_desc | source
  --max-price <usd>    Skip machines whose price exceeds this (USD).
  --markup <f>         Dealer markup applied to the supplier price (default 0.25).
  --delay <ms>         Pause between requests (default ${SCRAPER_DELAY_MS}; lower is rude).
  --budget <ms>        Wall-clock budget for the crawl (default 45000).
  --out <dir>          Output directory (default ./ar7-machinery-export).
  --format <list>      json,csv (default both).
  --no-robots          DISABLE the robots.txt check. Only for sites you own.
  --dry-run            Report only, write no files.
  --quiet              Only the summary lines.
  --help               This text.

Examples
  node machinery-scraper.mjs --category excavators --limit 8
  node machinery-scraper.mjs --category all --max-price 40000 --sort price_asc
  node machinery-scraper.mjs --links my-suppliers.txt --limit 12
  node machinery-scraper.mjs --from-html saved-category.html --from-product-html saved-product.html --dry-run
`;
}

function parseArgs(argv) {
  const flags = new Set();
  const values = {};
  const multi = new Set(['link']);
  const takesValue = new Set([
    'category', 'links', 'link', 'from-html', 'from-product-html', 'limit', 'sort',
    'max-price', 'markup', 'delay', 'budget', 'out', 'format'
  ]);
  for (let i = 0; i < argv.length; i++) {
    const raw = argv[i];
    if (!raw.startsWith('--')) continue;
    const key = raw.slice(2);
    if (takesValue.has(key)) {
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) throw new Error(`--${key} needs a value`);
      if (multi.has(key)) (values[key] = values[key] || []).push(next);
      else values[key] = next;
      i++;
    } else {
      flags.add(key);
    }
  }
  return {flags, values};
}

// ---------------------------------------------------------------------------
// Mode 2 — an explicit list of product pages (works on any supplier website)
// ---------------------------------------------------------------------------

async function previewLinks(links, {markup, delay, maxPrice, log, robots}) {
  const previews = [];
  const warnings = [];
  const skipped = [];
  const seen = new Set();
  const robotsCache = new Map();

  async function allowed(url) {
    if (!robots) return true;
    let u;
    try { u = new URL(url); } catch { return false; }
    if (!robotsCache.has(u.host)) {
      const res = await fetchWithRetry(`https://${u.host}/robots.txt`, {timeoutMs: 10000});
      // Fail closed: a rulebook we could not read means we do not crawl.
      const rules = res.networkError || res.status >= 500
        ? null
        : (!res.ok ? [] : parseRobotsTxt(res.text));
      robotsCache.set(u.host, rules);
    }
    const rules = robotsCache.get(u.host);
    if (rules === null) return false;
    return robotsAllowed(rules, u.pathname + u.search);
  }

  for (let i = 0; i < links.length; i++) {
    const link = links[i];
    if (seen.has(link)) continue;
    seen.add(link);
    if (i > 0) await sleep(delay);
    if (!(await allowed(link))) {
      skipped.push({url: link, reason: 'robots.txt disallows this page (or could not be read)'});
      continue;
    }
    const res = await fetchWithRetry(link, {timeoutMs: 15000});
    if (!res.ok) {
      warnings.push(`Could not read ${link} (${describeFetchFailure(res)}).`);
      continue;
    }
    const preview = await previewMachine({url: link, html: res.text, markup});
    if (!preview.ok) {
      warnings.push(`${link}: ${preview.error}`);
      continue;
    }
    const price = machinePriceUsd(preview.machine);
    if (maxPrice && price != null && price > maxPrice) {
      skipped.push({url: link, reason: `price $${price.toLocaleString()} exceeds max $${maxPrice.toLocaleString()}`});
      continue;
    }
    previews.push(preview);
    if (!log.quiet) process.stdout.write(`\r  product ${i + 1}/${links.length}: ${preview.machine.name}`.slice(0, 120).padEnd(121));
  }
  if (!log.quiet && links.length) process.stdout.write('\n');
  return {previews, warnings, skipped};
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

export async function main(argv = process.argv.slice(2)) {
  const {flags, values} = parseArgs(argv);
  if (flags.has('help') || flags.has('h')) {
    console.log(usage());
    return {state: 'help'};
  }
  const quiet = flags.has('quiet');
  const log = Object.assign((...a) => { if (!quiet) console.log(...a); }, {quiet});

  const opts = {
    category: values.category || 'all',
    limit: Math.max(1, Math.min(MAX_SCRAPER_MACHINES, num(values.limit, MAX_SCRAPER_MACHINES))),
    sort: normalizeScraperSort(values.sort || 'price_asc'),
    maxPrice: num(values['max-price'], null),
    markup: num(values.markup, 0.25),
    delay: Math.max(0, num(values.delay, SCRAPER_DELAY_MS)),
    budget: Math.max(1000, num(values.budget, 45000)),
    out: values.out || 'ar7-machinery-export',
    format: String(values.format || 'json,csv').split(',').map(s => s.trim()).filter(Boolean),
    dryRun: flags.has('dry-run'),
    robots: !flags.has('no-robots'),
    linksFile: values.links || null,
    links: values.link || [],
    fromHtml: values['from-html'] || null,
    fromProductHtml: values['from-product-html'] || null
  };

  const started = Date.now();
  let previews = [];
  let warnings = [];
  let skipped = [];
  let stats = {};
  let partial = false;

  if (opts.fromHtml) {
    // Offline: serve the saved pages to the real crawl loop, so the whole
    // pipeline (robots, link extraction, preview, dedupe) runs with no network.
    const categoryHtml = fs.readFileSync(opts.fromHtml, 'utf8');
    const productHtml = opts.fromProductHtml ? fs.readFileSync(opts.fromProductHtml, 'utf8') : categoryHtml;
    log(`offline: category ${path.basename(opts.fromHtml)}` + (opts.fromProductHtml ? `, product ${path.basename(opts.fromProductHtml)}` : ''));
    const result = await runScraper(emptyCatalogueDb(), {
      category: opts.category,
      limit: opts.limit,
      sort: opts.sort,
      maxPrice: opts.maxPrice,
      markup: opts.markup,
      budgetMs: opts.budget,
      fetch: async url => {
        const isRobots = /\/robots\.txt$/i.test(url);
        return {
          ok: true, status: 200, networkError: false, error: null, finalUrl: url,
          text: isRobots ? '' : (extractProductCandidates(categoryHtml, url).some(c => c.url === url) ? productHtml : categoryHtml)
        };
      },
      sleep: async () => {}
    });
    previews = result.previews || [];
    warnings = result.warnings || [];
    skipped = result.skipped || [];
    stats = result.stats || {};
    partial = !!result.partial;
  } else if (opts.linksFile || opts.links.length) {
    let links = [...opts.links];
    if (opts.linksFile) {
      const text = fs.readFileSync(opts.linksFile, 'utf8');
      links = links.concat(text.split(/\r?\n/).map(l => l.replace(/#.*$/, '').trim()).filter(Boolean));
    }
    links = [...new Set(links)].slice(0, opts.limit);
    log(`link list: ${links.length} product page(s)`);
    const result = await previewLinks(links, {
      markup: opts.markup, delay: opts.delay, maxPrice: opts.maxPrice,
      log, robots: opts.robots
    });
    previews = result.previews;
    warnings = result.warnings;
    skipped = result.skipped;
    stats = {linksFound: links.length, previews: previews.length};
  } else {
    log(`crawl: ${opts.category} (${SCRAPER_ORIGIN}), limit ${opts.limit}, sort ${opts.sort}`);
    const result = await runScraper(emptyCatalogueDb(), {
      category: opts.category,
      limit: opts.limit,
      sort: opts.sort,
      maxPrice: opts.maxPrice,
      markup: opts.markup,
      budgetMs: opts.budget,
      sleep: ms => sleep(ms * (opts.delay / SCRAPER_DELAY_MS || 1))
    });
    previews = result.previews || [];
    warnings = result.warnings || [];
    skipped = result.skipped || [];
    stats = result.stats || {};
    partial = !!result.partial;
  }

  const plan = filterAndSortMachinePreviews(previews, {sort: opts.sort, maxPrice: opts.maxPrice});
  previews = plan.kept;
  skipped = skipped.concat(plan.filteredOut.map(f => ({url: f.item?.source?.url || null, reason: f.reason})));

  // Machine → catalogue-shaped row, with the next free AR7-MC-NNN reference,
  // exactly what the CRM's confirm step would write.
  const rows = [];
  for (const preview of previews) {
    const machine = preview.machine;
    const row = toRow(machine, {
      rights: machine.source?.rights || null,
      adapter: machine.source?.adapter || 'product-page'
    });
    row.ref = nextAutoRef(rows);
    row.supplier_price_usd = Number(machine.supplierPrice) > 0 ? Number(machine.supplierPrice) : null;
    row.watermarked_photos = Number(machine.watermarkedPhotos) || 0;
    row.preview_warnings = preview.warnings || [];
    row.photo_review = preview.review || null;
    rows.push(row);
  }

  const report = {
    generated_at: new Date().toISOString(),
    mode: opts.fromHtml ? 'offline' : (opts.linksFile || opts.links.length ? 'link-list' : 'crawl'),
    source: opts.fromHtml ? path.basename(opts.fromHtml) : SCRAPER_ORIGIN,
    categories: opts.category,
    sort: opts.sort,
    max_price_usd: opts.maxPrice,
    markup: opts.markup,
    price_basis: 'Indicative FOB — confirmed by written quotation before sale.',
    counts: {
      collected: rows.length,
      skipped: skipped.length,
      warnings: warnings.length,
      ...stats
    },
    partial,
    warnings,
    skipped,
    machines: rows
  };

  if (!opts.dryRun && rows.length) {
    const dir = path.resolve(process.cwd(), opts.out);
    fs.mkdirSync(dir, {recursive: true});
    const base = path.join(dir, `machines-${stamp()}`);
    if (opts.format.includes('json')) {
      fs.writeFileSync(`${base}.json`, JSON.stringify(report, null, 2));
      log(`wrote ${path.relative(process.cwd(), `${base}.json`)}`);
    }
    if (opts.format.includes('csv')) {
      fs.writeFileSync(`${base}.csv`, toCsv(rows));
      log(`wrote ${path.relative(process.cwd(), `${base}.csv`)}`);
    }
    fs.writeFileSync(path.join(dir, 'machines-latest.json'), JSON.stringify(report, null, 2));
  }

  if (!quiet && rows.length) {
    console.log('');
    console.log(pad('REF', 12) + pad('MACHINE', 44) + pad('YEAR', 8) + pad('HOURS', 10) + pad('FOB USD', 14) + 'PICS');
    for (const row of rows) {
      // The model string often already begins with the brand (the classifier
      // builds it from the page title), so it is not prefixed twice here.
      const model = String(row.model || '');
      const named = model.toLowerCase().startsWith(String(row.brand || '').toLowerCase())
        ? model
        : [row.brand, model].filter(Boolean).join(' ');
      console.log(
        pad(row.ref, 12) +
        pad(named || '(unnamed)', 44) +
        pad(row.year ?? '—', 8) +
        pad(row.hours != null ? Number(row.hours).toLocaleString('en-US') : '—', 10) +
        pad(row.price_usd ? '$' + Number(row.price_usd).toLocaleString('en-US') : 'on request', 14) +
        (row.images || []).length
      );
    }
    console.log('');
    console.log('Prices are INDICATIVE FOB, confirmed by quotation — quote them with that wording.');
  }

  const secs = ((Date.now() - started) / 1000).toFixed(1);
  console.log('');
  console.log(`collected ${rows.length} machine(s)` +
    (skipped.length ? `, ${skipped.length} skipped` : '') +
    (warnings.length ? `, ${warnings.length} warning(s)` : '') +
    (partial ? ', run cut short by the time budget' : '') + ` — ${secs}s`);
  if (!quiet) {
    for (const w of warnings.slice(0, 8)) console.log(`  warning: ${w}`);
    for (const s of skipped.slice(0, 8)) console.log(`  skipped ${s.url || ''}: ${s.reason}`);
  }
  if (!rows.length) {
    console.log('Nothing was collected. If the marketplace blocked this network, try --links with pages you can open, or run from another connection.');
    return {state: 'empty', report};
  }
  return {state: 'ok', report};
}

const isMain = (() => {
  try { return import.meta.url === pathToFileURL(process.argv[1] || '').href; }
  catch { return false; }
})();

if (isMain) {
  main().then(r => {
    if (r?.state === 'empty') process.exitCode = 2;
  }).catch(err => {
    console.error(`\nmachinery-scraper failed: ${err.message}\n`);
    if (process.env.DEBUG) console.error(err);
    process.exitCode = 1;
  });
}
