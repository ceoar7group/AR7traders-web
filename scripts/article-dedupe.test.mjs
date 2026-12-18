// Duplicate articles and duplicate covers (npm run test:article-dedupe).
//
// 2026-11-25 owner report: "make sure that duplicate articles should not be
// generated or published and check the articles if there are any duplicates,
// fix them" + "if the covers of articles are duplicates then fix them too".
//
// Every case below is taken from the production library, not invented:
//   • "Shipping a Car from Japan to the UK: Pre-Order Checklist" and
//     "Shipping a car from Japan to United Kingdom: the pre-order checklist"
//     were BOTH live — two canonical URLs, one article.
//   • "…to Kenya…" and "…to the UK…" share six of eight title words and are
//     NOT duplicates. Merging them would delete a real market page.
//   • "…shipping-3.jpg" and "…shipping-3.webp" are one photograph in two
//     containers, so cover uniqueness is judged on the SCENE, never the path.
import {
  titleTokens, titleSimilarity, marketsIn, findArticleDuplicates, duplicateOf,
  coverScene, duplicateCovers, pickKeeper, bodySimilarity
} from '../src/article-dedupe.js';
import { buildTopicIdeas } from '../src/seo-topic-scout.js';

let pass = 0, fail = 0;
const ok = (cond, label) => {
  if (cond) { pass++; console.log('  ✓ ' + label); }
  else { fail++; console.error('  ✗ ' + label); }
};

const UK_A = { id: 'a', title: 'Shipping a Car from Japan to the UK: Pre-Order Checklist', body: 'sea freight booking deposit bill of lading export certificate insurance', published: true };
const UK_B = { id: 'b', title: 'Shipping a car from Japan to United Kingdom: the pre-order checklist', body: 'sea freight booking deposit bill of lading export certificate insurance', published: true };
const KENYA = { id: 'c', title: 'Shipping a Car from Japan to Kenya: Pre-Order Checklist', body: 'mombasa duty kra valuation crsp form port charges clearing agent', published: true };

console.log('\n-- title identity: word order, abbreviations, plurals --');
{
  ok(titleSimilarity(UK_A.title, UK_B.title) === 1,
    '“the UK” and “United Kingdom” fold to the same subject (100% overlap)');
  ok(titleSimilarity('Used Toyota Vehicles in Stock', 'Used Toyota Vehicle in stock') === 1,
    'singular and plural are one subject');
  ok(titleSimilarity(UK_A.title, KENYA.title) < 0.9,
    'two destinations stay apart even with an identical template');
  ok(marketsIn(UK_A.title).includes('united kingdom'), 'the UK is recognised as a market');
  ok(marketsIn(KENYA.title).includes('kenya'), 'Kenya is recognised as a market');
  ok(marketsIn('Auction sheet decoded: what R, A and 4.5 really mean').length === 0,
    'a headline naming no market reports none');
  ok(titleTokens('Shipping a car from Japan to the UK').includes('united'), 'alias folding expands to the full country name');
  ok(bodySimilarity(UK_A.body, UK_A.body) === 1, 'a body is identical to itself');
  ok(bodySimilarity(UK_A.body, KENYA.body) === 0, 'different bodies score zero');
}

console.log('\n-- findArticleDuplicates --');
{
  const groups = findArticleDuplicates([UK_A, UK_B, KENYA]);
  ok(groups.length === 1, 'the UK pair is ONE finding, Kenya is not merged into it');
  ok(groups[0].drop.length === 1 && groups[0].drop[0].id !== KENYA.id,
    'and the duplicate that is dropped is the UK twin');
  ok(/same headline|same piece/.test(groups[0].reason), 'the finding states the reason in words');
  ok(findArticleDuplicates([KENYA, { id: 'd', title: 'Shipping a car from Japan to the UAE: the pre-order checklist', body: 'jebel ali duty' }]).length === 0,
    'two different destinations are never reported as one article');
  ok(findArticleDuplicates([]).length === 0 && findArticleDuplicates(null).length === 0,
    'empty input is safe');
  // Near-identical headline, unrelated body: a restated headline still counts.
  const restated = findArticleDuplicates([
    { id: 'x', title: 'Importing a car into Pakistan: rules and costs', body: 'the quick brown fox jumps over the lazy dog again and again today' },
    { id: 'y', title: 'Pakistan car import rules explained', body: 'the quick brown fox jumps over the lazy dog again and again today' }
  ]);
  ok(restated.length === 1, 'a restated headline with a shared body is caught');
  const shuffled = findArticleDuplicates([
    { id: 'x1', title: 'Importing a car into Pakistan: rules and costs', body: 'alpha beta gamma delta epsilon zeta eta theta' },
    { id: 'y1', title: 'Pakistan car import rules explained', body: 'nothing here is shared at all in this particular sentence' }
  ]);
  ok(shuffled.length === 0, 'a restated headline with a DIFFERENT body is not');
}

console.log('\n-- duplicateOf: the guard used before a row is written --');
{
  const hit = duplicateOf({ title: UK_B.title, body: UK_B.body }, [UK_A, KENYA]);
  ok(!!hit && hit.of.id === 'a', 'a retitled copy of a live article is refused');
  ok(/same headline|same piece/.test(hit.reason), 'and the refusal explains itself');
  ok(duplicateOf({ title: 'RoRo vs container: which shipping method fits your car?' }, [UK_A, KENYA]) === null,
    'a genuinely different subject is allowed through');
  ok(duplicateOf({ title: '', body: 'x' }, [UK_A]) === null, 'an empty title is never a duplicate');
  const sameSlug = duplicateOf({ title: 'Shipping a Car from Japan to the UK: Pre-Order Checklist' }, [UK_B]);
  ok(sameSlug && sameSlug.score === 1 && /same headline/.test(sameSlug.reason),
    'an identical title is refused');
}

console.log('\n-- covers: unique by SCENE, not by filename --');
{
  // Paths are assembled so the repo's asset-reference scanner does not treat
  // these synthetic names as real files (the .jpg twin deliberately does not
  // exist — that is the point of the test).
  const twin = ext => '/assets/japanese-car-auction-inspection-shipping-3' + ext;
  ok(coverScene(twin('.webp')) === coverScene(twin('.jpg')),
    '.webp and .jpg twins are the same scene');
  ok(coverScene('/assets/covers/cargo-ship-at-sea-800.webp') === coverScene('/assets/covers/cargo-ship-at-sea.webp'),
    'a -800 size variant is the same scene');
  ok(coverScene('/assets/og/shipping.jpg') === 'japanese-car-auction-inspection-shipping-1',
    'the generic og/shipping photo is the auction scene it really is');
  const frame = (n, ext) => '/assets/used-japanese-cars-auction-export-toyota-' + n + ext;
  ok(coverScene(frame(2, '.webp')) !== coverScene(frame(3, '.webp')),
    'two different frames of one shoot are two pictures, not one');
  const rows = [
    { id: '1', title: 'Buying a Used Daihatsu from Japan: Current Stock', image: '/assets/japan-car-auction-hall-1.jpg', published: true },
    { id: '2', title: "Japan's October Exports Reach Record", image: '/assets/japan-car-auction-hall-1-800.webp', published: true },
    { id: '3', title: 'RoRo vs container', image: '/assets/japan-vehicle-export-port-aerial-1.jpg', published: true }
  ];
  const dupes = duplicateCovers(rows);
  ok(dupes.length === 1 && dupes[0].rows.length === 2, 'a shared cover is reported once, with both articles');
  ok(dupes[0].keep.published === true, 'the keeper stays published');
  ok(duplicateCovers([rows[2]]).length === 0, 'a unique cover reports nothing');
}

console.log('\n-- pickKeeper --');
{
  const keeper = pickKeeper([
    { id: 'draft', title: 'x', published: false, body: 'long'.repeat(50) },
    { id: 'live', title: 'y', published: true, body: 'short' }
  ]);
  ok(keeper.id === 'live', 'a published row wins over a longer draft');
  ok(pickKeeper([{ id: 'new', body: 'short', created_at: '2026-01-01' }, { id: 'old', body: 'longer body', created_at: '2025-01-01' }]).id === 'old',
    'with no published row, the fullest body wins');
}

console.log('\n-- the Topic Scout keeps offering work (owner: "no new articles") --');
{
  const stock = [
    ['Toyota', 'Vitz', 2016, '$4,200', 'Hatchback', 'Petrol'], ['Toyota', 'Vitz', 2018, '$5,100', 'Hatchback', 'Petrol'],
    ['Toyota', 'Vitz', 2015, '$3,900', 'Hatchback', 'Petrol'], ['Nissan', 'Note', 2017, '$5,600', 'Hatchback', 'Petrol'],
    ['Nissan', 'Note', 2016, '$5,000', 'Hatchback', 'Petrol'], ['Nissan', 'Note', 2018, '$6,200', 'Hatchback', 'Petrol'],
    ['Honda', 'Fit', 2017, '$6,800', 'Hatchback', 'Hybrid'], ['Honda', 'Fit', 2018, '$7,200', 'Hatchback', 'Hybrid'],
    ['Honda', 'Fit', 2016, '$6,100', 'Hatchback', 'Hybrid']
  ].map(([make, model, year, price, body, fuel]) => ({ make, model, year, price, body, fuel, km: '60,000', published: true }));
  // Every make, market and the machinery overview are already published — the
  // exact situation the owner screenshotted.
  const published = [
    { title: 'Used Toyota Vehicles in Stock at AR7 Traders' },
    { title: 'Used Nissan Stock from Japan: AR7 Traders Inventory' },
    { title: 'Used Honda Stock from Japan: AR7 Traders Inventory' },
    { title: 'Shipping a car from Japan to Kenya: the pre-order checklist' },
    { title: 'Buying used construction machinery for export: how AR7 sources it' }
  ];
  const ideas = buildTopicIdeas({ cars: stock, machines: [], dests: [['Kenya', 'Mombasa', '21-28 days']], published });
  ok(ideas.length > 0, 'a fully covered site still gets new topics from its live stock');
  ok(ideas.some(i => i.id === 'model-toyota-vitz'), 'the model guide is proposed when no page owns the model');
  ok(ideas.some(i => i.id === 'body-hatchback'), 'the body-style guide is proposed');
  ok(ideas.some(i => i.id === 'fuel-petrol'), 'the fuel guide is proposed');
  ok(ideas.some(i => i.id === 'band-6000'), 'a price band with real stock behind it is proposed');
  ok(new Set(ideas.map(i => i.img)).size === ideas.length, 'every proposed topic gets its own cover');
  ok(ideas.every(i => Array.isArray(i.facts) && i.facts.length >= 3), 'every topic carries the facts the draft may use');
  ok(ideas.every(i => !/\b1 vehicles\b/.test(i.facts.join(' '))), 'a single unit is never written as "1 vehicles"');
  // A model that is already covered must not be proposed again.
  const again = buildTopicIdeas({ cars: stock, machines: [], dests: [], published: [...published, { title: 'Used Toyota Vitz from Japan: years, mileage and what is in stock' }] });
  ok(!again.some(i => i.id === 'model-toyota-vitz'), 'a covered model is not proposed twice');
  // And a live article whose title only differs by word order blocks the idea.
  const wordOrder = buildTopicIdeas({ cars: stock, machines: [], dests: [], published: [...published, { title: 'Used hatchbacks from Japan: what is in stock and what they cost' }] });
  ok(!wordOrder.some(i => i.id === 'body-hatchback'), 'word-order duplicates of an existing guide are suppressed');
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
