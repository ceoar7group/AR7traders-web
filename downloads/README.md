# AR7 Traders — downloadable tools

Three self-contained files. Each one is a single Node script: download it, run
`node <file> --help`, and it works. No `npm install`, no database, no build
step — only Node 20 or newer.

| File | What it does | Size |
| --- | --- | --- |
| [`car-scraper.mjs`](./car-scraper.mjs) | Crawls a car listing site (goo-net Exchange by default) and exports every car — stock number, make, model, year, mileage, price in JPY **and** USD, full photo gallery, specification — to JSON + CSV. Quality gate, honest skipping, resumable pages. | ~120 KB |
| [`machinery-scraper.mjs`](./machinery-scraper.mjs) | Crawls supplier machinery listings (or any list of product URLs you supply) and exports machines — type, brand, model, year, hours, indicative FOB price, photos with a recorded rights basis — to JSON + CSV. Reads robots.txt first and paces every request. | ~82 KB |
| [`social-media-agents.mjs`](./social-media-agents.mjs) | The social media AI agent: drafts captions for Facebook, Instagram, TikTok, LinkedIn, YouTube and WhatsApp from a real stock record (cars **and** machines), holds them in a local approval queue, and publishes only approved drafts to channels that are actually connected. | ~66 KB |

## Quick start

```bash
# cars (writes ./ar7-car-export/cars-YYYY-MM-DD.json + .csv)
node car-scraper.mjs --pages 2 --max-cars 40

# machinery (writes ./ar7-machinery-export/machines-YYYY-MM-DD.json + .csv)
node machinery-scraper.mjs --category excavators --limit 8
# …or any other supplier site, from a list of product URLs:
node machinery-scraper.mjs --links suppliers.txt --limit 12

# social posts from what the scrapers just wrote
node social-media-agents.mjs generate 2 --stock ar7-car-export/cars-latest.json
node social-media-agents.mjs list
node social-media-agents.mjs show <draft-id>
node social-media-agents.mjs approve <draft-id> --by "Owner"
node social-media-agents.mjs export captions.csv
```

## The guide inside each file

Porting a scraper to a different website is the part that usually costs days.
Each file opens with a guide, written for that file:

- **car-scraper.mjs** — the adapter contract (`parseListing` / `parseDetail` /
  `pageUrl` / `quality`), a worked example adapter for a made-up site, and the
  rules that keep a crawler un-blocked.
- **machinery-scraper.mjs** — the two porting routes (`--links` for any supplier
  today, or a first-class crawl source), plus robots/pacing/photo-rights rules.
- **social-media-agents.mjs** — how to add a channel (six steps), swap the AI
  provider, point it at another stock source, schedule it, and the content
  rules that must not be broken (no invented facts, indicative-FOB wording).

Search for `PORTING THIS SCRAPER` (cars, machinery) or `EXTENDING IT`
(social) near the top of each file.

## Where these files come from

They are **builds of the code that runs on ar7traders.com**, so they cannot
drift from production without the build being re-run:

| File | Built from |
| --- | --- |
| car-scraper.mjs | `scripts/goonet-core.mjs` (the live Goo-net importer core, used by `api/goonet-sync.js`) + `scripts/deliverables/car-scraper.entry.mjs` (CLI, export, adapter loader) |
| machinery-scraper.mjs | `api/_machinery-scraper.js`, `api/_machinery-import.js`, `src/machinery-source.js` (unchanged) + `scripts/deliverables/machinery-scraper.entry.mjs` (CLI, export, local stand-in for the database) |
| social-media-agents.mjs | caption templates, prompts and publishers copied from `api/_agents.js`, playbooks from `src/social-playbooks.js`, client from `api/_gemini.js` + `scripts/deliverables/social-agents.entry.mjs` (local queue, CLI) |

Rebuild after changing the scrapers or the agent:

```bash
npm run deliverables:build     # writes the three files in this folder
npm run test:deliverables      # runs each file offline and checks its output
```

`test:deliverables` is part of `npm test`, so a change that breaks a shipped
file fails CI.

## Honesty rules the tools keep

- A value the page does not state is `null`. No model year, hour meter, price
  or mileage is ever invented.
- Source prices keep their currency (JPY cars, USD machines). Machines are
  quoted as **indicative FOB, confirmed by quotation** — in the CSV, the JSON
  and every caption.
- Every skip is reported with its reason, so a thin run explains itself.
- Social drafts are text until a person approves them; publishing also needs
  the autopublish switch and `--confirm`.
- Photographs are referenced from the source and carry a recorded rights basis;
  nothing is re-hosted without the licence for it.
