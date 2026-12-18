// Per-page titles, descriptions and structured data.
//
// The site is a single page with hash routing, so search engines and — more
// importantly for a business like this — WhatsApp, browser tabs and bookmarks
// all see one title unless we update it as the visitor moves around.
//
// Honesty rules that apply to everything below:
//   • vehicle metadata comes from the vehicle record, not the listing default;
//   • the Car/Offer JSON-LD only states what the page actually shows — real
//     availability, a price whose currency matches the published string, and
//     images that exist. Unsupported values are omitted, never invented;
//   • a vehicle that is confirmed missing (content hydrated, not in the list)
//     gets honest "no longer listed" metadata and noindex rather than
//     posing as a live listing;
//   • the FAQPage markup is scoped to /faq only (it used to sit in the static
//     shell where every route inherited it).
import {useEffect} from 'react';
import { vehicleSeo, vehicleFacts } from './vehicle-seo.js';
export { vehicleSeo, vehicleFacts } from './vehicle-seo.js';
import { hrefFor, carRef, slugify, PAGES } from './routing.js';
import { articleBySlug, articleSeo } from './news-data.js';
import { listPriceUSD, machineYear, machineHours } from './machinery-data.js';
import { destinationPath, knownBrand } from './sitemap-helpers.js';
import { destinationFacts, destinationFaqs } from './destinations.js';
import { modelMarketCopy, marketBySlug, MODEL_MARKET_MIN_CARS } from './model-markets.js';
import { priceWithOffer } from './offers.js';
import { LANGUAGES, DEFAULT_LANG, normalizeLangCode, langHref, translate } from './i18n.js';
import { SHARE_CARD, shareCardUrl, machineCardUrl } from './share-card.js';

// R38 (2026-11-12): localized titles/descriptions live in src/seo-i18n.js,
// which is loaded LAZILY alongside the language dictionaries — the English
// first paint never ships ~60 KB of strings it cannot show (the first-load
// JS budget pins this). The language provider (src/i18n.jsx) registers the
// map here and re-fires 'ar7:language' so useSeo re-stamps the head once
// the localized text is available; until then the English snippet serves.
let SEO_I18N = null;
export function registerSeoI18n(map) { SEO_I18N = map || null; }
// The dynamic pages' translated wrappers (one car, a brand, a model, a model in
// a market). Registered by the same lazy language chunk as the static snippets
// — src/i18n.jsx calls both when the dictionary lands. 2026-12-16: before this,
// a car page's <title> was English in all fifteen languages.
let DYN_SEO_I18N = null;
export function registerDynSeoI18n(dict) { DYN_SEO_I18N = dict || null; }
/** Fill a dynamic wrapper for `lang`, or null when this language has none. */
export function dynamicSeoI18n(lang, kind, vars = {}) {
  const pattern = DYN_SEO_I18N?.[lang]?.[kind];
  if (!pattern) return null;
  const fill = s => String(s).replace(/\{(\w+)\}/g, (_, k) => (vars[k] == null ? '' : String(vars[k])).trim());
  return { title: fill(pattern.title), short: pattern.short ? fill(pattern.short) : null, desc: fill(pattern.desc) };
}

export const BASE = 'https://ar7traders.com';

const PAGE_LABELS = {
  inventory: 'Vehicle Inventory', auction: 'Auction Bidding', services: 'Export Services',
  brands: 'Brands We Export', destinations: 'Shipping Destinations', tools: 'Import Cost Calculator',
  world: 'Global Network', howbuy: 'How to Buy', news: 'News & Guides', about: 'About',
  reviews: 'Reviews', faq: 'FAQ', contact: 'Contact',
  shipping: 'Shipping', machinery: 'Machinery & Equipment', 'japan-cars': 'Japan Cars',
  privacy: 'Privacy Policy', cookies: 'Cookie Policy', terms: 'Terms & Export Policy'
};

// Only canonicalize makes we explicitly recognize, so an unexpected query never
// creates a thin, misleading brand landing URL.
//
// 2026-12-18: this was a second, shorter list than the one routing uses, and the
// gap was visible on the live site — an Aston Martin car page linked
// `/cars/aston-martin`, which rendered the whole inventory under the inventory
// title and canonical. The list now lives in sitemap-helpers.js (knownBrand),
// the same one the router, the sitemap and the crawler renderer read.
const canonicalBrand = make => {
  const value = String(make ?? '').trim();
  if (!value || /^(all|any)$/i.test(value)) return null;
  return knownBrand(value);
};

/** Brand-specific landing metadata for a known inventory make filter. */
export function brandSeo(make) {
  const brand = canonicalBrand(make);
  if (!brand) return null;
  return {
    make: brand,
    title: `${brand} Used & Luxury Cars for Export from Japan | AR7 Traders`,
    description: `Explore ${brand} vehicles sourced in Japan. Request itemized FOB or CIF quotes, compare RoRo and container shipping, and review source-appropriate condition notes: translated auction sheets for auction-sourced vehicles and yard notes for dealer or showroom stock.`,
    canonicalPath: `/inventory?make=${encodeURIComponent(brand)}`
  };
}

export const PAGE_SEO = {
  home:        ['Car Exporter from Japan & China | Cars & Machinery | AR7 Traders',
                // 160 chars — ≤165 so Google shows it whole (2026-11-07 crawl report).
                'RHD cars from Japanese auctions, LHD cars from vetted Chinese suppliers and heavy machinery — inspected and shipped worldwide with one clear price to your port.'],
  // /japan-cars: the Japan car desk's published stock as its own page. It is a
  // named slice of the catalogue, so the copy says what it is and points at the
  // one canonical detail URL (/inventory/<ref>) rather than inventing a second.
  'japan-cars':['Japan Cars for Export | AR7 Traders',
                'Every car our Japan desk has listed for export: photographs, mileage, grade and an FOB price, with shipping cost to your port.'],
  // /left-hand-drive had no entry of its own, so applySeo() fell back to
  // PAGE_SEO.home: the China catalogue published the home page's title and
  // description, competing with / for the same query set. 2026-12-15.
  lhd:         ['Chinese Cars for Export | Left-Hand-Drive Stock | AR7 Traders',
                'Left-hand-drive cars sourced from vetted Chinese suppliers: photographs, specification, mileage and one FOB price with the export documents included.'],
  inventory:   ['Japanese Cars for Export | Live Stock | AR7 Traders',
                'Browse verified Japanese vehicles ready for export: Toyota, Nissan, Honda, Lexus, Mercedes and more, with mileage, grade and shipping cost to your port.'],
  auction:     ['Japan Car Auction Access | Bid With AR7 Traders',
                'Bid at Japanese car auctions with translated auction sheets, condition grading advice and an agreed maximum bid placed on your behalf.'],
  services:    ['Vehicle Export Services: Inspection & Shipping | AR7 Traders',
                'Sourcing, inspection, de-registration, export certificates, RoRo and container shipping, and customs paperwork handled end to end.'],
  brands:      ['Car Brands We Export | Toyota, Nissan, Lexus | AR7 Traders',
                'Explore the Japanese and European brands AR7 Traders sources at auction and exports worldwide, with typical pricing and availability.'],
  destinations:['Car Export Destinations & Ports | AR7 Traders',
                'Shipping routes, transit times, freight costs and import duty guidance for Pakistan, the UAE, Kenya, Tanzania, the UK and more.'],
  tools:       ['Import Cost Calculator | Duty & Shipping Estimates — AR7 Traders',
                'Estimate landed cost before you buy: freight by destination port, import duty by country and total cost for your vehicle.'],
  world:       ['Our Global Network | AR7 Traders Worldwide',
                'Explore AR7 Traders\u2019 shipping destinations, ports served and regional market guides.'],
  howbuy:      ['How to Buy a Car From Japan | Step-by-Step — AR7 Traders',
                'From telling us the car you want to collecting it at your port: the full AR7 Traders buying process explained in plain language.'],
  news:        ['Japanese Car Import News & Guides | AR7 Traders',
                'Auction tips, import rule changes, shipping updates and buying guides for importing vehicles from Japan.'],
  about:       ['About AR7 Traders | Japanese Vehicle Exporters',
                'Who we are, how we work, and how AR7 Traders sources and ships vehicles from Japan for buyers worldwide.'],
  reviews:     ['Japanese Car Exporter | Customer Reviews & Buyer Stories',
                'Genuine reviews of AR7 Traders: auction sheet translations, USS Tokyo bidding and RoRo & container shipping to Pakistan, the UK, UAE and Kenya.'],
  faq:         ['Japanese Car Import FAQ | Help — AR7 Traders',
                'Answers on auctions, grading, shipping times, duty, payment and paperwork for importing a vehicle from Japan.'],
  contact:     ['Contact AR7 Traders | Japan Export Desk',
                'Talk to our Japan export desk by email, phone or WhatsApp about sourcing and shipping your next vehicle.'],
  shipping:    ['Vehicle Shipping from Japan | RoRo & Container — AR7 Traders',
                'How AR7 Traders ships vehicles from Japan: RoRo and container sea freight, export documents, marine insurance and milestone tracking to your port.'],
  account:     ['Your Account | AR7 Traders',
                'Sign in to see your vehicle orders, payments received and remaining balance.'],
  portal:      ['Client Portal | AR7 Traders',
                'Track bids, shipments, documents and payments in the AR7 Traders client portal.'],
  machinery:   ['Construction Machinery for Export | AR7 Traders',
                'Excavators, wheel loaders, tippers and cranes sourced to order from vetted Chinese suppliers, inspected and shipped to your port. Indicative FOB prices.'],
  privacy:     ['Privacy Policy | AR7 Traders',
                'What AR7 Traders collects when you enquire or buy, where it is stored, how long we keep it and how to have it deleted.'],
  cookies:     ['Cookie Policy | AR7 Traders',
                'No advertising cookies, no cross-site tracking: every key this site stores on your device, listed and explained.'],
  terms:       ['Terms & Export Policy | AR7 Traders',
                'Prices, ordering, payment, shipping documents and the export compliance rules that govern buying a vehicle through AR7 Traders.'],
  crm:         ['AR7 Traders Staff CRM', 'Internal operations console for AR7 Traders staff: leads, customers, quotes, shipments and approvals.'],
  studio:      ['Responsive Preview | AR7 Traders', 'Preview the AR7 Traders website across phone, tablet, laptop and desktop.'],
  seo:         ['SEO Desk | AR7 Traders', 'Staff-only SEO audit desk: the same checks the AR7 SEO agent runs, on the live page.'],
  // /call/<room> — the browser-to-browser voice room an agent shares. Noindex,
  // but it is open in a tab during the call: without this entry the tab (and any
  // share preview) read "Car Exporter from Japan & China…" (2026-12-18).
  call:        ['Call Room | AR7 Traders', 'A private AR7 Traders voice room, opened from a link an agent sent you.']
};

// The /faq page renders these questions grouped by topic (the 3rd tuple
// element); the FAQPage JSON-LD destructures only [q, a] so markup and visible
// content never drift apart and schema.org receives only Question/Answer pairs.
export const FAQ_ITEMS = [
  ['How do Japanese car auctions work?', 'Licensed trade members inspect and bid on vehicles at wholesale auction houses across Japan. AR7 shortlists suitable lots, translates the inspector notes and places your agreed maximum bid on your behalf.', 'Auctions & condition'],
  ['Can I see the auction sheet before bidding?', 'For auction-sourced lots, yes — we share the Japanese auction sheet and a plain-English summary of the grades and marks before you commit to a bid. For dealer-stock vehicles, condition is reviewed from the dealer report and yard photographs.', 'Auctions & condition'],
  ['What do Japanese auction grades like 4.5, 4.0 and R mean?', 'Grades S, 5, 4.5 and 4.0 indicate overall condition and mileage Band, while panel codes like A1 (small scratch), U1 (minor dent) and W2 (paint wave) mark individual panels. An R or RA grade means repaired accident history — we flag those clearly before you decide.', 'Auctions & condition'],
  ['How is dealer stock different from an auction vehicle?', 'Auction vehicles sell on a scheduled bidding day at a hammer price in Japanese yen, whereas dealer-stock vehicles are already priced at Japanese dealerships for immediate reservation without waiting for an auction session.', 'Auctions & condition'],
  ['Can AR7 source a specific model?', 'Yes. Share your target make, model, year range, mileage cap, preferred colour and destination port. We monitor daily auction lists and Japanese dealer networks until a matching vehicle appears.', 'Auctions & condition'],
  ['What is included in the export price?', 'The listed vehicle price is an FOB (Free on Board) starting estimate in Japan. Your written quotation itemizes the vehicle price, Japanese inland transport and export preparation, ocean freight and marine transit insurance (CIF).', 'Pricing & payment'],
  ['What is the difference between FOB and CIF pricing?', 'FOB covers the vehicle and export preparation up to loading at the Japanese port. CIF (Cost, Insurance and Freight) adds sea freight to your destination port and marine transit insurance so you see the landed port cost before customs.', 'Pricing & payment'],
  ['How do I pay for a vehicle and what currencies are accepted?', 'Purchases are settled by international bank transfer (T/T) against an itemized proforma invoice, typically in USD or JPY. For auction bidding, a refundable deposit activates your bidding limit and the balance is invoiced after a successful purchase.', 'Pricing & payment'],
  ['Are the calculator numbers on the website final quotes?', 'No — all calculator outputs and transit windows on the website are planning estimates. Before you commit, our Japan export desk issues a written quotation with current carrier freight and documentation costs for your specific vehicle.', 'Pricing & payment'],
  ['How long does shipping take?', 'Sea transit depends on your destination port, carrier schedule and whether the vessel sails direct or transships. Typical planning windows range from roughly 18 to 42 days after loading in Japan.', 'Shipping & documents'],
  ['Should I choose RoRo or container shipping?', 'RoRo (Roll-on/Roll-off) is the standard, cost-effective choice for drivable cars, SUVs and vans. Dedicated or shared containers suit high-value supercars, low-clearance vehicles or multi-car dealership orders.', 'Shipping & documents'],
  ['Which export documents will I receive?', 'Every shipment is prepared with a Commercial Invoice, original Bill of Lading, Japanese Export Certificate (de-registration certificate) and marine insurance certificate, plus pre-shipment inspection certificates (such as QISJ, JEVIC or EAA) where required by your market.', 'Shipping & documents'],
  ['How do I track my vehicle?', 'Clients receive portal and WhatsApp updates covering yard arrival photos in Japan, pre-export inspection, vessel booking, Bill of Lading dispatch by courier and estimated port arrival.', 'Customs & arrival'],
  ['Who calculates import duty and clears the car at my port?', 'Import duty, local taxes and registration fees are always assessed by your own country’s customs authority under local rules. Your licensed clearing agent at the destination port submits the original documents we courier to you and confirms the exact duty payable.', 'Customs & arrival']
];

export const FAQ_TOPICS = [...new Set(FAQ_ITEMS.map(x => x[2]))];

/* ---------------------------------------------------------------------------
   Indexable landing pages
   ---------------------------------------------------------------------------
   /cars/<make> and /cars/<make>/<model> carry the searches that actually bring
   exporter traffic ("toyota land cruiser export", "used excavator for sale"),
   so each one gets its own title, description, canonical and ItemList — the
   structure BeForward and the machinery marketplaces rank with. The generic
   /inventory page keeps its own copy and never competes with them.
   --------------------------------------------------------------------------- */

const countryList = 'Pakistan, the UAE, Kenya, Tanzania, the UK and worldwide';

export function carsLandingSeo(make, model, count, market = null) {
  const m = canonicalBrand(make);
  if (!m) return null;
  const n = Number.isFinite(count) && count > 0 ? count : null;
  const stock = n ? `${n} ${n === 1 ? 'vehicle' : 'vehicles'} in stock` : 'live stock';
  // 2026-12-13 (§4.3 item 9): a model IN a market — "Toyota Harrier for sale in
  // Kenya". The title, description, H1 and canonical all come from one place
  // (src/model-markets.js), which is also what the crawler renderer and the
  // sitemap read, so the three can never describe different pages.
  const where = market ? marketBySlug(market) : null;
  // The gate, in the head as well as in the sitemap: a model with fewer than
  // MODEL_MARKET_MIN_CARS cars has no indexable market page, so the thin URL
  // canonicalises to the model page instead of competing with it.
  if (where && model && n && n >= MODEL_MARKET_MIN_CARS) {
    const copy = modelMarketCopy({
      make: m,
      model: String(model).replace(/\b\w/g, c => c.toUpperCase()),
      country: where.country,
      count: n || 0,
      port: where.port,
      transit: where.transit
    });
    return {
      title: copy.title,
      description: copy.description,
      h1: copy.h1,
      canonicalPath: `/cars/${slugify(m)}/${slugify(model)}/${where.slug}`,
      label: `${m} ${copy.h1.split(' for sale')[0].replace(`${m} `, '')}`
    };
  }
  if (model) {
    const label = String(model).replace(/\b\w/g, c => c.toUpperCase());
    return {
      title: `${m} ${label} for Sale from Japan | AR7 Traders`,
      description: `Browse ${m} ${label} vehicles from Japanese auctions and dealers. ${stock} · view specifications, photos and export prices, with shipping quoted to your port.`,
      h1: `${m} ${label} for export`,
      canonicalPath: `/cars/${slugify(m)}/${slugify(model)}`,
      label: `${m} ${label}`
    };
  }
  return {
    title: `Used ${m} Cars for Export from Japan | AR7 Traders`,
    description: `Used ${m} cars from Japanese auctions — mileage, grade and auction sheet, ${stock}, export price in USD and shipping to your port.`,
    h1: `Used ${m} cars for export`,
    canonicalPath: `/cars/${slugify(m)}`,
    label: m
  };
}

// FAQ content for the machinery catalogue pages, one set per type plus the
// hub. Same discipline as FAQ_ITEMS: the page renders these questions and
// the FAQPage JSON-LD destructures only [q, a], so markup and visible copy
// never drift apart. Every answer states only what the machinery desk
// actually does — sourced to order, indicative FOB, inspection before
// payment — and the incoterms FOB/CIF/RoRo are kept verbatim, never
// translated or reworded.
export const MACHINERY_FAQS = {
  all: [
    ['Does AR7 hold stock of construction machinery?', 'No — machines are sourced to order from vetted Chinese suppliers. The catalogue shows what we can present today, not a yard full of stock, and we never invent availability.'],
    ['What does the FOB price on the machinery pages include?', 'FOB (Free On Board) covers the machine and export preparation up to loading at the China port. Your written quotation adds ocean freight and insurance to your port so you see the full picture before you commit.'],
    ['How does sourcing a machine work?', 'You send the model or the work it has to do and the port it ships to. We reply with the unit, its price and freight options; hours are verified and inspection photos and video are sent before you pay anything.']
  ],
  excavators: [
    ['Are these used excavators in stock?', 'They are sourced to order from vetted Chinese suppliers — the page shows what we can present this month, not yard stock. Hours are verified against the meter and service record before any payment.'],
    ['What does the indicative FOB price cover?', 'The machine and export preparation up to loading at the China port. The written quotation adds freight to your port — flat-rack, container or breakbulk depending on the class of excavator.'],
    ['Can I inspect the excavator before paying?', 'Yes. We visit the machine, check the structure and undercarriage, verify the hour meter, and send a cold-start video with a full walkaround before any payment is made.']
  ],
  loaders: [
    ['Which wheel loaders can AR7 source?', 'The catalogue centres on 5-tonne wheel loaders, and the China desk sources other classes to order — send the model or the job it has to do and we find the unit.'],
    ['Are the listed loader prices final?', 'They are indicative FOB prices from vetted suppliers. The written quotation carries the current supplier price, the configuration you specify and freight to your port.'],
    ['Do loaders ship with parts support?', 'Filters, buckets, tyres and other common spares can be sourced and shipped with the machine, along with operator and service manuals.']
  ],
  trucks: [
    ['How are tipper trucks shipped?', 'Tippers and tractor heads ship breakbulk or RoRo to your port, with the export documents and loading photos prepared before departure.'],
    ['What does a truck quotation include?', 'The itemized quote lists the unit price, inland transport, export documentation and ocean freight (CIF) to your port — FOB is the starting figure shown on the page.'],
    ['Are the trucks new or used?', 'Both appear in the catalogue: quality-checked used units and new builds from the same vetted suppliers. Each listing says which, and the quotation confirms it.']
  ],
  cranes: [
    ['Which cranes can AR7 export?', 'Truck-mounted and rough-terrain cranes from Zoomlion and XCMG, with comparable units sourced to order. Lifting certificates accompany the units the suppliers certify.'],
    ['How is a crane shipped?', 'By flat-rack, container or breakbulk depending on the size, with loading photos and the export paperwork prepared before the vessel sails.'],
    ['Is the crane inspected before shipment?', 'Yes — usage is verified, the structure and boom are inspected, and working video is sent to you before any payment is made.']
  ]
};

// Machinery catalogue pages. Kept beside the car ones so every indexable
// landing page in the site is defined in exactly one place.
export const MACHINERY_SEO = {
  excavators: ['Used Excavators for Sale & Export | Doosan, Sany | AR7 Traders',
    'Crawler excavators from 13 to 37 tonnes sourced to order from vetted Chinese suppliers: Doosan, Sany and Komatsu, with indicative FOB prices.'],
  loaders: ['Wheel Loaders for Sale & Export | SDLG, LiuGong | AR7 Traders',
    'Five-tonne wheel loaders sourced to order from vetted Chinese suppliers, inspected with photos and video, and shipped to your port with the export documents.'],
  trucks: ['Tipper Trucks for Export | Shacman, Howo | AR7 Traders',
    'Heavy tipper trucks and tractor heads from Shacman, Sinotruk and Howo, sourced to order from vetted Chinese suppliers and shipped breakbulk to your port.'],
  cranes: ['Truck Cranes for Export | Zoomlion, XCMG | AR7 Traders',
    'Truck-mounted and rough-terrain cranes from Zoomlion and XCMG with lifting certificates, sourced to order from vetted Chinese suppliers.']
};

/**
 * One machine's page. The title carries the model people search for, the
 * description carries the number they care about, and both say the unit is
 * sourced to order — the honest version of availability, since we do not hold
 * these machines.
 */
export function machineSeo(machine, {percent = 0} = {}) {
  if (!machine) return null;
  const list = listPriceUSD(machine);
  const price = percent > 0 ? priceWithOffer(list, percent).now : list;
  const priced = price ? `indicative FOB $${Number(price).toLocaleString('en-US')}` : 'FOB price on request';
  // 2026-10-08: an unstated hour meter is "on request", never 0 — and an
  // unstated model year is left out of the sentence rather than printed as
  // "null" in a description Google reads.
  const hours = machineHours(machine);
  const usage = hours == null
    ? (machine.type === 'Trucks' ? 'km on request' : 'hours on request')
    : `${hours.toLocaleString('en-US')} ${machine.type === 'Trucks' ? 'km' : 'hours'}`;
  const year = machineYear(machine);
  const type = String(machine.type || '').toLowerCase().replace(/s$/, '');
  // 2026-11-13 (SEO audit): the single long sentence ran 190–199 characters
  // and Google truncated it on every machine page. Same pattern as
  // destinationSeo below — the longest version that fits the 165-character
  // budget wins, and the clauses that earn the click (usage, price) are
  // dropped last. Every tier keeps the house claims: sourced to order (never
  // "in stock"), indicative FOB, freight quoted to the buyer's port.
  const lead = `${year ? `${year} ` : ''}${machine.name} ${type} (${machine.ref})`;
  const tail = 'Freight quoted to your port.';
  const description = [
    `${lead} sourced to order from a vetted Chinese supplier — ${usage}, inspected, ${priced}. ${tail}`,
    `${lead} sourced to order from China — ${usage}, inspected, ${priced}. ${tail}`,
    `${lead} sourced to order from China — ${usage}, ${priced}. ${tail}`,
    `${lead} sourced to order from China — ${priced}. ${tail}`
  ].find(d => d.length <= 165) || `${lead} sourced to order from China. ${tail}`;
  return {
    title: `${machine.name} ${type} for export from China | AR7 Traders`,
    description,
    canonicalPath: `/machinery/${machine.type.toLowerCase()}/${machine.ref}`,
    price,
    listPrice: list,
    type
  };
}

/**
 * One market's page: /destinations/kenya (2026-10-08).
 *
 * The title carries the route the way a buyer types it, the description carries
 * the three facts that decide whether this exporter is usable for that market —
 * the port, the planning transit window and the models the route carries — and
 * both stay inside the length budgets src/seo-audit.js measures. Every price
 * claim is the house one: indicative FOB, confirmed by a written quotation.
 *
 * @param {Array|object} dest  a DEST tuple, or the facts object built from one
 */
export function destinationSeo(dest) {
  const f = Array.isArray(dest) ? destinationFacts(dest) : dest;
  if (!f || !f.country) return null;
  const title = `Japan to ${f.country} — Used Car Imports | AR7 Traders`;
  // Longest version that fits the 165-character budget the audit measures:
  // the models clause is what earns the click, so it is dropped last.
  const head = `Japan to ${f.country} used car imports via ${f.port}: ${f.transit} planning transit`;
  const tail = 'Indicative FOB, confirmed by written quotation.';
  const description = [
    `${head}, ${f.models.join(' · ')}, export documents couriered before arrival. ${tail}`,
    `${head}, ${f.models.slice(0, 2).join(' · ')}. ${tail}`,
    `${head}. ${tail}`
  ].find(d => d.length <= 165) || `${head}. ${tail}`;
  return {
    title,
    description,
    canonicalPath: destinationPath(f.country),
    h1: f.h1,
    label: f.country,
    faqs: destinationFaqs(Array.isArray(dest) ? dest : null) || []
  };
}

const MISSING_DESTINATION_SEO = [
  'Market guide not found | AR7 Traders',
  'We have no guide for that market yet. See the destinations we ship to from Japan — route facts, planning transit windows and the document pack each port needs.'
];

// 2026-12-18: an address that is not a page rendered the home page under the
// home page's title, self-canonical and indexable — every mistyped or invented
// URL became another copy of `/`. It is a not-found page, and says so.
const NOT_FOUND_SEO = [
  'Page not found | AR7 Traders',
  'That address does not exist on ar7traders.com. Start from the vehicle catalogue, the brands index or the shipping guides.'
];

const MISSING_VEHICLE_SEO = [
  'Vehicle no longer listed | AR7 Traders',
  'This vehicle is no longer in our current stock. Browse live Japanese vehicles ready for export on AR7 Traders.'
];

// An unpublished, sold or delisted machine. Without this the page fell
// through to the type catalogue's title while the visitor was looking at
// "That machine is not on the site any more" — and stayed indexable, so a
// removed machine kept its search result.
const MISSING_MACHINE_SEO = [
  'Machine no longer listed | AR7 Traders',
  'This machine is not on the site any more. Browse current machinery or ask us to source a similar unit.'
];

const MISSING_ARTICLE_SEO = [
  'Guide not found | AR7 Traders',
  'This buying guide could not be found. Browse our Japanese car import guides and market notes on AR7 Traders.'
];

// `doc` lets a caller aim the SEO module at a scratch document instead of the
// live one — the SEO desk's guide creator audits a draft article that way
// (document.implementation.createHTMLDocument) without touching the page it
// sits on. Default stays the live document, so every existing call is unchanged.
function setMeta(selector, attr, value, doc = document) {
  let el = doc.head.querySelector(selector);
  if (!el) {
    el = doc.createElement('meta');
    const [, k, v] = selector.match(/\[(\w+)="([^"]+)"\]/) || [];
    if (k) el.setAttribute(k, v);
    doc.head.appendChild(el);
  }
  el.setAttribute(attr, value);
}

function removeMeta(selector, doc = document) {
  const el = doc.head.querySelector(selector);
  if (el) el.remove();
}

// ---- per-page Open Graph images (owner-approved 2026-09-28) ----------------
// A small branded set of honest, real photographs — no invented stats,
// ratings, country counts or fabricated screenshots (CLAIMS-POLICY.md §2).
// Every URL is absolute; declared dimensions must match the actual file
// (asserted against the JPEG headers in scripts/seo-render.test.mjs):
//   • the default/home image is the static shell's own picture (kept so the
//     no-JS shell in index.html and the JS-applied head can never disagree);
//   • public/assets/og/*.jpg are 1200×630 crops of site photography;
//   • vehicle pages use the vehicle's own photo instead (width/height are
//     omitted there because a listing photo is not a 1200×630 asset).
const OG_DEFAULT = {
  image: BASE + '/assets/used-japanese-cars-auction-export-toyota-3.jpg',
  width: 1240, height: 800,
  alt: 'Japanese vehicles prepared for export by AR7 Traders'
};
const OG_SET = {
  inventory: {
    image: BASE + '/assets/og/inventory.jpg', width: 1200, height: 630,
    alt: 'Japanese vehicle photographed for export in a showroom yard'
  },
  shipping: {
    image: BASE + '/assets/og/shipping.jpg', width: 1200, height: 630,
    alt: 'Vehicles and shipping containers at a Japanese export port'
  },
  auction: {
    image: BASE + '/assets/og/auction.jpg', width: 1200, height: 630,
    alt: 'Vehicle inspection being carried out at a Japanese facility'
  },
  help: {
    image: BASE + '/assets/og/help.jpg', width: 1200, height: 630,
    alt: 'Japanese vehicle photographed for export'
  }
};
// Route → image group for every public route in PAGE_SEO (16). Staff routes
// are noindex and fall back to the default image.
export const PAGE_OG = {
  home: OG_DEFAULT,
  inventory: OG_SET.inventory, brands: OG_SET.inventory,
  auction: OG_SET.auction, services: OG_SET.auction, howbuy: OG_SET.auction,
  shipping: OG_SET.shipping, destinations: OG_SET.shipping, world: OG_SET.shipping,
  faq: OG_SET.help, news: OG_SET.help, reviews: OG_SET.help,
  contact: OG_SET.help, about: OG_SET.help, tools: OG_SET.help,
  machinery: OG_SET.shipping,
  lhd: OG_SET.inventory, 'japan-cars': OG_SET.inventory
};
export const ogFor = page => PAGE_OG[page] || OG_DEFAULT;

// ---- vehicle metadata helpers ------------------------------------------------

const carName = car => [car?.year, car?.make, car?.model].filter(Boolean).join(' ');

/** Numeric price from the published display string ('"$21,000"' → 21000). */
function priceNumber(price) {
  if (typeof price === 'number') return Number.isFinite(price) && price > 0 ? price : null;
  const s = String(price || '').trim();
  // Reject prose and ranges: stripping every non-digit could turn 'call 24/7'
  // or '10,000–15,000' into an invented numeric Offer.
  if (!/^(?:(?:US\$|USD\s*|\$|JPY\s*|¥|EUR\s*|€|GBP\s*|£|AED\s*|PKR\s*)\s*)?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?\s*(?:USD|JPY|EUR|GBP|AED|PKR)?$/i.test(s)) return null;
  const n = Number(s.replace(/[^0-9.]/g, ''));
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Currency that matches the published price string. The site's base display
 *  currency is USD; strings that carry another symbol keep their currency. */
function priceCurrency(price) {
  const s = String(price ?? '').trim();
  if (/^\u00a5|JPY/i.test(s)) return 'JPY';
  if (/^\u20ac|EUR/i.test(s)) return 'EUR';
  if (/^\u00a3|GBP/i.test(s)) return 'GBP';
  if (/AED/i.test(s)) return 'AED';
  if (/PKR/i.test(s)) return 'PKR';
  return 'USD';
}

/** schema.org availability that matches the record's status — or null when the
 *  status does not support an honest availability claim (auction lots are not
 *  AR7 stock, so no availability is published for them). */
function availabilityFor(car) {
  const s = String(car?.status || '').toLowerCase();
  if (!s) return 'https://schema.org/InStock';
  if (/sold|delivered/.test(s)) return 'https://schema.org/SoldOut';
  if (/auction|bidding|upcoming/.test(s)) return null;
  return 'https://schema.org/InStock';
}

/** Absolute image URL, or null when the record has no image (never
 *  'https://ar7traders.com/undefined'). */
function imageFor(src) {
  const s = String(src || '').trim();
  if (!s) return null;
  return /^https?:\/\//i.test(s) ? s : BASE + (s.startsWith('/') ? s : '/' + s);
}

/** Builds schema.org JSON-LD for a single vehicle's detail page. Only fields
 *  with real data are emitted; everything else is omitted, not faked. */
function vehicleJsonLd(car, carId, {percent = 0, until = null} = {}) {
  if (!car) return null;
  const name = carName(car);
  const km = Number(String(car.km || '').replace(/[^0-9]/g, '')) || undefined;
  const listPrice = priceNumber(car.price);
  const price = listPrice ? (percent > 0 ? priceWithOffer(listPrice, percent).now : listPrice) : null;
  const currency = listPrice ? priceCurrency(car.price) : null;
  const image = imageFor(car.image);
  const availability = availabilityFor(car);
  const url = BASE + hrefFor('inventory', carId);
  const data = {
    '@context': 'https://schema.org',
    '@type': 'Car',
    name,
    brand: {'@type': 'CarMake', name: car.make || undefined},
    model: car.model || undefined,
    image: image || undefined,
    url,
    vehicleTransmission: ({AT: 'Automatic transmission', MT: 'Manual transmission',
      CVT: 'CVT', DCT: 'Dual-clutch transmission'})[car.tr] || undefined,
    fuelType: ({Petrol: 'Gasoline', Diesel: 'Diesel', Hybrid: 'Hybrid',
      Electric: 'Electric'})[car.fuel] || undefined,
    seatingCapacity: car.seats || undefined,
    mileageFromOdometer: km ? {'@type': 'QuantitativeValue', value: km, unitCode: 'KMT'} : undefined,
    offers: price ? {
      '@type': 'Offer',
      price: String(price),
      priceCurrency: currency,
      availability: availability || undefined,
      url,
      priceValidUntil: percent > 0 ? until || undefined : undefined
    } : undefined
  };
  const cc = Number(String(car.eng || '').replace(/[^0-9]/g, ''));
  if (cc) data.vehicleEngine = {
    '@type': 'EngineSpecification',
    engineDisplacement: {'@type': 'QuantitativeValue', value: cc, unitCode: 'CMQ'}
  };
  // Drop keys with no value so the emitted JSON stays clean.
  return JSON.stringify(data, (k, v) => (v === undefined ? undefined : v));
}

/** Builds Article JSON-LD from a guide's visible copy and canonical URL. */
export function articleJsonLd(article) {
  const seo = articleSeo(article);
  if (!article || !seo) return null;
  const url = BASE + seo.canonicalPath;
  const data = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: article.title,
    description: seo.description,
    image: imageFor(seo.ogImage),
    url,
    mainEntityOfPage: {'@type': 'WebPage', '@id': url},
    author: {'@type': 'Organization', name: 'AR7 Traders', url: BASE + '/'},
    publisher: {
      '@type': 'Organization',
      name: 'AR7 Traders',
      url: BASE + '/',
      logo: {'@type': 'ImageObject', url: BASE + '/assets/ar7-logo.png'}
    },
    articleSection: article.cat
  };
  return JSON.stringify(data, (k, v) => (v === undefined ? undefined : v));
}

function setJsonLd(id, json, doc = document) {
  let el = doc.getElementById(id);
  if (!json) {
    if (el) el.remove();
    return;
  }
  if (!el) {
    el = doc.createElement('script');
    el.id = id;
    el.type = 'application/ld+json';
    doc.head.appendChild(el);
  }
  el.textContent = json;
}

export function applySeo(page, carId, car, opts = {}) {
  // opts.doc: aim at a scratch document instead of the live one (the SEO
  // desk's guide creator audits draft articles this way).
  // opts.articleList: resolve the article against a supplied list instead of
  // NEWS — a draft guide that is not in src/news-data.js yet still audits.
  const doc = opts.doc || document;
  const isVehiclePage = page === 'inventory' && carId != null && String(carId) !== '';
  const vehicleMissing = !!(isVehiclePage && !car && opts.vehicleMissing);
  // A URL naming a machine that is not in the published list — unpublished,
  // archived or sold. The page renders its own "no longer listed" state; this
  // keeps the tags honest and takes it out of the index.
  const machineMissing = !!(page === 'machinery' && opts.machineRef && !opts.machine);
  const brand = page === 'inventory' && !isVehiclePage ? brandSeo(opts.make) : null;
  const landing = page === 'inventory' && !isVehiclePage ? carsLandingSeo(opts.make, opts.model, opts.vehicleCount, opts.market) : null;
  const machineTypeSeo = page === 'machinery' && opts.machineType ? MACHINERY_SEO[String(opts.machineType).toLowerCase()] : null;
  // One machine's own page beats the type page: it is more specific, it is what
  // the visitor asked for, and it is the page that can rank for the model.
  const machinePage = page === 'machinery' && opts.machine ? machineSeo(opts.machine, {percent: opts.machineOfferPercent || 0}) : null;
  // A market page names its market in the URL; an unknown slug renders the
  // "no guide for that market" state and leaves the index rather than being
  // served as a duplicate of the hub.
  const destPage = page === 'destinations' && opts.destination ? destinationSeo(opts.destination) : null;
  const destMissing = !!(page === 'destinations' && opts.destSlug && !destPage);
  const isArticlePage = page === 'news' && carId != null && String(carId) !== '';
  const article = isArticlePage ? articleBySlug(carId, opts.articleList) : null;
  const articleMissing = isArticlePage && !article;
  const artSeo = article ? articleSeo(article) : null;

  // A route the router could not resolve (the raw segment becomes `page`).
  const unknownPage = !PAGES.has(page);

  const [title, description] = unknownPage
    ? NOT_FOUND_SEO
    : vehicleMissing
    ? MISSING_VEHICLE_SEO
    : machineMissing
      ? MISSING_MACHINE_SEO
      : (isVehiclePage && car)
      ? vehicleSeo(car, carId)
      : articleMissing
        ? MISSING_ARTICLE_SEO
        : artSeo
          ? [artSeo.title, artSeo.description]
          : landing
            ? [landing.title, landing.description]
            : machinePage
              ? [machinePage.title, machinePage.description]
              : machineTypeSeo
                ? machineTypeSeo
                : brand
                ? [brand.title, brand.description]
                : destMissing
                ? MISSING_DESTINATION_SEO
                : destPage
                ? [destPage.title, destPage.description]
                : (PAGE_SEO[page] || PAGE_SEO.home);
  // One car, one URL (2026-12-18). A vehicle is reachable by its stock ref
  // (`/inventory/0710232A30260801W001`) and by its internal id
  // (`/inventory/43`); both rendered a full page that canonicalised to ITSELF, so
  // the same car was two indexable URLs splitting its own ranking. The canonical
  // is the public reference — the same string the sitemap lists and every
  // internal link uses — whichever form the visitor arrived on.
  // carRef() reads stock_no || id; a fixture or a hand-entered row can carry
  // neither, and "undefined" is not a reference — fall back to the ref the
  // visitor arrived on rather than publishing a URL that 404s.
  const refFromCar = isVehiclePage && car ? String(carRef(car) || '') : '';
  const vehicleRef = refFromCar && refFromCar !== 'undefined' && refFromCar !== 'null'
    ? refFromCar
    : (carId != null && String(carId) !== '' ? String(carId) : '');
  const vehicleCanonical = (isVehiclePage && car && !vehicleMissing && vehicleRef)
    ? BASE + '/inventory/' + encodeURIComponent(vehicleRef)
    : null;
  const url = unknownPage
    ? BASE + '/'
    : vehicleCanonical
    ? vehicleCanonical
    : machineMissing
    ? BASE + '/machinery'
    : articleMissing
      ? BASE + '/news'
      : artSeo
        ? BASE + artSeo.canonicalPath
        : landing
          ? BASE + landing.canonicalPath
          : machinePage
            ? BASE + machinePage.canonicalPath
            : machineTypeSeo
              ? BASE + '/machinery/' + String(opts.machineType).toLowerCase()
              : brand
                ? BASE + brand.canonicalPath
                : destMissing
                ? BASE + '/destinations'
                : destPage
                ? BASE + destPage.canonicalPath
                : BASE + hrefFor(page, carId);
  const noindex = unknownPage || ['crm', 'account', 'portal', 'studio', 'seo', 'call'].includes(page) || vehicleMissing || machineMissing || articleMissing || destMissing;

  // Which language this render serves (2026-11, international SEO). The
  // provider stamps the visitor's choice on <html data-lang> before it
  // announces `ar7:language`; a scratch document (build-time prerender, SEO
  // desk audits) carries no stamp and is English. A non-English page is its
  // own canonical at the ?lang= variant — never an "alternate of the English
  // page" — which is what lets Google index all 15 language versions.
  // Noindex pages stay on the clean URL: there is nothing to rank.
  const lang = (!noindex && normalizeLangCode(opts.lang ?? doc.documentElement?.getAttribute('data-lang'))) || DEFAULT_LANG;
  const pageUrl = langHref(url, lang);

  // 2026-11-12 (R38, owner backlog "localized titles/descriptions"): the
  // ?lang= variants used to repeat the English title/description on the
  // results page — the one place an international buyer decides whether to
  // click. When the render landed on plain PAGE_SEO (a static public route,
  // none of the dynamic cases above fired), a non-English language swaps in
  // the hand-written translation from src/seo-i18n.js. Dynamic pages
  // (vehicles, brands, articles, machines, markets) compose their text from
  // live data and stay English for now; a missing entry falls back to
  // English rather than mixing languages.
  const usedPageSeo = !vehicleMissing && !machineMissing && !(isVehiclePage && car) &&
    !articleMissing && !artSeo && !landing && !machinePage && !machineTypeSeo &&
    !brand && !destMissing && !destPage;
  const i18nEntry = usedPageSeo && lang !== DEFAULT_LANG
    ? SEO_I18N?.[lang]?.[PAGE_SEO[page] ? page : 'home'] : null;
  const i18nSeo = Array.isArray(i18nEntry) && i18nEntry.length === 2 ? i18nEntry : null;
  // Dynamic pages (2026-12-16): the wrapper is translated, the facts and the
  // names are not. A car keeps its make and model exactly as the listing spells
  // them; {facts} carries the mileage/fuel/transmission/price the card shows.
  const dynSeo = (() => {
    if (lang === DEFAULT_LANG || i18nSeo) return null;
    if (isVehiclePage && car && !vehicleMissing) {
      return dynamicSeoI18n(lang, 'veh', {
        name: [car.year, car.make, car.model].filter(Boolean).join(' ').trim() || 'AR7 Traders',
        facts: vehicleFacts(car)
      });
    }
    if (landing) {
      const where = opts.market ? marketBySlug(opts.market) : null;
      if (where && opts.model) {
        return dynamicSeoI18n(lang, 'market', {
          make: landing.label.split(' ')[0], model: String(opts.model).replace(/\b\w/g, c => c.toUpperCase()), market: where.country
        });
      }
      return dynamicSeoI18n(lang, 'land', { label: landing.label });
    }
    return null;
  })();
  const title2 = dynSeo ? (dynSeo.title.length <= 65 ? dynSeo.title : (dynSeo.short || dynSeo.title))
    : i18nSeo ? i18nSeo[0] : title;
  const description2 = dynSeo ? dynSeo.desc : i18nSeo ? i18nSeo[1] : description;

  doc.title = title2;
  setMeta('meta[name="description"]', 'content', description2, doc);
  setMeta('meta[property="og:type"]', 'content', artSeo ? 'article' : 'website', doc);
  setMeta('meta[property="og:title"]', 'content', title2, doc);
  setMeta('meta[property="og:description"]', 'content', description2, doc);
  setMeta('meta[property="og:url"]', 'content', pageUrl, doc);
  setMeta('meta[property="og:locale"]', 'content', lang, doc);
  setMeta('meta[name="twitter:title"]', 'content', title2, doc);
  setMeta('meta[name="twitter:description"]', 'content', description2, doc);

  // Per-page preview image: the generated 1200×630 share card on vehicle
  // pages, the guide's own photo on /news/<slug>, otherwise the page's mapped
  // branded asset. twitter:image stays in lockstep, og:image:alt describes what
  // the image actually shows, and width/height only ever describe the real
  // asset (never left stale from a previously visited route).
  //
  // Why a card and not the listing photo (2026-11-26): a shared car link is
  // forwarded between buyers, and the raw yard photo arrived with no name, no
  // price and a different shape for every listing. /api/og/<ref> draws the same
  // photo with the vehicle's own name, specs and price at a fixed size — and
  // since it is built from the same record the page shows, it can never name a
  // car that is not there. The crawler rewrite (api/site-content.js) publishes
  // exactly the same URL, so a share never depends on JavaScript running.
  const vehicleCard = isVehiclePage && car && String(carId ?? '').trim()
    ? shareCardUrl(BASE, carId) : null;
  // Machinery gets the same treatment: a supplier photo hot-linked from a
  // Chinese marketplace is often refused by messengers, and it never said what
  // the machine actually is. /api/og/m/<ref> draws it from the record instead.
  const machineRef = String(opts.machineRef ?? opts.machine?.ref ?? '').trim();
  const machineCard = machinePage && machineRef ? machineCardUrl(BASE, machineRef) : null;
  const articlePhoto = artSeo ? imageFor(artSeo.ogImage) : null;
  const cardOg = image => ({ image, width: SHARE_CARD.width, height: SHARE_CARD.height, type: SHARE_CARD.type });
  const og = isVehiclePage
    ? (vehicleCard
      ? { ...cardOg(vehicleCard), alt: carName(car) + ' at AR7 Traders' }
      : OG_DEFAULT)
    : (artSeo && articlePhoto)
      ? { image: articlePhoto, width: null, height: null, alt: article.title }
      : machinePage
        ? (machineCard
          ? { ...cardOg(machineCard), alt: `${opts.machine.name} for export from China` }
          : { image: machineShareImage(opts.machine), width: null, height: null, alt: `${opts.machine.name} for export from China` })
        : ogFor(page);
  setMeta('meta[property="og:image"]', 'content', og.image, doc);
  setMeta('meta[property="og:image:alt"]', 'content', og.alt, doc);
  setMeta('meta[name="twitter:image"]', 'content', og.image, doc);
  if (og.width && og.height) {
    setMeta('meta[property="og:image:width"]', 'content', String(og.width), doc);
    setMeta('meta[property="og:image:height"]', 'content', String(og.height), doc);
  } else {
    removeMeta('meta[property="og:image:width"]', doc);
    removeMeta('meta[property="og:image:height"]', doc);
  }
  // Only the generated card has a known encoding; the photo assets keep their
  // existing behaviour of declaring nothing rather than guessing.
  if (og.type) setMeta('meta[property="og:image:type"]', 'content', og.type, doc);
  else removeMeta('meta[property="og:image:type"]', doc);
  setMeta('meta[name="robots"], meta[name="robots"]', 'content',
    noindex ? 'noindex,nofollow' : 'index,follow,max-image-preview:large,max-snippet:-1', doc);

  let link = doc.head.querySelector('link[rel="canonical"]');
  if (!link) {
    link = doc.createElement('link');
    link.rel = 'canonical';
    doc.head.appendChild(link);
  }
  link.href = pageUrl;

  // hreflang (2026-11): every indexable page exists in all 15 languages at
  // ?lang= variants of its canonical URL; English is the clean URL and the
  // x-default. The set is computed from the clean URL, so every variant
  // publishes the SAME set and lists itself in it — the bidirectional
  // confirmation Google requires before honouring hreflang. The prerender
  // (scripts/prerender-guides.jsx) runs this same code, so every prerendered
  // head (destinations, guides, static pages, machinery) carries the set in
  // the first HTML pass; shell-served routes get it when the app boots, which
  // Google's render pass sees — same as the canonical. Noindex pages: none.
  for (const el of Array.from(doc.head.querySelectorAll('link[rel="alternate"][hreflang]'))) el.remove();
  if (!noindex) {
    const addAlt = (code, href) => {
      const alt = doc.createElement('link');
      alt.rel = 'alternate';
      alt.setAttribute('hreflang', code);
      alt.href = href;
      doc.head.appendChild(alt);
    };
    for (const l of LANGUAGES) addAlt(l.code, langHref(url, l.code));
    addAlt('x-default', url);
  }

  // Breadcrumb rich result: inventory and guide detail routes retain their
  // three-level parent context; other top-level routes remain Home → Page.
  const crumbs = [
    {'@type': 'ListItem', position: 1, name: 'Home', item: BASE + '/'}
  ];
  if (page && page !== 'home') {
    if (isArticlePage && article) {
      crumbs.push({'@type': 'ListItem', position: 2, name: PAGE_LABELS.news, item: BASE + '/news'});
      crumbs.push({'@type': 'ListItem', position: 3, name: article.title, item: url});
    } else if (isVehiclePage && car) {
      crumbs.push({'@type': 'ListItem', position: 2, name: 'Inventory', item: BASE + '/inventory'});
      crumbs.push({'@type': 'ListItem', position: 3, name: carName(car), item: url});
    } else if (landing) {
      crumbs.push({'@type': 'ListItem', position: 2, name: 'Inventory', item: BASE + '/inventory'});
      crumbs.push({'@type': 'ListItem', position: 3, name: landing.label, item: url});
    } else if (machinePage) {
      crumbs.push({'@type': 'ListItem', position: 2, name: 'Machinery', item: BASE + '/machinery'});
      crumbs.push({'@type': 'ListItem', position: 3, name: String(opts.machineType), item: BASE + '/machinery/' + String(opts.machineType).toLowerCase()});
      crumbs.push({'@type': 'ListItem', position: 4, name: opts.machine.name, item: url});
    } else if (machineTypeSeo) {
      crumbs.push({'@type': 'ListItem', position: 2, name: 'Machinery', item: BASE + '/machinery'});
      crumbs.push({'@type': 'ListItem', position: 3, name: String(opts.machineType), item: url});
    } else if (destPage) {
      crumbs.push({'@type': 'ListItem', position: 2, name: PAGE_LABELS.destinations, item: BASE + '/destinations'});
      crumbs.push({'@type': 'ListItem', position: 3, name: destPage.label, item: url});
    } else if (brand) {
      crumbs.push({'@type': 'ListItem', position: 2, name: 'Inventory', item: BASE + '/inventory'});
      crumbs.push({'@type': 'ListItem', position: 3, name: brand.make, item: url});
    } else {
      const label = PAGE_LABELS[page] || title;
      crumbs.push({'@type': 'ListItem', position: crumbs.length + 1, name: label, item: url});
    }
  }
  setJsonLd('breadcrumb-jsonld', JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: crumbs
  }), doc);

  // A landing page is a list, so it says so: ItemList of the vehicles (or
  // machine types) the page actually shows. This is what earns the
  // list-style rich result and tells crawlers what the page is for.
  setJsonLd('list-jsonld', landing ? JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: landing.h1,
    numberOfItems: Number.isFinite(opts.vehicleCount) ? opts.vehicleCount : undefined,
    itemListOrder: 'https://schema.org/ItemListOrderDescending',
    url
  }) : null, doc);

  // Vehicle structured data on the detail page only.
  setJsonLd('vehicle-jsonld', vehicleJsonLd(isVehiclePage ? car : null, vehicleRef || carId,
    {percent: opts.vehicleOfferPercent || 0, until: opts.vehicleOfferUntil || null}), doc);

  // A machine is a product, and its page may describe one: name, brand, the
  // type as category, the price we actually show, and the photos we hold.
  // Availability is stated as what it is — sourced to order, never InStock.
  setJsonLd('machine-jsonld', machinePage ? JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: opts.machine.name,
    category: String(opts.machine.type),
    sku: opts.machine.ref,
    brand: {'@type': 'Brand', name: opts.machine.brand},
    description: opts.machine.summary,
    image: machineImagesFor(opts.machine).map(imageFor).filter(Boolean).slice(0, 6),
    offers: machinePage.price ? {
      '@type': 'Offer',
      price: String(machinePage.price),
      priceCurrency: 'USD',
      availability: 'https://schema.org/PreOrder',
      url,
      priceValidUntil: opts.machineOfferUntil || undefined,
      seller: {'@type': 'Organization', name: 'AR7 Traders'}
    } : undefined
  }) : null, doc);

  // Article structured data exists only for a guide that resolves (from NEWS,
  // or from opts.articleList when the SEO desk audits a draft).
  // setJsonLd removes the node on /news, any other route, or an unknown slug.
  setJsonLd('article-jsonld', articleJsonLd(isArticlePage && article ? article : null), doc);

  // FAQ markup scoped to /faq — it must not ride along on every route.
  setJsonLd('faq-jsonld', page === 'faq' ? JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: FAQ_ITEMS.map(([q, a]) => ({
      '@type': 'Question',
      name: q,
      acceptedAnswer: {'@type': 'Answer', text: a}
    }))
  }) : null, doc);

  // Machinery catalogue FAQ — /machinery and each type page render these
  // questions visibly, so the FAQPage markup describes content that is on the
  // page. Single-machine pages and the "no longer listed" state get none.
  // Its own node id keeps it independent of the /faq-only block above.
  const machineryFaq = page === 'machinery' && !machinePage && !machineMissing
    ? (MACHINERY_FAQS[String(opts.machineType || '').toLowerCase()] || MACHINERY_FAQS.all)
    : null;
  setJsonLd('machinery-faq-jsonld', machineryFaq ? JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: machineryFaq.map(([q, a]) => ({
      '@type': 'Question',
      name: q,
      acceptedAnswer: {'@type': 'Answer', text: a}
    }))
  }) : null, doc);

  // Market FAQ — /destinations/<market> renders these five questions visibly
  // (src/main.jsx DestinationPage), so the markup describes content that is on
  // the page. Its own node id keeps it independent of /faq and the machinery
  // block; an unknown market slug gets none.
  const destFaq = destPage && !destMissing && Array.isArray(destPage.faqs) && destPage.faqs.length
    ? destPage.faqs : null;
  setJsonLd('destination-faq-jsonld', destFaq ? JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: destFaq.map(([q, a]) => ({
      '@type': 'Question',
      name: q,
      acceptedAnswer: {'@type': 'Answer', text: a}
    }))
  }) : null, doc);

  // ---- AEO/GEO (2026-11-12, R39) -------------------------------------------
  // Answer engines (Google AI Overviews, ChatGPT, Perplexity) assemble their
  // answers from machine-readable facts. Two additions:
  //
  // /howbuy — a HowTo built from the SAME eight steps the page renders
  // (hb.s1..s8 in the i18n dictionary, via translate() so markup always
  // matches the visible copy — including when the page is read in Urdu).
  // "How do I buy a car from Japan?" is the single highest-intent question
  // in this business, and a stepped answer with our name on it is the
  // snippet we want quoted.
  setJsonLd('howto-jsonld', page === 'howbuy' ? JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'HowTo',
    name: doc.title,
    description: getMetaContent('meta[name="description"]', doc),
    step: [1, 2, 3, 4, 5, 6, 7, 8].map(i => ({
      '@type': 'HowToStep',
      position: i,
      name: translate(lang, `hb.s${i}t`),
      text: translate(lang, `hb.s${i}p`)
    }))
  }) : null, doc);

  // Home — Organization + WebSite identity. The contact facts mirror
  // public/llms.txt (already public); no invented social profiles.
  setJsonLd('org-jsonld', page === 'home' ? JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': [{
      '@type': 'Organization',
      '@id': BASE + '/#organization',
      name: 'AR7 Traders',
      url: BASE + '/',
      logo: BASE + '/assets/ar7-mark-256.webp',
      description: 'Vehicle exporter: RHD cars from Japanese auctions, LHD cars from vetted Chinese suppliers and heavy machinery, inspected and shipped worldwide.',
      contactPoint: {
        '@type': 'ContactPoint',
        contactType: 'sales',
        email: 'ar7tradersinfo@gmail.com',
        telephone: '+44 7347 132624',
        availableLanguage: LANGUAGES.map(l => l.label)
      }
    }, {
      '@type': 'WebSite',
      '@id': BASE + '/#website',
      name: 'AR7 Traders',
      url: BASE + '/',
      publisher: {'@id': BASE + '/#organization'},
      inLanguage: LANGUAGES.map(l => l.code),
      // Sitelinks search box: Google may render a search field under the
      // ar7traders.com result and send the query straight to /inventory?q=…
      // (the Inventory page reads ?q on load — see InnerPage in main.jsx).
      potentialAction: {
        '@type': 'SearchAction',
        target: {
          '@type': 'EntryPoint',
          urlTemplate: BASE + '/inventory?q={search_term_string}'
        },
        'query-input': 'required name=search_term_string'
      }
    }]
  }) : null, doc);
}

/** Current content of a head meta tag (JSON-LD helpers read what applySeo
 *  itself just stamped, so description text is never duplicated here). */
function getMetaContent(sel, doc) {
  return doc.head?.querySelector(sel)?.getAttribute('content') || '';
}

/** Keeps the tab title, share preview and structured data in step with the page. */
export function useSeo(page, carId, car, opts = {}) {
  const vehicleMissing = !!opts.vehicleMissing;
  const make = opts.make ?? null;
  const model = opts.model ?? null;
  const machineType = opts.machineType ?? null;
  const machineRef = opts.machineRef ?? null;
  const machine = opts.machine ?? null;
  const machineOfferPercent = opts.machineOfferPercent ?? 0;
  const machineOfferUntil = opts.machineOfferUntil ?? null;
  const vehicleOfferPercent = opts.vehicleOfferPercent ?? 0;
  const vehicleOfferUntil = opts.vehicleOfferUntil ?? null;
  const vehicleCount = opts.vehicleCount ?? null;
  // The market page's facts (a DEST tuple) and the slug in the URL: the slug
  // alone tells applySeo that a market was asked for and did not resolve.
  const destination = opts.destination ?? null;
  const destSlug = opts.destSlug ?? null;
  // The market of a model×market landing page (/cars/toyota/harrier/kenya).
  const market = opts.market ?? null;
  useEffect(() => {
    const run = () => applySeo(page, carId, car, { vehicleMissing, make, model, market, machineType, machineRef, machine,
      machineOfferPercent, machineOfferUntil, vehicleOfferPercent, vehicleOfferUntil, vehicleCount,
      destination, destSlug });
    run();
    // A language switch moves the canonical between the clean URL and its
    // ?lang= variant (and back) without any route change — re-stamp the head
    // when the provider announces it. On first load the provider's effect
    // runs AFTER this one (child effects fire first), so the listener is
    // already in place when a stored/URL language is announced.
    if (typeof window === 'undefined') return undefined;
    window.addEventListener('ar7:language', run);
    return () => window.removeEventListener('ar7:language', run);
  }, [page, carId, car, vehicleMissing, make, model, market, machineType, machineRef, machine,
      machineOfferPercent, machineOfferUntil, vehicleOfferPercent, vehicleOfferUntil, vehicleCount,
      destination, destSlug]);
}

/** The machine's own photograph for a share card, or the site card. */
function machineShareImage(machine) {
  const first = (Array.isArray(machine?.images) && machine.images.filter(Boolean)[0]) || machine?.image;
  return imageFor(first) || OG_DEFAULT.image;
}

const machineImagesFor = machine => (Array.isArray(machine?.images) ? machine.images.filter(Boolean) : machine?.image ? [machine.image] : []);
