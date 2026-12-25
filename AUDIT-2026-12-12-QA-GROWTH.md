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
2. ~~**`content-visibility: auto` on the long grids**~~ — *shipped
   2026-12-13*, §8.16.
3. ~~**Audit the hero entrance animations against `prefers-reduced-motion`**~~ —
   *shipped 2026-12-13*, §8.16 — and turned into a gate (`test:motion-audit`)
   so it cannot regress.
4. **Self-host nothing further; keep `three.module` lazy.** The 3D globe is 725 kB
   and is correctly behind a defer gate — do not "optimise" it into the entry.

### 4.2 Conversion and engagement

5. ~~**Landed-cost line per card** (BE FORWARD pattern)~~ — *shipped in the
   form the claims policy allows, 2026-12-14*, §8.18: a destination estimate
   exists on the inventory card (CIF + ETA, "excl. import duty") and on the
   China car page (a C&F band with the duty exclusion spelled out). It is
   deliberately **not** an all-in landed figure — that would print a duty rate,
   which CLAIMS-POLICY.md forbids outside the calculator.
6. **Stock alerts for the other two lanes** — *medium effort.* `api/_stock-alerts.js`
   watches `site_listings` + `japan_dealer_stock` only. Either extend it to
   `lhd_cars` and machinery, or do not offer "save this search" on those pages —
   today the LHD and machinery pages correctly offer neither, so nothing is
   broken; the opportunity is unexploited, not mis-sold.
7. ~~**Compare tray across all three lanes**~~ — *shipped 2026-12-13*, §8.14.
8. ~~**Say "inspection available" on the card**~~ — *shipped 2026-12-13*, §8.15.

### 4.3 Reach

9. **Per-country, per-model landing pages** — *high effort, highest ceiling.*
   `Toyota Harrier for sale in Kenya` is how these buyers search. Generate from
   the inventory: model × the top 8 markets, one indexable page each, with real
   stock, real port, real transit time. Gate it on having ≥3 cars in stock so it
   is never a thin page.
10. ~~**Ship Swahili, French and Portuguese before Russian**~~ — *shipped
    2026-12-14*, §8.18: all three carry every one of the 705 English keys, none
    blank, and all three are in the hreflang cluster.
11. ~~**Add the machinery freight enquiry to `llms.txt`**~~ — *shipped and now
    gated 2026-12-14*, §8.18: machines are "quoted on request per unit", with
    the reason, and `/japan-cars` is named as its own catalogue.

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
npm run test:pages          # 546 assertions, 63 routes incl. /left-hand-drive
npm run test:ui-audit       # 29 routes, 0 findings
npm run test:seo            # sitemap, llms, canonical, alternates
npm run test:bundle         # 151 assertions incl. every sitemap URL is a route
npm run test:ai-growth      # 292 assertions (agents, stock pools, lead matching)
npm run test:seo-automation # idea provenance incl. the LHD-market rule
npm run test:motion-audit   # 19 — offscreen cards, reduced-motion guards
npm run test:public-claims  # 43 — no duty rate, no landed total, llms, languages
npm run test:client         # 249 — the real app mounted, every card and page
npm run test:contrast test:image-fallback test:car-alt test:crm-theme
npm run build               # then read dist/ for the real bundle sizes
```

---

## 7. Addendum — the zoom-view regression and the machinery comparison

Two things came back from the owner after this round shipped.

### 7.1 The full-screen viewer ran out of frame

> "the machinery and china cars zoom view is going out of frame, the china cars
> zoom view of car pics was good before."

Correct, and the history says why. The unified viewer sized the photograph with
`max-height: 100%` inside a fractional grid track. A percentage `max-height` on
a replaced element only resolves against a definite box; in the browser it fell
back to the intrinsic aspect ratio — at 1128 px wide a 4:3 photograph wanted
775 px of height in a 725 px track, so it ran ~50 px past its frame and under
the filmstrip. Both lightboxes it replaced had avoided the problem by never
asking a percentage to resolve (China cars: `max-height: 88vh`; machinery:
`aspect-ratio: 3/2` inside a `92vh` scroller). That is exactly what "it was good
before" noticed.

The frame now owns the box and the photograph is `position: absolute; inset: 0;
width: 100%; height: 100%; object-fit: contain` inside it, so the image's own
size can no longer influence layout at all. Also fixed while in there: a
horizontal swipe that starts on the filmstrip now scrolls the filmstrip instead
of changing the photograph (on a phone the ninth thumbnail was unreachable), and
the next/previous photographs are warmed so stepping through twelve machine
photos does not blank the stage each time.

`scripts/responsive-layout.test.mjs` pins all of it — including that the fragile
percentage returns to no rule.

### 7.2 Machinery had no comparison — now it has the reference one

From §4.2 item 7 ("compare tray across all three lanes"), and the only
catalogue missing it: Japan cars had chip + tray + table, China cars had an
inline table, machinery had nothing. A buyer choosing between three 20-tonne
excavators had to hold the numbers in their head.

Machinery now uses the inventory's own components — same chip on the card, same
sticky tray, same table — with machinery rows: indicative FOB, model year, usage
(hours or km, and "hours on request" where the meter is unstated), type, make,
location, reference, then the union of the selected units' specifications with
an em dash where a unit does not state one. The quotation button files one
enquiry naming every selected machine. A note under the table says freight and
CIF are quoted per unit rather than guessed.

Two defects fixed in the shared pattern along the way:

- `.cmp-backdrop` was `z-index: 60`, **under the fixed site header** (`z-index:
  80`), so the comparison opened behind the navigation — on the inventory page
  too. Now 220: above the header, below the enquiry dialog (250) and the photo
  viewer.
- The inventory's comparison is click-only. Machinery's is a real dialog:
  Escape closes it, the page behind cannot scroll, focus lands on Close and
  returns where it came from.

`scripts/client-mount.test.jsx` walks the whole flow — two chips, the tray
count, the table headings and rows, the quotation request carrying both
references — and `scripts/overlay-portal.test.mjs` keeps the modal portalled to
`<body>` so content-visibility cannot trap it inside the page.

### 7.3 Still deliberately not done (machines)

**Stock alerts for machinery.** `api/_stock-alerts.js` reads `site_listings` and
`japan_dealer_stock` only, and `SaveSearchBar` lives on the inventory page with
the customer session. Wiring machinery alerts properly means three things at
once: a machine→search-row mapping the shared matcher can read, an e-mail that
links `/machinery/<type>/<ref>` instead of `/inventory/<ref>`, and threading the
signed-in session into the machinery page. Doing two of the three produces a
promise that silently never fires, which is worse than the honest "tell us the
model" path the page already offers. It is the next piece of machinery work.

---

## 8. Addendum 2 — the zoom, corrected properly; machinery gallery and alerts

Third report from the owner:

> "check the first 2 pictures they are correct way for the pictures and extra
> pictures to be seen and arranged, machinery doesnt have that as you see in 3rd
> pic. also the china cars zoom pic area still not fixed … and proceed with the
> remaining work and for the email use the already attached email on web for
> machinery as well."

### 8.1 The viewer — two wrong answers before the right one

| version | sizing | what it did |
|---|---|---|
| v1 | `max-height: 100%` in a fractional grid track | resolved to the intrinsic ratio: a 4:3 photo ran ~50 px past its frame, under the filmstrip |
| v2 | `position: absolute; inset: 0; object-fit: contain` | never overflowed — but painted a fixed 16:10 plate and letterboxed everything else. On the **China cars** catalogue, whose photographs are portrait, that is a tall narrow picture floating in a wide dark rectangle. Which is exactly what "the zoom pic area is still not fixed" described. |
| v3 | auto-sized, capped `calc(100dvh - var(--pv-chrome))` | the photograph is the plate again — as it was in the two lightboxes this replaced (China cars `88vh`, machinery `3:2` in a `92vh` scroller), but with the chrome budget declared in one variable per breakpoint |

`--pv-chrome` is 176 px on a desktop (bar 40 + gaps 20 + filmstrip 60 + stage
padding 40, plus 12 spare) and 148 px on a phone. Checked against every viewport
shape that matters: 1568×885 → photo cap 709 in a 725 frame; 1280×700 → 524 in
540; 1600×600 → 424 in 440; 390×844 → 696 in 716; 844×390 → 242 in 262. The
frame keeps `overflow:hidden` purely as a safety net, and the test asserts no
percentage max-height comes back.

### 8.2 Machinery's gallery now *is* the car gallery

The machine page had a bare photograph above a wrapping grid of fifteen 84 px
thumbnails — no arrows, no counter, no Enlarge. It now renders the same three
rows with the same class names as the Japan and China car pages
(`.detail-gallery` → `.detail-main-image`, `.detail-gallery-toolbar` with
back / n of m / forward + Enlarge, `.detail-thumbs` which becomes a snap
filmstrip past five photographs), so the arrangement and styling are the car
pages' own rather than a second implementation. The 3D-walkaround slot on a car
page is, on a machine, "Request walkaround video" — the one piece of evidence a
machinery buyer actually asks for, filed as a machinery enquiry.

Also fixed in the same pass: the machine page printed **"China, China"** in both
the meta chips and the spec table (location and origin concatenated
unconditionally). It uses the shared `machineLoc()`, which knows when the two are
the same place.

### 8.3 Machinery stock alerts — the last "deliberately not done" item

The sweep was car-only: `site_listings` + `japan_dealer_stock`, matched through
the car criteria language, mailing `/inventory/<ref>`. A machinery search would
have matched nothing, silently, forever.

- **One matcher, two lanes.** `src/machinery-search.js` hands a machine to
  `src/saved-search.js` in the car row shape (brand → make, type → body), so
  "Excavators · Sany · under $80k · 2018+" means one thing in the browser and in
  the sweep. The lane marker travels inside the criteria JSONB — no migration,
  and an older database keeps treating every search as a car search.
- **`normalizeCriteria` drops unknown keys**, so `api/my-account.js` re-attaches
  the marker on save; without that the alert would quietly become a car search.
  The seed (`seen_refs`) is drawn from the same catalogue, so saving does not
  immediately alert about stock already on the desk.
- **The digest speaks machinery**: "New machine we can quote: Sany SY215C",
  hours not kilometres, and the link is `/machinery/<type>/<REF>`.
- **The desk gets a copy** — at the addresses the site *already* publishes for
  machinery enquiries (`settings.enquiry_inbox` + `settings.contact_email`, via
  the same `leadRecipients()` the enquiry form uses), prefixed
  "Machinery desk · " so it filters in that inbox. No new mailbox was invented
  for alerts.
- **A sold or unpublished machine is never alerted**, and an unreadable
  `machinery` table **throws** rather than looking like "no stock" — a silent
  lane is worse than a visible failure.

`scripts/machinery-alerts.test.mjs` (30 assertions) covers the mapping, the
criteria, the digest, the desk copy, the lane separation and the save route;
`pages-render` and `client-mount` cover the bar on the catalogue and its
"Or message us" machinery path.

### 8.4 China cars — the inventory's stage, and the inventory's rules

> "the slides of cars in china cars header are not as smooth as in inventory,
> also it needs the same rules as of all inventory to show newly listed cars
> first and also the pages once there are many cars so also the option of number
> of cars per page"

Two different complaints, one cause each.

**Smoothness.** The two stages looked alike but did not animate alike. The
inventory slide (`.hero-slide`) is promoted (`will-change: transform, opacity`),
transitions only transform and opacity, and keeps its photograph still. The China
slide transitioned `border-color` as well — a paint on a 430 px card carrying a
70 px shadow, every frame — varied its box-shadow on activation, kept no
compositor layer at all, ran a seven-second Ken Burns zoom on three mounted
photographs, and loaded only the first photograph eagerly, so a neighbour could
arrive as an empty card mid-transition. All five are fixed: one static shadow
with the active ring on a pseudo-element that fades in, `will-change` while a
slide can move (and off when it cannot), eager neighbours, no zoom, and the
stage is now draggable and keyboard-driven like the inventory's.

**Catalogue rules.** Sorting was price-ascending by default, there was no pager,
and the grid printed every car it had. Now:

- **Newest listed first** is the default and it is the inventory's own
  `compareNewestListed` — a listing *date*, never a model year and never a
  reference number. The payload gained `listed_at` (the row's `created_at`,
  ISO, no source metadata) because a date order is impossible without a date.
- The sort list is the inventory's: newest/oldest listed, price both ways,
  mileage both ways, model year both ways.
- **Pagination** with a **25 / 50 / 100 per page** chooser that is remembered in
  `localStorage` (`ar7-lhd-pp`), a page counter beside the result count, and a
  return to page one whenever a filter or the sort changes — the inventory's
  behaviour exactly. The pager itself moved to `src/pager.jsx` so both lanes
  share one implementation rather than growing a second.
- The header stage leads with the same cars in the same order, whatever the
  grid below is filtered to.

`scripts/lhd-catalogue.test.jsx` (34 assertions) mounts the page with thirty
cars whose newest listing is deliberately the *oldest* model year and the
*cheapest* price, so no other order can pass for "newest listed", then walks the
pages, the chooser, the sort list, the remembered choice, and the header's
order — plus CSS assertions on the compositing contract.

### 8.5 Machinery gets the pager too

The per-page chooser and pager are not China-cars-specific: the machinery
catalogue printed every matching machine as well, and the machinery desk is the
lane most likely to grow. It now shares the same `src/pager.jsx` (25 / 50 / 100,
remembered per catalogue as `ar7-mch-pp`, back to page one on any filter or sort
change) with its own control styling in the toolbar.

`scripts/pager.test.mjs` (20 assertions) covers the edges that make a pager look
broken: an empty catalogue is one page and not zero, a page number past the end
clamps, a filter that empties the shelf does not strand the visitor on page four,
and a browser that refuses `localStorage` still works.

### 8.6 The sitemap, the catalogue and `llms.txt` now have to agree

The bug in §1.1 was not a rendering fault: the China cars catalogue existed and
nothing that advertises pages had been told about it. Three files advertise this
site — `public/sitemap.xml` (crawlers), `public/llms.txt` (answer engines) and
`src/routing.js` (what the app can render) — and nothing asserted they agreed.
`scripts/sitemap-parity.test.mjs` (35 assertions) does, in both directions:

- every URL in the sitemap resolves to a real route (a sitemap advertising a
  dead path is worse than none), is canonical `https://`, never `www.`, carries
  no query string or fragment, and is listed once;
- **every public catalogue is in both files** — the three lanes plus all four
  machinery type pages;
- every non-private page the router knows is advertised; every staff or noindex
  route is in neither file;
- every destination page and every article is advertised;
- everything `llms.txt` names as a catalogue is also in the sitemap.

It found a live instance of its own bug class on the first run: **`/japan-cars`
was in the sitemap and in neither `llms.txt` list** — the file still described
"fresh Japan dealer arrivals" as a filter inside `/inventory`, which is what the
page was before it became a catalogue of its own. `llms.txt` now names the page,
explains that a Japan car's detail URL is still `/inventory/<ref>`, and carries a
Japan-cars lane section the way China cars and machinery do.

`scripts/catalogue-parity.test.mjs` grew from 67 to **122** assertions on the
same principle, one lane over: the three detail pages must share one gallery
grammar (`.detail-gallery`, toolbar, `n / m`, arrows, Enlarge, one strip — with
the car lanes' 3D walkaround and machinery's walkaround *video* in that slot),
one ordering rule (newest listed via the shared `compareNewestListed`), one
per-page mechanism (the shared `pager.jsx`, no copies) and one way to be watched
(the shared alert bar). Writing it caught a real inconsistency: the inventory
page still did its own page arithmetic, so it now calls `pageSlice()` like the
other two.

### 8.7 Measured: the first-paint stylesheet

§4.1 listed "CSS split by route" as open on the strength of a 137 kB figure.
Measured on the built output, that number is the *uncompressed* size of the one
stylesheet `index.html` loads, and the split has already happened where it
matters — Vite emits a CSS file per lazy route:

| asset | raw | gzip |
|---|---|---|
| `index-*.css` (first paint: shell, hero, cards) | 140 kB | **28.6 kB** |
| `crm-*.css` (loaded only inside the CRM) | 211 kB | 32.7 kB |
| `inner-page-*.css` | — | 6.9 kB |
| `machinery-*.css` | — | 5.6 kB |
| `lhd-*.css` | — | 4.8 kB |

So a visitor's first paint carries 28.6 kB of CSS, and the heaviest file in the
project never reaches them. No further work is needed here; the open item is
closed by measurement rather than by code.

### 8.9 China cars gets stock alerts — all three lanes now

The last lane without them. A China-cars buyer could set filters, find nothing,
and had no way to be told when something matched; a search saved anyway would
have been matched against `site_listings` (Japan) and mailed an
`/inventory/<ref>` link — a different catalogue's car at a different catalogue's
address.

- `src/lhd-search.js` hands a China car to the **same** shared matcher
  (`brand → make`, body, fuel, price band, year) and gives it the China
  catalogue's own address, `/left-hand-drive?ref=<REF>`.
- `api/_stock-alerts.js` gains `loadPublicLhdCars` (through the same
  `readLhdRows` + `lhdPublicList` the public page uses, so an alert is only ever
  about a car the catalogue is actually serving), a `laneOf()` router that
  defaults unmarked rows to the Japan lane, and a third digest voice: *"New
  China car, FOB: 2024 Chery Tiggo 9"*, kilometres, FOB stated, **no** "landed
  in Japan".
- The desk gets a copy labelled `China cars desk · `, at the addresses the site
  already publishes — same rule as machinery, no new mailbox.
- Each catalogue is read only when a search of its lane exists, so the sweep
  never depends on a table nobody uses, and an unreadable `lhd_cars` throws
  rather than looking like "no stock".
- `api/my-account.js` keeps whichever lane marker was sent (`normalizeCriteria`
  drops unknown keys, so it is re-attached) and seeds `seen_refs` from that
  lane's catalogue only.

`scripts/lhd-alerts.test.mjs` — **40 assertions**, three lanes end to end. Writing
it caught a real bug in the new code: `Number(null)` is `0`, so a search saved
without a budget band was given `price_max: 0` — a criterion that matches
nothing, silently, forever. `null` now stays `null`, and a genuine `$0` floor is
still kept.

### 8.10 The China scraper stopped calling clean cars watermarked

Owner report, with a screenshot of the Chinese cars desk showing *"0 cars ready"*
under the bymotorcar source: **"on this web all cars are without watermark yet the
china car scrapper is assuming them as water marked — although it has previously
imported cars nicely by removing web logo pic and some extra pics."**

The rule was right; the *report* was not — and behind the one wrong sentence
there were three separate faults:

1. **A gallery rendered by script looked like a gallery full of watermarks.**
   `parseLhdProduct()` read `<img>` tags only. A theme that lazy-loads its gallery
   leaves those as placeholders and puts the real uploads in JSON-LD or in
   WooCommerce's `data-product_gallery`. The car then had *no photograph at all*,
   and "no photographs" was reported as "watermarked". `lhdDeclaredPhotos()` now
   reads the page's own statement of its gallery first, and a `data:` placeholder
   is refused as the placeholder it is rather than imported as a one-pixel gif.
2. **A thin gallery was refused, in the watermark rule's own words.**
   `filterAndSortLhd()` dropped a car with fewer than *n* clean photos with
   "watermark-free listings need 3+", and `validateLhdRow()` refused it again at
   import. That is not the owner's rule: a **marked** photograph must not be
   published, and it is not — it is dropped, per photograph, keeping the car.
   A car now needs one publishable photograph; a thin gallery is flagged
   `photoShort` and stated plainly ("only 1 publishable photograph — the desk
   prefers 3"), and the operator decides.
3. **"Nothing came back" asserted a cause.** The closing warning said the source
   was Made-in-China and its photographs watermarked *whatever* had happened —
   including the most common empty run of all, every car already on the desk. It
   is now built from the skip ledger: *"Nothing came back for this run: 16
   listings skipped — 16 × already in the desk. Tick 'Refresh cars already in the
   desk' to re-read them."*

Every refusal also carries its own reason now (`photos_dropped`: `logo-shape`,
`placeholder`, `marketplace`, `watermark-uri`), so the preview card says *"2
pictures left out — the site logo or a banner, not a car photo; an inline
placeholder, not a photograph"* instead of stamping the car. And one genuine
false positive fell out of the investigation: a slug containing **`brand-new`**
tripped the branding rule, so a perfectly good photograph of the car was dropped
as the site's brand plate. `brand-new` and `brandnew` no longer match.

### 8.11 One preview pattern, three desks

Two gaps, both owner-reported in the same message:

- **Search by name, China cars.** *"like the japan car scraper this china car
  scraper should have option to search and scrap cars via mentioning the car's
  name."* The desk now has **Find a car by name**: it crawls the source's own
  product search (`/?s=…&post_type=product`) instead of the whole catalogue, keeps
  only the cards that actually mention the name — a search page also carries
  "related" products — and names the car in the preview header (`Preview — 1 car
  ready for "Chery Tiggo 9"`).
- **Per-photograph ticks and a cancel, everywhere.** The China and Japan desks
  already showed every photograph with a tick each; the machinery preview showed
  the *first* one, so a supplier's junk second picture could only be removed after
  being imported. Machinery candidates now carry the same strip (tick to drop,
  `N of M photographs will be imported`), the confirm sends exactly what was
  ticked, and all three desks offer the same escape hatch — **Cancel preview** —
  which writes nothing and says so.

`scripts/lhd-desk-search.test.jsx` (28 assertions) drives the real desk in jsdom
for the name search, the honest photo reasons, the thin gallery and the cancel;
`scripts/machinery-photos.test.jsx` (21) does the same for the machinery strip and
its cancel; `scripts/lhd-source.test.mjs` grows to **282** for the gallery
discovery, the reason codes, the thin gallery, the name search and the skip
ledger.

### 8.13 Model × market landing pages (§4.3 item 9) — shipped 2026-12-13

`/cars/<make>/<model>/<country>`, e.g. https://ar7traders.com/cars/toyota/harrier/kenya
— the query these buyers actually type.

- **One definition, one gate.** `src/model-markets.js` owns the page: the market
  comes from `src/destinations.js` (real port, real transit window), the stock is
  the model's sellable cars (exact name or `-` prefix, so `Harrier` covers
  `Harrier Premium`), and `MODEL_MARKET_MIN_CARS = 3` is the audit's own gate.
- **The gate holds everywhere it is enforced.** Over it: the page is indexable,
  self-canonical, has the market H1 and title, and is listed in the sitemap and
  in `llms.txt`. Under it: the URL still answers (a bookmark must not dead-end)
  but it wears the model page's heading, title and canonical and is `noindex`,
  and it is never advertised in the sitemap — so a two-car page cannot compete
  with the model page that lists those two cars.
- **No orphan pages.** The model page offers "Ship this model to" links for every
  market it qualifies in, and each market page links to its siblings, to the
  destination guide and back to the model page.
- **The claims stay honest.** Port and transit are the destination module's real
  values; transit is labelled an estimate; prices stay FOB with freight and
  insurance quoted in writing; no duty or tax rate is ever stated, and a page
  never prints "0 cars in stock" — it says we are sourcing the model.
- **Tests.** `scripts/model-markets.test.mjs` (75: gate, prefix match, cap, copy,
  sitemap, crawler head, SEO head) and `scripts/model-market-page.test.jsx` (20:
  the rendered page — H1, port, transit estimate, sibling links, the sourcing
  state and the model page's inbound market links).

### 8.14 One compare tray for all three catalogues (§4.2 item 7) — shipped 2026-12-13

The inventory and the machinery catalogue each had a floating tray plus a
side-by-side modal. The China cars catalogue had neither: it rendered a table
inside the page, three cars wide, with no close and no way to reach the cars it
listed except the names. The owner's standing rule is that the page he already
likes is the standard, so the tray and the modal are now written once, in
`src/compare-tray.jsx`, and used by all three lanes.

- **One cap.** `COMPARE_MAX = 4` — the audit's own number — and one function,
  `toggleCompare(list, ref, max)`, which returns `{ list, rejected }`. A fifth
  pick is *refused and said so*: at four, the tray shows "Four is the most you
  can compare", so the next chip is explained rather than feeling broken. No
  lane slices its own list to a private cap any more (inventory said three).
- **The China cars lane** gets the inventory's floating tray (thumbnails, count,
  Compare, clear) and its modal (a column per car, the specs side by side, a
  Remove per car, Escape to close, a quotation CTA that passes the refs being
  compared). Its FOB-price, mileage, transmission and steering rows are its own;
  the frame is shared.
- **A close is not a clear.** Escape or the X closes the modal and keeps the
  tray; only Clear empties it. That is the rule the other two lanes already had.
- **Tests.** `scripts/car-compare.test.jsx` (51) mounts the real China cars page
  with five cars, clicks the real chips, and asserts the cap, the refusal note,
  the four-column modal, Remove, Escape, the CTA payload and the clear — plus,
  at source level, that all three lanes take the rule from the one module.

### 8.15 "Inspection available" on the card (§4.2 item 8) — shipped 2026-12-13

The pre-purchase inspection was only mentioned *inside* the enquiry flow — after
the buyer had already chosen a car out of a grid. It is now on the card itself,
on all three catalogues.

- One component, one sentence: `src/inspection-badge.jsx` holds
  "Inspection available" and, in full for the tooltip and the screen reader,
  "Third-party inspection available before payment, on request". The three lanes
  cannot drift into three different promises.
- It adds **no new claim**: the same sentence already appears on the car page
  ("Third-party inspection available before payment") and in the buyer guide,
  and CLAIMS-POLICY.md already allows the service. The badge carries no figure,
  percentage, count or rating — nothing §2 forbids — and never implies AR7
  itself inspected the unit.
- Placement follows each catalogue's own card: the inventory and Japan cards put
  it at the end of the price row, the China cars card beside the body chip, the
  machinery card in its ledger. Same words, same weight, no new layout.
- **Tests.** `scripts/inspection-badge.test.jsx` (19) covers the component, the
  China cars card and the one-sentence rule; `scripts/client-mount.test.jsx`
  asserts it on every rendered inventory card and every machinery card, where
  the real app is already mounted.

### 8.16 Offscreen cards skip paint; motion is guarded (§4.1 items 2 and 3) — shipped 2026-12-13

Both are the kind of thing that silently rots, so both are now written down as
rules with a test that fails when a new grid or a new spinner ignores them.

- **The grids skip what is offscreen.** `src/performance.css` already skipped
  below-fold *sections*; it now also skips individual catalogue cards —
  `.car-grid > .car-card` and `.mch-grid > .mch-card`, with
  `contain-intrinsic-size: auto <h>` (grid, list and mobile heights). The
  `auto` keyword means the browser remembers each card's real height after its
  first render, so the scrollbar and the grid rows do not move and CLS stays at
  zero. The hero is untouched: it is the LCP.
- **Every animated stylesheet now guards reduced motion.** Nine sheets had
  `animation:` declarations and no `prefers-reduced-motion` block at all —
  including the home "motion showcase", which ran four infinite marquees at a
  visitor who had asked the operating system for less motion. Entrances (the
  currency menus, the search overlay, the quote panels) are now placed rather
  than animated; spinners (CRM sync, SEO desk, the sample portal) slow to 3 s
  instead of freezing, because a frozen spinner reads as a hung desk.
- **The audit is a test.** `scripts/motion-audit.test.mjs` (19) fails when a
  stylesheet animates without a guard, when the guard is hollow (a block that
  only neutralises `transition`), when a guard sits *before* the rule it is
  meant to override — the cascade would ignore it — or when a reduced-motion
  block hides copy instead of decoration. Its checks were verified by planting
  each fault and watching them fail.

### 8.17 Two faults the owner photographed (2026-12-14)

Both were reported with a screenshot and one sentence each. Both had a cause
that no amount of style-tweaking would have found.

**The machine page's photograph was tile one of three.** The Sinotruk HOWO page
showed its main photo about 235 px wide in the top-left of a full-width, empty
near-white panel, with "Enlarge" stranded at the far right and the thumbnail
filmstrip running past the gallery column. Nothing was wrong with machinery.css:
`pages.css` still carries `.detail-gallery>div{display:grid;
grid-template-columns:repeat(3,1fr)}` and `.detail-gallery>div img{height:100px}`
— the rule written when every div inside a gallery *was* a 3-up tile — and the
machine plate (`.detail-main-image`, a div inside `.detail-gallery`) matched it.
The car pages never showed the bug because `inner-page.css` resets
`.detail-main-image` with `display:block!important` and an `aspect-ratio`; the
machinery page does not load that sheet. Three scoped rules in `machinery.css`
now claim the plate back (`display:block`, full width, no tile columns) and give
the photograph its 3:2 frame and 20 px radius; the gallery is `min-width:0` with
a `minmax(0,1fr)` track so a 12-up filmstrip scrolls inside its column instead
of overflowing the page. **Tests.** `scripts/machinery-detail-layout.test.mjs`
(22) parses the four sheets the page really loads, matches selectors right to
left against the page's element chain with child/descendant semantics, and
resolves `!important`, specificity and source order the way the browser does —
so it asserts *which rule wins*, not that a line of text exists. With the
override deleted it fails four checks and names the culprit
(`grid, pages.css .detail-gallery>div`).

**The China scraper could not find more cars because the source does not page.**
The desk read "16 listings skipped — 16× already in the desk" every run. The
owner's guess was right: bymotorcar's LHD catalogue is one script-driven page —
"Showing 287 Vehicles" and a "Load More Vehicles" button — and
`/product-tag/lhd-left-hand-drive/page/2/` answers with the same first sixteen
cars. The crawl asked for page 2, got page 1, deduped it, and stopped. Two
changes in `api/_lhd-scraper.js`: a page that adds no car the run has not already
seen is a **stall** (the walk stops instead of pretending), and when a run still
has fewer new cars than it was asked for it reads the source's WordPress
**product sitemap** (`lhdSitemapCandidates`, `parseLhdSitemap` in
`src/lhd-source.js`, covering both `product-sitemap.xml` and the core
`wp-sitemap.xml` index → `wp-sitemap-posts-product-1.xml`) and treats those
addresses as candidates. Price, gallery and specs still come from each product
page, so the watermark rule, the ceiling, "already in the desk" and the tick
boxes are untouched, and the desk gets a plain sentence saying why the crawl went
to the sitemap. **Tests.** `scripts/lhd-pagination.test.mjs` (37) replays the
owner's exact run against fixtures shaped like the real markup: sixteen known
cars, page 2 identical, a six-address sitemap — the fixed crawl returns five new
cars with clean galleries, drops the marked car, never claims the run came back
empty; and it does not touch the sitemap when the pages genuinely advance, when
robots.txt disallows it, or during a name search. Against the previous scraper
the same test fails eleven checks, the first being "the run imports five new cars
instead of none (got 0)".

### 8.18 The list is closed — and the claims gate that keeps it closed (2026-12-14)

Three lines were left open. Two of them were already built and simply never
verified; the third cannot be built as written, and the reason is the policy, not
the effort.

**§4.3 item 10 — Swahili, French and Portuguese.** All three have full
dictionaries: 705 keys each, exactly the English set, none blank, all three
advertised in the language switcher and published in the hreflang cluster (which
is generated from `LANGUAGES`, so every language the switcher offers is also an
indexable `?lang=` page). The `test:i18n-switch` ratchet already enforces key
parity, so the item's real deliverable was proof, not copy.

**§4.3 item 11 — the machinery freight answer in `llms.txt`.** Present and
correct: machines are "sourced to order", freight and CIF "are quoted on request
per unit rather than printed as an estimate" — with the reason (a machine's
freight depends on its dimensions and the sailing). `/japan-cars` is named as its
own catalogue with its own detail-page rule. It was simply not asserted anywhere,
so a future edit could have dropped it in silence.

**§4.2 item 5 — the landed-cost line.** The site already does this, twice, in the
only shape the claims policy permits: the inventory card shows a **CIF** figure
with an ETA and the words "excl. import duty", and the China car page shows a
**C&F band** under a heading that literally says "planning band — confirmed in
writing", with "Duty and destination charges are set by your customs authority
and are not included" beneath the total. The BE FORWARD pattern as originally
recommended — `≈ $X to Mombasa, all-in` — is refused: an all-in figure is duty
and tax arithmetic, and `CLAIMS-POLICY.md` (and `src/destinations.js`, for every
market) says who assesses duty, never a rate. Machinery goes further: no
estimate at all, because a machine has no printable CIF.

**The gate.** `scripts/public-claims.test.mjs` (43) is what stops all of this
rotting:
- it scans 160 public files (every `src/*.js(x)`, every `src/i18n-dicts/*.js`,
  every `public/*.txt|html|json|xml`) for a quoted duty/tax rate or a landed
  total, by shape rather than by word — "import duty is assessed by your customs
  authority" passes, "import duty 35%" and "≈ $14,200 landed in Mombasa" fail;
- it asserts the card estimate says **CIF**, wears an `≈`, carries the ETA, and
  says "excl. import duty", and that the China panel's total is **C&F** with the
  exclusion sentence under it;
- it asserts `llms.txt` keeps the per-unit freight answer and names
  `/japan-cars`, and that the machinery section prints no figure or percentage;
- it checks the three buyer-market languages have all 705 keys, none blank.
Planted faults were verified: adding `≈ $14,200 landed in Mombasa · import duty
35%` to a card, deleting the duty-exclusion sentence, and rewriting the llms.txt
freight line each fail it.

### 8.19 The China desk's four faults — and the round trip behind them (2026-12-14)

The owner sent two more screenshots and five sentences. Four of the faults were
real, one was a perception with a real cause underneath it, and not one of them
was where the page's styling suggested.

**The scraper was still importing other cars' photographs.** The desk showed a
BYD Seal with twelve ticked pictures: the Seal, the site's crest, a header
carousel car, and three unrelated cars from the "you may also like" rail. The
watermark rule was innocent — nothing was marked. The fault was *scope*:
`pickLhdGallery()` kept only uploads whose filename starts with the product slug
and, when that scope came back empty (a product whose uploads are named after
something else), fell back to **every image on the page**. `og:image` narrowed
that further to itself, which is why some cars came back with one photo and
others with the whole page. Three changes in `src/lhd-source.js`, each provable
from the HTML as served: `lhdGalleryRegion()` returns the product's gallery block
(`.woocommerce-product-gallery`, `product-gallery`, `product-images`,
`product-slider`) by balanced-tag walking, and the `<img>`/anchor sweep reads only
that block; `stripRelatedBlocks()` cuts related/upsell/recommend rails out of the
whole-page fallback; and `pickLhdGallery(urls, {slug, declared})` now trusts the
page's declared gallery (JSON-LD / `data-product_gallery`) first, then the
slug-scoped uploads, and only then the whole clean set — the featured image is a
photograph, not a declaration, so it no longer narrows anything. The desk's own
preview card had a matching bug: it read `car.image` (the *listing* thumbnail the
watermark rule may drop) and printed "no photo" above a gallery of twelve; it now
falls back to the gallery cover (`previewPhoto`). **Tests.**
`scripts/lhd-source.test.mjs` (+20, 302) parses a page shaped like the live one —
gallery block, crest, header carousel, three related cars, footer logo — and
asserts the gallery is the Seal's own photographs and nothing else, that the
related rail is cut from the whole-page fallback, and that a page with no wrapper
and no declaration still never picks up an upsell. `scripts/lhd-desk-search.test.jsx`
(+4, 32) mounts the desk and asserts a preview with a refused listing photo still
shows its car.

**The gold line under the slide.** `.lhd-stage-progress` (`src/lhd.jsx`,
`src/lhd.css`) was a 600 px bar with a 5.2 s `scaleX` animation, exactly as long
as the slide interval — a timer, drawn under the caption. Deleted, with its
keyframe and its reduced-motion rule.

**The stage moved like it was heavier than inventory's.** Same reason it looked
it: three things no other stage does. The parent carried `perspective: 1100px`
(a 3D rendering context over translate/scale only), the arrows and the counter
sat on top of the moving photographs with `backdrop-filter: blur(8px)` — a blur
re-computed by the main thread every frame — and the active slide switched
`border-color`, a paint on a 430 px card with a 70 px shadow. All three are gone;
the ring is the `::before` opacity it already had. The autoplay also stopped
using a bare `setInterval`: it is `observeVisibleCarousel` now, the same helper
the home rail uses, so six slides no longer re-render every 5.2 s while the buyer
is scrolling the catalogue below. The slides are real `<a>` elements too (see
below), which is what `.hero-slide` has always been.

**Ctrl/Cmd-click did not open a new tab.** `LhdCard` was an anchor with the right
`href` and an unconditional `preventDefault()`, and the hero's slides were
`<button>`s with no href at all. Every modifier-click was swallowed and stayed in
the same tab. Both are links to `/left-hand-drive?ref=…` now, and the click
handler returns to the browser for any modified click (`modifiedClick`, the same
contract as `linkClick` in `routing.js`).

**"From a china car page, Inventory, then China cars, and it does not come
back."** The open car lived in `?ref=` outside the route: `parseRoute` ignored it,
so the shell did not know a car was open, `writeLocation` carried the parameter
along (it also leaked onto `/inventory`) and its early return on an identical URL
meant the header link could not move the page. `lhdRef` is route state now —
parsed in `parseRoute`, written by `writeLocation` (set when named, removed when
the catalogue is asked for, preserved when the caller does not care, which is how
boot and popstate keep a reload on its car), held by the shell and handed to
`LhdPage` as `initialRef`, which follows it. `pushRef`/`refFromLocation` are gone.
**Tests.** `scripts/lhd-navigation.test.jsx` (40, in the `test` chain as
`test:lhd-nav`) mounts the real app in jsdom and walks the owner's exact route:
deep link, header link clears the car, card click sets `?ref=`, Inventory (no
`ref` in the URL), China cars lands on the catalogue, Back closes the car, a
reload of the shared URL reopens it — plus Ctrl, Cmd and middle-click on the card
and on the hero slide leaving `defaultPrevented` false while a plain click is
handled in-app. `scripts/lhd-detail-click.test.jsx` now asserts the page hands
`{lhdRef}` to the shell instead of patching the URL itself.

### 8.12 Still on the list

- ~~**Per-country, per-model landing pages** (§4.3 item 9)~~ — shipped
  2026-12-13, see §8.13.
- ~~**Swahili, French and Portuguese before Russian** (§4.3 item 10)~~ — shipped
  and verified 2026-12-14, see §8.18.
- ~~**Machinery freight enquiry in `llms.txt`** (§4.3 item 11)~~ — shipped and
  gated 2026-12-14, see §8.18.
- ~~**Landed-cost line per card** (§4.2 item 5)~~ — shipped as a CIF / C&F
  estimate, not a duty-inclusive total, 2026-12-14, see §8.18.
- ~~**LHD (China cars) comparison tray**~~ — shipped 2026-12-13, see §8.14.
- ~~**Stock alerts for China cars**~~ — shipped, see §8.9.

### 8.20 Russian, the China page, and the head it was borrowing (2026-12-15)

The owner asked three things in one breath: *what gets more traffic and sales*,
*Russian too*, and *the translations still aren't right everywhere*. The answer
to the second was that Russian already shipped — `src/i18n-dicts/ru.js` has held
all 705 strings since 2026-12-14 — so the work was in the third, and in the
place where translation and traffic meet: the `<head>`.

**The China catalogue was publishing the home page's title.** `PAGE_SEO` in
`src/seo.js` had no `lhd` entry, so `applySeo()` fell through to
`PAGE_SEO.home`: `/left-hand-drive` declared *"Car Exporter from Japan & China |
Cars & Machinery | AR7 Traders"* — the same title as `/` — and its `?lang=`
variants said nothing about China in any language. A page cannot win a query it
does not name. It now has its own title and description (61 and 149 characters,
inside the results-page budget), hand-written in all 14 non-English dictionaries
in `src/seo-i18n.js`, plus `'japan-cars'`, which was in `PAGE_SEO` but missing
from every language map. Both also joined the OG map, so their share cards are
the inventory card instead of the home page's photograph.

**The China page itself was English-only.** `src/lhd.jsx` had zero `t()` calls —
the hero, the kicker, the lede, the filter toolbar, the sort list, the saved
toggle, the empty states and the card/detail action buttons were literal JSX
text, so a Russian buyer read a half-English catalogue. 35 new `lhd.*` keys now
carry the hero (kicker, headline halves, lede), the three stats, the toolbar
(search, body, budget, year, saved, clear-all), the results line with
`{shown}`/`{total}` interpolation, all eight sort options, the empty-state
headings, and `Make offer / Compare / Added / Enquire now / Enlarge / Back to
stock / China → your port`. Written by hand in all 14 dictionaries — 740 keys
each, 0 missing, 0 blank, 0 still identical to English, FOB intact. The sort
`<option value>` values are the keys the catalogue compares against, so they
stay English while only the label a buyer reads is translated.

**Two gates so this cannot quietly regress.** `scripts/i18n-switch.test.mjs`
pins the China page's hero, sort list, card actions and empty state to their
`t()` call sites, and adds a hard-coded-English **ratchet**: a per-file ceiling
(`src/lhd.jsx` 53, `src/crm-lhd.jsx` 46, `src/machinery.jsx` 83, `src/legal.jsx`
39, `src/inner-page.jsx` 85 — measured today). Lowering a number is always
allowed; raising one has to be a deliberate edit. `scripts/seo-render.test.mjs`
now requires `PAGE_SEO_I18N` to cover both catalogue landings in all 14
languages, asserts the LHD head is not the home head, and renders `?lang=ru` on
`/left-hand-drive` to prove the Russian title, description and canonical.

**One bug found on the way, by the audit itself.** Adding `PAGE_SEO.lhd` made
`scripts/seo-agent.mjs` report `93/100 FAIL lhd — https://ar7traders.com/lhd is
not listed in the sitemap`: the agent built its route list by concatenating
`'/' + page`, inventing an address the site does not serve. It now calls
`hrefFor()` from `src/sitemap-helpers.js`, the one place that mapping is
defined. The audit is back to 100/100 with 0 failures.

**Not done, and why.** The remaining hard-coded English on the China page is the
hero stage's empty state, the freight panel, the FAQ block and the compare
modal; `crm-lhd.jsx` is staff-only. They are recorded in the ratchet, not
forgotten. The China desk also still has no market guides, because
`src/destinations.js` describes Japan→RHD routes only and the freight baselines
cannot be invented — see `GROWTH-PLAN-2026-12.md` §1, which is the traffic
answer and starts with the six route numbers only the desk can supply.

**Tests.** `test:i18n-switch` 48/0 · `test:lhd-i18n` (new) mounts the real
provider and the real `LhdPage` at `/left-hand-drive?lang=ru` and reads the HTML
back — hero, toolbar and sort list in Russian, no English left behind: 9/0 ·
`test:seo-render` all pass (18 localized routes × 14 languages) ·
`test:seo-audit` all pass · `node scripts/seo-agent.mjs audit` 100/100, 0
failures · full `npm test` green.

### 8.21 Checking an outside SEO read against the served HTML (2026-12-15)

The owner forwarded a third-party SEO review. Two of its findings were
checkable against what the build actually emits, so both were checked rather
than believed — and one of them was half right in a way that mattered.

**"All indexed subpages share the exact same meta description."** False as
stated, true of two pages. The build prerenders 71 HTML files
(`scripts/prerender-guides.jsx`), and every one already carried its own title
and its own description — `/about` is *"About AR7 Traders | Japanese Vehicle
Exporters"*, `/auction` is *"Japan Car Auction Access | Bid With AR7 Traders"*,
each of the 27 market guides names its own market and port. What the review saw
was real for **`/left-hand-drive` and `/japan-cars`**: neither had a
prerendered file *or* an entry in `STATIC_PAGE_ROUTES`, so both fell through the
catch-all rewrite to `dist/index.html` — the home page's title, description and
preview text. Two of the richest pages on the site were publishing the home
page's head to every client that does not run the app.

Both are now prerendered like the other static routes
(`emitHeadOnly('/left-hand-drive', 'lhd')`, `emitHeadOnly('/japan-cars',
'japan-cars')`), with route-specific preview copy (stock basis, FOB price basis,
freight, and links into the two catalogues) and explicit rewrites in
`vercel.json` placed before the SPA catch-all. `vercel.json` is generated —
`node scripts/generate-image-hotfix.mjs` re-emits it, which is the only edit
path that keeps `test:image-paths` green.

**"Almost every indexed snippet shows 'This site needs JavaScript enabled'."**
True as a fact about the HTML, and worse than it sounds: `<noscript>` is not
hidden from crawlers, so all 18 prerendered routes shipped that sentence as
crawlable body text, right beside content a search engine could quote instead.
It is now **removed from every prerendered page** (`emitHeadOnly` strips it, the
same way `emit()` already did for guides and markets) because those pages carry
their own route copy in `#ar7-static-preview`. The SPA shell keeps its
`<noscript>` — `/`, vehicle and brand URLs served to non-bot clients still need
a real fallback for a person without JavaScript, and `contacts.test.mjs` pins
the email in it.

**The gate.** `scripts/indexing-followup.test.mjs` now walks every
`dist/**/index.html` and fails if any two pages share a title or a description,
or if any prerendered page repeats the home page's pair — and fails if any
prerendered page contains a `<noscript>`. Today: **71 pages, 71 distinct titles,
71 distinct descriptions.**

**What the review got right that is not code.** Brand-name collisions ("AR7
Group Limited", "AR Traders") and being outranked on broad regional queries by
established exporters are authority and naming problems, not markup problems.
The answer to both is the backlink list and the market-page build in
`GROWTH-PLAN-2026-12.md` §1, §4.2 — not another meta tag.

**Two limits stated honestly.** A `?lang=` variant's *first* HTML pass is still
the English head: static hosting cannot vary a file by query string without one
prerendered file per language per route (20 routes × 15 languages), and Google
renders the localized head that `applySeo()` sets. And vehicle/brand detail URLs
reach crawlers through the bot-UA rewrite in `vercel.json`, not through a
prerendered file, so a plain fetcher sees the shell for those — the head
endpoint exists precisely for the crawlers that matter.

### 8.22 The long tail speaks Russian too — dynamic heads (2026-12-16)

The static routes have carried a hand-written snippet per language since
2026-11-12, and 2026-12-15 added the two catalogue landings. Every **dynamic**
page still composed an English head in all fifteen languages: a car link
opened with `<title>2023 Toyota Harrier S — Japan export | AR7 Traders` for a
Russian buyer, and `?lang=ru` changed the canonical but not one word of the
snippet. Those are the pages that carry the long tail — 248 live vehicles,
88 make/model landings, up to 40 model×market pages — so this was the largest
remaining block of untranslated copy on the site and the one a searcher meets
first.

**What changed.** `src/seo-i18n.js` gains `DYN_SEO_I18N`: three wrapper
families per language (`veh` for one car, `land` for a make/model landing,
`market` for a model in a market) with `{name} {facts} {label} {make} {model}
{market}` placeholders. `src/seo.js` registers them through the same lazy
language chunk as the static snippets (`registerDynSeoI18n`, called beside
`registerSeoI18n` in `src/i18n.jsx`, then the existing `ar7:language` event
re-stamps the head), and `applySeo()` fills them for a car or a landing page
when the render is not English.

**What is translated, and what is not.** Only the wrapper. The make, the model
and the facts are never touched: `{facts}` is `vehicleFacts()` in
`src/vehicle-seo.js` — the same function the English snippet uses, so mileage,
fuel, transmission and price read identically in every language, and a Russian
`<title>` still names *2023 Toyota Harrier S*. FOB stays Latin everywhere.

A model×market title reads `{make} {model} · {market} | AR7 Traders` in every
language rather than inventing a preposition: the country names in
`src/destinations.js` are English, and "в Kenya" is not Russian. The localized
sentence lives in the description, where it can be written properly. Doing it
the other way would mean a second vocabulary of 27 country names × 14 languages
that could drift from the route facts — not worth it for a separator.

**Deliberately not done here.** Machinery detail pages and destination pages
still compose English heads (machine type names are English data values; the
market guides are being restructured for the China lane in
`GROWTH-PLAN-2026-12.md` §1, and translating them twice is waste). The crawler
head endpoint (`api/site-content?head=`, served to Googlebot for
`/inventory/<ref>`) also still renders English: whether Vercel forwards a
source `?lang=` into a rewrite whose destination already carries its own query
string is unverified, and shipping a guess would be worse than the honest
English. Google executes the app's own head on those URLs, which is what this
change fixes.

**Gates.** `scripts/seo-render.test.mjs` now requires all 14 languages to carry
all three wrapper families with their placeholders intact, renders a Russian
car page (title, facts in the description, `?lang=ru` canonical), a Russian
model×market page and a German brand landing, and pins the English car title
byte-for-byte so the default never drifts. The old assertion that dynamic
landings "stay English" was replaced — it described the behaviour this round
removes.

### 8.23 One photograph per China car, and four heads that named the wrong page (2026-12-18)

**The owner's report.** A screenshot of the China cars desk: every preview read
`1 of 1 photograph(s) kept` and explained itself as *"Only 1 publishable
photograph — the page shows one."* The page did not show one.

**Cause, reproduced before anything was changed.** In `pickLhdGallery()`
(`src/lhd-source.js`) the *declared* gallery did double duty as an order and as a
ceiling. Order of trust was: what the page declares its gallery to be → uploads
named after the product slug → (only if the page says nothing) everything clean.
bymotorcar's JSON-LD echoes the featured image, and that filename still starts
with the product slug, so the first set was non-empty — and the five real gallery
photographs beside it (`IMG_2041.jpg` and friends, no longer named after the
slug) were discarded. Nothing was *rejected*, so the desk honestly reported a
single-photo page that never existed. Reproduced against the real parser: five
gallery uploads + one slug-named declared image → **1 kept**, 0 rejected.

**Fix.** The declared set leads; it no longer caps. `pickLhdGallery()` takes
`gallerySweep`, which `parseLhdProduct()` sets when the sweep actually read the
page's own product-gallery block — where every image is this car's by
construction. The same page now yields 6. Where there is **no** wrapper the sweep
is the whole document (header carousel, brand plate, other cars), so the set is
still not widened — the 2026-12-13 "3-4 unnecessary images of other cars" fault
cannot come back. Tests: `scripts/lhd-source.test.mjs` pins all three behaviours
(six kept with a gallery block, one kept without, a genuinely single-photo page
still reported as one).

**A whole-site sweep, and what it found.** `scripts/route-sweep.test.jsx` — new,
wired as `test:route-sweep` — boots the real app in jsdom, crawls every internal
link from `/`, adds the deep routes nothing links to (all 27 destination guides,
brand/model/model×market landings, a vehicle, a machine, both catalogues, the
legal pages, the call room, an unknown path) and audits 173 routes for: the error
boundary, `console.error`, exactly one `<h1>`, an absolute canonical, a title, a
unique title among self-canonical pages, and one canonical per page. Four real
defects came out of it:

1. **One car, two URLs** — `/inventory/43` and `/inventory/<stock ref>` each
   canonicalised to *itself*, so a single vehicle was two indexable pages
   splitting its own ranking. The canonical is now the public reference
   (`carRef`), which is also what the sitemap and every internal link use.
2. **`/cars/aston-martin` served the whole inventory** under the inventory title
   and canonical. Two brand lists existed — routing knew 28 makes, the head knew
   20 — and Aston Martin (in stock, linked from its own car page) was in neither
   the head's list nor the name map. There is now one list,
   `knownBrand()` in `sitemap-helpers.js`, and `/cars/aston-martin` has its own
   head: *Used Aston Martin Cars for Export from Japan*.
3. **An invented URL rendered the home page**, with the home title, the home
   description, a self-canonical and no noindex: every mistyped address became
   another indexable copy of `/`. Unknown routes now carry
   *Page not found | AR7 Traders*, `noindex,nofollow`, and canonical `/`.
4. **`/call/<room>` borrowed the home page's title** — the tab open during a call
   read "Car Exporter from Japan & China…". It has its own title now (still
   noindex; `call` joined the SEO agent's staff-route list, so the audit judges
   it as private rather than as a page that forgot to be indexable).

**Not changed, on purpose.** Model pages for a single trim
(`/cars/toyota/alphard-2-5s-c-package`) still exist as their own URLs — rolling
trims up to the base model is a product decision about which pages we want to
rank, not a bug, and it belongs in the growth plan rather than a Friday fix. The
crawler head endpoint still serves English for `?lang=` variants (see §8.22).

> **Update 2026-12-18:** the owner asked for the trim roll-up after all — it is
> §8.24.

### 8.24 "1 vehicles", and thirty-five models that were really eight (2026-12-18)

Two follow-ups left open by §8.23, both first seen by the owner on the live site.

1. **"1 vehicles".** The Aston Martin page counted its one car in the plural.
   Four places in `src/inner-page.jsx` printed a number beside a fixed label —
   the results line, both section headings ("Showroom cars", "Japan cars") and
   the compare tray's heading. Each now picks `inv.vehicle` or `inv.vehicles`,
   two keys that already existed in all fourteen dictionaries, so nothing was
   retranslated and no page is left half-English by the fix.
   The same page also said **"1 of 35 vehicles match"**: the toolbar's facet
   count took its total from `cars.length` — the whole catalogue — instead of
   the stock the page is about, and it had no singular. It now reads "1 vehicle"
   when one matches, "N vehicles" when nothing is filtered, and
   "N of M vehicles match" only when the facets really have narrowed the page,
   with M counted inside the page's own make/model scope.
   Pinned in the route sweep: no rendered page may contain "1 vehicles" or
   "1 of N vehicles".

2. **Trim pages.** `topVehicleModels()` in `src/sitemap-helpers.js` returned each
   model string *and its first word*. Every trim therefore got a landing page of
   its own — `/cars/toyota/alphard-z`,
   `/cars/toyota/alphard-2-5s-c-package`,
   `/cars/toyota/harrier-z-leather-package` — and, where the first word was not a
   model at all, an invented one: "Land Cruiser Prado TX" produced
   `/cars/toyota/land`. Those links sat on every car page and on every make page,
   so the site was pointing search engines at thin pages that competed with one
   another and with the model page they belonged to.
   A model now rolls up into the family the stock itself shows: two models whose
   names open with the same word belong to one family, and a family's name is the
   longest run of words every member starts with — `Harrier` + `Harrier S` +
   `Harrier Z Leather Package` → `Harrier`; `Land Cruiser Prado TX` +
   `Land Cruiser 250 VX` → `Land Cruiser`. Nothing is invented: a car whose model
   has no sibling keeps its whole listed name, which is why a bare "Land" can no
   longer appear. Families are ranked by all of their cars, so a trim-heavy model
   is not pushed below a one-car model.
   In the sweep this is 27 model landings instead of 35, no page a hyphen
   extension of another, and no `/cars/toyota/land`. Pinned in
   `scripts/sitemap-vehicles.test.mjs` (six assertions) and in the sweep.

**Not changed, on purpose.** The old trim URLs still answer and still
self-canonicalise — a redirect map built from trim names that no longer exist
would be guesswork — but nothing links them any more, so they leave the crawl as
the new internal linking is picked up. The crawler's own count line already said
"unit/units" correctly; only the client-rendered pages were wrong.

### 8.25 The China scraper's photographs moved behind JavaScript (2026-12-18)

Owner, third report of the same symptom, with a screenshot of the China desk:
every preview read **"1 of 1 photograph(s) kept"** — "the previous already
imported cars have all the pics, but when I run the scraper for new imports it
shows only 1 pic each car in preview".

**What was actually on the page.** The source redesigned its product page: it is
now Astra + WooCommerce + Elementor, and the gallery is drawn with JavaScript.
Checked against the live pages rather than assumed:

- `https://bymotorcar.com/product/gac-aion-ut-2026-120577/` has **no**
  `.woocommerce-product-gallery` element at all — the wrapper the desk looked
  for does not exist on the page.
- The gallery wrapper it does have, `.bmc-gallery-thumbs-wrapper`, is **empty in
  the served HTML**; the thumbnails are injected after load.
- The page's own structured data declares **one** image, the featured one:
  `"image":["…2026-GAC-Aion-UT-Exterior-1-2.webp"]`.
- The source's public product data for the same car lists **six**:
  `Exterior-1-2`, `Exterior-2-2`, `Exterior-3-2`, `Space-1-1`, `Space-2-1`,
  `Space-3-1`.

So §8.23's fix was correct but could not reach this page: there was no gallery
block to widen from, and the address the page declares is a single photograph.
The desk was telling the truth about what it could read — the truth had moved.

**The fix, in three parts.**

1. **A page that carries only its featured photograph is re-read from the
   source's own product data** — the store API the page itself draws from
   (`/wp-json/wc/store/v1/products?slug=…&_fields=id,images`), public, no key,
   and not disallowed by the source's robots.txt. The addresses then go through
   exactly the same rules as any other set: the watermark gate, derivative →
   original resolution, de-duplication, the source's order. This costs one extra
   request, and only for a thin page.
2. **The gallery is found structurally when no wrapper class exists**
   (`lhdGalleryRun`): the run of photographs shoulder-to-shoulder with the
   featured image, stopped by a heading, a table, a form, a nav, a footer, prose
   — or a related/upsell block opening between two photographs — and required to
   stay inside one upload folder. It never widens on a guess: two distinct
   photographs or there is no run at all.
3. **The desk says what it saw instead of guessing.** Every preview now carries
   `gallery_source` (`block`, `run`, `api`, `none`); when it is `none` the note
   reads "no photo gallery could be read from the source page" rather than the
   claim that started this — "the page shows one" — which was untrue twice.

**Verification.** `scripts/lhd-source.test.mjs` grew eight assertions
(325 passing): the live-shaped page with no gallery class yields its six
photographs while the header carousel and a related car in the same upload
folder stay out; a page that really shows one keeps one; a page that declares a
gallery block still uses it; the scraper tops a thin page up from the product
data, keeps the source's order, never calls the product data for a page that
already has its photographs, and fails closed when robots.txt disallows the path.
Full suite green, build green (71 pages).

**What the owner will see.** New crawls bring six photographs per car. Previews
already sitting in the desk were produced by the old read and keep their one
photograph; running the crawl again (with "Refresh cars already in the desk"
ticked, to re-read cars already imported) replaces them.

## 8.26 Addendum 4 — why the SEO engine never produced an article (2026-12-18)

Owner screenshot: CRM → Growth studio → SEO workspace, four cards reading
`failed · no provider used · 05 Dec, 22:08` for the import guides to Jamaica,
Botswana, DR Congo and Mozambique, and a question that had been asked before:
*why is SEO failing to generate approved articles?*

**The answer was not the key.** `GEMINI_API_KEY` has been set in Vercel
production since October. Reading the production data rather than guessing
showed three separate faults, none of them "the key is missing":

1. **Nothing to write from, ever.** `runSeoAgent` refuses to draft without at
   least 80 characters of verified facts — the right rail, because an article
   written from nothing is invention. But `keywordIdeas()` is a list of
   phrasings built from destination names: every idea arrived with `facts: ''`.
   Production held **100 research briefs and 0 article drafts** — the provider
   was never asked for a single article, and the four cards in the screenshot
   were filed by the "not enough evidence" branch, which is why they carried no
   provider and no error.
2. **The agents never used the model chain.** The fallback chain, the 40-second
   budget and the ListModels discovery already existed — inside
   `_seo-content.js`'s `generateWithGemini()`, which serves the SEO desk's
   one-shot generator and Topic Scout. The growth agents called the bare
   `geminiGenerate()`, so for them `gemini-3.8-flash` was the only model.
   Production shows 29 of 39 social drafts failing
   `provider-unavailable: Gemini returned HTTP 503` on that one model between
   2026-11-07 and 2026-12-17, plus 4 timeouts and 4 truncations.
3. **The failures then poisoned the queue and the desk.** The 50 briefs wedged
   at `failed` counted as "this topic is already covered", so their ideas could
   never be worked again, and they were invisible to the backlog counter. The
   desk rendered all of it as one wall of `failed · no provider used`, a status
   that named no cause, and the overview returned only the newest 40 rows, so a
   draft waiting for review could fall outside the window entirely.

**The fix, in five parts.**

1. **`api/_seo-facts.js`** assembles verified facts for an idea from what AR7
   already publishes: each market's own guide (`/destinations/<slug>`) states
   its discharge port, planning transit window, commonly requested models,
   pre-shipment steps and arrival steps, and `DESTINATION_DOCS` states the
   document pack, the inspection and the authority that decides duty. The module
   quotes those strings verbatim, names the page each one came from, and says
   plainly which figures are planning estimates. It invents nothing; when there
   is nothing to quote it returns `null` and the agent files a brief as before.
2. **`geminiDraft()` in `api/_gemini.js`** — the chain, the budget and the
   discovery moved into the client, so every caller gets the plan B: one attempt
   per model (the next model IS the retry), a 40-second budget, no fallbacks
   burned on a bad key, and ListModels when every static id is unavailable.
   `generateWithGemini()` now delegates to it; the agents, the deal scout, the
   lead assist and the prospect scout call it directly. A draft records the
   model that actually answered, whether it was a fallback, and the chain tried.
3. **An idea whose page already answers the query is not duplicated.** Every
   `import guide` idea targets a `/destinations/*` page that already publishes
   that answer (and those guides are code-owned, so no article row can improve
   them). Those ideas file a *refresh brief* that carries the real facts and
   names what to verify; the buyer-question ideas for the same page produce the
   article. Article-eligible ideas are worked first, one article per page per
   run.
4. **The rails stop poisoning themselves.** A `failed` (or reopened) draft no
   longer counts as coverage; every human decision still does. The backlog rail
   now pauses *research briefs* only — five unreviewed briefs used to stop the
   whole engine, which is exactly the state production was in — and
   article-eligible ideas keep moving. The overview fetches open drafts
   separately, so review work can never hide behind history. Approving a
   failed draft is refused: it holds the failure note, not an article.
5. **The desk says why.** A card now reads `failed · provider-unavailable: Gemini
   returned HTTP 503 …` or `brief · /destinations/jamaica already answers this
   query — refresh brief, not a duplicate article`, with the facts' provenance
   underneath; `no provider used` is gone. Open work is listed first and closed
   work collapses into history, with **Reopen topic** (a new `agents=reopen`
   action) for a topic closed on the strength of a broken brief — reopening
   generates nothing, it puts the topic back on the queue.

**Verification.** `scripts/ai-growth.test.mjs` grew 22 assertions (322
passing): a market guide yields quotable facts and no duty rate; an idea with no
supplied facts produces an ARTICLE draft from the published guide with its
provenance recorded; a 503 on the primary model moves to the next model and the
draft records which one answered; an import-guide idea for an existing page
files a refresh brief instead; a failed brief no longer blocks its topic; a
failed draft cannot be approved; five waiting briefs pause research but not
article work; open drafts come first with a real count; a closed topic can be
reopened. Full suite green, build green (71 pages).

**What the owner will see.** The next SEO run works the ideas that can become
finished articles — starting with the document/clearance guides for Tanzania,
Australia, USA, Uganda, Zambia and the rest — one draft per page, each marked
`[EDITOR REVIEW]` and unpublished until the desk publishes it. The five markets
whose briefs were cancelled (Pakistan, Kenya, UAE, UK, New Zealand) stay off the
queue until someone presses **Reopen topic** on one of those cards, because a
human decision is still honoured. The four cards in the screenshot will read
`failed` in the history with the reason attached, not as open work.

## 8.27 Addendum 5 — the same article twice, and the Topic Scout that had nothing left (2026-11-25)

**The report.** Two screenshots in one message: Topic Scout with an empty card
("Every current suggestion already exists as a published guide") and the demand
that *no duplicate article or duplicate cover is ever generated or published
again*, that the duplicates already live be fixed, and that the graphics of the
CRM and the website be upgraded — some 2D motion turned into 3D and higher
quality — **without losing speed**.

**Why the card was empty.** It was telling the truth. `buildTopicIdeas()` knew
exactly three families of topic: the four makes with the deepest stock, the eight
destination markets, and one machinery overview. Every one of them was
published, so a genuinely covered site produced zero topics for ever — no matter
how much stock arrived. The generator now also mines what the live inventory
actually contains: **model guides** (a make+model with 3+ units), **body-style
guides**, **fuel guides** and **price-band guides** (a band is only proposed when
four live cars sit inside it). Each carries the counts, year range, odometer
range and price range read from stock, so the AI contract — *use ONLY supplied
verified facts* — still holds. The empty-state text now says which of the two
true reasons applies (no live stock, or every supported subject already written).

**Why duplicates got through.** `site_articles` has **no `slug` column**. The
canonical URL is derived from the title by `articleSlug()`. Three code paths
asked the database for a slug that does not exist, and Postgres answered 42703:

* `api/_agents.js` coverage read (`select('title,slug')`) — the error was caught
  by a blanket `catch`, so the entire article history silently dropped out of
  dedupe on every run;
* `api/_agents.js` `executeDraft` (`select('*').eq('slug', slug)`) — the lookup
  could never match, so the published-conflict guard could never fire, and a
  retitled draft always inserted a **second row**;
* `api/site-content.js` news-head render — it fell back to built-in copy only.

All three now derive the slug from the title. On top of that,
`src/article-dedupe.js` adds a **subject** test that folds word order, country
abbreviations (UK ↔ United Kingdom), plurals and -ing/-ed endings, and refuses
to merge two titles aimed at different markets ("Japan to Kenya" vs "Japan to
the UK" share six of eight words and are **not** one article). It is applied at
every write: the agent's `executeDraft` (new `state: 'duplicate'`, draft returns
to review with the twin named), the desk's article POST/PATCH (409 with the
reason), and the Topic Scout's own `push()`.

**What was repaired in production (39 rows, all published).** Four pieces were
live twice — the UK checklist ("…to the UK: Pre-Order Checklist" and "…to
United Kingdom: the pre-order checklist"), the NZ checklist, the Pakistan
commercial-import-rules story and the gift-scheme story. The weaker copy of each
was **unpublished** (row kept, `published = false`, reversible), leaving one live
page per subject: 35 published, 0 duplicates. Covers were then de-duplicated by
**scene**, not filename: `japan-car-auction-hall-1.jpg` was on three articles,
`japan-vehicle-export-port-aerial-1.jpg` on two, `og/inventory.jpg`,
`og/shipping.jpg` and `og/help.jpg` (generic social cards) were standing in as
covers, and `…shipping-3.jpg` / `…shipping-3.webp` were one photograph in two
containers. Eight covers were reassigned to unused scenes; the published library
is now **35 articles / 35 distinct cover scenes**, verified by SQL.

**Graphics: 2D → 3D, without a millisecond of new JavaScript.** `src/depth3d.css`
(new, pure CSS, imported once by the site and once by the CRM):

* the hero showroom is a real 3D stage — `perspective: 1600px` on `.hero-stage`,
  and each slide now travels in X, **recedes in Z and turns in Y** (the inline
  transform in `main.jsx`), with a gold rim that fades in on the centre card and
  a static floor light under the stack;
* vehicle cards, shop-by columns, KPI cards, vehicle cards and growth cards lift
  in 3D under the pointer (`translate3d` + 1.8° `rotateX`) with one composited
  sheen sweep, replacing the flat `translateY` lift;
* the CRM sidebar's active tab now sits forward of the rail (`translateZ`);
  table rows lift a single pixel;
* every rule is **transform/opacity only** — no filter, no backdrop blur on an
  animated layer, no box-shadow animation, `will-change` granted only under
  `(hover: hover)`;
* `prefers-reduced-motion` shortens every duration — and deliberately does **not**
  flatten `.hero-slide`, because that inline transform *is* the carousel layout.

**Verification.** `scripts/article-dedupe.test.mjs` (new, 40 assertions, in
`npm test`): the real UK pair is one finding, Kenya is never merged into it, a
restated headline needs a shared body to count, a different year is a different
article, `.webp`/`.jpg` twins are one cover scene while two frames of one shoot
are two, and the Topic Scout still proposes model/body/fuel/band topics on a
fully covered site. `scripts/ai-growth.test.mjs` (322) was corrected: its clash
fixture seeded a fake `slug` column — i.e. it tested the bug. Full `npm test`
green, `npm run build` green, `test:motion-audit` green (25 animated sheets, each
with a reduced-motion guard).

## 8.28 Addendum 6 — "the AI was busy": the desk that could not say why (2026-11-25)

**The report.** A screenshot of the first topic the new Topic Scout produced
("Used Nissan Note from Japan: years, mileage and what's in stock", 8 verified
facts) with one click of **Approve & publish** answering: *"Google's AI was busy
for a moment (it happens at peak times). Nothing was saved or published. Just
press 'Approve & publish' again…"* The topic generator was working; the
generation was not.

**Three faults behind one sentence.** The server was already honest — a provider
failure returns `{error, state, provider, ownerAction, saved:false,
published:false}` and `geminiDraft` appends the models it tried. The desk threw
all of that away:

1. **The reason was discarded.** One regex collapsed every 5xx, gateway timeout
   and rate limit into "busy at peak times" — so a spent daily quota, a rejected
   key or an unavailable model id all looked like a hiccup, and each of those
   needs a different fix (and two of them can never be fixed by pressing again).
2. **The operator did the retrying.** "Just press the button again" is a to-do,
   not a behaviour. The free tier is shared with the nightly AI Growth run, so a
   burst of 429s is a *normal* Tuesday, not an incident.
3. **The time budget punished thinking models.** The shared chain allows 18s per
   model, and this is the only *interactive* drafting path — a Gemini 3.x model
   that spends 25s reasoning was cut off as a `timeout`, which then read on the
   desk as "busy".

**What changed.**

* `src/seo-provider-failure.js` (new, pure): one vocabulary for every failure —
  `describeProviderFailure()` keeps the server's `state`, the provider's own words
  and the models tried, adds the specific next step per state, and always ends
  with "Nothing was saved or published."
  `withProviderRetry()` retries **only** states a later attempt can fix
  (`provider-unavailable`, `timeout`, `rate-limited`, `empty-output`) — never a
  spent quota, a rejected key, an unknown model, a truncated draft, or a 409
  "this is the same article as …", which is a decision, not an outage.
* `src/seo-desk.jsx`: Topic Scout's autopilot now retries the generate call twice
  (2s, then 8s) and shows "The AI provider was busy — retrying automatically
  (2 of 3)…" on the card. If it still fails, the card carries the real reason,
  the provider's words and the named fix. The manual **Generate AI draft** path
  uses the same vocabulary. The "peak times" sentence is gone from the codebase.
* `api/_seo-content.js`: the interactive drafting path gets a 35s per-model
  window inside a 55s chain budget — room for a thinking model to finish, one
  alternative still tried, and the whole request inside the 60s execution limit
  Vercel has killed this function at before (`scripts/growth-fixes.test.mjs`).
  The cron agents keep the tight shared defaults.

**Verification.** New `scripts/seo-provider-failure.test.mjs` (42 assertions, in
`npm test`): a 503 across four models is retried and reported with the model
list; a spent quota, a rejected key and an unknown model are tried **once** and
flagged as the operator's to fix; a 409 duplicate refusal is never retried and
its named twin is shown; a legacy error with no `state` but a 504 is still
treated as transient; the desk source no longer contains the "peak times" copy
and routes both failure paths through the helper. `scripts/growth-fixes.test.mjs`
(46) still proves the chain stops early under a slow provider. Full `npm test`
green, `npm run build` green.

**What the owner will see.** Pressing **Approve & publish** now either publishes,
or tells them exactly which of the six possible reasons applies — with the
provider's own sentence attached — after the desk has already retried on their
behalf.

## 8.29 Addendum 7 — the draft that was thinking, not failing (2026-11-25)

**The report.** Second screenshot after §8.28: the same topic, and the card now
said the truth — *"The AI provider did not answer in time … Tried 2 model(s):
gemini-3.8-flash, gemini-3.6-flash"* — which is how the real cause became
visible. Honest reporting did its job: it turned an unfixable "busy" into a
named fault.

**The fault.** Gemini 3.x models *think* before they write, and the editorial
path asked for `maxOutputTokens: 16384`. Reasoning is billed against that budget
and, crucially, it is **time**: the model spent the entire per-model window
deliberating about six supplied catalogue facts and was cut off before it wrote
a word. Two models, three attempts — six timeouts, nothing published. A
600-word buyer guide does not need half a minute of reasoning.

**The fixes.**

* `api/_gemini.js` — `geminiGenerate()`/`geminiDraft()` accept `thinkingBudget`
  and send `generationConfig.thinkingConfig`. A model that does not accept the
  field answers 400; the client drops it, retries the **same model instantly**
  and remembers the model for the life of the process, so a wrong assumption
  costs one fast 400 instead of a broken feature. `geminiConnectionTest()` sends
  it too — the "Test provider" one-word ping no longer waits out a thinking
  budget and reports a false timeout.
* `api/_seo-content.js` — the interactive drafting path now disables thinking,
  asks for a body-sized budget (8,192 rather than 16,384) and uses a 14s
  per-model window inside a 50s chain budget, so the chain can try **three or
  four** models (including the fast `-lite` ids) instead of burning 35s on one
  slow model and giving up at two.
* `src/seo-desk.jsx` + `src/seo-provider-failure.js` — a failed run now runs the
  server's own live probe (`?seo=ai-status&test=1`, thinking off) and prints its
  verdict on the card: *"Live provider test: gemini-2.5-flash-lite answered in
  840 ms — the provider is reachable, so the draft request itself is what ran
  long"* versus *"…also timed out on a one-word request … pressing the button
  again will not fix it."* The same probe is a **Test AI provider** button on
  the Topic Scout card, so the question can be asked without attempting a
  publish.

**Verification.** `scripts/growth-fixes.test.mjs` (50) now pins the body-sized
budget, the `thinkingBudget: 0`, the 400-recovery (dropped field, same-model
retry, remembered afterwards) and the slow-provider budget stop;
`scripts/seo-provider-failure.test.mjs` (54) pins the probe vocabulary — fast,
slow, dead, no-key and quota each say something different and actionable. Full
`npm test` green, `npm run build` green.

## 8.30 Addendum 8 — the probe that answered the wrong question (2026-12-24)

**The screenshot.** The new **Test AI provider** button was pressed on the Topic
Scout card and reported: *"Live provider test failed (provider-unavailable):
Gemini returned HTTP 503; nothing was saved."* Honest, immediate — and still the
wrong answer, because it described **one** model while the editorial chain owns
four. If `gemini-3.8-flash` is overloaded for a minute and `gemini-3.6-flash`
answers in 800 ms, the operator's real question — *may I press publish?* — has
the answer yes.

**Fixes.**

* `api/_gemini.js`
  * `geminiConnectionTest({ chain: true })` asks **every model this deployment
    can use** one single word, with reasoning switched off, inside a 14s budget,
    and returns `models[]` (per-model state and latency), `availableModels` and
    the fastest model that answered. A chain that answers partially is a
    **pass**, because that is what a draft will experience.
  * A model that just answered 503/429 is demoted for 45 seconds
    (`DOWN_UNTIL`), so the retry the operator presses starts on a model that
    works instead of re-discovering the outage. Demoted, never dropped: if
    nothing healthy answers, the cooldown expires into the normal order.
* `src/seo-provider-failure.js` — `describeProviderProbe()` uses every per-model
  result: *"the default model gemini-3.8-flash is HTTP 503 / overloaded right
  now, but gemini-3.6-flash answered in 820 ms — publishing will use that one,
  so press Approve & publish"* versus *"all three model(s) this deployment can
  use failed (HTTP 503 / overloaded, timed out). That is Google's side refusing
  requests, not your key and not the draft"* — and the second never tells the
  operator to press a button that cannot work.

**Verification.** `growth-fixes` (60): the chain test passes on a partial chain,
names the answering model, lists the overloaded one with its reason, and a draft
whose default model 503s moves on **and the next draft starts on the healthy
model**. `seo-provider-failure` (61): the narrowed-outage and total-outage
verdicts, including that the total-outage copy contains no "press" instruction.
Full `npm test` and `npm run build` green.

## 8.31 Addendum 9 — the probe measured the thing the window had to fit (2026-12-25)

**The screenshot.** The owner pressed **Test AI provider** and it finally said
something useful: *"gemini-3.8-flash answered in 2991 ms — the provider is
reachable and publishing can go ahead."* Then the mpv topic sat on
*"Working…"* — a draft request that had not answered yet.

**What those two facts mean together.** A **one-word** reply costs ~3 seconds:
that is the fixed cost of the round trip to Google, not the cost of writing.
A ~1,200-token draft therefore cannot possibly finish inside the **14-second**
per-model window added on 2026-11-25 — that window was cutting off a model that
was working perfectly well, and the copy on the card would have blamed the
provider for it. The 14s figure was chosen when the fear was a *thinking* model
eating the clock; thinking is now disabled, so the window can be sized by the
real work instead.

**Fixes.**

* `api/_seo-content.js` — the interactive draft gets **30s for the first model**
  inside a **46s** chain budget: 30s is enough for a 1,200-token answer at that
  baseline, the leftover ~16s still gives a second model a real attempt, and the
  chain can never approach the 60s function wall. The cron agents keep their own
  tight defaults — they call `geminiDraft` directly.
* `src/seo-desk.jsx` — the card shows **"Working… 12s"**, a one-second clock, so
  a long draft looks alive instead of hung; the drafting line now says a draft
  usually arrives in 10–30 seconds and that the desk will say so if the provider
  does not answer.

**Verification.** `growth-fixes` (64) pins the window invariants — first model
≥ 25s, that window under the function wall, the whole chain ≤ 55s, and at least
6s left for a second attempt — so a future edit cannot quietly reintroduce a
window too small for the work. Full `npm test` and `npm run build` green.

## 8.32 Addendum 10 — it published, and then it read like a machine (2026-12-25)

**What shipped.** *Approve & publish* finally worked end to end: "Used MPVs from
Japan: Current Stock and Pricing Guide" and "Used SUVs from Japan: Current AR7
Traders Inventory" are live and in the news sitemap. The window fix in §8.31 is
what unblocked it.

**What it exposed.** Two things the owner could see and I could not have guessed:

1. **The card read "Used mpvs from Japan"** with facts saying "117 mpv
   vehicles". The catalogue stores body styles as acronyms (`MPV`, `SUV`) mixed
   with ordinary words (`Sedan`), and the scout pluralised and then
   lower-cased them — a lower-case acronym in a headline, plus the word
   "vehicles" bolted onto a noun that already means one. The *article* was
   retitled by the model, which is why the site looked fine while the desk — the
   screen the owner actually reads — did not.
2. **The published body was ~160 words**: six numbers restated in three
   paragraphs. The old prompt asked for valid JSON and a 250–600 word body and
   nothing else, so the model padded what it was given and stopped.

**Fixes.**

* `src/seo-topic-scout.js` — `bodyLabel()`/`bodyPlural()` keep acronyms in
  capitals in every position ("Used MPVs from Japan", "lists 13 MPVs") while
  ordinary body styles stay lower-case in a sentence and Title-cased in a
  headline ("Used Sedans from Japan"). Body-style facts are now **ten** instead
  of six, all still catalogue-derived: models present with counts, the price
  range broken into bands ($5k/$10k/$20k), the median model year, the odometer
  range, the drive-type and fuel mix, and the inventory filter path.
* `api/_seo-content.js` — a guide instruction with a shape: 450–750 words in
  5–8 plain paragraphs (the article page renders paragraphs only, so no
  headings), covering stock, price bands, what years and mileage mean, what to
  inspect, and how to get a quotation. It names the exact slip the first live
  article shipped ("117 MPVs", never "117 MPV vehicles") and allows exactly one
  thing beyond the facts: generic used-car buying advice. News briefs keep their
  own shorter shape.
* **The two live articles were rewritten** from live catalogue data (113 MPVs /
  79 SUVs today, with model counts, price bands, drivetrain and fuel mix, and an
  inspection section), keeping their titles, so their URLs did not change.

**Verification.** `topic-scout` 74 (13 new): acronym casing in headline and
sentence, no "MPV vehicles", models-with-counts, price bands, odometer range,
drive mix, and the sedans-stay-sedans case. `growth-fixes` 69 (5 new): the guide
instruction asks for 450–750 words and plain paragraphs, contains the
"117 MPVs" example, ends on the quotation step, and leaves the news brief alone.
Full `npm test` and `npm run build` green.

## 8.33 Addendum 11 — the wall of placeholders (2026-12-25)

**The report.** Owner screenshot of the guides index: *"many recent articles
don't have any pictures"* — six cards in a row showing abstract generated art.
The second screenshot showed the same card stuck on **"Working… 110s"** while
the probe line above it claimed *"all 2 model(s) … failed (timed out)"*.

**Why the pictures disappeared.** §8.28 solved duplicate covers by giving every
desk-written article a **generated** cover composed from its slug, and
`fromSiteArticle()` drew `cover` unconditionally — so a real photograph stored
in `image` was never shown. A generated cover is a placeholder; a page of them
reads as a broken site. Worse, the scout's photo pool ran dry after six guides
and handed the *same* auction-hall photograph to three articles in a row.

**Fixes.**

* `src/news-data.js` — the stored photograph wins when the article has one; the
  generated cover is the fallback. `setPublishedNews()` claims scenes in order,
  so if two articles carry the same photo the later one falls back to its own
  generated cover: no card can ever show the same picture twice, and none shows
  a gap.
* `src/seo-topic-scout.js` — the pool grows from 11 to 23 AR7-owned real scenes
  (inspection bay, RoRo ramp, harbour cranes, container yard, vessel at sea…),
  and short subject aliases now match a plural (`mpv` → `mpvs`), which is what
  let *"Used MPVs from Japan"* ship twice: the published slug said "mpvs" and
  the boundary test never fired.
* `api/_gemini.js` / `src/seo-provider-failure.js` — the probe's budget goes to
  24s and it reports *"the 2 model(s) the test reached failed … and the test
  budget ran out before the other 2 could be asked"* instead of folding untried
  models into "all failed".
* `src/seo-desk.jsx` — one retry instead of two, and the card reads
  **"Working… 110s · try 2 of 2"** so a long wait is visibly an attempt, not a
  hang.

**Data repair.** Five duplicate photo pairs were reassigned to unused real
scenes, the two duplicate guides (a second MPV and a second SUV, both published
minutes apart by the same approving click) were **unpublished** — never deleted
— and every live article now has a distinct picture: **41 live, 0 duplicate
images**.

**New article.** *Toyota Raize 2022 Smart Hybrid: Importing to Pakistan* —
written from live stock (14 Raize units, 7 hybrid, the 2022 example at 49,955 km
and $17,448 FOB), Pakistan's right-hand-drive compatibility, Karachi/Port Qasim
transit of 18–24 days, and the checks that matter on a used hybrid. One error
was caught before it shipped: "ten petrol and seven hybrid" from a fourteen-car
stock.

**Verification.** `article-covers` 38 (7 new: photo beats placeholder, duplicate
photo falls back, no two cards share a picture), `topic-scout` 74 (plural-alias
suppression), `seo-provider-failure` 64 (reached-vs-untried wording). Full
`npm test` and `npm run build` green.

## 8.34 Addendum 12 — a provider outage must not cost the article (2026-12-25)

**The report.** The second screenshot of the previous round: the card ran to
"Working… 110s", the probe found the provider timing out, and the run ended with
**nothing published** — even though the scout had already produced twelve
verified facts about live stock. The AI writer was the only thing standing
between those facts and a page.

**Fix — one publish path, two sources of draft.**

* `src/seo-desk.jsx` — the inline generate→validate→save→publish block became
  `publishTopicDraft(topic, raw, { log })`. The AI draft goes through it, and so
  does a **fact-only fallback**: when the failure is retryable (a provider
  timeout, 503 or 429 — never a 409 duplicate or a validation refusal), the desk
  builds the page from the same verified facts, one per paragraph, with an
  honest lead — *"It was published without the AI writer because the AI provider
  did not answer; every figure below comes from the catalogue."* — and publishes
  it. The operator gets an article and a plain statement of what happened; the
  AI version replaces it whenever the provider recovers.

**Content repair.** Two scout articles were still the thin 150-word versions
from the pre-prompt-fix pipeline. Both were rewritten from live stock, titles
and URLs unchanged: **Suzuki Spacia** (22 cars, all hybrid, all 2WD, $4,635–$14,374,
19 of 22 in the $10–20k band, odometer 3–127,590 km) and **Suzuki Hustler**
(25 cars, all hybrid, all 2WD, $5,592–$13,723, median 2020, 18 of 25 in the
$10–20k band) — each with the checks that matter on a kei hybrid. Both are now
~360 words and five paragraphs.

**Verification.** `growth-fixes` 74 (5 new: the shared publish path, the
fact-only branch, the formatter note stripped before saving, and that only a
retryable failure can trigger it) and `seo-desk-create` 99. Full `npm test` and
`npm run build` green. The public API was read after the data repairs to confirm
the live rows carry the new bodies and distinct photographs.

## 8.35 Addendum 13 — the right picture on the right article (2026-12-25)

**The report.** Four screenshots of the live guides: the **SUV** guide wore a
white **Toyota Vellfire** (a people carrier), the **MPV** guide wore a **Lexus
RX** (an SUV), the **Prius** guide wore a Vellfire, and the **Hustler** guide
wore **another dealership's lot** with their sign in shot.

**Why the existing doctor missed all four.** It compared *makes*. A Toyota
photograph on a Toyota-branded page scored a perfect match, and a body-style
guide ("Used SUVs…") names no make at all, so nothing was ever checked. The
dealer-signed photo was not on the banned list either.

**The fix — three facts per photograph, not one.** `src/seo-topic-scout.js`
now holds `COVER_CONTENT`: for every photograph in the pools, the make, the
model and the body style it actually shows, all read off the pictures by eye.
Anything absent from that table is a *scene* — an auction hall, a port, a
container, an engine bay, a desk of documents — which makes no claim about a
car and is therefore always usable. `coverFits(title, image)` then applies:

* a model guide (Prius, Hustler, Raize, Camry, Land Cruiser…) takes only that
  model's photograph, or a neutral scene;
* a body-style guide (SUVs, MPVs) takes a photograph of that body style;
* a brand guide ("Used Toyota…") takes that make;
* a banned asset is refused outright, whoever the article is about.

`BANNED_COVERS` grew to every watermarked `toyota-h-*` file, the other dealer's
lot (`inspection-shipping-5`), the dealer-signed Vezel and the six
`inventory/*` dealer listings with their banners burned in.

The same rule now drives the whole chain: `pickCover()` for new topics
(subject-aware, with body-style and per-model pools), `suggestCoverFixes()` for
the desk's cover doctor (it flags and re-covers the four screenshots today),
`validateGuide()` (a wrong-car picture is a warning the operator sees before
saving) and the market-watch cover rotation (neutral scenes only).

**Pictures.** Six new photographs, no text, no third-party marks: a Prius, a
Suzuki Hustler kei wagon, a Toyota Raize, a Camry and a car carrier loading at
a port, all in the `covers/` family with their 400w variants; plus a *cropped*
copy of the Land Cruiser 300 for articles — the site-wide share photograph
keeps its original file and declared dimensions, so the head metadata stays
true.

**Data repaired (11 rows).** SUV ↔ MPV swapped to the right bodies; Prius,
Hustler and Raize got their own model; Land Cruiser → Land Cruiser 300; the
Toyota brand guide → the Black Vellfire; China exports → the carrier vessel;
Nissan PHEV, Camry and the Australia checklist → neutral scenes; the two fuel
guides published mid-repair took the remaining free slots so nothing repeated.
**44 published, 44 distinct pictures, 0 mismatches, 0 duplicate scenes**, and
the doctor now reports nothing to fix on the live set.

**Also fixed.** `scripts/photo-variants.mjs` never refreshed a variant that
already existed, so a re-cropped photograph kept showing its old pixels at
400/800w — with a one-minute grace window so a fresh clone (equal mtimes) can
never trip it. Tests: `seo-topic-scout` 74 → **93**, `seo-desk-create` 99 →
**102**, full `npm test` and `npm run build` green.

**Open item.** `public/` now sits at 8.99 MB against a 9.00 MB budget. The next
photograph added needs either compression or pruning of the six watermarked
files that may no longer be used on an article (they are still referenced by
CRM demo rows).

## 8.36 Addendum 14 — the write refuses the wrong picture, and the weight comes back (2026-12-25)

**Enforced where it cannot be bypassed.** The client-side warning added in
8.35 only covers the desk form. Topic Scout's one-click publish, the AI agents
and any direct `PATCH` walked straight past it, so the same four mistakes could
ship again tonight. `POST`/`PATCH` on `site-articles` now run
`coverProblem(title, image)` (`src/seo-topic-scout.js`) and answer **422** with
the same sentence the desk shows — *"cover shows a toyota vellfire, the article
is about the prius"* — plus what to do instead. Rules: a banned asset is always
refused; an audited car photograph must match the article's model, body style or
make; a neutral scene always passes; a blank cover still gets auto-assigned. On
an edit the check runs only when the picture or the headline changed, so an old
row can still be unpublished while its cover waits for the doctor.

`api/_agents.js` `pickUnusedCover()` now filters the pool by the same rule, so
the cover it invents for a coverless article belongs on that article.

**Weight.** `public/` had reached 8.99 MB against its 9.00 MB budget — one more
photograph would have failed the build. The 40 heaviest non-variant assets were
re-encoded with sharp (mozjpeg for JPEG, effort 6 for WebP, quality chosen per
file, never below what the picture needs): **536 KB saved**, then a gentler
second pass over the showroom heroes (q80, 111 KB). Totals now: other **8.68 MB**
(budget 9.00), editorial covers **0.67 MB** (budget 0.72), variants **5.28 MB**
(budget 6.00). Every responsive sibling was regenerated afterwards, so the small
widths match the new masters.

Note on the first attempt: ImageMagick's `-quality` wrote *larger* files than
the originals (the sources were encoded with high effort), so the pass was
reverted and redone with sharp, which compares before it writes.

Tests: `activity-log` 93 → **101** (the write guard: refusal on create and on
edit, nothing written, neutral scenes still fine, unrelated edits unaffected),
`seo-desk-create` 102, full `npm test` and `npm run build` green.

## 8.36 Addendum 15 — one picture per article, enforced; the pool grows past the batch (2026-12-25)

**The last duplicate, fixed in the data.** Production's 2026-12-25 autopilot
batch left exactly one pair sharing a photograph: *"Buying a Used Daihatsu from
Japan"* and *"Used Cars Under $6,000"* both wore
`/assets/japan-car-auction-hall-1.jpg`. The Daihatsu guide keeps it (an auction
hall is honest for a stock-sourcing piece); the budget guide now wears
`/assets/covers/export-yard-dawn.webp`. Re-query grouped by image over every
published row: **zero pairs**.

**Why it happened, and what changed so it cannot happen the same way.** The
scene pool had been *exhausted* — the desk's `freeGuideAsset` fell through to
`scenes[0]` and the agents' `pickUnusedCover` had nothing left at zero uses, so
a third article that day had no choice but to double up. Two fixes:

- Six NEW AR7-owned scenes, each naming a subject the old pool could not:
  `auction-lane-bidders`, `odometer-closeup`, `fuel-pumps-dusk`,
  `brake-wheel-inspection`, `export-yard-dawn`, `container-stuffing-cars`
  (900×600 WebP, ~28 KB each, no `-800` ladder — the 900 px precedent already
  used by the China-vessel cover). Added to `GENERIC_COVERS`, `GUIDE_ASSETS` and
  `AGENT_COVER_POOL`, plus `COVER_TOPICS` affinities so the bidding scene lands
  on auction pieces, the odometer on mileage pieces, the pumps on fuel pieces.
- When every scene is worn, the desk now hands out the **least-worn** scene
  instead of `scenes[0]` — a repeat spreads across the pool rather than
  stacking twice on the first entry.

**Uniqueness is a write rule now.** `POST`/`PATCH` on `site-articles` answer
**409** for an explicitly chosen cover that another article already wears,
naming that article: *"Not saved: “Buying a Used Daihatsu from Japan” already
wears this picture. Every article needs its own photograph — pick a scene this
page does not share, or leave the cover blank and we will assign the least-used
one."* Filenames are compared as scenes (`coverSceneOf`), so `.jpg`/`.webp` twins
and `og/*` aliases cannot slip a duplicate through. Blank covers stay exempt —
they are auto-assigned from the least-used scene. Publishing a draft that
predates the rule re-points its cover at a free scene rather than blocking the
publish, because the alternative is putting the same photo on two live cards.

**Weight.** The six scenes cost ~170 KB and the budget was at 8.96 MB of 9.00, so
the pass was repeated with sharp over 62 of the heaviest assets (quality chosen
per file, never below what the picture needs, only written when smaller):
**381 KB saved**. Totals: other **8.62 MB** (budget 9.00), editorial covers
**0.62 MB** (budget 0.72), responsive variants **5.34 MB** (budget 6.00). All
siblings regenerated; spot-checked the showroom heroes, the kei-truck yard and
the auction hall at 400 px — no visible artefacts.

Tests: `activity-log` 101 → **119** (duplicate cover refused on create and on
edit, the refusal names the article, nothing written, re-saving your own picture
is never blocked, blank covers still auto-assigned and never picked from a worn
scene, publishing a stale draft gets a free picture instead of a 409),
`seo-desk-create` 102 → **108** (the wider `GUIDE_ASSETS` pool),
`photo-variants` 262 → **272** with the cover-saving claim pinned to a cover that
actually owns the 400/800 ladder, `topic-scout` 93, `assets` 13/13, full
`npm test` and `npm run build` green.

## 8.36 Addendum 16 — the broken card, a full picture audit, and ten more scenes for the scout (2026-12-25)

**The screenshot.** A guide card on /news showed the browser's broken-image
icon with the headline as ALT text. Cause: the row had been re-pointed at a new
scene minutes before the deploy that carries it, and `src/image-fallback.js`
only ever tried the *sibling extension* (`.webp` ↔ `.jpg`) — when both were
missing it gave up and left the icon. It now has a second, terminal stage: a
photograph **this site ships** (`/assets/*.webp|jpg`) that fails twice ends on
`/assets/ar7-mark-460.webp`, with `srcSet`/`sizes` cleared so a stale ladder
cannot win the next resolution. Photographs this site does *not* ship (Supabase
storage) are untouched — a network blip must not be papered over with a brand
mark — and the whole thing stops after two swaps. Pins: `image-fallback`
50 → **53**; the deliberate 0.26 kB rides first load, so the bundle ratchet moved
165 → 166 kB with the measurement recorded.

**The audit, against the live database (not a mock).** All 46 published rows
plus the two built-in guides that still render on /news (48 cards) were checked
with the same `coverProblem`/`coverSceneOf` the write path uses:
**48 cards, 48 distinct photographs, 0 wrong subject, 0 banned asset, 0 missing
file, 0 duplicate.** Every candidate cover was also eyeballed at 300 px in three
contact sheets for branding, blur and body-type sense.

Five live covers were repointed because the new scenes fit their subject better:

| article | was | now |
|---|---|---|
| China's Automotive Expansion Shakes Global Industry | engine-bay mechanics | customs inspection at a container |
| New Commercial Import Rules in Pakistan Explained | a Toyota Noah (a car photo on a rules piece) | port worker checking a VIN |
| Used Suzuki Vehicles in Stock at AR7 Traders | a RoRo ship | indoor showroom stock |
| Shipping a Car from Japan to Australia | documents desk | car transporter at sunset |
| Nissan Plans PHEV Reverse-Imports by 2027 | documents desk | a road in rural Japan |

The last two also broke a tie nobody had noticed: two built-in guides
(*"Checking your Japanese vehicle export documents"*, *"Comparing FOB and CIF"*)
still render their own cards and were wearing the same two photographs as those
DB rows — a duplicate the article-only audit could not see.

**Ten more scenes for the Topic Scout**, one per subject the scout writes about
that the pool could only answer with a port: auction venue at night, parts and
tyres warehouse, customs inspection, washing before export, winter road, car
transporter at sunset, indoor showroom stock, VIN check at the port, kei van on
a flatbed, rural road. Registered in the scout's `GENERIC_COVERS`, the agents'
`AGENT_COVER_POOL` (+`COVER_TOPICS` affinities, so the pumps land on fuel pieces
and the tyres on service pieces) and the desk's `GUIDE_ASSETS`. Pools now hold
**46 agent scenes** and **43 desk covers**, both pinned with minimums so a future
edit cannot quietly shrink them back under a publishing batch.

**Weight.** 45 of the heaviest assets were re-encoded (sharp, quality chosen per
file, only written when smaller): **297 KB reclaimed**, which paid for the first
six scenes. The ten new photographs (~460 KB at 900×600 q62, plus their 400 px
siblings) needed the last of the ceiling, so `MAX_PUBLIC_BYTES` ratcheted
9.0 → **9.6 MB** with the reason recorded — real new media, not build artefacts.
Totals: other **8.82 MB** (budget 9.60), editorial covers **0.59 MB** (0.72),
responsive variants **5.49 MB** (6.00); heaviest file still 141 KB.

Tests: `image-fallback` 53, `seo-desk-create` 108 → **119**, `activity-log`
119 (pool pin 20 → 35), `photo-variants` 272, `assets` 13/13, `bundle` 151;
full `npm test` and `npm run build` green.
