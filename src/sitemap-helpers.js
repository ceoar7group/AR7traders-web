// Shared helpers for vehicle URL building — used by BOTH client routing
// (src/routing.js) and server sitemap (api/site-content.js).
//
// Extracted 2026-09-29 to deduplicate carRef/hrefFor that were previously
// inlined in two places and pinned by scripts/sitemap-vehicles.test.mjs.
// The pin remains valid: both originals now import from here, so the test
// still guarantees the URLs match.
//
// Keep this module tiny and dependency-free — it must work in both Vite
// (browser) and Vercel Serverless (Node) runtimes.

export function carRef(c) {
  if (!c) return '';
  const stock = c.stock_no && String(c.stock_no).trim();
  return stock || String(c.id);
}

/**
 * The public reference of a machine: `AR7-MC-001`.
 *
 * Mirrors `carRef` for cars. The router, the CRM, the importer and the
 * sitemap must all agree on what identifies a machine, so they call this
 * rather than each reaching for `ref` or `id` and disagreeing.
 */
export function machineRef(m) {
  if (!m) return '';
  return String(m.ref ?? m.id ?? '').trim();
}

/** The catalogue slug of a machine type: `Excavators` -> `excavators`. */
export function machineTypeSlug(m) {
  return String(m?.type || '').trim().toLowerCase();
}

/** The catalogue page for one type: /machinery/excavators */
export function machineTypePath(type) {
  const slug = machineTypeSlug({ type });
  return slug ? '/machinery/' + slug : '/machinery';
}

/** One machine's own page: /machinery/excavators/AR7-MC-001 */
export function machinePath(type, ref) {
  const base = machineTypePath(type);
  const r = machineRef({ ref });
  return r ? base + '/' + encodeURIComponent(r) : base;
}

/**
 * The URL of one machine's own page: /machinery/<type-slug>/<REF>.
 *
 * Mirrors `hrefFor` for cars: the client router (src/routing.js), the
 * catalogue (src/machinery-data.js) and the sitemap must agree on one URL
 * shape, so all three call this rather than each building the string.
 *
 * Kept as the historical name (it predates machinePath) and now simply
 * forwards to it, so there is exactly one implementation.
 */
export function machineHrefFor(type, ref) {
  return machinePath(type, ref);
}

/**
 * One market's own URL: `/destinations/kenya`.
 *
 * 2026-10-08 (traffic): the `/destinations` picker is a control on one page —
 * useful to a visitor already here, invisible to a search engine. "import a
 * used car from japan to kenya" is a query with a real answer, and it needs a
 * URL of its own to be answered by: one H1, that market's route facts, its
 * documents, its FAQ markup and one canonical. This is the single definition of
 * that path, shared by the router, the sitemap, the SEO module and the API.
 */
export function destinationPath(country) {
  const s = slugify(String(country || '').trim());
  return s ? `/destinations/${s}` : '/destinations';
}

export function hrefFor(page, carId) {
  if (!page || page === 'home') return '/';
  // The LHD catalogue lives at a spelled-out path, not /lhd, so the address
  // reads the way a buyer would say it and the sitemap entry matches.
  if (page === 'lhd') return '/left-hand-drive';
  if ((page === 'inventory' || page === 'news') && carId) {
    return '/' + page + '/' + encodeURIComponent(String(carId));
  }
  return '/' + page;
}

/**
 * Canonical display name for a brand slug (`mercedes-benz` -> `Mercedes-Benz`).
 *
 * 2026-10-03 (SEO): landing paths carry slugs, but the inventory filter and
 * every heading must keep the real brand name. Kept here — not in seo.js —
 * because routing.js imports this file and seo.js imports routing.js, so a
 * lookup there would be a cycle.
 */
const BRAND_NAMES = {
  toyota: 'Toyota', lexus: 'Lexus', honda: 'Honda', nissan: 'Nissan', mazda: 'Mazda',
  'mercedes-benz': 'Mercedes-Benz', bmw: 'BMW', porsche: 'Porsche', 'land-rover': 'Land Rover',
  audi: 'Audi', suzuki: 'Suzuki', subaru: 'Subaru', mitsubishi: 'Mitsubishi', daihatsu: 'Daihatsu',
  'rolls-royce': 'Rolls-Royce', bentley: 'Bentley', lamborghini: 'Lamborghini', ferrari: 'Ferrari',
  bugatti: 'Bugatti', mclaren: 'McLaren', mini: 'MINI', volkswagen: 'Volkswagen', ford: 'Ford',
  chevrolet: 'Chevrolet', hyundai: 'Hyundai', kia: 'Kia', volvo: 'Volvo', jeep: 'Jeep',
  // 2026-12-18: the showroom has carried an Aston Martin DB11 for months. It was
  // the one make in stock missing from this map, so `/cars/aston-martin` — a link
  // every Aston Martin car page publishes — title-cased a raw slug into
  // "Aston-Martin" and the head refused the landing entirely (see knownBrand).
  'aston-martin': 'Aston Martin'
};

/**
 * A make we publish by name — from a display name ("Aston Martin") or a slug
 * ("aston-martin") — or null for anything else.
 *
 * 2026-12-18: this site had TWO brand lists and they disagreed. Routing knew 28
 * makes (BRAND_NAMES above) and linked `/cars/<make>` for every one of them,
 * while the head kept its own private list of 20 (`SEO_BRANDS` in seo.js). A
 * crossing of the two — Aston Martin, MINI, Volkswagen, Ford, Chevrolet,
 * Hyundai, Kia, Volvo, Jeep — rendered the PLINTH: the plain `/inventory` head,
 * canonical and title, under a URL that promised a brand page. One list now,
 * and `canonicalBrand()` in seo.js reads it, so a landing that exists in the
 * link graph also exists in the head.
 */
export function knownBrand(value) {
  const key = String(value || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  if (!key) return null;
  return BRAND_NAMES[key] || null;
}

export function brandFromSlug(slug) {
  const key = String(slug || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  if (!key) return null;
  if (BRAND_NAMES[key]) return BRAND_NAMES[key];
  // Unknown make: title-case the slug so an odd brand still reads properly
  // instead of showing a raw URL fragment in a heading.
  return key.split('-').map(w => w ? w[0].toUpperCase() + w.slice(1) : w).join('-');
}

/** URL slug for a make or model name: "Land Cruiser" -> "land-cruiser". */
export function slugify(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * The indexable landing path for a brand (and optionally a model):
 *   carLandingPath('Toyota')                  -> '/cars/toyota'
 *   carLandingPath('Toyota', 'Land Cruiser')  -> '/cars/toyota/land-cruiser'
 * Shared with the serverless sitemap so a crawl target and a link can never
 * drift apart.
 */
export function carLandingPath(make, model, country) {
  const m = slugify(make);
  if (!m) return '/inventory';
  const mo = model ? slugify(model) : '';
  // 2026-12-13 (§4.3 item 9): a model in a market — /cars/toyota/harrier/kenya.
  // A country without a model is not a page this site has (that is
  // /destinations/<country>), so it is ignored rather than half-built.
  const c = mo && country ? slugify(country) : '';
  return '/cars/' + m + (mo ? '/' + mo : '') + (c ? '/' + c : '');
}

// Promote model families represented by several trim descriptions as well as
// exact models, so popular landings such as Prius are discoverable.
export function topVehicleModels(cars, limit = 16) {
  // 2026-12-18: this used to emit BOTH the model string and its first word, so
  // every trim became a landing page of its own — `Alphard Z`,
  // `Alphard 2.5S C Package`, `Harrier S` — and a first word that is not a model
  // at all became one: "Land Cruiser Prado TX" produced `/cars/toyota/land`.
  // Thin pages competing with each other, linked from every car page.
  //
  // Models now roll up into the family the stock itself shows. Two models
  // belong together when they open with the same word(s); a family's name is
  // the longest run of words every member starts with:
  //   Harrier + Harrier S + Harrier Z Leather Package → Harrier
  //   Alphard Z + Alphard 2.5S C Package              → Alphard
  //   Land Cruiser Prado TX + Land Cruiser 250 VX     → Land Cruiser
  // Nothing is invented: a model with no sibling keeps its whole listed name
  // (that is why a bare "Land" can no longer appear), and a family is ranked by
  // all of its cars, so a trim-heavy model is not pushed below a one-car model.
  const counts = new Map();
  for (const c of cars || []) {
    const name = String(c?.model || '').trim();
    if (!name) continue;
    const key = slugify(name);
    if (!key) continue;
    const entry = counts.get(key) || { name, count: 0, words: name.toLowerCase().split(/\s+/).filter(Boolean) };
    entry.count++;
    counts.set(key, entry);
  }
  const all = [...counts.values()];
  const shared = (a, b) => {
    let i = 0;
    while (i < a.words.length && i < b.words.length && a.words[i] === b.words[i]) i++;
    return i;
  };
  // Single-linkage clustering over "they open with the same word".
  const cluster = new Map(all.map((e, i) => [e, i]));
  const find = e => {
    let i = cluster.get(e);
    while (cluster.get(all[i]) !== i) i = cluster.get(all[i]);
    return i;
  };
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      if (shared(all[i], all[j]) >= 1) {
        const a = find(all[i]), b = find(all[j]);
        if (a !== b) cluster.set(all[b], a);
      }
    }
  }
  const families = new Map();
  for (const entry of all) {
    const root = find(entry);
    const family = families.get(root) || { members: [], count: 0 };
    family.members.push(entry);
    family.count += entry.count;
    families.set(root, family);
  }
  const shown = family => {
    // The family's name is the longest word run shared by every member; the
    // spelling comes from the stock, never from a template.
    let head = family.members[0].words;
    for (const member of family.members) head = head.slice(0, shared({ words: head }, member));
    const verbatim = family.members.find(m => m.words.length === head.length);
    if (verbatim) return verbatim.name;
    const first = family.members[0].name.split(/\s+/);
    return first.slice(0, head.length).join(' ');
  };
  return [...families.values()]
    .map(family => ({ name: shown(family), count: family.count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, limit)
    .map(x => x.name);
}

/** A numeric price or an explicitly USD-labelled price, never another currency. */
export function publishedUsdPrice(value) {
  if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? value : null;
  const s = String(value ?? '').trim();
  if (!/^(?:(?:US\$|USD\s*|\$)\s*)?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?$/i.test(s)) return null;
  const n = Number(s.replace(/^(?:US\$|USD\s*|\$)\s*/i, '').replace(/,/g, ''));
  return Number.isFinite(n) && n > 0 ? n : null;
}
