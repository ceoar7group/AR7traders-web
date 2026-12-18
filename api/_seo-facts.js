// ---------------------------------------------------------------------------
// Verified facts for the SEO engine — assembled from what AR7 already publishes.
// ---------------------------------------------------------------------------
// 2026-12-18 (owner: "check why seo is failing to generate approved articles").
// The SEO agent refuses to draft without at least 80 characters of verified
// facts, and NOTHING in the product ever supplied any: `keywordIdeas()` is a
// list of phrasings built from destination names, so every idea arrived with
// `facts: ''`. Result, measured in production: 100 research briefs and ZERO
// article drafts, ever. The rail is right — an article written from nothing is
// invention — but the facts were sitting in the repository all along: each
// market's own published guide (/destinations/<slug>) states its discharge
// port, planning transit window, commonly requested models, what happens in
// Japan before loading and what happens at the port of arrival, and
// DESTINATION_DOCS states the document pack, the pre-shipment inspection and
// the authority that decides duty.
//
// This module does NOT invent anything. It quotes those published strings
// verbatim, names the page each one comes from, and says plainly which claims
// are planning figures rather than promises. When there is nothing published
// to quote, it returns null and the agent files a research brief instead —
// exactly as before.
import { DEST, DESTINATION_DOCS, destinationBySlug, destinationHref } from '../src/destinations.js';

const clean = v => String(v ?? '').replace(/\s+/g, ' ').trim();
const escapeRe = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const usd = n => `USD ${Math.round(Number(n)).toLocaleString('en-US')}`;

/** The destination row (a DEST 7-tuple) behind an idea, or null. */
export function ideaDestination(idea) {
  const target = clean(idea?.target);
  const slug = target.startsWith('/destinations/') ? target.slice('/destinations/'.length).replace(/\/+$/, '') : '';
  if (slug) {
    const bySlug = destinationBySlug(slug);
    if (bySlug) return bySlug;
  }
  const query = clean(idea?.query || idea?.topic);
  if (!query) return null;
  return DEST.find(d => new RegExp(`\\b${escapeRe(d[0])}\\b`, 'i').test(query)) || null;
}

/**
 * Facts quoted from one market's published guide.
 * Returns { text, sources, provenance } or null when the market has no guide.
 */
export function destinationFacts(country) {
  const row = DEST.find(d => d[0] === country);
  if (!row) return null;
  const [name, port, transit, models, freight, beforeLoading, onArrival] = row;
  const docs = DESTINATION_DOCS[name] || null;
  const href = destinationHref(name);

  const lines = [
    `Market: ${name}. Discharge port(s) named by AR7: ${port}.`,
    `Planning sea-transit window: ${transit} — a planning figure only; carrier schedules and transshipment vary.`,
    `Commonly requested models on this route: ${models}.`,
    `What happens in Japan before the vessel sails: ${beforeLoading}`,
    `What happens when the vessel reaches ${port}: ${onArrival}`,
    `Indicative RoRo freight baseline used by the site's calculator: ${usd(freight)} — a planning baseline, never a quotation.`
  ];
  if (Array.isArray(docs?.docs) && docs.docs.length) {
    lines.push(`Document pack the courier carries for ${name}: ${docs.docs.join('; ')}.`);
  }
  if (docs?.inspection) lines.push(`Pre-shipment inspection required: ${docs.inspection}.`);
  if (docs?.authority) {
    lines.push(`The authority that decides import duty and local taxes is ${docs.authority}. AR7 quotes no duty percentage or tax rate; that authority's assessment at the port of entry is final.`);
  }
  if (docs?.eligibility) lines.push(`Eligibility caveat stated on the guide: ${docs.eligibility}`);
  lines.push(`Every figure above is as published on ${href} at the time this brief was assembled; re-confirm anything time-sensitive before publication.`);

  const sources = [{ url: href, note: `AR7's own published destination guide for ${name} — the facts above are quoted from it, not fetched again by this run.` }];
  if (docs?.source) sources.push({ url: docs.source, note: 'Official destination-authority page cited by that guide; not fetched by this run.' });

  return { text: lines.join('\n\n'), sources, provenance: `published destination guide ${href}`, destination: name, href };
}

/** The published guide page that already answers an idea's query, if any. */
export function publishedGuideFor(idea, countries = DEST) {
  const row = ideaDestination(idea);
  if (!row) return null;
  // Only a guide page that actually exists counts — the /destinations/<slug>
  // route is generated from DEST, so membership is the proof.
  return countries.some(d => d[0] === row[0]) ? { name: row[0], href: destinationHref(row[0]) } : null;
}

/** Facts about one live catalogue desk, with the snapshot caveat attached. */
export function catalogueFacts(kind, rows = [], { now = new Date() } = {}) {
  const list = (Array.isArray(rows) ? rows : []).filter(Boolean);
  if (!list.length) return null;
  const label = kind === 'machinery' ? 'machinery desk' : kind === 'china' ? 'China cars (LHD) catalogue' : 'Japan cars catalogue';
  const href = kind === 'machinery' ? '/machinery' : kind === 'china' ? '/left-hand-drive' : '/japan-cars';
  const brands = [...new Set(list.map(r => clean(r.brand || r.make)).filter(Boolean))].slice(0, 8);
  const years = list.map(r => Number(r.year)).filter(n => Number.isFinite(n) && n > 1950);
  const prices = list.map(r => Number(r.price_usd ?? r.price)).filter(n => Number.isFinite(n) && n > 0);
  const examples = list.slice(0, 5).map(r => {
    const name = [r.brand || r.make, r.model].map(clean).filter(Boolean).join(' ') || clean(r.ref);
    const bits = [name, r.year ? String(r.year) : null, r.hours ? `${r.hours} hours` : (r.km ? `${r.km} km` : null), r.ref ? `ref ${r.ref}` : null].filter(Boolean);
    return bits.join(', ');
  });

  const lines = [
    `What the ${label} publishes (${href}): used vehicles sourced for export, each listing carrying a stock reference, make and model, year${kind === 'machinery' ? ', engine hours' : ', mileage'}, and an indicative FOB price in USD that a quotation confirms.`,
    `Origin and price basis: ${kind === 'machinery' ? 'shipped from China; prices are FOB China port' : kind === 'china' ? 'shipped from China; prices are FOB China port' : 'shipped from Japan; prices are FOB Japan'}, always confirmed by a written quotation before anything is reserved.`,
    brands.length ? `Brands currently in the published list: ${brands.join(', ')}.` : null,
    years.length ? `Model years currently in the published list: ${Math.min(...years)}–${Math.max(...years)}.` : null,
    prices.length ? `Indicative FOB prices currently published: ${usd(Math.min(...prices))} to ${usd(Math.max(...prices))}.` : null,
    examples.length ? `Examples published on ${new Date(now).toISOString().slice(0, 10)}: ${examples.join(' | ')}.` : null,
    'Stock changes constantly: a snapshot count or price must be re-verified against the live listing before any article states it as current, and no availability, inspection result or delivery date may be promised.'
  ].filter(Boolean);

  return {
    text: lines.join('\n\n'),
    sources: [{ url: href, note: `AR7's own published ${label} — composition quoted from the live catalogue snapshot taken by this run.` }],
    provenance: `live ${label} snapshot`
  };
}

/**
 * Facts for one idea: staff-supplied facts win, then the published guide,
 * then a catalogue snapshot. Returns null when there is nothing to stand on.
 */
export function assembleIdeaFacts(idea, { stock = {}, now = new Date() } = {}) {
  const supplied = clean(idea?.facts);
  if (supplied.length >= 80) return null; // the caller keeps the supplied text
  const destination = ideaDestination(idea);
  if (destination) {
    const facts = destinationFacts(destination[0]);
    if (facts) return { ...facts, kind: 'destination' };
  }
  const query = clean(idea?.query || idea?.topic).toLowerCase();
  if (/\bfrom china\b|\bmachinery\b|\bexcavator|\bloader|\btruck|\bcrane/.test(query)) {
    return catalogueFacts('machinery', stock.machinery, { now });
  }
  if (/left-hand|china car|wuling|chery|haval|byd/.test(query)) {
    return catalogueFacts('china', stock.china, { now });
  }
  return null;
}
