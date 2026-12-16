# Growth plan — more traffic, more sales

Written 2026-12-15, after the China-desk fixes (#261), the Russian rollout and the
translation upgrade. Everything below was checked against the running code, not
recalled: each item names the file, the test or the Search-Console screen it is
measured on.

Read §1 if you read nothing else. It is the one structural gap this site has,
and it is worth more than the other eleven items combined.

---

## 0. What is already working (do not re-buy it)

| Already live | Where |
|---|---|
| 15 languages, `?lang=` addressable, hreflang cluster, localized `<title>`/description on 18 static routes **and** both catalogue landings (`/left-hand-drive`, `/japan-cars` — added today) | `src/i18n.js`, `src/seo-i18n.js`, `src/seo.js` |
| 1,120 hreflang alternates across 70 static sitemap URLs; vehicle, machinery and news sitemaps generated from the live catalogue | `public/sitemap.xml`, `api/sitemap-*.xml` |
| IndexNow push to Bing **and** Yandex after every deploy | `npm run seo:indexnow` (`SEO.md`) |
| 27 destination guides, model×market landing pages (gate: ≥3 cars in stock, top 8 markets), 40-page cap | `src/destinations.js`, `src/model-markets.js` |
| Stock alerts (save this search → email when a match lands) on **all three lanes**: Japan cars, China cars, machinery | `api/_stock-alerts.js`, `SaveSearchBar` |
| CRM enquiry pipeline with a `source` tag per CTA (`lhd-hero`, `lhd-compare`, …), quick-quote, WhatsApp deep links with the car reference pre-filled | `src/quick-quote.jsx`, `src/lhd.jsx`, `api/_agents.js` |
| 80-prospect backlink list, 19 ready-made promo campaigns | `seo-backlinks.md`, `PROMO-PLAN.md` |
| Claims discipline: no duty rates, no invented statistics, no review markup | `CLAIMS-POLICY.md` |

Anything in the list above is done. The plan below is what is *not* done.

---

## 1. The gap: the market layer only speaks Japan

`src/destinations.js` holds 27 markets — Pakistan, UAE, Kenya, UK, New Zealand,
Tanzania, Australia, USA, Uganda, … Every one of them is a **right-hand-drive**
market reached from **Japan**, and the copy inside each guide says so ("after
purchase in Japan, we photograph the vehicle at the export yard in Yokohama").

Now look at the China desk. It sells **left-hand-drive** cars from China to
markets that are almost all *not* in that list: Kazakhstan, Uzbekistan,
Kyrgyzstan, Azerbaijan, Georgia, Saudi Arabia, Iraq, Nigeria, Ghana, Egypt,
Algeria, Somalia, Sudan, South Africa. Those buyers search
`"китайский автомобиль на экспорт"`, `"left hand drive cars from china"`,
`"import car from china to kazakhstan"` — and the site has **no page** that
answers any of them. The Russian translation is live, but there is not one
Russian-market landing page for it to rank on.

That is the highest-ceiling item on this list, and it is the reason the Russian
work needs a second step to pay off.

**Build:** a second lane in the market layer.

1. `src/destinations.js` entries gain a lane field (`'jp'` | `'lhd'` | `'both'`).
   A `'both'` market (UAE, Nigeria, Kenya) gets one page with both lanes' copy.
2. `/destinations/<market>` renders the lane that applies; `/left-hand-drive`
   links to it, so the China catalogue stops being a dead end for search.
3. `topMarkets()` in `src/model-markets.js` picks the top 8 per lane instead of
   the top 8 overall, so China models get China-market pages.
4. `ru` becomes the default language on the Central-Asian markets, with the
   language switch pre-set (hreflang already exists — this is the on-page half).

**Needs from you (the desk, not engineering):** per-route freight baseline and
transit window for each new market. `DEST[4]` (`baseFreightUsd`) feeds the
calculators, so it cannot be invented — the same reason transit stays a
"planning estimate". Give me the numbers for the first six markets and the
guides can be written and gated by `test:pages` the same day.

**Effort:** medium (2–3 days). **Measured on:** GSC impressions by country for
`/destinations/*` and `/left-hand-drive`.

---

## 2. Do this week (cheap, no build)

### 2.0 What changed today, so GSC sees it (see AUDIT §8.21)
`/left-hand-drive` and `/japan-cars` now ship a prerendered HTML file with their
own title, description and canonical instead of borrowing the home page's, and
the "This site needs JavaScript enabled" line is gone from all 71 prerendered
pages (it was crawlable text beside every route). Both are worth a re-crawl:
**URL Inspection → Request indexing** on `/left-hand-drive`, `/japan-cars` and
one market page, after the deploy.

### 2.1 Google Search Console — resubmit and request indexing
Today's deploy changed the head of `/left-hand-drive` (it used to publish the
home page's title and description, so it competed with `/` for every query it
could have won). In GSC: **Sitemaps → resubmit** `sitemap.xml`, then
**URL Inspection → `/left-hand-drive` → Request indexing**. Same for
`/left-hand-drive?lang=ru`. Ten minutes; it is what makes the fix take effect
this month rather than next quarter.

### 2.2 Yandex Webmaster — the free Russian channel
Russian is live and the IndexNow push already tells Yandex about changes, but
IndexNow only works once the site is known to Yandex. Add `ar7traders.com` in
**Yandex Webmaster → Add site → verify by DNS TXT or the HTML file**, then submit
`sitemap.xml`. Yandex is the default engine across Russia and Central Asia, which
is exactly the audience the Russian translation serves. No code, no cost.

### 2.3 Google Business Profile + review collection
There is no review markup on the site, and there should not be
(`CLAIMS-POLICY.md`). What converts instead is a *named, dated, verifiable*
review on a third party. Create/claim the Google Business Profile for the
Trading name and address shown on `/contact`, then make one habit: after every
delivered unit, ask the buyer for a Google review and (with permission) a
WhatsApp voice note. Put three of them on `/reviews` with the buyer's name and
port. Measure: profile views and direction requests.

### 2.4 WhatsApp Channel — reuse the copy you already pay for
`api/_agents.js` already composes a per-car post for every new listing (it is
what fills the social queue). A WhatsApp Channel is the cheapest distribution
that copy will ever get, and the buyers are already there. Create the channel,
then send me the invite link — it goes in the footer and the promo bar with one
constant, and the social agent gains a `whatsapp` channel alongside the others.

### 2.5 `/reviews` and `/about` — add the faces
Conversion is decided on "can I trust these people with $18,000". One photo of
the desk, one of the Yokohama yard, one of a loading with the buyer's consent.
These exist in `/assets` already (the OG cards and hero slides use them); the
pages just do not show them.

---

## 3. Build next (engineering, 1–3 weeks)

### 3.1 ~~Localized titles for the pages that actually earn the clicks~~ — SHIPPED 2026-12-16
Done for car pages and make/model/model×market landings, in all 14 languages
(AUDIT §8.22): `DYN_SEO_I18N` in `src/seo-i18n.js`, filled by `applySeo()`. The
wrapper is translated, the make/model/facts are not. Still English: machinery
detail pages, destination pages, and the crawler head endpoint.

### 3.1b What is left of the idea
`applySeo()` localizes static routes only. Vehicle detail pages,
`/cars/{make}/{model}` and `/cars/{make}/{model}/{market}` — the long tail, and
the pages most likely to be found in a Russian or Urdu search — still publish an
**English** `<title>` in every language, because their head is composed from live
data. (`src/seo.js`: `usedPageSeo` is false on those branches, so the
`SEO_I18N` lookup is skipped.)

The fix is templated, not hand-written per car: 12–15 wrapper patterns per
language —

* `{year} {make} {model} — {km} km, {grade} | AR7 Traders` in 15 languages
* `{make} {model} for sale in {market} | AR7 Traders`
* `{model} price to {port} — FOB quotation | AR7 Traders`

— slotted with the same data the page already renders. **Effort:** medium.
**Why it matters:** a Cyrillic or Arabic title in the results page is the single
biggest click-through lever for a non-English searcher, and today they all see
English.

### 3.2 Machinery: type × market
The machinery desk has type pages (`/machinery/excavator`) and 27 market guides
that never meet. `"excavator for sale to kenya"` and `"used crane export
pakistan"` are answered by neither. Same gate as cars: publish only when the
type has ≥1 published machine and the market is a real route.

### 3.3 Video: one 40-second walkaround per car
Every listing already has an ordered photo set and a spec table. A phone
walkaround per car gives: the detail page an embed (engagement + dwell time),
YouTube Shorts / Reels / TikTok a stream of native posts with the car reference
in the caption, and the social agent a second asset type. It is the highest
converting format in this trade because it answers "is this car real" better
than any photograph.

### 3.4 Guides per market, in the market's language, from a real shipment
`/news` exists and `ai-growth` can draft. The pattern that ranks is narrower
than a blog: *one guide per route, per quarter, written around a delivery that
actually happened* — port, documents, timings, what the buyer paid the customs
authority (their number, not ours). Each guide links to its model×market pages
and its destination guide, which is how the long tail gets crawled. Dutch,
German, French and Swahili readers have no guide written for them yet.

### 3.5 The enquiry is not the sale — close the loop
`source` tags already record which CTA started an enquiry. Report on it monthly:
enquiries by source page, and what share reached a quotation. If `lhd-hero`
outperforms the card buttons by a wide margin, that is a layout answer, not a
marketing one. This costs one CRM view and no code.

---

## 4. Spend money (only after §1 ships)

### 4.1 Google Ads on intent, not on brands
Start with three exact-match groups, small daily budget, landing on the page
that answers the query — never on `/`:

| Query group | Landing page | Language |
|---|---|---|
| `left hand drive cars from china`, `chinese cars for export` | `/left-hand-drive` | en |
| `импорт авто из китая`, `китайские авто на экспорт` | `/left-hand-drive?lang=ru` | ru |
| `import car from japan to <market>` | `/destinations/<market>` | en |

Measure cost per **quotation**, not per click, using the CRM. Kill any group that
does not produce a quotation in 30 days. Do not bid on "AR7" — you already rank
first for your own name, and paying for it trains the wrong number into the
report.

### 4.2 Backlinks: send the 80 emails
`seo-backlinks.md` lists 80 prospects and says `Contacted: 0`. That is the
cheapest traffic in the document and it is currently worth zero because nobody
sent them. Prioritise, in this order: export/import trade directories (Pakistan,
Kenya, Tanzania, UAE), chamber-of-commerce member lists, logistics and RoRo
blogs that accept a route guide, and Japanese/Chinese dealer associations.

### 4.3 Field performance data
The bundle and CSS budgets are gated in the test suite, but lab numbers are not
field numbers. Add the site to a CrUX-backed dashboard (or read the Core Web
Vitals report in GSC) and check one thing: **LCP on `/inventory/<ref>` on a
mid-range Android over 4G**. If it is above 2.5 s, the next engineering round
goes there instead of anywhere else — this audience is on phones and metered
data.

---

## 5. What not to do

* **No invented numbers.** No duty percentages, no "10,000 cars exported", no
  review stars without a verifiable third party. `CLAIMS-POLICY.md` is tested
  (`test:public-claims`), and a claim that fails it is a liability, not a
  conversion trick.
* **No thin pages.** `MODEL_MARKET_MIN_CARS = 3` exists because a page with one
  car is a doorway page; Google treats it as one. The same gate applies to every
  page proposed in §1 and §3.
* **No bought links, no link exchanges at scale.** One trade-directory listing
  is fine; fifty "SEO packages" are a manual action waiting to happen.
* **Do not machine-translate at runtime.** The dictionaries are hand-written on
  purpose; a runtime translator would undo the quality that was just built and
  break the FOB/CIF/RoRo rule that keeps quotations unambiguous.
* **Do not localize the same page twice.** `applySeo()` has exactly one
  localization path (`SEO_I18N`); §3.1 extends that path with templates rather
  than adding a second mechanism that can disagree with it.

---

## 6. The weekly 15 minutes

| Number | Where | Healthy direction |
|---|---|---|
| Impressions by country | GSC → Performance → Countries | up, and not only Pakistan |
| Clicks by page group (`?lang=`) | GSC → Performance → Pages | ru/ar/ur pages gaining clicks |
| Indexed vs "discovered, not indexed" | GSC → Pages | indexed share rising |
| Enquiries by `source` | CRM | hero + card CTAs producing |
| Quotations sent | CRM | rising per enquiry |
| Alerts signed up | Supabase `stock_alerts` | rising — it is a returning visitor |

If a row does not move for four weeks, the item behind it is wrong; replace it
rather than doubling the budget.

---

## 7. Order of work, if you want one line

1. GSC resubmit + Yandex Webmaster + Google Business Profile (**owner, this week**)
2. Send the six Central-Asian market numbers → I build the China lane (§1)
3. Localized dynamic titles (§3.1)
4. WhatsApp Channel + reviews (§2.3, §2.4)
5. Video walkarounds (§3.3)
6. Paid search, only on the pages from step 2 (§4.1)
