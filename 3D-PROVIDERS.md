# The 3D walkaround: which free service builds it

The walkaround on a vehicle page is **one model of the whole car**, reconstructed
from that car's own photographs. The photographs are sorted by Gemini (the key
the article desk already uses), the four that show front, rear and both sides go
to a free image-to-3D service, and the finished `.glb` is copied into our own
`models3d` bucket because provider download links expire.

Nothing is paid for and nothing needs a card. What each free plan actually gives
you, checked against the vendors' own pages on **29 November 2026**:

| | Meshy | Tripo | Hunyuan3D (Tencent) | Self-hosted TRELLIS 2 |
|---|---|---|---|---|
| Free API | 100 credits/month | 200 credits/month | 200 credits, **one-off** | — |
| Cost per car | ~30 credits | ~30 credits (multiview) | ~25 credits | electricity |
| Cars per month, free | ~3 | ~6 | ~8 once, then paid | unlimited |
| Free licence | **CC BY 4.0 — commercial, credit Meshy** | **public, non-commercial** | Tencent Cloud terms (commercial) | MIT |
| Where the 20-a-day offer is | — | — | the web studio only, no API | — |

So there is no free hosted API that is dramatically bigger than Meshy. The real
limits, in order:

1. **Meshy** (`MESHY_API_KEY`, https://meshy.ai → Settings → API keys) — the one
   to use. 100 credits a month ≈ 3 cars, and it is the only free tier whose
   output a business may sell with (CC BY 4.0, crediting Meshy on the page that
   shows it).
2. **Tripo** (`TRIPO_API_KEY`, https://tripo3d.ai → API keys) — 200 credits a
   month ≈ 6 cars, and it takes named front/left/back/right views, which suits
   our photograph sort exactly. **Its free output is public and non-commercial**,
   so this code refuses to use it until `MODEL3D_ALLOW_NONCOMMERCIAL=1` is set.
   Once Tripo Pro is paid for, the same key works commercially and the flag can
   stay on.
3. **Both at once** — Meshy first, Tripo second, ~9 cars a month free between
   them. `MODEL3D_PROVIDER=tripo` forces one.
4. **Unlimited, free, and ours** — [TRELLIS 2](https://github.com/microsoft/TRELLIS)
   (MIT) or Hunyuan3D 2.1 run on a GPU we control (24 GB VRAM, Linux). That is a
   server bill, not a licence bill, and it is the only genuinely uncapped route.

## Environment variables

| Variable | What it does |
|---|---|
| `MESHY_API_KEY` | first choice; free, CC BY 4.0 output |
| `TRIPO_API_KEY` | second choice; 200 credits, non-commercial output |
| `MODEL3D_PROVIDER` | `meshy` or `tripo` — force one instead of preferring Meshy |
| `MODEL3D_ALLOW_NONCOMMERCIAL` | `1` allows Tripo's non-commercial free output |
| `MODEL3D_MONTHLY_CARS` | override the monthly cap (`MESHY_MONTHLY_CARS` still works) |
| `GEMINI_API_KEY` | sorts the photographs (already set, for the article desk) |

## How cars get models without anyone pressing a button

`.github/workflows/model3d.yml` calls `POST /api/site-content?model3d=auto` daily
at 04:45 UTC with the `GOONET_SYNC_KEY` the importer already holds. That walks
the published stock, advances jobs already in flight (free — the credits were
spent on create), and starts new ones inside the monthly cap. The CRM card has
the same thing as a button: **Build 3D for every car**.

A car with no model says so plainly on its page and offers its photographs. It
never shows a slideshow inside the 3D walkaround.
