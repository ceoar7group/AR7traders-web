// Public website content API.
//
// GET  is PUBLIC  — the live website reads its listings/routes/articles here.
// POST/PATCH/DELETE require an authenticated member holding `site.write` —
// Administrator and Manager by default, and changeable from CRM → Team &
// permissions without a redeploy. (This used to be hard-coded to role=admin,
// which contradicted the "Edit the public website" box the grid shows ticked
// for Manager: the box said yes, the API answered 403.)
//
// This is what makes the website editable from the CRM.
import {adminClient, requireUser, send} from './_supabase.js';
import {requirePerm} from './_perm.js';
import {SITE_COLUMNS} from './_columns.js';
import {NEWS, articleSlug} from '../src/news-data.js';
import { duplicateOf } from '../src/article-dedupe.js';
// What a photograph actually shows (make/model/body), so the write itself can
// refuse a picture of the wrong car — the owner's four screenshots proved a
// client-side warning is not enough (2026-12-25). coverSceneOf compares two
// filenames as the same photograph (.jpg/.webp twins, og/* aliases), which is
// how the duplicate-cover refusal knows a picture is already spoken for.
import { coverProblem, coverSceneOf } from '../src/seo-topic-scout.js';

// Editing the public website is gated by the `site.write` permission, so the
// Team & permissions grid is the single place that decides who may do it
// (Administrator and Manager by default). Tests inject {db, getUser, permsFor}.
async function assertSiteWrite(profile, injected = {}) {
  if (injected.permsFor) {
    const allowedWrite = profile?.role === 'admin' || !!(await injected.permsFor(profile?.role))['site.write'];
    if (!allowedWrite) throw Object.assign(new Error(`Your role (${profile?.role}) is not allowed to do this`), {status: 403});
    return;
  }
  await requirePerm(profile, 'site.write');
}

// Connecting/disconnecting a social account is a settings change, not content
// work — it needs `settings.write` (admin by default), the same gate the
// WhatsApp direct connect uses in api/crm.js.
async function assertSettingsWrite(profile, injected = {}) {
  if (injected.permsFor) {
    const allowed = profile?.role === 'admin' || !!(await injected.permsFor(profile?.role))['settings.write'];
    if (!allowed) throw Object.assign(new Error(`Your role (${profile?.role}) is not allowed to change connections`), {status: 403});
    return;
  }
  await requirePerm(profile, 'settings.write');
}

// ---------------------------------------------------------------------------
// Vehicle sitemap (GET ?sitemap=vehicles, rewritten from the public URL
// /api/sitemap-vehicles.xml — see vercel.json).
//
// The logic lives IN THIS FILE, inlined for robustness and to stay under the
// Vercel Hobby 12-function cap. History, corrected 2026-09-29:
//
//   • The standalone api/sitemap-vehicles.xml.js file was a 13th function and
//     broke every deploy (preview AND production) with
//     exceeded_serverless_functions_per_deployment. Production stayed on the
//     PR #40 build until the fix in PR #42.
//
//   • During the fix, an attempt to extract the logic into a separate
//     _sitemap-core.js module appeared to 500 at runtime. That diagnosis was
//     wrong — the 500s came from an import line accidentally lost during
//     editing (undefined identifier at request time), not from cross-module
//     interop. Cross-module api imports are proven safe: goonet-stock.js →
//     goonet-sync.js works in production.
//
//   • To keep the deployment at 12 functions and avoid any extra moving parts,
//     the sitemap code is inlined here and dispatched on ?sitemap=vehicles.
//     vercel.json rewrites /api/sitemap-vehicles.xml onto it so the public URL
//     is unchanged.
//
// The two tiny helpers (carRef, hrefFor) are now deduplicated into
// src/sitemap-helpers.js and imported by BOTH src/routing.js and this file.
// The pin in scripts/sitemap-vehicles.test.mjs still guarantees the URLs match.
// ---------------------------------------------------------------------------

import { vehicleSeo } from '../src/vehicle-seo.js';
import { CATALOGUE_LINKS } from '../src/catalogue-links.js';
import { carRef, hrefFor, carLandingPath, slugify, machinePath, machineTypePath, publishedUsdPrice } from '../src/sitemap-helpers.js';
import { modelMarketPages } from '../src/model-markets.js';
// Imported dealer cars are mapped by the SAME pure module the public site
// uses, so the sitemap can only ever list a car the site actually shows.
import { mapDealerRows } from '../src/japan-stock-map.js';
// The 1200×630 share card: one shared `_`-module, so the preview image costs no
// extra Serverless Function (the deployment sits at Vercel Hobby's cap of 12).
import { cardUrl, cardContent, machineryCardContent, renderShareCard, CARD_META } from './_og-card.js';
import { machineImages } from '../src/machinery-data.js';
import {readAllDealerPages} from './_dealer-pages.js';
export { carRef, hrefFor };

// Machinery lives in api/_machinery.js — a shared module, so it costs no
// Serverless Function against the Vercel Hobby cap of 12. Only the dispatch
// below is added here.
import {
  listMachines, createMachine, updateMachine, setPublished, deleteMachine,
  MACHINERY_TABLE, purgeStale, toPublic, readMachineryRows, machineryVisibility, recoverImportedMachines,
  machineryDoctor, machineryStorageStatus, builtinCatalogueMachines,
  MACHINERY_MIGRATION_FILE, MACHINERY_SCHEMA_RELOAD
} from './_machinery.js';
// The import agent: another shared module, so the machinery desk, the paste-a
// -link box and the nightly job all cost zero extra functions.
import {
  MAX_IMPORT_BATCH, previewMachine, toRow, planImport, applyImport, markStale
} from './_machinery-import.js';
// The category scraper: same pattern — a shared module, dispatched below on
// step=scraper, previews only (the confirm step does the writing).
import { runScraper } from './_machinery-scraper.js';
// LHD desk (left-hand-drive stock imported from China). Shared modules, so the
// deployment stays at its function budget: the public read and the desk actions
// both dispatch through ?lhd=… below.
import {
  LHD_TABLE, readLhdRows, lhdPublicList, importLhdPreviews,
  readLhdSettings, LHD_SOURCES, normalizeLhdSource, lhdNumber, pruneLhdPhotos,
  lhdEditorChanges
} from './_lhd.js';
import { runLhdScraper } from './_lhd-scraper.js';
import { toPublicLhd } from '../src/lhd-source.js';
// Search Console and IndexNow share this function, preserving the 12-function
// Vercel limit. The workflow is staff-only and records submissions in activities.
import { handleSeoWorkflow } from './_seo-workflows.js';
// Dynamic crawler / OG rendering for /cars/:make, /cars/:make/:model,
// /machinery/:type/:ref and /news/:slug (0 extra Serverless Functions).
import {
  machineryHead, buildMachineryHeadHtml, loadMachineForCard,
  newsHead, buildNewsHeadHtml,
  carsLandingHead, buildCarsLandingHeadHtml
} from './_crawler-render.js';
export { buildMachineryHeadHtml, buildNewsHeadHtml, buildCarsLandingHeadHtml };
// Automation history + undo: a shared module dispatched on ?activity=list|undo
// (same 12-function-cap pattern as ?seo= and ?agents=). Every write this file
// makes to the public website is also snapshotted there so an administrator
// can undo it later from CRM → AI Growth → History.
import { handleActivity, logAutomation } from './_activity.js';
// The AI Growth agents. Another shared module: the orchestrator, the three
// agents, the run/draft store and the approval gate all live in api/_agents.js
// and are dispatched here on ?agents=<action>, so the dashboard, the scheduler
// and the CRM wizard still cost zero extra Serverless Functions.
import {
  runAgent, runScheduledAgents, growthOverview, draftDetail, approveDraft,
  executeDraft, cancelDraft, cancelRun, reopenDraft, readAgents, updateAgent, agentSettings,
  AI_GROWTH_MIGRATION_FILE, pickUnusedCover
} from './_agents.js';
import { socialStatus, connectPlatform, disconnectPlatform } from './_social.js';
// Lead e-mail delivery check (2026-11-25, owner: "can you do lead emails with my
// current email?"). The send path lives in api/leads.js; this dispatch exists so
// the owner can prove it works from the CRM, with the provider's own answer,
// rather than discovering weeks later that nothing was delivered.
import { notifyLead, leadRecipients, leadSender, leadProviders } from './leads.js';
import {
  model3dConfig, model3dOptions, modelRef, readModels, advanceModel, autoBuild, NO_KEY_MESSAGE,
  readInteriors, writeInterior, publicInterior
} from './_model3d.js';
import { classifyCarPhotos, visionConfig } from './_photo-vision.js';
// 2026-11-25 (owner: "an AI that generates a separate image for each article —
// i need free"). Composed server-side with sharp, seeded from the article's own
// slug: a distinct 1200×630 cover per article, no API key, no quota. The
// optional keyless free-AI path stays behind ARTICLE_COVER_AI=on.
import {
  renderArticleCover, freeAiArt, ARTICLE_COVER_TYPE, ARTICLE_COVER_CACHE
} from './_article-image.js';
export { machinePath, machineTypePath, publishedUsdPrice };

// The public read and the vehicle sitemap are quick, but the paste-a-link
// import shares this function and fetches a supplier page over the network,
// so it needs the same 60s allowance api/goonet-sync.js already uses.
export const config = { maxDuration: 60 };

const SITEMAP_BASE = 'https://ar7traders.com';
const SITEMAP_CACHE = 'public, max-age=120, s-maxage=600';
// When the machinery sitemap is serving the built-in catalogue, it caches
// briefly: the moment the migration is run (or the read recovers), the next
// crawl must see the real rows rather than a stale fallback.
const SITEMAP_FALLBACK_CACHE = 'public, max-age=60, s-maxage=120';
const SITEMAP_MAX_ROWS = 5000;
const SITEMAP_UNAVAILABLE = /sold|delist|private|hidden|archived|removed/i;

/** YYYY-MM-DD for a real timestamp, or null — never a fabricated date. */
export function lastmodOf(value) {
  if (!value) return null;
  const t = Date.parse(String(value));
  if (!Number.isFinite(t)) return null;
  return new Date(t).toISOString().slice(0, 10);
}

/** XML entity escape — defence in depth on top of hrefFor's URL encoding. */
export function esc(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** Build the urlset from site_listings rows. Pure: filtering, escaping and
 *  lastmod rules live here so the test suite can pin them exactly.
 *
// Lists only public, available, indexable vehicle detail URLs, built from
// `site_listings` — the same published rows the public /inventory page
// actually renders:
//   • published = true  (anonymous GET below already applies this);
//   • status not sold / delisted / private / hidden / archived;
//   • URL = https://ar7traders.com/inventory/<ref> where <ref> follows
//     carRef above — the stock number when present, otherwise the row id.
//
// Corrected 2026-10-01: an earlier version of this comment claimed
// `japan_dealer_stock` cars "have no public AR7 detail page" and were
// deliberately left out. That was wrong — an imported car maps into the same
// `cars` array and opens the same /inventory/<ref> page (see
// src/japan-stock-map.js, and scripts/imported-stock-render.test.jsx which
// asserts the imported car opens its own detail page). The sitemap now lists
// them too, via buildVehicleXml, so live imported inventory is not hidden
// from search engines. */
/** One <url> block for a vehicle detail page. */
function urlEntry(ref, updatedAt) {
  const loc = SITEMAP_BASE + hrefFor('inventory', ref);
  const lastmod = lastmodOf(updatedAt);
  return '  <url>\n' +
    '    <loc>' + esc(loc) + '</loc>' +
    (lastmod ? '\n    <lastmod>' + lastmod + '</lastmod>' : '') +
    '\n  </url>';
}

/** Wrap entry blocks in a complete urlset document. */
function wrapUrlset(entries) {
  return '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    entries.join('\n') +
    (entries.length ? '\n' : '') +
    '</urlset>\n';
}

/** The <url> blocks for `site_listings` rows — AR7's own published stock. */
function listingEntries(rows) {
  const entries = [];
  for (const row of rows || []) {
    if (!row || row.published === false) continue;
    if (row.status != null && SITEMAP_UNAVAILABLE.test(String(row.status))) continue;
    const hasRef = (row.stock_no != null && String(row.stock_no).trim() !== '') || row.id != null;
    if (!hasRef) continue;
    const ref = carRef(row);
    if (!ref || ref === 'undefined' || ref === 'null') continue;
    entries.push(urlEntry(ref, row.updated_at));
  }
  return entries;
}

/** The <url> blocks for `japan_dealer_stock` rows — imported cars.
 *
 *  Imported cars are NOT a second catalogue: once mapped they land in the
 *  same `cars` array and open the same /inventory/<ref> detail page as AR7's
 *  own stock (see src/japan-stock-map.js). That detail page is real and
 *  indexable, so it belongs in the sitemap — leaving it out was hiding live
 *  inventory from search engines.
 *
 *  mapDealerRows already applies exactly the visibility rules the public site
 *  applies (available, not parked, not promoted into site_listings), so this
 *  can only ever emit URLs the site actually serves. A promoted car is
 *  skipped here and listed once from its own site_listings row instead.
 *
 *  lastmod comes from the raw row's updated_at — mapped cars do not carry it,
 *  and a timestamp must never be invented. */
function importedEntries(rows) {
  const raw = Array.isArray(rows) ? rows : [];
  const byGoonet = new Map();
  for (const row of raw) {
    const key = String(row?.goonet_id ?? '');
    if (key) byGoonet.set(key, row);
  }
  const entries = [];
  for (const car of mapDealerRows(raw)) {
    const ref = carRef(car);
    if (!ref || ref === 'undefined' || ref === 'null') continue;
    entries.push(urlEntry(ref, byGoonet.get(String(car.goonet_id))?.updated_at));
  }
  return entries;
}

/**
 * Landing-page URLs derived from live stock: one `/cars/<make>` per brand and
 * one `/cars/<make>/<model>` per model actually listed.
 *
 * 2026-10-03 (SEO): this is the BeForward model — a crawlable page per make
 * and per model instead of a filter behind a query string. Building them from
 * the same rows as the detail pages means the sitemap can never advertise a
 * brand or model the site has no page for, and each page carries the newest
 * updated_at in its group as lastmod (never an invented date).
 */
function landingEntries(listRows, dealerRows = []) {
  const groups = new Map();
  const collect = (make, model, updatedAt) => {
    const m = slugify(make);
    if (!m) return;
    const touch = (key, path) => {
      const prev = groups.get(key);
      const stamp = lastmodOf(updatedAt);
      groups.set(key, {
        path,
        lastmod: prev && prev.lastmod && stamp ? (prev.lastmod > stamp ? prev.lastmod : stamp) : (prev?.lastmod || stamp)
      });
    };
    touch('m:' + m, carLandingPath(make));
    const mo = slugify(model);
    if (mo) touch('x:' + m + '/' + mo, carLandingPath(make, model));
  };

  // Every car that survives the public visibility rules, so the model×market
  // pages below are counted from exactly the stock these landing pages show.
  const visible = [];
  for (const row of listRows || []) {
    if (!row || row.published === false) continue;
    if (row.status != null && SITEMAP_UNAVAILABLE.test(String(row.status))) continue;
    collect(row.make, row.model, row.updated_at);
    visible.push({ make: row.make, model: row.model, published: true, status: row.status });
  }
  // Imported cars go through exactly the same visibility rules as their detail
  // pages (mapDealerRows drops delisted and parked rows), so a landing page can
  // never be advertised for stock the public page would refuse to show.
  const raw = Array.isArray(dealerRows) ? dealerRows : [];
  const byGoonet = new Map();
  for (const row of raw) {
    const key = String(row?.goonet_id ?? '');
    if (key) byGoonet.set(key, row);
  }
  for (const car of mapDealerRows(raw)) {
    collect(car.make, car.model, byGoonet.get(String(car.goonet_id))?.updated_at);
    visible.push({ make: car.make, model: car.model, published: true, status: car.status });
  }

  const entries = [];
  for (const { path, lastmod } of groups.values()) {
    entries.push('  <url>\n' +
      '    <loc>' + esc(SITEMAP_BASE + path) + '</loc>' +
      (lastmod ? '\n    <lastmod>' + lastmod + '</lastmod>' : '') +
      '\n  </url>');
  }

  // §4.3 item 9 (2026-12-13): a model in a market — /cars/toyota/harrier/kenya.
  // The GATE lives in src/model-markets.js and is the one the page, the SEO head
  // and the crawler renderer all read: at least MODEL_MARKET_MIN_CARS cars of
  // that model in stock. A model under the gate is never advertised here, and a
  // model that is withdrawn stops being advertised on the next build — the
  // sitemap is generated from the same rows the catalogue renders.
  const marketLastmod = new Map();
  for (const car of visible) {
    const key = slugify(car.make) + '/' + slugify(car.model);
    if (!key || key === '/') continue;
    const stamp = lastmodOf(groups.get('x:' + key)?.lastmod);
    const prev = marketLastmod.get(key);
    marketLastmod.set(key, prev && stamp ? (prev > stamp ? prev : stamp) : (prev || stamp));
  }
  for (const page of modelMarketPages(visible)) {
    const lastmod = marketLastmod.get(slugify(page.make) + '/' + slugify(page.model)) || null;
    entries.push('  <url>\n' +
      '    <loc>' + esc(SITEMAP_BASE + page.path) + '</loc>' +
      (lastmod ? '\n    <lastmod>' + lastmod + '</lastmod>' : '') +
      '\n  </url>');
  }
  return entries;
}

export function buildXml(rows) {
  return wrapUrlset(listingEntries(rows));
}

/** The sitemap for imported dealer cars on their own (used by the tests). */
export function buildDealerXml(rows) {
  return wrapUrlset(importedEntries(rows));
}

/** Both catalogues in one urlset, de-duplicated by <loc>.
 *  A car that somehow appears in both tables is published once. */
export function buildVehicleXml(listRows, dealerRows) {
  const seen = new Set();
  const entries = [];
  // Landing pages come first: they are the pages that are supposed to rank,
  // and a sitemap reader weights early entries higher.
  for (const entry of landingEntries(listRows, dealerRows)) {
    const loc = entry.match(/<loc>([\s\S]*?)<\/loc>/)?.[1];
    if (loc && seen.has(loc)) continue;
    if (loc) seen.add(loc);
    entries.push(entry);
  }
  for (const entry of [...listingEntries(listRows), ...importedEntries(dealerRows)]) {
    const loc = entry.match(/<loc>([\s\S]*?)<\/loc>/)?.[1];
    if (loc && seen.has(loc)) continue;
    if (loc) seen.add(loc);
    entries.push(entry);
  }
  return wrapUrlset(entries);
}

function sendXml(res, status, body, cache) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', cache);
  res.end(body);
}

function sendPlain(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(body);
}

/** The sitemap branch: 200 → valid urlset (possibly empty) + minutes-range
 *  cache; database failure → honest non-200, never 200 with malformed XML;
 *  GET only. `injected.db` is a test hook; Vercel always calls (req, res). */
export async function sitemapVehicles(req, res, injected = {}) {
  const method = req.method || 'GET';
  if (method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return sendPlain(res, 405, 'Method not allowed');
  }
  try {
    const db = injected.db || adminClient();
    const { data, error } = await db.from('site_listings')
      .select('id,stock_no,make,model,status,published,updated_at,sort_order')
      .eq('published', true)
      .order('sort_order', { ascending: true })
      .limit(SITEMAP_MAX_ROWS);
    if (error) throw new Error(error.message || 'database error');

    // Imported dealer cars, listed alongside AR7's own stock. This read is
    // best-effort: an older database without the table must degrade to the
    // site_listings sitemap rather than fail the whole document.
    let imported = [];
    try {
      imported = await readAllDealerPages(db);
    } catch (e) {
      // Only old installations without the table can safely omit dealer rows.
      // A transient or later-page failure must not publish an incomplete sitemap.
      if (!/relation .*japan_dealer_stock.* does not exist/i.test(e?.message || '')) throw e;
      console.error('sitemap-vehicles: imported dealer stock unavailable:', e);
    }

    return sendXml(res, 200, buildVehicleXml(data || [], imported), SITEMAP_CACHE);
  } catch (e) {
    // Honest failure: non-200, no XML body — a broken database must never
    // look like a valid (empty) sitemap.
    console.error('sitemap-vehicles:', e);
    return sendPlain(res, 503, 'Vehicle sitemap temporarily unavailable');
  }
}

// ---- Social link previews ("OG car cards") ---------------------------------
// /inventory/<ref> is a client-rendered page, so WhatsApp, Facebook, X and
// the other link crawlers used to see only the generic site card from the SPA
// shell. A vercel.json rewrite routes JUST those crawler user-agents here
// (GET ?head=<ref>); human browsers — and Googlebot, which executes applySeo —
// keep the static shell. The bots receive the same vehicle, so this is
// content parity, not cloaking. Dispatched on this function to respect the
// 12-Serverless-Function Hobby cap, like the sitemaps above.
const HEAD_CACHE = 'public, max-age=300, s-maxage=1800';
const HEAD_FALLBACK_IMAGE = SITEMAP_BASE + '/assets/used-japanese-cars-auction-export-toyota-3.jpg';
const HEAD_LISTING_COLUMNS = 'id,stock_no,make,model,year,km,fuel,tr,grade,price,image,images,status,published';

function absoluteAssetUrl(src) {
  const s = String(src || '').trim();
  if (!s) return null;
  if (/^https?:\/\//i.test(s)) return s;
  return SITEMAP_BASE + (s.startsWith('/') ? s : '/' + s);
}

/** Cover photo of a listing row: `image`, else the first entry of `images`
 *  (array, JSON string or comma list — the same shapes japan-stock-map reads). */
function headPhoto(row) {
  if (row?.image && String(row.image).trim()) return String(row.image).trim();
  let imgs = row?.images;
  if (typeof imgs === 'string') {
    try { imgs = JSON.parse(imgs); } catch { imgs = imgs.split(','); }
  }
  if (Array.isArray(imgs)) {
    const hit = imgs.find(x => typeof x === 'string' && x.trim());
    if (hit) return hit.trim();
  }
  return null;
}

/** Pure HTML builder so the test suite can pin the card without a server.
 *  `row` null → the generic AR7 card (unknown ref, unpublished car, DB down). */
export function buildVehicleHeadHtml(row, ref, opts = {}) {
  const name = row ? [row.year, row.make, row.model].filter(Boolean).join(' ') : null;
  const [vehicleTitle, vehicleDescription] = row ? vehicleSeo(row) : [];
  const title = name ? vehicleTitle : 'AR7 Traders | Car Exporter from Japan & China';
  const usdPrice = publishedUsdPrice(row?.price);
  const description = row
    ? vehicleDescription
    : 'RHD cars from Japan, LHD cars from China and heavy machinery — inspected, documented and shipped to your port with one clear price.';
  const url = row ? SITEMAP_BASE + hrefFor('inventory', ref) : SITEMAP_BASE + '/inventory';
  // Two different images, on purpose:
  //   • `photo` is the listing photo — the Product JSON-LD and the body <img>
  //     must keep showing the actual car (content parity with the SPA);
  //   • `image` is the 1200×630 share card generated from that photo plus the
  //     vehicle's own name, specs and price. It is what WhatsApp, Facebook and
  //     X draw beside the link: fixed dimensions, always legible, always named.
  // An unknown ref keeps the plain fallback photo (there is no vehicle to
  // caption), so the generic card never pretends a car exists.
  const photo = (row && absoluteAssetUrl(headPhoto(row))) || HEAD_FALLBACK_IMAGE;
  const image = row ? cardUrl(SITEMAP_BASE, ref) : HEAD_FALLBACK_IMAGE;
  const alt = name ? `${name} listed for export by AR7 Traders`
    : 'Japanese vehicles prepared for export by AR7 Traders';
  return '<!doctype html>\n<html lang="en"><head>\n' +
    '<meta charset="utf-8"/>\n' +
    `<title>${esc(title)}</title>\n` +
    `<meta name="description" content="${esc(description)}"/>\n` +
    (opts.full ? `<meta name="robots" content="${row ? 'index,follow' : 'noindex,follow'}"/>\n` : '') +
    `<link rel="canonical" href="${esc(url)}"/>\n` +
    '<meta property="og:type" content="website"/>\n' +
    '<meta property="og:site_name" content="AR7 Traders"/>\n' +
    `<meta property="og:title" content="${esc(title)}"/>\n` +
    `<meta property="og:description" content="${esc(description)}"/>\n` +
    `<meta property="og:url" content="${esc(url)}"/>\n` +
    `<meta property="og:image" content="${esc(image)}"/>\n` +
    `<meta property="og:image:alt" content="${esc(alt)}"/>\n` +
    (row ? `<meta property="og:image:type" content="${CARD_META.type}"/>\n` +
      `<meta property="og:image:width" content="${CARD_META.width}"/>\n` +
      `<meta property="og:image:height" content="${CARD_META.height}"/>\n` +
      `<meta property="og:image:secure_url" content="${esc(image)}"/>\n` : '') +
    // The price a buyer sees on the card, in the machine-readable form the
    // platforms expect. Only stated when the listing actually carries one.
    (usdPrice ? `<meta property="product:price:amount" content="${usdPrice}"/>\n` +
      '<meta property="product:price:currency" content="USD"/>\n' : '') +
    '<meta name="twitter:card" content="summary_large_image"/>\n' +
    `<meta name="twitter:title" content="${esc(title)}"/>\n` +
    `<meta name="twitter:description" content="${esc(description)}"/>\n` +
    `<meta name="twitter:image" content="${esc(image)}"/>\n` +
    // 2026-11-12 — ?render=full (search crawlers; see the second UA rewrite in
    // vercel.json): the same head WITHOUT the meta refresh, plus a real body.
    // A 0-second refresh pointing at the page's own URL reads as a redirect
    // loop to Googlebot, and a head-only document reads as thin content —
    // both land vehicle pages in "Crawled, currently not indexed". The full
    // variant mirrors what the hydrated SPA shows (same vehicle, same specs,
    // same photo), so this is dynamic rendering with content parity, not
    // cloaking. Social crawlers keep the original lean card unchanged.
    (opts.full ? '' : `<meta http-equiv="refresh" content="0;url=${esc(url)}"/>\n`) +
    (opts.full && row ? `<script type="application/ld+json">${JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'Product',
      name,
      image: [photo],
      description,
      brand: row.make ? { '@type': 'Brand', name: String(row.make) } : undefined,
      offers: Number(row.price) > 0 ? {
        '@type': 'Offer', url, priceCurrency: 'USD', price: Number(row.price),
        availability: 'https://schema.org/InStock',
        seller: { '@type': 'Organization', name: 'AR7 Traders' },
      } : undefined,
    }).replace(/</g, '\\u003c')}</script>\n` : '') +
    (opts.full && row ? `<script type="application/ld+json">${JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITEMAP_BASE}/` },
        { '@type': 'ListItem', position: 2, name: 'Inventory', item: `${SITEMAP_BASE}/inventory` },
        ...(row.make ? [{ '@type': 'ListItem', position: 3, name: String(row.make), item: SITEMAP_BASE + carLandingPath(row.make) }] : []),
        { '@type': 'ListItem', position: row.make ? 4 : 3, name: name || ref, item: url }
      ]
    }).replace(/</g, '\\u003c')}</script>\n` : '') +
    '</head><body>\n' +
    (opts.full ? (
      `<h1>${esc(title)}</h1>\n` +
      (row ? `<img src="${esc(photo)}" alt="${esc(alt)}" width="760" height="507"/>\n` : '') +
      (row ? '<ul>' + [
        row.year ? `<li>Year: ${esc(String(row.year))}</li>` : '',
        row.km != null && String(row.km).trim() !== '' ? `<li>Mileage: ${esc(String(row.km))} km</li>` : '',
        row.fuel ? `<li>Fuel: ${esc(String(row.fuel))}</li>` : '',
        row.tr ? `<li>Transmission: ${esc(String(row.tr))}</li>` : '',
        row.grade ? `<li>Auction grade: ${esc(String(row.grade))}</li>` : '',
        usdPrice ? `<li>List price: US$${usdPrice.toLocaleString('en-US')}</li>` : '',
      ].filter(Boolean).join('') + '</ul>\n' : '') +
      `<p>${esc(description)} Request the export quotation for your port, inspection sheet and shipping schedule from the listing page.</p>\n` +
      `<p><a href="${esc(url)}">Open the full listing</a>${row?.make ? ` · <a href="${esc(SITEMAP_BASE + carLandingPath(row.make))}">All ${esc(String(row.make))} stock</a>` : ''}${row?.make && row?.model ? ` · <a href="${esc(SITEMAP_BASE + carLandingPath(row.make, row.model))}">${esc(String(row.make))} ${esc(String(row.model))}</a>` : ''} · <a href="${esc(SITEMAP_BASE + '/inventory')}">Browse all stock</a> · <a href="${esc(SITEMAP_BASE + '/')}">AR7 Traders home</a></p>\n`
    ) : `<p><a href="${esc(url)}">${esc(title)}</a></p>\n`) +
    (opts.full && row ? `<nav aria-label="Browse the catalogue"><h2>Browse the catalogue</h2><ul>${CATALOGUE_LINKS.map(([href, label]) => `<li><a href="${esc(href)}">${esc(label)}</a></li>`).join('')}</ul></nav>\n` : '') +
    '</body></html>\n';
}

/** The public listing behind a share/preview URL, or null.
 *
 *  One lookup shared by the OG head, the OG image and the crawler render, so a
 *  card can never describe a record the page does not show. Returns null for
 *  an unknown ref, a draft and a sold car; throws when the database is down,
 *  which each caller handles on its own terms (HTML → 503, image → generic
 *  card, because a share preview with no image is worse than a plain one). */
async function loadVehicleRow(ref, injected = {}) {
    const db = injected.db || adminClient();
    let row = null;
    const { data, error } = await db.from('site_listings')
      .select(HEAD_LISTING_COLUMNS).eq('stock_no', ref).limit(1);
    if (error) throw new Error(error.message || 'site listings unavailable');
    row = (data || [])[0] || null;
    if (!row && /^\d+$/.test(ref)) {
      // carRef falls back to the row id when there is no stock number.
      const { data: byId, error: byIdError } = await db.from('site_listings')
        .select(HEAD_LISTING_COLUMNS).eq('id', Number(ref)).limit(1);
      if (byIdError && byIdError.code !== '22P02') throw new Error(byIdError.message || 'site listings unavailable');
      row = (byId || [])[0] || null;
    }
    if (!row) {
      // Imported dealer cars open the same /inventory/<ref> page.
      try {
        const { data: dealer, error: dealerError } = await db.from('japan_dealer_stock')
          .select('*').eq('stock_no', ref).limit(1);
        if (dealerError) throw dealerError;
        let dealerRow = (dealer || [])[0] || null;
        if (!dealerRow) {
          const { data: byGoonet, error: goonetError } = await db.from('japan_dealer_stock')
            .select('*').eq('goonet_id', ref).limit(1);
          if (goonetError) throw goonetError;
          dealerRow = (byGoonet || [])[0] || null;
        }
        if (dealerRow) row = mapDealerRows([dealerRow], { includeParked: true })[0] || null;
      } catch (e) {
        if (!/relation .*japan_dealer_stock.* does not exist/i.test(e?.message || '')) throw e;
      }
    }
  if (row && (row.published === false ||
    (row.status != null && SITEMAP_UNAVAILABLE.test(String(row.status))))) {
    row = null;
  }
  return row;
}

/** GET ?head=<ref> — the OG card for one vehicle. Never fails a crawler:
 *  unknown ref, unpublished/sold car or a broken database all degrade to the
 *  generic AR7 card with HTTP 200, because a share preview that errors would
 *  simply show nothing. */
export async function vehicleHead(req, res, injected = {}) {
  if ((req.method || 'GET') !== 'GET') {
    res.setHeader('Allow', 'GET');
    return sendPlain(res, 405, 'Method not allowed');
  }
  const ref = String(req.query.head || '').trim().slice(0, 80);
  // Search crawlers (second UA rewrite in vercel.json) ask for the full
  // content-parity page; social crawlers keep the lean OG card.
  const full = String(req.query.render || '') === 'full';
  const sendCard = (row) => {
    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', HEAD_CACHE);
    res.end(buildVehicleHeadHtml(row, ref, { full }));
  };
  if (!ref) return sendCard(null);
  try {
    return sendCard(await loadVehicleRow(ref, injected));
  } catch (e) {
    console.error('vehicle-head:', e);
    return sendPlain(res, 503, 'Vehicle stock temporarily unavailable');
  }
}

/** The price string drawn on the card. A single published price is shown as
 *  written (currency included); ranges and prose are not turned into a number;
 *  anything unreadable simply leaves the pill off the card. */
export function cardPriceLabel(row) {
  const raw = String(row?.price ?? '').trim();
  // A published string that already names its currency is shown exactly as the
  // listing shows it — never re-labelled into another currency.
  if (/^(?:(?:US\$|\$|¥|€|£)\s?|(?:USD|JPY|EUR|GBP|AED|PKR)\s*)\d[\d,]*(?:\.\d{1,2})?$/i.test(raw)) return raw;
  // A bare figure ("12500" or 12500) is quoted in the site's base display
  // currency, with the same label rule the metadata uses.
  const usd = publishedUsdPrice(row?.price);
  return usd ? `US$${usd.toLocaleString('en-US')}` : '';
}

/** GET ?og=<ref>[&ogkind=machinery] — the 1200×630 share card itself
 *  (rewritten from /api/og/<ref> and /api/og/m/<ref> in vercel.json).
 *
 *  Contract, same spirit as the heads: this endpoint exists to make a shared
 *  link look like something, so it answers with an image even when the record
 *  is gone or the photo cannot be fetched — the brand card is a fine
 *  fallback, an error status is not. The only true failure path redirects to
 *  the static fallback photo. */
export async function ogCardImage(req, res, injected = {}) {
  if ((req.method || 'GET') !== 'GET') {
    res.setHeader('Allow', 'GET');
    return sendPlain(res, 405, 'Method not allowed');
  }
  const ref = String(req.query.og || '').trim().slice(0, 80);
  const machinery = String(req.query.ogkind || '') === 'machinery';
  const sendImage = (buffer) => {
    res.statusCode = 200;
    res.setHeader('Content-Type', CARD_META.type);
    res.setHeader('Cache-Control', CARD_META.cache);
    res.setHeader('Content-Length', String(buffer.length));
    res.end(buffer);
  };
  try {
    let content = null;
    let photo = null;
    let cropCaptionBand = false;
    if (machinery) {
      let machine = null;
      if (ref) {
        try {
          machine = await loadMachineForCard(ref, String(req.query.ogtype || '').trim(), injected);
        } catch (e) {
          // A share preview must still render while the desk is unreachable.
          console.error('machine-og-image:', e);
        }
      }
      content = machineryCardContent(machine, machine ? ref : '');
      const shot = machine ? headPhoto({ image: null, images: machineImages(machine) }) : null;
      photo = shot ? absoluteAssetUrl(shot) : null;
      // Our bundled machinery photos already carry a branded caption band;
      // a supplier/CDN photo (absolute URL) does not, so only strip ours.
      cropCaptionBand = !!shot && !/^https?:\/\//i.test(shot);
    } else {
      let row = null;
      if (ref) {
        try {
          row = await loadVehicleRow(ref, injected);
        } catch (e) {
          console.error('vehicle-og-image:', e);
        }
      }
      content = cardContent(row ? { ...row, priceLabel: cardPriceLabel(row) } : null, row ? ref : '');
      photo = row ? absoluteAssetUrl(headPhoto(row)) : null;
    }
    return sendImage(await renderShareCard(content, { photo, fetch: injected.fetch, cropCaptionBand }));
  } catch (e) {
    console.error('og-card-image:', e);
    try {
      const fallback = machinery ? machineryCardContent(null, '') : cardContent(null, '');
      return sendImage(await renderShareCard(fallback, {}));
    } catch {
      res.statusCode = 302;
      res.setHeader('Location', HEAD_FALLBACK_IMAGE);
      res.setHeader('Cache-Control', 'public, max-age=60');
      return res.end();
    }
  }
}


/** GET ?cover=<slug> — the generated cover for one article (rewritten from
 *  /api/cover/<slug> in vercel.json).
 *
 *  Contract mirrors the share cards: this exists so an article has an image of
 *  its own, so it answers with an image even when the record is unknown, the
 *  photo is gone or the runtime has no fonts. There is no error path that shows
 *  a broken picture.
 *
 *  Free by construction: the composition runs locally on sharp (already a
 *  dependency), the palette/geometry are seeded from the slug so one article
 *  always renders the same cover, and `ARTICLE_COVER_AI=on` optionally asks the
 *  keyless Pollinations API first — falling back here instantly if it is slow.
 */
export async function articleCoverImage(req, res, injected = {}) {
  if ((req.method || 'GET') !== 'GET') {
    res.setHeader('Allow', 'GET');
    return sendPlain(res, 405, 'Method not allowed');
  }
  const wanted = articleSlug(String(req.query.cover || '').trim().slice(0, 140));
  const send = (buffer, source) => {
    res.statusCode = 200;
    res.setHeader('Content-Type', ARTICLE_COVER_TYPE);
    res.setHeader('Cache-Control', ARTICLE_COVER_CACHE);
    res.setHeader('Content-Length', String(buffer.length));
    res.setHeader('X-Cover-Source', source);
    res.end(buffer);
  };
  let article = { title: wanted.replace(/-/g, ' ') || 'AR7 Traders', category: 'EXPORT GUIDE', slug: wanted };
  let photo = null;
  try {
    const db = injected.db || adminClient();
    // site_articles has no `slug` column — the canonical URL is derived from
    // the title (asking for a slug made this read fail and the news render fell
    // back to built-in copy only).
    const { data } = await db.from('site_articles').select('title,category,image').limit(500);
    const hit = (data || []).find(row => articleSlug(row?.title) === wanted);
    if (hit) {
      article = { title: hit.title, category: hit.category || 'EXPORT GUIDE', slug: wanted };
      photo = hit.image || null;
    } else {
      const seeded = NEWS.find(a => articleSlug(a.title) === wanted);
      if (seeded) {
        article = { title: seeded.title, category: seeded.cat || 'EXPORT GUIDE', slug: wanted };
        photo = seeded.img || null;
      }
    }
  } catch { /* unknown article still gets a branded cover */ }
  const useAi = String(injected.env?.ARTICLE_COVER_AI || process.env.ARTICLE_COVER_AI || '') === 'on';
  try {
    if (useAi) {
      const art = await freeAiArt(article, { fetch: injected.fetch });
      if (art) return send(await renderArticleCover(article, { photo: art, fetch: injected.fetch }), 'pollinations-free');
    }
    return send(await renderArticleCover(article, { photo, fetch: injected.fetch }), 'generated');
  } catch (e) {
    console.error('article-cover:', e);
    try {
      return send(await renderArticleCover(article, {}), 'generated');
    } catch {
      res.statusCode = 302;
      res.setHeader('Location', HEAD_FALLBACK_IMAGE);
      res.setHeader('Cache-Control', 'public, max-age=60');
      return res.end();
    }
  }
}


/**
 * Photo → 3D: ?model3d=status|advance (admin only).
 *
 * 2026-11-28 (owner: "i want realistic 3d model of the same cars in the pics").
 * A real model of the individual car comes from a reconstruction service, not
 * from a shape we invent. Meshy's free plan does that with no card, so this is
 * the pipeline: the CRM presses Generate, this creates the task, and each later
 * press asks the provider and stores the finished .glb in our own bucket.
 *
 * Every call is short (create, or poll-and-download), which keeps it inside a
 * serverless timeout — a reconstruction takes minutes, not seconds.
 *
 *   GET  ?model3d=status  — what is configured, and every model we have
 *   POST ?model3d=advance {kind, ref, images, force}
 *                         — one step for one listing
 *   GET  ?model3d=interior {ref}
 *                         — which photographs are this car's cabin (public page)
 *   POST ?model3d=interior {ref, photos, panorama}
 *                         — the CRM records the cabin set for one car
 *   POST ?model3d=classify {ref, images}
 *                         — read the photographs and say which is which
 *   POST ?model3d=auto {budget}
 *                         — advance jobs in flight and start models for the
 *                           published cars that still have none (budgeted)
 */
/** Every photograph of one listing, from the database — the input to both the
 *  vision sort and the reconstruction. */
async function listingImages(db, stockRef) {
  const ref = String(stockRef || '').trim();
  if (!ref) return [];
  try {
    const { data } = await db.from('site_listings')
      .select('stock_no,images,image')
      .eq('stock_no', ref)
      .limit(1);
    const row = (Array.isArray(data) ? data[0] : data) || null;
    let images = row?.images;
    if (typeof images === 'string') {
      try { images = JSON.parse(images); } catch { images = images.split(','); }
    }
    const list = (Array.isArray(images) ? images : []).map(src => String(src || '').trim()).filter(Boolean);
    if (!list.length && row?.image) list.push(String(row.image).trim());
    return list.filter(src => /^https?:\/\//i.test(src));
  } catch {
    return [];
  }
}

export async function model3dDispatch(req, res, action, injected = {}) {
  const db = injected.db || adminClient();
  const env = injected.env || process.env;
  // 2026-11-29: the nightly garage build is a machine, not a person — the same
  // GOONET_SYNC_KEY the importer workflow already holds, and only for `auto`,
  // which spends credits but can never reveal or change anything else.
  const machineKey = String(env.GOONET_SYNC_KEY || '');
  const presented = String(req.headers?.['x-ar7-key'] || req.query?.key || '');
  const machine = action === 'auto' && !!machineKey && presented === machineKey;
  let auth = null;
  if (!machine) {
    try {
      auth = injected.getUser ? await injected.getUser(req) : await requireUser(req);
    } catch (error) {
      return send(res, error.status || 401, { error: error.message || 'Unauthorized' });
    }
    try {
      await assertSettingsWrite(auth.profile, injected);
    } catch (error) {
      return send(res, error.status || 403, { error: error.message || 'Not allowed' });
    }
  }
  const config = model3dConfig(env);
  const fetchImpl = injected.fetch || globalThis.fetch;

  if (action === 'status' && req.method === 'GET') {
    const models = await readModels(db);
    const ready = Object.values(models).filter(entry => entry?.status === 'ready').length;
    const options = model3dOptions(env);
    return send(res, 200, {
      ok: true,
      provider: config ? config.provider : null,
      providerLabel: config ? config.label : null,
      licence: config ? config.licence : null,
      licenceAccepted: config ? config.licenceAccepted : false,
      carsPerMonth: config ? Number(env.MODEL3D_MONTHLY_CARS || env.MESHY_MONTHLY_CARS || config.monthlyCars) : null,
      options,
      keyConfigured: !!config,
      ready,
      models,
      note: config
        ? `${config.label}: free plan ${config.freeCredits} credits a month, about ${config.creditsPerCar} a car, so ~${config.monthlyCars} cars. ${config.licence}`
        : `${NO_KEY_MESSAGE} A second free key (TRIPO_API_KEY, 200 credits) can be added as well; its free output is non-commercial, so it stays off until MODEL3D_ALLOW_NONCOMMERCIAL=1.`
    });
  }

  if (action === 'advance' && req.method === 'POST') {
    const body = req.body || {};
    const ref = modelRef(body.kind || 'car', body.ref || body.stock || body.stock_no);
    if (!ref) return send(res, 400, { error: 'A stock reference is required (kind + ref).' });
    if (!config) {
      return send(res, 400, { error: NO_KEY_MESSAGE, code: 'NO_KEY', provider: null, options: model3dOptions(env) });
    }
    let images = Array.isArray(body.images) ? body.images.filter(Boolean) : [];
    let vision = null;
    // No photographs named? Then choose the four that show the WHOLE car by
    // looking at all of them — the listing has twenty-five of them, and the
    // first four are not necessarily the four a reconstruction needs.
    if (!images.length && body.auto !== false && visionConfig(env)) {
      const entry = (await readModels(db))[ref] || null;
      const existing = Array.isArray(entry?.all_images) && entry.all_images.length
        ? entry.all_images
        : (await listingImages(db, String(body.ref || body.stock || body.stock_no || '')));
      if (existing.length) {
        vision = await classifyCarPhotos({ photos: existing, env, fetch: fetchImpl });
        if (vision.ok) {
          images = vision.views;
          if (vision.cabin?.photos?.length || vision.cabin?.panorama) {
            await writeInterior(db, ref, { photos: vision.cabin.photos, panorama: vision.cabin.panorama }).catch(() => {});
          }
        }
      }
    }
    const result = await advanceModel({
      db, ref, images, views: vision?.slots || null, env, fetch: fetchImpl, force: !!body.force
    });
    return send(res, result.ok ? 200 : 502, {
      ...result, ref, provider: config.provider,
      chosen: images.length ? images : null,
      providerLabel: config.label, licence: config.licence,
      vision: vision ? { ok: vision.ok, code: vision.code || null, cabin: vision.cabin || null } : null
    });
  }

  if (action === 'classify' && req.method === 'POST') {
    const body = req.body || {};
    const ref = modelRef(body.kind || 'car', body.ref || body.stock || body.stock_no);
    const explicit = Array.isArray(body.images) ? body.images.filter(Boolean) : [];
    const images = explicit.length ? explicit : await listingImages(db, String(body.ref || body.stock || body.stock_no || ''));
    const result = await classifyCarPhotos({ photos: images, env, fetch: fetchImpl });
    if (result.ok && ref && (result.cabin?.photos?.length || result.cabin?.panorama)) {
      await writeInterior(db, ref, { photos: result.cabin.photos, panorama: result.cabin.panorama }).catch(() => {});
    }
    return send(res, result.ok ? 200 : (result.code === 'NO_KEY' ? 400 : 502), {
      ...result, ref: ref || null, imageCount: images.length
    });
  }

  if (action === 'auto' && req.method === 'POST') {
    const body = req.body || {};
    const result = await autoBuild({
      db, env, fetch: fetchImpl,
      budget: Number.isFinite(Number(body.budget)) ? Number(body.budget) : 3,
      classify: visionConfig(env)
        ? photos => classifyCarPhotos({ photos, env, fetch: fetchImpl })
        : null
    });
    return send(res, result.ok ? 200 : 400, result);
  }

  if (action === 'interior') {
    if (req.method === 'GET') {
      const interiors = await readInteriors(db);
      const ref = modelRef(req.query.kind || 'car', req.query.ref);
      return send(res, 200, { ok: true, interior: ref ? publicInterior(interiors, ref) : null });
    }
    if (req.method === 'POST') {
      const body = req.body || {};
      const ref = modelRef(body.kind || 'car', body.ref || body.stock || body.stock_no);
      if (!ref) return send(res, 400, { error: 'A stock reference is required (kind + ref).' });
      try {
        const interior = await writeInterior(db, ref, {
          photos: Array.isArray(body.photos) ? body.photos : [],
          panorama: body.panorama || null
        });
        return send(res, 200, {
          ok: true, ref, interior,
          note: interior
            ? 'Saved. The public page will offer "Sit inside" for this car.'
            : 'Cleared — this car no longer offers a cabin view.'
        });
      } catch (error) {
        return send(res, error.status || 500, { error: error.message || 'The cabin set could not be saved.' });
      }
    }
  }

  return send(res, 405, { error: 'Method not allowed' });
}

/** POST ?leadmail=test — send one clearly-labelled test lead to the configured
 *  inbox and report exactly what the provider said. Admin-level (settings.write):
 *  it triggers outbound mail and reveals the recipient address.
 *
 *  GET ?leadmail=status — where a lead would go and with which sender, without
 *  sending anything. */
export async function leadMailDispatch(req, res, action, injected = {}) {
  const db = injected.db || adminClient();
  let auth;
  try {
    auth = injected.getUser ? await injected.getUser(req) : await requireUser(req);
  } catch (error) {
    return send(res, error.status || 401, {error: error.message || 'Unauthorized'});
  }
  try {
    await assertSettingsWrite(auth.profile, injected);
  } catch (error) {
    return send(res, error.status || 403, {error: error.message || 'Not allowed'});
  }
  let settings = {};
  try {
    const { data } = await db.from('site_settings').select('key,value');
    settings = Object.fromEntries((data || []).map(row => [row.key, row.value]));
  } catch { /* an unreadable settings table still resolves the env fallbacks */ }
  const env = injected.env || process.env;
  const resolved = {
    recipients: leadRecipients(settings, env),
    sender: leadSender(env),
    inbox: settings.enquiry_inbox || null,
    envRecipient: env.LEAD_NOTIFY_TO || null,
    keyConfigured: !!String(env.RESEND_API_KEY || '').trim(),
    providers: leadProviders(env),
    senderVerifiedNote: 'Until a domain is verified at the provider, Resend only delivers from onboarding@resend.dev to its own account owner. A Brevo key (free, 300/day) verifies a single sender address instead of a whole domain.'
  };
  if (action === 'status' && (req.method || 'GET') === 'GET') {
    return send(res, 200, { ok: true, ...resolved });
  }
  if (action === 'test' && req.method === 'POST') {
    const outcome = await notifyLead({
      name: 'AR7 Traders — test lead',
      email: resolved.recipients[0] || 'test@ar7traders.com',
      phone: '+44 7347 132624',
      country: 'United Kingdom',
      vehicle_interest: 'Delivery check of the website lead email (no customer data)',
      notes: 'This is the settings test button. It is not a customer enquiry.',
      source: 'Settings test'
    }, { settings, env, fetch: injected.fetch });
    return send(res, 200, { ok: outcome.status === 'sent', ...resolved, ...outcome });
  }
  return send(res, 400, {error: `Unknown lead-mail action "${action}"`});
}

/** Published built-in and CRM-authored guides, deduplicated by canonical slug. */
export function buildNewsXml(rows = []) {
  const bySlug = new Map();
  for (const article of NEWS) {
    const slug = articleSlug(article.title);
    if (slug) bySlug.set(slug, {slug, updatedAt: null});
  }
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!row || row.published === false) continue;
    const slug = articleSlug(row.title);
    if (!slug) continue;
    bySlug.set(slug, {slug, updatedAt: row.updated_at || row.created_at || null});
  }
  const entries = [...bySlug.values()].map(({slug, updatedAt}) =>
    urlEntryLoc(`${SITEMAP_BASE}/news/${encodeURIComponent(slug)}`, updatedAt));
  return wrapUrlset(entries);
}

/** Dynamic news sitemap dispatched through this existing function (no new
 * Vercel function). */
export async function sitemapNews(req, res, injected = {}) {
  if ((req.method || 'GET') !== 'GET') {
    res.setHeader('Allow', 'GET');
    return sendPlain(res, 405, 'Method not allowed');
  }
  try {
    const db = injected.db || adminClient();
    const {data, error} = await db.from('site_articles')
      .select('title,published,updated_at,sort_order')
      .eq('published', true).order('sort_order', {ascending: true}).limit(500);
    if (error) throw new Error(error.message || 'article read failed');
    return sendXml(res, 200, buildNewsXml(data || []), SITEMAP_CACHE);
  } catch (error) {
    // Built-in guides remain routable/indexable if the database is briefly
    // unavailable; dynamic articles return on the next successful read.
    console.error('sitemap-news:', error);
    return sendXml(res, 200, buildNewsXml([]), SITEMAP_CACHE);
  }
}

/**
 * Refuse to store the SAME piece twice.
 * 2026-12-18 owner report. The duplicate test lives in src/article-dedupe.js and
 * folds word order, country abbreviations and plurals, so "…to the UK" and
 * "…to United Kingdom: the pre-order checklist" are one article — they shipped
 * as two because both checks were exact-slug only. A failed read never blocks a
 * save; it just means this save is unguarded.
 */
async function findDuplicateArticle(db, payload, { id = null } = {}) {
  const title = String(payload?.title || '').trim();
  if (!db || !title) return null;
  try {
    const { data, error } = await db.from('site_articles')
      .select('id,title,body,published,created_at').limit(1000);
    if (error) return null;
    const rows = (Array.isArray(data) ? data : []).filter(r => r && r.title && r.id !== id);
    const hit = duplicateOf({ title, body: payload?.body || '' }, rows);
    if (!hit) return null;
    return { id: hit.of?.id ?? null, title: hit.of?.title || '', reason: hit.reason };
  } catch { return null; }
}

const entities = {
  listings: 'site_listings',
  routes:   'site_routes',
  articles: 'site_articles',
  blocks:   'site_blocks'
};

// Writable columns live in api/_columns.js (shared with api/approvals.js).
const allowed = SITE_COLUMNS;

// ---------------------------------------------------------------------------
// Machinery sitemap — GET ?sitemap=machinery, rewritten from the public URL
// /api/sitemap-machinery.xml (see vercel.json).
//
// It lives here, inlined and dispatched on a query param, for exactly the
// reason the vehicle sitemap does: a standalone api/sitemap-machinery.xml.js
// would be a 13th Serverless Function and fail every deploy with
// exceeded_serverless_functions_per_deployment. The owner asked for
// machinery to have its own sitemap rather than being folded into the car
// one, and this is how that happens without breaking the cap.
// ---------------------------------------------------------------------------

/** One <url> block for an already-absolute URL. urlEntry() is car-specific. */
function urlEntryLoc(loc, updatedAt) {
  const lastmod = lastmodOf(updatedAt);
  return '  <url>\n' +
    '    <loc>' + esc(loc) + '</loc>' +
    (lastmod ? '\n    <lastmod>' + lastmod + '</lastmod>' : '') +
    '\n  </url>';
}

/**
 * Published machines only: every /machinery/<type> catalogue page plus every
 * /machinery/<type>/<REF> detail page. An empty list is valid — the site
 * falls back to src/machinery-data.js until the first machine is published.
 *
 * The paths come from machineTypePath()/machinePath() in
 * src/sitemap-helpers.js, the same helpers src/routing.js uses, so this
 * sitemap can only ever advertise a path the SPA actually serves.
 */
export function buildMachineryXml(machines = []) {
  const seen = new Set();
  const entries = [];
  for (const m of machines || []) {
    if (!m?.type) continue;
    const catalogue = SITEMAP_BASE + machineTypePath(m.type);
    if (!seen.has(catalogue)) { seen.add(catalogue); entries.push(urlEntryLoc(catalogue, m.updated_at)); }
    const detail = SITEMAP_BASE + machinePath(m.type, m.ref);
    if (!seen.has(detail)) { seen.add(detail); entries.push(urlEntryLoc(detail, m.updated_at)); }
  }
  return wrapUrlset(entries);
}

export async function sitemapMachinery(req, res, injected = {}) {
  const method = req.method || 'GET';
  if (method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return sendPlain(res, 405, 'Method not allowed');
  }

  // WHAT THIS SITEMAP ADVERTISES, AND WHY IT IS NOT "THE DATABASE OR NOTHING"
  //
  // 2026-10-12: this used to answer 503 whenever the machinery read failed —
  // and in production the read fails every time, because the `machinery` table
  // does not exist yet. But the WEBSITE does not fail with it: hydrateMachines()
  // keeps the built-in catalogue in place when a response is empty or fails, so
  // /machinery/excavators/AR7-MC-001 is a live, linked, indexable page.
  // robots.txt declares this sitemap, so the owner's Search Console showed a
  // fetch error for a site that was serving those pages perfectly well.
  //
  // So the rule is the same one the client follows and the doctor reports: this
  // sitemap lists exactly what the site is serving — the published database rows
  // when there are any, otherwise the built-in catalogue — and names which in
  // X-Machinery-Source. A storage problem stays loudly visible where it can be
  // acted on (the CRM's storage alert, ?machinery=doctor, the workflow preflight
  // and the log line below); it does not hide live pages from a crawler.
  let machines = [];
  let storageState = null;
  try {
    const db = injected.db || adminClient();
    // Published rows only. listMachines() maps through toPublic(), which already
    // dropped every photo without a rights basis; this sitemap emits no images,
    // so the pages it advertises are the ones we are entitled to serve.
    machines = await listMachines(db, { publishedOnly: true });
  } catch (e) {
    storageState = e.storage?.state || 'unreadable';
    // A missing table is a configuration fact, not a transient fault. Named in
    // the log, where the owner can act on it, instead of only in a status code
    // nobody reads.
    console.error('sitemap-machinery:', e.message, `[${storageState}]`);
    if (e.storage?.ownerAction) console.error('sitemap-machinery owner action:', e.storage.ownerAction);
  }

  let source = 'database';
  if (!machines.length) {
    // No readable rows means the site is showing the built-in catalogue, so the
    // sitemap advertises the same pages. This is also the empty-database case:
    // `hydrateMachines()` refuses an empty list for exactly the same reason.
    // `injected.fallback` is only for tests; undefined keeps the shipped
    // catalogue (a default parameter, so an explicit [] means "no fallback").
    machines = builtinCatalogueMachines(injected.fallback);
    source = 'bundled-catalogue';
    console.error('sitemap-machinery: serving the built-in catalogue the website is showing'
      + ` (${machines.length} machine(s)${storageState ? `; storage ${storageState}` : '; no published rows'})`);
  }

  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', source === 'database' ? SITEMAP_CACHE : SITEMAP_FALLBACK_CACHE);
  res.setHeader('X-Machinery-Source', source);
  if (storageState) res.setHeader('X-Machinery-Storage', storageState);
  res.status(200);
  res.end(buildMachineryXml(machines));
}

function clean(entity, body) {
  const out = {};
  for (const k of allowed[entity] || []) if (k in (body || {})) out[k] = body[k];
  return out;
}

/**
 * AI Growth — the agent dashboard's API surface.
 *
 * Everything here is staff-only: it needs `site.write`, the same permission
 * that gates listings and articles, because the drafts it produces become
 * public content once approved. Scheduled runs do NOT come through here: they
 * use the sync key on api/goonet-sync.js?job=agents, exactly like the stock
 * importers, so no Vercel cron and no new function is needed.
 *
 * The actions are deliberately small and named after what they do:
 *   GET  ?agents=overview            — read-only dashboard model
 *   GET  ?agents=config              — agent configuration
 *   POST ?agents=config-update       — enable/pause/schedule/limits per agent
 *   POST ?agents=run                 — run one agent (bounded, leased, idempotent)
 *   POST ?agents=approve|cancel|execute — the approval gate and the only side effects
 *   GET  ?agents=draft&id=…          — one draft with its run steps and messages
 */
async function agentDispatch(req, res, action, injected = {}) {
  let db;
  try { db = injected.db || adminClient(); }
  catch (e) { return send(res, 500, { error: e.message, stage: 'database-configuration' }); }

  let auth;
  try {
    auth = injected.getUser ? await injected.getUser(req) : await requireUser(req);
  } catch (e) {
    return send(res, e.status || 401, { error: e.message || 'Unauthorized' });
  }
  try {
    await assertSiteWrite(auth.profile, injected);
  } catch (e) {
    return send(res, e.status || 403, { error: e.message || 'Not allowed' });
  }

  const method = String(req.method || 'GET').toUpperCase();
  const body = req.body || {};
  const env = injected.env || process.env;
  const fetchImpl = injected.fetch || globalThis.fetch;
  const giveUp = e => send(res, e.status || 500, {
    error: e.message || 'AI Growth request failed',
    state: e.state || null,
    ownerAction: e.ownerAction || (e.state === 'missing-tables' ? `Apply ${AI_GROWTH_MIGRATION_FILE} in Supabase → SQL Editor.` : null)
  });

  try {
    if (action === 'overview' && method === 'GET') {
      const overview = await growthOverview(db, { limit: Number(req.query.limit) || 25 });
      // The provider configuration is reported without the key: configured or
      // not, which model, and whether a connection test has been run.
      overview.provider = {
        configured: !!String(env.GEMINI_API_KEY || '').trim(),
        name: overview.providerConfigured ? 'gemini' : 'formatter',
        model: overview.providerModel,
        tier: 'free',
        note: 'Server-only key. This response never contains it.'
      };
      return send(res, 200, overview);
    }
    if (action === 'config' && method === 'GET') {
      const [agents, settings] = await Promise.all([readAgents(db), agentSettings(db)]);
      return send(res, 200, {
        agents, settings: {
          enabled: settings.ai_growth_enabled === 'true',
          emergencyStop: settings.ai_growth_emergency_stop === 'true',
          dryRunDefault: settings.ai_growth_dry_run_default === 'true',
          maxRunsPerDay: Number(settings.ai_growth_max_runs_per_day) || 6
        }
      });
    }
    if (action === 'config-update' && method === 'POST') {
      if (body.global && typeof body.global === 'object') {
        const allowed = ['ai_growth_enabled', 'ai_growth_emergency_stop', 'ai_growth_dry_run_default', 'ai_growth_max_runs_per_day'];
        const rows = allowed.filter(k => k in body.global).map(k => ({
          key: k, value: String(body.global[k]), updated_at: new Date().toISOString()
        }));
        if (rows.length) {
          const { error } = await db.from('site_settings').upsert(rows, { onConflict: 'key' });
          if (error) throw Object.assign(new Error(error.message), { status: 500 });
        }
      }
      if (body.agent) return send(res, 200, await updateAgent(db, body.agent, body, auth.profile));
      return send(res, 200, { ok: true });
    }
    if (action === 'run' && method === 'POST') return send(res, 200, await runAgent(db, body.agent, {
      actor: auth.profile, trigger: 'manual', mode: body.mode || null,
      idempotencyKey: body.idempotencyKey || null, items: body.items || null,
      recentRefs: body.recentRefs || [], opportunities: body.opportunities || null, env, fetch: fetchImpl
    }));
    if (action === 'run-scheduled' && method === 'POST') return send(res, 200, await runScheduledAgents(db, {
      agent: body.agent || null, mode: body.mode || null, actor: auth.profile, env, fetch: fetchImpl
    }));
    if (action === 'approve' && method === 'POST') return send(res, 200, await approveDraft(db, body.id, auth.profile, { approve: body.approve !== false, note: body.note || '' }));
    // A closed draft (failed, cancelled, dismissed, rejected) can be reopened so
    // its topic goes back on the queue — a decision about a broken brief should
    // not be permanent. Nothing is generated by reopening.
    if (action === 'reopen' && method === 'POST') return send(res, 200, await reopenDraft(db, body.id, auth.profile, { note: body.note || '' }));
    if (action === 'cancel' && method === 'POST') {
      if (body.runId) return send(res, 200, await cancelRun(db, body.runId, auth.profile, { reason: body.reason || '' }));
      return send(res, 200, await cancelDraft(db, body.id, auth.profile, { reason: body.reason || '' }));
    }
    if (action === 'execute' && method === 'POST') return send(res, 200, await executeDraft(db, body.id, auth.profile, { env }));
    if (action === 'draft' && method === 'GET') {
      if (!req.query.id) return send(res, 400, { error: 'A draft id is required' });
      return send(res, 200, await draftDetail(db, req.query.id));
    }
  } catch (e) { return giveUp(e); }

  return send(res, 400, { error: `Unknown AI Growth action: ${action}` });
}

/**
 * The machinery desk. Reads are public (the live site asks for published
 * machines anonymously); every write needs `site.write`, the same permission
 * that gates listings, routes and articles — machinery is website content, so
 * the Team & permissions grid stays the single place that decides who may
 * edit it.
 */
// ---------------------------------------------------------------------------
// LHD dispatch — ?lhd=list (public) and the desk actions (authed).
//
//   GET  ?lhd=list                     published, watermark-free, cheapest first
//   GET  ?lhd=desk&token               every row, for the CRM desk
//   POST ?lhd=scrape                   crawl the source → PREVIEW ONLY
//   POST ?lhd=import                   write the previews the operator kept
//   POST ?lhd=publish                  { id, published } — show/hide one car
//   POST ?lhd=update                   { id, patch } — correct a published car
//   POST ?lhd=delete                   { id } — remove a row for good
//
// The scrape action writes nothing: the desk renders the previews, the operator
// unticks what they do not want, and only ?lhd=import writes. That is the
// "let me unselect some cars" step the owner asked for.
// ---------------------------------------------------------------------------
async function lhdDispatch(req, res, action, injected = {}) {
  let db;
  try { db = injected.db || adminClient(); }
  catch (e) { return send(res, 500, { error: e.message, stage: 'database-configuration' }); }

  const sendErr = e => send(res, e.status || 500, {
    error: e.message || 'LHD request failed',
    stage: e.stage || null,
    storage: e.storage || null,
    ownerAction: e.storage?.ownerAction || null
  });

  // ---- Public read (anonymous) --------------------------------------------
  if (action === 'list' && req.method === 'GET') {
    try {
      const rows = await readLhdRows(db, { publishedOnly: true });
      const settings = await readLhdSettings(db);
      const list = lhdPublicList(rows, { sort: req.query.sort || settings.lhd_scraper_sort });
      return send(res, 200, { cars: list, count: list.length, updatedAt: new Date().toISOString() });
    } catch (e) {
      // A missing table must not 500 the public page — it renders its
      // "stock arriving" state instead, exactly like the machinery hub.
      return send(res, 200, { cars: [], count: 0, storage: { state: 'unavailable', file: 'supabase/lhd-cars.sql' }, error: e.message });
    }
  }

  // ---- Everything below is desk work --------------------------------------
  let auth;
  try {
    auth = injected.getUser ? await injected.getUser(req) : await requireUser(req);
  } catch (error) {
    return send(res, error.status || 401, { error: error.message || 'Unauthorized' });
  }
  try { await assertSiteWrite(auth.profile, injected); }
  catch (error) { return send(res, error.status || 403, { error: error.message || 'Not allowed' }); }

  const body = (req.body && typeof req.body === 'object') ? req.body : {};

  try {
    if (action === 'desk' && req.method === 'GET') {
      const rows = await readLhdRows(db);
      const settings = await readLhdSettings(db);
      return send(res, 200, {
        cars: rows.map(row => ({
          ...toPublicLhd({ ...row, published: true }) || {
            ref: row.ref, name: [row.brand, row.model].filter(Boolean).join(' '),
            year: row.year, km: row.km, price_usd: row.price_usd, images: row.images || []
          },
          id: row.id,
          published: row.published !== false,
          status: row.status || 'Available',
          photos_rejected: row.photos_rejected || 0,
          photos_mirrored: row.photos_mirrored || 0,
          created_at: row.created_at || null
        })),
        settings,
        sources: Object.values(LHD_SOURCES).map(s => ({ key: s.key, label: s.label }))
      });
    }

    if (action === 'scrape' && req.method === 'POST') {
      const out = await runLhdScraper(db, {
        source: body.source || null,
        pages: body.pages ?? null,
        limit: body.limit ?? null,
        sort: body.sort || null,
        maxPrice: body.maxPrice ?? null,
        minPhotos: body.minPhotos ?? null,
        // A car name ("Chery Tiggo 9") crawls the source's own search instead of
        // its catalogue — the same on-demand search the Japan desk offers.
        query: typeof body.query === 'string' && body.query.trim() ? body.query.trim().slice(0, 80) : null,
        refresh: body.refresh === true
      });
      return send(res, 200, out);
    }

    if (action === 'import' && req.method === 'POST') {
      const previews = Array.isArray(body.previews) ? body.previews : [];
      if (!previews.length) return send(res, 400, { error: 'No cars were selected — untick fewer, or run the scraper again.' });
      const settings = await readLhdSettings(db);
      const markupPct = (() => {
        const n = Number(body.markup ?? settings.lhd_scraper_markup);
        return Number.isFinite(n) && n >= 0 && n <= 1 ? n : 0.12;
      })();
      const minPhotos = Math.max(1, Math.floor(lhdNumber(body.minPhotos ?? settings.lhd_min_photos, { min: 1, max: 20 }) || 3));
      const out = await importLhdPreviews(db, previews, {
        markupPct,
        minPhotos,
        addedBy: auth.user?.id || null,
        fetchImpl: injected.fetch || globalThis.fetch,
        refresh: body.refresh === true
      });
      return send(res, 200, {
        imported: out.created.length,
        refreshed: out.refreshed.length,
        skipped: out.skipped.map(s => ({ url: s.preview?.url || null, reason: s.reason })),
        failed: out.invalid.map(i => ({ url: i.preview?.url || null, problems: i.problems })),
        // Imported with a thin gallery: named, never refused (2026-12-13).
        thin: (out.thin || []).map(t => ({ url: t.url, note: t.note })),
        cars: out.created.map(r => toPublicLhd({ ...r, published: true })),
        note: out.refreshed.length
          ? `${out.created.length} new car(s) and ${out.refreshed.length} existing car(s) refreshed. Photographs were copied into our own storage — no supplier URL was published.`
          : 'Photographs were copied into our own storage — no supplier URL was published.'
      });
    }

    if (action === 'publish' && req.method === 'POST') {
      const id = body.id;
      if (!id) return send(res, 400, { error: 'A car id is required' });
      const published = body.published !== false;
      const { error } = await db.from(LHD_TABLE).update({ published }).eq('id', id);
      if (error) throw error;
      return send(res, 200, { id, published });
    }

    // Storage hygiene: the bucket fills with copies nothing points at whenever
    // a gallery is rebuilt or a car is deleted. Dry run by default — an
    // operator sees the count and the size first, and only { confirm: true }
    // deletes anything. Files a row references are never touched.
    if (action === 'cleanup' && req.method === 'POST') {
      const out = await pruneLhdPhotos(db, { dryRun: body.confirm !== true });
      return send(res, 200, {
        ...out,
        note: out.dryRun
          ? `${out.orphanCount} unused photo(s), ${(out.orphanBytes / 1048576).toFixed(1)} MB — nothing deleted (dry run).`
          : `Removed ${out.removed.length} unused photo(s), freeing ${(out.removedBytes / 1048576).toFixed(1)} MB. ${out.kept} photo(s) still referenced by a car were kept.`
      });
    }

    // 2026-12-12 (owner: "the chinese car desk doesnt have editing option").
    // Correcting a car used to mean deleting it and importing it again, which
    // lost its reference and its gallery. Only the LHD_EDITABLE_FIELDS are
    // writable — provenance stays as imported — and the same rules as import
    // apply (website-safe text, US$50 price step, our own photographs only).
    if (action === 'update' && req.method === 'POST') {
      const id = body.id;
      if (!id) return send(res, 400, { error: 'A car id is required' });
      const patch = body.patch && typeof body.patch === 'object' ? body.patch : body.fields;
      if (!patch || typeof patch !== 'object') return send(res, 400, { error: 'Nothing to change — send the fields you edited.' });

      const { data: current, error: readError } = await db.from(LHD_TABLE).select('*').eq('id', id).maybeSingle();
      if (readError) throw readError;
      if (!current) return send(res, 404, { error: 'That car is no longer on the desk — reload the list.' });

      const { changes, problems, dropped } = lhdEditorChanges(current, patch);
      if (problems.length) return send(res, 400, { error: problems[0], problems });
      if (!Object.keys(changes).length) return send(res, 400, { error: 'Nothing to change — send the fields you edited.' });

      // The table has a touch trigger too; writing it here means an older copy of
      // the table (without the trigger) still records when a car was corrected.
      const write = { ...changes, updated_at: new Date().toISOString() };
      const { data: saved, error: writeError } = await db.from(LHD_TABLE).update(write).eq('id', id).select('*').single();
      if (writeError) {
        // lhd_cars has a unique index on (brand, model, year): renaming a car
        // onto another car's identity is a real possibility now that make and
        // model are editable. Say so in words instead of showing Postgres.
        if (writeError.code === '23505') {
          return send(res, 409, {
            error: 'Another car on the desk already has that make, model and year. Open that car and edit it, or change this one\'s year.',
            problems: ['Another car on the desk already has that make, model and year. Open that car and edit it, or change this one\'s year.']
          });
        }
        throw writeError;
      }

      return send(res, 200, {
        id,
        car: {
          ...(toPublicLhd({ ...saved, published: true }) || {}),
          id: saved.id,
          published: saved.published !== false,
          status: saved.status || 'Available',
          photos_mirrored: saved.photos_mirrored || 0,
          photos_rejected: saved.photos_rejected || 0
        },
        dropped,
        note: dropped.length
          ? `Saved. ${dropped.length} photo(s) were refused — only AR7-hosted photographs can be published.`
          : 'Saved. The website shows the new details.'
      });
    }

    if (action === 'delete' && req.method === 'POST') {
      const id = body.id;
      if (!id) return send(res, 400, { error: 'A car id is required' });
      const { error } = await db.from(LHD_TABLE).delete().eq('id', id);
      if (error) throw error;
      return send(res, 200, { id, deleted: true });
    }

    return send(res, 400, { error: `Unknown LHD action: ${action}. Use list, desk, scrape, import, update, publish, delete or cleanup.` });
  } catch (e) { return sendErr(e); }
}

async function machineryDispatch(req, res, action, injected = {}) {
  let db;
  try { db = injected.db || adminClient(); }
  catch (e) { return send(res, 500, { error: e.message, stage: 'database-configuration' }); }
  const sendErr = e => send(res, e.status || 500, {
    error: e.message || 'Machinery request failed',
    details: e.details,
    // 2026-10-11: the CRM shows these two fields verbatim. A missing table used
    // to arrive as "Machinery request failed"; now it arrives as the state of
    // the storage, the SQL file to run, and the action that fixes it.
    stage: e.stage || null,
    storage: e.storage || null,
    ownerAction: e.storage?.ownerAction || null
  });

  // ---- Public read. Anonymous visitors only ever see published rows, and
  // Photos are not a publication gate; stored provenance remains available in the desk.
  if (action === 'list' && req.method === 'GET' && req.query.all !== '1') {
    try {
      return send(res, 200, await listMachines(db, {
        publishedOnly: true,
        type: req.query.type ? String(req.query.type) : null
      }));
    } catch (e) { return sendErr(e); }
  }

  // ---- Everything below needs the "Edit the public website" permission.
  // requireUser() throws with a status on failure — it does NOT return {ok}.
  let auth;
  try {
    auth = injected.getUser ? await injected.getUser(req) : await requireUser(req);
  } catch (e) {
    return send(res, e.status || 401, {error: e.message || 'Unauthorized'});
  }
  try {
    await assertSiteWrite(auth.profile, injected);
  } catch (e) {
    return send(res, e.status || 403, {error: e.message || 'Not allowed'});
  }

  const id = req.body?.id || req.query.id;
  try {
    if (action === 'recover-imports' && req.method === 'POST')
      return send(res, 200, await recoverImportedMachines(db, auth.profile, req.body || {}));
    if (action === 'audit' && req.method === 'GET')
      return send(res, 200, machineryVisibility(await readMachineryRows(db)));
    // 2026-10-11: the desk's own doctor. Read-only, staff-only, and the first
    // thing to run when "nothing imports": it reports whether the storage
    // exists at all, what it holds, whether the public catalogue is showing
    // database rows or the built-in fallback, and the exact owner action.
    if (action === 'doctor' && req.method === 'GET')
      return send(res, 200, await machineryDoctor(db));
    if (action === 'list' && req.method === 'GET')
      return send(res, 200, await readMachineryRows(db));
    if (action === 'create' && req.method === 'POST')
      return send(res, 201, await createMachine(db, req.body, auth.profile));
    if (action === 'update' && req.method === 'PATCH')
      return send(res, 200, await updateMachine(db, id, req.body, auth.profile));
    if (action === 'delete' && req.method === 'DELETE')
      return send(res, 200, await deleteMachine(db, id, auth.profile));
    if (action === 'publish')
      return send(res, 200, await setPublished(db, id, true, auth.profile, {reason: 'published from the CRM'}));
    if (action === 'unpublish')
      return send(res, 200, await setPublished(db, id, false, auth.profile, {reason: 'unpublished from the CRM'}));
    if (action === 'archive')
      return send(res, 200, await setPublished(db, id, false, auth.profile,
        {archive: true, reason: 'archived from the CRM'}));
    // 2026-10-08: the deliberate end of the staleness path. step=stale only
    // flags; this archives (default) or deletes rows a person has already
    // unpublished and whose source has been gone for N days. Same site.write
    // gate as every other write on this desk.
    if (action === 'purge-stale' && req.method === 'POST')
      return send(res, 200, await purgeStale(db, {
        olderThanDays: req.body?.olderThanDays,
        remove: req.body?.remove === true,
        actor: auth.profile
      }));
  } catch (e) { return sendErr(e); }

  return send(res, 400, {error: `Unknown machinery action: ${action}`});
}

/**
 * The machinery import agent.
 *
 * Three steps, and the read/write split is deliberately absolute:
 *
 *   step=preview  reads a supplier link and RETURNS a candidate. It writes
 *                 nothing — not a row, not an activity, not a log line. The
 *                 operator sees the machine before it exists.
 *   step=scraper  crawls the Made-in-China category pages (robots.txt first,
 *                 1s between fetches, max six machines) and returns previews
 *                 through the same pipeline. It writes nothing either.
 *   step=confirm  writes what the operator approved.
 *
 * All three need `site.write`. An import is the one action that puts rows on
 * the website nobody typed, from a source we do not control.
 */
async function importDispatch(req, res, injected = {}) {
  let db;
  try { db = injected.db || adminClient(); }
  catch (e) { return send(res, 500, { error: e.message, stage: 'database-configuration' }); }
  const step = String(req.query.step || req.body?.step || '').toLowerCase();
  const sendErr = e => send(res, e.status || 500, {
    error: e.message || 'Machinery import failed',
    details: e.details,
    // The storage diagnosis rides along: "the table does not exist" is not a
    // failed import, it is an unconfigured database, and the two must not be
    // reported with the same sentence.
    stage: e.stage || null,
    storage: e.storage || null,
    ownerAction: e.storage?.ownerAction || null
  });

  // requireUser() throws with a status on failure — it does NOT return {ok}.
  let auth;
  try {
    auth = injected.getUser ? await injected.getUser(req) : await requireUser(req);
  } catch (e) {
    return send(res, e.status || 401, { error: e.message || 'Unauthorized' });
  }
  try {
    await assertSiteWrite(auth.profile, injected);
  } catch (e) {
    return send(res, e.status || 403, { error: e.message || 'Not allowed' });
  }

  const body = req.body || {};

  try {
    // ---- PREVIEW: read only -------------------------------------------------
    if (step === 'preview') {
      const url = String(body.url || '').trim();
      if (!url) return send(res, 400, { error: 'Paste a supplier link first' });
      if (!/^https?:\/\//i.test(url)) return send(res, 400, { error: 'That is not a web address — it should start with http:// or https://' });

      // `html` is forwarded when the caller already has the page — the
      // scheduled job fetches it once and reuses it. Without it the adapter
      // fetches the link itself. Forgetting to forward it meant every preview
      // hit the network even when the page was in hand.
      const result = await previewMachine({
        url,
        html: body.html || null,
        rights: body.rights || null,
        adapter: body.adapter || null
      });
      if (!result.ok) return send(res, 422, { error: result.error, warnings: result.warnings || [] });

      // Say what it WOULD do, without doing any of it.
      const existing = await readMachineryRows(db);
      const row = toRow(result.machine, { rights: body.rights || null, adapter: result.source?.adapter });
      const plan = planImport(Array.isArray(existing) ? existing : [], [row]);

      return send(res, 200, {
        preview: true,
        written: false,
        machine: result.machine,
        warnings: result.warnings,
        review: result.review,
        source: result.source,
        would: {
          create: plan.creates.length,
          update: plan.updates.length,
          rePrice: plan.rePriced,
          invalid: plan.errors
        },
        // Echoed back so confirm writes exactly what was shown.
        confirmWith: { url, rights: body.rights || null, adapter: result.source?.adapter }
      });
    }

    // ---- CONFIRM: write ----------------------------------------------------
    if (step === 'confirm') {
      const candidates = Array.isArray(body.machines) ? body.machines : [];
      if (!candidates.length) return send(res, 400, { error: 'Nothing to import — preview a link first' });
      if (candidates.length > MAX_IMPORT_BATCH) {
        return send(res, 400, { error: `Import at most ${MAX_IMPORT_BATCH} machines at a time` });
      }

      const existing = await readMachineryRows(db);
      const rows = candidates.map(m => (m && m.row)
        ? m.row
        : toRow(m, { rights: m?.source?.rights || body.rights || null, adapter: m?.source?.adapter || body.adapter || 'product-page' }));
      const plan = planImport(Array.isArray(existing) ? existing : [], rows);

      if (!plan.creates.length && !plan.updates.length) {
        return send(res, 422, {
          error: 'Nothing could be imported from that preview',
          invalid: plan.errors, skipped: plan.skips
        });
      }

      const result = await applyImport(db, plan, auth.profile);
      const { data: fresh } = await db.from(MACHINERY_TABLE)
        .select('*').eq('published', true).order('sort_order', { ascending: true });

      return send(res, 200, {
        imported: result.created.length,
        updated: result.updated.length,
        rePriced: result.rePriced,
        skipped: result.skipped,
        invalid: result.invalid,
        failed: result.failed,
        machines: Array.isArray(fresh) ? fresh.map(toPublic) : []
      });
    }

    // ---- SCRAPER: crawl the Made-in-China category pages, preview only ----
    // Reads category pages + product pages (robots.txt first, 1s between
    // fetches, max 24 machines) and returns previews through the same
    // previewMachine() pipeline as step=preview. Writes nothing — the
    // operator's confirm click is what imports, exactly as with a pasted link.
    if (step === 'scraper') {
      const out = await runScraper(db, {
        category: body.category || null,
        categories: Array.isArray(body.categories) && body.categories.length ? body.categories : null,
        limit: body.limit || null,
        sort: body.sort || null,
        maxPrice: body.maxPrice ?? null,
        fetch: injected.fetch || null,
        sleep: injected.sleep || null,
        markup: Number.isFinite(Number(body.markup)) ? Number(body.markup) : 0.25
      });
      return send(res, 200, out);
    }

    // ---- STALE: flag machines a scheduled run did not see ------------------
    // Never deletes. A supplier taking a listing down for a weekend is not the
    // same thing as the machine being gone, and only the owner can tell those
    // apart — so the row is flagged, not removed.
    if (step === 'stale') {
      const out = await markStale(db, { sourceHost: body.sourceHost || null, seenIds: body.seenIds || [] });
      return send(res, 200, { ...out, note: 'Flagged, never deleted — the owner decides' });
    }

    return send(res, 400, { error: `Unknown import step: ${step || '(none)'}. Use step=preview, step=confirm or step=scraper.` });
  } catch (e) { return sendErr(e); }
}

async function seoDispatch(req, res, action, injected = {}) {
  const db = injected.db || adminClient();
  let auth;
  try {
    auth = injected.getUser ? await injected.getUser(req) : await requireUser(req);
  } catch (error) {
    return send(res, error.status || 401, {error: error.message || 'Unauthorized'});
  }
  try {
    await assertSiteWrite(auth.profile, injected);
  } catch (error) {
    return send(res, error.status || 403, {error: error.message || 'Not allowed'});
  }
  return handleSeoWorkflow(req, res, action, {db, auth, injected});
}

// ---- Photograph proxy: ?imgprox=<url> --------------------------------------
// 2026-11-28. The listings' photographs are served by Goo-net's CDN
// (picture1.goo-net.com), which sends no CORS headers. That is fine for an <img>
// and fatal for anything that needs the PIXELS — the in-browser depth
// reconstruction ("walkaround in VR style", api-free and free of charge) cannot
// read them directly.
//
// So one small, strictly allow-listed pass-through: same bytes, our origin, a
// day of caching, and CORS open so the canvas is not tainted. It is NOT an open
// proxy: only https, only the hosts below, only image content types, size-capped,
// and a redirect is only followed if the landing host is on the same list.
export const IMAGE_PROXY_HOSTS = [
  'picture1.goo-net.com',
  'picture.goo-net.com',
  'www.goo-net.com',
  'goo-net.com',
  'ar7traders.com',
  'www.ar7traders.com'
];
const IMAGE_PROXY_MAX_BYTES = 8 * 1024 * 1024;

export function proxyHostAllowed(url) {
  try {
    const parsed = new URL(String(url));
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    return IMAGE_PROXY_HOSTS.some(allowed => host === allowed || host.endsWith('.' + allowed))
      // Supabase Storage for our own uploads (any project host).
      || /\.supabase\.co$/.test(host);
  } catch { return false; }
}

export async function imageProxy(req, res, injected = {}) {
  const target = String(req.query.imgprox || '');
  if (!target) return send(res, 400, { error: 'imgprox needs a url.' });
  if (!proxyHostAllowed(target)) return send(res, 403, { error: 'That host is not served through this proxy.' });
  const fetchImpl = injected.fetch || globalThis.fetch;
  try {
    const upstream = await fetchImpl(target, {
      redirect: 'follow',
      headers: { Accept: 'image/avif,image/webp,image/jpeg,image/png,image/*' }
    });
    if (!upstream.ok) return send(res, 502, { error: `The photograph could not be fetched (${upstream.status}).` });
    // A redirect must not become an escape hatch out of the allow-list.
    if (upstream.url && !proxyHostAllowed(upstream.url)) {
      return send(res, 403, { error: 'That photograph redirected off the allow-list.' });
    }
    const type = String(upstream.headers?.get?.('content-type') || 'image/jpeg').split(';')[0].trim();
    if (!/^image\//i.test(type)) return send(res, 415, { error: 'That URL is not an image.' });
    const buffer = Buffer.from(await upstream.arrayBuffer());
    if (buffer.length > IMAGE_PROXY_MAX_BYTES) return send(res, 413, { error: 'That photograph is too large to proxy.' });
    res.setHeader('Content-Type', type);
    res.setHeader('Content-Length', String(buffer.length));
    // A day is plenty: these are listing photographs, not a live feed.
    res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.statusCode = 200;
    if (typeof res.send === 'function') return res.send(buffer);
    return res.end(buffer);
  } catch (error) {
    return send(res, 502, { error: `The photograph could not be fetched (${error?.message || 'network error'}).` });
  }
}

export default async function handler(req, res, injected = {}) {
  // ---- Photograph proxy, public and free: ?imgprox=<url> --------------------
  // Dispatched first: an <img> or a WebGL texture needs bytes, not a session.
  if (String(req.query.imgprox || '') !== '') return imageProxy(req, res, injected);

  // ---- Capability probe -----------------------------------------------------
  // The nightly workflow calls this BEFORE dispatching a job, so an old
  // deployment cannot be handed a job name it does not understand. 2026-10-11:
  // it now also answers the question the failures were really about — is the
  // machinery table there? `storage.ok:false` is not a transient error: it means
  // the migration has not been applied, and it is reported as HTTP 503 with the
  // file to run, so the workflow fails loudly with the cause instead of
  // detonating later inside the sync job as a bare HTTP 500.
  if (req.method === 'GET' && req.query.capabilities === 'machinery') {
    // `probe=storage` asks for the read. It is opt-in so the shipped workflow,
    // which only parses version/audit/recoverImports, keeps working untouched.
    if (String(req.query.probe || '') !== 'storage')
      return send(res, 200, {version:2, audit:true, recoverImports:true});
    let db;
    try { db = injected.db || adminClient(); }
    catch (e) {
      return send(res, 503, {
        version: 2, audit: true, recoverImports: true,
        storage: { ok: false, state: 'database-configuration', message: e.message },
        migration: MACHINERY_MIGRATION_FILE, schemaReload: MACHINERY_SCHEMA_RELOAD,
        ownerAction: 'SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in Vercel → Settings → Environment Variables.'
      });
    }
    const storage = await machineryStorageStatus(db);
    return send(res, storage.ok ? 200 : 503, {
      version: 2, audit: true, recoverImports: true, storage,
      migration: MACHINERY_MIGRATION_FILE, schemaReload: MACHINERY_SCHEMA_RELOAD,
      ownerAction: storage.ok ? null : storage.ownerAction
    });
  }
  // ---- Vehicle sitemap dispatch: /api/sitemap-vehicles.xml rewrites here
  // with ?sitemap=vehicles. Kept inside this function so the deployment
  // stays at 12 Serverless Functions (Vercel Hobby cap) — see the block
  // comment above.
  if (String(req.query.sitemap || '') === 'vehicles') {
    return sitemapVehicles(req, res, injected);
  }
  // ---- Social & search crawler renders: zero extra Serverless Functions ----
  if (String(req.query.head || '') !== '') {
    return vehicleHead(req, res, injected);
  }
  // ---- The share card image: /api/og/<ref> (vercel.json rewrite) -----------
  if (String(req.query.og || '') !== '') {
    return ogCardImage(req, res, injected);
  }
  // ---- The generated per-article cover: /api/cover/<slug> (vercel.json) ----
  if (String(req.query.cover || '') !== '') {
    return articleCoverImage(req, res, injected);
  }
  if (String(req.query.machhead || '') !== '') {
    return machineryHead(req, res, injected);
  }
  if (String(req.query.newshead || '') !== '') {
    return newsHead(req, res, injected);
  }
  if (String(req.query.carsmake || '') !== '') {
    return carsLandingHead(req, res, injected);
  }
  if (String(req.query.sitemap || '') === 'news') {
    return sitemapNews(req, res, injected);
  }
  if (String(req.query.sitemap || '') === 'machinery') {
    return sitemapMachinery(req, res, injected);
  }

  // ---- Staff SEO workflows: local audit stays in the browser; real provider
  // calls are dispatched through this existing function (no new Vercel route).
  const seoAction = String(req.query.seo || '');
  if (seoAction) return seoDispatch(req, res, seoAction, injected);

  // ---- AI Growth agents: ?agents=overview|config|run|approve|execute|cancel|draft
  const agentAction = String(req.query.agents || '');
  if (agentAction) return agentDispatch(req, res, agentAction, injected);

  // ---- Photo → 3D models: ?model3d=status|advance (admin) ----------------
  const model3dAction = String(req.query.model3d || '');
  if (model3dAction) return model3dDispatch(req, res, model3dAction, injected);

  // ---- Lead e-mail: ?leadmail=status|test (admin) ------------------------
  const leadMailAction = String(req.query.leadmail || '');
  if (leadMailAction) return leadMailDispatch(req, res, leadMailAction, injected);

  // ---- Social platform connections: ?social=status|connect|disconnect
  // (2026-11-11 owner request). Dispatched here so the deployment stays at
  // 12 Serverless Functions. Status needs site.write (it reveals which
  // accounts exist); connect/disconnect need settings.write, and connect
  // VALIDATES against the platform's own API before anything is stored.
  const socialAction = String(req.query.social || '');
  if (socialAction) {
    const db = injected.db || adminClient();
    let auth;
    try {
      auth = injected.getUser ? await injected.getUser(req) : await requireUser(req);
    } catch (error) {
      return send(res, error.status || 401, {error: error.message || 'Unauthorized'});
    }
    try {
      if (socialAction === 'status') await assertSiteWrite(auth.profile, injected);
      else await assertSettingsWrite(auth.profile, injected);
    } catch (error) {
      return send(res, error.status || 403, {error: error.message || 'Not allowed'});
    }
    const fetchImpl = injected.fetch || globalThis.fetch;
    try {
      if (socialAction === 'status' && req.method === 'GET') {
        return send(res, 200, await socialStatus(db, injected.env || process.env));
      }
      if (socialAction === 'connect' && req.method === 'POST') {
        const { platform, creds } = req.body || {};
        const out = await connectPlatform(db, String(platform || ''), creds || {}, { env: injected.env || process.env, fetch: fetchImpl });
        if (out.ok) await logAutomation(db, {
          actor: auth.user?.email || 'CRM', source: 'website-desk', action: 'social-connect',
          summary: `Connected the ${platform} account (${out.identity?.name || 'verified'}) from the Social workspace`,
          entityType: 'site_settings', entityId: `social_${platform}`, before: null, after: { platform, identity: out.identity }, undoKind: null
        });
        return send(res, 200, out);
      }
      if (socialAction === 'disconnect' && req.method === 'POST') {
        const { platform } = req.body || {};
        const out = await disconnectPlatform(db, String(platform || ''));
        if (out.ok) await logAutomation(db, {
          actor: auth.user?.email || 'CRM', source: 'website-desk', action: 'social-disconnect',
          summary: `Disconnected the ${platform} account from the Social workspace`,
          entityType: 'site_settings', entityId: `social_${platform}`, before: null, after: null, undoKind: null
        });
        return send(res, 200, out);
      }
      return send(res, 400, {error: `Unknown social action "${socialAction}"`});
    } catch (e) {
      return send(res, e.status || 500, {error: e.message});
    }
  }

  // ---- Automation history & undo: ?activity=list|undo (staff; undo is
  // admin-only, enforced inside handleActivity).
  const activityAction = String(req.query.activity || '');
  if (activityAction) {
    const db = injected.db || adminClient();
    let auth;
    try {
      auth = injected.getUser ? await injected.getUser(req) : await requireUser(req);
    } catch (error) {
      return send(res, error.status || 401, {error: error.message || 'Unauthorized'});
    }
    try {
      await assertSiteWrite(auth.profile, injected);
    } catch (error) {
      return send(res, error.status || 403, {error: error.message || 'Not allowed'});
    }
    return handleActivity(req, res, activityAction, {db, auth});
  }

  // ---- Machinery desk: ?machinery=list|create|update|delete|publish|
  // unpublish|archive. Dispatched here rather than in its own file so the
  // deployment stays at 12 Serverless Functions.
  const machineAction = String(req.query.machinery || '');
  if (machineAction) return machineryDispatch(req, res, machineAction, injected);

  // ---- LHD stock: ?lhd=list (public) + the LHD desk actions ---------------
  const lhdAction = String(req.query.lhd || '');
  if (lhdAction) return lhdDispatch(req, res, lhdAction, injected);

  // ---- Machinery import agent: ?import=machinery&step=preview|confirm
  if (String(req.query.import || '') === 'machinery') return importDispatch(req, res, injected);

  const entity = String(req.query.entity || '');
  const table = entities[entity];
  if (!table) return send(res, 400, {error: 'Unknown entity'});

  const db = injected.db || adminClient();

  // ---- Public read: the live website calls this anonymously. Complete CRM
  // reads (all=1) are staff-only so unpublished site_articles cannot leak from
  // a query-string shortcut.
  if (req.method === 'GET') {
    let auth = null;
    if (req.query.all === '1') {
      try {
        auth = injected.getUser ? await injected.getUser(req) : await requireUser(req);
      } catch (error) {
        return send(res, error.status || 401, {error: error.message || 'Unauthorized'});
      }
      try {
        await assertSiteWrite(auth.profile, injected);
      } catch (error) {
        return send(res, error.status || 403, {error: error.message || 'Not allowed'});
      }
    }
    let q = db.from(table).select('*').order('sort_order', {ascending: true});
    // Anonymous visitors only ever see published rows. site_blocks has no
    // published flag, so it is only reachable in the permission-checked CRM view.
    if (req.query.all !== '1' && entity !== 'blocks') q = q.eq('published', true);
    if (entity === 'blocks' && req.query.all !== '1') return send(res, 200, []);
    const {data, error} = await q;
    if (error) return send(res, 500, {error: error.message});
    // 2026-12-12 (owner: "the cars which were listed through japan dealer stock
    // should also be visible as Japan cars ... on web"). Once the importer
    // promotes a car, the site serves it from site_listings — where nothing on
    // the row says where it came from. Without this, a promoted car would
    // disappear from /japan-cars the moment it was published. A listing is
    // marked as a Japan-desk import only when the desk's own row for that stock
    // number exists; no guessing, no vendor strings.
    let rows = data;
    if (entity === 'listings' && Array.isArray(data) && data.length) {
      try {
        const { data: dealerRows } = await db.from('japan_dealer_stock').select('stock_no').limit(5000);
        const importedStocks = new Set((dealerRows || [])
          .map(r => String(r?.stock_no || '').trim().toLowerCase())
          .filter(Boolean));
        if (importedStocks.size) {
          rows = data.map(row => (importedStocks.has(String(row?.stock_no || '').trim().toLowerCase())
            ? { ...row, imported: true }
            : row));
        }
      } catch { /* no dealer table yet — nothing is marked */ }
    }
    return send(res, 200, rows);
  }

  // ---- Everything below needs the "Edit the public website" permission.
  // requireUser() throws with a status on failure — it does NOT return {ok}.
  let auth;
  try {
    auth = injected.getUser ? await injected.getUser(req) : await requireUser(req);
  } catch (e) {
    return send(res, e.status || 401, {error: e.message || 'Unauthorized'});
  }
  try {
    await assertSiteWrite(auth.profile, injected);
  } catch (e) {
    return send(res, e.status || 403, {error: e.message || 'Not allowed'});
  }

  // Who/what performed this change, for the undo-capable history. The desks
  // pass ?via= so Topic Scout's one-click publishes read differently from a
  // person editing in the News desk. Unknown values fall back to the generic
  // desk label rather than being trusted verbatim.
  const VIA = {'topic-scout': 'topic-scout', 'seo-desk': 'seo-desk', 'news-desk': 'news-desk'};
  const via = VIA[String(req.query.via || '')] || 'website-desk';
  const label = row => row?.title || row?.name || [row?.make, row?.model].filter(Boolean).join(' ') || `${entity.slice(0, -1)} ${String(row?.id || '').slice(0, 8)}`;
  // One refusal message for every path that can set an article's picture: the
  // News desk, the SEO desk, Topic Scout's one-click publish and the AI agents.
  // Blank covers never reach here — they are auto-assigned below.
  const coverRefusal = (title, image) => {
    const problem = coverProblem(title, image);
    return problem
      ? `Not saved: ${problem}. Pick a photograph of the car this article is about, or a neutral scene (auction hall, port, documents) — a picture of a different vehicle is worse than no picture.`
      : null;
  };
  // "Every article needs its own picture" is a write rule now, not something
  // the owner has to catch in a screenshot: an explicitly chosen cover that
  // another article already wears is refused, naming that article. Blank
  // covers are exempt — they are auto-assigned from the least-worn scene
  // below, which is already unique whenever the pool has room.
  const coverAlreadyWorn = async (image, selfId) => {
    const scene = coverSceneOf(image);
    if (!scene) return null;
    const {data: rows, error} = await db.from('site_articles').select('id,title,image').limit(1000);
    if (error) return null;                 // never block a save on a read hiccup
    const clash = (rows || []).find(row => String(row?.id) !== String(selfId ?? '') && coverSceneOf(row?.image) === scene);
    return clash ? {id: clash.id, title: clash.title || 'another article'} : null;
  };
  const wornRefusal = clash =>
    `Not saved: “${clash.title}” already wears this picture. Every article needs its own photograph — pick a scene this page does not share, or leave the cover blank and we will assign the least-used one.`;

  if (req.method === 'POST') {
    const payload = clean(entity, req.body);
    // 2026-11-11 (owner screenshot: the news grid kept showing repeated cover
    // photos): an article saved without a cover used to reach the public site
    // as image=null, where every card then wore the SAME client-side fallback.
    // The fix lives at the write, for every desk that lands here (CRM News &
    // guides, Topic Scout, SEO desk alike): a blank cover means "pick one the
    // catalogue is not already wearing" — same scene-unique pool the agents
    // use. A deliberately chosen image is never overridden.
    if (entity === 'articles') {
      // No duplicate articles, drafts included: two pages on one subject split
      // their own ranking, and the owner has now reported this three times.
      const dupe = await findDuplicateArticle(db, payload);
      if (dupe) {
        return send(res, 409, {
          error: `Not saved: this is the same article as “${dupe.title}” — ${dupe.reason}. Edit that guide instead, or change this headline so it covers a genuinely different subject.`,
          duplicateOf: dupe
        });
      }
    }
    if (entity === 'articles') {
      const refusal = coverRefusal(payload.title, payload.image);
      if (refusal) return send(res, 422, { error: refusal, field: 'image' });
      if (String(payload.image || '').trim()) {
        const clash = await coverAlreadyWorn(payload.image);
        if (clash) return send(res, 409, { error: wornRefusal(clash), field: 'image', duplicateCoverOf: clash });
      }
    }
    if (entity === 'articles' && !String(payload.image || '').trim()) {
      payload.image = await pickUnusedCover(db, payload);
    }
    const {data, error} = await db.from(table).insert(payload).select().single();
    if (error) return send(res, 500, {error: error.message});
    await db.from('activities').insert({
      action: `Created website ${entity.slice(0, -1)}`,
      actor: auth.user.email, entity_type: 'site_' + entity, entity_id: data.id
    });
    await logAutomation(db, {
      actor: auth.user.email, source: via,
      action: entity === 'articles' ? (data.published ? 'article-publish' : 'article-create') : 'content-create',
      summary: entity === 'articles'
        ? (data.published ? `Published the article “${label(data)}” to the website` : `Created the unpublished draft “${label(data)}”`)
        : `Created website ${entity.slice(0, -1)} “${label(data)}”`,
      entityType: table, entityId: data.id, before: null, after: data, undoKind: 'delete-row'
    });
    return send(res, 200, data);
  }

  if (req.method === 'PATCH') {
    if (!req.body?.id) return send(res, 400, {error: 'Missing id'});
    // Snapshot the row BEFORE the change — this is what undo restores.
    const {data: beforeRow} = await db.from(table).select('*').eq('id', req.body.id).maybeSingle();
    const payload = {...clean(entity, req.body), updated_at: new Date().toISOString()};
    // Same rule as the create above: blanking an article's cover in the editor
    // means "give it a fresh unique one", never "fall back to the shared default".
    if (entity === 'articles' && ('title' in payload || payload.published === true)) {
      // Re-checked on publish as well as on rename: a draft written before this
      // guard existed must not become a second live page on the same subject.
      const dupe = await findDuplicateArticle(db, payload, { id: req.body.id });
      if (dupe) {
        return send(res, 409, {
          error: `Not saved: this is the same article as “${dupe.title}” — ${dupe.reason}. Nothing was changed.`,
          duplicateOf: dupe
        });
      }
    }
    // Same refusal on an edit — but only when the picture or the headline is
    // what changed: publishing an older article whose picture is already wrong
    // is not blocked here, the cover doctor fixes that set in one click.
    if (entity === 'articles' && ('image' in payload || 'title' in payload)) {
      const refusal = coverRefusal(payload.title ?? beforeRow?.title, payload.image ?? beforeRow?.image);
      if (refusal) return send(res, 422, { error: refusal, field: 'image' });
      // Only a cover that actually CHANGES is checked for reuse: re-saving an
      // older article must not be blocked by a duplicate this guard is here to
      // prevent, and the cover doctor repairs those one at a time.
      const next = String(payload.image ?? '').trim();
      if (next && next !== String(beforeRow?.image || '').trim()) {
        const clash = await coverAlreadyWorn(next, req.body.id);
        if (clash) return send(res, 409, { error: wornRefusal(clash), field: 'image', duplicateCoverOf: clash });
      }
    }
    if (entity === 'articles' && 'image' in payload && !String(payload.image || '').trim()) {
      payload.image = await pickUnusedCover(db, payload);
    }
    // Going live is the moment the uniqueness rule has to hold in public. A
    // draft written while the scene pool was full can be wearing a picture that
    // is already on a published guide; publishing it would put the same photo
    // on two live cards. Rather than block the publish, re-point the cover at a
    // scene nobody wears yet — same rule as a blank cover, and the response
    // carries the image so the desk shows the photograph it actually got.
    if (entity === 'articles' && payload.published === true) {
      const current = String(payload.image ?? beforeRow?.image ?? '').trim();
      const clash = current ? await coverAlreadyWorn(current, req.body.id) : null;
      if (clash) payload.image = await pickUnusedCover(db, {...beforeRow, ...payload});
    }
    const {data, error} = await db.from(table).update(payload).eq('id', req.body.id).select().single();
    if (error) return send(res, 500, {error: error.message});
    await db.from('activities').insert({
      action: `Updated website ${entity.slice(0, -1)}`,
      actor: auth.user.email, entity_type: 'site_' + entity, entity_id: data.id
    });
    const wasPublished = beforeRow?.published === true, isPublished = data.published === true;
    await logAutomation(db, {
      actor: auth.user.email, source: via,
      action: entity === 'articles' && wasPublished !== isPublished
        ? (isPublished ? 'article-publish' : 'article-unpublish')
        : 'content-update',
      summary: entity === 'articles' && wasPublished !== isPublished
        ? (isPublished ? `Published the article “${label(data)}” to the website` : `Unpublished the article “${label(data)}” from the website`)
        : `Updated website ${entity.slice(0, -1)} “${label(data)}”`,
      entityType: table, entityId: data.id, before: beforeRow || null, after: data,
      undoKind: beforeRow ? 'restore-row' : null
    });
    return send(res, 200, data);
  }

  if (req.method === 'DELETE') {
    const id = req.query.id;
    if (!id) return send(res, 400, {error: 'Missing id'});
    // Snapshot first: undo of a deletion re-inserts this exact row.
    const {data: beforeRow} = await db.from(table).select('*').eq('id', id).maybeSingle();
    const {error} = await db.from(table).delete().eq('id', id);
    if (error) return send(res, 500, {error: error.message});
    // Unlike api/crm.js, deletions ARE audited here.
    await db.from('activities').insert({
      action: `Deleted website ${entity.slice(0, -1)}`,
      actor: auth.user.email, entity_type: 'site_' + entity, entity_id: id
    });
    await logAutomation(db, {
      actor: auth.user.email, source: via, action: 'content-delete',
      summary: `Deleted website ${entity.slice(0, -1)} “${label(beforeRow || {id})}”`,
      entityType: table, entityId: id, before: beforeRow || null, after: null,
      undoKind: beforeRow ? 'restore-row' : null
    });
    return send(res, 200, {ok: true});
  }

  return send(res, 405, {error: 'Method not allowed'});
}
