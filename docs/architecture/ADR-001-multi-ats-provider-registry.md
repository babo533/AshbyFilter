# ADR-001: Multi-ATS Provider Registry (`src/providers/registry.mjs`)

- **Status:** Proposed (Approved for Implementation)
- **Date:** 2026-12-23
- **Author:** `architect-agent`
- **Target Consumers:** `developer-agent`, `reviewer-agent`, `qa-agent`
- **Related Docs:** [`docs/ARCHITECTURE_ROADMAP.md`](../ARCHITECTURE_ROADMAP.md), [`src/core/catalog.mjs`](../../src/core/catalog.mjs), [`src/providers/ashby.mjs`](../../src/providers/ashby.mjs), [`src/background.mjs`](../../src/background.mjs)

---

## 1. Context & Problem Statement

AshbyFilter already ships a provider-agnostic normalized role schema in `src/core/catalog.mjs` (`normalizeCatalogRole`, `CATALOG_SHARDS`, `queryRemoteSearchApi`) where every role record carries `ats: 'ashby' | 'greenhouse' | 'lever'`, and deterministic plain-text parsers in `src/core/experience.mjs` and `src/core/skills.mjs` that have zero `chrome.*` dependencies.

However, provider discovery, URL routing, API endpoint construction, and response parsing are currently hardcoded to Ashby:

1. `src/background.mjs` imports `{ fetchListedJobs, routeFromUrl }` directly from `src/providers/ashby.mjs`, manually strips `https://jobs.ashbyhq.com/` inside `ashbyfilter:scan-boards`, and keys its in-memory `cache` and `pending` maps solely by `board.toLowerCase()` (which would collide if two ATS providers share a company slug such as `stripe`).
2. `src/providers/ashby.mjs` has no declarative provider descriptor or standalone `apiUrl(board)` export, forcing `scripts/build-catalog.mjs` to duplicate the `https://api.ashbyhq.com/posting-api/job-board/<slug>` URL template.
3. There is no shared contract or registry for plugging in **Greenhouse** (`boards-api.greenhouse.io`) and **Lever** (`api.lever.co`) for Option 1 static pre-indexing, Option 2 hosted `GET /v1/jobs/search` ingestion, and a future standalone web app.

We need a lightweight, zero-dependency, runtime-agnostic **Multi-ATS Provider Registry** at `src/providers/registry.mjs` that decouples routing and ingestion from any single ATS while preserving 100% backward compatibility with existing Ashby code and keeping Chrome extension permissions strictly minimal.

---

## 2. Decision

Introduce `src/providers/registry.mjs` defining a canonical `ProviderAdapter` contract and a validated registry API (`createProviderRegistry`, `registerProvider`, `getProvider`, `listProviders`, `detectProviderFromUrl`, `routeFromAnyUrl`), pre-registering the existing Ashby adapter (`ashbyProvider` exported from `src/providers/ashby.mjs`).

---

## 3. Concrete API & Module Contracts

### 3.1 Runtime-Agnostic `ProviderAdapter` Interface

Every ATS adapter registered in `src/providers/registry.mjs` MUST have **zero `chrome.*` globals**, **zero DOM APIs** (`window`, `document`, `DOMParser`), and **zero `node:*` imports**, and MUST conform to:

```ts
export interface ProviderRoute {
  kind: 'board' | 'job';
  board: string;          // Non-empty slug preserving URL casing (boardKey = board.toLowerCase())
  jobId: string | null;   // null when kind === 'board'; non-empty normalized ID when kind === 'job'
}

export interface ResolvedRoute extends ProviderRoute {
  providerId: string;     // Canonical lowercase provider ID (e.g., 'ashby', 'greenhouse', 'lever')
}

export interface ProviderJobRecord {
  id: string;                   // Unique posting ID within the board
  title: string;                // Normalized, max 140 chars
  location: string;             // Primary display location, max 90 chars
  secondaryLocations: string[]; // Up to 6 cleaned location strings
  isRemote: boolean;
  workplaceType: string;        // e.g., 'Remote' | 'Hybrid' | 'OnSite' | '', max 24 chars
  department: string;           // Normalized, max 64 chars
  employmentType: string;       // Normalized, max 32 chars
  jobUrl: string;               // Canonical https:// posting URL
  description: string;          // Plain text (any ATS HTML decoded & stripped inside listedJobs)
}

export interface ProviderAdapter {
  readonly id: string;                 // Matches /^[a-z][a-z0-9-]{1,31}$/
  readonly label: string;              // Non-empty display name, 1..64 chars
  readonly hosts: readonly string[];   // Non-empty frozen list of lowercase exact hostnames
  readonly boardUrlPattern: RegExp;    // RegExp instance matching top-level board URLs
  boardFromUrl(url: string): string | null;
  routeFromUrl(url: string): ProviderRoute | null;
  apiUrl(board: string): string;       // Returns validated https:// endpoint; throws Error on invalid slug
  listedJobs(payload: unknown, board: string): ProviderJobRecord[];
  fetchListedJobs?(board: string): Promise<ProviderJobRecord[]>; // Optional transport helper
}
```

> **Design Note (HTML → Plain Text Responsibility):** `src/core/experience.mjs` and `src/core/skills.mjs` expect plain text in `job.description`. Each ATS adapter MUST normalize raw HTML or structured list sections into plain text inside `listedJobs(payload, board)` using deterministic string/regex helpers (no DOM APIs).

---

### 3.2 `src/providers/registry.mjs` Exports & Semantics

#### Exported Symbols

```js
export const PROVIDER_ID_PATTERN = /^[a-z][a-z0-9-]{1,31}$/;
export const MAX_URL_LENGTH = 2048;

export function createProviderRegistry(initialProviders = []);
export function registerProvider(provider);
export function getProvider(id);
export function listProviders();
export function detectProviderFromUrl(url);
export function routeFromAnyUrl(url);
```

- `createProviderRegistry(initialProviders = [])` returns an isolated registry instance `{ registerProvider, getProvider, listProviders, detectProviderFromUrl, routeFromAnyUrl }` so unit tests and custom server pipelines can register test or subset providers without mutating module-level state.
- The module creates a default singleton registry pre-populated with `[ashbyProvider]` imported from `./ashby.mjs` and exports its bound methods as the top-level functions.

#### Validation & Error Semantics

| Function | Behavior & Validation Rules | Failure / Edge Semantics |
| :--- | :--- | :--- |
| `registerProvider(provider)` | Validates: (1) `provider` is a non-null object; (2) `id` is a string matching `PROVIDER_ID_PATTERN` (strictly lowercase); (3) `id` is not already registered; (4) `label` is a non-empty trimmed string (`<= 64` chars); (5) `hosts` is a non-empty array of unique lowercase hostnames matching `/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/` (no scheme, port, path, uppercase, or wildcards) and none of `hosts` are already owned by another registered provider; (6) `boardUrlPattern instanceof RegExp`; (7) `boardFromUrl`, `routeFromUrl`, `apiUrl`, `listedJobs` are functions; (8) if `fetchListedJobs !== undefined`, it must be a function. Stores and returns an `Object.freeze()` copy with frozen `hosts`. | Throws `TypeError` for invalid types/missing fields or `Error` for duplicate `id` / duplicate `host` / invalid format. Never mutates registry state on error (atomic check-before-insert). |
| `getProvider(id)` | Accepts a string `id`, normalizes `id.trim().toLowerCase()`, and returns the frozen `ProviderAdapter` from an O(1) `Map`. | Returns `null` for non-strings, empty strings, or unregistered IDs. Never throws. |
| `listProviders()` | Returns a fresh frozen array `Object.freeze([...providersById.values()])` in registration order. | Never exposes internal `Map` or mutable array references. |
| `detectProviderFromUrl(url)` | Runs `parseSafeHttpsUrl(url)`: requires `typeof url === 'string'`, `url.length <= MAX_URL_LENGTH`, valid `new URL(url)`, `parsed.protocol === 'https:'`, `!parsed.username && !parsed.password`, and `parsed.port === ''`. Looks up `parsed.hostname.toLowerCase()` in an O(1) `hostToProvider` Map and returns the matching frozen `ProviderAdapter`. | Returns `null` on invalid URL, `http:`, `javascript:`, `data:`, embedded credentials, non-default port, spoofed subdomain (`jobs.ashbyhq.com.evil.com`), or unknown host. Never throws. |
| `routeFromAnyUrl(url)` | Calls `detectProviderFromUrl(url)`. If found, calls `provider.routeFromUrl(url)` inside a defensive guard and validates the result: non-null object with `kind === 'board' \|\| kind === 'job'`, non-empty string `board`, and `(kind === 'board' ? jobId === null : typeof jobId === 'string' && jobId.length > 0)`. Returns `{ providerId: provider.id, kind: route.kind, board: route.board, jobId: route.jobId }`. | Returns `null` if no provider matches, `routeFromUrl` returns `null`/malformed data, or throws. Always returns a plain JSON-serializable object (zero functions/RegExps — safe for MV3 `chrome.runtime` structured clone). |

---

### 3.3 Backward-Compatible Updates to `src/providers/ashby.mjs`

All existing named exports MUST remain 100% unchanged in signature and behavior:
- `routeFromUrl(value)`
- `boardFromUrl(value)`
- `listedJobs(payload, board)`
- `fetchListedJobs(board)`

Add two additive exports:

```js
export function apiUrl(board) {
  if (typeof board !== 'string' || !boardRoute.test('/' + board) || board.includes('/')) {
    throw new Error('Invalid board');
  }
  return 'https://api.ashbyhq.com/posting-api/job-board/' + encodeURIComponent(board);
}

export const ashbyProvider = Object.freeze({
  id: 'ashby',
  label: 'Ashby',
  hosts: Object.freeze(['jobs.ashbyhq.com']),
  boardUrlPattern: /^https:\/\/jobs\.ashbyhq\.com\/([a-z0-9][a-z0-9._-]{0,99})\/?$/i,
  boardFromUrl,
  routeFromUrl,
  apiUrl,
  listedJobs,
  fetchListedJobs,
});
```

`fetchListedJobs(board)` should call `apiUrl(board)` internally so URL construction and board-slug validation live in one place.

---

### 3.4 Wiring `src/background.mjs` via the Registry

1. Replace `import { fetchListedJobs, routeFromUrl } from './providers/ashby.mjs'` with:
   ```js
   import { getProvider, routeFromAnyUrl } from './providers/registry.mjs';
   ```
2. Resolve the active Ashby adapter via `getProvider('ashby')` inside `boardExperience(board, { skipPersist = false, providerId = 'ashby' } = {})`.
3. Namespace in-memory `cache` and `pending` keys by `${provider.id}:${board.toLowerCase()}` so future multi-ATS fetching never collides on shared company slugs.
   - **Important:** Update the cache lookup in `ashbyfilter:set-triage` (`src/background.mjs:469`) to use the same `${route.providerId}:${route.board.toLowerCase()}` key; keep persisted `chrome.storage.local` keys (`boardIndex`, `trends`, `triage`) unchanged for Ashby so existing user data migrates with zero regressions.
4. In `chrome.runtime.onMessage`:
   - For `ashbyfilter:scan-boards`, resolve full board URLs via `getProvider('ashby').boardFromUrl(raw)` before falling back to slug regex validation so pasted URLs and raw slugs both work cleanly.
   - For content-script messages (`sender.tab && sender.frameId === 0`), replace `routeFromUrl(sender.url)` with:
     ```js
     const route = routeFromAnyUrl(sender.url);
     if (!route || route.providerId !== 'ashby') {
       respond({ ok: false });
       return;
     }
     ```
   - `route` contains `{ providerId: 'ashby', kind, board, jobId }`, which is 100% additive and backward-compatible with `src/content.js` and safely serializable over Chrome message passing.

---

## 4. Future Option 2 & Multi-ATS Mapping (Greenhouse & Lever)

Greenhouse and Lever plug into the exact same `ProviderAdapter` contract and flow into `src/core/experience.mjs`, `src/core/skills.mjs`, and `src/core/catalog.mjs` **with zero modifications to `src/core/`**:

```mermaid
flowchart LR
  subgraph Providers ["src/providers/ (Runtime-Agnostic)"]
    R["registry.mjs"]
    A["ashby.mjs (jobs.ashbyhq.com)"]
    G["greenhouse.mjs (boards.greenhouse.io)"]
    L["lever.mjs (jobs.lever.co)"]
    R --> A
    R --> G
    R --> L
  end

  subgraph Core ["src/core/ (UNCHANGED)"]
    EXP["experience.mjs: extractExperience()"]
    SKL["skills.mjs: extractJobKeywords()"]
    CAT["catalog.mjs: normalizeCatalogRole()"]
  end

  subgraph Targets ["Consumers"]
    EXT["Chrome MV3 Extension (Ashby live + Studio IDB)"]
    OPT1["Option 1: Static Sharded Feed (GitHub Pages)"]
    OPT2["Option 2: Hosted GET /v1/jobs/search + Standalone Web App"]
  end

  A --> EXP
  G --> EXP
  L --> EXP
  EXP --> SKL --> CAT
  CAT --> EXT
  CAT --> OPT1
  CAT --> OPT2
```

### 4.1 Greenhouse Adapter Mapping (`src/providers/greenhouse.mjs`)

| Contract Member | Specification |
| :--- | :--- |
| `id` / `label` | `'greenhouse'` / `'Greenhouse'` |
| `hosts` | `Object.freeze(['boards.greenhouse.io', 'job-boards.greenhouse.io'])` |
| `boardUrlPattern` | `/^https:\/\/(?:job-)?boards\.greenhouse\.io\/([a-z0-9][a-z0-9._-]{0,99})\/?$/i` |
| `routeFromUrl(url)` | Board: `/^\/(<board>)\/?$/i` → `{ kind: 'board', board, jobId: null }`<br>Job: `/^\/(<board>)\/jobs\/(\d{1,16})\/?$/i` → `{ kind: 'job', board, jobId }` |
| `apiUrl(board)` | `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(board)}/jobs?content=true` |
| `listedJobs(payload, board)` | Validates `Array.isArray(payload?.jobs)` (throws `'Unexpected Greenhouse response'` otherwise). Maps:<br>• `id`: `String(job.id)` (validated `/^\d{1,16}$/`)<br>• `title`: `cleanMeta(job.title, 140)`<br>• `location`: `cleanMeta(job.location?.name, 90)`<br>• `secondaryLocations`: unique `job.offices[].name` excluding primary, max 6<br>• `isRemote`: `/remote/i` match on primary or secondary locations<br>• `workplaceType`: `'Remote'` if remote-only, else `''`<br>• `department`: `cleanMeta(job.departments?.[0]?.name, 64)`<br>• `employmentType`: `''` (or mapped from `job.metadata` when present)<br>• `jobUrl`: canonical `https://boards.greenhouse.io/${board}/jobs/${id}` (prevents spoofed/non-https `absolute_url` redirects)<br>• `description`: deterministic HTML-entity decode + block-aware tag strip on `job.content` (no DOM APIs) |

### 4.2 Lever Adapter Mapping (`src/providers/lever.mjs`)

| Contract Member | Specification |
| :--- | :--- |
| `id` / `label` | `'lever'` / `'Lever'` |
| `hosts` | `Object.freeze(['jobs.lever.co', 'jobs.eu.lever.co'])` |
| `boardUrlPattern` | `/^https:\/\/jobs(?:\.eu)?\.lever\.co\/([a-z0-9][a-z0-9._-]{0,99})\/?$/i` |
| `routeFromUrl(url)` | Board: `/^\/(<board>)\/?$/i` → `{ kind: 'board', board, jobId: null }`<br>Job: `/^\/(<board>)\/(<uuid>)(?:\/apply)?\/?$/i` → `{ kind: 'job', board, jobId: uuid.toLowerCase() }` |
| `apiUrl(board)` | `https://api.lever.co/v0/postings/${encodeURIComponent(board)}?mode=json` |
| `listedJobs(payload, board)` | Validates `Array.isArray(payload)` (throws `'Unexpected Lever response'` otherwise). Maps:<br>• `id`: lowercased UUID `job.id`<br>• `title`: `cleanMeta(job.text, 140)`<br>• `location`: `cleanMeta(job.categories?.location, 90)`<br>• `secondaryLocations`: `job.categories?.allLocations` excluding primary, max 6<br>• `workplaceType`: normalized `job.workplaceType` (`remote` → `'Remote'`, `hybrid` → `'Hybrid'`, `onsite` → `'OnSite'`, max 24 chars)<br>• `isRemote`: `workplaceType === 'Remote'` or `/remote/i` match on primary/secondary locations<br>• `department`: `cleanMeta(job.categories?.department \|\| job.categories?.team, 64)`<br>• `employmentType`: `cleanMeta(job.categories?.commitment, 32)`<br>• `jobUrl`: validated canonical `https://jobs.lever.co/${board}/${id}` (preserving `jobs.eu.lever.co` when present on `job.hostedUrl`)<br>• `description`: joins `[job.descriptionPlain, ...(job.lists \|\| []).map(l => `${l.text}\n${stripHtml(l.content)}`), job.additionalPlain]` with `\n\n` so YOE requirements inside Lever's `lists[]` HTML blocks are always parsed by `extractExperience()` |

### 4.3 Option 2 Ingestion & `GET /v1/jobs/search` Integration

In Option 2 (`scripts/build-catalog.mjs` or a hosted Node/Cloudflare Worker ingestion pipeline):
1. Iterate over target boards tagged `{ ats, slug, name }`, resolve `const provider = getProvider(ats)`.
2. Fetch `provider.apiUrl(slug)` with retry/backoff, timeout, and response size cap.
3. Call `provider.listedJobs(payload, slug)` → `ProviderJobRecord[]`.
4. Enrich each record using untouched `src/core/` modules:
   ```js
   const experience = extractExperience(job.description, { title: job.title });
   const jdKeywords = extractJobKeywords(job.description);
   const record = normalizeCatalogRole(
     { ...job, experience, jdKeywords },
     { ats: provider.id, board: displayName, boardKey: slug.toLowerCase() },
   );
   ```
5. Upsert `record` into the Option 2 search store keyed by `(ats, boardKey, id)` and serve via `GET /v1/jobs/search` — consumed directly by `queryRemoteSearchApi()` in `src/core/catalog.mjs` from both Chrome Extension Studio and a standalone web app.

---

## 5. Scalability, MV3 & Security Constraints

1. **Minimal Chrome Permissions Preserved:** `manifest.json` MUST remain `"permissions": ["storage"]` and `"host_permissions": ["https://api.ashbyhq.com/*"]`. Greenhouse and Lever roles enter the extension via Option 1 static feeds or Option 2 hosted search API (CORS `fetch` + IndexedDB), requiring zero additional Chrome host permissions.
2. **MV3 Service Worker Lifecycle:** Default provider registration is synchronous at ES module load (<1 ms, zero I/O), ensuring deterministic rehydration every time Chrome wakes the MV3 service worker.
3. **Security Hardening:**
   - Strict `https:`-only URL parsing; rejects credentials (`user:pass@`), non-default ports, oversized URLs (`> 2048` chars), and domain suffix spoofing (`jobs.ashbyhq.com.attacker.tld`).
   - Strict provider ID and host uniqueness prevents plugin/adapter hijacking or ambiguous host dispatch.
   - `apiUrl(board)` enforces board-slug allowlists and `encodeURIComponent`, preventing SSRF and path traversal (`../`, `%2f`, `?`, `#`).
   - All adapters strip HTML deterministically without `eval`, `Function`, or DOM injection sinks.
   - Transport helpers (`fetchListedJobs`) enforce `credentials: 'omit'`, `redirect: 'error'`, timeout, and a 32 MiB response byte cap.
4. **O(1) Dispatch Scalability:** `providersById` and `hostToProvider` use `Map` lookups, keeping `getProvider`, `detectProviderFromUrl`, and `routeFromAnyUrl` O(1) in provider count regardless of how many ATS adapters are registered.

---

## 6. Implementation Plan & Test Requirements (`developer-agent`)

### Implementation Scope (Ticket 1 — Registry + Ashby Wiring)
1. **Update `src/providers/ashby.mjs`:**
   - Export `apiUrl(board)` and reuse it inside `fetchListedJobs(board)`.
   - Export frozen `ashbyProvider` conforming to `ProviderAdapter`.
   - Keep `routeFromUrl`, `boardFromUrl`, `listedJobs`, and `fetchListedJobs` exports 100% backward-compatible.
2. **Create `src/providers/registry.mjs`:**
   - Implement `PROVIDER_ID_PATTERN`, `MAX_URL_LENGTH`, `createProviderRegistry`, `registerProvider`, `getProvider`, `listProviders`, `detectProviderFromUrl`, `routeFromAnyUrl`.
   - Pre-register `ashbyProvider` in the default registry.
   - Zero `chrome.*`, DOM, or `node:*` imports.
3. **Update `src/background.mjs`:**
   - Replace direct `src/providers/ashby.mjs` imports with `getProvider` and `routeFromAnyUrl` from `src/providers/registry.mjs`.
   - Namespace in-memory `cache` and `pending` keys as `${provider.id}:${board.toLowerCase()}` (including the cache read in `ashbyfilter:set-triage`).
   - Keep `manifest.json` untouched and all existing message contracts backward-compatible.

### Required Unit Tests (`tests/registry.test.mjs`)
Using `node:test` and `node:assert/strict` (zero external dependencies):
1. **Default Ashby Registration:** `getProvider('ashby')` and `getProvider('ASHBY')` return `ashbyProvider`; `listProviders()` includes Ashby and returns a frozen copy.
2. **`ashbyProvider.apiUrl(board)`:** returns `https://api.ashbyhq.com/posting-api/job-board/<encoded>` for valid slugs; throws `'Invalid board'` on `/`, `..`, `%2f`, empty string, or non-string.
3. **Isolated Registry (`createProviderRegistry`):** supports registering mock Greenhouse/Lever providers without polluting the default singleton registry.
4. **`registerProvider` Validation & Immutability:**
   - Rejects duplicate `id` and duplicate `host` across providers.
   - Rejects invalid `id` (uppercase, spaces, symbols, too short/long), empty `label`, empty/uppercase/schemed/wildcard `hosts`, non-`RegExp` `boardUrlPattern`, missing required functions, and non-function `fetchListedJobs`.
   - Ensures failed registration leaves registry state untouched and returned provider + `hosts` are frozen (`Object.isFrozen`).
5. **`detectProviderFromUrl` Security:**
   - Matches `https://jobs.ashbyhq.com/openai` → Ashby provider.
   - Returns `null` for `http://jobs.ashbyhq.com/openai`, `javascript:alert(1)`, `https://user:pass@jobs.ashbyhq.com/openai`, `https://jobs.ashbyhq.com:8443/openai`, `https://jobs.ashbyhq.com.evil.com/openai`, strings exceeding `MAX_URL_LENGTH`, `null`/`undefined`/numbers.
6. **`routeFromAnyUrl` Dispatch & Serialization:**
   - Resolves Ashby board URL → `{ providerId: 'ashby', kind: 'board', board: 'Linear', jobId: null }`.
   - Resolves Ashby job & `/application` URL → `{ providerId: 'ashby', kind: 'job', board: 'Linear', jobId: '<uuid>' }`.
   - Dispatches across multiple registered providers (mock Greenhouse & Lever) by host.
   - Returns `null` if a provider's `routeFromUrl` returns malformed data or throws.
   - Verifies `JSON.parse(JSON.stringify(route))` deep-equals `route` (MV3 message-passing safety).
7. **Regression Verification:** All existing tests (`node --test tests/*.test.mjs`, including `tests/ashby.test.mjs` and `tests/catalog.test.mjs`) MUST pass without modification.
