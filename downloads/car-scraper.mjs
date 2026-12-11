#!/usr/bin/env node
// =============================================================================
//  AR7 TRADERS — CAR SCRAPER (complete, standalone, single file)
// =============================================================================
//
//  WHAT THIS FILE IS
//  -----------------
//  One runnable file. It contains the exact parsing engine that imports cars
//  onto ar7traders.com today (api/goonet-sync.js + scripts/goonet-core.mjs),
//  bundled together with a command-line runner that writes the results to a
//  JSON file and a CSV file instead of into Supabase.
//
//  You do not need npm, node_modules, a database or Vercel to run it. You need
//  Node 20 or newer (node --version) and an internet connection.
//
//  WHAT IT DOES, IN ORDER
//  ----------------------
//    1. Reads a listing page (a search/category URL you give it).
//    2. Extracts every car card on that page: stock number, make, model, year,
//       mileage, price, photographs, location, condition.
//    3. Opens each car's own detail page and merges in the full photograph
//       gallery and the full specification set.
//    4. Applies the QUALITY GATE — a car with too few photos, no price, no
//       year or no make is reported as skipped, with the reason, never
//       exported as if it were fine.
//    5. Filters by your price band and sorts (cheapest first by default).
//    6. Writes  ar7-car-export/cars-YYYY-MM-DD.json  and  .csv  and prints a
//       table of what it found.
//
//  Honesty rules baked into the engine (do not "fix" them):
//    • A value the page does not state is null. Nothing is invented — not a
//      model year, not a mileage, not a price.
//    • A price is kept in its source currency (JPY) and converted to USD for
//      display; the source number is never overwritten.
//    • Skips are reported with reasons, so a run that imports little says why.
//
//  QUICK START
//  -----------
//    node car-scraper.mjs                       # 1 page, ~20 cars, into ./ar7-car-export
//    node car-scraper.mjs --pages 5 --max-cars 80
//    node car-scraper.mjs --max-price 1500000 --min-photos 8 --out ./cheap-cars
//    node car-scraper.mjs --help                # every option
//
//  Offline / testing (no network, no rate limits):
//    node car-scraper.mjs --from-html saved-listing.html --dry-run
//
//  Point it at a DIFFERENT website: write an adapter file and pass it —
//    node car-scraper.mjs --adapter ./my-site-adapter.mjs --search "https://example.com/cars/used?page=1"
//  The adapter contract and a full worked example are in section 9 below.
//
//  OUTPUT — cars-YYYY-MM-DD.json
//  -----------------------------
//    {
//      "generated_at": "2026-11-25T09:12:44.001Z",
//      "adapter": "goo-net",
//      "search_url": "https://…",
//      "pages_read": 2,
//      "quality_gate": { "min_photos": 6, "min_year": 2000 },
//      "counts": { "parsed": 40, "exported": 33, "skipped_quality": 7, … },
//      "problems": [ "page 2: HTTP 403 (blocked, not transient)" ],
//      "skipped": [ { "stock_no": "…", "reasons": ["photos 3/6"] } ],
//      "cars": [ {
//        "stock_no": "988026062900208975002",
//        "make": "Nissan", "model": "Note",
//        "title": "ノート ｅ－パワー Ｘ …",
//        "year": 2018,
//        "km": "138000",
//        "fuel": "Petrol",
//        "body": "Hatchback",
//        "tr": "AT", "drv": "2WD", "st": "RHD", "eng": "1,200cc",
//        "seats": 5, "col": "White", "location": "Gifu",
//        "price_jpy": 348000,
//        "price_usd": 2366,
//        "price": "$2,366",
//        "image": "https://picture1.goo-net.com/…/00.jpg",
//        "images": ["…01.jpg", "…02.jpg"],
//        "photo_count": 12,
//        "url": "https://…/usedcars/NISSAN/NOTE/123…/",
//        "grade": "4",
//        "repair_history": "No",
//        "quality": { "pass": true, "score": 55, "reasons": [] }
//      } ]
//    }
//
//  OUTPUT — cars-YYYY-MM-DD.csv
//  ----------------------------
//    One row per car, ready for Excel or Google Sheets. Columns:
//    stock_no, make, model, title, year, mileage_km, fuel, body, transmission,
//    drive, steering, engine_cc, seats, colour, location, price_jpy, price_usd,
//    price_display, photo_count, cover_image, detail_url, gallery, grade,
//    repair_history, quality_score, quality_reasons, listed_at
//
//  ENVIRONMENT VARIABLES (all optional)
//  ------------------------------------
//    JINA_API_KEY        Free key from jina.ai. Makes the reader relay reliable
//                        when the source site refuses datacenter/cloud IPs
//                        (goo-net does; that is why the relay exists).
//    GOONET_RELAY_URL    Use your own reader-relay prefix instead of r.jina.ai.
//    GEMINI_API_KEY      Used only with --llm: when a site changes its markup
//                        and the parser finds zero cards, the model reads the
//                        page into the same record shape.
//    OPENAI_API_KEY      Alternative to GEMINI_API_KEY.
//    GEMINI_MODEL        Default "gemini-3.8-flash".
//    JPY_USD_RATE        Default 0.0068. Only affects the USD display price.
//    DEBUG=1             Print the full stack trace when something throws.
//
// =============================================================================
//  PORTING THIS SCRAPER TO ANOTHER WEBSITE
// =============================================================================
//
//  The crawler (paging, politeness, quality gate, dedupe, export) is generic.
//  Everything site-specific is behind ONE object called an adapter. So porting
//  is: write an adapter file, run with --adapter. You do not edit this file.
//
//  THE ADAPTER CONTRACT
//  --------------------
//  Save this as my-site-adapter.mjs next to car-scraper.mjs:
//
//    export default {
//      id: 'my-site',                       // shown in the output
//      label: 'My Site used cars',
//      listingUrl: 'https://example.com/cars/used?page=1',
//      fallbackUrl: null,                   // optional second search to rescue an empty first page
//
//      // page number → the URL of that listing page
//      pageUrl: (base, page) => base.replace(/page=\d+/, `page=${page}`),
//
//      // listing HTML → the card records: either an array, or {cars: [...]}
//      // (same field names as the output above)
//      parseListing: (html, url) => { … return {cars: [...]} },
//
//      // detail HTML → the same record, filled from the car's own page
//      parseDetail: (html, url) => ({ … }),
//
//      // card + detail → one record. The default shallow merge is fine when
//      // both parsers produce the same field names; override if you need to
//      // prefer one source per field.
//      merge: (card, detail) => ({...card, ...detail}),
//
//      // record → { pass, score, reasons[] }. Omit to accept everything.
//      quality: (car, {minPhotos, minYear}) => ({pass: true, score: null, reasons: [], photo_count: (car.images||[]).length}),
//
//      // record → absolute URL of the car's detail page
//      detailUrl: car => car.url,
//
//      // record → price in the source currency as an integer (for sorting)
//      priceJpy: car => Number(car.price_jpy) || null
//    };
//
//  STEP BY STEP
//  ------------
//  1. FIND THE LISTING PAGE. In a browser, search on the site, copy the URL of
//     the results page, and check that `page=2` (or `/page/2`) really returns
//     different cars. That URL is `listingUrl`, and the URL rule is `pageUrl`.
//
//  2. SAVE ONE LISTING PAGE LOCALLY. Ctrl-S → "HTML only", or
//     curl -s "https://example.com/cars/used?page=1" > listing.html
//     You will develop the parser against this file, offline, with
//     --from-html, so you never hammer the site while iterating.
//
//  3. CUT ONE CARD OUT OF THE HTML. Find where a single car starts and ends.
//     Usually each card is an <article>, <li> or <div class="…card…">, and the
//     card links to a detail page that contains an id.
//
//  4. WRITE parseListing. Regex (as this engine does) or any parser you like —
//     the adapter may use anything, including a real HTML parser you install
//     yourself. Return the SAME FIELD NAMES as the output above. Example:
//
//       const text = h => String(h).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
//       const num  = v => { const n = Number(String(v || '').replace(/[^0-9.]/g, '')); return n > 0 ? n : null; };
//
//       parseListing(html, url) {
//         const cards = [];
//         const seen = new Set();
//         // every link to a car detail page, in document order
//         for (const m of String(html).matchAll(/<a[^>]+href="(\/cars\/[^"]+\/\d+)"/g)) {
//           const href = new URL(m[1], url).toString();
//           if (seen.has(href)) continue;
//           seen.add(href);
//           // the card is the next ~1500 characters after its link
//           const block = String(html).slice(m.index, m.index + 1500);
//           const t = text(block);
//           cards.push({
//             stock_no: (href.match(/(\d+)$/) || [])[1] || href,   // the site's own id
//             url: href,
//             title: t.slice(0, 120),
//             make: (block.match(/data-make="([^"]+)"/) || [])[1] || null,
//             model: (block.match(/data-model="([^"]+)"/) || [])[1] || null,
//             year: num((t.match(/\b(19|20)\d{2}\b/) || [])[0]),
//             km: (t.match(/([\d.,]+)\s*km/i) || [])[1] || null,
//             price_jpy: num((t.match(/¥\s*([\d,]+)/) || [])[1]),  // keep the source currency
//             images: [...block.matchAll(/<img[^>]+src="([^"]+)"/g)]
//                       .map(i => new URL(i[1], url).toString()),
//             raw: t.slice(0, 300)          // keep a snippet for eyeballing
//           });
//         }
//         return {cars: cards};
//       }
//
//  5. TEST IT OFFLINE, over and over, until every card is right:
//       node car-scraper.mjs --adapter ./my-site-adapter.mjs --from-html listing.html --dry-run
//     If cards come out empty, print `html.length` first — a bot-gate page is a
//     few KB, a real listing is hundreds of KB.
//
//  6. WRITE parseDetail against one saved car page:
//       curl -s "<one detail url>" > detail.html
//       node car-scraper.mjs --adapter ./my-site-adapter.mjs --from-html listing.html --detail-html detail.html --dry-run
//     The detail page is where the full gallery and the spec table live. Map
//     the spec table rows into the same field names; put every photograph you
//     can see into `images`, cover first.
//
//  7. THEN go live, politely, one page at a time:
//       node car-scraper.mjs --adapter ./my-site-adapter.mjs --pages 1 --max-cars 10 --delay 2500
//     Raise --pages and --max-cars only once a small run is correct.
//
//  8. TUNE THE GATE for that site. --min-photos is a judgement about listing
//     quality, not a technical setting: goo-net cars usually carry 8+ photos, a
//     thin classifieds site may carry 3. Keep the gate on — it is what stops
//     the export filling with cars nobody can sell.
//
//  9. SCHEDULE IT once it is right. Any scheduler works because the file has no
//     dependencies:
//       cron:            0 5 * * *  cd /srv/ar7 && /usr/bin/node car-scraper.mjs --pages 3 --out /srv/export >> /var/log/ar7-cars.log 2>&1
//       GitHub Actions:  a workflow with `schedule:` that runs `node car-scraper.mjs`
//                        and uploads the export as an artifact.
//
//  RULES THAT KEEP A SCRAPER WORKING (learned the hard way on goo-net)
//  -------------------------------------------------------------------
//  • Read robots.txt before you crawl, and obey it. If it disallows the path,
//    stop — buy a feed or ask for permission instead. The machinery scraper in
//    this same toolkit implements a robots.txt reader you can copy.
//  • One request at a time, with a delay (default 1200 ms). Parallel requests
//    are what get an IP blocked, and a blocked IP has no retry that helps.
//  • Send an honest identity, or the site's own default browser-like UA only
//    where the site blocks everything else. Never rotate proxies to evade a
//    block you were given on purpose.
//  • Cache. Re-downloading detail pages you already have is pure waste; the
//    production importer keeps a bookmark and resumes, which is why it runs in
//    45-second slices instead of one long crawl.
//  • Images: export the URLs, do not re-host them unless the licence allows it.
//    Hotlinking someone else's photographs into a commercial listing is a
//    rights problem, not a technical one — read the source's terms.
//
//  HANDING THE EXPORT TO THE AR7 WEBSITE
//  -------------------------------------
//  The website's public car table is `site_listings` (Supabase). The production
//  importer maps a car record to it like this — same field names this file
//  writes, so an export can be loaded directly:
//      stock_no ← stock_no        make ← make          model ← model
//      year     ← year            km   ← km            fuel ← fuel
//      body     ← body            price ← price (the display string, e.g. "$2,366")
//      image    ← image           images ← images      grade ← grade
//      tr, drv, eng, seats, col, st, location ← same names
//      status   ← 'In Stock'      published ← true     updated_at ← now
//  Upsert on `stock_no` (that is the site's identity for a car), and only set
//  `published: true` for cars that passed the quality gate. `created_at` is
//  what the website's "Newest listed first" sort reads — do not overwrite it
//  on re-import, or cars jump back to the top of the inventory.
//
//  TROUBLESHOOTING
//  ---------------
//  "page fetched but no cars parsed"   → the markup changed, or you were served
//                                        a bot-gate page. Save it, inspect size,
//                                        then retry with --llm, then fix the
//                                        parser (it is deterministic; prefer it).
//  "HTTP 403 (blocked, not transient)" → the site refused this network. Add a
//                                        relay key (JINA_API_KEY) or run from a
//                                        residential connection. Do not hammer.
//  Everything skipped by the gate     → lower --min-photos, or accept that the
//                                        source's listings are thin.
//  Prices all null                    → the currency pattern in parseListing
//                                        does not match the site's format.
//  Photos missing on the card         → they live on the detail page; keep
//                                        detail fetching on (the default).
//
// =============================================================================


// scripts/deliverables/car-scraper.entry.mjs
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

// scripts/goonet-core.mjs
var UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
var EXCHANGE_HOST = "www.goo-net-exchange.com";
var EXCHANGE_BASE = "https://www.goo-net-exchange.com";
var EXCHANGE_PAGE_SIZE = 20;
var DEFAULT_SEARCH_URL = EXCHANGE_BASE + "/php/search/summary.php?b_to_b_price_min=1000000&b_to_b_price_max=3000000&search_type=price_search";
var FALLBACK_SEARCH_URL = EXCHANGE_BASE + "/php/search/summary.php?b_to_b_price_max=1000000&search_type=price_search";
var JINA_RELAY = "https://r.jina.ai/";
function relayBaseUrl() {
  const v = String(process.env.GOONET_RELAY_URL || "").trim();
  if (!v) return JINA_RELAY;
  return v.endsWith("/") ? v : v + "/";
}
function relayApiKey() {
  return String(process.env.JINA_API_KEY || process.env.GOONET_RELAY_KEY || "").trim();
}
var GATE_PAGE_BYTES = 64e3;
function manToYen(text) {
  const m = String(text || "").replace(/[,\s]/g, "").match(/(\d+(?:\.\d+)?)\s*万円/);
  if (!m) return null;
  return Math.round(parseFloat(m[1]) * 1e4);
}
function rawYen(text) {
  const s = fullWidthToHalf(String(text || "")).replace(/[、，,\s]/g, "");
  let m = s.match(/[¥￥](\d{6,9})/);
  if (m) {
    const n = Number(m[1]);
    if (n >= 1e5 && n <= 3e8) return n;
  }
  m = s.match(/(\d{6,9})円/);
  if (m) {
    const n = Number(m[1]);
    if (n >= 1e5 && n <= 3e8) return n;
  }
  return null;
}
function priceTextToYen(text) {
  const s = String(text || "");
  if (!s.trim()) return null;
  return manToYen(s) || rawYen(s);
}
function yenToUsd(yen, rate = 68e-4) {
  const n = Number(yen);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * rate);
}
function usdText(usd) {
  const n = Number(usd);
  if (!Number.isFinite(n) || n <= 0) return null;
  return "$" + n.toLocaleString("en-US");
}
function kmToNumber(text) {
  const s = String(text || "").replace(/[,\s]/g, "");
  const man = s.match(/(\d+(?:\.\d+)?)\s*万\s*km/);
  if (man) return String(Math.round(parseFloat(man[1]) * 1e4));
  const plain = s.match(/(\d+(?:\.\d+)?)\s*km/);
  if (plain) return String(Math.round(parseFloat(plain[1])));
  return null;
}
function fullWidthToHalf(s) {
  return String(s || "").replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 65248));
}
function seatsNumber(text) {
  const s = fullWidthToHalf(String(text || "")).replace(/[^\d]/g, "");
  const n = Number(s);
  return Number.isFinite(n) && n > 0 && n <= 20 ? n : null;
}
var BRAND_MAP = {
  "\u30C8\u30E8\u30BF": "Toyota",
  "\u65E5\u7523": "Nissan",
  "\u30DB\u30F3\u30C0": "Honda",
  "\u30DE\u30C4\u30C0": "Mazda",
  "\u30B9\u30BA\u30AD": "Suzuki",
  "\u30C0\u30A4\u30CF\u30C4": "Daihatsu",
  "\u4E09\u83F1": "Mitsubishi",
  "\u30B9\u30D0\u30EB": "Subaru",
  "\u30EC\u30AF\u30B5\u30B9": "Lexus",
  "\u3044\u3059\u309E": "Isuzu",
  "\u30E1\u30EB\u30BB\u30C7\u30B9\u30FB\u30D9\u30F3\u30C4": "Mercedes-Benz",
  "\u30D9\u30F3\u30C4": "Mercedes-Benz",
  "\uFF22\uFF2D\uFF37": "BMW",
  "BMW": "BMW",
  "\u30A2\u30A6\u30C7\u30A3": "Audi",
  "\u30D5\u30A9\u30EB\u30AF\u30B9\u30EF\u30FC\u30B2\u30F3": "Volkswagen",
  "\u30DD\u30EB\u30B7\u30A7": "Porsche",
  "\u30E9\u30F3\u30C9\u30ED\u30FC\u30D0\u30FC": "Land Rover",
  "\u30B8\u30E3\u30AC\u30FC": "Jaguar",
  "\u30DC\u30EB\u30DC": "Volvo",
  "\u30D7\u30B8\u30E7\u30FC": "Peugeot",
  "\u30B7\u30C8\u30ED\u30A8\u30F3": "Citroen",
  "\u30EB\u30CE\u30FC": "Renault",
  "\u30D5\u30A3\u30A2\u30C3\u30C8": "Fiat",
  "\u30A2\u30EB\u30D5\u30A1\u30ED\u30E1\u30AA": "Alfa Romeo",
  "\u30DE\u30BB\u30E9\u30C6\u30A3": "Maserati",
  "\u30D5\u30A7\u30E9\u30FC\u30EA": "Ferrari",
  "\u30E9\u30F3\u30DC\u30EB\u30AE\u30FC\u30CB": "Lamborghini",
  "\u30ED\u30FC\u30EB\u30B9\u30ED\u30A4\u30B9": "Rolls-Royce",
  "\u30D9\u30F3\u30C8\u30EC\u30FC": "Bentley",
  "\u30DF\u30CB": "MINI",
  "\u30D2\u30E5\u30F3\u30C0\u30A4": "Hyundai",
  "\u8D77\u4E9C": "Kia",
  "\u30DC\u30EB\u30DC": "Volvo",
  "\u30A2\u30D0\u30EB\u30C8": "Abarth",
  "\u30D7\u30B8\u30E7\u30FC": "Peugeot",
  "\u30B9\u30DE\u30FC\u30C8": "Smart",
  "\u30C0\u30C3\u30B8": "Dodge",
  "\u30B7\u30DC\u30EC\u30FC": "Chevrolet",
  "\u30AD\u30E3\u30C7\u30E9\u30C3\u30AF": "Cadillac",
  "\u30B8\u30FC\u30D7": "Jeep",
  "\u30C6\u30B9\u30E9": "Tesla",
  "\uFF22\uFF25\uFF2E\uFF34\uFF2C\uFF25\uFF39": "Bentley"
};
var MODEL_MAP = {
  "\u30A2\u30C6\u30F3\u30B6": ["Atenza", "Sedan"],
  "\u30DE\u30C4\u30C0\uFF16": ["Mazda6", "Sedan"],
  "\u30AB\u30ED\u30FC\u30E9\u30D5\u30A3\u30FC\u30EB\u30C0\u30FC": ["Corolla Fielder", "Wagon"],
  "\u30AB\u30ED\u30FC\u30E9\u30C4\u30FC\u30EA\u30F3\u30B0": ["Corolla Touring", "Wagon"],
  "\u30A2\u30EB\u30D5\u30A1\u30FC\u30C9": ["Alphard", "MPV"],
  "\u30F4\u30A7\u30EB\u30D5\u30A1\u30A4\u30A2": ["Vellfire", "MPV"],
  "\u30CE\u30A2": ["Noah", "MPV"],
  "\u30F4\u30A9\u30AF\u30B7\u30FC": ["Voxy", "MPV"],
  "\u30A8\u30B9\u30C6\u30A3\u30DE": ["Estima", "MPV"],
  "\u30B9\u30C6\u30C3\u30D7\u30EF\u30B4\u30F3": ["Stepwgn", "MPV"],
  "\u30BB\u30EC\u30CA": ["Serena", "MPV"],
  "\u30AA\u30C7\u30C3\u30BB\u30A4": ["Odyssey", "MPV"],
  "\u30E9\u30F3\u30C9\u30AF\u30EB\u30FC\u30B6\u30FC\u30D7\u30E9\u30C9": ["Land Cruiser Prado", "SUV"],
  "\u30E9\u30F3\u30C9\u30AF\u30EB\u30FC\u30B6\u30FC": ["Land Cruiser", "SUV"],
  "\u30D7\u30E9\u30C9": ["Land Cruiser Prado", "SUV"],
  "\u30CF\u30EA\u30A2\u30FC": ["Harrier", "SUV"],
  "\u30F4\u30A7\u30BC\u30EB": ["Vezel", "SUV"],
  "\uFF23\uFF38\uFF0D\uFF15": ["CX-5", "SUV"],
  "\uFF23\uFF38\uFF0D\uFF13\uFF10": ["CX-30", "SUV"],
  "\uFF23\uFF38\uFF0D\uFF18": ["CX-8", "SUV"],
  "\u30A8\u30AF\u30B9\u30C8\u30EC\u30A4\u30EB": ["X-Trail", "SUV"],
  "\uFF32\uFF21\uFF36\uFF14": ["RAV4", "SUV"],
  "\u30E4\u30EA\u30B9\u30AF\u30ED\u30B9": ["Yaris Cross", "SUV"],
  "\u30E9\u30A4\u30BA": ["Raize", "SUV"],
  "\u30ED\u30C3\u30AD\u30FC": ["Rocky", "SUV"],
  "\u30CF\u30B9\u30E9\u30FC": ["Hustler", "Kei"],
  "\uFF2E\uFF0D\uFF22\uFF2F\uFF38": ["N-BOX", "Kei"],
  "\uFF2E\uFF0D\uFF2F\uFF2E\uFF25": ["N-ONE", "Kei"],
  "\u30B9\u30DA\u30FC\u30B7\u30A2": ["Spacia", "Kei"],
  "\u30EF\u30B4\u30F3\uFF32": ["Wagon R", "Kei"],
  "\u30E0\u30FC\u30F4": ["Move", "Kei"],
  "\u30A2\u30EB\u30C8": ["Alto", "Kei"],
  "\u30D7\u30EA\u30A6\u30B9": ["Prius", "Sedan"],
  "\u30AB\u30ED\u30FC\u30E9": ["Corolla", "Sedan"],
  "\u30AB\u30ED\u30FC\u30E9\u30AF\u30ED\u30B9": ["Corolla Cross", "SUV"],
  "\u30B7\u30D3\u30C3\u30AF": ["Civic", "Sedan"],
  "\u30A2\u30B3\u30FC\u30C9": ["Accord", "Sedan"],
  "\u30AB\u30E0\u30EA": ["Camry", "Sedan"],
  "\u30DE\u30FC\u30AF\uFF38": ["Mark X", "Sedan"],
  "\u30AF\u30E9\u30A6\u30F3": ["Crown", "Sedan"],
  "\u30CE\u30FC\u30C8": ["Note", "Hatchback"],
  "\u30D5\u30A3\u30C3\u30C8": ["Fit", "Hatchback"],
  "\u30A2\u30AF\u30A2": ["Aqua", "Hatchback"],
  "\u30E4\u30EA\u30B9": ["Yaris", "Hatchback"],
  "\u30B9\u30A4\u30D5\u30C8": ["Swift", "Hatchback"],
  "\u30C7\u30DF\u30AA": ["Demio", "Hatchback"],
  "\u30DE\u30FC\u30C1": ["March", "Hatchback"],
  "\u30ED\u30FC\u30C9\u30B9\u30BF\u30FC": ["Roadster", "Coupe"],
  "\uFF27\uFF34\uFF0D\uFF32": ["GT-R", "Coupe"],
  "\uFF3A\uFF14": ["Z4", "Coupe"],
  "\u30DC\u30AF\u30B9\u30BF\u30FC": ["Boxster", "Coupe"],
  "\uFF11\u30B7\u30EA\u30FC\u30BA": ["1 Series", "Hatchback"],
  "\uFF13\u30B7\u30EA\u30FC\u30BA": ["3 Series", "Sedan"],
  "\uFF15\u30B7\u30EA\u30FC\u30BA": ["5 Series", "Sedan"],
  "\uFF23\u30AF\u30E9\u30B9": ["C-Class", "Sedan"],
  "\uFF25\u30AF\u30E9\u30B9": ["E-Class", "Sedan"],
  "\uFF33\u30AF\u30E9\u30B9": ["S-Class", "Sedan"],
  "\uFF21\u30AF\u30E9\u30B9": ["A-Class", "Hatchback"],
  "\uFF27\uFF2C\uFF23": ["GLC", "SUV"],
  "\uFF27\uFF2C\uFF25": ["GLE", "SUV"],
  "\uFF38\uFF13": ["X3", "SUV"],
  "\uFF38\uFF15": ["X5", "SUV"],
  "\uFF31\uFF15": ["Q5", "SUV"],
  "\uFF31\uFF17": ["Q7", "SUV"],
  "\u30EC\u30F4\u30A9\u30FC\u30B0": ["Levorg", "Wagon"],
  "\u30A4\u30F3\u30D7\u30EC\u30C3\u30B5": ["Impreza", "Sedan"],
  "\u30D5\u30A9\u30EC\u30B9\u30BF\u30FC": ["Forester", "SUV"],
  "\u30A2\u30A6\u30C8\u30E9\u30F3\u30C0\u30FC": ["Outlander", "SUV"],
  "\u30A8\u30AF\u30EA\u30D7\u30B9\u30AF\u30ED\u30B9": ["Eclipse Cross", "SUV"],
  "\u30C7\u30EA\u30AB": ["Delica", "MPV"],
  "\u30BD\u30EA\u30AA": ["Solio", "MPV"],
  "\u30D5\u30EA\u30FC\u30C9": ["Freed", "MPV"],
  "\u30B7\u30A8\u30F3\u30BF": ["Sienta", "MPV"],
  "\u30B8\u30E3\u30B9\u30C6\u30A3": ["Justy", "Kei"],
  "\u30BF\u30F3\u30C8": ["Tanto", "Kei"],
  "\uFF45\uFF0D\uFF2B": ["eK", "Kei"],
  "\u30C7\u30A4\u30BA": ["Dayz", "Kei"],
  "\u30EB\u30FC\u30AF\u30B9": ["Roox", "Kei"],
  "\u30B5\u30AF\u30E9": ["Sakura", "Kei"],
  "\u30EA\u30FC\u30D5": ["Leaf", "Hatchback"],
  "\uFF2D\uFF27\uFF14": ["MG4", "Hatchback"],
  "\u30B8\u30E0\u30CB\u30FC": ["Jimny", "Kei"],
  "\uFF23\uFF38\uFF0D\uFF13": ["CX-3", "SUV"],
  "\uFF38\uFF23\uFF14\uFF10": ["XC40", "SUV"],
  "\uFF38\uFF23\uFF16\uFF10": ["XC60", "SUV"],
  "\uFF38\uFF23\uFF19\uFF10": ["XC90", "SUV"],
  "\u30B4\u30EB\u30D5": ["Golf", "Hatchback"],
  "\u30DD\u30ED": ["Polo", "Hatchback"],
  "\u30D1\u30B5\u30FC\u30C8": ["Passat", "Sedan"],
  "\u30C6\u30A3\u30B0\u30A2\u30F3": ["Tiguan", "SUV"],
  "\uFF21\uFF11": ["A1", "Hatchback"],
  "\uFF21\uFF13": ["A3", "Hatchback"],
  "\uFF21\uFF14": ["A4", "Sedan"],
  "\uFF21\uFF16": ["A6", "Sedan"],
  "\u30DF\u30E9": ["Mira", "Kei"],
  "\u30B3\u30DA\u30F3": ["Copen", "Coupe"]
};
var MODEL_BRAND = {
  // Toyota
  "\u30A2\u30EB\u30D5\u30A1\u30FC\u30C9": "Toyota",
  "\u30F4\u30A7\u30EB\u30D5\u30A1\u30A4\u30A2": "Toyota",
  "\u30CE\u30A2": "Toyota",
  "\u30F4\u30A9\u30AF\u30B7\u30FC": "Toyota",
  "\u30A8\u30B9\u30C6\u30A3\u30DE": "Toyota",
  "\u30E9\u30F3\u30C9\u30AF\u30EB\u30FC\u30B6\u30FC\u30D7\u30E9\u30C9": "Toyota",
  "\u30E9\u30F3\u30C9\u30AF\u30EB\u30FC\u30B6\u30FC": "Toyota",
  "\u30D7\u30E9\u30C9": "Toyota",
  "\u30CF\u30EA\u30A2\u30FC": "Toyota",
  "\uFF32\uFF21\uFF36\uFF14": "Toyota",
  "\u30E4\u30EA\u30B9\u30AF\u30ED\u30B9": "Toyota",
  "\u30E9\u30A4\u30BA": "Toyota",
  "\u30B7\u30A8\u30F3\u30BF": "Toyota",
  "\u30AB\u30ED\u30FC\u30E9\u30D5\u30A3\u30FC\u30EB\u30C0\u30FC": "Toyota",
  "\u30AB\u30ED\u30FC\u30E9\u30C4\u30FC\u30EA\u30F3\u30B0": "Toyota",
  "\u30AB\u30ED\u30FC\u30E9\u30AF\u30ED\u30B9": "Toyota",
  "\u30AB\u30ED\u30FC\u30E9": "Toyota",
  "\u30D7\u30EA\u30A6\u30B9": "Toyota",
  "\u30AB\u30E0\u30EA": "Toyota",
  "\u30DE\u30FC\u30AF\uFF38": "Toyota",
  "\u30AF\u30E9\u30A6\u30F3": "Toyota",
  "\u30A2\u30AF\u30A2": "Toyota",
  "\u30E4\u30EA\u30B9": "Toyota",
  // Nissan
  "\u30BB\u30EC\u30CA": "Nissan",
  "\u30A8\u30AF\u30B9\u30C8\u30EC\u30A4\u30EB": "Nissan",
  "\u30CE\u30FC\u30C8": "Nissan",
  "\u30C7\u30A4\u30BA": "Nissan",
  "\u30EB\u30FC\u30AF\u30B9": "Nissan",
  "\u30B5\u30AF\u30E9": "Nissan",
  "\u30EA\u30FC\u30D5": "Nissan",
  "\u30DE\u30FC\u30C1": "Nissan",
  "\u30B9\u30AB\u30A4\u30E9\u30A4\u30F3": "Nissan",
  "\uFF27\uFF34\uFF0D\uFF32": "Nissan",
  // Honda
  "\uFF2E\uFF0D\uFF22\uFF2F\uFF38": "Honda",
  "\uFF2E\uFF0D\uFF2F\uFF2E\uFF25": "Honda",
  "\u30D5\u30A3\u30C3\u30C8": "Honda",
  "\u30D5\u30EA\u30FC\u30C9": "Honda",
  "\u30F4\u30A7\u30BC\u30EB": "Honda",
  "\u30B9\u30C6\u30C3\u30D7\u30EF\u30B4\u30F3": "Honda",
  "\u30B7\u30D3\u30C3\u30AF": "Honda",
  "\u30A2\u30B3\u30FC\u30C9": "Honda",
  "\u30AA\u30C7\u30C3\u30BB\u30A4": "Honda",
  // Mazda
  "\u30A2\u30C6\u30F3\u30B6": "Mazda",
  "\u30DE\u30C4\u30C0\uFF16": "Mazda",
  "\uFF23\uFF38\uFF0D\uFF13\uFF10": "Mazda",
  "\uFF23\uFF38\uFF0D\uFF15": "Mazda",
  "\uFF23\uFF38\uFF0D\uFF18": "Mazda",
  "\uFF23\uFF38\uFF0D\uFF13": "Mazda",
  "\u30C7\u30DF\u30AA": "Mazda",
  "\u30ED\u30FC\u30C9\u30B9\u30BF\u30FC": "Mazda",
  // Suzuki
  "\u30B9\u30DA\u30FC\u30B7\u30A2": "Suzuki",
  "\u30EF\u30B4\u30F3\uFF32": "Suzuki",
  "\u30B9\u30A4\u30D5\u30C8": "Suzuki",
  "\u30BD\u30EA\u30AA": "Suzuki",
  "\u30CF\u30B9\u30E9\u30FC": "Suzuki",
  "\u30B8\u30E0\u30CB\u30FC": "Suzuki",
  "\u30A2\u30EB\u30C8": "Suzuki",
  // Daihatsu
  "\u30BF\u30F3\u30C8": "Daihatsu",
  "\u30E0\u30FC\u30F4": "Daihatsu",
  "\u30DF\u30E9": "Daihatsu",
  "\u30B3\u30DA\u30F3": "Daihatsu",
  "\u30ED\u30C3\u30AD\u30FC": "Daihatsu",
  // Subaru
  "\u30EC\u30F4\u30A9\u30FC\u30B0": "Subaru",
  "\u30A4\u30F3\u30D7\u30EC\u30C3\u30B5": "Subaru",
  "\u30D5\u30A9\u30EC\u30B9\u30BF\u30FC": "Subaru",
  "\u30B8\u30E3\u30B9\u30C6\u30A3": "Subaru",
  // Mitsubishi
  "\u30A2\u30A6\u30C8\u30E9\u30F3\u30C0\u30FC": "Mitsubishi",
  "\u30A8\u30AF\u30EA\u30D7\u30B9\u30AF\u30ED\u30B9": "Mitsubishi",
  "\u30C7\u30EA\u30AB": "Mitsubishi",
  // Europe
  "\uFF11\u30B7\u30EA\u30FC\u30BA": "BMW",
  "\uFF13\u30B7\u30EA\u30FC\u30BA": "BMW",
  "\uFF15\u30B7\u30EA\u30FC\u30BA": "BMW",
  "\uFF38\uFF13": "BMW",
  "\uFF38\uFF15": "BMW",
  "\uFF3A\uFF14": "BMW",
  "\uFF23\u30AF\u30E9\u30B9": "Mercedes-Benz",
  "\uFF25\u30AF\u30E9\u30B9": "Mercedes-Benz",
  "\uFF33\u30AF\u30E9\u30B9": "Mercedes-Benz",
  "\uFF21\u30AF\u30E9\u30B9": "Mercedes-Benz",
  "\uFF27\uFF2C\uFF23": "Mercedes-Benz",
  "\uFF27\uFF2C\uFF25": "Mercedes-Benz",
  "\uFF21\uFF11": "Audi",
  "\uFF21\uFF13": "Audi",
  "\uFF21\uFF14": "Audi",
  "\uFF21\uFF16": "Audi",
  "\uFF31\uFF15": "Audi",
  "\uFF31\uFF17": "Audi",
  "\u30B4\u30EB\u30D5": "Volkswagen",
  "\u30DD\u30ED": "Volkswagen",
  "\u30D1\u30B5\u30FC\u30C8": "Volkswagen",
  "\u30C6\u30A3\u30B0\u30A2\u30F3": "Volkswagen",
  "\uFF38\uFF23\uFF14\uFF10": "Volvo",
  "\uFF38\uFF23\uFF16\uFF10": "Volvo",
  "\uFF38\uFF23\uFF19\uFF10": "Volvo",
  "\u30DC\u30AF\u30B9\u30BF\u30FC": "Porsche"
};
function makeFromModel(text) {
  const s = String(text || "");
  let best = null;
  for (const [jp, brand] of Object.entries(MODEL_BRAND)) {
    if (s.includes(jp) && (!best || jp.length > best.jp.length)) best = { jp, brand };
  }
  return best ? best.brand : null;
}
var BODY_MAP = {
  "\u30BB\u30C0\u30F3": "Sedan",
  "\u30CF\u30FC\u30C9\u30C8\u30C3\u30D7": "Sedan",
  "\u30AF\u30FC\u30DA": "Coupe",
  "\u30AA\u30FC\u30D7\u30F3": "Convertible",
  "\u30EF\u30B4\u30F3": "Wagon",
  "\u30DF\u30CB\u30D0\u30F3": "MPV",
  "\u30EF\u30F3\u30DC\u30C3\u30AF\u30B9": "Van",
  "\uFF33\uFF35\uFF36": "SUV",
  "\u30AF\u30ED\u30B9\u30AB\u30F3\u30C8\u30EA\u30FC": "SUV",
  "\u30D4\u30C3\u30AF\u30A2\u30C3\u30D7": "Pickup",
  "\u30CF\u30C3\u30C1\u30D0\u30C3\u30AF": "Hatchback",
  "\u8EFD": "Kei",
  "\u30C8\u30E9\u30C3\u30AF": "Truck",
  "\u30D0\u30B9": "Bus",
  "\u30B9\u30C6\u30FC\u30B7\u30E7\u30F3\u30EF\u30B4\u30F3": "Wagon"
};
var FUEL_MAP = {
  "\u30CF\u30A4\u30D6\u30EA\u30C3\u30C9": "Hybrid",
  "\u30AC\u30BD\u30EA\u30F3": "Petrol",
  "\u30C7\u30A3\u30FC\u30BC\u30EB": "Diesel",
  "\u96FB\u6C17": "Electric",
  "\uFF25\uFF36": "Electric",
  "\uFF30\uFF28\uFF36": "Plug-in Hybrid",
  "\u30D7\u30E9\u30B0\u30A4\u30F3\u30CF\u30A4\u30D6\u30EA\u30C3\u30C9": "Plug-in Hybrid",
  "\uFF2C\uFF30\uFF27": "LPG",
  "\u305D\u306E\u4ED6": "Other"
};
var PREFECTURES = [
  "\u5317\u6D77\u9053",
  "\u9752\u68EE\u770C",
  "\u5CA9\u624B\u770C",
  "\u5BAE\u57CE\u770C",
  "\u79CB\u7530\u770C",
  "\u5C71\u5F62\u770C",
  "\u798F\u5CF6\u770C",
  "\u8328\u57CE\u770C",
  "\u6803\u6728\u770C",
  "\u7FA4\u99AC\u770C",
  "\u57FC\u7389\u770C",
  "\u5343\u8449\u770C",
  "\u6771\u4EAC\u90FD",
  "\u795E\u5948\u5DDD\u770C",
  "\u65B0\u6F5F\u770C",
  "\u5BCC\u5C71\u770C",
  "\u77F3\u5DDD\u770C",
  "\u798F\u4E95\u770C",
  "\u5C71\u68A8\u770C",
  "\u9577\u91CE\u770C",
  "\u5C90\u961C\u770C",
  "\u9759\u5CA1\u770C",
  "\u611B\u77E5\u770C",
  "\u4E09\u91CD\u770C",
  "\u6ECB\u8CC0\u770C",
  "\u4EAC\u90FD\u5E9C",
  "\u5927\u962A\u5E9C",
  "\u5175\u5EAB\u770C",
  "\u5948\u826F\u770C",
  "\u548C\u6B4C\u5C71\u770C",
  "\u9CE5\u53D6\u770C",
  "\u5CF6\u6839\u770C",
  "\u5CA1\u5C71\u770C",
  "\u5E83\u5CF6\u770C",
  "\u5C71\u53E3\u770C",
  "\u5FB3\u5CF6\u770C",
  "\u9999\u5DDD\u770C",
  "\u611B\u5A9B\u770C",
  "\u9AD8\u77E5\u770C",
  "\u798F\u5CA1\u770C",
  "\u4F50\u8CC0\u770C",
  "\u9577\u5D0E\u770C",
  "\u718A\u672C\u770C",
  "\u5927\u5206\u770C",
  "\u5BAE\u5D0E\u770C",
  "\u9E7F\u5150\u5CF6\u770C",
  "\u6C96\u7E04\u770C"
];
var EN_BRAND_MAP = {
  "Toyota": "Toyota",
  "Nissan": "Nissan",
  "Honda": "Honda",
  "Mazda": "Mazda",
  "Suzuki": "Suzuki",
  "Daihatsu": "Daihatsu",
  "Mitsubishi": "Mitsubishi",
  "Subaru": "Subaru",
  "Lexus": "Lexus",
  "Isuzu": "Isuzu",
  "Mercedes-Benz": "Mercedes-Benz",
  "Mercedes": "Mercedes-Benz",
  "BMW": "BMW",
  "Audi": "Audi",
  "Volkswagen": "Volkswagen",
  "VW": "Volkswagen",
  "Porsche": "Porsche",
  "Land Rover": "Land Rover",
  "Jaguar": "Jaguar",
  "Volvo": "Volvo",
  "Peugeot": "Peugeot",
  "Citroen": "Citroen",
  "Renault": "Renault",
  "Fiat": "Fiat",
  "Alfa Romeo": "Alfa Romeo",
  "Maserati": "Maserati",
  "Ferrari": "Ferrari",
  "Lamborghini": "Lamborghini",
  "Rolls-Royce": "Rolls-Royce",
  "Bentley": "Bentley",
  "MINI": "MINI",
  "Hyundai": "Hyundai",
  "Kia": "Kia",
  "Abarth": "Abarth",
  "Smart": "Smart",
  "Dodge": "Dodge",
  "Chevrolet": "Chevrolet",
  "Cadillac": "Cadillac",
  "Jeep": "Jeep",
  "Tesla": "Tesla"
};
function escapeRe(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function detectMake(text) {
  const s = String(text || "");
  for (const [jp, en] of Object.entries(BRAND_MAP)) {
    if (s.includes(jp)) return en;
  }
  let best = null;
  for (const [en, canon] of Object.entries(EN_BRAND_MAP)) {
    const re = new RegExp("(?<![A-Za-z])" + escapeRe(en) + "(?![A-Za-z])", "i");
    if (re.test(s) && (!best || en.length > best.en.length)) best = { en, canon };
  }
  return best ? best.canon : null;
}
function detectPrefecture(text) {
  const s = String(text || "");
  for (const p of PREFECTURES) if (s.includes(p)) return p;
  return null;
}
function detectBody(text) {
  const s = String(text || "");
  for (const [jp, en] of Object.entries(BODY_MAP)) if (s.includes(jp)) return en;
  return null;
}
function detectFuel(text) {
  const s = String(text || "");
  for (const [jp, en] of Object.entries(FUEL_MAP)) if (s.includes(jp)) return en;
  return null;
}
var EN_BODY_HINTS = {
  "jimny nomade": "SUV",
  "jimny sierra": "SUV",
  "roomy": "MPV",
  "thor": "MPV",
  "tank": "MPV",
  "esquire": "MPV",
  "granace": "MPV",
  "passo": "Hatchback",
  "vitz": "Hatchback",
  "boon": "Hatchback",
  "mazda2": "Hatchback",
  "mazda3": "Hatchback",
  "c-hr": "SUV",
  "juke": "SUV",
  "kicks": "SUV",
  "cr-v": "SUV",
  "xbee": "SUV",
  "ignis": "SUV",
  "crown crossover": "SUV",
  "crown sport": "SUV",
  "zr-v": "SUV",
  "wr-v": "SUV",
  "yaris cross": "SUV",
  "hiace": "Van",
  "regiusace": "Van",
  "probox": "Van",
  "succeed": "Van",
  "caravan": "Van",
  "nv200": "Van",
  "hilux": "Pickup",
  "triton": "Pickup",
  "dyna": "Truck",
  "canter": "Truck",
  "elf": "Truck",
  "atlas": "Truck",
  "carry": "Kei",
  "hijet": "Kei",
  "every": "Kei",
  "n-van": "Kei",
  "acty": "Kei",
  "sambar": "Kei",
  "taft": "Kei",
  "wake": "Kei",
  "canbus": "Kei",
  "n-wgn": "Kei",
  "pleo": "Kei",
  "lapin": "Kei",
  "mira e:s": "Kei",
  "ekwagon": "Kei",
  "ek wagon": "Kei",
  "ek cross": "Kei",
  "cast": "Kei",
  // Premium/export additions (2026-11-05, with the on-demand keyword search).
  // Lexus two-letter names are make-qualified: a bare word-bounded 'is' or
  // 'rx' would hit ordinary words and Mazda's RX-8. Titles carry the make
  // ("LEXUS RX RX350 F SPORT"), so the qualified key always lands.
  "lexus rx": "SUV",
  "lexus nx": "SUV",
  "lexus gx": "SUV",
  "lexus lx": "SUV",
  "lexus ux": "SUV",
  "lexus ls": "Sedan",
  "lexus is": "Sedan",
  "lexus es": "Sedan",
  "lexus gs": "Sedan",
  "lexus lc": "Coupe",
  "lexus rc": "Coupe",
  "lexus ct": "Hatchback",
  "lexus lm": "MPV",
  "land cruiser": "SUV",
  "hilux surf": "SUV",
  "fj cruiser": "SUV",
  "x-trail": "SUV",
  "outlander": "SUV",
  "forester": "SUV",
  "outback": "SUV",
  "escudo": "SUV",
  "odyssey": "MPV",
  "fairlady": "Coupe",
  "gt-r": "Coupe",
  "supra": "Coupe",
  "skyline": "Sedan"
};
var BODY_WORDS = [
  ["convertible", "Convertible"],
  ["cabriolet", "Convertible"],
  ["spider", "Convertible"],
  ["roadster", "Coupe"],
  ["coupe", "Coupe"],
  ["wagon", "Wagon"],
  ["touring", "Wagon"],
  ["truck", "Truck"],
  ["dump", "Truck"],
  ["bus", "Bus"],
  ["van", "Van"],
  ["hatchback", "Hatchback"],
  ["sedan", "Sedan"],
  ["suv", "SUV"]
];
function bodyForModel(text) {
  const s = String(text || "");
  let best = null;
  for (const [jp, [, body]] of Object.entries(MODEL_MAP)) {
    if (s.includes(jp) && (!best || jp.length > best.jp.length)) best = { jp, body };
  }
  if (best) return best.body;
  const flat = s.toLowerCase().replace(/[\u3000]/g, " ").replace(/\s+/g, " ");
  const wordHit = (name) => new RegExp("(?:^|[^a-z0-9])" + name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?:$|[^a-z0-9])").test(flat);
  for (const [en, body] of Object.entries(MODEL_MAP).map(([, [en2, body2]]) => [en2.toLowerCase(), body2]).concat(Object.entries(EN_BODY_HINTS)).sort((a, b) => b[0].length - a[0].length)) {
    if (wordHit(en)) return body;
  }
  for (const [word, body] of BODY_WORDS) {
    if (wordHit(word)) return body;
  }
  return null;
}
function detectModel(title, make) {
  const s = String(title || "");
  const flat = s.replace(/\u3000/g, " ").replace(/[（(].*?[)）]/g, "");
  let best = null;
  for (const [jp, [en]] of Object.entries(MODEL_MAP)) {
    if (flat.includes(jp) && (!best || jp.length > best.jp.length)) best = { jp, en };
  }
  if (best) return best.en;
  const tokens = flat.split(/\s+/).filter(Boolean);
  const keep = tokens.slice(0, 2).join(" ").trim().slice(0, 40);
  return keep || (make || "Car");
}
function extendGallery(images, max = 40) {
  const clean = [...new Set((images || []).filter(Boolean))].filter((u) => /^https?:\/\//.test(u) && !u.includes("/shop/") && !/\/[PS]\//.test(u));
  if (clean.length < 2) return clean;
  const bySuffix = /* @__PURE__ */ new Map();
  for (const u of clean) {
    const m = u.match(/(\d{2,3})\.(?:jpg|jpeg|png)$/);
    if (m) bySuffix.set(Number(m[1]), u);
  }
  const nums = [...bySuffix.keys()].sort((a, b) => a - b);
  if (!nums.length) return clean;
  const last = nums[nums.length - 1];
  if (last > max) return clean;
  const present = nums.length;
  const span = last - (nums[0] || 1) + 1;
  if (span > 1 && present / span < 0.6) return clean;
  const out = [];
  for (let i = nums[0]; i <= last; i++) {
    const u = bySuffix.get(i);
    if (u) out.push(u);
  }
  return out;
}
function formatEngine(text) {
  const raw = String(text || "").trim();
  if (!raw) return null;
  const n = raw.replace(/cc|ＣＣ/i, "").trim();
  if (!n) return null;
  return n.replace(/(\d)(?=(\d{3})+$)/g, "$1,") + "cc";
}
function extractStockFromUrl(url) {
  const s = String(url || "");
  const ex = s.match(/\/usedcars\/[A-Z0-9_-]+\/[A-Z0-9_-]+\/(\d{12,})\/?/i);
  if (ex) return ex[1];
  const m = s.match(/([A-Za-z0-9]+)\.html/);
  return m ? m[1] : null;
}
function detailUrlFor(stock) {
  if (!stock) return null;
  return `https://www.goo-net.com/usedcar/spread/goo/15/${stock}.html`;
}
var CHARSET_LABEL_FIXES = /* @__PURE__ */ new Map([
  ["cp932", "shift_jis"],
  ["windows932", "shift_jis"],
  ["windows-932", "shift_jis"],
  ["sjis", "shift_jis"],
  ["eucjp", "euc-jp"],
  ["euc_jp", "euc-jp"],
  ["x-euc", "euc-jp"],
  ["utf8", "utf-8"],
  ["utf-8n", "utf-8"]
]);
function asciiPeek(bytes, max) {
  const end = Math.min(bytes.length, max);
  let out = "";
  for (let i = 0; i < end; i++) out += String.fromCharCode(bytes[i]);
  return out;
}
function normalizeCharsetLabel(label) {
  const raw = String(label || "").trim().replace(/^["']|["']$/g, "").toLowerCase();
  if (!raw) return null;
  return CHARSET_LABEL_FIXES.get(raw) || raw;
}
function supportedCharset(label) {
  const norm = normalizeCharsetLabel(label);
  if (!norm) return null;
  try {
    new TextDecoder(norm);
    return norm;
  } catch {
    return null;
  }
}
function bomCharset(bytes) {
  if (bytes.length >= 3 && bytes[0] === 239 && bytes[1] === 187 && bytes[2] === 191) return "utf-8";
  if (bytes.length >= 2 && bytes[0] === 255 && bytes[1] === 254) return "utf-16le";
  if (bytes.length >= 2 && bytes[0] === 254 && bytes[1] === 255) return "utf-16be";
  return null;
}
function charsetFromContentType(contentType) {
  const m = String(contentType || "").match(/charset\s*=\s*("?)([^;"'\s]+)\1/i);
  return m ? m[2] : null;
}
var META_SCAN_BYTES = 4096;
function charsetFromMeta(bytes) {
  if (!bytes || !bytes.length) return null;
  const head = asciiPeek(bytes, META_SCAN_BYTES);
  const declared = head.match(/<meta[^>]+charset\s*=\s*["']?\s*([A-Za-z0-9_:.+-]+)/i);
  if (declared) return declared[1];
  const equiv = head.match(/<meta[^>]*http-equiv\s*=\s*["']?content-type["']?[^>]*content\s*=\s*["'][^"']*charset\s*=\s*([A-Za-z0-9_:.+-]+)/i);
  return equiv ? equiv[1] : null;
}
function isUtf8Bytes(bytes) {
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}
function replacementCount(bytes, charset) {
  const text = new TextDecoder(charset, { fatal: false }).decode(bytes);
  let n = 0;
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 65533) n++;
  return n;
}
function sniffCharset(bytes) {
  if (!bytes || !bytes.length) return "utf-8";
  if (isUtf8Bytes(bytes)) return "utf-8";
  let sjisRange = 0;
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if (b >= 129 && b <= 159) sjisRange++;
  }
  let eucErrors = 0, sjisErrors = 0;
  try {
    eucErrors = replacementCount(bytes, "euc-jp");
  } catch {
    eucErrors = Infinity;
  }
  try {
    sjisErrors = replacementCount(bytes, "shift_jis");
  } catch {
    sjisErrors = Infinity;
  }
  if (eucErrors !== sjisErrors) return eucErrors < sjisErrors ? "euc-jp" : "shift_jis";
  return sjisRange > 0 ? "shift_jis" : "euc-jp";
}
function decodeHtmlBytes(bytes, { contentType = "", maxBytes = 0 } = {}) {
  const raw = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  const truncated = maxBytes > 0 && raw.length > maxBytes;
  const body = truncated ? raw.subarray(0, maxBytes) : raw;
  const decode = (charset, charsetSource) => {
    const text = new TextDecoder(charset, { fatal: false }).decode(body);
    let replacements = 0;
    for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 65533) replacements++;
    return {
      text,
      charset,
      charsetSource,
      replacements,
      byteLength: raw.length,
      encodedByteLength: body.length,
      truncated
    };
  };
  const bom = bomCharset(body);
  if (bom) {
    const supported = supportedCharset(bom);
    if (supported) return decode(supported, "bom");
  }
  for (const [label, source] of [[charsetFromContentType(contentType), "content-type"], [charsetFromMeta(body), "meta"]]) {
    const supported = supportedCharset(label);
    if (supported) return decode(supported, source);
  }
  const sniffed = supportedCharset(sniffCharset(body)) || "utf-8";
  return decode(sniffed, isUtf8Bytes(body) ? "sniff-utf8" : "sniff");
}
var GOONET_HOST = "www.goo-net.com";
var GOONET_HOME = "https://www.goo-net.com/";
var DEFAULT_COOKIE = "goo_session=active; cookie_consent=1";
var BOT_GATE_MARKERS = [
  "\u30DA\u30FC\u30B8\u304C\u898B\u3064\u304B\u308A\u307E\u305B\u3093",
  "\u30A2\u30AF\u30BB\u30B9\u304C\u96C6\u4E2D",
  "\u30BB\u30AD\u30E5\u30EA\u30C6\u30A3",
  "\u4E00\u6642\u7684\u306B",
  "\u30E1\u30F3\u30C6\u30CA\u30F3\u30B9",
  "\u304A\u63A2\u3057\u306E\u30DA\u30FC\u30B8",
  "reCAPTCHA",
  "captcha"
];
var THIN_PAGE_MARKERS = ["cookie", "Cookie", "utilized", "verify"];
var STUB_MARKERS = [...BOT_GATE_MARKERS, ...THIN_PAGE_MARKERS];
var cookieJar = "";
var warmedUp = false;
function isGoonetUrl(url) {
  try {
    return new URL(String(url)).hostname === GOONET_HOST;
  } catch {
    return false;
  }
}
function isExchangeUrl(url) {
  try {
    const h = new URL(String(url)).hostname;
    return h === EXCHANGE_HOST || h === "goo-net-exchange.com";
  } catch {
    return false;
  }
}
function collectCookies(res) {
  try {
    const raw = res.headers && (typeof res.headers.getSetCookie === "function" && res.headers.getSetCookie().join(", ") || typeof res.headers.get === "function" && res.headers.get("set-cookie") || "") || "";
    const pairs = String(raw).split(/,(?=[^;]+?=)/).map((c) => c.split(";")[0].trim()).filter(Boolean);
    if (pairs.length) {
      const jar = /* @__PURE__ */ new Map();
      for (const c of cookieJar ? cookieJar.split("; ") : []) {
        const i = c.indexOf("=");
        if (i > 0) jar.set(c.slice(0, i), c.slice(i + 1));
      }
      for (const c of pairs) {
        const i = c.indexOf("=");
        if (i > 0) jar.set(c.slice(0, i), c.slice(i + 1));
      }
      cookieJar = [...jar.entries()].map(([k, v]) => k + "=" + v).join("; ");
    }
  } catch {
  }
}
function browserHeaders(url, cookie) {
  const headers = {
    "User-Agent": UA,
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
    "Accept-Language": "ja,en-US;q=0.9,en;q=0.8",
    "Accept-Encoding": "gzip, deflate, br",
    "Cache-Control": "no-cache",
    "Pragma": "no-cache",
    "Sec-Ch-Ua": '"Chromium";v="124", "Google Chrome";v="124", "Not-A.Brand";v="99"',
    "Sec-Ch-Ua-Mobile": "?0",
    "Sec-Ch-Ua-Platform": '"Windows"',
    "Sec-Fetch-Dest": "document",
    "Sec-Fetch-Mode": "navigate",
    "Sec-Fetch-Site": "same-origin",
    "Upgrade-Insecure-Requests": "1"
  };
  if (isGoonetUrl(url)) {
    headers["Cookie"] = cookie || DEFAULT_COOKIE;
    headers["Referer"] = GOONET_HOME;
  }
  return headers;
}
var SPREAD_URL_RE = /(?:(?:https?:)?(?:\\?\/){2}(?:www\.)?goo-net\.com)?(?:\\?\/)+usedcar(?:\\?\/)+spread(?:\\?\/)+goo(?:\\?\/)+\d+(?:\\?\/)+([0-9A-Za-z_-]+)\.html/g;
function normalizeCarUrl(raw, stock) {
  const s = String(raw || "").replace(/\\\//g, "/").trim();
  if (s) {
    try {
      const u = new URL(s.startsWith("//") ? "https:" + s : s, "https://www.goo-net.com/");
      if (/^\/usedcar\/spread\/goo\/\d+\//.test(u.pathname)) {
        const id = (u.pathname.match(/([0-9A-Za-z_-]+)\.html$/) || [])[1] || stock;
        return detailUrlFor(id || stock);
      }
    } catch {
    }
  }
  return detailUrlFor(stock);
}
function scriptRanges(html) {
  const ranges = [];
  const re = /<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
  let m;
  while (m = re.exec(html)) ranges.push([m.index, m.index + m[0].length]);
  return ranges;
}
function firstIndexOutsideScripts(html, needle, ranges = null, from = 0) {
  const s = String(html || "");
  const spans = ranges || scriptRanges(s);
  const n = String(needle || "");
  if (!n) return -1;
  let i = from;
  while (true) {
    const at = s.indexOf(n, i);
    if (at < 0) return -1;
    if (!inRanges(spans, at)) return at;
    i = at + 1;
  }
}
function inRanges(ranges, index) {
  for (const [a, b] of ranges) {
    if (index >= a && index < b) return true;
    if (a > index) break;
  }
  return false;
}
function tagEnd(html, from, cap = 4e3) {
  let quote = null;
  const stop = Math.min(html.length, from + cap);
  for (let i = from; i < stop; i++) {
    const c = html[i];
    if (quote) {
      if (c === quote) quote = null;
    } else if (c === '"' || c === "'") quote = c;
    else if (c === ">") return i + 1;
  }
  return -1;
}
function attrHref(attrs) {
  const m = attrs.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'`=<>]+))/i);
  if (!m) return null;
  return m[1] ?? m[2] ?? m[3] ?? null;
}
function anchorCandidate(inner) {
  const text = stripTags(inner).replace(/\s+/g, " ").trim();
  if (text.length >= 4) return text;
  const alt = inner.match(/<img[^>]*\balt\s*=\s*(?:"([^"]*)"|'([^']*)')/i) || [];
  const altText = String(alt[1] || alt[2] || "").replace(/\s+/g, " ").trim();
  return altText.length >= 4 ? altText : null;
}
function scanCarLinks(html) {
  const s = String(html || "");
  const ranges = { text: s, ranges: scriptRanges(s) };
  const all = /* @__PURE__ */ new Set();
  const occurrences = [];
  let m;
  SPREAD_URL_RE.lastIndex = 0;
  while (m = SPREAD_URL_RE.exec(s)) {
    const stock = m[1] || m[2];
    if (!stock) continue;
    all.add(stock);
    occurrences.push({
      stock,
      raw: m[0],
      index: m.index,
      inScript: inRanges(ranges.ranges, m.index),
      url: normalizeCarUrl(m[0], stock)
    });
  }
  const dom = [];
  const anchorRe = /<a\b/gi;
  let a;
  while (a = anchorRe.exec(s)) {
    if (inRanges(ranges.ranges, a.index)) continue;
    const end = tagEnd(s, a.index);
    if (end < 0) continue;
    const attrs = s.slice(a.index + 2, end - 1);
    const href = attrHref(attrs);
    if (!href) continue;
    const link = normalizeCarUrl(href, null);
    const stock = link ? (link.match(/\/([0-9A-Za-z_-]+)\.html$/) || [])[1] : null;
    if (!stock) continue;
    const closeAt = s.toLowerCase().indexOf("</a>", end);
    const innerEnd = closeAt < 0 ? Math.min(s.length, end + 2e3) : closeAt;
    const tagStart = s.slice(Math.max(0, a.index - 60), a.index);
    dom.push({
      stock,
      url: link,
      rawHref: href,
      pos: a.index,
      tagEnd: end,
      innerEnd,
      candidate: anchorCandidate(s.slice(end, innerEnd)),
      isH3: /<h3[^>]*>\s*$/i.test(tagStart) || /<h3[^>]*>[^<]*$/i.test(tagStart)
    });
  }
  return { all, occurrences, dom, scriptRanges: ranges.ranges };
}
function parseJsonLdCarItems(html) {
  const s = String(html || "");
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  const push = (url, name, image, position) => {
    const stock = (String(url || "").match(/\/([0-9A-Za-z_-]+)\.html/) || [])[1];
    if (!stock || seen.has(stock)) return;
    seen.add(stock);
    out.push({
      stock,
      url: normalizeCarUrl(url, stock),
      title: name ? stripTags(String(name)).replace(/\s+/g, " ").trim() || null : null,
      image: image || null,
      position: Number.isFinite(position) ? position : null
    });
  };
  const blocks = [];
  const scriptRe = /<script\b[^>]*type\s*=\s*(?:"application\/ld\+json"|'application\/ld\+json'|application\/ld\+json)[^>]*>([\s\S]*?)<\/script\s*>/gi;
  let m;
  while (m = scriptRe.exec(s)) blocks.push(m[1]);
  const walk = (node) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    const image = typeof node.image === "string" ? node.image : node.image && typeof node.image === "object" ? Array.isArray(node.image) ? node.image[0]?.contentUrl : node.image.contentUrl : null;
    const rawImage = typeof image === "string" ? image : null;
    if (typeof node.url === "string" && /\/usedcar\/spread\/goo\//.test(node.url)) {
      push(node.url, node.name || node.headline, rawImage, node.position);
    }
    for (const key of ["itemListElement", "item", "mainEntity", "hasPart", "offers", "about"]) {
      if (node[key]) walk(node[key]);
    }
  };
  for (const block of blocks) {
    let data = null;
    try {
      data = JSON.parse(block);
    } catch {
      try {
        data = JSON.parse(block.replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d))));
      } catch {
        data = null;
      }
    }
    if (data) walk(data);
  }
  if (!out.length) {
    for (const [start, end] of scriptRanges(s)) {
      const chunk = s.slice(start, end);
      let mm;
      const urlRe = new RegExp(SPREAD_URL_RE.source, "g");
      while (mm = urlRe.exec(chunk)) push(mm[0], null, null, null);
    }
    for (const item of out) item.via = "script";
  } else {
    for (const item of out) item.via = "json-ld";
  }
  return out;
}
function countSpreadLinks(html) {
  return scanCarLinks(html).all.size;
}
var EXCHANGE_CARD_LINK_RE = /href="(?:https?:\/\/www\.goo-net-exchange\.com)?\/usedcars\/([A-Z0-9_]+)\/([A-Z0-9_]+)\/(\d{12,})\/?"/g;
function countExchangeCarLinks(html) {
  const s = String(html || "");
  const ids = /* @__PURE__ */ new Set();
  const re = new RegExp(EXCHANGE_CARD_LINK_RE.source, "g");
  let m;
  while (m = re.exec(s)) ids.add(m[3]);
  return ids.size;
}
function looksLikeStub(html) {
  return countSpreadLinks(html) < 2 && countExchangeCarLinks(html) < 2;
}
function botGateMarkers(html) {
  const s = String(html || "");
  return BOT_GATE_MARKERS.filter((marker) => s.includes(marker));
}
function pageDiagnostics(html, meta = null) {
  const s = String(html || "");
  const links = scanCarLinks(s);
  const structured = parseJsonLdCarItems(s);
  return {
    contentLength: s.length,
    spreadLinks: countSpreadLinks(s),
    exchangeCarLinks: countExchangeCarLinks(s),
    domCarLinks: new Set(links.dom.map((a) => a.stock)).size,
    scriptCarLinks: new Set(links.occurrences.filter((o) => o.inScript).map((o) => o.stock)).size,
    jsonLdCars: structured.length,
    markers: STUB_MARKERS.filter((marker) => s.includes(marker)),
    gateMarkers: botGateMarkers(s),
    stub: looksLikeStub(s),
    ...meta ? {
      bytes: meta.byteLength ?? null,
      chars: meta.charLength ?? s.length,
      charset: meta.charset ?? null,
      charsetSource: meta.charsetSource ?? null,
      contentType: meta.contentType || "",
      replacements: meta.replacements ?? 0
    } : {}
  };
}
function headerValue(res, name) {
  try {
    if (!res.headers || typeof res.headers.get !== "function") return "";
    return String(res.headers.get(name) || "");
  } catch {
    return "";
  }
}
async function readResponseBody(res, maxBytes) {
  const contentType = headerValue(res, "content-type");
  if (typeof res.arrayBuffer === "function") {
    const buf = await res.arrayBuffer();
    const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    return { ...decodeHtmlBytes(bytes, { contentType, maxBytes }), contentType };
  }
  const text = await res.text();
  const truncated = maxBytes > 0 && text.length > maxBytes;
  return {
    text: truncated ? text.slice(0, maxBytes) : text,
    charset: null,
    charsetSource: "text-fallback",
    replacements: 0,
    contentType,
    byteLength: text.length,
    encodedByteLength: Math.min(text.length, maxBytes),
    truncated
  };
}
function redirectEscaped(url, res) {
  const finalUrl = res && typeof res.url === "string" ? res.url : "";
  if (!finalUrl) return null;
  try {
    const from = new URL(url);
    const to = new URL(finalUrl);
    const allowed = /* @__PURE__ */ new Set([from.hostname, GOONET_HOST, "goo-net.com"]);
    if (from.hostname.includes("jina.ai")) allowed.add(to.hostname);
    return allowed.has(to.hostname) ? null : to.hostname;
  } catch {
    return null;
  }
}
async function rawFetch(url, { timeoutMs, maxBytes, headers }) {
  const start = Date.now();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers, signal: ctrl.signal, redirect: "follow" });
    const escaped = redirectEscaped(url, res);
    if (escaped) {
      if (isGoonetUrl(url)) collectCookies(res);
      return {
        ok: false,
        status: res.status,
        html: "",
        truncated: false,
        byteLength: 0,
        charLength: 0,
        charset: null,
        charsetSource: null,
        replacements: 0,
        unsafeRedirectTo: escaped,
        durationMs: Date.now() - start,
        headersUsed: Object.keys(headers),
        error: "redirected off goo-net to " + escaped + " \u2014 body discarded"
      };
    }
    const body = await readResponseBody(res, maxBytes);
    if (isGoonetUrl(url)) collectCookies(res);
    return {
      ok: res.ok,
      status: res.status,
      html: body.text,
      truncated: body.truncated,
      byteLength: body.byteLength,
      charLength: body.text.length,
      charset: body.charset,
      charsetSource: body.charsetSource,
      replacements: body.replacements,
      contentType: body.contentType || "",
      durationMs: Date.now() - start,
      headersUsed: Object.keys(headers)
    };
  } catch (e) {
    const timedOut = e.name === "AbortError" || /abort/i.test(e.message || "");
    return {
      ok: false,
      status: 0,
      html: "",
      truncated: false,
      byteLength: 0,
      charLength: 0,
      charset: null,
      charsetSource: null,
      replacements: 0,
      timedOut,
      durationMs: Date.now() - start,
      error: timedOut ? `timed out after ${timeoutMs}ms (no answer from the server)` : e.message,
      headersUsed: Object.keys(headers)
    };
  } finally {
    clearTimeout(timer);
  }
}
async function warmUp(timeoutMs) {
  if (warmedUp) return;
  warmedUp = true;
  await rawFetch(GOONET_HOME, {
    timeoutMs: Math.min(timeoutMs, 4e3),
    maxBytes: 4e5,
    headers: browserHeaders(GOONET_HOME, cookieJar || DEFAULT_COOKIE)
  });
}
var RELAY_CACHE_TOLERANCE_S = 900;
function relayEngine() {
  const v = String(process.env.GOONET_RELAY_ENGINE ?? "curl").trim().toLowerCase();
  return v === "" || v === "off" || v === "none" || v === "default" ? "" : v;
}
function relayProxy(fallback = "auto") {
  const v = String(process.env.GOONET_RELAY_PROXY ?? fallback).trim().toLowerCase();
  return v === "" || v === "off" || v === "none" ? "" : v;
}
function relayRequestHeaders({ userAgent = UA, engine = null, proxy = null } = {}) {
  const relayHeaders = {
    "User-Agent": userAgent,
    "Accept": "text/html,application/xhtml+xml,*/*;q=0.8",
    "Accept-Language": "ja,en-US;q=0.9,en;q=0.8",
    "X-Return-Format": "html",
    // Accept a recent cached copy instead of demanding a cold crawl each time
    // (X-No-Cache would do the latter — see RELAY_CACHE_TOLERANCE_S above).
    "X-Cache-Tolerance": String(RELAY_CACHE_TOLERANCE_S),
    // Snapshot as soon as the HTML document exists. The pages are
    // server-rendered and our parsers are regexes over the raw markup, so
    // there is nothing to gain from the relay waiting for scripts, images or
    // network-idle — that wait is exactly what was eating the 20s budget.
    "X-Respond-Timing": "html",
    "X-With-Links-Summary": "false"
  };
  const chosenEngine = engine ?? relayEngine();
  if (chosenEngine) relayHeaders["X-Engine"] = chosenEngine;
  const key = relayApiKey();
  if (key) {
    relayHeaders["Authorization"] = "Bearer " + key;
    const chosenProxy = proxy ?? relayProxy();
    if (chosenProxy) relayHeaders["X-Proxy"] = chosenProxy;
  }
  return relayHeaders;
}
var RELAY_FAST_ATTEMPT_MS = 6e3;
var RELAY_BROWSER_MIN_MS = 3e3;
function relayFailureReason(body) {
  const text = String(body || "").trim();
  if (!text) return "";
  try {
    const parsed = JSON.parse(text);
    const msg = parsed.readableMessage || parsed.message || parsed.error || parsed.name || "";
    if (msg) return String(msg).replace(/\s+/g, " ").slice(0, 160);
  } catch {
  }
  const plain = text.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  return plain.slice(0, 160);
}
function describeRelayAnswer(attempt) {
  if (attempt.error) return attempt.error;
  const reason = relayFailureReason(attempt.html);
  return "HTTP " + attempt.status + (reason ? ` (${reason})` : "");
}
async function relayFetch(url, { timeoutMs, maxBytes }) {
  const firstEngine = relayEngine();
  const canClimb = Boolean(firstEngine) && firstEngine !== "browser";
  const firstBudget = canClimb ? Math.min(RELAY_FAST_ATTEMPT_MS, timeoutMs) : timeoutMs;
  const started = Date.now();
  const proxy = relayProxy("jp");
  const first = await rawFetch(relayBaseUrl() + url, { timeoutMs: firstBudget, maxBytes, headers: relayRequestHeaders({ proxy }) });
  if (first.ok || !canClimb) {
    if (!first.ok && !first.error) first.error = describeRelayAnswer(first);
    return { relayed: first, relayPage: pageDiagnostics(first.html, first) };
  }
  const remaining = timeoutMs - (Date.now() - started);
  const firstNote = `fast engine: ${describeRelayAnswer(first)}`;
  if (remaining < RELAY_BROWSER_MIN_MS) {
    first.error = firstNote + " \u2014 no time left for the browser engine";
    return { relayed: first, relayPage: pageDiagnostics(first.html, first) };
  }
  const second = await rawFetch(relayBaseUrl() + url, { timeoutMs: remaining, maxBytes, headers: relayRequestHeaders({ engine: "browser", proxy }) });
  if (!second.ok) second.error = `${firstNote} \u2014 browser engine: ${describeRelayAnswer(second)}`;
  else second.engineTrail = firstNote;
  return { relayed: second, relayPage: pageDiagnostics(second.html, second) };
}
function fetchMeta(from) {
  return {
    byteLength: from.byteLength ?? null,
    charLength: from.charLength ?? (from.html || "").length,
    charset: from.charset || null,
    charsetSource: from.charsetSource || null,
    contentType: from.contentType || "",
    replacements: from.replacements || 0,
    truncated: !!from.truncated
  };
}
var RELAY_TIMEOUT_MS = 2e4;
async function fetchPage(url, { timeoutMs = 8e3, maxBytes = 4e6, cookie = null, allowRelay = true, purpose = "listing", warmUpMs = 2500, relayTimeoutMs = null } = {}) {
  const relayWait = relayTimeoutMs ?? (purpose === "listing" ? Math.max(timeoutMs, RELAY_TIMEOUT_MS) : timeoutMs);
  if (isGoonetUrl(url)) await warmUp(Math.min(warmUpMs, timeoutMs));
  const cookieToSend = cookie || cookieJar || DEFAULT_COOKIE;
  const headers = browserHeaders(url, cookieToSend);
  const direct = await rawFetch(url, { timeoutMs, maxBytes, headers });
  const diagnostics = {
    url,
    status: direct.status,
    ok: direct.ok,
    durationMs: direct.durationMs,
    contentLength: (direct.html || "").length,
    // Bytes received vs characters decoded — never conflate the two again.
    bytes: direct.byteLength ?? (direct.html || "").length,
    chars: direct.charLength ?? (direct.html || "").length,
    charset: direct.charset || null,
    charsetSource: direct.charsetSource || null,
    contentType: direct.contentType || "",
    replacements: direct.replacements || 0,
    headersUsed: direct.headersUsed,
    cookieSent: isGoonetUrl(url),
    warmedUp,
    via: "direct",
    fallbackUsed: false,
    ...direct.unsafeRedirectTo ? { unsafeRedirectTo: direct.unsafeRedirectTo } : {},
    ...direct.error ? { error: direct.error } : {}
  };
  if (direct.error) {
    const networkDiag = { ...diagnostics, fallbackUsed: true, directDiagnostics: pageDiagnostics("") };
    if (allowRelay && (isGoonetUrl(url) || isExchangeUrl(url))) {
      const { relayed, relayPage } = await relayFetch(url, { timeoutMs: relayWait, maxBytes });
      if (relayed.ok && !looksLikeStub(relayed.html)) {
        const relayMeta = fetchMeta(relayed);
        return {
          ok: true,
          status: relayed.status,
          html: relayed.html,
          truncated: relayed.truncated,
          via: "relay",
          meta: relayMeta,
          directDiagnostics: networkDiag.directDiagnostics,
          diagnostics: {
            ...networkDiag,
            via: "relay",
            relayUrl: JINA_RELAY + url,
            contentLength: (relayed.html || "").length,
            bytes: relayMeta.byteLength,
            chars: relayMeta.charLength,
            charset: relayMeta.charset,
            charsetSource: relayMeta.charsetSource,
            relayDurationMs: relayed.durationMs,
            relayDiagnostics: relayPage
          }
        };
      }
      networkDiag.relayAttempted = true;
      networkDiag.relayDiagnostics = relayPage;
      networkDiag.relayStatus = relayed.status ?? 0;
      networkDiag.relayError = relayed.error || (relayed.ok ? "answered with a stub page" : "HTTP " + relayed.status);
      networkDiag.relayTimedOut = relayed.timedOut === true;
    }
    networkDiag.timedOut = direct.timedOut === true;
    networkDiag.relayKey = relayApiKey() ? "configured" : "free (no key)";
    networkDiag.relayProxy = relayApiKey() ? relayProxy("jp") || "off" : "none (keyless tier)";
    return { ok: false, status: 0, html: "", error: direct.error, timedOut: direct.timedOut === true, via: "direct", meta: fetchMeta(direct), diagnostics: networkDiag };
  }
  const directPage = pageDiagnostics(direct.html, direct);
  const gateStubbedDetail = purpose === "detail" && direct.status !== 404 && (direct.html || "").length < GATE_PAGE_BYTES && directPage.gateMarkers.length > 0;
  const shouldRelay = allowRelay && (isGoonetUrl(url) || isExchangeUrl(url)) && direct.status !== 404 && (purpose !== "detail" && looksLikeStub(direct.html) || gateStubbedDetail);
  if (shouldRelay) {
    const { relayed, relayPage } = await relayFetch(url, { timeoutMs: relayWait, maxBytes });
    const relayIsBetter = gateStubbedDetail ? relayPage.contentLength > directPage.contentLength && relayPage.gateMarkers.length === 0 : relayPage.spreadLinks > directPage.spreadLinks;
    if (relayed.ok && relayIsBetter) {
      const relayMeta = fetchMeta(relayed);
      return {
        ok: true,
        status: relayed.status,
        html: relayed.html,
        truncated: relayed.truncated,
        via: "relay",
        meta: relayMeta,
        directDiagnostics: directPage,
        diagnostics: {
          ...diagnostics,
          via: "relay",
          relayUrl: JINA_RELAY + url,
          fallbackUsed: true,
          contentLength: (relayed.html || "").length,
          bytes: relayMeta.byteLength,
          chars: relayMeta.charLength,
          charset: relayMeta.charset,
          charsetSource: relayMeta.charsetSource,
          relayDurationMs: relayed.durationMs,
          directDiagnostics: directPage,
          relayDiagnostics: relayPage
        }
      };
    }
    diagnostics.relayAttempted = true;
    diagnostics.relayDiagnostics = relayPage;
  }
  return {
    ok: direct.ok,
    status: direct.status,
    html: direct.html,
    truncated: direct.truncated,
    via: "direct",
    meta: fetchMeta(direct),
    directDiagnostics: directPage,
    diagnostics: { ...diagnostics, directDiagnostics: directPage }
  };
}
function classifyListingFailure(fetched) {
  if (!fetched || fetched.ok || fetched.status === 404) return null;
  const status = fetched.status || 0;
  if (status === 403 || status === 429) return { kind: "blocked", transient: false };
  const timedOut = fetched.timedOut === true || /abort|timed out/i.test(String(fetched.error || ""));
  if (timedOut) return { kind: "timeout", transient: true };
  if (status >= 500) return { kind: "http-" + status, transient: true };
  if (status === 0) return { kind: "network", transient: true };
  return { kind: "http-" + status, transient: false };
}
function extractCarImages(html) {
  const out = [];
  const re = /https:\/\/picture1\.goo-net\.com\/[^"')\s]+?\.(?:jpg|jpeg|png)/g;
  let m;
  while (m = re.exec(html)) {
    const u = m[0];
    if (u.includes("/shop/") || /\/[PS]\//.test(u)) continue;
    out.push(u);
  }
  return extendGallery([...new Set(out)]);
}
function makeFromExchangeSlug(slug) {
  const words = String(slug || "").split(/[_\s]+/).filter(Boolean);
  if (!words.length) return null;
  const pretty = words.map((w) => w.length <= 3 ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1).toLowerCase()).join(" ");
  for (const [key, value] of Object.entries(EN_BRAND_MAP)) {
    if (key.toLowerCase().replace(/[^a-z0-9]/g, "") === pretty.toLowerCase().replace(/[^a-z0-9]/g, "")) return value;
  }
  return pretty;
}
function modelFromExchangeSlug(slug) {
  const words = String(slug || "").split(/[_\s]+/).filter(Boolean);
  if (!words.length) return null;
  const pretty = words.map((w) => /\d/.test(w) || w.length <= 2 ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1).toLowerCase()).join(" ");
  for (const [, [en]] of Object.entries(MODEL_MAP)) {
    if (en.toLowerCase().replace(/[^a-z0-9]/g, "") === pretty.toLowerCase().replace(/[^a-z0-9]/g, "")) return en;
  }
  return pretty;
}
function exchangeYen(segment) {
  let m = segment.match(/currency-jpy">\s*(?:¥|&yen;|\\u00a5)?([\d,]{4,})/);
  if (!m) m = segment.match(/"JPY":"(?:\\u00a5|¥|&yen;)?([\d,]{4,})"/);
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, ""));
  return Number.isFinite(n) && n > 0 ? n : null;
}
var EXCHANGE_FUEL = {
  GASOLINE: "Petrol",
  PETROL: "Petrol",
  DIESEL: "Diesel",
  HYBRID: "Hybrid",
  ELECTRIC: "Electric",
  EV: "Electric",
  LPG: "LPG",
  OTHER: "Other"
};
function parseExchangeDetails(liTexts) {
  const out = { year: null, km: null, eng: null, st: null, tr: null, col: null };
  for (const t of liTexts) {
    const text = t.trim();
    if (!text) continue;
    const ym = text.match(/^((?:19|20)\d{2})\.\d{2}$/);
    if (ym) {
      out.year = Number(ym[1]);
      continue;
    }
    if (/km/i.test(text) && /\d/.test(text)) {
      out.km = out.km ?? kmToNumber(text);
      continue;
    }
    if (/^\d[\d,]*\s*cc$/i.test(text)) {
      out.eng = out.eng ?? formatEngine(text.replace(/,/g, ""));
      continue;
    }
    if (/^(right|left)$/i.test(text)) {
      out.st = /left/i.test(text) ? "LHD" : "RHD";
      continue;
    }
    if (/^(AT|MT|CVT|SAT|MTA|AMT|DCT)$/i.test(text)) {
      out.tr = text.toUpperCase();
      continue;
    }
    if (!out.col && /^[A-Za-z][A-Za-z0-9 .\-]{1,30}$/.test(text)) out.col = text;
  }
  return out;
}
function parseExchangeListingPage(html, baseUrl = DEFAULT_SEARCH_URL) {
  const s = String(html || "");
  const re = new RegExp(EXCHANGE_CARD_LINK_RE.source, "g");
  const marks = [];
  const seen = /* @__PURE__ */ new Set();
  let m;
  while (m = re.exec(s)) {
    if (seen.has(m[3])) continue;
    seen.add(m[3]);
    marks.push({ makeSlug: m[1], modelSlug: m[2], stock: m[3], pos: m.index });
  }
  const cars = [];
  for (let i = 0; i < marks.length; i++) {
    const mark = marks[i];
    const end = i + 1 < marks.length ? marks[i + 1].pos : Math.min(s.length, mark.pos + 8e3);
    const segment = s.slice(mark.pos, end);
    const title = ((segment.match(/<h3[^>]*class="[^"]*title[^"]*"[^>]*>([\s\S]*?)<\/h3>/) || [])[1] || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim() || null;
    const location = ((segment.match(/<p[^>]*class="[^"]*location[^"]*"[^>]*>([\s\S]*?)<\/p>/) || [])[1] || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").replace(/\s*Japan\s*$/i, "").trim() || null;
    const image = (segment.match(/(?:data-src|src)="(https:\/\/picture1\.goo-net\.com\/[^"]+?\.(?:jpg|jpeg|png))"/) || [])[1] || null;
    const priceJpy = exchangeYen(segment);
    const detailsBlock = (segment.match(/<ul[^>]*class="[^"]*details[^"]*"[^>]*>([\s\S]*?)<\/ul>/) || [])[1] || "";
    const liTexts = [...detailsBlock.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)].map((x) => x[1].replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim());
    const d = parseExchangeDetails(liTexts);
    const make = makeFromExchangeSlug(mark.makeSlug) || detectMake(title || "") || "Unknown";
    const model = modelFromExchangeSlug(mark.modelSlug);
    if (!title && !priceJpy) continue;
    cars.push({
      goonet_id: mark.stock,
      stock_no: mark.stock,
      make,
      model,
      title,
      url: `${EXCHANGE_BASE}/usedcars/${mark.makeSlug}/${mark.modelSlug}/${mark.stock}/`,
      year: d.year,
      km: d.km,
      price_jpy: priceJpy,
      price_usd: yenToUsd(priceJpy),
      price: usdText(yenToUsd(priceJpy)),
      image,
      images: image ? [image] : [],
      photo_count: image ? 1 : 0,
      tr: d.tr,
      eng: d.eng,
      st: d.st,
      col: d.col,
      ext_rating: null,
      int_rating: null,
      repair_history: null,
      location,
      grade: null
    });
  }
  const total = Number((s.match(/name="total"\s+value="(\d+)"/) || [])[1] || 0);
  const pages = total > 0 ? Math.min(500, Math.ceil(total / EXCHANGE_PAGE_SIZE)) : cars.length ? 2 : 1;
  return {
    cars,
    pagination: { total: pages },
    diagnostics: {
      parseStatus: cars.length ? "success" : "no_cards_matched",
      cardCount: cars.length,
      domCards: cars.length,
      structuredCandidates: 0,
      structuredCards: 0,
      domCarLinks: seen.size,
      cardSource: "exchange",
      fallbackTemplate: cars.length === 0
    }
  };
}
function parseListingPage(html, baseUrl = DEFAULT_SEARCH_URL) {
  const s = String(html || "");
  if (countExchangeCarLinks(s) > 0) return parseExchangeListingPage(s, baseUrl);
  if (!s.trim()) {
    return {
      cars: [],
      pagination: { total: 1 },
      diagnostics: { parseStatus: "empty_html", fallbackTemplate: true }
    };
  }
  const scanned = scanCarLinks(s);
  const anchors = scanned.dom;
  const SPEC_AHEAD = 2500;
  for (const a of anchors) {
    const ahead = s.slice(a.tagEnd, a.tagEnd + SPEC_AHEAD);
    const hasSpec = /(万円|年式|走行距離)/.test(ahead);
    a.rank = (a.isH3 ? 8 : 0) + (hasSpec ? 4 : 0) + (a.candidate ? 2 : 0) + Math.min(2, Math.floor((a.candidate ? a.candidate.length : 0) / 50));
  }
  const bestByStock = /* @__PURE__ */ new Map();
  for (const a of anchors) {
    const cur = bestByStock.get(a.stock);
    if (!cur || a.rank > cur.rank) bestByStock.set(a.stock, a);
  }
  const marks = [...bestByStock.values()].sort((a, b) => a.pos - b.pos);
  const cars = [];
  const covered = /* @__PURE__ */ new Set();
  for (let i = 0; i < marks.length; i++) {
    const mark = marks[i];
    const prevPos = i > 0 ? marks[i - 1].pos : 0;
    const nextPos = i + 1 < marks.length ? marks[i + 1].pos : s.length;
    const card = parseCardRegion(s, prevPos, mark, nextPos, baseUrl);
    if (card) {
      cars.push(card);
      covered.add(card.goonet_id);
    }
  }
  const structured = parseJsonLdCarItems(s);
  const fromStructured = [];
  for (const item of structured) {
    if (covered.has(item.stock)) continue;
    const card = cardFromStructured(item, s, baseUrl, scanned.scriptRanges);
    if (card) {
      fromStructured.push(card);
      covered.add(card.goonet_id);
    }
  }
  const all = [...cars, ...fromStructured];
  const cardSource = fromStructured.length ? cars.length ? "dom+structured" : "structured" : cars.length ? "dom" : "none";
  return {
    cars: all,
    pagination: parsePagination(s),
    diagnostics: {
      parseStatus: all.length ? "success" : "no_cards_matched",
      cardCount: all.length,
      domCards: cars.length,
      structuredCandidates: structured.length,
      structuredCards: fromStructured.length,
      domCarLinks: new Set(anchors.map((a) => a.stock)).size,
      cardSource,
      fallbackTemplate: all.length === 0
    }
  };
}
function cardFromStructured(item, html, baseUrl, scriptRanges2) {
  const stock = item && item.stock;
  if (!stock) return null;
  const at = firstIndexOutsideScripts(html, stock, scriptRanges2);
  const window = at >= 0 ? html.slice(Math.max(0, at - 2500), Math.min(html.length, at + 4500)) : "";
  const title = item.title || null;
  const make = makeFromModel(title || "") || detectMake(String(title || "") + " " + window) || detectMake(window) || null;
  const priceJpy = manToYen(after(window, "\u8ECA\u4E21\u672C\u4F53\u4FA1\u683C", (v) => /万円/.test(v)) || after(window, "\u652F\u6255\u7DCF\u984D", (v) => /万円/.test(v))) || priceTextToYen(after(window, "\u8ECA\u4E21\u672C\u4F53\u4FA1\u683C") || after(window, "\u652F\u6255\u7DCF\u984D") || after(window, "\u4FA1\u683C")) || null;
  const year = numberAfter(window, "\u5E74\u5F0F");
  const km = kmToNumber(after(window, "\u8D70\u884C\u8DDD\u96E2", (v) => /km/i.test(v)));
  const images = extractCarImages(window);
  const cover = item.image && /^https:\/\/picture1\.goo-net\.com\//.test(item.image) && !item.image.includes("/shop/") ? item.image : null;
  if (cover && !images.includes(cover)) images.unshift(cover);
  const gallery = extendGallery([...new Set(images)]);
  const ext = ratingAfter(window, "\u5916\u88C5");
  const int = ratingAfter(window, "\u5185\u88C5");
  const repair = after(window, "\u4FEE\u5FA9\u6B74");
  const url = item.url || detailUrlFor(stock);
  const model = make ? detectModel(title || window.slice(0, 200) || make, make) : null;
  return {
    goonet_id: stock,
    stock_no: stock,
    make: make || "Unknown",
    model,
    title,
    url,
    year,
    km,
    price_jpy: priceJpy,
    price_usd: yenToUsd(priceJpy),
    price: usdText(yenToUsd(priceJpy)),
    image: gallery[0] || cover || null,
    images: gallery,
    photo_count: gallery.length,
    tr: null,
    eng: formatEngine(after(window, "\u6392\u6C17\u91CF")),
    ext_rating: ext,
    int_rating: int,
    repair_history: repair && repair.includes("\u3042\u308A") ? "Yes" : repair ? "No" : null,
    location: detectPrefecture(window) || null,
    grade: ext && int ? String(Math.round((ext + int) / 2 * 2) / 2) : null,
    from_structured_data: true,
    base_url: baseUrl
  };
}
function parsePagination(html) {
  const pages = /* @__PURE__ */ new Set();
  const re = /index-(\d+)\.html/g;
  let m;
  while (m = re.exec(html)) pages.add(Number(m[1]));
  const max = pages.size ? Math.max(...pages) : 1;
  return { total: max };
}
function parseCardRegion(s, prevPos, mark, nextPos, baseUrl) {
  const above = s.slice(Math.max(0, prevPos), mark.pos);
  const aboveTail = above.slice(-2500);
  const chunk = s.slice(mark.pos, nextPos);
  const belowWin = mark.isH3 ? 0 : 800;
  const anchorEnd = mark.tagEnd ?? mark.aEnd ?? mark.pos;
  const imgRegion = aboveTail + (belowWin ? s.slice(anchorEnd, Math.min(s.length, anchorEnd + belowWin)) : "");
  const titleRe = /<h3[^>]*>[\s\S]*?<a[^>]*href="([^"]*spread[^"]*)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?<\/h3>/;
  const tm = chunk.match(titleRe);
  const title = tm ? stripTags(tm[2]).replace(/\s+/g, " ").trim() : mark.candidate || null;
  let url = tm ? new URL(tm[1], baseUrl).href : null;
  if (!url && mark.url) {
    try {
      url = new URL(mark.url, baseUrl).href;
    } catch {
      url = null;
    }
  }
  if (!url) url = detailUrlFor(mark.stock);
  const make = detectMake(aboveTail) || detectMake(chunk);
  const year = numberAfter(chunk, "\u5E74\u5F0F");
  const km = kmToNumber(after(chunk, "\u8D70\u884C\u8DDD\u96E2", (v) => /km/i.test(v)));
  const priceJpy = manToYen(after(chunk, "\u8ECA\u4E21\u672C\u4F53\u4FA1\u683C", (v) => /万円/.test(v)) || after(chunk, "\u652F\u6255\u7DCF\u984D", (v) => /万円/.test(v))) || priceTextToYen(after(chunk, "\u8ECA\u4E21\u672C\u4F53\u4FA1\u683C") || after(chunk, "\u652F\u6255\u7DCF\u984D") || after(chunk, "\u4FA1\u683C"));
  const eng = formatEngine(after(chunk, "\u6392\u6C17\u91CF"));
  const tr = transmissionAfter(chunk);
  const repair = after(chunk, "\u4FEE\u5FA9\u6B74");
  const ext = ratingAfter(chunk, "\u5916\u88C5");
  const int = ratingAfter(chunk, "\u5185\u88C5");
  const location = detectPrefecture(chunk);
  const images = extractCarImages(imgRegion);
  if (!title && !make && !priceJpy) return null;
  const model = make ? detectModel(title || make, make) : null;
  return {
    goonet_id: mark.stock,
    stock_no: mark.stock,
    make: make || "Unknown",
    model,
    title,
    url,
    year,
    km,
    price_jpy: priceJpy,
    price_usd: yenToUsd(priceJpy),
    price: usdText(yenToUsd(priceJpy)),
    image: images[0] || null,
    images,
    photo_count: images.length,
    tr,
    eng,
    ext_rating: ext,
    int_rating: int,
    repair_history: repair && repair.includes("\u3042\u308A") ? "Yes" : repair ? "No" : null,
    location,
    grade: ext && int ? String(Math.round((ext + int) / 2 * 2) / 2) : null
  };
}
function exchangeCarImages(html, stock) {
  const s = String(html || "");
  const id = String(stock || "");
  const carSeg = id.length >= 18 ? id.slice(10, 18) : null;
  const carSegAlt = carSeg ? carSeg.replace(/^0+/, "") : null;
  const out = [];
  const re = /https:\/\/picture1\.goo-net\.com\/[^"')\s]+?\/J\/[^"')\s]+?\.(?:jpg|jpeg|png)/g;
  let m;
  while (m = re.exec(s)) {
    const u = m[0];
    if (carSeg && !u.includes(carSeg) && !(carSegAlt && carSegAlt.length >= 6 && u.includes(carSegAlt))) continue;
    if (!out.includes(u)) out.push(u);
  }
  return out.slice(0, 40);
}
function parseExchangeDetailPage(html, url) {
  const s = String(html || "");
  const stock = extractStockFromUrl(url);
  let ld = null;
  for (const m of s.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    try {
      const data = JSON.parse(m[1]);
      if (data && data["@type"] === "Product") {
        ld = data;
        break;
      }
    } catch {
    }
  }
  const spec = {};
  for (const m of s.matchAll(/<dt[^>]*>\s*([\s\S]{1,60}?)\s*<\/dt>\s*<dd[^>]*>([\s\S]{0,300}?)<\/dd>/g)) {
    const key = m[1].replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
    const value = m[2].replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
    if (key && value && !(key in spec)) spec[key] = value;
  }
  const h1 = (s.match(/<h1[^>]*>([\s\S]*?)<\/h1>/) || [])[1];
  const title = (h1 ? stripTags(h1).replace(/\s+/g, " ").trim() : "") || ld && ld.name || null;
  const slugs = String(url || "").match(/\/usedcars\/([A-Z0-9_-]+)\/([A-Z0-9_-]+)\/\d/i);
  const make = slugs && makeFromExchangeSlug(slugs[1]) || ld && ld.brand && makeFromExchangeSlug(String(ld.brand.name || "").replace(/\s+/g, "_").toUpperCase()) || detectMake(title || "") || null;
  const model = modelFromExchangeSlug(slugs ? slugs[2] : "");
  const year = Number((String(spec["Month/Year"] || "").match(/(19|20)\d{2}/) || [])[0]) || null;
  const km = kmToNumber(spec["Mileage"]);
  const fuelRaw = String(spec["Fuel"] || "").toUpperCase().replace(/[^A-Z]/g, "");
  const fuel = EXCHANGE_FUEL[fuelRaw] || (spec["Fuel"] ? spec["Fuel"][0].toUpperCase() + spec["Fuel"].slice(1).toLowerCase() : null);
  const st = spec["Steering"] ? /left/i.test(spec["Steering"]) ? "LHD" : "RHD" : null;
  const drv = spec["Drive System"] ? spec["Drive System"].slice(0, 8) : null;
  const eng = formatEngine(String(spec["Displacement"] || "").replace(/,/g, ""));
  const tr = spec["Transmission"] ? spec["Transmission"].toUpperCase().slice(0, 12) : null;
  const col = spec["Color"] || ld && ld.color || null;
  const repairRaw = spec["Repaired"] || spec["Repair History"] || "";
  const repair = repairRaw ? /no/i.test(repairRaw) ? "No" : "Yes" : null;
  const ccNum = Number(String(spec["Displacement"] || "").replace(/[^0-9]/g, ""));
  const body = bodyForModel([model, title].filter(Boolean).join(" ")) || (ccNum > 0 && ccNum <= 660 ? "Kei" : null);
  const location = ((s.match(/alt="Location"[^>]*>\s*([^<]{2,60})</) || [])[1] || "").replace(/\s+/g, " ").replace(/\s*Japan\s*$/i, "").trim() || null;
  const priceJpy = (() => {
    const n = ld && ld.offers ? Number(ld.offers.price) : NaN;
    if (Number.isFinite(n) && n > 0) return n;
    return exchangeYen(s);
  })();
  const images = exchangeCarImages(s, stock);
  const cover = ld && typeof ld.image === "string" && /^https:\/\/picture1\.goo-net\.com\//.test(ld.image) ? ld.image : null;
  if (cover && !images.includes(cover)) images.unshift(cover);
  return {
    goonet_id: stock,
    make,
    model,
    title,
    url,
    year,
    km,
    fuel,
    body,
    st,
    drv,
    eng,
    seats: seatsNumber(spec["Capacity"] || spec["Seats"] || ""),
    tr,
    col,
    repair_history: repair,
    location,
    ext_rating: null,
    int_rating: null,
    price_jpy: priceJpy || null,
    price_usd: yenToUsd(priceJpy),
    price: usdText(yenToUsd(priceJpy)),
    image: images[0] || null,
    images,
    photo_count: images.length
  };
}
function parseDetailPage(html, url) {
  const s = String(html || "");
  if (isExchangeUrl(url) || s.includes("goo-net-exchange.com/common/")) {
    return parseExchangeDetailPage(s, url);
  }
  const text = stripTags(s).replace(/\s+/g, " ");
  const stock = extractStockFromUrl(url) || detectMake(s) ? extractStockFromUrl(url) : null;
  const title = (s.match(/<h1[^>]*>([\s\S]*?)<\/h1>/) || [])[1];
  const titleText = title ? stripTags(title).replace(/\s+/g, " ").trim() : "";
  const altText = (s.match(/<img[^>]+alt="([^"]*)"/i) || [])[1] || "";
  const modelBrand = makeFromModel(titleText) || makeFromModel(title || "");
  let make = detectMake(titleText) || modelBrand || detectMake(altText) || detectMake(text) || null;
  if (modelBrand && make !== modelBrand) make = modelBrand;
  const location = detectPrefecture(text);
  const year = numberAfter(text, "\u5E74\u5F0F(\u521D\u5EA6\u767B\u9332)") || numberAfter(text, "\u5E74\u5F0F");
  const km = kmToNumber(after(text, "\u8D70\u884C\u8DDD\u96E2", (v) => /km/i.test(v)));
  const fuel = detectFuel(after(text, "\u71C3\u6599"));
  const body = detectBody(after(text, "\u30DC\u30C7\u30A3\u30BF\u30A4\u30D7")) || bodyForModel(title || "");
  const steeringRaw = after(text, "\u30CF\u30F3\u30C9\u30EB");
  const st = steeringRaw ? steeringRaw.includes("\u5DE6") ? "LHD" : "RHD" : null;
  const drvRaw = after(text, "\u99C6\u52D5\u65B9\u5F0F");
  const drv = drvRaw ? drvRaw.trim().slice(0, 8) : null;
  const eng = formatEngine(after(text, "\u6392\u6C17\u91CF"));
  const seats = seatsNumber(after(text, "\u4E57\u8ECA\u5B9A\u54E1"));
  const tr = transmissionAfter(text);
  const col = colourAfter(text);
  const repairRaw = after(text, "\u4FEE\u5FA9\u6B74");
  const repair = repairRaw ? repairRaw.includes("\u3042\u308A") ? "Yes" : "No" : null;
  const ext = ratingAfter(text, "\u5916\u88C5");
  const int = ratingAfter(text, "\u5185\u88C5");
  const priceJpy = manToYen(after(text, "\u8ECA\u4E21\u672C\u4F53\u4FA1\u683C", (v) => /万円/.test(v)) || after(text, "\u652F\u6255\u7DCF\u984D", (v) => /万円/.test(v)));
  const images = extractCarImages(s);
  const model = make ? detectModel(title || "", make) : null;
  return {
    goonet_id: stock,
    make,
    model,
    title: title ? stripTags(title).replace(/\s+/g, " ").trim() : null,
    url,
    year,
    km,
    fuel,
    body,
    st,
    drv,
    eng,
    seats,
    tr,
    col,
    repair_history: repair,
    location,
    ext_rating: ext,
    int_rating: int,
    price_jpy: priceJpy || null,
    price_usd: yenToUsd(priceJpy),
    price: usdText(yenToUsd(priceJpy)),
    image: images[0] || null,
    images,
    photo_count: images.length
  };
}
function mergeCardAndDetail(card, detail) {
  if (!detail || !detail.make || !detail.title) return card;
  const out = { ...card, ...detail };
  if (!out.make || out.make === "Unknown") out.make = card.make || out.make;
  if (!out.price_jpy && card.price_jpy) out.price_jpy = card.price_jpy;
  if (!out.price_usd) out.price_usd = yenToUsd(out.price_jpy);
  if (!out.price) out.price = usdText(out.price_usd);
  if (!out.image && card.image) out.image = card.image;
  if ((out.images || []).length < (card.images || []).length) out.images = card.images;
  out.photo_count = (out.images || []).length;
  out.grade = out.ext_rating && out.int_rating ? String(Math.round((out.ext_rating + out.int_rating) / 2 * 2) / 2) : out.grade || null;
  return out;
}
function qualityScore(car, { minPhotos = 5, minYear = 2e3 } = {}) {
  const reasons = [];
  let score = 0;
  const photos = (car.images || []).filter(Boolean);
  if (photos.length >= minPhotos) {
    score += 25 + Math.min(10, photos.length - minPhotos);
  } else {
    reasons.push(`photos ${photos.length}/${minPhotos}`);
  }
  if (car.image && /^https?:\/\//.test(car.image)) score += 5;
  else reasons.push("no cover photo");
  if (car.price_jpy && car.price_jpy > 0) score += 10;
  else reasons.push("no price");
  if (car.year && car.year >= minYear) score += 10;
  else reasons.push("no/old year");
  if (car.km) score += 5;
  else reasons.push("no mileage");
  if (car.make && car.make !== "Unknown") score += 5;
  else reasons.push("unknown make");
  if (car.model) score += 5;
  else reasons.push("unknown model");
  if (car.ext_rating && car.ext_rating >= 3 && car.int_rating && car.int_rating >= 3) score += 10;
  else if (!car.ext_rating) reasons.push("no condition rating");
  if (car.repair_history === "No") score += 5;
  else if (car.repair_history === "Yes") score -= 10;
  const pass = reasons.length === 0 || reasons.length === 1 && reasons[0].startsWith("no condition rating");
  const hardFail = reasons.some((r) => r.startsWith("photos ") || r.startsWith("no price") || r.startsWith("unknown make") || r.startsWith("unknown model"));
  return { pass: pass && !hardFail, score, reasons, photo_count: photos.length };
}
function stripTags(s) {
  return String(s || "").replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;/gi, " ").replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&quot;/gi, '"').replace(/\u3000/g, " ");
}
var AFTER_LABELS = [
  "\u5E74\u5F0F",
  "\u8D70\u884C\u8DDD\u96E2",
  "\u8ECA\u691C",
  "\u4FEE\u5FA9\u6B74",
  "\u6574\u5099",
  "\u4FDD\u8A3C",
  "\u6392\u6C17\u91CF",
  "\u30DF\u30C3\u30B7\u30E7\u30F3",
  "\u652F\u6255\u7DCF\u984D",
  "\u8ECA\u4E21\u672C\u4F53",
  "\u30CF\u30F3\u30C9\u30EB",
  "\u4E57\u8ECA\u5B9A\u54E1",
  "\u99C6\u52D5\u65B9\u5F0F",
  "\u71C3\u6599",
  "\u30C9\u30A2",
  "\u8ECA\u4F53\u8272",
  "\u305D\u306E\u4ED6",
  "\u66F4\u65B0",
  "\u73FE\u5728",
  "\u7121\u6599\u96FB\u8A71",
  "\u304A\u6C17\u306B\u5165\u308A",
  "\u5728\u5EAB\u306E\u78BA\u8A8D",
  "\u5916\u88C5",
  "\u5185\u88C5",
  "\u4F4F\u6240",
  "\u63B2\u8F09",
  "\u8ECA\u53F0\u756A\u53F7",
  "\u5168\u9577",
  "\u8ECA\u4E21\u91CD\u91CF",
  "\u99C6\u52D5\u5F62\u5F0F",
  "\u4F7F\u7528\u71C3\u6599",
  "\u71C3\u8CBB",
  "\u6700\u9AD8\u51FA\u529B",
  "\u30C9\u30A2\u6570",
  "\u8ECA\u4E21\u72B6\u614B\u8A55\u4FA1\u66F8",
  "\u7981\u7159\u8ECA",
  "\u30EF\u30F3\u30AA\u30FC\u30CA\u30FC"
];
function after(text, label, validate = null) {
  const hay = String(text || "");
  let from = 0;
  while (true) {
    const i = hay.indexOf(label, from);
    if (i < 0) return null;
    let rest = hay.slice(i + label.length);
    let cut = rest.length;
    for (const l of AFTER_LABELS) {
      const idx = rest.indexOf(l);
      if (idx > 0 && idx < cut) cut = idx;
    }
    const val = stripTags(rest.slice(0, cut)).replace(/\s+/g, " ").trim();
    if (!validate || val && validate(val)) return val || null;
    from = i + label.length;
  }
}
function numberAfter(text, label) {
  const v = after(text, label, (val) => /(19|20)\d{2}\s*[年(（]/.test(val) || /^\s*(19|20)\d{2}\b/.test(val));
  if (!v) return null;
  const m = v.match(/((?:19|20)\d{2})/);
  if (m) return Number(m[1]);
  const n = v.match(/(\d+)/);
  return n ? Number(n[1]) : null;
}
function ratingAfter(text, label) {
  const i = String(text || "").indexOf(label);
  if (i < 0) return null;
  const rest = String(text).slice(i + label.length).slice(0, 30);
  const m = rest.match(/(\d)(?:点)?/);
  return m ? Number(m[1]) : null;
}
var TR_RE = /(?<![A-Za-z0-9])(?:[0-9０-９]{1,2}\s*速?\s*)?(?:AT|MT|CVT|DCT|AMT|EAT|EMT|ＡＴ|ＭＴ|ＣＶＴ|ＤＣＴ|ＡＭＴ)(?![A-Za-z])/i;
var TR_WHOLE_RE = /^(?:[0-9]{1,2}速?)?(?:AT|MT|CVT|DCT|AMT|EAT|EMT)$/;
var fullWidthAscii = (s) => String(s || "").replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 65248)).replace(/[\uFF01-\uFF5E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 65248));
function isTransmissionValue(value) {
  const s = fullWidthAscii(String(value || "")).replace(/\s+/g, "").toUpperCase();
  return TR_WHOLE_RE.test(s);
}
var COLOUR_WORD_RE = /(ブラック|ホワイト|シルバー|グレー|レッド|ブルー|グリーン|イエロー|オレンジ|ブラウン|ベージュ|ゴールド|パープル|ネイビー|ワイン|カーキ|ピンク|アイボリー|シャンパン|ガンメタ|メタリック|マイカ|パール|トーン|ソリッド|黒|白|赤|青|緑|銀|灰|茶|橙|紫|黄|紺)/;
var FEATURE_WORD_RE = /(パワーステアリング|エアコン|エアバッグ|ＡＢＳ|ABS|ナビ|アルミ|キーレス|カメラ|クルーズコントロール|LED|ヘッドライト|シート|ドア|ミッション|駆動方式|燃料|年式|走行距離|修復歴|保証|整備|禁煙|ワンオーナー|乗車定員|排気量|車検|タイヤ|ホイール|サンルーフ|オプション|純正)/;
function cleanColour(raw) {
  let v = stripTags(String(raw || "")).replace(/\s+/g, " ").trim();
  if (!v) return null;
  const cut = v.search(FEATURE_WORD_RE);
  if (cut > 0) v = v.slice(0, cut).trim();
  if (!v || v.length > 40) return null;
  if (FEATURE_WORD_RE.test(v)) return null;
  return COLOUR_WORD_RE.test(v) ? v : null;
}
function isColourValue(value) {
  const v = stripTags(String(value || "")).replace(/\s+/g, " ").trim();
  return !!v && cleanColour(v) === v;
}
function boundedAfter(text, label, match, { window = 140 } = {}) {
  const hay = String(text || "");
  let from = 0;
  while (true) {
    const i = hay.indexOf(label, from);
    if (i < 0) return null;
    const region = stripTags(hay.slice(i + label.length, i + label.length + window));
    const m = region.match(match);
    if (m) return m[0];
    from = i + label.length;
  }
}
function transmissionAfter(text, label = "\u30DF\u30C3\u30B7\u30E7\u30F3", opts = {}) {
  const direct = after(text, label, (v) => isTransmissionValue(v));
  if (direct) return fullWidthAscii(direct).replace(/\s+/g, "").toUpperCase();
  const hit = boundedAfter(text, label, TR_RE, opts);
  return hit ? fullWidthAscii(hit).replace(/\s+/g, "").toUpperCase() : null;
}
function colourAfter(text, label = "\u8ECA\u4F53\u8272", opts = {}) {
  const direct = after(text, label, (v) => isColourValue(v));
  if (direct) return cleanColour(direct);
  const hay = String(text || "");
  let from = 0;
  while (true) {
    const i = hay.indexOf(label, from);
    if (i < 0) return null;
    const region = stripTags(hay.slice(i + label.length, i + label.length + (opts.window ?? 140)));
    const m = region.match(COLOUR_WORD_RE);
    if (m) {
      const c = cleanColour(region.slice(m.index));
      if (c) return c;
    }
    from = i + label.length;
  }
}
function listingPageUrlFor(baseUrl, page) {
  const base = String(baseUrl || DEFAULT_SEARCH_URL);
  if (base.includes("/php/search/summary.php") || base.includes(EXCHANGE_HOST)) {
    try {
      const u = new URL(base);
      u.searchParams.delete("offset");
      if (page > 1) u.searchParams.set("offset", String((page - 1) * EXCHANGE_PAGE_SIZE));
      return u.toString();
    } catch {
      return base;
    }
  }
  const clean = base.replace(/index-\d+\.html$/, "");
  if (page <= 1) return clean;
  return clean.replace(/\/$/, "") + "/index-" + page + ".html";
}
function translateSearchUrl(url) {
  const raw = String(url || "").trim();
  if (!raw) return "";
  let u;
  try {
    u = new URL(raw);
  } catch {
    return raw;
  }
  const host = u.hostname.toLowerCase();
  if (host !== "www.goo-net.com" && host !== "goo-net.com") return raw;
  const m = u.pathname.match(/\/usedcar\/price-(\d*)-(\d*)\/?/);
  if (m && (m[1] || m[2])) {
    const p = new URLSearchParams();
    if (m[1]) p.set("b_to_b_price_min", String(Number(m[1]) * 1e4));
    if (m[2]) p.set("b_to_b_price_max", String(Number(m[2]) * 1e4));
    p.set("search_type", "price_search");
    return EXCHANGE_BASE + "/php/search/summary.php?" + p.toString();
  }
  return DEFAULT_SEARCH_URL;
}
function carPriceJpy(car, jpyUsdRate = 68e-4) {
  const jpy = Number(car?.price_jpy);
  if (Number.isFinite(jpy) && jpy > 0) return Math.round(jpy);
  const total = Number(car?.total_price_jpy);
  if (Number.isFinite(total) && total > 0) return Math.round(total);
  const usd = Number(car?.price_usd);
  const rate = Number(jpyUsdRate) > 0 ? Number(jpyUsdRate) : 68e-4;
  if (Number.isFinite(usd) && usd > 0) return Math.round(usd / rate);
  return null;
}
function applyExchangePriceFilter(url, { maxPriceJpy = null, minPriceJpy = null } = {}) {
  const raw = String(url || "").trim();
  if (!raw) return raw;
  const maxN = Number(maxPriceJpy) > 0 ? Math.round(Number(maxPriceJpy)) : null;
  const minN = Number(minPriceJpy) > 0 ? Math.round(Number(minPriceJpy)) : null;
  if (!maxN && !minN) return raw;
  let u;
  try {
    u = new URL(raw);
  } catch {
    return raw;
  }
  if (u.hostname.toLowerCase() !== EXCHANGE_HOST || !u.pathname.includes("/php/search/summary.php")) {
    return raw;
  }
  if (maxN) {
    u.searchParams.set("b_to_b_price_max", String(maxN));
    if (minN) {
      if (minN <= maxN) u.searchParams.set("b_to_b_price_min", String(minN));
      else u.searchParams.delete("b_to_b_price_min");
    } else {
      u.searchParams.delete("b_to_b_price_min");
    }
  } else if (minN) {
    const existingMax = Number(u.searchParams.get("b_to_b_price_max"));
    u.searchParams.set("b_to_b_price_min", String(minN));
    if (Number.isFinite(existingMax) && existingMax > 0 && existingMax < minN) {
      u.searchParams.delete("b_to_b_price_max");
    }
  }
  if (!u.searchParams.get("search_type")) u.searchParams.set("search_type", "price_search");
  return u.toString();
}
function filterAndSortCarsByPrice(cars, {
  maxPriceJpy = null,
  minPriceJpy = null,
  sort = "price_asc",
  jpyUsdRate = 68e-4
} = {}) {
  const maxN = Number(maxPriceJpy) > 0 ? Math.round(Number(maxPriceJpy)) : null;
  const minN = Number(minPriceJpy) > 0 ? Math.round(Number(minPriceJpy)) : null;
  const mode = ["price_asc", "price_desc", "source"].includes(String(sort || "").toLowerCase()) ? String(sort).toLowerCase() : "price_asc";
  const kept = [];
  const filteredOut = [];
  (Array.isArray(cars) ? cars : []).forEach((car, index) => {
    const price = carPriceJpy(car, jpyUsdRate);
    if (price !== null && minN && price < minN) {
      filteredOut.push({ card: car, priceJpy: price, reason: `price \xA5${price.toLocaleString()} below min \xA5${minN.toLocaleString()}` });
      return;
    }
    if (price !== null && maxN && price > maxN) {
      filteredOut.push({ card: car, priceJpy: price, reason: `price \xA5${price.toLocaleString()} exceeds max \xA5${maxN.toLocaleString()}` });
      return;
    }
    kept.push({ car, price, index });
  });
  if (mode !== "source") {
    kept.sort((a, b) => {
      if (a.price === null && b.price === null) return a.index - b.index;
      if (a.price === null) return 1;
      if (b.price === null) return -1;
      if (a.price !== b.price) return mode === "price_desc" ? b.price - a.price : a.price - b.price;
      return a.index - b.index;
    });
  }
  return {
    kept: kept.map((x) => x.car),
    filteredOut
  };
}
function llmConfigured() {
  return Boolean(String(process.env.GEMINI_API_KEY || "").trim() || String(process.env.OPENAI_API_KEY || "").trim());
}
async function askLlm({ system, messages, json = false, maxTokens = 2048, timeoutMs = 2e4 } = {}) {
  const geminiKey = String(process.env.GEMINI_API_KEY || "").trim();
  const openaiKey = String(process.env.OPENAI_API_KEY || "").trim();
  if (!geminiKey && !openaiKey) throw new Error("no LLM key configured");
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const start = Date.now();
  try {
    if (geminiKey) {
      const model2 = String(process.env.GEMINI_MODEL || "gemini-3.8-flash");
      const body = {
        contents: (messages || []).map((m) => ({
          role: m.role === "assistant" ? "model" : "user",
          parts: [{ text: String(m.content || "") }]
        })),
        generationConfig: { temperature: 0.3, maxOutputTokens: maxTokens, ...json ? { responseMimeType: "application/json" } : {} }
      };
      if (system) body.systemInstruction = { parts: [{ text: system }] };
      const res2 = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + model2 + ":generateContent", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": geminiKey },
        body: JSON.stringify(body),
        signal: ctrl.signal
      });
      const data2 = await res2.json().catch(() => ({}));
      if (!res2.ok) throw new Error("gemini HTTP " + res2.status + " for model " + model2 + (data2?.error?.message ? " \u2014 " + data2.error.message : ""));
      const text2 = (data2?.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("").trim();
      if (!text2) throw new Error("gemini returned no text");
      return { text: text2, via: "gemini", model: model2, durationMs: Date.now() - start };
    }
    const model = String(process.env.OPENAI_MODEL || "gpt-4o-mini");
    const msgs = [];
    if (system) msgs.push({ role: "system", content: system });
    for (const m of messages || []) msgs.push({ role: m.role === "assistant" ? "assistant" : "user", content: String(m.content || "") });
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + openaiKey },
      body: JSON.stringify({ model, messages: msgs, temperature: 0.3, max_tokens: maxTokens, ...json ? { response_format: { type: "json_object" } } : {} }),
      signal: ctrl.signal
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error("openai HTTP " + res.status + " for model " + model + (data?.error?.message ? " \u2014 " + data.error.message : ""));
    const text = String(data?.choices?.[0]?.message?.content || "").trim();
    if (!text) throw new Error("openai returned no text");
    return { text, via: "openai", model, durationMs: Date.now() - start };
  } catch (e) {
    throw new Error(e.name === "AbortError" || /abort/i.test(e.message || "") ? "LLM timed out after " + timeoutMs + "ms" : e.message || "LLM call failed");
  } finally {
    clearTimeout(timer);
  }
}
function parseJsonArray(text) {
  let s = String(text || "").trim();
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) s = fence[1].trim();
  const first = s.indexOf("[");
  const last = s.lastIndexOf("]");
  if (first < 0 || last <= first) return null;
  try {
    return JSON.parse(s.slice(first, last + 1));
  } catch {
    return null;
  }
}
var NL = String.fromCharCode(10);
var FUEL_VALUES = new Set(Object.values(FUEL_MAP));
var BODY_VALUES = new Set(Object.values(BODY_MAP));
function canonFrom(values, v) {
  const s = String(v || "").trim();
  return values.has(s) ? s : null;
}
function intInRange(v, lo, hi) {
  const n = Number(v);
  return Number.isInteger(n) && n >= lo && n <= hi ? n : null;
}
function normalizeLlmCard(item, stock, src, baseUrl) {
  if (!item || typeof item !== "object") return null;
  const title = stripTags(item.title || "").replace(/\s+/g, " ").trim() || null;
  let url = null;
  try {
    if (typeof item.url === "string" && /\/spread\//.test(item.url) && /^https?:\/\//.test(item.url)) {
      url = new URL(item.url, baseUrl).href;
    }
  } catch {
  }
  if (!url) url = detailUrlFor(stock);
  const make = detectMake(String(item.make || "") + " " + String(title || "")) || null;
  const model = make ? detectModel(String(item.model || "") || title || "", make) || (item.model ? String(item.model).slice(0, 60) : null) : null;
  const year = intInRange(item.year, 1900, 2100);
  const km = kmToNumber(item.km) || (typeof item.km === "string" && /^\d{3,7}$/.test(item.km.replace(/[\s,]/g, "")) ? item.km.replace(/[\s,]/g, "") : null);
  const priceJpy = priceTextToYen(item.price);
  const images = [];
  for (const u of Array.isArray(item.images) ? item.images : []) {
    if (typeof u !== "string" || !/^https:\/\/picture1\.goo-net\.com\//.test(u)) continue;
    if (u.includes("/shop/") || /\/[PS]\//.test(u)) continue;
    if (!src.includes(u)) continue;
    if (!images.includes(u)) images.push(u);
  }
  if (!title && !make && !priceJpy) return null;
  return {
    goonet_id: stock,
    stock_no: stock,
    make: make || "Unknown",
    model,
    title,
    url,
    year,
    km,
    price_jpy: priceJpy,
    price_usd: yenToUsd(priceJpy),
    price: usdText(yenToUsd(priceJpy)),
    image: images[0] || null,
    images: extendGallery(images),
    photo_count: images.length,
    tr: item.tr ? String(item.tr).trim().slice(0, 12) : null,
    eng: item.eng ? formatEngine(item.eng) : null,
    fuel: detectFuel(item.fuel) || canonFrom(FUEL_VALUES, item.fuel),
    body: detectBody(item.body) || canonFrom(BODY_VALUES, item.body),
    location: detectPrefecture(item.location) || (item.location ? String(item.location).trim().slice(0, 60) : null),
    via_llm: true
  };
}
function buildLlmCardWindows(html, { maxChars = 12e4, maxWindows = 14, before = 1200, after: after2 = 2600 } = {}) {
  const s = String(html || "");
  if (!s) return "";
  const links = scanCarLinks(s);
  const parts = [];
  parts.push("<!-- PAGE HEAD -->" + NL + s.slice(0, Math.min(1500, s.length)));
  const structured = parseJsonLdCarItems(s);
  if (structured.length) {
    const lines = structured.slice(0, 80).map((i) => JSON.stringify({
      stock: i.stock,
      url: i.url,
      title: i.title,
      image: i.image,
      position: i.position
    }));
    parts.push("<!-- structured-data ItemList entries (parsed from the page; a field that is not listed here is not in the page \u2014 do not invent it) -->" + NL + lines.join(NL));
  }
  const windows = [];
  const seen = /* @__PURE__ */ new Set();
  for (const a of links.dom) {
    if (seen.has(a.stock)) continue;
    seen.add(a.stock);
    windows.push([Math.max(0, a.pos - before), Math.min(s.length, a.innerEnd + after2)]);
    if (windows.length >= maxWindows) break;
  }
  windows.sort((x, y) => x[0] - y[0]);
  const merged = [];
  for (const w of windows) {
    const last = merged[merged.length - 1];
    if (last && w[0] <= last[1]) last[1] = Math.max(last[1], w[1]);
    else merged.push([...w]);
  }
  for (const [a, b] of merged) parts.push("<!-- CARD MARKUP -->" + NL + s.slice(a, b));
  let out = parts.join(NL + NL);
  if (out.length > maxChars) out = out.slice(0, maxChars) + NL + "<!-- [payload truncated for extraction] -->";
  return out;
}
async function extractCardsWithLlm(html, { baseUrl = DEFAULT_SEARCH_URL, timeoutMs = 25e3, maxChars = 12e4 } = {}) {
  if (!llmConfigured()) return { cards: [], via: null, model: null, skipped: "no-llm-key" };
  const src = String(html || "");
  const payload = buildLlmCardWindows(src, { maxChars });
  const system = 'You are a data-extraction engine for a Japanese used-car listing page (goo-net). Extract the car cards from the raw HTML you are given and reply with ONLY a JSON array \u2014 no markdown fences, no commentary. Each element is an object with exactly these keys: stock (string, the id from /usedcar/spread/goo/N/<stock>.html links), make (string), model (string or null), title (string), url (string, the card\u2019s spread URL), year (integer or null), km (string such as "47000" or "4.7\u4E07km", or null), price (string exactly as printed, e.g. "199.9\u4E07\u5186" or "\uFFE51,999,000", or null), fuel (string or null), body (string or null), location (Japanese prefecture or null), images (array of picture1.goo-net.com URLs that appear in the HTML for this card, in order). Only include a car whose spread link is present in the HTML. Never invent a value \u2014 use null for anything the HTML does not state. Only use image URLs that literally appear in the HTML.';
  let via = null, model = null;
  try {
    const r = await askLlm({
      system,
      messages: [{ role: "user", content: "Extract the car cards from these bounded excerpts of a goo-net listing page (page head, structured-data entries, then card markup):\n\n" + payload }],
      json: true,
      maxTokens: 8e3,
      timeoutMs
    });
    via = r.via;
    model = r.model;
    const arr = parseJsonArray(r.text);
    if (!Array.isArray(arr)) return { cards: [], via, model, error: "LLM reply was not a JSON array" };
    const cards = [];
    const seen = /* @__PURE__ */ new Set();
    for (const item of arr) {
      if (!item || typeof item !== "object") continue;
      const stock = String(item.stock || extractStockFromUrl(item.url) || "").trim();
      if (!stock || seen.has(stock)) continue;
      seen.add(stock);
      const card = normalizeLlmCard(item, stock, src, baseUrl);
      if (card) cards.push(card);
      if (cards.length >= 50) break;
    }
    return cards.length ? { cards, via, model } : { cards, via, model, error: "no valid cards extracted" };
  } catch (e) {
    return { cards: [], via, model, error: e.message || "LLM call failed" };
  }
}

// scripts/deliverables/car-scraper.entry.mjs
var GOONET_ADAPTER = {
  id: "goo-net",
  label: "Goo-net Exchange (Japan used cars, English, FOB prices)",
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
  detailUrl: (car) => car.url || detailUrlFor(car),
  priceJpy: (car) => carPriceJpy(car)
};
var ADAPTER_REQUIRED = ["id", "listingUrl", "pageUrl", "parseListing", "parseDetail", "detailUrl"];
var cardsFrom = (parsed) => {
  if (Array.isArray(parsed)) return parsed;
  if (Array.isArray(parsed?.cars)) return parsed.cars;
  if (Array.isArray(parsed?.cards)) return parsed.cards;
  return [];
};
var sleep = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms)));
var stamp = (d = /* @__PURE__ */ new Date()) => d.toISOString().slice(0, 10);
var pad = (s, n) => String(s ?? "").slice(0, Math.max(0, n - 1)).padEnd(n);
var num = (v, dflt = null) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : dflt;
};
function usage() {
  return `
AR7 car scraper \u2014 crawl a car listing site, export every car to JSON + CSV.

  node car-scraper.mjs [options]

Options
  --search <url>       Listing / search URL to start from.
                       Default: the goo-net Exchange price search (\xA51M\u20133M band).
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
  const out = { flags: /* @__PURE__ */ new Set(), values: {} };
  const takesValue = /* @__PURE__ */ new Set([
    "search",
    "pages",
    "max-cars",
    "min-photos",
    "min-year",
    "max-price",
    "min-price",
    "sort",
    "delay",
    "out",
    "format",
    "adapter",
    "from-html",
    "detail-html"
  ]);
  for (let i = 0; i < argv.length; i++) {
    const raw = argv[i];
    if (!raw.startsWith("--")) continue;
    const key = raw.slice(2);
    if (takesValue.has(key)) {
      const next = argv[i + 1];
      if (next === void 0 || next.startsWith("--")) throw new Error(`--${key} needs a value`);
      out.values[key] = next;
      i++;
    } else {
      out.flags.add(key);
    }
  }
  return out;
}
function csvCell(value) {
  const s = value === null || value === void 0 ? "" : String(value);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
var CSV_COLUMNS = [
  ["stock_no", (c) => c.stock_no || c.goonet_id || ""],
  ["make", (c) => c.make || ""],
  ["model", (c) => c.model || ""],
  ["title", (c) => c.title || ""],
  ["year", (c) => c.year ?? ""],
  ["mileage_km", (c) => c.km ?? ""],
  ["fuel", (c) => c.fuel || ""],
  ["body", (c) => c.body || ""],
  ["transmission", (c) => c.tr || ""],
  ["drive", (c) => c.drv || ""],
  ["steering", (c) => c.st || ""],
  ["engine_cc", (c) => c.eng || ""],
  ["seats", (c) => c.seats ?? ""],
  ["colour", (c) => c.col || ""],
  ["location", (c) => c.location || ""],
  ["price_jpy", (c) => c.price_jpy ?? ""],
  ["price_usd", (c) => c.price_usd ?? ""],
  ["price_display", (c) => c.price || ""],
  ["photo_count", (c) => c.photo_count ?? (c.images || []).length],
  ["cover_image", (c) => c.image || ""],
  ["detail_url", (c) => c.url || ""],
  ["gallery", (c) => (c.images || []).join(" | ")],
  ["grade", (c) => c.grade || ""],
  ["repair_history", (c) => c.repair_history || ""],
  ["quality_score", (c) => c.quality?.score ?? ""],
  ["quality_reasons", (c) => (c.quality?.reasons || []).join("; ")],
  ["listed_at", (c) => c.listed_at || c.created_at || ""]
];
function toCsv(rows) {
  const head = CSV_COLUMNS.map(([name]) => name).join(",");
  const body = rows.map((row) => CSV_COLUMNS.map(([, get]) => csvCell(get(row))).join(","));
  return [head, ...body].join("\n") + "\n";
}
async function loadAdapter(file) {
  if (!file) return GOONET_ADAPTER;
  const abs = path.isAbsolute(file) ? file : path.resolve(process.cwd(), file);
  if (!fs.existsSync(abs)) throw new Error(`Adapter not found: ${abs}`);
  const mod = await import(pathToFileURL(abs).href);
  const adapter = mod.default || mod.adapter || mod.ADAPTER;
  if (!adapter || typeof adapter !== "object") {
    throw new Error(`${abs} must export a default adapter object (see the porting guide).`);
  }
  const missing = ADAPTER_REQUIRED.filter((k) => !adapter[k]);
  if (missing.length) throw new Error(`Adapter ${abs} is missing: ${missing.join(", ")}`);
  return {
    merge: (card, detail) => ({ ...card, ...detail }),
    quality: (car) => ({ pass: true, score: null, reasons: [], photo_count: (car.images || []).length }),
    priceJpy: (car) => num(car.price_jpy ?? car.price, null),
    ...adapter
  };
}
async function readListingPage({ adapter, url, opts, log }) {
  const fetched = await fetchPage(url, {
    purpose: "listing",
    timeoutMs: num(opts.timeoutListing, 15e3)
  });
  if (!fetched.ok) {
    const failure = classifyListingFailure(fetched);
    return {
      cards: [],
      error: `HTTP ${fetched.status || "network"}${failure ? ` (${failure.kind}${failure.transient ? ", transient" : ", not transient"})` : ""}`,
      diagnostics: fetched.diagnostics || null
    };
  }
  const parsed = adapter.parseListing(fetched.html || "", url) || {};
  let cards = cardsFrom(parsed);
  let via = "parser";
  if (!cards.length && opts.llm && llmConfigured()) {
    const llm = await extractCardsWithLlm(fetched.html || "", { baseUrl: url });
    if (llm.cards?.length) {
      cards = llm.cards;
      via = `llm:${llm.via || "unknown"}${llm.model ? `/${llm.model}` : ""}`;
      log(`  markup rescue: parser found 0 cards, LLM extracted ${cards.length}`);
    } else if (llm.error) {
      log(`  markup rescue failed: ${llm.error}`);
    }
  }
  if (!cards.length) {
    const diag = pageDiagnostics(fetched.html || "", fetched.meta || null);
    return {
      cards: [],
      error: "page fetched but no cars parsed (markup may have changed)",
      diagnostics: fetched.diagnostics || null,
      parseStatus: diag?.parseStatus || null
    };
  }
  return { cards, via, diagnostics: fetched.diagnostics || null };
}
async function crawl(opts, adapter, log) {
  const searchUrl = translateSearchUrl(opts.search || adapter.listingUrl) || adapter.listingUrl;
  const bounded = applyExchangePriceFilter(searchUrl, { maxPriceJpy: opts.maxPrice, minPriceJpy: opts.minPrice });
  if (opts.fromHtml) {
    const html = fs.readFileSync(opts.fromHtml, "utf8");
    const parsed = adapter.parseListing(html, opts.base || bounded) || {};
    const cards = cardsFrom(parsed);
    log(`offline: parsed ${cards.length} card(s) from ${path.basename(opts.fromHtml)}`);
    return { cars: cards, searchUrl: opts.base || bounded, pagesRead: 1, problems: [], offline: true };
  }
  const cars = [];
  const problems = [];
  const seen = /* @__PURE__ */ new Set();
  for (let page = opts.startPage; page < opts.startPage + opts.pages; page++) {
    if (cars.length >= opts.maxCars) break;
    const url = adapter.pageUrl(bounded, page);
    log(`page ${page}: ${url}`);
    const result = await readListingPage({ adapter, url, opts, log });
    if (result.error) {
      problems.push(`page ${page}: ${result.error}`);
      log(`  ${result.error}`);
      if (page === opts.startPage && adapter.fallbackUrl && bounded !== adapter.fallbackUrl && !opts.quiet) {
        log("  retrying with the fallback search URL");
        const rescue = await readListingPage({ adapter, url: adapter.pageUrl(adapter.fallbackUrl, 1), opts, log });
        if (rescue.cards.length) {
          for (const card of rescue.cards) {
            const key = String(card.stock_no || card.goonet_id || card.url || "");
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
      const key = String(card.stock_no || card.goonet_id || card.url || "");
      if (!key || seen.has(key)) continue;
      seen.add(key);
      fresh.push(card);
      added++;
      if (cars.length + fresh.length >= opts.maxCars) break;
    }
    cars.push(...fresh);
    log(`  ${result.cards.length} card(s) parsed (${result.via}), ${added} new`);
    if (!fresh.length) break;
    if (page < opts.startPage + opts.pages - 1) await sleep(opts.delay);
  }
  return { cars, searchUrl: bounded, pagesRead: opts.pages, problems, offline: false };
}
async function enrich(cars, adapter, opts, log) {
  const enriched = [];
  const failures = [];
  for (let i = 0; i < cars.length; i++) {
    const card = cars[i];
    const url = adapter.detailUrl(card);
    if (!url) {
      enriched.push({ ...card, detail_error: "no detail URL on the card" });
      continue;
    }
    const fetched = await fetchPage(url, { purpose: "detail", timeoutMs: num(opts.timeoutDetail, 12e3) });
    if (!fetched.ok) {
      failures.push({ stock_no: card.stock_no || card.goonet_id || null, url, status: fetched.status || 0 });
      enriched.push({ ...card, detail_error: `HTTP ${fetched.status || "network"}` });
    } else {
      const detail = adapter.parseDetail(fetched.html || "", url);
      const merged = adapter.merge(card, detail) || card;
      enriched.push({ ...merged, detail_url: url, detail_error: null });
    }
    if (!opts.quiet) process.stdout.write(`\r  details ${i + 1}/${cars.length}`);
    if (i < cars.length - 1) await sleep(opts.delay);
  }
  if (!opts.quiet && cars.length) process.stdout.write("\n");
  return { cars: enriched, failures };
}
async function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  if (args.flags.has("help") || args.flags.has("h")) {
    console.log(usage());
    return { state: "help" };
  }
  const quiet = args.flags.has("quiet");
  const log = quiet ? () => {
  } : (...a) => console.log(...a);
  const opts = {
    search: args.values.search || null,
    base: args.values.base || null,
    pages: Math.max(1, Math.min(50, num(args.values.pages, 1))),
    startPage: Math.max(1, num(args.values["start-page"], 1)),
    maxCars: Math.max(1, Math.min(500, num(args.values["max-cars"], 40))),
    minPhotos: Math.max(0, num(args.values["min-photos"], 6)),
    minYear: num(args.values["min-year"], 2e3),
    maxPrice: num(args.values["max-price"], null),
    minPrice: num(args.values["min-price"], null),
    sort: String(args.values.sort || "price_asc"),
    delay: Math.max(0, num(args.values.delay, 1200)),
    out: args.values.out || "ar7-car-export",
    format: String(args.values.format || "json,csv").split(",").map((s) => s.trim()).filter(Boolean),
    details: !args.flags.has("no-detail"),
    qualityGate: !args.flags.has("no-quality-gate"),
    llm: args.flags.has("llm"),
    dryRun: args.flags.has("dry-run"),
    fromHtml: args.values["from-html"] || null,
    detailHtml: args.values["detail-html"] || null,
    quiet
  };
  const adapter = await loadAdapter(args.values.adapter);
  log(`AR7 car scraper \u2014 adapter: ${adapter.id} (${adapter.label || "no label"})`);
  const started = Date.now();
  const crawled = await crawl(opts, adapter, log);
  let cars = crawled.cars;
  let detailFailures = [];
  if (opts.detailHtml && cars.length) {
    const html = fs.readFileSync(opts.detailHtml, "utf8");
    const detail = adapter.parseDetail(html, adapter.detailUrl(cars[0]) || crawled.searchUrl);
    cars = [{ ...adapter.merge(cars[0], detail), detail_error: null }, ...cars.slice(1)];
    log(`offline: merged ${path.basename(opts.detailHtml)} into the first car`);
  } else if (opts.details && !crawled.offline && cars.length) {
    const result = await enrich(cars, adapter, opts, log);
    cars = result.cars;
    detailFailures = result.failures;
  }
  const kept = [];
  const skipped = [];
  for (const car of cars) {
    const quality = adapter.quality(car, { minPhotos: opts.minPhotos, minYear: opts.minYear });
    const record = { ...car, quality };
    if (!opts.qualityGate || quality.pass) kept.push(record);
    else skipped.push({ stock_no: record.stock_no || record.goonet_id || null, url: record.url || null, reasons: quality.reasons, score: quality.score });
  }
  const { kept: priced } = filterAndSortCarsByPrice(kept, {
    maxPriceJpy: opts.maxPrice,
    minPriceJpy: opts.minPrice,
    sort: opts.sort === "none" ? "none" : opts.sort,
    jpyUsdRate: num(process.env.JPY_USD_RATE, 68e-4)
  });
  const finalCars = priced.map((car) => {
    const jpy = adapter.priceJpy(car) ?? car.price_jpy ?? null;
    return {
      ...car,
      price_jpy: jpy,
      price_usd: car.price_usd ?? yenToUsd(jpy, num(process.env.JPY_USD_RATE, 68e-4)),
      price: car.price || usdText(yenToUsd(jpy, num(process.env.JPY_USD_RATE, 68e-4))),
      images: (car.images || []).filter(Boolean),
      photo_count: (car.images || []).filter(Boolean).length
    };
  });
  const report = {
    generated_at: (/* @__PURE__ */ new Date()).toISOString(),
    adapter: adapter.id,
    user_agent: UA,
    search_url: crawled.searchUrl,
    pages_read: crawled.pagesRead,
    detail_pages_read: opts.details && !crawled.offline ? cars.length : 0,
    quality_gate: opts.qualityGate ? { min_photos: opts.minPhotos, min_year: opts.minYear } : "off",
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
  if (!opts.dryRun) {
    const dir = path.resolve(process.cwd(), opts.out);
    fs.mkdirSync(dir, { recursive: true });
    const base = path.join(dir, `cars-${stamp()}`);
    if (opts.format.includes("json")) {
      fs.writeFileSync(`${base}.json`, JSON.stringify(report, null, 2));
      log(`wrote ${path.relative(process.cwd(), `${base}.json`)}`);
    }
    if (opts.format.includes("csv") && finalCars.length) {
      fs.writeFileSync(`${base}.csv`, toCsv(finalCars));
      log(`wrote ${path.relative(process.cwd(), `${base}.csv`)}`);
    }
    fs.writeFileSync(path.join(dir, "cars-latest.json"), JSON.stringify(report, null, 2));
  }
  if (!quiet && finalCars.length) {
    console.log("");
    console.log(pad("STOCK", 22) + pad("CAR", 30) + pad("YEAR", 6) + pad("KM", 10) + pad("PRICE", 16) + "PICS");
    for (const car of finalCars.slice(0, 40)) {
      const name = [car.make, car.model].filter(Boolean).join(" ") || car.title || "";
      console.log(
        pad(car.stock_no || car.goonet_id, 22) + pad(name, 30) + pad(car.year ?? "\u2014", 6) + pad(car.km ? Number(String(car.km).replace(/[^0-9]/g, "")).toLocaleString("en-US") : "\u2014", 10) + pad(car.price || "price on request", 16) + (car.photo_count ?? 0)
      );
    }
  }
  const secs = ((Date.now() - started) / 1e3).toFixed(1);
  console.log("");
  console.log(`exported ${finalCars.length} car(s) of ${cars.length} parsed` + (skipped.length ? `, ${skipped.length} skipped by the quality gate` : "") + (detailFailures.length ? `, ${detailFailures.length} detail page(s) unreadable` : "") + ` \u2014 ${secs}s`);
  if (skipped.length && !quiet) {
    for (const row of skipped.slice(0, 10)) console.log(`  skipped ${row.stock_no || row.url}: ${row.reasons.join(", ")}`);
  }
  if (crawled.problems.length && !quiet) {
    for (const p of crawled.problems) console.log(`  problem: ${p}`);
  }
  if (!finalCars.length) {
    if (cars.length) {
      console.log(`Nothing was exported: all ${cars.length} parsed car(s) failed the quality gate (min ${opts.minPhotos} photos, model year ${opts.minYear}+). Lower --min-photos, or pass --no-quality-gate to export them anyway \u2014 the reasons are listed above and in the report file.`);
    } else {
      console.log("Nothing was parsed. Re-run with --llm, or check the search URL and the adapter against a saved page (--from-html).");
    }
    return { state: "empty", report };
  }
  return { state: "ok", report };
}
var isMain = (() => {
  try {
    return import.meta.url === pathToFileURL(process.argv[1] || "").href;
  } catch {
    return false;
  }
})();
if (isMain) {
  main().then((r) => {
    if (r?.state === "empty") process.exitCode = 2;
  }).catch((err) => {
    console.error(`
car-scraper failed: ${err.message}
`);
    if (process.env.DEBUG) console.error(err);
    process.exitCode = 1;
  });
}
export {
  GOONET_ADAPTER,
  main
};
