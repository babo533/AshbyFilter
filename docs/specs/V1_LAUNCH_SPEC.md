# AshbyFilter — V1.0 Product Completion, Launch Spec & Forward Roadmap

- **Owner:** `pm-agent`
- **Status:** In-Repo Engineering Complete (4/4 Tickets `done` — Ready for Founder Launch)
- **Last Updated:** 2026-12-23
- **Target Release Artifact:** `dist/ashbyfilter-v0.4.0.zip` (29 runtime files, `182.8 KB`, Manifest V3 Chrome Extension + Multi-ATS Core + Option 1/Option 2 Search Readiness)
- **Related Docs:** [`README.md`](../../README.md), [`MVP_PLAN.md`](../../MVP_PLAN.md), [`PRIVACY.md`](../../PRIVACY.md), [`docs/ARCHITECTURE_ROADMAP.md`](../ARCHITECTURE_ROADMAP.md), [`docs/architecture/ADR-001-multi-ats-provider-registry.md`](../architecture/ADR-001-multi-ats-provider-registry.md), [`docs/architecture/ADR-002-hosted-search-api.md`](../architecture/ADR-002-hosted-search-api.md), [`.agents/workflow/BOARD.md`](../../.agents/workflow/BOARD.md)

---

## 1. Executive Summary & Release Goal

AshbyFilter solves an acute, recurring friction for early-to-mid-career job seekers: employer career boards bury explicit years-of-experience (YOE) thresholds inside hundreds of postings, forcing applicants to open roles one by one. AshbyFilter already delivers conservative local YOE filtering (66.8% filterable across 5,522 live postings with `0` audited false hides), 5 local multi-track Resume Slots, honest JD skill scoring, a private Shortlist workspace, an automated Option 1 static sharded catalog, and now a runtime-agnostic Multi-ATS Provider Registry (Ashby + Greenhouse + Lever) plus an Option 2 hosted `GET /v1/jobs/search` API service.

**V1.0 Status:** All 4 sprint tickets (`AF-001`, `AF-002`, `AF-003`, `AF-004`) are **closed (`done`)** with full Architect → Developer → Reviewer → QA sign-off (`102/102` unit & integration tests passing, `24/24` `.js`/`.mjs` files syntax-clean, `0` CSP violations, live HTTP Search API verified, and live Playwright Chromium E2E verified with `0` errors). All in-repo technical gates are complete; only Founder / External Launch actions (Section 4) remain for `@sarafujimoto`.

---

## 2. Sprint Completion Status (`4/4` Tickets Done)

| Ticket | Priority | Type | Final Status | Sign-off Gates (Arch / Rev / QA) | Dependencies | Delivered Scope |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`AF-001`** | `P1` | `architecture` | **`done`** | `APPROVED` / `APPROVED` / `QA_PASS` | None | Runtime-agnostic Multi-ATS Provider Registry (`src/providers/registry.mjs`), backward-compatible `ashbyProvider` + `apiUrl()`, `src/background.mjs` registry routing & namespaced cache keys, unit tests (`tests/registry.test.mjs`), live Chromium E2E. |
| **`AF-004`** | `P2` | `tech-debt` | **`done`** | `not_required` / `APPROVED` / `QA_PASS` | `AF-001` | Hardened `src/background.mjs`: wrapped `provider.fetchListedJobs(board)` in `Promise.resolve().then(...)` for sync-throw safety & `pending` cleanup, added case-insensitive `resolveScanBoards()` deduplication, unit tests (`tests/background.test.mjs`), and live Chromium E2E dedup verification. |
| **`AF-002`** | `P1` | `feature` | **`done`** | `APPROVED` / `APPROVED` / `QA_PASS` | `AF-001` | Runtime-agnostic Greenhouse (`src/providers/greenhouse.mjs`) and Lever (`src/providers/lever.mjs`) adapters per ADR-001 §3.1/4.1/4.2, deterministic HTML/lists[] plain-text normalization, registry registration with zero new Chrome permissions, and unit tests (`tests/greenhouse.test.mjs`, `tests/lever.test.mjs`). |
| **`AF-003`** | `P2` | `architecture` | **`done`** | `APPROVED` / `APPROVED` / `QA_PASS` | `AF-002` | Published & approved ADR-002 (`docs/architecture/ADR-002-hosted-search-api.md`) and implemented zero-dependency Node 22 Option 2 Search API + multi-ATS ingestion (`server/ingest.mjs`, `server/search-api.mjs`, `tests/search-api.test.mjs`), verified live against Ashby data and `queryRemoteSearchApi()`. |

---

## 3. V1.0 Definition of Done — Technical & Product Requirements (In-Repo)

All in-repo engineering gates below have been **verified and passed**:

### 3.1 Ticket & Governance Gates
- [x] **All sprint tickets closed (`AF-001`, `AF-002`, `AF-003`, `AF-004`):** Status `done` in `.agents/workflow/BOARD.json` with verified `architect === APPROVED` (where required), `reviewer === APPROVED`, and `qa === QA_PASS`.
- [x] **Empty PM Inbox:** `0` open untriaged `REQ-*` items remaining in `.agents/workflow/BOARD.json`.
- [x] **Board Integrity:** `node scripts/workflow-board.mjs validate` exits `0` (`Board valid: 4 tickets, 4 requests.`).

### 3.2 Quality, Testing & Live Browser Verification
- [x] **Offline Unit & Contract Suite:** `node --test tests/*.test.mjs` passes **102/102** (covering `experience`, `skills`, `profiles`, `catalog`, `ashby`, `registry`, `greenhouse`, `lever`, `background` hardening, and Option 2 search API contract tests).
- [x] **Syntax Check:** `node --check` passes across all **24** `.js`/`.mjs` files in `src/`, `scripts/`, and `server/`.
- [x] **Live Playwright Chromium E2E (QA Gate):**
  - Unpacked MV3 extension loads cleanly with `0` service-worker errors, `0` console errors, and `0` uncaught page errors.
  - Live `https://jobs.ashbyhq.com/linear` board renders YOE badges, compact `[ ≤ N yrs ▾ ]` popover, reversible hide/show filtering, and hover triage without breaking native board search or application links.
  - Studio (`src/profile.html`) verified for `AF-004` case-insensitive dedup, location filtering, reload persistence, and zero runtime errors.
- [x] **Backtest Accuracy Floor (MVP Plan Milestone 4):** Retained `>= 90%` explicit-minimum accuracy and `< 2%` false-hide rate (`66.8%` filterable across `5,522` live postings with `0` audited false hides; `src/core/experience.mjs` untouched).

### 3.3 Security, Privacy & Chrome Web Store Compliance
- [x] **Zero CSP / DOM Sinks:** `! grep -rnE "innerHTML|outerHTML|insertAdjacentHTML|\beval\s*\(" src/` exits `0` (all DOM rendering via `textContent` / safe DOM constructors; HTML stripping in ATS adapters uses deterministic non-DOM parsers).
- [x] **Minimal Chrome Permissions Preserved:** `manifest.json` remains strictly Ashby-only:
  - `"permissions": ["storage"]`
  - `"host_permissions": ["https://api.ashbyhq.com/*"]`
  - `"content_scripts"` scoped exclusively to `["https://jobs.ashbyhq.com/*"]`
  - Zero `tabs`, `history`, `<all_urls>`, cookies, or remote code execution permissions.
- [x] **Privacy Policy Parity:** `PRIVACY.md` accurately describes runtime network calls, local-only storage (`chrome.storage.local` + IndexedDB), and data deletion controls.
- [x] **Clean CWS Release Bundle:** `node scripts/package.mjs` produces `dist/ashbyfilter-v0.4.0.zip` (**29 runtime files**, `182.8 KB`) containing `src/providers/registry.mjs`, `greenhouse.mjs`, and `lever.mjs`, and `0` files from `server/`, `tests/`, `scripts/`, `docs/`, `.agents/`, or `.git/`.
- [x] **Local CI Parity Verified (`.github/workflows/ci.yml` steps):** All CI commands (`node --test`, `node --check`, CSP grep, `scripts/package.mjs`, `workflow-board.mjs validate`) pass locally on Node 22; GitHub-hosted CI run triggers automatically upon PR/push (tracked in Section 4.1).

### 3.4 Option 1 & Option 2 Architecture Readiness
- [x] **Option 1 Static Sharded Feed:** `scripts/discover-ashby-boards.mjs` and `scripts/build-catalog.mjs` remain compatible with `src/providers/registry.mjs` and `.github/workflows/sync-catalog.yml`.
- [x] **Option 2 Hosted Search API (`AF-003`):** `server/ingest.mjs` + `server/search-api.mjs` verified via unit tests and live HTTP smoke tests (`GET /v1/health`, `/v1/boards`, `GET /v1/jobs/search` consumed by `queryRemoteSearchApi()` against live Ashby data), enforcing strict `400` validation, CORS headers, rate-limiting/size caps, and idempotent `(ats, boardKey, id)` upserts.

---

## 4. V1.0 Definition of Done — Founder / External Launch Requirements (Outside Code)

These actions require human ownership by `@sarafujimoto` (cannot be automated inside the repo sandbox):

### 4.1 GitHub Repository & Option 1 Public Catalog
- [ ] **Review & Merge PRs:** Review, approve, and merge the agent-delivered PR(s) into `sarafujimoto/AshbyFilter` `main` once CI is green.
- [ ] **Tag V1.0 / Release Version:** Decide whether to ship CWS as `0.4.0` (current `manifest.json`) or bump to `1.0.0` in a release commit, then create a GitHub Release attaching `dist/ashbyfilter-v<version>.zip`.
- [ ] **Enable GitHub Pages (Source: GitHub Actions):** In Repo **Settings → Pages**, set Source to **GitHub Actions** so `.github/workflows/sync-catalog.yml` can deploy the 12-hour pre-indexed catalog to `https://sarafujimoto.github.io/AshbyFilter/catalog/`.
- [ ] **Trigger First Catalog Sync:** Manually run **Actions → Sync Ashby Public Job Catalog → Run workflow** (`run_discovery: true`) and confirm `https://sarafujimoto.github.io/AshbyFilter/catalog/manifest.json` returns HTTP 200.
- [ ] **Verify Live Privacy Policy URL:** Confirm `https://github.com/sarafujimoto/AshbyFilter/blob/main/PRIVACY.md` (or GitHub Pages mirror) is publicly accessible with zero authentication wall for Chrome Web Store reviewers.

### 4.2 Chrome Web Store Submission
- [ ] **Developer Account Registration:** Register a Chrome Web Store developer account (\$5 one-time fee) and verify contact email.
- [ ] **Upload Extension Bundle:** Upload `dist/ashbyfilter-v0.4.0.zip` (rebuilt cleanly via `node scripts/package.mjs` after final merge).
- [ ] **Store Listing Assets:**
  - Icon: `icons/icon-128.png` (128×128).
  - Screenshots: 3–5 crisp `1280×800` screenshots (Ashby board with YOE badges + filter popover, Studio Multi-Resume Slots, JD Skill Match breakdown, Private Shortlist + Export).
  - Small promo tile (`440×280`) and concise Store description highlighting **100% local privacy + zero tracking**.
- [ ] **Privacy Practices & Permission Justifications:**
  - Declare **No user data collected / transmitted** (matches `PRIVACY.md`).
  - Paste exact single-purpose description and justifications for `storage` and `https://api.ashbyhq.com/*` from `PRIVACY.md`.
- [ ] **Submit & Monitor CWS Review:** Submit for Chrome Web Store review (typically 1–3 business days) and smoke-test the published listing install on a clean Chrome profile.

### 4.3 Optional Hosted Option 2 Deployment (Post-Merge Decision)
- [ ] **Choose Hosting Target (if enabling public Option 2 API):** Deploy the `AF-003` service to Cloudflare Workers / Fly.io / Render / Railway with scheduled multi-ATS ingestion (Ashby + Greenhouse + Lever) and publish the base URL in Studio defaults. *(Optional for CWS v1.0 launch — Option 1 GitHub Pages catalog runs at \$0/mo with zero server ops.)*

---

## 5. Forward-Thinking Iteration Roadmap (V1.1 → V2.0)

*Strictly separated from V1.0 launch scope so we ship cleanly first, then compound user value and distribution.*

| Version | Initiative | Problem Solved & High-Leverage Design | Impact | Effort | Target Metric |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **V1.1** | **1. Compensation Range Extraction & Filtering** | Candidates filter out roles on salary almost as often as YOE. Add a deterministic, regex-based `src/core/compensation.mjs` parser (base salary bands, currency normalization, hourly vs. annual detection) fed from Ashby/Greenhouse/Lever descriptions and structured fields, surfaced as compact `$160k–$210k` pills + minimum base filter in Studio and board popovers. | **Very High** — differentiates AshbyFilter from generic ATS views and doubles daily utility for senior & mid-level seekers. | **Low–Medium** (3–5 days; pure `src/core/` module + backtest suite). | `>= 85%` precision on US/EU pay-transparency postings; `+25%` weekly active filter usage. |
| **V1.2** | **2. New-Role Delta Alerts & "Posted in Last 24h / 7d" Freshness Filter** | Applying within the first 24–48 hours dramatically increases interview callback rates, yet ATS boards rarely highlight newly added openings. Track `firstSeenAt` per `(ats, boardKey, id)` in IndexedDB and Option 1/Option 2 catalog snapshots; add a `New (24h)` / `This Week` pill and a Studio "New Matches Since Last Visit" digest drawer (100% local, zero email spam). | **Very High** — turns AshbyFilter from a one-off board helper into a daily habit loop. | **Low–Medium** (3–5 days; additive metadata in catalog + IDB). | `+40%` 7-day user retention; `>= 2x` repeat Studio sessions per week. |
| **V1.3** | **3. Live In-Page Badges for Greenhouse & Lever Boards** | `AF-002` enables Greenhouse and Lever in Studio/catalogs, but job seekers also land directly on `boards.greenhouse.io/*` and `jobs.lever.co/*` from LinkedIn and referrals. Add opt-in Chrome `optional_host_permissions` (`chrome.permissions.request`) for Greenhouse & Lever so core CWS permissions stay minimal while power users unlock 1-click live badges across all 3 major startup ATSs. | **High** — expands addressable live job-board traffic by ~3–4× without hurting CWS review speed or privacy posture. | **Medium** (1–2 weeks; thin DOM mappers reusing `src/providers/greenhouse.mjs` & `lever.mjs`). | `>= 30%` of active users enabling Greenhouse/Lever opt-in; `2.5×` total boards filtered per user. |
| **V1.5** | **4. Standalone Zero-Install Web App (`ashbyfilter.app`)** | Many job seekers browse roles on mobile, Safari, Firefox, or work laptops where Chrome extensions cannot be installed. Ship a lightweight static Vite/Preact web app that imports `src/core/` (`experience.mjs`, `skills.mjs`, `profiles.mjs`, `catalog.mjs`, `pdf.mjs`, `idb.mjs`) untouched, backed by Option 1 GitHub Pages shards and/or Option 2 `GET /v1/jobs/search`, with a funnel CTA to install the Chrome Extension for live overlays. | **Very High** — unlocks organic SEO/social distribution and cross-browser/mobile acquisition. | **Medium–High** (2–3 weeks; zero rewrite of core engine). | `5×` top-of-funnel visitors vs. CWS organic search; `>= 15%` web-to-extension install conversion. |
| **V2.0** | **5. Open-Source 6-Agent Engineering Workflow Plugin** | AshbyFilter's zero-dependency `scripts/workflow-board.mjs` + `.agents/workflow/` + 6-role gate system (PM → Architect → Developer → Reviewer → QA) proved reliable for shipping audited, zero-regression releases. Extract the workflow CLI, board schema, validation checks, and role contracts into a standalone OSS npm package / Antigravity skill template so other teams can adopt governed multi-agent delivery out of the box. | **Medium–High** — builds developer community goodwill, stars, and contributor funnel back to AshbyFilter. | **Low–Medium** (4–6 days; extract + publish CLI & templates). | Standalone OSS release with `>= 95%` test coverage, reusable across any JS/TS repo in `< 5` minutes. |

---

## 6. Risk Register & Guardrails

| Risk | Mitigation |
| :--- | :--- |
| **Scope creep delaying V1.0 CWS launch** | Lock V1.0 strictly to `AF-001`–`AF-004`. Any new feature ideas discovered during review/QA must be filed as `REQ-*` backlog items tagged `v1.1+`. |
| **Chrome Web Store rejection on permissions** | Keep `manifest.json` pinned to `storage` + `https://api.ashbyhq.com/*` for V1.0. Defer Greenhouse/Lever in-page injection to V1.3 using `optional_host_permissions`. |
| **False hides eroding user trust** | Never relax conservative parsing rules without running `scripts/backtest.mjs` and auditing `0` false hides on explicit-minimum benchmarks. |
| **HTML injection via Greenhouse/Lever descriptions** | Enforce deterministic non-DOM HTML stripping inside `listedJobs()` + repo-wide CI grep forbidding `innerHTML`/`eval` in `src/`. |
