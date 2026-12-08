#!/usr/bin/env node
// "Newest listed first" (npm run test:listing-order).
//
// 2026-11-29 (owner: "in inventory there should be an option or filter or
// sorting where newly listed cars should appear first. even by default the
// newly listed cars should show first in inventory and same goes for machines").
//
// The order has to be right on data that arrives three different ways:
//
//   • CRM/website rows, which carry created_at;
//   • imported Goo-net dealer cars, which carry no timestamp at all — only a
//     stock number with the listing date inside it;
//   • built-in fallback stock and the built-in machinery catalogue, which carry
//     nothing but a reference.
//
// Every case is pinned here, because an order that quietly falls back to
// something else is how the oldest showroom car ends up on top of "newest".
import {
  stampOf, stampFromStockNo, listedAt, sequenceOf,
  compareNewestListed, compareOldestListed, newestListedFirst, hasListingDates
} from '../src/listing-order.js';

let pass = 0, fail = 0;
const say = s => process.stdout.write(s + '\n');
const bad = s => process.stderr.write(s + '\n');
const ok = (cond, msg) => { if (cond) { pass++; say('  ✓ ' + msg); } else { fail++; bad('  ✗ ' + msg); } };
const day = ms => new Date(ms).toISOString().slice(0, 10);

say('\n1) timestamps are read the way Supabase and old SQL send them');
{
  ok(day(stampOf('2026-11-20T09:30:00Z')) === '2026-11-20', 'an ISO timestamp is understood');
  ok(day(stampOf('2026-11-20')) === '2026-11-20', 'a bare date is understood');
  ok(stampOf('1763625600') === 1763625600000, 'seconds are widened to milliseconds');
  ok(stampOf(1763625600000) === 1763625600000, 'milliseconds are kept as they are');
  ok(stampOf('not a date') === null, 'prose is not a date');
  ok(stampOf('') === null && stampOf(null) === null && stampOf(undefined) === null, 'nothing is nothing');
  ok(stampOf('2026-02-31') === null, 'an impossible date is dropped, not shifted into March');
  ok(stampOf('1998-05-01') === null, 'a date older than the business is a data slip');
  ok(stampOf('2099-01-01') === null, 'and so is one in the future');
}

say('\n2) imported dealer cars: the listing date lives inside the stock number');
{
  // Real references from the live stock.
  ok(day(stampFromStockNo('0561037A30260717W002')) === '2026-07-17', '0561037A30260717W002 → 17 July 2026');
  ok(day(stampFromStockNo('1001974A30260726W001')) === '2026-07-26', '1001974A30260726W001 → 26 July 2026');
  ok(day(stampFromStockNo('0208264A20260802D002')) === '2026-08-02', '0208264A20260802D002 → 2 August 2026');
  ok(day(stampFromStockNo('0710232A30260801W001')) === '2026-08-01', '0710232A30260801W001 → 1 August 2026');
  ok(stampFromStockNo('1002180A30261340W002') === null, 'month 13 is not a date');
  ok(stampFromStockNo('AR7-MC-001') === null, 'a machinery reference carries no date');
  ok(stampFromStockNo('') === null && stampFromStockNo(null) === null, 'nothing in, nothing out');
}

say('\n3) which field counts as "listed" — and which one must not');
{
  const row = { created_at: '2026-11-20T00:00:00Z', updated_at: '2026-11-28T00:00:00Z' };
  ok(day(listedAt(row)) === '2026-11-20', 'created_at is the listing date');
  ok(day(listedAt({ ...row, updated_at: '2026-12-01T00:00:00Z' })) === '2026-11-20',
    'editing a price (updated_at) never pushes an old car back to the top');
  ok(day(listedAt({ imported_at: '2026-10-05T00:00:00Z' })) === '2026-10-05', 'a machine’s imported_at counts');
  ok(day(listedAt({ stock_no: '0561037A30260717W002' })) === '2026-07-17', 'with no timestamp, the stock number decides');
  ok(day(listedAt({ created_at: '2026-11-20T00:00:00Z', stock_no: '0561037A30260717W002' })) === '2026-11-20',
    'and a real timestamp always beats the number');
  ok(listedAt({ id: 'mch-dx300', ref: 'AR7-MC-001' }) === null, 'a built-in machine has no date, honestly');
  ok(sequenceOf({ ref: 'AR7-MC-012' }) === 12, 'its reference still gives a stable sequence');
}

say('\n4) newest listed first — across all three sources at once');
{
  const stock = [
    { id: 'a', created_at: '2026-10-01T00:00:00Z', stock_no: 'AR7-A' },          // 1 Oct
    { id: 'b', stock_no: '0561037A30260717W002' },                                 // 17 Jul, from the ref
    { id: 'c', created_at: '2026-11-20T00:00:00Z' },                               // 20 Nov
    { id: 'd', ref: 'AR7-MC-004' },                                                // no date at all
    { id: 'e', stock_no: '0710232A30260801W001' }                                  // 1 Aug
  ];
  const sorted = newestListedFirst(stock).map(x => x.id);
  ok(sorted.join(',') === 'c,a,e,b,d', `newest first, undated last (${sorted.join(', ')})`);
  ok(stock.map(x => x.id).join(',') === 'a,b,c,d,e', 'the input array is not reordered in place');
  ok(newestListedFirst(stock).map(x => x.id).join(',') === sorted.join(','), 'and two runs agree');
  ok([...stock].reverse().sort(compareNewestListed).map(x => x.id).join(',') === sorted.join(','),
    'the order does not depend on the order the rows arrived in');
}

say('\n5) oldest listed first is the same order read backwards');
{
  const stock = [
    { id: 'old', created_at: '2026-01-05T00:00:00Z' },
    { id: 'new', created_at: '2026-11-25T00:00:00Z' },
    { id: 'unknown' }
  ];
  ok([...stock].sort(compareOldestListed).map(x => x.id).join(',') === 'old,new,unknown',
    'oldest first, undated last (they have no place on a timeline)');
}

say('\n6) ties fall back to a reference sequence, never to chance');
{
  const sameDay = [
    { id: 'x', created_at: '2026-11-20T00:00:00Z', ref: 'AR7-MC-002' },
    { id: 'y', created_at: '2026-11-20T00:00:00Z', ref: 'AR7-MC-011' },
    { id: 'z', created_at: '2026-11-20T00:00:00Z', ref: 'AR7-MC-007' }
  ];
  ok(newestListedFirst(sameDay).map(x => x.ref).join(',') === 'AR7-MC-011,AR7-MC-007,AR7-MC-002',
    'the higher reference (the later addition) leads');
  ok(sequenceOf({ id: 42 }) === 42, 'numeric ids are their own sequence');
  ok(sequenceOf({ id: '5b1c-uuid', sort_order: 9 }) === 9, 'a uuid falls back to sort_order');
  ok(sequenceOf({}) === 0, 'and a record with nothing is 0, not NaN');
}

say('\n7) the UI can say what the order means');
{
  ok(hasListingDates([{ created_at: '2026-11-20' }]) === true, 'dated stock reports a real listing order');
  ok(hasListingDates([{ id: 1 }, { id: 2 }]) === false, 'undated stock does not pretend to have one');
  ok(hasListingDates(null) === false && newestListedFirst(null).length === 0, 'nothing renders nothing');
}

say('');
say(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
