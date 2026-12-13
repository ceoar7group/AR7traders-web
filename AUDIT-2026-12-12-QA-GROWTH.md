# Whole-site QA + growth round — 2026-12-12

The owner asked for a deep QA of the whole site and CRM (SEO, performance,
speed, accessibility, UI/UX, quality, engagement), competitor study for reach,
and then upgrades to AI Growth / AI agents. This file is the **written result**:
what was measured, what was fixed, what was deliberately not touched, and the
prioritised list of what to do next. Numbers here are reproducible with the
commands at the bottom.

Two things are worth stating up front, because they shaped the round:

1. **No headless browser in this environment.** Everything below is measured
   from the built bundle, the rendered HTML (jsdom), the CSS and the source —
   not from a Lighthouse run. Where a number needs a real browser (TBT, LCP) it
   is quoted from the owner's own panel in `AUDIT-2026-11-27-PERFORMANCE.md`
   and marked as such.
2. **The site has unusually strong test gates** (≈3,000 assertions across ~90
   suites). Most of this round's work was finding the gaps *between* the gates,
   not repairing things the gates already guarded.

---

## 1. What was wrong, in order of what it costs

### 1.1 The China cars catalogue was invisible to search engines — **fixed**

`/left-hand-drive` is a live, server-rendered page with eight published cars
(61 KB of markup), and it was in:

- ❌ `public/sitemap.xml` — absent. 69 URLs, none of them the catalogue.
- ❌ `public/llms.txt` — the file answer engines read first did not contain the
  word "China" even once. An assistant asked *"who exports left-hand-drive cars
  from China?"* had nothing to quote.
- ❌ the render suite — no page test pinned it, so a regression could have
  deleted the page silently.
- ❌ the live SEO audit CLI (`scripts/seo-agent.mjs`) — it checked `/inventory`
  and `/machinery`, not the third catalogue.

**Fixed:** the URL is now in the sitemap (70 URLs, full 15-language alternate
set), `llms.txt` has a China-cars section with the honest FOB-at-a-Chinese-port
price basis and the verification-before-payment promise, `pages-render` pins the
route and two of its markers, `seo-agent.mjs` audits it live, and
`public-source.test.mjs` asserts all three catalogues are described in
`llms.txt` so this cannot rot again.

*Why it mattered more than it looks:* the catalogue is the only part of the
business with no organic entry point other than internal links. Every other
catalogue had a sitemap and a pinned render test.

### 1.2 The AI agents knew about one catalogue, then two, but not three — **fixed**

- `selectFeaturedStock` read `machinery` + `site_listings` only, so a week of
  social posts could pass without a single China car being offered.
- `matchStock` (the lead desk's "do we have this?") read machinery only, so a
  Harrier enquiry was answered *"no matching machine"* while 467 Japan cars sat
  in the inventory.
- The SEO idea list (`keywordIdeas`) covered 27 destination × 2 + 4 machinery
  types = 58 ideas, and **zero** for the China cars catalogue.

**Fixed (all three):**

| Where | Now reads | Rotation / output |
|---|---|---|
| `selectFeaturedStock` | `machinery`, `site_listings`, `lhd_cars` (via `toPublicLhd`) | 3-bucket round-robin, day-rotating lead, `lhdCount` in the pool |
| `matchStock` | the same three tables | every match carries `kind` + `label` (`Machine` / `Japan car` / `China car`), `km`, its own `priceBasis`, its own link; result names the catalogues it `searched` |
| `keywordIdeas` | + 3 standing China-car ideas + 1 per LHD market | 6 LHD markets only |

Copy lanes generalised: a China car is drafted for **our China desk** and marked
`· left-hand drive`, with `#lefthanddrive` hashtags and `at a Chinese port` on
the price. Supplier names and URLs never reach a draft — a test asserts the
literal `supplier.example` appears nowhere in the serialised draft even though
the source row contains it.

**The honesty rule that fell out of this** (and is now enforced by a test): the
China cars catalogue is left-hand drive, so it is only ever recommended to
markets that drive on the right — UAE, Oman, Qatar, DR Congo, Mongolia, USA. A
test fails if an LHD pitch targets Kenya, Pakistan, Tanzania, the UK, Australia
or Ireland.

### 1.3 Machinery had no way to ask for freight — **fixed**

The machinery detail page stopped at "FOB, China port" and the buyer guide said
a CIF figure *"would be a guess"* — true, but it left the buyer with nothing to
click. There is now a **"Freight & CIF — estimate on request"** card between the
price block and the assurance list: a port selector (Karachi, Port Qasim, Jebel
Ali, Aqaba, Mombasa, Dar es Salaam, Lagos, Durban, Santos, Callao), a request
button that files a `machinery-freight` enquiry carrying the machine reference,
the destination port and the buyer's own words.

It is a **request**, never a printed number: no guessed CIF is ever rendered,
which is the only defensible position for a machine whose freight depends on
what it breaks down into and which sailing takes it.

### 1.4 Accessibility: a tablist that wasn't one — **fixed**

The news filter on `/news` rendered a row of buttons with `aria-pressed`-less
state. Four new audits in `scripts/ui-audit.test.jsx` (which now run across 29
routes) caught it; the group is now `role="group"` with `aria-pressed` per
button.

---

## 2. What was measured and is healthy

| Area | Measurement | Verdict |
|---|---|---|
| Route coverage in tests | 63 public routes rendered in jsdom, 535 assertions | good |
| Sitemap integrity | 70 static URLs, every one a route the app serves, 15 alternates each | good |
| Bundle | entry `index-*.js` 93 kB gz · `three.module` 725 kB and `crm-*.css` 197 kB both **lazy** | acceptable |
| CSS | one blocking `index-*.css`, 137 kB raw / 29 kB gz for the whole site | acceptable, see §4.1 |
| Images | heaviest asset 168 KB (cap 200 KB); WebP everywhere; fallbacks tested (44 assertions) | good |
| Contrast | 31 assertions across light and dark | good |
| Function budget | 12 of 12 Vercel functions (Hobby cap) — every new integration must be an `api/_*.js` dispatched from an existing function | at the cap |
| CRM theme | 81 assertions that no member area uses a hardcoded colour | good |
| Server-rendered content | `/left-hand-drive` 61 KB, `/machinery` catalogue, `/inventory` — real markup, not a JS shell | good |

The number that is *not* good is inherited, not new: the owner's last Lighthouse
run showed **TBT 230 ms / Speed Index 1.4 s** (both orange in Lighthouse 13.6,
throttled) with FCP 0.2 s and LCP 0.8 s. FCP and LCP being that fast with those
two orange is a *main-thread and visual-progress* problem, not bandwidth — see
§4.1 and the fixes already recorded in `AUDIT-2026-11-27-PERFORMANCE.md`.

---

## 3. Competitor study — what the leaders do that this site does not

Studied: **BE FORWARD** (Japan export, the volume leader in these markets),
**Machineryline / MachineryTrader** (equipment marketplaces), and a used-car
export marketing guide (cardeal365) for the long-tail keyword pattern.

| Pattern | Who does it | Do we? | Recommendation |
|---|---|---|---|
| "Final price to *your* port" box on every listing, not just a calculator page | BE FORWARD | partly (tools page) | **P1** — landed-cost line on each card, collapsed by default (§4.2) |
| Price-band and discount facets in the toolbar | BE FORWARD | price sort only | P2 |
| 30 photos + auction sheet as a standard listing anatomy | BE FORWARD | 8–10 photos, sheet on request | P1 — surface the sheet link where we have one |
| Per-country, per-model landing pages ("Toyota Harrier for sale in Kenya") | BE FORWARD, cardeal365 | destination pages are generic | **P1** — highest-leverage SEO work left (§4.3) |
| Localised versions in the buyer's language (Swahili, French, Portuguese) | cardeal365 | 15 languages, `?lang=` | P2 — see §4.3 on ordering |
| Inspection reports, hours/serial/spec tables, seller ratings | Machineryline, MachineryTrader | hours + specs yes, inspection on request | P1 — say "inspection available" *on the card*, not only in the enquiry flow |
| Compare-listing view across lanes | MachineryTrader | none | P1 (§4.3) |
| Repeat-buyer social proof next to the price | BE FORWARD | reviews page only | P2 |

The single clearest gap: **the leaders attach the buyer's total cost and the
evidence to the listing itself.** This site attaches them to a separate tools
page and an enquiry form. That is the difference between a browser and a buyer.

---

## 4. Prioritised suggestions

Effort is rough engineering time at this codebase's standard (tests included).

### 4.1 Performance (do first — it is the cheapest win)

1. **Split the blocking CSS by route** — *medium effort, high impact.* One
   137 kB stylesheet is loaded before first paint on every route, including
   `/crm` and the legal pages. Extract the CRM/admin rules and the machinery/LHD
   desk rules into their own entry files (like `crm-*.css` already is) so the
   public entry drops to roughly half.
2. **`content-visibility: auto` on the long grids** — *small effort.* The
   inventory and machinery grids render 60+ cards; with `contain-intrinsic-size`
   set, offscreen cards stop costing layout and paint. Low risk, measurable in
   TBT.
3. **Audit the hero entrance animations against `prefers-reduced-motion`** —
   *small effort.* The last Lighthouse round found filled entrance animations
   were holding Speed Index at 1.4 s. Confirm nothing regressed since.
4. **Self-host nothing further; keep `three.module` lazy.** The 3D globe is 725 kB
   and is correctly behind a defer gate — do not "optimise" it into the entry.

### 4.2 Conversion and engagement

5. **Landed-cost line per card** (BE FORWARD pattern) — *medium effort.* A
   collapsed row under the price: `≈ $X to Mombasa, all-in` with the port
   defaulting to the visitor's saved destination. Reuses `src/tools` maths;
   must be labelled an estimate and link to the full breakdown.
6. **Stock alerts for the other two lanes** — *medium effort.* `api/_stock-alerts.js`
   watches `site_listings` + `japan_dealer_stock` only. Either extend it to
   `lhd_cars` and machinery, or do not offer "save this search" on those pages —
   today the LHD and machinery pages correctly offer neither, so nothing is
   broken; the opportunity is unexploited, not mis-sold.
7. **Compare tray across all three lanes** — *medium effort.* MachineryTrader's
   compare view, applied to machines and cars: pick up to four, see specs side
   by side. The card data already carries the fields.
8. **Say "inspection available" on the card** — *small effort.* It currently
   only appears inside the enquiry flow, which is later than the buyer needs it.

### 4.3 Reach

9. **Per-country, per-model landing pages** — *high effort, highest ceiling.*
   `Toyota Harrier for sale in Kenya` is how these buyers search. Generate from
   the inventory: model × the top 8 markets, one indexable page each, with real
   stock, real port, real transit time. Gate it on having ≥3 cars in stock so it
   is never a thin page.
10. **Ship Swahili, French and Portuguese before Russian** — *small effort each.*
    The i18n framework already carries 15 languages; the question is which get
    genuinely translated copy. The buyer countries say sw/fr/pt, not ru.
11. **Add the machinery freight enquiry to `llms.txt`** — *done this round* — and
    keep listing `/japan-cars` (done).

### 4.4 Quality and process

12. **Keep the four new UI audits as regression gates** (`test:ui-audit` now
    covers 29 routes). They found the tablist bug that ~3,000 assertions missed
    because no test asserted the *relationship* between two elements.
13. **Keep the assets test honest** — it caught a test fixture pointing at a
    non-existent photo this round; it is doing its job.
14. **Add a sitemap↔catalogue parity assertion** to the SEO audit: for every
    public catalogue page constant, assert it appears in `sitemap.xml` and in
    `llms.txt`. That is exactly the bug class fixed in §1.1.

---

## 5. What was NOT done, and why

- **No Lighthouse run.** No headless browser in this environment. The
  performance items in §4.1 are the ones that can be measured reproducibly here;
  TBT/LCP verification needs the owner's panel.
- **No stock alerts for LHD/machinery.** Extending `_stock-alerts.js` correctly
  means new matching logic (a saved search keyed on body/fuel/price band, not
  brand/model), which is its own round of work and tests. Half-doing it would
  email buyers about stock that cannot match their saved search.
- **No landing-page generation.** §4.3 item 9 is a feature, not a fix; it needs
  a thin-content rule (≥3 cars) agreed before it ships.
- **No new paid or billing-capable AI provider.** The free-tier rule stands:
  Gemini free tier, OpenAI only if an operator explicitly sets
  `SEO_AI_PROVIDER=openai`, and the factual formatter needs no key at all.

---

## 6. How to reproduce

```bash
npm run test:pages          # 538 assertions, 63 routes incl. /left-hand-drive
npm run test:ui-audit       # 29 routes, 0 findings
npm run test:seo            # sitemap, llms, canonical, alternates
npm run test:bundle         # 152 assertions incl. every sitemap URL is a route
npm run test:ai-growth      # 292 assertions (agents, stock pools, lead matching)
npm run test:seo-automation # idea provenance incl. the LHD-market rule
npm run test:contrast test:image-fallback test:car-alt test:crm-theme
npm run build               # then read dist/ for the real bundle sizes
```
