# ADR-002: Self-Serve Long-Tail Ashby Discovery Engine, Persistent Registry & Backtesting Harness

- **Status:** Accepted
- **Date:** 2026-12-26
- **Author:** Software Architect (`architect`)
- **Linked Tickets:** `TKT-002`, `TKT-005`
- **Depends On:** `ADR-001` (`TKT-001`), and for full backtest integration `ADR-003` (`TKT-003`, `TKT-004`)

---

## 1. Context & Problem Statement

Relying on a tiny hardcoded list of famous tech companies misses the biggest advantage of Ashby: hundreds of fast-growing, lesser-known early-stage and mid-stage startups host their careers pages on `jobs.ashbyhq.com`, often with genuine 0–2 YOE / New Grad / Junior / Associate / APM openings that face far less applicant saturation than famous brands.

We need two tightly integrated Node.js subsystems:
1. **Self-Serve Long-Tail Ashby Discovery & Persistent Registry (`TKT-002`):** Automatically discovers Ashby board slugs from live unauthenticated public sources (Hacker News "Who is Hiring" via HN Algolia API, YC OSS hiring startups via slug probing, user-supplied URLs/lists, plus an expanded 120+ curated seed catalog), validates them politely against `api.ashbyhq.com`, caches results in a versioned local TTL registry, and ranks active boards by **entry-level opening availability (`entryLevelJobCount`)** and role-family fit rather than brand popularity.
2. **Reproducible Offline & Live Backtesting Harness (`TKT-005`):** Benchmarks v1 (legacy) vs. v2 (upgraded) experience parsers across discovered live boards (minimum 12+, targeting 25–60+ active boards including long-tail startups), audits a labeled sample of >=100 real Ashby job descriptions against the `>=90%` accuracy and `<2%` false-hide bar, evaluates multi-dimensional filters, scores candidate multi-track resumes (`PRODUCT` vs `SWE`), verifies 100% grounded Overleaf bullet generation, and emits structured Markdown + JSON reports.

### Critical Security Boundary
Discovery adapters query external public endpoints (`hn.algolia.com`, `yc-oss.github.io`) and **MUST run exclusively in Node.js CLI/library workflows (`src/discovery/*`, `src/backtest/*`, `src/cli/*`)**. They MUST NEVER be imported by `src/background.mjs` or added to `manifest.json` `host_permissions`, which stays strictly limited to `https://api.ashbyhq.com/*`.

---

## 2. Module Layout

```
src/discovery/
  slugs.mjs        # URL/text slug extraction, company-name/domain slug generation & validation
  seeds.mjs        # Curated catalog of 120+ tech/AI/security/fintech/devtool seed slugs
  sources.mjs      # Public unauthenticated adapters: HN Algolia, YC OSS Hiring, User Lists, Seeds
  validator.mjs    # Polite concurrency-bounded Ashby API board validator + entry-level summarizer
  registry.mjs     # Versioned JSON registry (load, merge, TTL refresh, atomic save, entry-level ranking)

src/backtest/
  legacy-experience.mjs  # Exact v1 parser snapshot for reproducible before-vs-after diffing
  audit.mjs              # Labeled >=100-posting ground-truth evaluator (accuracy + false-hide audit)
  runner.mjs             # Core offline & live backtest orchestrator
  report.mjs             # Markdown + JSON Benchmark Report generator

src/cli/
  discover.mjs     # Self-serve discovery & registry query CLI
  backtest.mjs     # Reproducible offline/live backtesting CLI
```

---

## 3. Public API & Data Contracts

### 3.1 Slug Generation & Extraction (`src/discovery/slugs.mjs`)

```ts
export const BOARD_SLUG_REGEX = /^[a-z0-9][a-z0-9._-]{0,99}$/i;

export function isValidBoardSlug(slug: string): boolean;
export function normalizeBoardSlug(slug: string): string | null; // returns trimmed lowercase valid slug or null
export function extractAshbySlugsFromText(text: string): string[];
export function generateSlugCandidates(input: { name?: string; website?: string; url?: string; slug?: string }): string[];
export function parseUserCandidateList(rawText: string): Array<{ slug: string; sourceHint: string }>;
```

#### Rules & Invariants
- **`extractAshbySlugsFromText(text)`:**
  - First decodes minimal HTML entities commonly present in HN Algolia `comment_text` (`&#x2F;` -> `/`, `&#x27;` -> `'`, `&amp;` -> `&`, `&quot;` -> `"`, `&lt;` -> `<`, `&gt;` -> `>`).
  - Matches `(?:https?:\/\/)?jobs\.ashbyhq\.com\/([a-z0-9][a-z0-9._-]{0,99})(?:[/?#"'\s<)]|$)/gi`.
  - Excludes non-board reserved path segments if any (e.g., `embed`, `static`, `api`, `assets`, `robots.txt`, `favicon.ico`, `sitemap.xml`).
  - Deduplicates case-insensitively on lowercase key while preserving first-seen valid slug casing (Ashby API accepts case-insensitive slugs, but preserving canonical lowercase avoids duplicate cache keys — store normalized lowercase `slugKey` as registry key and `displaySlug` if desired; Note: Ashby board API is case-insensitive on board slug, e.g., `ashby` and `Ashby` both return HTTP 200!).
- **`generateSlugCandidates({ name, website, url, slug })`:**
  - From `url`: if `jobs.ashbyhq.com/<slug>`, immediately emit `<slug>` as highest-priority candidate.
  - From `slug` (e.g. YC company slug): emit as-is and hyphen-stripped variant (`"circuit-hub"` -> `['circuit-hub', 'circuithub']`).
  - From `name`: strip legal suffixes (`inc`, `llc`, `ltd`, `corp`, `co`, `technologies`, `labs`, `hq` — keeping both with and without `labs`/`ai` when helpful!), emit `kebab-case`, `concatenated`, and `dot-separated` (max 4 candidates per company to avoid spamming Ashby API!).
  - From `website` hostname (e.g., `https://www.linear.app` -> `linear`, `linear.app` -> wait: drop common TLD `.com`/`.io`/`.ai`/`.co`/`.dev`/`.app`/`.org`, emit SLD `linear` and for `.ai`/`.io` optionally `<sld>ai` / `<sld>-ai` only if ≤ 4 total candidates per company).
  - Every candidate MUST pass `isValidBoardSlug(candidate)`.

### 3.2 Discovery Source Adapters (`src/discovery/sources.mjs`)

All adapters accept an injectable `fetchImpl = fetch` and `signal` for deterministic mocked testing, and ALWAYS use `{ credentials: 'omit' }`.

```ts
export type DiscoverySourceName = 'hn_algolia' | 'yc_hiring' | 'user_list' | 'curated_seed';

export interface DiscoveredCandidate {
  slug: string;                     // normalized lowercase
  companyName: string | null;
  website: string | null;
  discoverySource: DiscoverySourceName;
  sourceMeta: Record<string, string | number | boolean | null>; // e.g. { hnObjectId, storyTitle } or { ycBatch, stage, teamSize, oneLiner }
}

export async function discoverFromHnAlgolia(options?: {
  fetchImpl?: typeof fetch;
  maxPages?: number;         // default 5 (up to 500 recent comments)
  hitsPerPage?: number;      // default 100
  timeoutMs?: number;        // default 10_000
  includeRelevancePass?: boolean; // default true: combines search_by_date + search
}): Promise<DiscoveredCandidate[]>;

export async function discoverFromYcHiring(options?: {
  fetchImpl?: typeof fetch;
  maxCompanies?: number;     // default 250 (prioritizing recent batches & hiring tech startups)
  maxCandidatesPerCompany?: number; // default 2 (slug + compact variant)
  timeoutMs?: number;        // default 12_000
}): Promise<DiscoveredCandidate[]>;

export function discoverFromUserInputs(inputs: string[]): DiscoveredCandidate[];
export function discoverFromCuratedSeeds(): DiscoveredCandidate[];
export function mergeCandidates(lists: DiscoveredCandidate[][]): Array<{
  slug: string;
  companyName: string | null;
  website: string | null;
  discoverySources: DiscoverySourceName[];
  sourceMeta: Record<string, unknown>;
}>;
```

#### Live Endpoint Contracts (Verified HTTP 200)
1. **HN Algolia:**
   - `GET https://hn.algolia.com/api/v1/search_by_date?query=jobs.ashbyhq.com&tags=comment&hitsPerPage=100&page=${page}`
   - `GET https://hn.algolia.com/api/v1/search?query=jobs.ashbyhq.com&tags=comment&hitsPerPage=100&page=${page}`
   - Extracts every `jobs.ashbyhq.com/<slug>` from `hit.comment_text` and `hit.story_url`.
   - High signal: almost every HN-extracted slug is a real, lesser-known/long-tail startup actively hiring via Ashby!
2. **YC OSS Hiring:**
   - `GET https://yc-oss.github.io/api/companies/hiring.json` (~1,468 companies).
   - Filters `company.isHiring === true && company.status === 'Active'`.
   - Sorts to prioritize **early/growth-stage startups** (e.g., newer batches and `team_size <= 250` first, NOT giant famous brands!) and caps probed candidates via `maxCompanies` so probes stay polite and fast.
   - Generates up to 2 concise slug candidates per company (`company.slug` and domain SLD if distinct).
3. **Curated Seeds (`src/discovery/seeds.mjs`):**
   - `CURATED_SEED_SLUGS`: >= 120 validated-format slugs spanning AI, devtools, security, fintech, infra, robotics, climate, consumer, and healthcare startups.

### 3.3 Polite Board Validator (`src/discovery/validator.mjs`)

```ts
export type BoardStatus = 'active' | 'empty' | 'not_found' | 'rate_limited' | 'error';

export interface BoardValidationRecord {
  slug: string;
  companyName: string | null;
  website: string | null;
  discoverySources: DiscoverySourceName[];
  sourceMeta: Record<string, unknown>;
  status: BoardStatus;
  httpStatus: number | null;
  jobCount: number;
  entryLevelJobCount: number;          // count of listed jobs where seniority.isEntryLevelFriendly === true
  internJobCount: number;              // count of listed jobs where seniority.isIntern === true
  remoteCount: number;
  topDepartments: Array<{ name: string; count: number }>; // top 5
  topLocations: Array<{ name: string; count: number }>;   // top 5
  roleFamilyCounts: Record<string, number>;
  sampleEntryLevelTitles: string[];    // up to 5 titles
  lastCheckedAt: string;               // ISO-8601
  errorMessage: string | null;
}

export async function validateBoard(slug: string, options?: {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;          // default 10_000
  maxRetries?: number;         // default 2 (for 429 / 5xx only)
  baseBackoffMs?: number;      // default 500
  maxBackoffMs?: number;       // default 8_000
  maxResponseBytes?: number;   // default 32 * 1024 * 1024
  includeJobs?: boolean;       // default false; true returns { record, jobs } for backtester reuse!
}): Promise<{ record: BoardValidationRecord; jobs?: NormalizedJob[] }>;

export async function validateBoardsBatch(candidates: MergedCandidate[], options?: {
  concurrency?: number;        // default 6, hard cap 10
  minDelayMs?: number;         // default 100ms polite spacing per worker
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  maxRetries?: number;
  baseBackoffMs?: number;
  includeJobs?: boolean;
  onProgress?: (done: number, total: number, record: BoardValidationRecord) => void;
}): Promise<Array<{ record: BoardValidationRecord; jobs?: NormalizedJob[] }>>;
```

#### Rate-Limit, Backoff & Politeness Guarantees
- Hard cap `concurrency = Math.min(Math.max(1, options.concurrency ?? 6), 10)`.
- Each worker awaits `minDelayMs` (default `100ms`, overridable to `0` in unit tests) between consecutive HTTP requests.
- On HTTP `404`: immediately return `status: 'not_found'` (zero retries).
- On HTTP `429` or `500..599`:
  - Honor `Retry-After` header (seconds or HTTP-date), clamped to `[baseBackoffMs, maxBackoffMs]`.
  - Otherwise exponential backoff `Math.min(maxBackoffMs, baseBackoffMs * 2 ** attempt)` + deterministic/small jitter.
  - After exhausting `maxRetries`, record `status: 'rate_limited'` (for 429) or `'error'` (for 5xx/network/timeout).
- Never sends cookies/credentials (`credentials: 'omit'`, `redirect: 'error'`), enforces 32 MB streaming byte cap using the same streaming reader guard as `src/providers/ashby.mjs`.

### 3.4 Versioned Persistent Board Registry (`src/discovery/registry.mjs`)

```ts
export const REGISTRY_SCHEMA_VERSION = 1;

export const DEFAULT_TTL_MS = Object.freeze({
  active: 24 * 60 * 60 * 1000,       // 24h
  empty: 48 * 60 * 60 * 1000,        // 48h
  not_found: 7 * 24 * 60 * 60 * 1000,// 7d
  rate_limited: 60 * 60 * 1000,      // 1h
  error: 60 * 60 * 1000,             // 1h
});

export interface BoardRegistry {
  schemaVersion: 1;
  updatedAt: string;
  boards: Record<string, BoardValidationRecord>; // keyed by normalized lowercase slug
}

export async function loadRegistry(filePath: string): Promise<BoardRegistry>;
export async function saveRegistry(filePath: string, registry: BoardRegistry): Promise<void>; // atomic tmp + rename
export function isRecordFresh(record: BoardValidationRecord | undefined, nowMs?: number, ttlByStatus?: Partial<typeof DEFAULT_TTL_MS>): boolean;
export function upsertBoardRecords(registry: BoardRegistry, records: BoardValidationRecord[]): BoardRegistry;
export function rankBoards(registry: BoardRegistry, options?: {
  status?: BoardStatus[];          // default ['active']
  minJobs?: number;                // default 1
  minEntryLevelJobs?: number;      // default 0
  roleFamilies?: RoleFamily[];     // optional filter/boost
  sources?: DiscoverySourceName[]; // optional filter e.g. ['hn_algolia', 'yc_hiring']
  preferLongTail?: boolean;        // default true: slight tie-break boost for hn_algolia / yc_hiring
  limit?: number;
}): BoardValidationRecord[];
```

#### Ranking Formula (Entry-Level & Fit First — Never Brand Popularity!)
`rankBoards` sorts active boards deterministically by:
1. Primary: `entryLevelJobCount` (descending) — boards with genuine 0–2 YOE / New Grad / Junior / Associate / APM / SWE I openings rank at the top.
2. Secondary (if `roleFamilies` filter provided): sum of `roleFamilyCounts[f]` for requested families (descending).
3. Tertiary: `entryLevelRatio = entryLevelJobCount / Math.max(1, jobCount)` (descending) — favors lean startups where a high share of roles are early-career over giant boards with 1 entry role buried in 500 senior roles!
4. Quaternary: `jobCount` (descending), then `slug` (ascending, deterministic).

---

### 3.5 CLI Interface (`src/cli/discover.mjs`)

```bash
node src/cli/discover.mjs \
  --sources hn,yc,seeds \
  --urls-file ./custom-companies.txt \
  --registry .ashbyfilter/board-registry.json \
  --max-yc 200 \
  --hn-pages 5 \
  --concurrency 6 \
  --min-entry-level 0 \
  --top 30 \
  --force \
  --json
```
- Prints a clean human-readable summary table (or `--json`) showing active boards discovered per source (`hn_algolia`, `yc_hiring`, `curated_seed`, `user_list`) and top boards ranked by `entryLevelJobCount`.
- Skips fresh cached slugs from `--registry` unless `--force` is passed.

---

### 3.6 Backtesting Harness & Accuracy Audit (`src/backtest/*`, `src/cli/backtest.mjs`)

```ts
export interface LabeledAuditCase {
  id: string;                      // board:jobId or synthetic fixture ID
  board: string;
  title: string;
  description: string;
  expectedKind: 'stated' | 'preferred' | 'review' | 'unspecified';
  expectedMinimum: number | null;  // required explicit minimum if expectedKind === 'stated', else null
  suitableAtLimit2: boolean;       // ground truth: should a 2-YOE candidate NOT have this job hidden?
  notes?: string;
}

export interface AuditMetrics {
  totalLabeled: number;
  explicitMinimumTotal: number;
  explicitMinimumCorrect: number;
  explicitMinimumAccuracy: number; // 0..1 (target >= 0.90)
  suitableTotal: number;
  falseHideCount: number;
  falseHideRate: number;           // 0..1 (target < 0.02)
  falseHides: Array<{
    id: string;
    board: string;
    title: string;
    parsedMinimum: number;
    ruleId: string;
    evidence: string;
    notes?: string;
  }>;
  passesTargets: boolean;          // explicitMinimumAccuracy >= 0.90 && falseHideRate < 0.02
}
```

#### Backtest Runner Contract (`src/backtest/runner.mjs` & `src/cli/backtest.mjs`)
- **CLI flags:**
  ```bash
  node src/cli/backtest.mjs \
    --mode offline|live \
    --registry .ashbyfilter/board-registry.json \
    --min-boards 15 \
    --max-boards 40 \
    --resume product=/path/to/PRODUCT_RESUME.pdf \
    --resume swe=/path/to/SWE_RESUME.pdf \
    --audit-corpus tests/fixtures/backtest/labeled-audit-100.json \
    --out-md reports/benchmark-report.md \
    --out-json reports/benchmark-report.json
  ```
- **Offline mode (`--mode offline`):**
  - Uses strictly anonymized synthetic fixture boards + synthetic two-track candidate profile (`tests/fixtures/backtest/`, zero real PII!) and the deterministic labeled audit suite. Runs in <1 second with zero network calls.
- **Live mode (`--mode live`):**
  1. Runs/refreshes TKT-002 discovery (`hn_algolia` + `yc_hiring` + `curated_seed`) to gather >= 12 active boards (target 25–50 active boards, ensuring a strong mix of long-tail HN/YC startups!).
  2. Fetches all listed jobs from selected active boards (reusing validator payloads so zero duplicate Ashby API fetches occur!).
  3. Runs **Before (`extractExperienceLegacy` v1)** vs **After (`extractExperience` v2)** on every live posting and records distribution deltas (`stated`, `preferred`, `review`, `unspecified`, false-review reduction %).
  4. Runs labeled audit evaluator on the `>=100` labeled real Ashby job descriptions corpus (`tests/fixtures/backtest/labeled-audit-100.json`, populated strictly with public job posting text — NO personal PII — and human-verified ground-truth labels), asserting `explicitMinimumAccuracy >= 0.90` and `falseHideRate < 0.02` and printing EVERY false hide if any occur.
  5. Evaluates innate multi-dimensional filters (e.g., `maxYears: 2, maxSeniority: 'entry', employmentTypes: ['FullTime']`) and breaks down filtered counts by dimension.
  6. Imports the CLI-provided resumes (`--resume product=... --resume swe=...`) using `ADR-003`'s `resume-import.mjs` (discarding raw PDF bytes in memory after extraction, never storing contact info in reports), scores all live jobs across both tracks via `matcher.mjs`, and ranks Top 15 matched roles per track (`PRODUCT` vs `SWE`) with score, recommended track, rationale, matched skills/projects, and direct `applyUrl`.
  7. Runs `ADR-003`'s grounded Overleaf bullet tailor + automated grounding verifier on the top shortlisted roles across both tracks, asserting **100% grounding verification pass rate** and rendering sample Overleaf `\item` blocks with `sourceBulletId` traceability.
  8. Writes complete **Markdown** (`--out-md`) and **JSON** (`--out-json`) Benchmark Reports.

#### Privacy & Repo Hygiene Invariant
- Personal resume files (`PRODUCT_RESUME.pdf`, `SWE_RESUME.pdf`) are passed ONLY via CLI arguments at runtime and MUST NEVER be copied into the git repo.
- Any generated live report containing a real candidate's tailored bullets MUST either redact contact info (phone/email/address stripped by importer) and be written to a gitignored or explicit output path, while committed `tests/fixtures/` files contain ONLY anonymized synthetic candidate data and public job descriptions!

---

## 4. Scalability, Concurrency & Failure-Mode Analysis

- **Atomic Registry Persistence:** `saveRegistry` writes to `${filePath}.${process.pid}.tmp`, `fsync`s/closes, and `fs.rename`s over `${filePath}` (creating parent directory with `mkdir({ recursive: true })`). Prevents corrupted JSON if interrupted mid-sweep.
- **Duplicate Request Avoidance:** `mergeCandidates` deduplicates slugs across HN, YC, seeds, and user lists BEFORE probing. `isRecordFresh` prevents re-querying boards within TTL. `validateBoard(..., { includeJobs: true })` lets the live backtester avoid fetching the same board twice.
- **Partial Source Failures:** If HN Algolia or YC OSS is temporarily unreachable or returns HTTP 5xx/timeout, `sources.mjs` logs a structured warning and continues with remaining sources rather than aborting the whole discovery run.
- **Bounded Memory:** In batch validation, unless `includeJobs: true` is explicitly passed for a bounded board set (`maxBoards <= 60`), raw job descriptions are discarded immediately after computing board summary stats so probing 500+ slugs stays under ~30 MB RAM.

---

## 5. Concrete File-Level Guidance for Developer

1. `src/discovery/slugs.mjs`: Pure slug extraction, HTML-entity decoding, company-name/domain candidate generator, user list parser.
2. `src/discovery/seeds.mjs`: Export `CURATED_SEED_SLUGS` (>= 120 valid slugs with optional category tags).
3. `src/discovery/sources.mjs`: Export HN Algolia, YC Hiring, User List, and Curated Seed adapters + `mergeCandidates`.
4. `src/discovery/validator.mjs`: Export `validateBoard` and `validateBoardsBatch` with worker pool, polite delay, `Retry-After`/backoff on 429/5xx, 32MB cap, and `entryLevelJobCount` aggregation using `ADR-001` modules.
5. `src/discovery/registry.mjs`: Export `REGISTRY_SCHEMA_VERSION`, `DEFAULT_TTL_MS`, `loadRegistry`, `saveRegistry`, `isRecordFresh`, `upsertBoardRecords`, `rankBoards`.
6. `src/cli/discover.mjs`: CLI entry point using `node:util` `parseArgs` (zero external deps!).
7. `src/backtest/legacy-experience.mjs`: Exact copy of original v1 `extractExperience` from initial repo commit for reproducible before/after benchmarking.
8. `src/backtest/audit.mjs`, `src/backtest/runner.mjs`, `src/backtest/report.mjs`, `src/cli/backtest.mjs`: Offline + live backtest engine and Markdown/JSON reporter.
9. `tests/discovery.test.mjs` & `tests/backtest.test.mjs`: Deterministic unit tests with mocked `fetchImpl` and anonymized offline fixtures.

---

## 6. Critical Edge Cases for QA

1. **HN HTML entity decoding:** HN Algolia comments encode slashes as `https:&#x2F;&#x2F;jobs.ashbyhq.com&#x2F;my-startup&#x2F;uuid` -> `extractAshbySlugsFromText` MUST extract `'my-startup'`.
2. **Concurrency & Rate-Limit Backoff:** With mocked `fetch` tracking `inFlight` max concurrency, assert `maxInFlight <= concurrency` (and never >10), HTTP `429` with `Retry-After: 1` retries and succeeds, exhausted `429` records `status: 'rate_limited'` without crashing the batch.
3. **TTL Cache Reuse:** Fresh `active` / `not_found` entries in registry are skipped (`fetch` called 0 times); expired entries or `--force` trigger re-fetch; malformed/corrupted registry file fails gracefully or recovers cleanly with clear error.
4. **Entry-Level Ranking:** Verify a lesser-known HN startup with 6 `entryLevelJobCount` outranks a famous brand with 100 total jobs and 0 `entryLevelJobCount`.
5. **Backtest Accuracy Gate:** Verify `audit.mjs` fails (`passesTargets: false`) when synthetic false-hide rate >= 2% or explicit-minimum accuracy < 90%, and lists every single false hide explicitly.
6. **Zero PII in Repo:** Verify `tests/fixtures/` and committed code contain zero real phone numbers, emails, or personal resume files.

---

## 7. Non-Goals & Rejected Trade-Offs

- **Rejected: Scraping search engines (Google/Bing) or authenticated LinkedIn/Wellfound pages.** Fragile, violates TOS, hits CAPTCHAs/anti-bot walls. HN Algolia + YC OSS + user lists + Ashby public posting API are all documented, unauthenticated, high-signal public JSON feeds.
- **Rejected: Running discovery from the Chrome extension.** Would require broad `host_permissions` (`hn.algolia.com`, `yc-oss.github.io`) violating `MVP_PLAN.md`'s minimal host permissions invariant. Keeping discovery in Node CLI keeps extension permissions minimal.
- **Non-Goal:** Persistent SQLite/external database. Atomic versioned JSON covers thousands of boards cleanly in <2 MB with zero native binary dependencies.
