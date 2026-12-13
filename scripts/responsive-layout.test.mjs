import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const html = read('../index.html');
const main = read('../src/main.jsx');
const innerPage = read('../src/inner-page.jsx');
const detailCss = read('../src/detail-responsive.css');
const innerPageCss = read('../src/inner-page.css');
const currencyCss = read('../src/currency-responsive.css');
const portalCss = read('../src/portal.css');
const pagesCss = read('../src/pages.css');
const stylesCss = read('../src/styles.css');
const expandedCss = read('../src/expanded.css');
const crmCss = read('../src/crm.css');
const layoutCss = read('../src/site-layout.css');
const landingCss = read('../src/landing-v2.css');
const i18nCss = read('../src/i18n.css');
// Every stylesheet that used to clear the header by hand. Since the rebuild
// there is ONE owner (src/site-layout.css §8) and no file may re-introduce a
// hard-coded top offset.
const headerOffsetFiles = [layoutCss, stylesCss, expandedCss, landingCss, detailCss, pagesCss, portalCss, i18nCss].join('\n');

// 2026-10-03 header rebuild, consolidated 2026-10-07: the bar is ONE line at
// every width, owned by src/site-layout.css, which now also owns the space the
// bar occupies (`--head-h`, measured by src/site-header.jsx). The old per-file
// offsets and the fixes.css override layer are gone — a later import (i18n.css)
// may follow it, but nothing may re-declare a hard-coded header height.
assert.match(main, /import '\.\/site-layout\.css';/);
assert.doesNotMatch(main, /import '\.\/fixes\.css';/);
assert.ok(!existsSync(new URL('../src/fixes.css', import.meta.url)),
  'the fixes.css override layer was removed, not merely un-imported');
assert.doesNotMatch(headerOffsetFiles, /padding-top:\s*(?:110|122|140|142|150|152|158|160)px/);
assert.match(layoutCss, /@media \(max-width: 639px\)/);
// The action row is single-line at every width: the bar's own row is `nowrap`,
// and each icon control is square so the row shares one centre line.
assert.match(layoutCss, /\.nav-wrap \.nav \{[^}]*flex-wrap:\s*nowrap;/);
assert.match(layoutCss, /\.nav-wrap \.nav-actions \.ar7cur-btn \{[^}]*height: 32px;/);
assert.doesNotMatch(currencyCss, /grid-template-rows:\s*auto auto/);
// Below 640px the link row is the panel only: no second bar row, no wrapping.
assert.match(layoutCss, /\.nav-wrap \.navlinks \{\s*display: none;/);
assert.match(layoutCss, /\.nav-wrap \.navlinks\.open \{\s*display: flex;/);
assert.match(stylesCss, /@media\(max-width:899px\)\{\.nav\{position:relative[;}]/);
assert.match(stylesCss, /\.navlinks\{position:absolute;top:calc\(100% \+ 10px\);left:0;right:0/);
// Between 640px and 899px the bar keeps its quick links and only the
// `.nav-tier-full` items (Auction access / More) move into the panel — the
// flattening of the dropdowns must therefore be scoped to the open panel.
assert.match(expandedCss, /@media\(max-width:899px\)\{\s*\.navlinks\.open \.nav-drop\{width:100%\}/);
assert.match(layoutCss, /\.navlinks:not\(\.open\) \.nav-tier-full \{\s*display: none;/);
assert.match(layoutCss, /@media \(min-width: 840px\) and \(max-width: 899px\)/);
// One line on a phone means the widest label keeps its natural width and the
// controls shrink instead — no ellipsis, no hidden brand.
assert.match(layoutCss, /\.nav-wrap \.brand span \{[^}]*min-width: max-content/s);
assert.match(layoutCss, /\.nav-wrap \.brand span \{[^}]*text-overflow: clip/s);
assert.doesNotMatch(expandedCss, /brand span\{max-width:112px/);
// The header globe is a solid planet button that paints its own sphere, with
// the rotating face filling it edge to edge — the pale ring around a smaller
// globe is what looked like a white part.
assert.match(layoutCss, /\.nav-wrap \.brand-group \.nav-orb \{[^}]*overflow: hidden/s);
assert.match(layoutCss, /\.nav-wrap \.brand-group \.nav-orb \{[^}]*radial-gradient/s);
assert.match(layoutCss, /\.nav-wrap \.brand-group \.nav-orb \.iglobe \{[^}]*width: 100%;[^}]*height: 100%/s);
assert.match(layoutCss, /\.nav-wrap \.brand-group \.nav-orb \.iglobe-sphere \{[^}]*background: none/s);
// 2026-11-10: the globes were redesigned as TRUE orthographic spheres — the
// map-strip (--lat/maxLat) mechanics are gone. The engine owns free rotation
// now: it clamps latitude at the poles and spins endlessly in longitude, and
// main.jsx mounts it lazily so first load never pays for the geometry.
const globeEngine = readFileSync(new URL('../src/globe3d.js', import.meta.url), 'utf8');
// 2026-11-26: still lazy, but through two wrappers — an ornament loads the
// land-only graph and the showcase globe loads borders and named countries too.
assert.match(main, /import\('\.\/globe-lite\.js'\)/);
assert.match(main, /import\('\.\/globe-full\.js'\)/);
assert.match(globeEngine, /Math\.max\(-85, Math\.min\(85, st\.phi\)\)/);
assert.match(globeEngine, /st\.lam -= dx \* k/);
assert.match(globeEngine, /st\.phi \+= dy \* k/);
assert.match(layoutCss, /\.nav-panel-actions/);
assert.match(currencyCss, /\.nav-wrap \.nav-actions \.ar7cur-switch\s*\{[^}]*position:\s*static/s);
// 2026-11-27 (mobile round): on phones the header is fixed, so its backdrop
// blur was re-rastered on every scroll frame. The mobile block must turn it off
// and paint a solid bar instead — the fill was already 90% card.
{
  const block = (readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8')
    .match(/@media\(max-width:899px\)\{\.nav\{position:relative[\s\S]*?\}\n?/) || [])[0] || '';
  assert.match(block, /backdrop-filter:none/,
    'the phone header drops its backdrop blur (a fixed bar re-blurring on every scroll frame)');
  assert.match(block, /background:var\(--card\)/,
    'the phone header paints a solid card fill instead, so it still reads as a bar');
}

// CRM: the shell's content track can shrink and the row actions stay pinned to
// the right of the scrollable table so buttons never sit out of frame.
assert.match(crmCss, /grid-template-columns:\s*260px minmax\(0,\s*1fr\)/);
assert.match(crmCss, /\.crm-table-wrap th\.th-actions,\s*\.crm-table-wrap td\.crm-row-actions\{position:sticky;right:0/s);
// WhatsAp desk (2026-11-26): the conversation list + thread grid is CSS, not
// inline styles, so a phone can stack it. A fixed 220–300px column beside the
// thread left ~100px for the conversation on a 390px screen.
assert.ok(!/crm-wa-grid[^>]*style=\{\{[^}]*gridTemplateColumns/.test(read('../src/crm.jsx')),
  'the WhatsApp desk grid is not re-inlined — a breakpoint cannot override an inline style');
assert.match(crmCss, /\.crm-wa-grid\{display:grid;grid-template-columns:minmax\(220px,300px\) minmax\(0,1fr\)/);
assert.match(crmCss, /@media \(max-width:820px\)\{[\s\S]*?\.crm-wa-grid\{grid-template-columns:1fr\}[\s\S]*?\n\}/,
  'below 820px the desk stacks to one column');
// The reply box takes its own line and the three controls share the next one,
// so Send is never pushed off the edge of a phone.
assert.match(crmCss, /\.crm-wa-compose\{[^}]*flex-wrap:wrap/);
assert.match(crmCss, /\.crm-wa-compose textarea\{flex:1 1 100%\}/);
assert.match(crmCss, /\.crm-wa-compose button\{flex:1 1 auto;justify-content:center\}/);
// Long threads and the stock list scroll inside themselves, not the page.
// Data tables that carry row actions become labelled cards below 820px — the
// same width at which the shell drops its sidebar — not merely on phones.
assert.match(crmCss, /@media \(max-width: 820px\) \{\s*\n  \.crm-cards-sm \.crm-table-wrap/,
  'the card treatment starts where the CRM shell goes single-column, so a 780px tablet does not scroll a table sideways');
assert.match(crmCss, /\.crm-cards-sm tbody td::before[^}]*content:attr\(data-label\)/,
  'and each cell prints the header it lost');
assert.match(crmCss, /\.crm-table-wrap\.crm-cards-sm td\.crm-row-actions \.crm-row-primary/,
  'with the row actions at the end of the card, in view');
const crmJsx = read('../src/crm.jsx');
assert.ok((crmJsx.match(/crm-table-wrap crm-cards-sm/g) || []).length >= 4,
  'the member, order and discount tables all opt in (plus the imported-cars table)');
assert.match(crmCss, /\.crm-wa-thread-head\{display:flex;align-items:center;gap:8px;margin-bottom:8px;flex-wrap:wrap\}/,
  'the thread header wraps, so Refresh is not pushed out of the thread on a narrow phone');
assert.match(crmCss, /\.crm-wa-msgs\{[^}]*max-height:48vh;overflow-y:auto;padding:4px 2px;overscroll-behavior:contain\}/);
assert.match(crmCss, /\.crm-wa-grid\.is-thread \.crm-wa-convos\{max-height:20vh\}/,
  'with a thread open on a phone the list shrinks to a switcher strip');
assert.match(crmCss, /\.crm-wa-stock li button\{min-height:44px/, 'stock rows are finger-sized on a phone');
assert.match(crmCss, /\.crm-wa-stock input\{height:40px\}/, 'and so is the stock search box');
// Phone browsers: 100vh reserves room for chrome that is already on screen,
// so the desk's last row could hide under the URL bar. dvh tracks what is
// actually visible; the vh line stays as the fallback for older browsers.
assert.match(crmCss, /\.crm-shell \{\n  min-height: 100vh;\n  min-height: 100dvh;/);
assert.match(crmCss, /\.crm-side \{\n  height: 100vh;\n  height: 100dvh;\n  max-height: 100vh;\n  max-height: 100dvh;/);
// iOS zooms the page for any focused control under 16px and never zooms back.
assert.match(crmCss, /@media \(max-width:820px\)\{[\s\S]*?\.crm-shell input:not\(\[type="checkbox"\]\)[^{]*\{[^}]*font-size: 16px;/,
  'CRM controls take the 16px floor on phones, so focusing a field cannot zoom the page');
// The phone dock is fixed over scrolling content: keep the bar, drop the blur.
const detailCssNow = read('../src/detail-v2.css');
assert.match(detailCssNow, /@media \(max-width:650px\)\{\s*\.detail-mobile-cta\{-webkit-backdrop-filter:none;backdrop-filter:none/,
  'the fixed phone dock drops its per-frame backdrop blur below 650px');
// Home page: running inventory slide + make/budget explorer exist.
assert.match(main, /home-carousel-dots/);
assert.match(main, /brand-budgets shell section/);
assert.match(main, /homeHover/);

// The pre-React first paint should be a branded loading state, not the SEO
// fallback article. Keep the semantic fallback available when JS is disabled.
assert.match(html, /id="ar7-boot"[^>]*role="status"/);
assert.match(html, /html\.ar7-js #ar7-static-preview\s*\{\s*display:none;/);
assert.match(html, /id="ar7-static-preview"/);
assert.doesNotMatch(html, /Loading the full website/);
assert.match(html, /__ar7BootFallbackTimer/);
assert.doesNotMatch(html, /classList\.remove\(['\"]ar7-js['\"]\)/);
assert.match(html, /data-failed/);
assert.match(html, /class=\"boot-retry\"/);
assert.match(main, /clearTimeout\(window\.__ar7BootFallbackTimer\)/);

// The detail gallery owns its decorative globe and sheet badge; the detail
// layout must provide explicit tablet and phone rules rather than overflowing.
assert.match(detailCss, /\.detail-gallery\s*\{\s*position:\s*relative;/);
assert.match(detailCss, /@media\s*\(min-width:\s*651px\)\s*and\s*\(max-width:\s*1000px\)/);
assert.match(detailCss, /@media\s*\(max-width:\s*650px\)/);
assert.match(detailCss, /grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
assert.match(detailCss, /overflow-wrap:\s*anywhere/);
// The lazily loaded account stylesheet must once again not re-clear the header
// by hand: the shell reserves it once (`.site > main`), so the account panels
// only add their own lead-in.
assert.match(portalCss, /\.account-page\{min-height:calc\(100vh - var\(--head-h,0px\)\)/);
assert.match(portalCss, /\.account-overlay\{position:absolute;z-index:2;inset:0;padding:clamp\(/);
assert.match(portalCss, /\.account-form-wrap\{padding:clamp\(/);
assert.match(portalCss, /@media\(max-width:650px\).*\.account-form-wrap\{padding:clamp\(20px,4vh,38px\) 20px 45px\}/s);
assert.match(portalCss, /\.my-account\{padding:var\(--hero-lead\)/);

// The currency menu anchors to the whole actions row; the switch itself must be
// static on phones or the panel clips off the left screen edge.
assert.match(currencyCss, /\.nav-wrap \.nav-actions\s*\{[^}]*position:\s*relative/s);
assert.match(currencyCss, /\.nav-wrap \.nav-actions \.ar7cur-menu\s*\{[^}]*right:\s*0/s);
assert.doesNotMatch(currencyCss, /\.nav-wrap \.nav-actions \.ar7cur-menu\s*\{[^}]*left:\s*50%/s);
assert.match(currencyCss, /@media\s*\(max-width:\s*420px\)/);
assert.match(currencyCss, /@media\s*\(max-width:\s*650px\)/);
assert.match(currencyCss, /@media\s*\(min-width:\s*651px\)\s*and\s*\(max-width:\s*720px\)/);
// The bar is fixed, so the page reserves its real height exactly once — from
// the measured `--head-h` — and every hero adds only its own lead-in.
assert.match(layoutCss, /--head-h: calc\(var\(--promo-h, 0px\) \+ var\(--head-pad\) \+ var\(--ribbon-h\) \+ var\(--head-gap\) \+ var\(--nav-h\) \+ var\(--head-pad\)\)/);
assert.match(layoutCss, /\.site > main \{\s*padding-top: var\(--head-h\);/);
assert.match(layoutCss, /\.hero \{\s*min-height: 0;[\s\S]*?max-height: none;\s*padding-top: var\(--hero-lead\);/);
assert.match(pagesCss, /@media\(max-width:650px\)\{\.page-hero\{padding-top:var\(--hero-lead\)\}/);
assert.match(layoutCss, /scroll-padding-top: calc\(var\(--head-h\) \+ 14px\)/);
assert.match(currencyCss, /@media\s*\(max-width:\s*899px\)/);
// 2026-11-08 audit: the home hero is the showroom stage, so the high-priority
// preload must point at its real first slide (hero-01, with the same
// srcset/sizes as the stage <img>) — not the retired lux/ card photo.
assert.match(html, /preload\"\s+as=\"image\"\s+href=\"\/assets\/showroom\/hero-01\.webp\"[^>]*fetchpriority=\"high\"/);
assert.match(html, /imagesrcset=\"\/assets\/showroom\/hero-01-560\.webp 560w, \/assets\/showroom\/hero-01-760\.webp 760w[^"]*\"/);
assert.doesNotMatch(html, /preload\"\s+as=\"image\"[^>]+\/assets\/lux\//);
assert.doesNotMatch(html, /preload\"\s+as=\"image\"[^>]+used-japanese-cars-auction-export-toyota/);
assert.match(main, /DeferredBigGlobe/);
// 2026-11-08: the hero became the showroom stage (PR #111) — the guard's
// intent is unchanged (only the lead photo may load eagerly), but the slide
// variable is now the centre-offset `a`: eager for the visible trio, lazy
// beyond, and slides further than a=2 do not mount an <img> at all.
assert.match(main, /loading=\{a<=1\?'eager':'lazy'\}/);
assert.match(main, /fetchPriority=\{off===0\?'high':'low'\}/);
assert.match(main, /prefers-reduced-motion/);

// 2026-10-07 hero rebuild: the photograph IS the card — no `.floating-card` /
// `.floating-badge` / `.hero-vignette` / `.spark` sits on the vehicle at any
// width (deleted everywhere, not merely overridden: one owner per rule).
// 2026-11-10 hero v3: the visual is a three-row stage — slim search console
// (.stage-top, row 1) above the photograph (row 2) with the CTA + facts band
// (.stage-foot, row 3) underneath. The arrows share row 2 with the photo.
assert.match(stylesCss, /\.hero-visual\{position:relative;display:grid;grid-template-rows:auto minmax\(0,1fr\) auto;/);
assert.match(stylesCss, /\.stage-top\{grid-row:1;grid-column:1\/-1;/);
// 2026-11-10 round 5: the foot band carries z-index:12 — the crossfading
// slides (zIndex<=10) were ghosting OVER the CTA buttons on tablets.
assert.match(stylesCss, /\.stage-foot\{grid-row:3;grid-column:1\/-1;position:relative;z-index:12;display:flex;flex-wrap:wrap;/);
assert.match(stylesCss, /\.car-main\{grid-row:2;grid-column:1\/-1;/);
assert.match(stylesCss, /\.hero-facts\{min-width:0;flex:1 1 340px;display:grid;/);
assert.match(main, /className="hero-facts"/);
assert.match(main, /className="route-strip"/);
assert.match(main, /className="auction-chip"/);
// Nothing that used to overlay the photograph may survive in markup or CSS.
for (const dead of ['floating-card', 'floating-badge', 'hero-vignette']) {
  assert.doesNotMatch(main, new RegExp('className="' + dead), `the hero no longer renders .${dead}`);
  assert.doesNotMatch(layoutCss, new RegExp('\\.' + dead + '\\s*[,{]'), `no .${dead} rule survives in site-layout.css`);
  assert.doesNotMatch(landingCss, new RegExp('\\.' + dead + '\\s*[,{.]'), `no .${dead} rule survives in landing-v2.css`);
  assert.doesNotMatch(stylesCss, new RegExp('\\.' + dead + '\\s*[,{]'), `no .${dead} rule survives in styles.css`);
}
assert.doesNotMatch(main, /className="spark /, 'the six gold sparkles are gone from the hero');
assert.doesNotMatch(landingCss, /\.spark\{|\.spark\.s1/, 'the sparkle rules are deleted, not just unused');
assert.doesNotMatch(main, /--mx|--my|onMouseMove=\{onMove\}/, 'the mouse parallax that moved the floating cards is gone');
// The hero box must be free to grow: the old 940px cap let the badge and the
// globe spill over the marquee below it.
assert.match(layoutCss, /@media \(max-width: 1000px\)[\s\S]*?\.hero \{\s*max-height: none/);
// Below 1000px the two facts cards stack: side by side on a phone each was
// ~170px wide, which truncated the lane and squeezed the countdown.
assert.match(layoutCss, /@media \(max-width: 1000px\)[\s\S]*?\.hero \.hero-facts \{\s*grid-template-columns: minmax\(0, 1fr\);/s);
// 2026-11-10 round 5 (owner: chips "very thick… very wide"): each chip is ONE
// slim row now, the same height as the CTA buttons beside it.
assert.match(layoutCss, /\.hero-facts \.rotating-card-copy \{[^}]*flex-direction: row/s);
assert.match(stylesCss, /\.route-strip,\.auction-chip\{[^}]*min-height:44px/);
assert.match(layoutCss, /\.nav-wrap \.navlinks\.open \.inventory-panel:before \{\s*content: 'Inventory'/);
assert.match(layoutCss, /\.nav-wrap \.navlinks\.open \.nav-drop-panel > a \{[^}]*justify-content: flex-start/s);

// W1/W2: the facets stay as a single full-width wrapping flex toolbar at every
// viewport, and the mobile hero retains both its owner-approved proof point
// and the scroll cue that the old <=1000px rule hid.
assert.match(innerPage, /className="inv-toolbar inv-toolbar-facets"/);
assert.match(detailCss, /\.inv-toolbar-facets\{display:flex!important/);
assert.match(detailCss, /\.inv-toolbar-facets>\.inv-facets\{display:flex;flex-wrap:wrap/);
assert.match(detailCss, /\.inv-toolbar-facets>\.inv-search\{[^}]*width:100%/);
// 2026-11-27: the hero figure used to wait 900 ms before counting (see the
// Speed Index note in scripts/home-performance.test.mjs); it now starts at 80 ms.
assert.match(main, /<FounderStat variant="hero" delay=\{\d{1,3}\}\/>/);
assert.match(detailCss, /\.hero \.scroll-cue\{display:flex!important/);
assert.match(detailCss, /\.hero-copy \.founder-stat--hero\{display:flex;visibility:visible;opacity:1/);
// The mobile hero no longer needs a hard-coded bottom pad to clear the cue: the
// cue sits in the hero's own flow (§9) and the hero grows to hold it.
assert.doesNotMatch(detailCss, /\.hero\{padding-bottom:94px/);
assert.match(layoutCss, /\.hero \.scroll-cue \{[^}]*position: static;/s);
assert.match(layoutCss, /\.hero \.scroll-cue \{[^}]*grid-column: 1 \/ -1;/s);

// The vehicle detail photos keep their gallery and zoom affordances but no
// longer inherit the decorative globe used by the header/world network.
assert.doesNotMatch(main, /detail-orb/);
assert.doesNotMatch(innerPage, /detail-orb/);
assert.doesNotMatch(detailCss, /detail-orb/);
assert.doesNotMatch(landingCss, /detail-orb/);
// The frame, not the image's intrinsic dimensions, determines gallery height.
// This keeps contained photos centred for both landscape and portrait uploads.
assert.match(innerPageCss, /\.detail-gallery>\.detail-main-image\{[^}]*display:block!important;[^}]*aspect-ratio:31\/20/);
assert.match(innerPageCss, /\.detail-gallery>\.detail-main-image>img\{[^}]*position:absolute!important;inset:0;[^}]*width:100%!important;[^}]*height:100%!important;[^}]*object-fit:contain!important;object-position:center!important/);
assert.doesNotMatch(detailCss, /\.detail-main-image\s*>\s*img\s*\{/);
assert.doesNotMatch(innerPage, /detail-photo-arrow/);
assert.match(innerPage, /detail-gallery-toolbar/);
assert.match(innerPage, /gallery-expand/);

// Hero viewport contracts for the requested widths. 1920/1366/1024 use the
// collage; 768/390 flow through the stacked visual. These source/CSS contracts
// complement the client-mount control checks and are deliberately pinned to
// the exact breakpoint where the columns change.
const targetHeroWidths = [1920, 1366, 1024, 768, 390];
for (const width of targetHeroWidths) {
  const expectedMode = width <= 1000 ? 'stacked' : 'collage';
  const stackedRule = /@media \(max-width: 1000px\)[\s\S]*?\.hero \.hero-visual \{[\s\S]*?grid-template-rows: auto auto auto auto/.test(layoutCss);
  const collageRule = /\.hero-visual\{position:relative;display:grid;grid-template-rows:auto minmax\(0,1fr\) auto;gap:10px;min-height:clamp\(430px,min\(68vh,52vw\),640px\)\}/.test(stylesCss);
  const actualMode = width <= 1000 ? (stackedRule ? 'stacked' : 'missing') : (collageRule ? 'collage' : 'missing');
  assert.equal(actualMode, expectedMode, `${width}px hero uses its declared ${expectedMode} geometry`);
  // Both desks stay one click away at every width, as real anchors: the CTA row
  // is `/inventory` + `/machinery`, so Ctrl/Cmd-click and middle-click work and
  // the links are crawlable out of the hero.
  assert.match(main, /<PageLink className="primary" to="inventory" navigate=\{navigate\}>/,
    `${width}px hero primary CTA is an anchor to /inventory, not a JS button`);
  assert.match(main, /<PageLink className="ghost-btn" to="machinery" navigate=\{navigate\}>/,
    `${width}px hero keeps the machinery desk one click away`);
  assert.match(layoutCss, /\.hero \.hero-cta a:focus-visible/,
    `${width}px hero CTA anchors keep a visible focus ring`);
}
// The arrows share grid row 1 with the photograph, so they centre on the PHOTO
// by construction. Three per-breakpoint `top:` offsets used to guess at it;
// with the facts row added underneath, `top:50%` of `.hero-visual` would have
// landed them below the car. There is now no magic number to drift.
assert.match(layoutCss, /\.hero-carousel-controls \{[^}]*grid-row: 2;[^}]*grid-column: 1 \/ -1;[^}]*align-items: center;/s,
  'carousel arrows are grid-placed on the photo row and centred on it');
assert.doesNotMatch(layoutCss, /\.hero-carousel-controls \{[^}]*top:\s*clamp\(/s,
  'no per-breakpoint top offset is left to guess where the photo is');
// 2026-11-13 (owner, R48: "arrows hidden on mobile — make them smaller, at the
// extreme sides"): base pair 42→34px, the hero-stage layer restyles to 40px on
// desktop and 32px ≤1000px with a 2px edge gutter, and the controls row sits at
// z-index 12 (the dots/counter tier) because z-index 8 left both arrows BEHIND
// the active slide on phones. The ::after halo keeps the mobile tap target ≥44px.
assert.match(layoutCss, /\.hero-carousel-controls button \{[^}]*width: 34px[^}]*height: 34px/s);
assert.match(layoutCss, /\.hero-carousel-controls \{[^}]*z-index: 12;/s,
  'the arrows stack above every hero slide — z-index 8 buried them on phones');
assert.match(layoutCss, /\.hero \.hero-carousel-controls button \{[^}]*width: 40px;[^}]*height: 40px;/s);
assert.match(layoutCss, /\.hero-carousel-controls button::after \{content: ''; position: absolute; inset: -8px\}/,
  'the invisible halo keeps the shrunken mobile arrows at a ≥44px tap target');
assert.match(main, /!query\.matches&&!document\.hidden&&!el\.matches\(':hover,:focus-within'\)/,
  'the rotating hero pauses for reduced motion, hover, hidden pages, and keyboard focus');
assert.match(main, /prefers-reduced-motion: reduce/);
// Reduced motion: ONE owner (src/site-layout.css §10) stops every moving part
// of the facts row — the lane line drawing in, the ship sailing on it, the
// auction chip's live dot and the card swap. The lane line still shows the
// route's real progress; it just does not animate to it.
const heroMotion = layoutCss.slice(layoutCss.indexOf('ONE owner for hero motion preferences'));
for (const stopped of ['.hero-facts .rotating-card-copy', '.hero-facts .card-live',
                       '.route-strip .progress span', '.route-strip .route-ship']) {
  assert.ok(heroMotion.includes(stopped),
    `prefers-reduced-motion stops ${stopped}`);
}
assert.match(layoutCss, /\.route-strip \.progress span \{width:var\(--route-progress\)!important/,
  'under reduced motion the lane line still shows the real progress, without animating');
assert.ok(landingCss.includes('@media (prefers-reduced-motion: reduce)') && landingCss.includes('.ticker>div'));
assert.match(main, /className="hero-facts"/);
assert.match(main, /Shipping lane · \{routeIdx\+1\}\/\{heroRoutes\.length\}/);
assert.match(main, /Next auction · \{auction\.city\}/);
// 2026-11-10 round 5: one-line chip — the countdown stands alone, no prose.
assert.match(main, /\{formatCountdown\(remaining\)\}/);
assert.match(main, /className="ticker"/);
// 2026-11-09 (owner direction): the visible "sample" tag is gone from both
// facts cards — the owner wants the lane strip and auction chip presented as
// part of the live desk. The guard now pins its ABSENCE so it cannot creep
// back in a refactor.
const demoTags = (main.match(/card-demo/g) || []).length;
assert.ok(demoTags === 0,
  `the facts cards must not carry the "sample" tag any more (found ${demoTags})`);

// ---------------------------------------------------------------------------
// 2026-12-12 (owner: "optimisation for all screen sizes, especially mobile,
// tablet, laptop"). The three catalogues and the new shared surfaces get the
// same treatment the header and hero already have: the collapse points are
// pinned here, so a new two-column grid cannot ship without one.
// ---------------------------------------------------------------------------
const lhdCss = read('../src/lhd.css');
const machineryCss = read('../src/machinery.css');

// The hero copy and the slide stack must never share a stacking context: the
// copy sits above, the stage below, and the stage's own throw is relative (%)
// so it shrinks with the slide instead of pushing it over the text.
assert.match(lhdCss, /\.lhd-hero-grid \{[^}]*grid-template-columns: minmax\(0, ?1\.08fr\) minmax\(0, ?0\.92fr\)/);
assert.match(lhdCss, /\.lhd-hero-copy \{[^}]*z-index: 2/);
assert.match(lhdCss, /\.lhd-stage \{[^}]*z-index: 1/);
assert.match(read('../src/lhd.jsx'), /translateX\(\$\{off \* 26\}%\)/);

// The full-screen viewer works from a 360 px phone to a desktop: dynamic
// viewport units (not vh, which the iOS toolbar lies about), safe-area padding,
// and a small-screen type/thumbnail step.
const viewerCss = read('../src/photo-viewer.css');
assert.match(viewerCss, /max-height: 100dvh/);
assert.match(viewerCss, /env\(safe-area-inset-bottom/);
assert.match(viewerCss, /@media \(max-width: 720px\)/);
assert.ok(/inset-inline-(start|end)/.test(viewerCss), 'the viewer places its arrows logically, for RTL');

// 2026-12-12 (owner, twice): "the machinery and china cars zoom view is going
// out of frame" ... then "the china cars zoom pic area still not fixed". Two
// wrong answers before the right one:
//   v1  max-height: 100% inside a fractional grid track — the browser fell back
//       to the intrinsic ratio and the photo ran past its frame, under the strip
//   v2  absolute + inset + contain — never overflowed, but painted a fixed 16:10
//       plate, so a portrait China-car photograph floated in a wide dark box
// v3 is the shape the two retired lightboxes used, corrected: the photo sizes
// itself again, capped against the viewport minus a declared chrome budget.
const viewerFrame = viewerCss.slice(viewerCss.indexOf('.photo-viewer-frame {'));
const frameRule = viewerFrame.slice(0, viewerFrame.indexOf('}'));
assert.match(frameRule, /overflow: hidden/,
  'the viewer frame still crops as a safety net rather than covering the filmstrip');
const imgBlock = viewerCss.slice(viewerCss.indexOf('.photo-viewer-img {'));
const imgRule = imgBlock.slice(0, imgBlock.indexOf('}'));
assert.match(imgRule, /width: auto/, 'the photograph sizes itself, so its own aspect ratio shows');
assert.ok(!/max-height: 100%/.test(imgRule),
  'no percentage max-height (the v1 out-of-frame bug)');
assert.match(imgRule, /max-height: calc\(100dvh - var\(--pv-chrome\)\)/,
  'it is capped against the viewport, which is always a definite length');
assert.match(imgRule, /object-fit: contain/, 'and shown whole, never cropped by the fit');
assert.match(viewerCss, /--pv-chrome: 176px/, 'the desktop chrome budget is declared in one place');
assert.match(viewerCss, /@media \(max-width: 720px\)[\s\S]{0,400}--pv-chrome: 148px/,
  'and a phone re-budgets it, so the photo is not sized for a desktop filmstrip');
// The filmstrip keeps its own grid row, so the photograph has no way to reach it.
assert.match(viewerCss, /grid-template-rows: auto minmax\(0, 1fr\) auto/,
  'bar / photograph / filmstrip stay three separate rows');

// The phone action bar exists ONLY on a phone. If the media query wrapper is
// lost, a fixed bar covers the desktop footer.
const detailCssText = read('../src/detail-v2.css');
const dmcBase = detailCssText.slice(detailCssText.indexOf('.detail-mobile-cta {'));
assert.match(dmcBase.slice(0, 200), /display: none/,
  'the phone action bar is display:none until its mobile media query turns it on');
assert.match(detailCssText, /body:has\(\.detail-mobile-cta\) \{\s*padding-bottom:/,
  'and the page keeps itself clear of it');

// Both new detail pages collapse to one column on a tablet/phone.
assert.match(machineryCss, /@media \(max-width:900px\)\{[\s\S]{0,120}\.mch-detail\{grid-template-columns:1fr/);
assert.match(lhdCss, /@media \(max-width: 1020px\) \{[\s\S]{0,400}?\.lhd-hero-grid \{ grid-template-columns: minmax\(0, 1fr\)/,
  'the China cars hero drops to one column on a tablet, so the slide stack goes under the copy');

// The CRM machinery/goods table scrolls inside its own wrapper instead of
// making the whole dashboard wider than the screen.
assert.match(crmCss, /@media ?\(max-width: ?900px\)[\s\S]{0,200}crm-table-wrap/);

console.log('Responsive layout, hero viewport contracts and first-paint checks passed.');
