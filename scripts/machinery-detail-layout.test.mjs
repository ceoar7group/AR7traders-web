#!/usr/bin/env node
// The machine detail page's photograph, measured the way a browser would.
//
// 2026-12-14, the owner's screenshot: on a Sinotruk HOWO page the main
// photograph sat about 235 px wide in the top-left of a full-width, near-empty
// panel, "Enlarge" floated far off to the right, and the thumbnail filmstrip
// ran past the edge of the gallery column.
//
// The cause was a legacy rule in pages.css:
//
//   .detail-gallery>div{display:grid;grid-template-columns:repeat(3,1fr);
//                       gap:10px;margin-top:10px}
//   .detail-gallery>div img{width:100%;height:100px;object-fit:cover}
//
// It was written when every div inside a gallery *was* a tile of a 3-up
// thumbnail grid. The machine page now borrows the car pages' plate — and its
// plate is a div (`.detail-main-image`) — so the hero photograph was laid out
// as tile one of three (a third of 793 px ≈ 258, then its own 10 px gap) and
// squashed to 100 px tall. The car pages never showed it because inner-page.css
// resets `.detail-main-image` with `display:block!important` + `aspect-ratio`;
// the machinery page deliberately does not load inner-page.css.
//
// So this test does not grep for "the fix is present". It reads the real
// stylesheets, matches selectors right-to-left against the page's actual
// element chain with child/descendant semantics, and resolves `!important`,
// specificity and source order the way the cascade does. If someone deletes the
// override, or a later sheet re-declares the tile grid, this fails.
import { readFileSync } from 'node:fs';
import path from 'node:path';

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log('  ✓ ' + msg); } else { fail++; console.error('  ✗ ' + msg); } };

const strip = s => s.replace(/\/\*[\s\S]*?\*\//g, '');
const css = f => strip(readFileSync(path.join('src', f), 'utf8'));

// ---- the sheets the machine page actually loads, in load order -------------
const JSX = readFileSync('src/machinery.jsx', 'utf8');
const styled = [...JSX.matchAll(/import '\.\/([\w-]+\.css)';/g)].map(m => m[1]);
ok(styled.includes('pages.css') && styled.includes('machinery.css'),
  'the machine page still loads pages.css (which carries the legacy tile grid) and machinery.css');
ok(styled.indexOf('pages.css') < styled.indexOf('machinery.css'),
  'machinery.css is imported after pages.css, so an equal-specificity rule in it wins on source order');
ok(!styled.includes('inner-page.css'),
  'inner-page.css is not loaded here — this page cannot borrow the car pages\' reset');
ok(styled.includes('detail-v2.css'),
  'detail-v2.css is loaded, which is where the toolbar and filmstrip come from');

// ---- parse every rule of every loaded sheet, remembering load order -------
const rules = [];
const RULE = /([^{}]+)\{([^{}]*)\}/g;
styled.forEach((file, sheetIndex) => {
  const sheet = css(file);
  let m;
  RULE.lastIndex = 0;
  while ((m = RULE.exec(sheet))) {
    const selector = m[1].trim();
    if (!selector || selector.startsWith('@')) continue; // @media wrapper; its inner rules are matched on their own
    for (const one of selector.split(',')) {
      rules.push({ selector: one.trim().replace(/\s+/g, ' '), decls: m[2], file, order: sheetIndex * 1e6 + rules.length });
    }
  }
});
ok(rules.length > 400, 'parsed ' + rules.length + ' rules from ' + styled.length + ' sheets');

// ---- selectors, left to right: compounds joined by ">" or descendant ------
const compounds = selector => {
  const out = [];
  let combinator = ' ';
  for (const piece of selector.replace(/\s*>\s*/g, ' > ').split(/\s+/).filter(Boolean)) {
    if (piece === '>') { combinator = '>'; continue; }
    out.push({
      combinator: out.length ? combinator : null,
      tag: (piece.match(/^([a-z][\w-]*)/i) || [])[1]?.toLowerCase() || null,
      classes: (piece.match(/\.[\w-]+/g) || []).map(c => c.slice(1)),
      ids: (piece.match(/#[\w-]+/g) || []).map(i => i.slice(1)),
      star: piece.startsWith('*'),
    });
    combinator = ' ';
  }
  return out;
};

// subject.compound: what the node is; subject.up: its ancestors, outermost first
const matchesCompound = (c, node) =>
  (c.star || !c.tag || c.tag === node.tag)
  && c.ids.every(id => node.ids.includes(id))
  && c.classes.every(cls => node.classes.includes(cls));

const matches = (selector, subject) => {
  const parts = compounds(selector);
  const chain = [...subject.up, subject.node];
  let at = chain.length - 1;
  if (!parts.length || !matchesCompound(parts[parts.length - 1], chain[at])) return false;
  let pi = parts.length - 2;
  for (let i = at - 1; pi >= 0 && i >= 0; i--) {
    if (matchesCompound(parts[pi], chain[i])) { pi--; at = i; continue; }
    if (parts[pi + 1].combinator === '>') return false; // child combinator: no further searching
  }
  return pi < 0;
};

const specificity = selector => {
  let ids = 0, cls = 0, els = 0;
  for (const c of compounds(selector)) {
    ids += c.ids.length;
    cls += c.classes.length;
    if (c.tag) els++;
  }
  return ids * 1e6 + cls * 1e3 + els;
};

// the winning declaration for `prop` on a subject, the way a browser picks it
const winner = (prop, subject) => {
  const hits = [];
  for (const r of rules) {
    if (!matches(r.selector, subject)) continue;
    for (const d of r.decls.split(';')) {
      const i = d.indexOf(':');
      if (i < 0) continue;
      if (d.slice(0, i).trim().toLowerCase() !== prop) continue;
      const raw = d.slice(i + 1).trim();
      hits.push({
        value: raw.replace(/\s*!important$/i, '').trim(),
        important: /!important$/i.test(raw),
        spec: specificity(r.selector), order: r.order, selector: r.selector, file: r.file,
      });
    }
  }
  if (!hits.length) return null;
  hits.sort((a, b) => (a.important - b.important) || (a.spec - b.spec) || (a.order - b.order));
  return hits[hits.length - 1];
};
const val = (prop, subject) => (winner(prop, subject) || { value: '' }).value.toLowerCase();
const show = hit => `${hit.value} (${hit.file} ${hit.selector})`;

// ---- 1. the plate: full width, not tile one of three ----------------------
const plate = {
  node: { tag: 'div', classes: ['detail-main-image'], ids: [] },
  up: [
    { tag: 'div', classes: ['detail-page'], ids: [] },
    { tag: 'div', classes: ['shell'], ids: [] },
    { tag: 'div', classes: ['detail-gallery', 'mch-detail-gallery'], ids: [] },
  ],
};
{
  const win = winner('display', plate);
  ok(win && win.value === 'block', 'the plate is a block again — got ' + (win ? show(win) : 'nothing'));
  const cols = winner('grid-template-columns', plate);
  ok(cols && /^(none|initial)$/i.test(cols.value),
    'its 3-up tile columns are off; the winner is ' + (cols ? show(cols) : 'nothing'));
  ok(cols && cols.selector.includes('mch-detail-gallery'),
    'and that winner is machinery.css, not pages.css `.detail-gallery>div` — so the tile rule still serves real tiles');
  const width = winner('width', plate);
  ok(width && width.value === '100%',
    'it takes the whole gallery column, so "Enlarge" is no longer stranded at the far right — got ' + (width ? show(width) : 'nothing'));
}

// ---- 2. the photograph: 3:2, filling the plate ----------------------------
const photo = {
  node: { tag: 'img', classes: [], ids: [] },
  up: [
    { tag: 'div', classes: ['detail-page'], ids: [] },
    { tag: 'div', classes: ['shell'], ids: [] },
    { tag: 'div', classes: ['detail-gallery', 'mch-detail-gallery'], ids: [] },
    { tag: 'div', classes: ['detail-main-image'], ids: [] },
    { tag: 'button', classes: ['mch-detail-shot'], ids: [] },
  ],
};
{
  const width = winner('width', photo);
  ok(width && width.value === '100%', 'the photograph spans the plate — got ' + (width ? show(width) : 'nothing'));
  const height = winner('height', photo);
  ok(height && height.value === 'auto', 'its height is derived — got ' + (height ? show(height) : 'nothing'));
  ok(!height || height.value !== '100px', 'the legacy 100 px tile height no longer wins');
  const ratio = winner('aspect-ratio', photo);
  ok(ratio && ratio.value.replace(/\s/g, '') === '3/2', 'it keeps the 3:2 frame the machine cards use — got ' + (ratio ? show(ratio) : 'nothing'));
  const fit = winner('object-fit', photo);
  ok(fit && fit.value === 'cover', 'and fills that frame without letterboxing');
}

// ---- 3. the column itself cannot be pushed wider than its grid track ------
{
  const gallery = {
    node: { tag: 'div', classes: ['detail-gallery', 'mch-detail-gallery'], ids: [] },
    up: [
      { tag: 'div', classes: ['detail-page'], ids: [] },
      { tag: 'div', classes: ['detail-grid', 'mch-detail'], ids: [] },
    ],
  };
  ok(val('min-width', gallery) === '0',
    'the gallery is min-width:0 — got "' + val('min-width', gallery) + '" — so the 12-up filmstrip scrolls inside it instead of overflowing the page');
  ok(val('max-width', gallery) === '100%', 'and capped at the column width');
  const auto = winner('grid-template-columns', gallery);
  ok(auto && auto.value.includes('minmax(0'), 'its own track is minmax(0,1fr), so content cannot widen the column');
}

// ---- 4. the markup still matches the selectors above ----------------------
{
  const start = JSX.indexOf('className="mch-detail-gallery detail-gallery"');
  ok(start > 0, 'markup: the machine detail gallery is still `.mch-detail-gallery.detail-gallery`');
  const gallery = JSX.slice(start, start + 6000);
  ok(/className="detail-main-image"[\s\S]{0,200}mch-detail-shot/.test(gallery),
    'markup: `.detail-main-image` wraps the `.mch-detail-shot` button this CSS claims');
  ok(/mch-detail-shot[\s\S]{0,240}<img/.test(gallery),
    'markup: that button holds the photograph directly (so `> img` rules from the car page still miss it, as documented)');
  ok(gallery.indexOf('detail-thumbs') > gallery.indexOf('mch-detail-shot'),
    'markup: the filmstrip follows the plate, it is not inside it');
  ok(!/detail-main-image[^>]*style=/.test(gallery),
    'markup: no inline width/height silently overriding the sheet');
}

console.log('\nmachinery-detail-layout: ' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
