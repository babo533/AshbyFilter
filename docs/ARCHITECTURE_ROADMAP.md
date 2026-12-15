# AshbyFilter Catalog Architecture: Option 1 → Option 2 Roadmap

AshbyFilter is intentionally designed in two progressive phases sharing **one normalized multi-ATS job schema** (`src/core/catalog.mjs`) so the Chrome Extension Studio UI and a future standalone web app never need a rewrite.

---

## Phase 1 (Live Now, \$0/mo): Static Pre-Indexed Feed + IndexedDB

1. **Automated Discovery (`scripts/discover-ashby-boards.mjs`):**
   - Queries **Common Crawl CDX** + **Internet Archive Wayback CDX** for `jobs.ashbyhq.com/*` URLs, merges with curated seeds (`src/core/boards.mjs`) and prior verified boards (`data/ashby-boards.json`), and live-verifies every candidate slug against `https://api.ashbyhq.com/posting-api/job-board/<slug>`.
2. **Central Pre-Indexer (`scripts/build-catalog.mjs`):**
   - Runs every 12 hours via `.github/workflows/sync-catalog.yml`.
   - Parses every live posting once centrally using our exact `src/core/experience.mjs` (YOE + Seniority fallback) and `src/core/skills.mjs` (keyword extraction), then outputs 5 gzipped functional shards (`ai-data`, `engineering`, `product-design`, `gtm-ops`, `other`) + `manifest.json` to GitHub Pages (`https://<owner>.github.io/AshbyFilter/catalog/`).
3. **Zero-PII Client Reader (`src/core/idb.mjs` + `src/core/catalog.mjs`):**
   - AshbyFilter Studio syncs the pre-indexed shards into browser **IndexedDB** (unlimited quota, ~40ms local loads) via CORS `fetch()` — requiring **zero new Chrome permissions** and keeping resumes/skills 100% on-device.
   - Live boards the user scans or visits in their browser automatically override older catalog snapshots for those companies.

### Running Phase 1 locally
```bash
# 1. Discover & verify Ashby boards (Common Crawl + Wayback + Ashby API)
node scripts/discover-ashby-boards.mjs --out data/ashby-boards.json

# 2. Build sharded catalog in docs/catalog/
node scripts/build-catalog.mjs --registry data/ashby-boards.json --out-dir docs/catalog

# 3. Serve locally and paste http://localhost:4173 into Studio's Catalog URL input
python3 -m http.server 4173 --directory docs/catalog
```

---

## Phase 2 (Next Step): Hosted Search API + Greenhouse & Lever + Web App

Because every role record in `src/core/catalog.mjs` already carries `ats: 'ashby' | 'greenhouse' | 'lever'` and `queryRemoteSearchApi()` is already wired to the exact same normalized role shape, moving to a hosted search backend is additive:

### 1. Ingestion Workers (reusing `src/core/experience.mjs` & `src/core/skills.mjs`)
- **Ashby:** `GET https://api.ashbyhq.com/posting-api/job-board/<slug>`
- **Greenhouse:** `GET https://boards-api.greenhouse.io/v1/boards/<slug>/jobs?content=true`
- **Lever:** `GET https://api.lever.co/v0/postings/<slug>?mode=json`
- Upsert normalized records into **Postgres** (with GIN indexes on `jd_keywords`, `locations`, `ats`, `min_yoe`, `is_remote`) or **Cloudflare D1 / Meilisearch / Typesense**.

### 2. Search API Contract (already implemented by `queryRemoteSearchApi()` in `src/core/catalog.mjs`)
```http
GET /v1/jobs/search?q=distributed&locations=San+Francisco,Remote&workMode=hybrid&maxYears=5&skills=Python,PyTorch&targetRoles=Applied+AI&ats=ashby,greenhouse,lever&limit=120&offset=0
```
Response:
```json
{
  "total": 1842,
  "generatedAt": "2026-12-15T06:00:00Z",
  "roles": [
    {
      "ats": "ashby",
      "boardKey": "openai",
      "board": "OpenAI",
      "id": "...",
      "title": "Software Engineer",
      "department": "Engineering",
      "location": "San Francisco",
      "secondaryLocations": [],
      "isRemote": false,
      "workplaceType": "Hybrid",
      "url": "https://jobs.ashbyhq.com/openai/...",
      "experience": {
        "kind": "stated",
        "minimum": 3,
        "maximum": 5,
        "filterable": true,
        "evidence": "3-5 years of software engineering experience"
      },
      "jdKeywords": ["Python", "PyTorch", "Kubernetes"],
      "shard": "engineering"
    }
  ]
}
```

### 3. Shared Core for Standalone Web App
- `src/core/` (`experience.mjs`, `skills.mjs`, `profiles.mjs`, `catalog.mjs`, `idb.mjs`, `pdf.mjs`) has **zero `chrome.*` dependencies** — it runs identically inside the Chrome Extension, a Node backend, or a standalone Next.js/Vite web app.
