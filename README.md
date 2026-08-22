# Poke Meta Analyzer

Generate **anti-meta VGC team reports** on demand: pick the teams you want to
beat (from live tournament stats or your own pokepastes), then get a set of
built-to-beat-them teams with pokepastes, pilot guides, matchup analysis and
weaknesses.

Built for **Pokémon Champions · Regulation M-B** (doubles, Level 50, Megas,
no Tera). The data layer is regulation-aware, so adding a future regulation is
just a data file.

## Architecture

A deterministic "facts engine" + an LLM "synthesis" step on top.

```
INPUT  → pick teams (LabMaus / your pokepastes)
  │
  ├─ STAGE 1 · Ingest        deterministic — fetch + parse teams & usage
  ├─ STAGE 2 · Threat model  deterministic — top threats + archetypes
  ├─ STAGE 3 · Counter matrix deterministic — type/coverage + damage calcs
  ├─ STAGE 4 · Team builder   pluggable — currently LLM synthesis seeded by Stage 3
  └─ STAGE 5 · Render         deterministic — pokepaste + markdown report
```

Every seam is pluggable behind a small interface:

| Seam      | Interface                | Implementations |
|-----------|--------------------------|-----------------|
| Meta data | `MetaProvider`           | `LabMausProvider`, `PikalyticsProvider`, `PokepasteProvider` |
| Team build| `TeamBuilder`            | `LLMTeamBuilder` (+ future solvers) |
| LLM       | `LLMClient`              | `OpenAICompatClient` (opencode/OpenAI/Ollama/…) |
| Reference | `RefStore` (data files)  | Showdown snapshot + Serebii Champions scraper + Pikalytics usage snapshot |

## Getting started

### Backend (FastAPI)

```bash
cd backend
python3 -m venv .venv && .venv/bin/pip install -e ".[dev]"

# (first time) snapshot reference data — Showdown stats/moves/typechart +
# Champions mega stats from Serebii + item/move legality lists
.venv/bin/python -m scripts.snapshot_refs
.venv/bin/python -m scripts.scrape_serebii
.venv/bin/python scripts/build_legality_refs.py

# (first time) Pikalytics usage snapshot — per-Pokémon meta usage (moves/
# abilities/items/EV spread). list_legal_moves ranks by actual usage from this.
.venv/bin/python -m scripts.snapshot_pikalytics   # default regulation, top 50

# configure your LLM (use your opencode subscription key)
cp .env.example .env   # set PMA_LLM_BASE_URL / PMA_LLM_API_KEY / PMA_LLM_MODEL

.venv/bin/uvicorn app.main:app --reload --port 8145
```

### Frontend (React + Vite)

```bash
cd frontend
npm install
npm run dev   # http://localhost:5173 (proxies /api to :8145)
```

### Tests

```bash
cd backend && .venv/bin/python -m pytest -q
```

## API

| Endpoint | Purpose |
|----------|---------|
| `POST /api/providers` | list providers & builders |
| `POST /api/providers/teams` | top teams from a provider |
| `POST /api/providers/parse-paste` / `fetch-paste` | parse a pokepaste |
| `POST /api/analyze` | build threat model + counter matrix (deterministic) |
| `POST /api/build` | SSE stream → built teams + report |
| `POST /api/refine/chat` | one turn of the refining chat → revised (legal) team + reply |
| `GET /api/health` | health check |

## Data model

- `Pokemon` / `Team` — structured sets (item/ability/nature/EVs/IVs/moves)
- `ThreatModel` — top threats × most common sets + archetypes
- `CounterMatrix` — per-threat ranked counters with justifying calcs
- `ProposedTeam` — team + pilot guide + leads + matchups + weaknesses

## Adding a regulation

Add `backend/app/data/regulations/<id>.json` (rules + optional roster) and
refresh `data/refs/` snapshots. Because the engine reads everything by ID
(type chart, stats, moves, abilities), new mons/moves/abilities work without
code changes. Brand-new *mechanics* (e.g. a Dynamax-like rule) need a small
engine change.