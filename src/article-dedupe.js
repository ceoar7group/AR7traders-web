// ---------------------------------------------------------------------------
// Article identity, duplicate detection and cover uniqueness — one place.
// ---------------------------------------------------------------------------
// 2026-12-18 (owner: "make sure that duplicate articles should not be generated
// or published, and check the articles if there are any duplicates, fix them").
//
// Two separate things live under the word "duplicate":
//
//   1. THE SAME PIECE twice — two rows that answer one buyer question in
//      almost the same words. Production had four such pairs (the NZ and UK
//      checklists each went live twice, plus two Pakistan-import-rules stories
//      and two "imports under the gift scheme" stories). Two pages competing
//      for one query is worse than one good page: neither becomes the answer.
//   2. THE SAME COVER twice — the owner has reported this repeatedly. A cover
//      is unique by SCENE, not by filename: `og/shipping.jpg` and
//      `…shipping-1.webp` are the same photograph, and `-3.jpg`/`-3.webp` are
//      the same picture in two containers.
//
// This module is pure and shared by the API (before a row is written), the SEO
// desk (reporting what exists) and the tests. It never deletes anything: the
// caller decides what to do with a duplicate.
import { articleSlug } from './news-data.js';

/** Strip a leaked "| AR7 Traders" site suffix: it belongs to the <title> template. */
const stripSiteSuffix = title => String(title || '')
  .replace(/\s*[|\u2013\u2014-]\s*AR7\s*Traders\s*$/i, '')
  .replace(/\s+I\s+AR7\s*Traders\s*$/i, '')
  .trim();

/** Country and market aliases, folded so "the UK" and "United Kingdom" match. */
const ALIASES = {
  uk: ['united', 'kingdom'],
  gb: ['united', 'kingdom'],
  britain: ['united', 'kingdom'],
  england: ['united', 'kingdom'],
  nz: ['new', 'zealand'],
  uae: ['united', 'arab', 'emirates'],
  emirates: ['united', 'arab', 'emirates'],
  dubai: ['united', 'arab', 'emirates'],
  usa: ['united', 'states'],
  us: ['united', 'states'],
  america: ['united', 'states'],
  drc: ['dr', 'congo'],
  png: ['papua', 'new', 'guinea'],
  trinidad: ['trinidad', 'tobago']
};

/** Words that carry no subject: they only pad a title. */
const STOP = new Set([
  'a', 'an', 'the', 'and', 'or', 'of', 'to', 'from', 'for', 'in', 'on', 'at', 'by',
  'with', 'into', 'your', 'our', 'its', 'it', 'is', 'are', 'be', 'this', 'that', 'these',
  'how', 'what', 'when', 'where', 'why', 'who', 'guide', 'guides', 'article',
  'complete', 'full', 'all', 'you', 'we', 'ar7', 'traders', 'now', 'right', 'today',
  'explained', 'overview', 'introduction'
]);

/** The words a title is really about. Pure — safe in a Worker or a test. */
export function titleTokens(title) {
  const raw = String(articleSlug(stripSiteSuffix(title)) || '').split('-').filter(Boolean);
  const out = [];
  for (let i = 0; i < raw.length; i++) {
    const word = raw[i];
    if (ALIASES[word]) { out.push(...ALIASES[word]); continue; }
    if (STOP.has(word)) continue;
    if (word.length < 2) continue;
    // Crude but SYMMETRIC fold: "vehicles"/"vehicle", "importing"/"import",
    // "shipping"/"ship". It only has to be consistent, not linguistically
    // correct — both titles go through the same reducer.
    let w = word;
    // Length gate matters: "united" must NOT fold to "unit" (that is a
    // country, not a verb). Only long words lose their -ing/-ed ending.
    if (w.length > 6 && /(ing|ed)$/.test(w)) {
      w = w.replace(/(ing|ed)$/, '');
      if (/([a-z])\1$/.test(w)) w = w.slice(0, -1);      // shipp → ship
      if (w.length > 3 && w.endsWith('e')) w = w.slice(0, -1);
    }
    if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) w = w.slice(0, -1);
    out.push(w);
  }
  return [...new Set(out)];
}

/** Jaccard overlap of two titles' subject words: 1 = same words, 0 = nothing shared. */
export function titleSimilarity(a, b) {
  const A = new Set(titleTokens(a));
  const B = new Set(titleTokens(b));
  if (!A.size || !B.size) return 0;
  let common = 0;
  for (const t of A) if (B.has(t)) common++;
  return common / (A.size + B.size - common);
}

/** Six-word shingles of a body — cheap near-duplicate evidence for two rows. */
export function bodyShingles(body, size = 6) {
  const words = String(body || '').toLowerCase().replace(/\[editor review[^\]]*\]/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ').trim().split(/\s+/).filter(Boolean);
  if (words.length < size) return new Set(words);
  const out = new Set();
  for (let i = 0; i + size <= words.length && out.size < 4000; i++) out.add(words.slice(i, i + size).join(' '));
  return out;
}

/** Jaccard overlap of two bodies' 6-word shingles. Expensive-ish: compare few pairs. */
export function bodySimilarity(a, b) {
  const A = bodyShingles(a);
  const B = bodyShingles(b);
  if (!A.size || !B.size) return 0;
  let common = 0;
  for (const s of A) if (B.has(s)) common++;
  return common / (A.size + B.size - common);
}

/**
 * Markets a title talks about. Two checklists aimed at different countries are
 * NOT duplicates however similar their template is — "Japan to Kenya" and
 * "Japan to the UK" share six of eight words and would otherwise be merged.
 */
const MARKET_ALIASES = [
  ['united kingdom', ['united-kingdom', 'uk', 'britain', 'great-britain', 'england', 'london']],
  ['kenya', ['kenya', 'mombasa', 'nairobi']],
  ['pakistan', ['pakistan', 'karachi', 'port-qasim', 'lahore']],
  ['nigeria', ['nigeria', 'lagos', 'tin-can', 'tin-can-island', 'apapa']],
  ['ghana', ['ghana', 'tema', 'accra']],
  ['tanzania', ['tanzania', 'dar-es-salaam']],
  ['mozambique', ['mozambique', 'beira', 'maputo']],
  ['zambia', ['zambia', 'lusaka', 'dar-es-salaam']],
  ['zimbabwe', ['zimbabwe', 'harare', 'beira']],
  ['south africa', ['south-africa', 'durban', 'johannesburg']],
  ['uganda', ['uganda', 'kampala', 'mombasa']],
  ['rwanda', ['rwanda', 'kigali', 'dar-es-salaam']],
  ['new zealand', ['new-zealand', 'nz', 'auckland', 'tauranga']],
  ['australia', ['australia', 'sydney', 'melbourne', 'brisbane']],
  ['united arab emirates', ['united-arab-emirates', 'uae', 'dubai', 'jebel-ali']],
  ['saudi arabia', ['saudi-arabia', 'jeddah', 'dammam']],
  ['qatar', ['qatar', 'doha', 'hamad']],
  ['malta', ['malta', 'marsaxlokk']],
  ['cyprus', ['cyprus', 'limassol']],
  ['ireland', ['ireland', 'dublin']],
  ['papua new guinea', ['papua-new-guinea', 'png', 'lae', 'port-moresby']],
  ['trinidad and tobago', ['trinidad-and-tobago', 'trinidad', 'tobago', 'port-of-spain']],
  ['guyana', ['guyana', 'georgetown']],
  ['jamaica', ['jamaica', 'kingston']],
  ['fiji', ['fiji', 'suva', 'lautoka']],
  ['mauritius', ['mauritius', 'port-louis']],
  ['madagascar', ['madagascar', 'toamasina']],
  ['djibouti', ['djibouti']],
  ['sudan', ['sudan', 'port-sudan']],
  ['somalia', ['somalia', 'mogadishu', 'berbera']],
  ['dr congo', ['dr-congo', 'drc', 'democratic-republic-of-congo', 'matadi']],
  ['united states', ['united-states', 'usa', 'us', 'america']],
  ['canada', ['canada', 'vancouver', 'montreal']]
];

/** Which markets a headline names (empty when it names none). */
export function marketsIn(title) {
  const slug = articleSlug(stripSiteSuffix(title));
  if (!slug) return [];
  return MARKET_ALIASES
    .filter(([, aliases]) => aliases.some(a => new RegExp('(^|-)' + a + '(-|$)').test(slug)))
    .map(([market]) => market);
}

/** A cover is unique by SCENE, never by filename (see the header comment). */
const OG_ALIASES = {
  shipping: 'japanese-car-auction-inspection-shipping-1',
  auction: 'japan-used-car-export-stock-honda-vezel--4',
  inventory: 'used-japanese-cars-auction-export-toyota-1',
  help: '',
  home: ''
};
export const coverScene = image => {
  const path = String(image || '').trim();
  if (!path) return '';
  const stem = (path.split('/').pop() || '').replace(/\.(jpe?g|webp|png)$/i, '').replace(/-(\d{3}|800|400)$/i, '');
  if (path.startsWith('/assets/og/')) return OG_ALIASES[stem] || '';
  return stem;
};

/** The article a duplicate set should keep: published first, then the fullest. */
export function pickKeeper(rows = []) {
  return [...rows].sort((a, b) =>
    Number(b.published === true) - Number(a.published === true)
    || String(b.body || '').length - String(a.body || '').length
    || String(a.created_at || '').localeCompare(String(b.created_at || ''))
  )[0] || null;
}

/**
 * Group rows that are the SAME piece.
 *
 * Two rows are duplicates when their subjects overlap heavily AND either their
 * titles are near-identical or their bodies share most sentences. A title test
 * alone would merge "Japan to Kenya checklist" with "Japan to UAE checklist"
 * (six of seven words are the same); the body test is what tells them apart.
 *
 * Returns [{ keep, drop, score, reason }] — never mutates the input.
 */
export function findArticleDuplicates(rows = [], { titleThreshold = 0.9, likelyThreshold = 0.6, bodyThreshold = 0.5 } = {}) {
  const list = (Array.isArray(rows) ? rows : [])
    .filter(r => r && String(r.title || '').trim())
    .map(r => ({ ...r, id: r.id, slug: articleSlug(r.title) }));
  const pairs = [];
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j];
      const sameSlug = a.slug && a.slug === b.slug;
      // Two titles made of one shared word ("Coverless A" / "Coverless B") carry
      // no subject at all: too little signal to call anything a duplicate.
      const union = new Set([...titleTokens(a.title), ...titleTokens(b.title)]);
      if (!sameSlug && union.size < 3) continue;
      // A different year, price or model number is a different piece.
      const num = t => (String(t).match(/\d+/g) || []).join(',');
      if (!sameSlug && num(a.title) && num(b.title) && num(a.title) !== num(b.title)) continue;
      const titleScore = titleSimilarity(a.title, b.title);
      // Different destinations are different pieces, however alike the template.
      const ma = marketsIn(a.title), mb = marketsIn(b.title);
      if (ma.length && mb.length && !ma.some(m => mb.includes(m))) continue;
      if (!sameSlug && titleScore < titleThreshold) {
        // A restated headline ("Pakistan car import rules explained" vs
        // "Importing a car into Pakistan: rules and costs") needs the body
        // evidence before it counts as the same piece.
        if (titleScore < likelyThreshold) continue;
        if (bodySimilarity(a.body, b.body) < bodyThreshold) continue;
      }
      const bodyScore = sameSlug || titleScore >= titleThreshold ? 1 : bodySimilarity(a.body, b.body);
      pairs.push({ a, b, score: sameSlug ? 1 : Math.max(titleScore, bodyScore),
        reason: sameSlug ? 'identical canonical URL'
          : titleScore >= titleThreshold
            ? `same headline (${Math.round(titleScore * 100)}% subject overlap, word order/abbreviation only)`
            : `same piece (${Math.round(titleScore * 100)}% subject overlap and ${Math.round(bodyScore * 100)}% of the body reads the same)` });
    }
  }
  // Merge pairs into groups so three copies of one piece are one finding.
  const groups = [];
  for (const pair of pairs) {
    const hit = groups.find(g => g.rows.some(r => r.id === pair.a.id || r.id === pair.b.id));
    if (hit) {
      for (const row of [pair.a, pair.b]) if (!hit.rows.some(r => r.id === row.id)) hit.rows.push(row);
      hit.reason = hit.reason || pair.reason;
    } else groups.push({ rows: [pair.a, pair.b], reason: pair.reason, score: pair.score });
  }
  return groups.map(g => {
    const keep = pickKeeper(g.rows);
    return { keep, drop: g.rows.filter(r => r.id !== keep.id), score: g.score, reason: g.reason };
  });
}

/**
 * Is `candidate` a duplicate of anything already stored?
 * Returns { duplicate: true, of, score, reason } or null.
 */
export function duplicateOf(candidate, rows = [], options = {}) {
  if (!candidate || !String(candidate.title || '').trim()) return null;
  const slug = articleSlug(candidate.title);
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!row || !row.title) continue;
    if (slug && articleSlug(row.title) === slug) {
      return { duplicate: true, of: row, score: 1, reason: 'the same title already exists (same canonical URL)' };
    }
  }
  const findings = findArticleDuplicates([candidate, ...rows], options);
  const mine = findings.find(f => [f.keep, ...f.drop].some(r => r.title === candidate.title));
  if (!mine) return null;
  const other = mine.keep.title === candidate.title ? mine.drop[0] : mine.keep;
  return { duplicate: true, of: other || null, score: mine.score, reason: mine.reason };
}

/** Which scenes are already taken, and which cover to give a new article. */
export function coverUsage(rows = []) {
  const used = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    const scene = coverScene(row?.image);
    if (!scene) continue;
    if (!used.has(scene)) used.set(scene, []);
    used.get(scene).push(row);
  }
  return used;
}

export function duplicateCovers(rows = []) {
  return [...coverUsage(rows).entries()]
    .filter(([, group]) => group.length > 1)
    .map(([scene, group]) => ({ scene, rows: group, keep: pickKeeper(group) }));
}
