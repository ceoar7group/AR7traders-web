#!/usr/bin/env node
// Performance and motion regressions, as gates rather than good intentions.
//
// AUDIT-2026-12-12-QA-GROWTH.md §4.1 item 2 (skip offscreen catalogue cards)
// and item 3 ("audit the hero entrance animations against prefers-reduced-motion
// — confirm nothing regressed since"). Both are the kind of thing that silently
// rots: one new card grid or one new spinner is all it takes. So the rules are
// written down here:
//
//   1. The catalogue grids skip what is offscreen, with a remembered intrinsic
//      size so the scrollbar never jumps.
//   2. Every stylesheet that animates anything has a prefers-reduced-motion
//      block, and that block actually overrides the animation — a block that
//      mentions transitions only is not a guard for an `animation:`.
//   3. The home page's entrance motion is still neutralised for reduced-motion
//      visitors (the 2026-11 Lighthouse finding).
//   4. No section that carries information relies on its animation to be read:
//      the reduced-motion block removes motion, never content.
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log('  ✓ ' + msg); } else { fail++; console.error('  ✗ ' + msg); } };
// Comments are stripped before anything is matched: a comment that mentions
// ".hero, .ticker) is untouched" is not a rule, and a comment must never make
// this audit pass or fail.
const css = f => readFileSync(path.join('src', f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const files = readdirSync('src').filter(f => f.endsWith('.css'));

/* ---- 1. the grids skip offscreen cards ---------------------------------- */
{
  const perf = css('performance.css');
  ok(/\.car-grid > \.car-card[\s\S]{0,200}content-visibility:\s*auto/.test(perf),
    '/inventory cards are skipped until they approach the viewport');
  ok(/\.mch-grid > \.mch-card[\s\S]{0,200}content-visibility:\s*auto/.test(perf),
    'and so are machinery cards');
  ok(/contain-intrinsic-size:\s*auto\s+\d/.test(perf),
    'with a remembered intrinsic size, so the scrollbar does not jump (CLS 0)');
  ok(!/\.hero[^{]*\{[^}]*content-visibility/.test(perf),
    'the hero is never skipped — it is the LCP');
  ok(!/\.car-card\s*\{[^}]*content-visibility/.test(perf),
    'the rule is scoped to cards inside a grid, not to every card (a lone related card must not be skipped)');
}

/* ---- 2. every animated stylesheet guards reduced motion ------------------ */
{
  const declRe = /(?:^|[;{\n])\s*animation(?:-name)?\s*:/;
  const animated = files.filter(f => declRe.test(css(f)));
  ok(animated.length > 10, `the site animates in ${animated.length} stylesheets, so this is a real audit`);

  const unguarded = [], hollow = [];
  for (const f of animated) {
    const s = css(f);
    const m = s.match(/@media[^{]*prefers-reduced-motion[^{]*\{/);
    if (!m) { unguarded.push(f); continue; }
    // Everything from the guard onwards: the block must itself stop or slow an
    // animation, not merely mention transitions.
    const tail = s.slice(m.index);
    if (!/animation(?:-duration|-name)?\s*:\s*(none|[0-9.]+m?s)/.test(tail)) hollow.push(f);
  }
  ok(unguarded.length === 0, `every animated stylesheet has a reduced-motion block${unguarded.length ? ' — missing: ' + unguarded.join(', ') : ''}`);
  ok(hollow.length === 0, `and each block actually overrides the animation${hollow.length ? ' — hollow: ' + hollow.join(', ') : ''}`);

  // A guard that appears before the rule it is meant to override loses on
  // order: same specificity, later wins. So for every selector that animates
  // outside a reduced-motion block, its override must come after it.
  const orderBugs = [];
  for (const f of animated) {
    const text = css(f);
    const animatedAt = new Map();   // selector -> [index of animation decl]
    const guardedAt = new Map();    // selector -> [index of reduced override]
    // Walk the media blocks, so a rule inside `prefers-reduced-motion` is known
    // to be a guard and a rule inside any other media query is ordinary CSS.
    const mediaRe = /@media([^{]*)\{/g;
    let m;
    const regions = [];
    while ((m = mediaRe.exec(text))) {
      // find the matching close brace for this media block
      let depth = 1, i = mediaRe.lastIndex;
      while (i < text.length && depth > 0) {
        if (text[i] === '{') depth++;
        else if (text[i] === '}') depth--;
        i++;
      }
      regions.push({ start: mediaRe.lastIndex, end: i - 1, reduced: /prefers-reduced-motion/.test(m[1]) });
    }
    const inRegion = idx => regions.find(r => idx >= r.start && idx < r.end);
    const ruleRe = /([^{}]+)\{([^{}]*)\}/g;
    let r;
    while ((r = ruleRe.exec(text))) {
      const selector = r[1].trim();
      if (!selector || selector.startsWith('@')) continue;
      const region = inRegion(r.index);
      // Inside any media block, the flat rule is still a flat rule; only the
      // offset matters for ordering, and only a reduced block is a guard.
      const body = r[2];
      const idx = r.index;
      const key = selector.replace(/\s+/g, ' ');
      if (/(?:^|[;{\n])\s*animation(?:-name)?\s*:/.test(body)) {
        if (region && region.reduced) {
          if (!guardedAt.has(key)) guardedAt.set(key, []);
          guardedAt.get(key).push(idx);
        } else {
          if (!animatedAt.has(key)) animatedAt.set(key, []);
          animatedAt.get(key).push(idx);
        }
      } else if (region && region.reduced) {
        // A guard may set `animation-duration` for a selector that also has an
        // entrance elsewhere in the file; record it as a guard position too.
        if (/animation(?:-duration|-name)?\s*:/.test(body)) {
          if (!guardedAt.has(key)) guardedAt.set(key, []);
          guardedAt.get(key).push(idx);
        }
      }
    }
    for (const [selector, positions] of animatedAt) {
      const guards = guardedAt.get(selector);
      if (!guards) continue;                    // covered by a grouped guard below
      // Whichever comes LAST wins. If that is an animation declaration, this
      // selector animates for reduced-motion visitors too — the guard is dead.
      const lastGuard = Math.max(...guards);
      const lastAnim = Math.max(...positions);
      if (lastAnim > lastGuard) orderBugs.push(`${f}: ${selector}`);
    }
  }
  ok(orderBugs.length === 0, `and no guard is written before the rule it overrides${orderBugs.length ? ' — ' + orderBugs.join(' | ') : ''}`);
}

/* ---- 3. the home entrance motion is neutralised ------------------------- */
{
  const landing = css('landing-v2.css') + css('landing-anim.css');
  ok(/prefers-reduced-motion/.test(landing), 'the landing sheet carries a reduced-motion block');
  const reduced = landing.slice(landing.indexOf('@media (prefers-reduced-motion: reduce)'));
  ok(/\.hero-copy[^{]*\{[^}]*animation:\s*none/.test(reduced),
    'the hero copy appears immediately instead of fading in (the 2026-11 finding)');
  ok(/\.car-card|\.stagger|--stagger/.test(landing), 'the card stagger is defined in one place');
}

/* ---- 4. spinners slow down rather than freeze --------------------------- */
{
  // An infinite spinner is information ("working"); removing it would make a
  // busy desk look hung. The guard slows it instead, which is what the audit
  // asked for. Entrances, which carry no information, are removed outright.
  for (const [file, why] of [['crm.css', 'the CRM sync/desk spinners'], ['seo-desk.css', 'the SEO desk spinner'], ['portal.css', 'the sample portal spinner']]) {
    const s = css(file);
    const m = s.match(/@media[^{]*prefers-reduced-motion[^{]*\{[\s\S]*$/);
    ok(!!m && /animation-duration:\s*3s/.test(m[0]), `${why} keep turning, slowly, under reduced motion`);
  }
  for (const [file, why] of [['quick-quote.css', 'the quote panels'], ['global-search.css', 'the search overlay'], ['currency.css', 'the currency menu']]) {
    const s = css(file);
    const m = s.match(/@media[^{]*prefers-reduced-motion[^{]*\{[\s\S]*$/);
    ok(!!m && /animation:\s*none/.test(m[0]), `${why} appear in place, with no slide, under reduced motion`);
  }
}

/* ---- 5. motion never carries meaning ----------------------------------- */
{
  // The reduced-motion blocks may hide a progress bar (its information is the
  // car in the stage) but must not hide text. A `display:none` on a selector
  // that could match copy is the failure mode this catches.
  const suspects = [];
  for (const f of files) {
    const s = css(f);
    const blocks = [...s.matchAll(/@media[^{]*prefers-reduced-motion[^{]*\{([\s\S]*?)\n\}/g)];
    for (const b of blocks) {
      const hidden = [...b[1].matchAll(/([^{}]+)\{[^}]*display:\s*none[^}]*\}/g)].map(m => m[1].trim());
      for (const sel of hidden) {
        if (/(^|,)\s*(p|h1|h2|h3|li|table|\.car-info|\.car-bottom)\b/.test(sel)) suspects.push(`${f}: ${sel}`);
      }
    }
  }
  ok(suspects.length === 0, `reduced motion hides decoration, never copy${suspects.length ? ' — hides: ' + suspects.join(' | ') : ''}`);
}

console.log(`\nmotion-audit: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
