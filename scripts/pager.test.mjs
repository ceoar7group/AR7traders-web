#!/usr/bin/env node
// The shared pager (src/pager.jsx).
//
// 2026-12-12: pagination was lifted out of the inventory page so the China cars
// and machinery catalogues could use it instead of growing their own. This pins
// the behaviour both rely on — including the edges that make a pager look broken
// when they are wrong: an empty catalogue (one page, not zero), a filter that
// empties the shelf while the visitor is on page four, and a stored page size a
// previous version of the site would never have written.
import { pageCount, pageSlice, readPerPage, writePerPage, PER_PAGE_CHOICES, DEFAULT_PER_PAGE } from '../src/pager.jsx';

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log('  \u2713 ' + msg); } else { fail++; console.error('  \u2717 ' + msg); } };

const items = n => Array.from({ length: n }, (_, i) => i + 1);

console.log('\n-- page count --');
ok(pageCount(0, 25) === 1, 'an empty catalogue is one page, never zero');
ok(pageCount(25, 25) === 1, 'exactly one page of stock is one page');
ok(pageCount(26, 25) === 2, 'one car over is a second page');
ok(pageCount(30, 10) === 3, '30 at 10 per page is three pages');
ok(pageCount(30, 0) === 2 && pageCount(30, null) === 2, 'a broken page size falls back to the default rather than dividing by zero');

console.log('\n-- slicing --');
{
  const first = pageSlice(items(30), 1, 25);
  ok(first.page === 1 && first.total === 2 && first.items.length === 25, 'page one holds the first 25');
  const second = pageSlice(items(30), 2, 25);
  ok(second.page === 2 && second.items.length === 5 && second.items[0] === 26, 'page two holds the rest, in order');
  const clamped = pageSlice(items(30), 9, 25);
  ok(clamped.page === 2 && clamped.items.length === 5, 'a page number past the end clamps to the last page');
  const below = pageSlice(items(30), 0, 25);
  ok(below.page === 1 && below.items[0] === 1, 'page zero clamps to one');
  const gone = pageSlice([], 3, 25);
  ok(gone.page === 1 && gone.total === 1 && gone.items.length === 0, 'a filter that empties the shelf leaves the visitor on page one of one');
  const junk = pageSlice(items(5), 'nonsense', 25);
  ok(junk.page === 1 && junk.items.length === 5, 'a non-numeric page is treated as page one');
  ok(pageSlice(items(4), 1, 25).items.length === 4, 'a short catalogue is sliced, not padded');
  ok(Array.isArray(pageSlice(null, 1, 25).items), 'a non-array list does not throw');
}

console.log('\n-- the remembered page size --');
{
  const store = new Map();
  globalThis.localStorage = {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v))
  };
  ok(PER_PAGE_CHOICES.join(',') === '25,50,100', 'the choices are the inventory\'s 25 / 50 / 100');
  ok(readPerPage('ar7-x') === DEFAULT_PER_PAGE, 'a first visit gets the default');
  writePerPage('ar7-x', 50);
  ok(readPerPage('ar7-x') === 50, 'a remembered choice comes back');
  store.set('ar7-x', '5000');
  ok(readPerPage('ar7-x') === DEFAULT_PER_PAGE, 'a stored value that is not a real choice is ignored');
  store.set('ar7-x', 'abc');
  ok(readPerPage('ar7-x') === DEFAULT_PER_PAGE, 'and so is nonsense');

  // A browser that refuses storage must not break the catalogue.
  delete globalThis.localStorage;
  ok(readPerPage('ar7-nope') === DEFAULT_PER_PAGE, 'storage-denied browsers still get the default');
  let threw = false;
  try { writePerPage('ar7-nope', 100); } catch { threw = true; }
  ok(!threw, 'and remembering a choice does not throw when storage is gone');
}

console.log(`\npager: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
