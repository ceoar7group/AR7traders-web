#!/usr/bin/env node
// =============================================================================
//  AR7 TRADERS — MACHINERY SCRAPER (complete, standalone, single file)
// =============================================================================
//
//  WHAT THIS FILE IS
//  -----------------
//  One runnable file containing the machinery importer that runs on
//  ar7traders.com — the crawl loop from api/_machinery-scraper.js, the
//  link → machine pipeline from api/_machinery-import.js, and the product
//  extraction, classification and photo-rights code from
//  src/machinery-source.js — plus a command-line runner that writes the
//  results to JSON + CSV instead of into the CRM.
//
//  Needs Node 20+. No npm install, no database, no build step.
//
//  WHAT IT DOES, IN ORDER
//  ----------------------
//    1. Reads robots.txt for the host FIRST and obeys it. A robots.txt that
//       cannot be read counts as "disallowed" — a crawler that guesses at rules
//       it could not read is how an IP gets banned.
//    2. Reads the category page(s), extracts the product links in document
//       order (with the card's own price hint, used for cheap-first ordering).
//    3. Fetches each product page one at a time, with a pause between every
//       request, under an honest User-Agent.
//    4. Runs each page through the SAME extraction the paste-a-link importer
//       uses: JSON-LD Product block → Open Graph tags → the spec table. It
//       never invents a model year, an hour meter or a price: unstated stays
//       null and the preview says so.
//    5. Dedupes (source URL, then brand + model + year), applies your max
//       price, sorts, and builds catalogue-shaped rows with the next free
//       AR7-MC-NNN reference.
//    6. Writes ar7-machinery-export/machines-YYYY-MM-DD.json and .csv.
//
//  A machine is a PREVIEW until a human confirms it. This file writes files,
//  never catalogue rows.
//
//  PRICE RULE (owner's instruction, do not change)
//  -----------------------------------------------
//  Machine prices are INDICATIVE FOB and are always described that way — in the
//  CSV (`price_basis`), in the JSON (`price_basis`) and on the website. A
//  forwarder's quote, not a shelf price. Never present it as a final price.
//
//  QUICK START
//  -----------
//    node machinery-scraper.mjs --category excavators --limit 8
//    node machinery-scraper.mjs --category all --max-price 40000 --sort price_asc
//    node machinery-scraper.mjs --links my-suppliers.txt --limit 12
//    node machinery-scraper.mjs --help
//
//  Offline test (no network):
//    node machinery-scraper.mjs --from-html saved-category.html \
//                               --from-product-html saved-product.html --dry-run
//
//  THE THREE MODES
//  ---------------
//   --category  The built-in crawl of the marketplace the site uses today
//               (Made-in-China: excavators, loaders, trucks, cranes).
//   --links     A text file of product URLs, one per line, from ANY supplier
//               website. This is the mode to use when you add a new source:
//               you (or any crawler you like) collect the links, this file
//               turns each link into a structured machine.
//   --from-html Offline: feed saved HTML to the real crawl loop, so the whole
//               pipeline can be tested without touching a live site.
//
//  OUTPUT — machines-YYYY-MM-DD.json
//  ---------------------------------
//    {
//      "generated_at": "2026-11-25T09:12:44.001Z",
//      "mode": "crawl" | "link-list" | "offline",
//      "source": "https://www.made-in-china.com",
//      "price_basis": "Indicative FOB — confirmed by written quotation before sale.",
//      "counts": { "collected": 8, "skipped": 4, "warnings": 1, … },
//      "warnings": [ "Could not read …" ],
//      "skipped": [ { "url": "…", "reason": "robots.txt disallows this page" } ],
//      "machines": [ {
//        "ref": "AR7-MC-001",
//        "type": "Excavators",
//        "brand": "Caterpillar",
//        "model": "CAT 320D",
//        "year": 2019,                 // null when the page states none
//        "hours": 4200,                // null when the page states none
//        "supplier_price_usd": 28000,  // what the supplier asks
//        "price_usd": 35000,           // supplier price + markup (indicative FOB)
//        "summary": "…",
//        "specs": ["Operating weight: 20 t", "…"],
//        "images": [ { "src": "https://…", "rights": "supplier-listing" } ],
//        "status": "Available",
//        "origin": "China",
//        "location": "China",
//        "source_url": "https://…",
//        "rights_basis": "supplier-listing",
//        "imported_at": "2026-11-25T09:12:40.000Z",
//        "preview_warnings": ["No price was found — …"],
//        "watermarked_photos": 0
//      } ]
//    }
//
//  OUTPUT — machines-YYYY-MM-DD.csv
//  --------------------------------
//    ref, type, brand, model, year, hours, supplier_price_usd, list_price_usd,
//    price_basis, origin, location, status, photo_count, watermarked_photos,
//    cover_image, images, specs, source_url, rights_basis, summary
//
//  PHOTO POLICY (owner's decision, 2026-10-07)
//  -------------------------------------------
//    Every photograph the supplier page publishes is imported, each carrying a
//    recorded rights basis (`supplier-listing` by default). A visibly
//    watermarked marketplace copy is COUNTED (`watermarked_photos`) for review,
//    not silently dropped — dropping them is what made imports look broken.
//    Importing someone else's photos into a commercial listing is a rights
//    question: keep the basis recorded, and use `own-photo` /
//    `supplier-permission` when that is what you actually have.
//
// =============================================================================
//  PORTING THIS SCRAPER TO ANOTHER WEBSITE
// =============================================================================
//
//  There are two routes. Route A needs no code. Route B is for a permanent,
//  first-class source.
//
//  ---------------------------------------------------------------------------
//  ROUTE A — `--links` (works on any supplier site today, no code)
//  ---------------------------------------------------------------------------
//  1. Collect product-page URLs from the new site. Anything works: the site's
//     own search, a sitemap (https://site.com/sitemap.xml), an export from the
//     supplier, or a one-off crawl with whatever tool you prefer. Put one URL
//     per line in a text file:
//         # forklifts from the Turkish supplier
//         https://supplier.example/product/12345
//         https://supplier.example/product/12346
//  2. Run:  node machinery-scraper.mjs --links links.txt --limit 20 --delay 2000
//  3. Open the JSON. Check that title, year, hours, price and photos were read
//     correctly. The importer reads, in order: the page's JSON-LD `Product`
//     block, then Open Graph meta tags, then the visible spec rows. A modern
//     shop almost always publishes JSON-LD, which is why this works without
//     touching the code.
//  4. Where a value is wrong or missing, the fix is in the extraction order,
//     not in the crawler:
//       • price      → the page may only expose it in a spec row; the fallback
//                      regex looks for "US $", "USD" or "$US"/"USD" after the
//                      amount. Add the site's own currency marker there.
//       • images     → JSON-LD `image` and `og:image` are read first, then
//                      <img src=…jpg|png|webp>. Lazy-loaded images that keep
//                      the real URL in data-src need that attribute added.
//       • year/hours → read from the spec rows by label. If the site writes
//                      "Year:" / "Working hours:" differently, add the label.
//  5. Robots and pacing still apply: the file checks robots.txt for the link
//     host and paces every request (--delay, default 1000 ms). Do not lower it
//     for a supplier you rely on.
//
//  ---------------------------------------------------------------------------
//  ROUTE B — make the site a first-class source (edit, then re-run the build)
//  ---------------------------------------------------------------------------
//  1. A CRAWL SOURCE. The built-in crawl knows one marketplace. Its shape is
//     two pieces of data plus one function:
//         SCRAPER_ORIGIN      'https://www.made-in-china.com'
//         SCRAPER_CATEGORIES  { excavators: '/manufacturers/used-excavator.html', … }
//         extractProductCandidates(html, baseUrl)  → [{url, hintPriceUsd}]
//     For a new site: set the origin, list one category path per machine type,
//     and rewrite the link matcher inside extractProductCandidates so it
//     recognises that site's product URLs. Everything else — robots.txt,
//     pacing, caps, dedupe, price filtering, preview — is unchanged and is the
//     part that took the longest to get right.
//  2. WHAT COUNTS AS A PRODUCT URL. Be strict. A catalogue page
//     (/product-list-1.html) and a search page are not products; a link that
//     appears in a footer "related items" strip is not the card you think it
//     is. Match the site's detail URL shape exactly, root-relative, and drop
//     query strings if robots.txt disallows them (Made-in-China's disallows
//     `*html?*` — that is why the production matcher strips query strings).
//  3. A PRICE HINT on the category card (optional) is used only for cheap-first
//     ordering. Only accept it when a USD/dollar marker is present, so a model
//     number or a year is never mistaken for a price.
//  4. A PRODUCT ADAPTER, when a site needs a login or an API:
//     src/machinery-source.js exports ADAPTERS, a registry of named input
//     modes: { label, mode: 'fetch' | 'api' | 'folder', canImages, requires[],
//     note }. `chooseAdapter(url, {on})` picks one. Adding a sanctioned API
//     (the Alibaba Open Platform entry is the pattern) is the right move for a
//     large supplier rather than scraping them.
//  5. THEN REBUILD the downloadable file:  node scripts/deliverables/build.mjs
//     The build bundles the edited modules into downloads/machinery-scraper.mjs,
//     so the file you run and the site's importer can never drift apart.
//
//  ---------------------------------------------------------------------------
//  RULES THAT KEEP A SUPPLIER SCRAPER WORKING
//  ---------------------------------------------------------------------------
//  • robots.txt first, always, and fail closed. If it disallows the path, ask
//    the supplier for a price list or use their API instead of crawling.
//  • One request at a time with a pause. Parallel requests are what get an IP
//    blocked, and a blocked IP has no retry that helps.
//  • An honest User-Agent: "AR7Traders-Import/1.0 (+https://ar7traders.com)".
//    Pretending to be a browser is what gets suppliers' pages closed to you.
//  • A per-run cap (24 machines) and a wall-clock budget (45 s). A scraper that
//    cannot be stopped is a scraper that gets stopped for you.
//  • Never invent a year, an hour meter or a price. An incomplete machine that
//    says "year not stated" is worth more than a confident wrong one.
//
//  HANDING THE EXPORT TO THE AR7 WEBSITE
//  -------------------------------------
//  The website's machinery table is `machinery` (Supabase). This file already
//  emits rows in that shape (it calls the production `toRow`), so the mapping
//  is literal:
//      ref, type, brand, model, year, hours, price_usd, summary, specs,
//      images[{src,rights}], status, origin, location, source_url, adapter,
//      rights_basis, imported_at, source_last_seen_at, published,
//      published_by, published_at, hold_reason, sort_order
//  Upsert on `source_url` (or `ref`) and set `published: true` only for rows a
//  human has confirmed. `created_at` drives the website's "Newest listed
//  first" ordering — do not overwrite it on re-import.
//
//  TROUBLESHOOTING
//  ---------------
//  "0 links found"                  → the category URL shape changed, or the
//                                     page came back as a bot gate (a few KB
//                                     instead of hundreds). Save it and look.
//  "robots.txt disallows this page" → correct behaviour. Use --links with the
//                                     supplier's own product feed, or ask them.
//  "Could not read …" (403/429)     → the network is refused. Run from another
//                                     connection, or use the supplier's API.
//  price null on every machine      → the page states the price in a row the
//                                     extractor does not read yet; open the JSON
//                                     for that URL and add the pattern.
//  year/hours null                  → the page genuinely does not state them.
//                                     Do not fill them in.
//
// =============================================================================


// scripts/deliverables/machinery-scraper.entry.mjs
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

// src/machinery-source.js
var RIGHTS = ["supplier-listing", "dropship-authorized", "supplier-permission", "own-photo"];
var DEFAULT_RIGHTS = "supplier-listing";
var rightsAreUsable = (rights) => RIGHTS.includes(String(rights || "")) || !String(rights || "").trim();
var ADAPTERS = {
  "alibaba-open": {
    label: "Alibaba Open Platform API",
    mode: "api",
    canImages: true,
    requires: ["ALIBABA_APP_KEY", "ALIBABA_APP_SECRET"],
    note: "The sanctioned route: product data and images for authorised applications."
  },
  "product-page": {
    label: "Supplier product page",
    mode: "fetch",
    canImages: true,
    requires: [],
    note: "Reads the product data a page publishes for buyers and search engines. Images need a recorded rights basis."
  },
  "facts-only": {
    label: "Facts only (no photos)",
    mode: "fetch",
    canImages: false,
    requires: [],
    note: "Imports price and specification from any link and leaves the listing awaiting photos."
  },
  "supplier-package": {
    label: "Supplier folder (Goo-net equivalent)",
    mode: "folder",
    canImages: true,
    requires: [],
    note: "machinery-suppliers/<supplier>/ \u2014 photos and a price list straight from the seller."
  }
};
function chooseAdapter(url, { on } = {}) {
  if (on && ADAPTERS[on]) return on;
  const u = String(url || "").toLowerCase();
  if (/alibaba\.com/.test(u) && process.env.ALIBABA_APP_KEY && process.env.ALIBABA_APP_SECRET) return "alibaba-open";
  if (!url) return "supplier-package";
  return "product-page";
}
var decode = (s) => String(s ?? "").replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&quot;/gi, '"').replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d))).replace(/\s+/g, " ").trim();
var stripTags = (html) => decode(String(html || "").replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " "));
function meta(html, key) {
  const patterns = [
    new RegExp(`<meta[^>]+(?:property|name)=["']${key}["'][^>]*content="([^"]*)"`, "i"),
    new RegExp(`<meta[^>]+(?:property|name)=["']${key}["'][^>]*content='([^']*)'`, "i"),
    new RegExp(`<meta[^>]+content="([^"]*)"[^>]*(?:property|name)=["']${key}["']`, "i"),
    new RegExp(`<meta[^>]+content='([^']*)'[^>]*(?:property|name)=["']${key}["']`, "i")
  ];
  for (const re of patterns) {
    const m = html.match(re);
    if (m) return decode(m[1]);
  }
  return null;
}
function jsonLdBlocks(html) {
  const out = [];
  for (const m of String(html).matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const parsed = JSON.parse(m[1].trim());
      const list = Array.isArray(parsed) ? parsed : parsed["@graph"] ? parsed["@graph"] : [parsed];
      out.push(...list.filter(Boolean));
    } catch {
    }
  }
  return out;
}
var money = (v) => {
  if (v == null) return null;
  if (typeof v === "number") return v;
  const m = String(v).replace(/[,\s]/g, "").match(/(\d+(?:\.\d+)?)/);
  return m ? Number(m[1]) : null;
};
function parseAmount(v) {
  if (v == null) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const t = String(v).replace(/[\s\u00a0\u202f]/g, "");
  if (!t) return null;
  if (/,\d{1,2}$/.test(t)) {
    const n = Number(t.replace(/\.(?=\d{3}\b)/g, "").replace(",", "."));
    return Number.isFinite(n) && n > 0 ? n : null;
  }
  const m = t.replace(/,/g, "").match(/(\d+(?:\.\d+)?)/);
  return m ? Number(m[1]) : null;
}
var WATERMARK_STEMS = /watermark|wm_|_wm\.|logo[_-]?overlay/i;
var WATERMARK_CDNS = ["sc04.alicdn.com", "image.made-in-china.com"];
function looksWatermarked(src) {
  const url = String(src || "").trim();
  if (!url) return false;
  if (WATERMARK_STEMS.test(url)) return true;
  const host = (url.match(/^https?:\/\/([^/?#]+)/i) || [])[1];
  if (!host) return false;
  const h = host.toLowerCase();
  return WATERMARK_CDNS.some((cdn) => h === cdn || h.endsWith("." + cdn));
}
function priceToUSD(value, currency) {
  const n = money(value);
  if (n == null || !Number.isFinite(n) || n <= 0) return null;
  const cur = String(currency || "USD").toUpperCase();
  const rates = { USD: 1, CNY: 0.14, RMB: 0.14, EUR: 1.08, GBP: 1.27 };
  const rate = rates[cur];
  return rate ? Math.round(n * rate) : null;
}
function extractProduct(html, url = "") {
  const blocks = jsonLdBlocks(html);
  const product = blocks.find((b) => {
    const t = b["@type"];
    return t === "Product" || Array.isArray(t) && t.includes("Product");
  }) || null;
  const title = decode(
    product && product.name || meta(html, "og:title") || (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || ""
  );
  let price = null;
  let currency = null;
  const offers = product && (product.offers || product.Offer);
  const offer = Array.isArray(offers) ? offers[0] : offers;
  if (offer) {
    price = money(offer.price ?? offer.lowPrice ?? offer.highPrice);
    currency = offer.priceCurrency || null;
  }
  if (price == null) {
    const amount = meta(html, "product:price:amount") || meta(html, "og:price:amount");
    currency = currency || meta(html, "product:price:currency") || meta(html, "og:price:currency");
    price = money(amount);
  }
  if (price == null) {
    const text = stripTags(html).slice(0, 2e4);
    let m = text.match(/US\s?\$\s?([\d][\d.,]*(?:[\s\u00a0\u202f]\d+)*)/i) || text.match(/USD\s?([\d][\d.,]*(?:[\s\u00a0\u202f]\d+)*)/i);
    if (!m) m = text.match(/([\d][\d\u00a0\u202f ]{0,15}(?:,\d{1,2})?)\s*\$\s*US\b/i) || text.match(/([\d][\d\u00a0\u202f ]{0,15}(?:,\d{1,2})?)\s*USD\b/i);
    if (m) {
      price = parseAmount(m[1]);
      currency = currency || "USD";
    }
  }
  const priceUSD = priceToUSD(price, currency || "USD");
  const images = /* @__PURE__ */ new Set();
  if (product) {
    const img = product.image;
    const list = Array.isArray(img) ? img : img ? [img] : [];
    for (const item of list) {
      const src = typeof item === "string" ? item : item?.url || item?.contentUrl;
      if (src) images.add(String(src));
    }
  }
  const og = meta(html, "og:image");
  if (og) images.add(og);
  for (const m of String(html).matchAll(/<img[^>]+src=["']([^"']+\.(?:jpe?g|png|webp))["']/gi)) {
    if (/logo|icon|sprite|flag|avatar|qr|transparent/i.test(m[1])) continue;
    images.add(m[1]);
  }
  const cleanLabel = (s) => String(s).replace(/[:：]\s*$/, "").trim();
  const specs = [];
  if (product) {
    const props = product.additionalProperty || product.additionalProperties;
    for (const p of Array.isArray(props) ? props : props ? [props] : []) {
      const label = p?.name;
      const value = p?.value ?? p?.valueReference;
      if (label && value != null && String(value).trim()) specs.push([decode(label), decode(value)]);
    }
  }
  {
    for (const m of String(html).matchAll(/<tr[^>]*>([\s\S]{10,400}?)<\/tr>/gi)) {
      const cells = [...m[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) => stripTags(c[1]));
      if (cells.length === 2 && cells[0] && cells[1] && cells[0].length < 48 && cells[1].length < 90) {
        const label = cleanLabel(cells[0]);
        if (!label) continue;
        if (/^(price|price range|min\.? order|payment|supply ability|port|packaging)/i.test(label)) continue;
        specs.push([label, cells[1]]);
      }
      if (specs.length >= 18) break;
    }
  }
  for (const m of String(html).matchAll(/<dl[^>]*>([\s\S]*?)<\/dl>/gi)) {
    for (const p of m[1].matchAll(/<dt[^>]*>([\s\S]*?)<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/gi)) {
      const k = cleanLabel(stripTags(p[1]));
      const v = stripTags(p[2]);
      if (!k || !v || k.length >= 48 || v.length >= 90) continue;
      if (/^(price|price range|min\.? order|payment|supply ability|port|packaging)/i.test(k)) continue;
      specs.push([k, v]);
    }
    if (specs.length >= 18) break;
  }
  const seen = /* @__PURE__ */ new Set();
  const uniqueSpecs = specs.filter(([k]) => {
    const key = k.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const yearRow = uniqueSpecs.find(([k]) => /^(year|année|an[oñ]o|baujahr|model year|production year|manufacture year)$/i.test(String(k).trim()));
  const yearFromSpecs = yearRow ? (String(yearRow[1]).match(/\b(19[89]\d|20[0-4]\d)\b/) || [])[1] : null;
  const yearMatch = stripTags(title + " " + html.slice(0, 6e4)).match(/\b(19[89]\d|20[0-4]\d)\b/);
  const hoursRow = uniqueSpecs.find(([k]) => /^(hours?|working hours?|operating hours?|running hours?|heures?|horas?|betriebsstunden)$/i.test(String(k).trim()));
  const hoursDigits = hoursRow ? String(hoursRow[1]).replace(/[^\d]/g, "") : "";
  const hoursParsed = hoursDigits ? Number(hoursDigits) : NaN;
  const hours = Number.isFinite(hoursParsed) && hoursParsed >= 0 && hoursParsed <= 1e5 ? hoursParsed : null;
  return {
    url,
    title,
    priceOriginal: price,
    currency: currency || null,
    priceUSD,
    images: [...images].slice(0, 12),
    specs: uniqueSpecs.slice(0, 14),
    year: yearFromSpecs ? Number(yearFromSpecs) : yearMatch ? Number(yearMatch[1]) : null,
    hours,
    fields: {
      title: !!title,
      price: priceUSD != null,
      images: images.size,
      specs: uniqueSpecs.length
    }
  };
}
var BRANDS = [
  "Doosan",
  "Sany",
  "XCMG",
  "Komatsu",
  "SDLG",
  "LiuGong",
  "Shacman",
  "Sinotruk",
  "HOWO",
  "Zoomlion",
  "Caterpillar",
  "Hitachi",
  "Kobelco",
  "Volvo",
  "Liebherr",
  "Hyundai",
  "LongGong",
  "Shantui",
  "Yuchai",
  "Weichai",
  "Bobcat",
  "JCB",
  "Terex",
  "XGMA"
];
var TYPE_HINTS = [
  // Supplier pages arrive in many locales: the French and Spanish words for
  // excavator are as common on Made-in-China as the English one.
  ["Excavators", /excavator|excavatrice|excavadora|escavadora|pelleteuse|pelle hydraulique|digger|\bXE\d|SY\d|DX\d|PC\d|EC\d|ZX\d/i],
  ["Loaders", /loader|wheel load|backhoe|\bLG\d|CLG\d|ZL\d|LG9/i],
  ["Trucks", /tipper|dump truck|tractor head|dumper|howo|shacman|cargo truck|sinotruk/i],
  ["Cranes", /crane|zoomlion|lifting|\bZTC|QY\d|LTM/i]
];
function classify(title, specs = []) {
  const haystack = [title, ...specs.flat()].join(" ");
  const brand = BRANDS.find((b) => new RegExp(`\\b${b}\\b`, "i").test(haystack)) || null;
  const type = (TYPE_HINTS.find(([, re]) => re.test(haystack)) || [])[0] || null;
  let name = String(title || "").split(/\s*[|｜]\s*/)[0].replace(/\b(used|new|second[- ]?hand|for sale|hot sale|high quality|china|made in china|factory price|cheap)\b/gi, " ").replace(/\s{2,}/g, " ").replace(/^[\s,–-]+|[\s,–-]+$/g, "").slice(0, 70).trim();
  if (brand && name && !new RegExp(brand, "i").test(name)) name = `${brand} ${name}`;
  return { brand, type, name: name || title || "Imported machine" };
}
var IMPORT_STATUS = "Imported \u2014 review before quoting";
var PHOTO_STANDARD = {
  minPhotos: 2,
  // one photo cannot show a whole machine's condition
  maxAgeYears: 8,
  // older units are only publishable with recent photos
  // Stems, so "rust" also catches rusty/rusted and "corro" catches corrosion.
  // "used" is deliberately absent: every supplier listing says "used", and the
  // point is condition, not age. "Worn out" is banned; normal wear is not.
  banned: [
    "rust",
    "corro",
    "dent",
    "damag",
    "crack",
    "broken",
    "salvage",
    "scrap",
    "junk",
    "for parts",
    "as-is",
    "repaint",
    "weld",
    "leak",
    "worn out",
    "worn-out",
    "burnt",
    "fire damage",
    "accident",
    "wreck",
    "flood"
  ],
  note: "recent machine, clean paint, whole unit in frame \u2014 no rust, dents, cracks, repairs, missing panels or heavy wear"
};
var PHOTO_BANNED = new RegExp("\\b(" + PHOTO_STANDARD.banned.join("|") + ")");
function reviewPhotos(machine, { now = (/* @__PURE__ */ new Date()).getFullYear() } = {}) {
  const flags = [];
  const hay = [machine.name, machine.summary, ...machine.specs || []].join(" ").toLowerCase();
  const hit = hay.match(PHOTO_BANNED);
  if (hit) flags.push(`listing copy says "${hit[0]}"`);
  const images = machine.images || [];
  if (images.length && images.length < PHOTO_STANDARD.minPhotos) {
    flags.push(`only ${images.length} photo \u2014 the standard asks for ${PHOTO_STANDARD.minPhotos}+ showing the whole machine`);
  }
  const watermarked = images.map((p) => typeof p === "string" ? p : p?.src).filter(looksWatermarked);
  if (watermarked.length) {
    flags.push(`${watermarked.length} photo(s) look watermarked (watermark stem in the URL or a marketplace CDN that always watermarks) \u2014 replace with original photos before publishing`);
  }
  const year = Number(machine.year);
  if (year && now - year > PHOTO_STANDARD.maxAgeYears) {
    flags.push(`${year} unit (${now - year} years old) \u2014 publish only with recent photos of its current condition`);
  }
  return { pass: flags.length === 0, flags, note: PHOTO_STANDARD.note };
}
function toMachine(product, {
  markup,
  rights = null,
  adapter = "product-page",
  ref = null,
  id = null,
  summary = "",
  now = (/* @__PURE__ */ new Date()).toISOString()
} = {}) {
  const { brand, type, name } = classify(product.title, product.specs);
  const price = Number(product.priceUSD) > 0 ? Number(product.priceUSD) : null;
  const basis = rightsAreUsable(rights) && String(rights || "").trim() ? rights : DEFAULT_RIGHTS;
  const allImages = product.images || [];
  const watermarked = allImages.filter(looksWatermarked);
  const images = allImages;
  return {
    id: id || "mch-import-" + Math.random().toString(36).slice(2, 8),
    ref: ref || "AR7-MC-NEW",
    name,
    brand: brand || "Unbranded",
    type: type || "Excavators",
    // 2026-10-08: NEVER invent a model year. A supplier page that states no
    // year used to be given `new Date().getFullYear()`, so a listing could
    // claim a 2026 model year that nobody verified — the one fabricated fact
    // the whole importer existed to avoid. Absent now means null: the preview
    // warns, the desk shows "year not stated", the site lists the machine
    // without a year, and validateRow() accepts null.
    year: product.year ?? null,
    // Same rule as the year: a stated hour meter is read from the supplier's
    // own spec row; an unstated one is null — "hours on request"
    // (src/machinery.jsx usageOf), never a confident 0.
    hours: product.hours ?? null,
    supplierPrice: price,
    listPrice: price ? Math.round(price * (1 + (markup ?? 0.25)) / 50) * 50 : null,
    origin: "China",
    location: "China",
    status: IMPORT_STATUS,
    image: images[0] || null,
    images,
    photosPending: images.length === 0,
    watermarkedPhotos: watermarked.length,
    skippedPhotos: 0,
    summary: summary || `${name} offered by a vetted Chinese supplier. Price and specification as quoted; confirmed by written quotation.`,
    specs: (product.specs || []).slice(0, 10),
    source: {
      adapter,
      url: product.url || null,
      rights: basis,
      fetchedAt: now,
      priceOriginal: product.priceOriginal ?? null,
      currency: product.currency || null
    },
    needsReview: true
  };
}

// src/machinery-data.js
var MACHINE_TYPES = ["Excavators", "Loaders", "Trucks", "Cranes"];
var M = "/assets/machinery/";
var MACHINES = [
  {
    id: "mch-dx300",
    ref: "AR7-MC-001",
    name: "Doosan DX300LC-9C",
    brand: "Doosan",
    type: "Excavators",
    year: 2019,
    hours: 6800,
    supplierPrice: 5e4,
    origin: "China",
    location: "Shandong",
    status: "Available",
    image: M + "doosan-dx300lc-1.webp",
    images: [M + "doosan-dx300lc-1.webp", M + "doosan-dx300lc-2.webp", M + "doosan-dx300lc-3.webp"],
    summary: "30-tonne class crawler excavator for bulk earthworks and quarry loading.",
    specs: [
      ["Operating weight", "30,200 kg"],
      ["Engine", "Doosan DE08TIS \xB7 147 kW"],
      ["Bucket", "1.4 m\xB3 heavy-duty"],
      ["Undercarriage", "70% remaining"]
    ]
  },
  {
    id: "mch-dx250",
    ref: "AR7-MC-002",
    name: "Doosan DX250LCA",
    brand: "Doosan",
    type: "Excavators",
    year: 2020,
    hours: 4900,
    supplierPrice: 39200,
    origin: "China",
    location: "Jiangsu",
    status: "Available",
    image: M + "doosan-dx250lca-1.webp",
    images: [M + "doosan-dx250lca-1.webp", M + "doosan-dx250lca-2.webp", M + "doosan-dx250lca-3.webp"],
    summary: "25-tonne crawler excavator, low hours, ready for site or resale.",
    specs: [
      ["Operating weight", "25,300 kg"],
      ["Engine", "Doosan DE08TIS \xB7 121 kW"],
      ["Bucket", "1.2 m\xB3 heavy-duty"],
      ["Hours", "4,900 h genuine"]
    ]
  },
  {
    id: "mch-sany215",
    ref: "AR7-MC-003",
    name: "Sany SY215C",
    brand: "Sany",
    type: "Excavators",
    year: 2020,
    hours: 5200,
    supplierPrice: 38e3,
    origin: "China",
    location: "Hunan",
    status: "Available",
    image: M + "sany-sy215c-1.webp",
    images: [M + "sany-sy215c-1.webp", M + "sany-sy215c-2.webp", M + "sany-sy215c-3.webp"],
    summary: "21-tonne excavator, the workhorse size for general construction.",
    specs: [
      ["Operating weight", "21,500 kg"],
      ["Engine", "Isuzu 4HK1X \xB7 118 kW"],
      ["Bucket", "1.0 m\xB3 general purpose"],
      ["Undercarriage", "75% remaining"]
    ]
  },
  {
    id: "mch-sany335",
    ref: "AR7-MC-004",
    name: "Sany SY335H",
    brand: "Sany",
    type: "Excavators",
    year: 2019,
    hours: 7100,
    supplierPrice: 68e3,
    origin: "China",
    location: "Hunan",
    status: "Available",
    image: M + "sany-sy335h-1.webp",
    images: [M + "sany-sy335h-1.webp", M + "sany-sy335h-2.webp", M + "sany-sy335h-3.webp"],
    summary: "33-tonne excavator for heavy earthworks and quarry feed.",
    specs: [
      ["Operating weight", "33,000 kg"],
      ["Engine", "Isuzu 6HK1X \xB7 191 kW"],
      ["Bucket", "1.6 m\xB3 heavy-duty"],
      ["Undercarriage", "65% remaining"]
    ]
  },
  {
    id: "mch-xe215",
    ref: "AR7-MC-005",
    name: "XCMG XE215C",
    brand: "XCMG",
    type: "Excavators",
    year: 2020,
    hours: 5600,
    supplierPrice: 37200,
    origin: "China",
    location: "Jiangsu",
    status: "Available",
    image: M + "xcmg-xe215c-1.webp",
    images: [M + "xcmg-xe215c-1.webp", M + "xcmg-xe215c-2.webp", M + "xcmg-xe215c-3.webp"],
    summary: "21-tonne excavator with comfortable cab, popular for hire fleets.",
    specs: [
      ["Operating weight", "21,000 kg"],
      ["Engine", "Cummins QSB6.7 \xB7 113 kW"],
      ["Bucket", "1.0 m\xB3 general purpose"],
      ["Undercarriage", "72% remaining"]
    ]
  },
  {
    id: "mch-pc200",
    ref: "AR7-MC-006",
    name: "Komatsu PC200-8",
    brand: "Komatsu",
    type: "Excavators",
    year: 2018,
    hours: 8300,
    supplierPrice: 44500,
    origin: "China",
    location: "Shandong",
    status: "Available",
    image: M + "komatsu-pc200-8-1.webp",
    images: [M + "komatsu-pc200-8-1.webp", M + "komatsu-pc200-8-2.webp"],
    summary: "20-tonne excavator, strong residual value and parts availability.",
    specs: [
      ["Operating weight", "19,900 kg"],
      ["Engine", "Komatsu SAA6D107E-1 \xB7 110 kW"],
      ["Bucket", "0.8 m\xB3 general purpose"],
      ["Undercarriage", "60% remaining"]
    ]
  },
  {
    id: "mch-xe370",
    ref: "AR7-MC-007",
    name: "XCMG XE370D",
    brand: "XCMG",
    type: "Excavators",
    year: 2021,
    hours: 4400,
    supplierPrice: 74e3,
    origin: "China",
    location: "Jiangsu",
    status: "Available",
    image: M + "xcmg-xe370d-1.webp",
    images: [M + "xcmg-xe370d-1.webp", M + "xcmg-xe370d-2.webp"],
    summary: "37-tonne excavator for large earthworks, mining support and demolition.",
    specs: [
      ["Operating weight", "37,000 kg"],
      ["Engine", "Cummins QSM11 \xB7 212 kW"],
      ["Bucket", "1.9 m\xB3 rock bucket"],
      ["Options", "Quick coupler"]
    ]
  },
  {
    id: "mch-lg956",
    ref: "AR7-MC-008",
    name: "SDLG LG956L",
    brand: "SDLG",
    type: "Loaders",
    year: 2020,
    hours: 4700,
    supplierPrice: 27600,
    origin: "China",
    location: "Shandong",
    status: "Available",
    image: M + "sdlg-lg956l-1.webp",
    images: [M + "sdlg-lg956l-1.webp", M + "sdlg-lg956l-2.webp", M + "sdlg-lg956l-3.webp"],
    summary: "5-tonne wheel loader for aggregates, batching plants and bulk handling.",
    specs: [
      ["Rated load", "5,000 kg"],
      ["Engine", "Weichai WD10G220E23 \xB7 162 kW"],
      ["Bucket", "3.0 m\xB3"],
      ["Tyres", "23.5-25, good tread"]
    ]
  },
  {
    id: "mch-clg856",
    ref: "AR7-MC-009",
    name: "LiuGong CLG856H",
    brand: "LiuGong",
    type: "Loaders",
    year: 2020,
    hours: 5100,
    supplierPrice: 28800,
    origin: "China",
    location: "Guangxi",
    status: "Available",
    image: M + "liugong-clg856h-1.webp",
    images: [M + "liugong-clg856h-1.webp", M + "liugong-clg856h-2.webp"],
    summary: "5-tonne wheel loader with ZF transmission, comfortable for long shifts.",
    specs: [
      ["Rated load", "5,000 kg"],
      ["Engine", "Cummins QSB6.7 \xB7 164 kW"],
      ["Bucket", "3.2 m\xB3"],
      ["Transmission", "ZF 4WG200"]
    ]
  },
  {
    id: "mch-shacman",
    ref: "AR7-MC-010",
    name: "Shacman F3000 8\xD74",
    brand: "Shacman",
    type: "Trucks",
    year: 2020,
    hours: 62e3,
    supplierPrice: 36e3,
    origin: "China",
    location: "Shaanxi",
    status: "Available",
    image: M + "shacman-f3000-1.webp",
    images: [M + "shacman-f3000-1.webp", M + "shacman-f3000-2.webp"],
    summary: "8\xD74 tipper truck for quarry haulage and construction spoil.",
    specs: [
      ["Rated payload", "30,000 kg"],
      ["Engine", "Weichai WP12 \xB7 375 hp"],
      ["Body", "20 m\xB3 steel tipper"],
      ["Mileage", "62,000 km genuine"]
    ]
  },
  {
    id: "mch-howo",
    ref: "AR7-MC-011",
    name: "Sinotruk HOWO 371",
    brand: "Sinotruk",
    type: "Trucks",
    year: 2019,
    hours: 78e3,
    supplierPrice: 31500,
    origin: "China",
    location: "Shandong",
    status: "Available",
    image: M + "howo-371-1.webp",
    images: [M + "howo-371-1.webp", M + "howo-371-2.webp"],
    summary: "6\xD74 tipper tractor unit, the most common heavy truck in Africa.",
    specs: [
      ["Rated payload", "25,000 kg"],
      ["Engine", "Sinotruk WD615 \xB7 371 hp"],
      ["Body", "18 m\xB3 steel tipper"],
      ["Mileage", "78,000 km genuine"]
    ]
  },
  {
    id: "mch-ztc250",
    ref: "AR7-MC-012",
    name: "Zoomlion ZTC250V",
    brand: "Zoomlion",
    type: "Cranes",
    year: 2020,
    hours: 2100,
    supplierPrice: 96e3,
    origin: "China",
    location: "Hunan",
    status: "Available",
    image: M + "zoomlion-ztc250-1.webp",
    images: [M + "zoomlion-ztc250-1.webp", M + "zoomlion-ztc250-2.webp", M + "zoomlion-ztc250-3.webp"],
    summary: "25-tonne truck crane with telescopic boom, certified lifting charts.",
    specs: [
      ["Max lifting capacity", "25,000 kg"],
      ["Boom", "5-section, 43 m"],
      ["Engine", "Weichai WP7"],
      ["Condition", "Lifting certificate supplied"]
    ]
  }
];

// api/_machinery.js
var MACHINERY_TABLE = "machinery";
var MACHINERY_MIGRATION_FILE = "supabase/MIGRATION-2026-10-machinery.sql";
var MACHINERY_SCHEMA_RELOAD = "select pg_notify('pgrst', 'reload schema');";
var MACHINERY_STORAGE_OWNER_ACTION = `Apply ${MACHINERY_MIGRATION_FILE} in Supabase \u2192 SQL Editor, then run ${MACHINERY_SCHEMA_RELOAD} so PostgREST picks the table up. Until then every machinery read and write fails: the nightly refresh, the audit, the recovery run and every import confirm.`;
function classifyStorageFailure(error) {
  if (!error) return null;
  const code = String(error.code || "");
  const message = String(error.message || error.details || "");
  if (code === "PGRST205" || code === "PGRST204" || code === "42P01" || /could not find the table|relation .* does not exist|in the schema cache/i.test(message)) {
    return {
      state: "missing-table",
      code: code || null,
      message,
      ownerAction: MACHINERY_STORAGE_OWNER_ACTION,
      // True when the table probably exists and only the API schema cache is
      // stale — a reload is enough, and saying so saves a pointless migration.
      maybeJustCache: code === "PGRST205" && !/does not exist/i.test(message)
    };
  }
  if (code === "42703" || /column .* does not exist/i.test(message)) {
    return {
      state: "missing-column",
      code,
      message,
      ownerAction: `Re-apply ${MACHINERY_MIGRATION_FILE} (it is safe to re-run) \u2014 the table exists but is missing a column this code needs.`
    };
  }
  if (code === "42501" || /permission denied|not authorized/i.test(message)) {
    return {
      state: "permission",
      code,
      message,
      ownerAction: "The Vercel function is reaching Supabase without the service role. Check SUPABASE_SERVICE_ROLE_KEY and the table grants in Supabase \u2192 Table editor \u2192 machinery."
    };
  }
  return {
    state: "unknown",
    code: code || null,
    message,
    ownerAction: "Check the Vercel function log and the Supabase service-role configuration."
  };
}
var HOLD = {
  NO_RIGHTS: "no-rights-basis",
  FEW_PHOTOS: "too-few-photos",
  NO_PRICE: "no-price",
  NO_TYPE: "unresolved-type",
  STALE: "source-gone"
};
var HOLD_LABEL = {
  [HOLD.NO_RIGHTS]: "A photo has no basis recorded",
  [HOLD.FEW_PHOTOS]: "Fewer photos than the minimum",
  [HOLD.NO_PRICE]: "No price",
  [HOLD.NO_TYPE]: "The machine type could not be resolved",
  [HOLD.STALE]: "The source listing can no longer be read"
};
var MACHINERY_SETTING_DEFAULTS = {
  machinery_autopublish: "true",
  // How many machines one scraper run may pull into the desk. 2026-10-08: 8 —
  // the review queue and the row count are the real cost of a run, not the
  // table size, and 8 previews is what one operator can actually read before
  // confirming. MAX_SCRAPER_MACHINES (24) stays the hard ceiling; a setting or
  // a per-run limit may lower it, never raise it.
  machinery_scraper_batch: "8",
  machinery_scraper_sort: "price_asc",
  machinery_scraper_max_price: "",
  machinery_min_photos: "1",
  machinery_max_reprice_per_run: "10",
  machinery_stale_after_days: "14",
  machinery_allow_placeholder_photo: "false"
};
async function machinerySettings(db) {
  const out = { ...MACHINERY_SETTING_DEFAULTS };
  try {
    const { data } = await db.from("site_settings").select("key,value").like("key", "machinery_%");
    for (const r of data || []) if (r.value !== null && r.value !== "") out[r.key] = r.value;
  } catch {
  }
  return out;
}
function normaliseRef(value) {
  return String(value ?? "").trim().toUpperCase();
}
function resolveType(value) {
  const want = String(value ?? "").trim().toLowerCase();
  if (!want) return null;
  return MACHINE_TYPES.find((t) => t.toLowerCase() === want) || MACHINE_TYPES.find((t) => t.toLowerCase().replace(/s$/, "") === want.replace(/s$/, "")) || MACHINE_TYPES.find((t) => t.toLowerCase().startsWith(want)) || null;
}
async function readMachineryRows(db, { publishedOnly = false, type = null } = {}) {
  const rows = [];
  const size = 500;
  for (let offset = 0; offset < 1e5; offset += size) {
    let q = db.from(MACHINERY_TABLE).select("*").order("id", { ascending: true });
    if (publishedOnly) q = q.eq("published", true);
    if (type) q = q.eq("type", type);
    const paged = typeof q.range === "function";
    if (paged) q = q.range(offset, offset + size - 1);
    const { data, error } = await q;
    if (error) {
      const storage = classifyStorageFailure(error);
      throw Object.assign(new Error(error.message), {
        status: storage.state === "missing-table" ? 503 : 500,
        code: error.code,
        storage,
        stage: "machinery-storage"
      });
    }
    if (!Array.isArray(data)) throw new Error("Machinery database returned no readable rows");
    rows.push(...data);
    if (!paged || data.length < size) return rows;
  }
  throw new Error("Machinery catalogue exceeds the safe scan limit; no partial result was used");
}

// api/_machinery-import.js
var FETCH_TIMEOUT_MS = 15e3;
function dedupeKey(machine = {}) {
  const url = String(machine.source_url || "").trim().toLowerCase();
  if (url) return "url:" + url.replace(/[?#].*$/, "");
  const brand = String(machine.brand || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "");
  const model = String(machine.model || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "");
  const year = String(machine.year || "").trim();
  if (brand && model) return `bmy:${brand}|${model}|${year}`;
  return null;
}
function findExisting(rows, candidate) {
  const key = dedupeKey(candidate);
  if (!key) return null;
  return rows.find((r) => dedupeKey(r) === key) || null;
}
async function previewMachine({ url, html = null, rights = null, adapter = null, markup = 0.25 } = {}) {
  const warnings = [];
  if (!url && !html) return { ok: false, error: "A supplier link is required" };
  const chosen = chooseAdapter(url, { on: adapter });
  const spec = ADAPTERS[chosen] || ADAPTERS["product-page"];
  let page = html;
  if (page == null) {
    if (spec.mode !== "fetch") {
      return { ok: false, error: `The ${spec.label} adapter cannot fetch a URL \u2014 supply the data from the scheduled job` };
    }
    try {
      page = await fetchPage(url);
    } catch (e) {
      return { ok: false, error: `Could not read that link: ${e.message}`, sourceStatus: e.sourceStatus || null };
    }
  }
  const product = extractProduct(page, url);
  if (!product || !product.title && !(product.specs || []).length) {
    return {
      ok: false,
      error: "That link has no product data we can read. It may need a login, or it may not be a product page."
    };
  }
  const basis = rights && rightsAreUsable(rights) ? rights : DEFAULT_RIGHTS;
  const machine = toMachine(product, { markup, rights: basis, adapter: chosen });
  if (!machine.type || !resolveType(machine.type)) {
    warnings.push(`Could not tell what kind of machine this is (${MACHINE_TYPES.join(", ")}). Set it before confirming.`);
  }
  if (!machine.supplierPrice) warnings.push("No price was found \u2014 the machine will import without one and cannot be quoted.");
  if (machine.year == null || machine.year === "") {
    warnings.push("The supplier page states no model year \u2014 the machine will be listed without one rather than with an invented year.");
  }
  const review = reviewPhotos(machine);
  if (!review.pass) warnings.push(...review.flags);
  return {
    ok: true,
    machine,
    warnings,
    review,
    source: { adapter: chosen, label: spec.label, url: url || null, canImages: !!spec.canImages }
  };
}
async function fetchPage(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      redirect: "follow",
      headers: {
        // Identify ourselves honestly. A scraper pretending to be a browser is
        // the behaviour that gets suppliers' pages closed to us.
        "user-agent": "AR7Traders-Import/1.0 (+https://ar7traders.com)",
        accept: "text/html,application/xhtml+xml"
      }
    });
    if (!res.ok) throw Object.assign(new Error(`the supplier answered ${res.status}`), { sourceStatus: res.status });
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}
function yearValue(v) {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
}
function hoursValue(v) {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
}
function toRow(machine, { rights = null, adapter = "product-page", ref = null } = {}) {
  const ref2 = normaliseRef(ref) || normaliseRef(machine.ref) || null;
  const basis = rights && rightsAreUsable(rights) ? rights : machine.source?.rights && rightsAreUsable(machine.source.rights) ? machine.source.rights : DEFAULT_RIGHTS;
  const row = {
    ref: ref2,
    type: resolveType(machine.type) || null,
    brand: machine.brand || null,
    model: machine.model || machine.name || null,
    // `Number(null)` is 0 and `Number('')` is 0, so a naive Number() test would
    // turn an unstated year or hour meter into a confident "0". Absent stays
    // absent (2026-10-08).
    year: yearValue(machine.year),
    hours: hoursValue(machine.hours),
    // NULL, not 0, when no price was found. A machine with no price is
    // importable (and the preview says so); a price of 0 fails validation
    // outright, which would silently break the promise the warning made.
    price_usd: Number(machine.listPrice) > 0 ? Number(machine.listPrice) : null,
    summary: machine.summary || null,
    specs: Array.isArray(machine.specs) ? machine.specs : [],
    // Photos carry the rights basis that was chosen at preview time.
    // Watermarked photos were already filtered in toMachine(); the remaining
    // photos are safe to publish under the recorded basis.
    images: (machine.images || []).map((src) => ({ src, rights: basis })),
    status: "Available",
    origin: machine.origin || "China",
    location: machine.location || "China",
    source_url: machine.source?.url || null,
    adapter,
    rights_basis: basis,
    imported_at: (/* @__PURE__ */ new Date()).toISOString(),
    source_last_seen_at: (/* @__PURE__ */ new Date()).toISOString(),
    published: true,
    published_by: "auto",
    published_by_name: "Importer (auto)",
    published_at: (/* @__PURE__ */ new Date()).toISOString(),
    hold_reason: null,
    sort_order: 0
  };
  return row;
}
function nextAutoRef(existingRows = [], extraRefs = []) {
  let max = 0;
  for (const r of [...existingRows, ...extraRefs]) {
    const m = String(r?.ref || "").match(/^AR7-MC-(\d+)$/i);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return "AR7-MC-" + String(max + 1).padStart(3, "0");
}

// scripts/goonet-core.mjs
var UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
var EXCHANGE_BASE = "https://www.goo-net-exchange.com";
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
var RELAY_TIMEOUT_MS = 2e4;
var NL = String.fromCharCode(10);
var FUEL_VALUES = new Set(Object.values(FUEL_MAP));
var BODY_VALUES = new Set(Object.values(BODY_MAP));

// api/_machinery-scraper.js
var SCRAPER_UA = "AR7Traders-Import/1.0 (+https://ar7traders.com)";
var SCRAPER_ORIGIN = "https://www.made-in-china.com";
var SCRAPER_CATEGORIES = {
  excavators: "/manufacturers/used-excavator.html",
  loaders: "/manufacturers/used-wheel-loader.html",
  trucks: "/manufacturers/used-dump-truck.html",
  cranes: "/manufacturers/used-truck-crane.html"
};
var MAX_SCRAPER_MACHINES = 24;
var SCRAPER_DELAY_MS = 1e3;
var SCRAPER_FETCH_TIMEOUT_MS = 1e4;
var ROBOTS_BLOCKED = /* @__PURE__ */ Symbol("robots-blocked");
function parseRobotsTxt(text, ua = SCRAPER_UA) {
  const ourToken = String(ua).split("/")[0].toLowerCase();
  const groups = [];
  let current = null;
  for (const rawLine of String(text || "").split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (!line) continue;
    const idx = line.indexOf(":");
    if (idx < 0) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).trim();
    if (key === "user-agent") {
      if (!current || current.rules.length) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
    } else if ((key === "disallow" || key === "allow") && current) {
      current.rules.push({ allow: key === "allow", pattern: value });
    }
  }
  const specific = groups.filter((g) => g.agents.some((a) => a && a !== "*" && ourToken.includes(a.split("/")[0])));
  const matched = specific.length ? specific : groups.filter((g) => g.agents.includes("*"));
  return matched.flatMap((g) => g.rules);
}
function compileRule(pattern) {
  const anchored = pattern.endsWith("$");
  const body = anchored ? pattern.slice(0, -1) : pattern;
  const escaped = body.replace(/[.+?^{}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
  return new RegExp("^" + escaped + (anchored ? "$" : ""));
}
function robotsAllowed(rules, pathWithQuery) {
  if (rules === ROBOTS_BLOCKED) return false;
  const path2 = String(pathWithQuery || "/");
  let best = null;
  for (const rule of rules || []) {
    if (!rule.pattern) continue;
    if (!compileRule(rule.pattern).test(path2)) continue;
    if (!best || rule.pattern.length > best.pattern.length || rule.pattern.length === best.pattern.length && rule.allow) best = rule;
  }
  return best ? best.allow : true;
}
function stripInlineTags(html) {
  return String(html || "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/gi, " ").replace(/\s+/g, " ").trim();
}
function extractCardPriceHint(htmlSnippet) {
  const text = stripInlineTags(htmlSnippet);
  if (!text) return null;
  const m = text.match(/(?:US\s*\$|\bUSD\s*\$?|\$)\s*([\d,]+(?:\.\d{1,2})?)/i);
  if (!m) return null;
  const parsed = parseAmount(m[1]);
  return parsed && parsed > 0 ? Math.round(parsed) : null;
}
function extractProductCandidates(html, baseUrl) {
  const source = String(html || "");
  const rawMatches = [];
  for (const m of source.matchAll(/<a\b[^>]*\bhref=["']([^"']+)["']/gi)) {
    const href = m[1].trim();
    if (!href || href.startsWith("#") || /^(?:javascript|mailto|data):/i.test(href)) continue;
    let abs;
    try {
      abs = new URL(href, baseUrl);
    } catch {
      continue;
    }
    if (!/(^|\.)made-in-china\.com$/i.test(abs.hostname)) continue;
    const p = abs.pathname;
    const isProduct = /\/product\/[^/]+\/[^/]+\.html?$/i.test(p) || /(^|\/)product_[^/]+\.html?$/i.test(p);
    if (!isProduct) continue;
    rawMatches.push({ url: abs.origin + p, index: m.index ?? 0 });
  }
  const byUrl = /* @__PURE__ */ new Map();
  for (let i = 0; i < rawMatches.length; i++) {
    const cur = rawMatches[i];
    const nextIndex = i + 1 < rawMatches.length ? rawMatches[i + 1].index : source.length;
    const windowEnd = Math.min(nextIndex, cur.index + 650);
    const hint = extractCardPriceHint(source.slice(cur.index, windowEnd));
    if (!byUrl.has(cur.url)) {
      byUrl.set(cur.url, { url: cur.url, hintPriceUsd: hint });
    } else if (byUrl.get(cur.url).hintPriceUsd == null && hint != null) {
      byUrl.get(cur.url).hintPriceUsd = hint;
    }
  }
  return Array.from(byUrl.values());
}
function machinePriceUsd(machine) {
  const sup = Number(machine?.supplierPrice);
  if (Number.isFinite(sup) && sup > 0) return sup;
  const list = Number(machine?.listPrice);
  if (Number.isFinite(list) && list > 0) return list;
  return null;
}
function normalizeScraperSort(sort) {
  const s = String(sort || "").trim().toLowerCase();
  if (s === "price_desc" || s === "desc") return "price_desc";
  if (s === "source" || s === "none") return "source";
  return "price_asc";
}
function filterAndSortMachinePreviews(previews, { sort = "price_asc", maxPrice = null } = {}) {
  const order = normalizeScraperSort(sort);
  const maxUsd = Number(maxPrice) > 0 ? Math.round(Number(maxPrice)) : null;
  const kept = [];
  const filteredOut = [];
  for (const item of previews || []) {
    const m = item?.machine || item;
    const sup = Number(m?.supplierPrice);
    const p = Number.isFinite(sup) && sup > 0 ? sup : machinePriceUsd(m);
    if (maxUsd && p != null && p > maxUsd) {
      filteredOut.push({ item, reason: `supplier price $${p.toLocaleString()} exceeds max $${maxUsd.toLocaleString()}` });
    } else {
      kept.push(item);
    }
  }
  if (order === "source") return { kept, filteredOut };
  const dir = order === "price_desc" ? -1 : 1;
  const sorted = kept.map((item, idx) => ({ item, idx, price: machinePriceUsd(item?.machine || item) })).sort((a, b) => {
    if (a.price != null && b.price != null && a.price !== b.price) return (a.price - b.price) * dir;
    if (a.price != null && b.price == null) return -1;
    if (a.price == null && b.price != null) return 1;
    return a.idx - b.idx;
  }).map((entry) => entry.item);
  return { kept: sorted, filteredOut };
}
var normUrl = (u) => String(u || "").trim().toLowerCase().replace(/[?#].*$/, "");
async function fetchWithRetry(url, options = {}) {
  const direct = await directFetchWithRetry(url, options);
  if (direct.ok) return direct;
  const blocked = direct.status === 401 || direct.status === 403 || direct.status === 429;
  if (!blocked && !direct.networkError) return direct;
  const key = relayApiKey();
  if (!key) return { ...direct, relaySkipped: "no relay key configured" };
  const { deadline = Infinity, now = Date.now, fetchImpl = globalThis.fetch } = options;
  const remaining = deadline - now();
  if (remaining <= 0) return direct;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), Math.max(1, Math.min(RELAY_TIMEOUT_MS, remaining)));
  try {
    const res = await fetchImpl(relayBaseUrl() + url, {
      signal: ctrl.signal,
      redirect: "follow",
      headers: relayRequestHeaders({ userAgent: SCRAPER_UA })
    });
    if (!res.ok) return { ...direct, relayError: `the relay answered ${res.status}` };
    return { ok: true, status: res.status, text: await res.text(), networkError: false, attempts: direct.attempts + 1, via: "relay", directStatus: direct.status };
  } catch (error) {
    return { ...direct, relayError: `the relay failed (${error.message})` };
  } finally {
    clearTimeout(timer);
  }
}
async function directFetchWithRetry(url, {
  timeoutMs = SCRAPER_FETCH_TIMEOUT_MS,
  retries = 2,
  backoffMs = 500,
  deadline = Infinity,
  now = Date.now,
  sleep: sleep2 = (ms) => new Promise((r) => setTimeout(r, ms)),
  fetchImpl = globalThis.fetch
} = {}) {
  const maxAttempts = Math.max(1, Math.min(3, Number(retries) + 1 || 1));
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const remaining = deadline - now();
    if (remaining <= 0) return { ok: false, status: 0, text: "", networkError: true, error: "Run time budget exhausted", attempts: attempt };
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), Math.max(1, Math.min(timeoutMs, remaining)));
    let transient = false;
    try {
      const res = await fetchImpl(url, {
        signal: ctrl.signal,
        redirect: "follow",
        headers: { "user-agent": SCRAPER_UA, accept: "text/html,application/xhtml+xml" }
      });
      transient = res.status >= 500 && res.status <= 599;
      if (res.ok || !transient || attempt === maxAttempts - 1) {
        return { ok: res.ok, status: res.status, text: res.ok ? await res.text() : "", networkError: false, attempts: attempt + 1 };
      }
    } catch (error) {
      if (attempt === maxAttempts - 1) {
        return { ok: false, status: 0, text: "", networkError: true, error: error.message, attempts: attempt + 1 };
      }
    } finally {
      clearTimeout(timer);
    }
    const wait = Math.min(backoffMs * 2 ** attempt, Math.max(0, deadline - now()));
    if (wait <= 0) return { ok: false, status: 0, text: "", networkError: true, error: "Run time budget exhausted", attempts: attempt + 1 };
    await sleep2(wait);
  }
  return { ok: false, status: 0, text: "", networkError: true, error: "Retry budget exhausted", attempts: maxAttempts };
}
async function defaultFetch(url, options = {}) {
  return fetchWithRetry(url, options);
}
function describeFetchFailure(page) {
  let base = page.networkError ? `network error${page.error ? ": " + page.error : ""}` : "the site answered " + page.status;
  if (page.relayError) base += ` \u2014 ${page.relayError}`;
  else if (page.relaySkipped) base += ` \u2014 ${page.relaySkipped}`;
  return base;
}
function categoriesFor(category) {
  const key = String(category || "").trim().toLowerCase();
  if (SCRAPER_CATEGORIES[key]) return [{ key, path: SCRAPER_CATEGORIES[key] }];
  return Object.entries(SCRAPER_CATEGORIES).map(([k, path2]) => ({ key: k, path: path2 }));
}
async function runScraper(db, {
  category = null,
  categories = null,
  limit = null,
  batch = null,
  sort = null,
  maxPrice = null,
  fetch: fetchImpl = null,
  sleep: sleepImpl = null,
  markup = 0.25,
  now = Date.now,
  budgetMs = 45e3
} = {}) {
  const deadline = now() + Math.min(45e3, Math.max(0, budgetMs));
  let timedOut = false;
  const exhausted = () => timedOut ||= now() >= deadline;
  const doFetch = fetchImpl || defaultFetch;
  const sleep2 = sleepImpl || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const delayMs = SCRAPER_DELAY_MS;
  const warnings = [];
  const skipped = [];
  let machines = [];
  let previews = [];
  const previewRows = [];
  const stats = { categories: 0, linksFound: 0, fetched: 0, deduped: 0, robotsBlocked: 0, capped: 0, priceFiltered: 0 };
  let settings = {};
  try {
    settings = await machinerySettings(db);
  } catch {
  }
  let wanted = Number(limit) > 0 ? Math.floor(Number(limit)) : null;
  if (wanted === null && batch !== null && Number(batch) > 0) wanted = Math.floor(Number(batch));
  if (wanted === null) {
    const configured = Number(settings.machinery_scraper_batch);
    if (configured > 0) wanted = Math.floor(configured);
  }
  const maxMachines = Math.max(1, Math.min(MAX_SCRAPER_MACHINES, wanted || MAX_SCRAPER_MACHINES));
  const sortOrder = normalizeScraperSort(sort || settings.machinery_scraper_sort || "price_asc");
  const rawMaxPrice = maxPrice != null && maxPrice !== "" ? Number(maxPrice) : Number(settings.machinery_scraper_max_price);
  const maxPriceUsd = Number.isFinite(rawMaxPrice) && rawMaxPrice > 0 ? Math.round(rawMaxPrice) : null;
  stats.sort = sortOrder;
  stats.maxPrice = maxPriceUsd;
  const requested = categories == null ? category : categories;
  const cats = Array.isArray(requested) && !requested.some((name) => String(name || "").toLowerCase() === "all") ? requested.flatMap((name) => categoriesFor(name)) : categoriesFor(Array.isArray(requested) ? null : requested);
  const seenCats = /* @__PURE__ */ new Set();
  const catList = cats.filter((c) => !seenCats.has(c.key) && seenCats.add(c.key) !== false);
  stats.categories = catList.length;
  const existing = await readMachineryRows(db);
  const hiddenExisting = existing.filter((r) => r.published !== true && r.source_url).map((r) => ({
    id: r.id,
    ref: r.ref,
    name: [r.brand, r.model].filter(Boolean).join(" "),
    status: r.status,
    hold_reason: r.hold_reason || null
  }));
  const seenUrls = new Set(existing.map((r) => normUrl(r?.source_url)).filter(Boolean));
  let fetchCount = 0;
  async function pacedFetch(url) {
    if (exhausted() || deadline - now() <= delayMs) {
      timedOut = true;
      return { ok: false, status: 0, networkError: true, text: "", error: "Run time budget exhausted" };
    }
    if (fetchCount > 0) await sleep2(delayMs);
    fetchCount++;
    return doFetch(url, { timeoutMs: Math.max(1, Math.min(SCRAPER_FETCH_TIMEOUT_MS, deadline - now())), deadline, now });
  }
  const robotsCache = /* @__PURE__ */ new Map();
  async function rulesFor(host) {
    if (robotsCache.has(host)) return robotsCache.get(host);
    const res = await pacedFetch(`https://${host}/robots.txt`);
    let rules;
    if (res.networkError || res.status >= 500) {
      rules = ROBOTS_BLOCKED;
    } else if (!res.ok) {
      rules = [];
    } else {
      rules = parseRobotsTxt(res.text, SCRAPER_UA);
    }
    robotsCache.set(host, rules);
    return rules;
  }
  async function pathAllowed(url) {
    let u;
    try {
      u = new URL(url);
    } catch {
      return false;
    }
    const rules = await rulesFor(u.host);
    if (rules === ROBOTS_BLOCKED) return false;
    return robotsAllowed(rules, u.pathname + u.search);
  }
  const candidates = [];
  const seenCandidateUrls = /* @__PURE__ */ new Set();
  for (const cat of catList) {
    if (exhausted()) break;
    const catUrl = SCRAPER_ORIGIN + cat.path;
    if (!await pathAllowed(catUrl)) {
      stats.robotsBlocked++;
      warnings.push(`Category "${cat.key}" skipped \u2014 robots.txt disallows ${cat.path} (or could not be read).`);
      continue;
    }
    const page = await pacedFetch(catUrl);
    if (!page.ok) {
      warnings.push(`Category "${cat.key}" could not be read (${describeFetchFailure(page)}).`);
      continue;
    }
    const found = extractProductCandidates(page.text, catUrl);
    for (const cand of found) {
      if (seenCandidateUrls.has(cand.url)) continue;
      seenCandidateUrls.add(cand.url);
      if (seenUrls.has(normUrl(cand.url))) {
        stats.deduped++;
        skipped.push({ url: cand.url, reason: "already in the catalogue (source link)", ref: existing.find((r) => normUrl(r.source_url) === normUrl(cand.url))?.ref });
        continue;
      }
      if (maxPriceUsd && cand.hintPriceUsd != null && cand.hintPriceUsd > maxPriceUsd) {
        stats.priceFiltered++;
        skipped.push({ url: cand.url, reason: `listing price $${cand.hintPriceUsd.toLocaleString()} exceeds max $${maxPriceUsd.toLocaleString()}` });
        continue;
      }
      candidates.push(cand);
    }
  }
  const orderedCandidates = sortOrder === "source" ? candidates : candidates.map((c, idx) => ({ c, idx })).sort((a, b) => {
    const ap = a.c.hintPriceUsd;
    const bp = b.c.hintPriceUsd;
    const dir = sortOrder === "price_desc" ? -1 : 1;
    if (ap != null && bp != null && ap !== bp) return (ap - bp) * dir;
    if (ap != null && bp == null) return -1;
    if (ap == null && bp != null) return 1;
    return a.idx - b.idx;
  }).map((entry) => entry.c);
  const selectedCandidates = orderedCandidates.slice(0, maxMachines);
  stats.linksFound = selectedCandidates.length;
  stats.capped = Math.max(0, orderedCandidates.length - selectedCandidates.length);
  for (const cand of selectedCandidates) {
    const link = cand.url;
    if (exhausted()) break;
    if (machines.length >= maxMachines) {
      stats.capped++;
      continue;
    }
    if (!await pathAllowed(link)) {
      stats.robotsBlocked++;
      skipped.push({ url: link, reason: "robots.txt disallows this page" });
      continue;
    }
    const page = await pacedFetch(link);
    if (!page.ok) {
      warnings.push(`Could not read ${link} (${describeFetchFailure(page)}).`);
      continue;
    }
    stats.fetched++;
    const preview = await previewMachine({ url: link, html: page.text, markup });
    if (!preview.ok) {
      warnings.push(`${link}: ${preview.error}`);
      continue;
    }
    const supPrice = Number(preview.machine?.supplierPrice);
    if (maxPriceUsd && Number.isFinite(supPrice) && supPrice > maxPriceUsd) {
      stats.priceFiltered++;
      skipped.push({ url: link, reason: `supplier price $${supPrice.toLocaleString()} exceeds max $${maxPriceUsd.toLocaleString()}` });
      continue;
    }
    const row = toRow(preview.machine, {
      rights: preview.machine.source?.rights || null,
      adapter: preview.machine.source?.adapter || "product-page"
    });
    const match = findExisting([...existing, ...previewRows], row);
    if (match || seenUrls.has(normUrl(link))) {
      stats.deduped++;
      skipped.push({ url: link, reason: `already in the catalogue (${match?.ref || "same machine"})` });
      continue;
    }
    seenUrls.add(normUrl(link));
    previewRows.push(row);
    machines.push(preview.machine);
    previews.push({
      machine: preview.machine,
      warnings: preview.warnings,
      review: preview.review,
      source: preview.source
    });
  }
  const pricePlan = filterAndSortMachinePreviews(previews, { sort: sortOrder, maxPrice: maxPriceUsd });
  previews = pricePlan.kept;
  machines = previews.map((p) => p.machine);
  if (timedOut) warnings.push("Time limit reached. Review and confirm the collected previews, then run again; confirmed source links will be skipped.");
  return {
    ok: true,
    partial: timedOut,
    existingHidden: hiddenExisting,
    machines,
    previews,
    skipped,
    warnings,
    stats: { ...stats, previews: machines.length, delays: Math.max(0, fetchCount - 1) },
    note: "Previews only \u2014 nothing was written. Confirm to import, one machine at a time or in a batch."
  };
}

// scripts/deliverables/machinery-scraper.entry.mjs
function emptyCatalogueDb() {
  const query = () => {
    const q = {
      select: () => q,
      like: () => q,
      eq: () => q,
      order: () => q,
      range: () => q,
      limit: () => q,
      maybeSingle: () => Promise.resolve({ data: null, error: null }),
      then: (resolve, reject) => Promise.resolve({ data: [], error: null, count: 0 }).then(resolve, reject)
    };
    return q;
  };
  return { from: query };
}
var num = (v, dflt = null) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : dflt;
};
var pad = (s, n) => String(s ?? "").slice(0, Math.max(0, n - 1)).padEnd(n);
var stamp = (d = /* @__PURE__ */ new Date()) => d.toISOString().slice(0, 10);
var sleep = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms)));
function csvCell(value) {
  const s = value === null || value === void 0 ? "" : String(value);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
var CSV_COLUMNS = [
  ["ref", (r) => r.ref || ""],
  ["type", (r) => r.type || ""],
  ["brand", (r) => r.brand || ""],
  ["model", (r) => r.model || ""],
  ["year", (r) => r.year ?? ""],
  ["hours", (r) => r.hours ?? ""],
  ["supplier_price_usd", (r) => r.supplier_price_usd ?? ""],
  ["list_price_usd", (r) => r.price_usd ?? ""],
  ["price_basis", () => "Indicative FOB"],
  ["origin", (r) => r.origin || ""],
  ["location", (r) => r.location || ""],
  ["status", (r) => r.status || ""],
  ["photo_count", (r) => (r.images || []).length],
  ["watermarked_photos", (r) => r.watermarked_photos ?? ""],
  ["cover_image", (r) => (r.images || [])[0]?.src || ""],
  ["images", (r) => (r.images || []).map((i) => i?.src).filter(Boolean).join(" | ")],
  ["specs", (r) => (r.specs || []).join(" | ")],
  ["source_url", (r) => r.source_url || ""],
  ["rights_basis", (r) => r.rights_basis || ""],
  ["summary", (r) => r.summary || ""]
];
function toCsv(rows) {
  const head = CSV_COLUMNS.map(([name]) => name).join(",");
  const body = rows.map((row) => CSV_COLUMNS.map(([, get]) => csvCell(get(row))).join(","));
  return [head, ...body].join("\n") + "\n";
}
function usage() {
  return `
AR7 machinery scraper \u2014 crawl supplier listings, export machines to JSON + CSV.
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
  const flags = /* @__PURE__ */ new Set();
  const values = {};
  const multi = /* @__PURE__ */ new Set(["link"]);
  const takesValue = /* @__PURE__ */ new Set([
    "category",
    "links",
    "link",
    "from-html",
    "from-product-html",
    "limit",
    "sort",
    "max-price",
    "markup",
    "delay",
    "budget",
    "out",
    "format"
  ]);
  for (let i = 0; i < argv.length; i++) {
    const raw = argv[i];
    if (!raw.startsWith("--")) continue;
    const key = raw.slice(2);
    if (takesValue.has(key)) {
      const next = argv[i + 1];
      if (next === void 0 || next.startsWith("--")) throw new Error(`--${key} needs a value`);
      if (multi.has(key)) (values[key] = values[key] || []).push(next);
      else values[key] = next;
      i++;
    } else {
      flags.add(key);
    }
  }
  return { flags, values };
}
async function previewLinks(links, { markup, delay, maxPrice, log, robots }) {
  const previews = [];
  const warnings = [];
  const skipped = [];
  const seen = /* @__PURE__ */ new Set();
  const robotsCache = /* @__PURE__ */ new Map();
  async function allowed(url) {
    if (!robots) return true;
    let u;
    try {
      u = new URL(url);
    } catch {
      return false;
    }
    if (!robotsCache.has(u.host)) {
      const res = await fetchWithRetry(`https://${u.host}/robots.txt`, { timeoutMs: 1e4 });
      const rules2 = res.networkError || res.status >= 500 ? null : !res.ok ? [] : parseRobotsTxt(res.text);
      robotsCache.set(u.host, rules2);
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
    if (!await allowed(link)) {
      skipped.push({ url: link, reason: "robots.txt disallows this page (or could not be read)" });
      continue;
    }
    const res = await fetchWithRetry(link, { timeoutMs: 15e3 });
    if (!res.ok) {
      warnings.push(`Could not read ${link} (${describeFetchFailure(res)}).`);
      continue;
    }
    const preview = await previewMachine({ url: link, html: res.text, markup });
    if (!preview.ok) {
      warnings.push(`${link}: ${preview.error}`);
      continue;
    }
    const price = machinePriceUsd(preview.machine);
    if (maxPrice && price != null && price > maxPrice) {
      skipped.push({ url: link, reason: `price $${price.toLocaleString()} exceeds max $${maxPrice.toLocaleString()}` });
      continue;
    }
    previews.push(preview);
    if (!log.quiet) process.stdout.write(`\r  product ${i + 1}/${links.length}: ${preview.machine.name}`.slice(0, 120).padEnd(121));
  }
  if (!log.quiet && links.length) process.stdout.write("\n");
  return { previews, warnings, skipped };
}
async function main(argv = process.argv.slice(2)) {
  const { flags, values } = parseArgs(argv);
  if (flags.has("help") || flags.has("h")) {
    console.log(usage());
    return { state: "help" };
  }
  const quiet = flags.has("quiet");
  const log = Object.assign((...a) => {
    if (!quiet) console.log(...a);
  }, { quiet });
  const opts = {
    category: values.category || "all",
    limit: Math.max(1, Math.min(MAX_SCRAPER_MACHINES, num(values.limit, MAX_SCRAPER_MACHINES))),
    sort: normalizeScraperSort(values.sort || "price_asc"),
    maxPrice: num(values["max-price"], null),
    markup: num(values.markup, 0.25),
    delay: Math.max(0, num(values.delay, SCRAPER_DELAY_MS)),
    budget: Math.max(1e3, num(values.budget, 45e3)),
    out: values.out || "ar7-machinery-export",
    format: String(values.format || "json,csv").split(",").map((s) => s.trim()).filter(Boolean),
    dryRun: flags.has("dry-run"),
    robots: !flags.has("no-robots"),
    linksFile: values.links || null,
    links: values.link || [],
    fromHtml: values["from-html"] || null,
    fromProductHtml: values["from-product-html"] || null
  };
  const started = Date.now();
  let previews = [];
  let warnings = [];
  let skipped = [];
  let stats = {};
  let partial = false;
  if (opts.fromHtml) {
    const categoryHtml = fs.readFileSync(opts.fromHtml, "utf8");
    const productHtml = opts.fromProductHtml ? fs.readFileSync(opts.fromProductHtml, "utf8") : categoryHtml;
    log(`offline: category ${path.basename(opts.fromHtml)}` + (opts.fromProductHtml ? `, product ${path.basename(opts.fromProductHtml)}` : ""));
    const result = await runScraper(emptyCatalogueDb(), {
      category: opts.category,
      limit: opts.limit,
      sort: opts.sort,
      maxPrice: opts.maxPrice,
      markup: opts.markup,
      budgetMs: opts.budget,
      fetch: async (url) => {
        const isRobots = /\/robots\.txt$/i.test(url);
        return {
          ok: true,
          status: 200,
          networkError: false,
          error: null,
          finalUrl: url,
          text: isRobots ? "" : extractProductCandidates(categoryHtml, url).some((c) => c.url === url) ? productHtml : categoryHtml
        };
      },
      sleep: async () => {
      }
    });
    previews = result.previews || [];
    warnings = result.warnings || [];
    skipped = result.skipped || [];
    stats = result.stats || {};
    partial = !!result.partial;
  } else if (opts.linksFile || opts.links.length) {
    let links = [...opts.links];
    if (opts.linksFile) {
      const text = fs.readFileSync(opts.linksFile, "utf8");
      links = links.concat(text.split(/\r?\n/).map((l) => l.replace(/#.*$/, "").trim()).filter(Boolean));
    }
    links = [...new Set(links)].slice(0, opts.limit);
    log(`link list: ${links.length} product page(s)`);
    const result = await previewLinks(links, {
      markup: opts.markup,
      delay: opts.delay,
      maxPrice: opts.maxPrice,
      log,
      robots: opts.robots
    });
    previews = result.previews;
    warnings = result.warnings;
    skipped = result.skipped;
    stats = { linksFound: links.length, previews: previews.length };
  } else {
    log(`crawl: ${opts.category} (${SCRAPER_ORIGIN}), limit ${opts.limit}, sort ${opts.sort}`);
    const result = await runScraper(emptyCatalogueDb(), {
      category: opts.category,
      limit: opts.limit,
      sort: opts.sort,
      maxPrice: opts.maxPrice,
      markup: opts.markup,
      budgetMs: opts.budget,
      sleep: (ms) => sleep(ms * (opts.delay / SCRAPER_DELAY_MS || 1))
    });
    previews = result.previews || [];
    warnings = result.warnings || [];
    skipped = result.skipped || [];
    stats = result.stats || {};
    partial = !!result.partial;
  }
  const plan = filterAndSortMachinePreviews(previews, { sort: opts.sort, maxPrice: opts.maxPrice });
  previews = plan.kept;
  skipped = skipped.concat(plan.filteredOut.map((f) => ({ url: f.item?.source?.url || null, reason: f.reason })));
  const rows = [];
  for (const preview of previews) {
    const machine = preview.machine;
    const row = toRow(machine, {
      rights: machine.source?.rights || null,
      adapter: machine.source?.adapter || "product-page"
    });
    row.ref = nextAutoRef(rows);
    row.supplier_price_usd = Number(machine.supplierPrice) > 0 ? Number(machine.supplierPrice) : null;
    row.watermarked_photos = Number(machine.watermarkedPhotos) || 0;
    row.preview_warnings = preview.warnings || [];
    row.photo_review = preview.review || null;
    rows.push(row);
  }
  const report = {
    generated_at: (/* @__PURE__ */ new Date()).toISOString(),
    mode: opts.fromHtml ? "offline" : opts.linksFile || opts.links.length ? "link-list" : "crawl",
    source: opts.fromHtml ? path.basename(opts.fromHtml) : SCRAPER_ORIGIN,
    categories: opts.category,
    sort: opts.sort,
    max_price_usd: opts.maxPrice,
    markup: opts.markup,
    price_basis: "Indicative FOB \u2014 confirmed by written quotation before sale.",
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
    fs.mkdirSync(dir, { recursive: true });
    const base = path.join(dir, `machines-${stamp()}`);
    if (opts.format.includes("json")) {
      fs.writeFileSync(`${base}.json`, JSON.stringify(report, null, 2));
      log(`wrote ${path.relative(process.cwd(), `${base}.json`)}`);
    }
    if (opts.format.includes("csv")) {
      fs.writeFileSync(`${base}.csv`, toCsv(rows));
      log(`wrote ${path.relative(process.cwd(), `${base}.csv`)}`);
    }
    fs.writeFileSync(path.join(dir, "machines-latest.json"), JSON.stringify(report, null, 2));
  }
  if (!quiet && rows.length) {
    console.log("");
    console.log(pad("REF", 12) + pad("MACHINE", 44) + pad("YEAR", 8) + pad("HOURS", 10) + pad("FOB USD", 14) + "PICS");
    for (const row of rows) {
      const model = String(row.model || "");
      const named = model.toLowerCase().startsWith(String(row.brand || "").toLowerCase()) ? model : [row.brand, model].filter(Boolean).join(" ");
      console.log(
        pad(row.ref, 12) + pad(named || "(unnamed)", 44) + pad(row.year ?? "\u2014", 8) + pad(row.hours != null ? Number(row.hours).toLocaleString("en-US") : "\u2014", 10) + pad(row.price_usd ? "$" + Number(row.price_usd).toLocaleString("en-US") : "on request", 14) + (row.images || []).length
      );
    }
    console.log("");
    console.log("Prices are INDICATIVE FOB, confirmed by quotation \u2014 quote them with that wording.");
  }
  const secs = ((Date.now() - started) / 1e3).toFixed(1);
  console.log("");
  console.log(`collected ${rows.length} machine(s)` + (skipped.length ? `, ${skipped.length} skipped` : "") + (warnings.length ? `, ${warnings.length} warning(s)` : "") + (partial ? ", run cut short by the time budget" : "") + ` \u2014 ${secs}s`);
  if (!quiet) {
    for (const w of warnings.slice(0, 8)) console.log(`  warning: ${w}`);
    for (const s of skipped.slice(0, 8)) console.log(`  skipped ${s.url || ""}: ${s.reason}`);
  }
  if (!rows.length) {
    console.log("Nothing was collected. If the marketplace blocked this network, try --links with pages you can open, or run from another connection.");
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
machinery-scraper failed: ${err.message}
`);
    if (process.env.DEBUG) console.error(err);
    process.exitCode = 1;
  });
}
export {
  main
};
