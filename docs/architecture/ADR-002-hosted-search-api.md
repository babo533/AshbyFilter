# ADR-002: Option 2 Hosted Search API & Multi-ATS Ingestion Service (`server/ingest.mjs`, `server/search-api.mjs`)

- **Status:** Proposed (Approved for Implementation)
- **Date:** 2026-12-23
- **Author:** `architect-agent`
- **Target Consumers:** `developer-agent`, `reviewer-agent`, `qa-agent`
- **Depends On:** [`ADR-001: Multi-ATS Provider Registry`](./ADR-001-multi-ats-provider-registry.md)
- **Related Docs:** [`docs/ARCHITECTURE_ROADMAP.md`](../ARCHITECTURE_ROADMAP.md), [`src/core/catalog.mjs`](../../src/core/catalog.mjs), [`src/core/experience.mjs`](../../src/core/experience.mjs), [`src/core/skills.mjs`](../../src/core/skills.mjs), [`src/providers/registry.mjs`](../../src/providers/registry.mjs)

---

## 1. Context & Problem Statement

AshbyFilter Phase 1 (Option 1) distributes pre-indexed static JSON shards over GitHub Pages into browser IndexedDB. To scale across thousands of **Ashby**, **Greenhouse**, and **Lever** boards without shipping multi-megabyte shards to clients—and to power both Chrome Extension Studio UI (`queryRemoteSearchApi()` in `src/core/catalog.mjs`) and a future standalone web app—we need the **Option 2 Hosted Search API & Multi-ATS Ingestion Service**.

Key constraints:
1. **100% Wire Compatibility with `src/core/catalog.mjs`:** `queryRemoteSearchApi()` already calls `GET <apiBaseUrl>/v1/jobs/search?...` and expects `{ total, generatedAt, roles }` where every role conforms to `normalizeCatalogRole()`. Zero changes to `src/core/catalog.mjs`, `src/core/experience.mjs`, or `src/core/skills.mjs` are permitted.
2. **Zero External Dependencies & Packaging Isolation:** Must run on Node 22 built-ins only (`node:http`, `node:fs/promises`, `node:path`, `node:url`) and live under `server/` so `scripts/package.mjs` (which bundles only `manifest.json`, `icons/`, `fonts/`, `src/`) never includes backend code in the Chrome Web Store zip, and `manifest.json` keeps minimal Chrome permissions (`["storage"]`, `["https://api.ashbyhq.com/*"]`).
3. **Pluggable Storage Architecture:** Ship a fast, deterministic in-memory + optional atomic JSON snapshot `JobStore` (`createMemoryJobStore`) behind an async `JobStore` interface so Postgres / Cloudflare D1 / Meilisearch / Typesense can replace storage later with zero HTTP or ingestion rewrites.

---

## 2. Decision

Create two zero-dependency Node 22 ES modules under `server/`:

1. **`server/ingest.mjs`** — Defines the async `JobStore` contract, implements `createMemoryJobStore`, and exports `ingestBoards()` to fetch, parse, enrich, and idempotently upsert roles across all ATS adapters registered in `src/providers/registry.mjs`.
2. **`server/search-api.mjs`** — Implements `createSearchHandler()` and `createSearchServer()` on `node:http`, serving `GET /v1/jobs/search`, `GET /v1/boards`, `GET /v1/health`, and `OPTIONS` CORS preflight with strict query validation, sliding-window rate limiting, and standardized JSON error semantics.

```mermaid
flowchart LR
  subgraph Upstream ["Public ATS Posting APIs"]
    A["Ashby API"]
    G["Greenhouse API"]
    L["Lever API"]
  end

  subgraph Ingest ["server/ingest.mjs"]
    REG["src/providers/registry.mjs"]
    CORE["src/core/ (experience, skills, catalog — UNCHANGED)"]
    UPS["ingestBoards(): retry/backoff, timeout, 32 MiB cap"]
    UPS --> REG --> CORE
  end

  subgraph Store ["Pluggable Async JobStore"]
    MEM["createMemoryJobStore (Memory + Atomic JSON)"]
    PG["Future: Postgres / D1 / Meilisearch"]
  end

  subgraph API ["server/search-api.mjs (node:http)"]
    RL["Sliding-Window Rate Limiter + CORS"]
    VAL["Strict Query Validator"]
    EP["GET /v1/jobs/search | /v1/boards | /v1/health"]
    RL --> VAL --> EP
  end

  A --> UPS
  G --> UPS
  L --> UPS
  CORE --> MEM
  MEM -. "swap JobStore" .-> PG
  MEM --> EP
  EP -->|"queryRemoteSearchApi()"| CLIENT["Studio Extension UI & Standalone Web App"]
```

---

## 3. Concrete Module & API Contracts

### 3.1 `server/ingest.mjs` — `JobStore` Interface & Multi-ATS Ingestion

#### Exported Symbols

```js
export const DEFAULT_INGEST_TIMEOUT_MS = 12_000;
export const DEFAULT_MAX_RESPONSE_BYTES = 32 * 1024 * 1024; // 32 MiB
export const DEFAULT_MAX_RETRIES = 2; // up to 3 total attempts

export function roleCompositeKey(ats, boardKey, id);
export function createMemoryJobStore(options = {});
export async function ingestBoards(options);
```

#### Canonical Composite Key
Every role is uniquely and idempotently identified by:
```js
roleCompositeKey(ats, boardKey, id) => `${ats.toLowerCase()}:${boardKey.toLowerCase()}:${String(id).trim()}`
```

#### Async `JobStore` Contract

```ts
export interface BoardSummary {
  ats: 'ashby' | 'greenhouse' | 'lever';
  boardKey: string;
  board: string;
  roleCount: number;
  updatedAt: string; // ISO-8601
}

export interface SearchQuery {
  q?: string;
  locations?: string[];
  workMode?: 'any' | 'remote' | 'hybrid' | 'onsite';
  minYears?: number | null;
  maxYears?: number | null;
  skills?: string[];
  targetRoles?: string[];
  ats?: ('ashby' | 'greenhouse' | 'lever')[];
  board?: string | null;
  limit: number;
  offset: number;
}

export interface SearchPage {
  total: number;
  generatedAt: string;
  roles: CatalogRoleRecord[];
}

export interface JobStore {
  upsertBoardRoles(
    ats: string,
    boardKey: string,
    boardDisplay: string,
    roles: CatalogRoleRecord[],
    syncedAt?: string,
  ): Promise<{ upserted: number; removed: number; totalForBoard: number }>;

  search(query: SearchQuery): Promise<SearchPage>;

  listBoards(filter?: { ats?: string[] }): Promise<{
    total: number;
    generatedAt: string;
    boards: BoardSummary[];
  }>;

  stats(): Promise<{
    totalRoles: number;
    totalBoards: number;
    byAts: Record<string, { boards: number; roles: number }>;
    updatedAt: string | null;
  }>;

  load?(): Promise<void>;
  flush?(): Promise<void>;
}
```

#### `createMemoryJobStore({ filePath = null, initialRoles = [], now = () => new Date().toISOString() } = {})`
- **Idempotent Board Reconciliation (`upsertBoardRoles`):**
  1. Validates and normalizes each role via `normalizeCatalogRole(role, { ats, board: boardDisplay, boardKey })` (skipping `null` records).
  2. Deduplicates incoming roles by `roleCompositeKey(ats, boardKey, role.id)`.
  3. Replaces the active set for `(ats, boardKey)`: inserts/updates all current postings and removes postings previously stored for `(ats, boardKey)` that are no longer present in the new snapshot. Returns `{ upserted, removed, totalForBoard }`.
  4. Updates `BoardSummary` for `${ats}:${boardKey}` (if `totalForBoard === 0`, sets `roleCount: 0` or prunes empty board consistently—keep `BoardSummary` with `roleCount: 0` when explicitly synced or prune; preferred: store `BoardSummary` only when `totalForBoard > 0`, deleting board entry when a board has `0` active roles so `/v1/boards` lists only active boards with open roles).
  5. Re-running `upsertBoardRoles` with the same payload produces zero duplicates and identical `totalRoles`.
- **Optional Atomic Disk Persistence (`filePath`):**
  - `load()`: reads JSON `{ schemaVersion: 1, updatedAt, boards, roles }` from `filePath` if it exists (treats `ENOENT` as empty store; throws on corrupted JSON).
  - `flush()`: serializes snapshot and writes atomically (`${filePath}.tmp.<pid>.<ts>` → `rename(tmp, filePath)`) so a crash mid-write never corrupts the index.
- **Filtering & Deterministic Ranking (`search`):**
  - **`ats`**: if non-empty, `atsSet.has(role.ats)`.
  - **`board`**: if provided, `role.boardKey === board.toLowerCase()`.
  - **`workMode` & `locations`**: delegate directly to `matchJobLocation(role.location, locations, { secondaryLocations: role.secondaryLocations, isRemote: role.isRemote, workplaceType: role.workplaceType, workMode })` from **`src/core/skills.mjs`** (`result.passes === true`). This guarantees 100% parity with Studio's Bay Area / NYC / Seattle / DC / Remote alias rules and `remote | hybrid | onsite` semantics.
  - **`maxYears`**: exclude only roles where `role.experience.filterable === true && typeof role.experience.minimum === 'number' && role.experience.minimum > maxYears` (exact parity with `assessExperience()` in `src/core/experience.mjs`).
  - **`minYears`**: require `typeof role.experience.minimum === 'number' && role.experience.minimum >= minYears`.
  - **`skills`**: case-insensitive set match against `role.jdKeywords` (AND/OR semantics: match if role contains **at least one** requested skill, and add `+10` score per matched skill so multi-skill matches rank first).
  - **`targetRoles`**: case-insensitive phrase match against `${role.title} ${role.department}` (match if **at least one** target role matches; `+15` score per match).
  - **`q`**: split on whitespace into lowercase tokens (up to 10 tokens); **every** token must appear in the role's searchable haystack (`title`, `department`, `board`, `location`, `secondaryLocations`, `jdKeywords`); add `+5` score per token match in `title`.
  - **Deterministic Sort & Pagination:** sort matched roles by `score DESC`, then `boardKey ASC`, then `title ASC`, then `id ASC`. Return `{ total: matched.length, generatedAt: updatedAt || now(), roles: matched.slice(offset, offset + limit) }`.

#### `ingestBoards(options)` Specification

```js
await ingestBoards({
  boards,               // Array<{ ats?: 'ashby'|'greenhouse'|'lever', slug: string, name?: string }>
  store,                // JobStore (required)
  registry = null,      // Optional registry object with getProvider(); defaults to src/providers/registry.mjs
  fetchImpl = globalThis.fetch,
  concurrency = 6,      // Clamped to 1..20
  timeoutMs = DEFAULT_INGEST_TIMEOUT_MS,
  maxBytes = DEFAULT_MAX_RESPONSE_BYTES,
  maxRetries = DEFAULT_MAX_RETRIES,
  retryBaseDelayMs = 400,
  sleepImpl = ms => new Promise(resolve => setTimeout(resolve, ms)),
  now = () => new Date().toISOString(),
});
```

Per-board execution flow:
1. Normalize `ats = String(entry?.ats || 'ashby').trim().toLowerCase()`, `slug = String(entry?.slug || '').trim()`, `displayName = String(entry?.name || slug).trim()`.
2. Resolve `provider = (registry?.getProvider ?? getProvider)(ats)`. If `null`, record error `{ ats, slug, code: 'UNKNOWN_PROVIDER', message }` and continue.
3. Build endpoint `url = provider.apiUrl(slug)` inside `try/catch` (errors record `{ ats, slug, code: 'INVALID_SLUG', message }`).
4. Fetch `url` with `{ credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(timeoutMs) }`:
   - Retry up to `maxRetries` times ONLY on HTTP `429`, HTTP `5xx`, or network/timeout exceptions.
   - Exponential backoff: `retryBaseDelayMs * (2 ** attempt)` (if `429` includes numeric `Retry-After`, respect it capped at `10_000` ms).
   - Do **NOT** retry non-`429` `4xx` responses (e.g., `404` board not found) or response-size-exceeded errors.
   - Enforce `maxBytes` cap: stream `response.body.getReader()` if available, canceling reader immediately on overflow (`RESPONSE_TOO_LARGE`); if a mock `Response` lacks `.body`, measure `Buffer.byteLength(text, 'utf8')` against `maxBytes`.
5. Parse JSON and invoke `provider.listedJobs(payload, slug)`.
6. Enrich every listing with **untouched** `src/core/`:
   ```js
   const experience = extractExperience(job.description, { title: job.title });
   const jdKeywords = extractJobKeywords(job.description);
   const role = normalizeCatalogRole(
     { ...job, experience, jdKeywords },
     { ats: provider.id, board: displayName, boardKey: slug.toLowerCase() },
   );
   ```
7. Upsert into store: `await store.upsertBoardRoles(provider.id, slug.toLowerCase(), displayName, roles, syncedAt)`.
   - **Failure Safety:** If fetch/parse fails for a board, do **NOT** call `upsertBoardRoles` so existing stored roles for that board are preserved rather than wiped during transient upstream outages.
8. If `typeof store.flush === 'function'` and at least one board succeeded, call `await store.flush()`.
9. Return:
   ```js
   {
     ok: succeededBoards > 0 || boards.length === 0,
     generatedAt,
     totalBoards: boards.length,
     succeededBoards,
     failedBoards,
     totalRoles,
     upserted,
     removed,
     results, // Array<{ ats, boardKey, board, roles, upserted, removed }>
     errors,  // Array<{ ats, slug, code, status?, message }>
   }
   ```

---

### 3.2 `server/search-api.mjs` — HTTP Search API Contract

#### Exported Symbols

```js
export const MAX_SEARCH_LIMIT = 250;
export const DEFAULT_SEARCH_LIMIT = 120;
export const MAX_SEARCH_OFFSET = 100_000;
export const MAX_REQUEST_URL_LENGTH = 2048;

export function parseSearchParams(searchParams);
export function createRateLimiter(options = {});
export function createSearchHandler(options);
export function createSearchServer(options);
```

- `createSearchServer({ store, corsOrigin = '*', rateLimit = { windowMs: 60_000, maxRequests: 120 }, trustProxy = false, now = () => Date.now(), version = '1.0.0' })` returns a standard `node:http.Server` wrapping `createSearchHandler(...)`.
- CLI entrypoint (when executed directly via `node server/search-api.mjs`): supports `--host` (default `127.0.0.1`), `--port` (default `8787`), `--store` (optional JSON snapshot path loaded via `store.load()`).

#### Endpoints

| Method & Path | Purpose | Success Response |
| :--- | :--- | :--- |
| `OPTIONS *` | CORS preflight | `204 No Content` with CORS headers |
| `GET /v1/health` | Liveness + index stats | `200 OK` `{ ok: true, service: 'ashbyfilter-search-api', version, uptimeSec, totalRoles, totalBoards, byAts, updatedAt }` |
| `GET /v1/boards` | List indexed boards (optional `?ats=ashby,greenhouse`) | `200 OK` `{ total, generatedAt, boards: BoardSummary[] }` |
| `GET /v1/jobs/search` | Multi-ATS role search (100% compatible with `queryRemoteSearchApi()`) | `200 OK` `{ total, generatedAt, roles: CatalogRoleRecord[] }` |

#### `GET /v1/jobs/search` Query Parameter Validation (`parseSearchParams`)

| Param | Type & Bounds | Validation Rule & Error Behavior |
| :--- | :--- | :--- |
| `q` | string, `<= 120` chars | Trimmed; `> 120` chars → `400 INVALID_PARAM` |
| `locations` | comma-separated, `<= 12` items, each `<= 60` chars | Trimmed non-empty items; `> 12` items or item `> 60` chars → `400 INVALID_PARAM` |
| `workMode` | `'any' \| 'remote' \| 'hybrid' \| 'onsite'` | Case-insensitive; default `'any'`; unknown value → `400 INVALID_PARAM` |
| `minYears` | number in `[0, 30]` | Must match `/^\d+(?:\.\d+)?$/` and be `<= 30`; invalid → `400 INVALID_PARAM` |
| `maxYears` | number in `[0, 30]` | Must match `/^\d+(?:\.\d+)?$/` and be `<= 30`; if both `minYears` & `maxYears` set and `minYears > maxYears` → `400 INVALID_PARAM` |
| `skills` | comma-separated, `<= 25` items, each `<= 48` chars | Trimmed non-empty items; `> 25` items or item `> 48` chars → `400 INVALID_PARAM` |
| `targetRoles` | comma-separated, `<= 8` items, each `<= 64` chars | Trimmed non-empty items; `> 8` items or item `> 64` chars → `400 INVALID_PARAM` |
| `ats` | comma-separated subset of `ashby,greenhouse,lever` | Lowercased; any unrecognized ATS → `400 INVALID_PARAM` |
| `board` | slug matching `/^[a-z0-9][a-z0-9._-]{0,99}$/i` | Normalized lowercase; invalid format → `400 INVALID_PARAM` |
| `limit` | integer in `[1, 250]` | Must match `/^\d+$/`; default `120`; `< 1` or `> 250` or non-integer → `400 INVALID_PARAM` |
| `offset` | integer in `[0, 100000]` | Must match `/^\d+$/`; default `0`; `< 0` or `> 100000` or non-integer → `400 INVALID_PARAM` |

Unrecognized query keys are safely ignored for forward compatibility. Request URLs exceeding `MAX_REQUEST_URL_LENGTH` (`2048` chars) return `400` (`URL_TOO_LONG`).

#### Error Response Schema

Every `4xx` / `5xx` response returns JSON with `Content-Type: application/json; charset=utf-8` and `Cache-Control: no-store`:

```json
{
  "error": {
    "code": "INVALID_PARAM",
    "message": "Parameter \"limit\" must be an integer between 1 and 250."
  }
}
```

| Status | `error.code` | When |
| :--- | :--- | :--- |
| `400` | `INVALID_PARAM` / `URL_TOO_LONG` | Invalid query parameter or URL > 2048 chars |
| `404` | `NOT_FOUND` | Unknown path |
| `405` | `METHOD_NOT_ALLOWED` | Method other than `GET` or `OPTIONS` (sets `Allow: GET, OPTIONS`) |
| `429` | `RATE_LIMITED` | Sliding-window limit exceeded (sets `Retry-After` in seconds) |
| `500` | `INTERNAL_ERROR` | Unexpected failure (never leaks stack traces) |

#### Security, CORS & Rate-Limiting Controls

1. **CORS & Security Headers** on every response:
   - `Access-Control-Allow-Origin: <corsOrigin>` (default `'*'`)
   - `Access-Control-Allow-Methods: GET, OPTIONS`
   - `Access-Control-Allow-Headers: Content-Type, Accept`
   - `X-Content-Type-Options: nosniff`
   - `Cache-Control: public, max-age=30` on `200` `/v1/jobs/search` and `/v1/boards`; `Cache-Control: no-store` on `/v1/health` and errors.
2. **Sliding-Window Per-IP Rate Limiter (`createRateLimiter`):**
   - Configurable `{ windowMs = 60_000, maxRequests = 120, maxTrackedIps = 10_000, now = () => Date.now() }` (can be disabled with `rateLimit: null` or `maxRequests: 0`).
   - Keyed by `req.socket.remoteAddress` (or first `X-Forwarded-For` IP ONLY when `trustProxy: true`).
   - Prunes expired timestamps per request and evicts oldest IP entry when `trackedIps > maxTrackedIps` to prevent unbounded memory growth.
   - Applies to `GET` requests (not `OPTIONS` preflight); emits `X-RateLimit-Limit`, `X-RateLimit-Remaining`, and `Retry-After` on `429`.

---

## 4. Scalability, Latency SLOs & Storage Migration Path

### Latency SLOs (Single Node 22 Process, In-Memory Store ≤ 50,000 Roles)

| Endpoint | p50 Target | p95 Target | p99 Target |
| :--- | :--- | :--- | :--- |
| `GET /v1/health` | < 2 ms | < 5 ms | < 15 ms |
| `GET /v1/boards` | < 5 ms | < 15 ms | < 30 ms |
| `GET /v1/jobs/search` | < 25 ms | < 80 ms | < 150 ms |

### Swapping `JobStore` for Postgres / Cloudflare D1 / Meilisearch

Because `ingestBoards` and `createSearchServer` depend solely on the async `JobStore` interface:
- **Postgres:** Create table `job_roles (ats TEXT, board_key TEXT, id TEXT, title TEXT, department TEXT, location TEXT, secondary_locations TEXT[], is_remote BOOLEAN, workplace_type TEXT, employment_type TEXT, url TEXT, exp_minimum REAL, exp_maximum REAL, exp_filterable BOOLEAN, experience_json JSONB, jd_keywords TEXT[], shard TEXT, updated_at TIMESTAMPTZ, PRIMARY KEY (ats, board_key, id))` with GIN indexes on `jd_keywords` & `secondary_locations` and B-tree index on `(ats, board_key, exp_minimum, is_remote)`. Implement `createPostgresJobStore(pool)` conforming to `JobStore`.
- **Cloudflare D1 / Meilisearch / Typesense:** Implement the same 4 async `JobStore` methods (`upsertBoardRoles`, `search`, `listBoards`, `stats`) and pass the instance to `ingestBoards` and `createSearchServer`.

---

## 5. Implementation Plan & Test Requirements (`developer-agent`)

### Implementation Files
1. **Create `server/ingest.mjs`** — `roleCompositeKey`, `createMemoryJobStore`, `ingestBoards` (zero external deps, reuses `src/providers/registry.mjs` and untouched `src/core/{experience,skills,catalog}.mjs`).
2. **Create `server/search-api.mjs`** — `parseSearchParams`, `createRateLimiter`, `createSearchHandler`, `createSearchServer`, and direct CLI runner.
3. **Do NOT modify:** `src/core/catalog.mjs`, `src/core/experience.mjs`, `src/core/skills.mjs`, `manifest.json`, or `scripts/package.mjs`.

### Required Automated Contract & Integration Tests (`tests/search-api.test.mjs`)
Using `node:test` and `node:assert/strict`:
1. **Multi-ATS Ingestion & Idempotency:** `ingestBoards()` ingests mock Ashby, Greenhouse, and Lever payloads through `src/providers/registry.mjs`, verifies experience & keyword enrichment via `src/core/`, confirms re-ingesting the same snapshots creates zero duplicates, and confirms removed postings are pruned while failed board fetches preserve prior snapshots.
2. **Retry, Timeout & Size Cap Resilience:** Retries `429` / `503` with injectable `sleepImpl` backoff, does not retry `404`, and rejects responses exceeding `maxBytes`.
3. **Snapshot Persistence:** `createMemoryJobStore({ filePath })` persists via `flush()` and reloads cleanly via `load()` in a fresh store instance (using a temporary directory).
4. **Health & Boards Endpoints:** `GET /v1/health` and `GET /v1/boards` (including `?ats=greenhouse`) return exact JSON contracts, CORS headers, and `X-Content-Type-Options: nosniff`.
5. **Search Filtering Parity:** Tests `ats`, `board`, `q`, `locations` (including Bay Area alias matching), `workMode` (`remote`, `hybrid`, `onsite`), `maxYears`, `minYears`, `skills`, `targetRoles`, and combined multi-filter queries.
6. **Deterministic Pagination:** Verifies `total`, `limit`, and `offset` produce stable, non-overlapping pages.
7. **Strict Validation & HTTP Error Contracts:** Verifies `400 INVALID_PARAM` for out-of-range `limit` (`0`, `251`, `abc`), negative `offset`, unknown `ats`, unknown `workMode`, `minYears > maxYears`, invalid `board`, oversized `q`; `404 NOT_FOUND`; `405 METHOD_NOT_ALLOWED` on `POST`; `204` on `OPTIONS` preflight.
8. **Sliding-Window Rate Limiting:** Using injectable `now` clock, verifies requests succeed up to `maxRequests`, next request returns `429 RATE_LIMITED` with `Retry-After`, and requests succeed again once `windowMs` elapses.
9. **End-to-End `queryRemoteSearchApi()` Integration:** Starts `createSearchServer` on `127.0.0.1:0` and calls the real `queryRemoteSearchApi()` from `src/core/catalog.mjs` over HTTP, asserting exact normalized role output, `total`, and `generatedAt`.
