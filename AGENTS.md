---
description: AshbyFilter project rules, security invariants, and 6-agent engineering workflow
---

# AshbyFilter — Engineering & Agent Team Rules

## 1. Multi-Agent Engineering Workflow

When working on features, architecture changes, bug fixes, or multi-step initiatives in this repository, use the **`engineering-team-workflow`** skill (`.agents/skills/engineering-team-workflow/SKILL.md`).

The team uses a strict **6-agent hub-and-spoke model** with single-writer code discipline and enforced quality gates:

| Agent | Role | Write Scope | Mandatory Gate |
| :--- | :--- | :--- | :--- |
| **`team-coordinator`** | Primary agent communicating with the user and routing work between all specialists | Coordinates & routes (delegates implementation) | Ensures every ticket follows the lifecycle |
| **`pm-agent`** | Creates tickets, triages requests from user & other agents, tracks priorities & release readiness | `.agents/workflow/` only (via `scripts/workflow-board.mjs`) | Owns `REQ-*` inbox triage & `done` closure |
| **`architect-agent`** | Designs APIs, multi-ATS schemas, scalability plans, and writes ADRs | `docs/architecture/` + PM inbox requests only | `architect: APPROVED` for API/architecture tickets |
| **`developer-agent`** | Sole implementer of all production code, scripts, and unit tests | `src/`, `scripts/`, `tests/`, `docs/` | Must pass unit tests, syntax, CSP, & build checks |
| **`reviewer-agent`** | Read-only security, architecture, and code quality reviewer | **Read-only** (`enable_write_tools: false`) | `reviewer: APPROVED` or `CHANGES_REQUESTED` |
| **`qa-agent`** | Runs automated suites + real Playwright Chromium UI/E2E tests & visual inspection | Scratch test artifacts + PM bug requests only | `qa: QA_PASS` or `QA_FAIL` |

### Ticket & Handoff Board
- Source of truth: `.agents/workflow/BOARD.json`, rendered automatically to `.agents/workflow/BOARD.md` and `.agents/workflow/tickets/AF-*.md`.
- CLI: `node scripts/workflow-board.mjs <status|request|create|triage|transition|comment|validate>`.
- **Hard Rule:** No ticket can transition to `done` until `reviewer === APPROVED` and `qa === QA_PASS` (and `architect === APPROVED` when required).

---

## 2. Codebase & Security Invariants

1. **Zero Unsafe DOM / CSP Violations:** Never use `innerHTML`, `outerHTML`, `insertAdjacentHTML`, or `eval()` anywhere in `src/`. Always build DOM nodes with `document.createElement` / `textContent` / `replaceChildren`.
2. **Minimal Chrome Permissions:** Keep `manifest.json` strictly at `permissions: ["storage"]` and `host_permissions: ["https://api.ashbyhq.com/*"]` unless explicitly approved by both the user and `architect-agent`.
3. **Runtime-Agnostic Core (`src/core/`):** Keep `src/core/*.mjs` completely free of `chrome.*` globals so all parsing, matching, profiling, catalog, and storage logic runs identically in the Chrome Extension, Node scripts, and a future standalone web app / backend API.
4. **URL & Input Safety:** Only allow `https://` links for external job URLs (`http://localhost` / `127.0.0.1` permitted only for local dev catalog endpoints). Never persist raw resume PDFs or pasted resume text.
5. **Preserve Approved UI Aesthetic:** Keep Studio aligned with the clean monochrome Uber × Airbnb marketplace aesthetic (`#000000` top nav, `#FFFFFF` surface, offline `Plus Jakarta Sans` fonts, crisp pills/dropdowns).

---

## 3. Verification & Git Hygiene

Before any code ticket leaves `in_progress` or passes `qa`:
```bash
node --test tests/*.test.mjs
for f in src/*.js src/*.mjs src/core/*.mjs src/providers/*.mjs scripts/*.mjs; do node --check "$f" || exit 1; done
! grep -rnE "innerHTML|outerHTML|insertAdjacentHTML|\beval\s*\(" src/
node scripts/package.mjs
node scripts/workflow-board.mjs validate
```
- **Browser E2E Rule:** Launch Playwright's bundled Chromium (never `channel="chrome"`, which blocks `--load-extension`) with `--headless=new --no-sandbox --disable-extensions-except=<repo> --load-extension=<repo>`, inspect screenshots visually, and assert `0` console/page errors.
- **Fork-and-PR Discipline:** Push branches to `fork` (`babo533/AshbyFilter`), open PRs against upstream (`sarafujimoto/AshbyFilter`), and never merge PRs directly.
