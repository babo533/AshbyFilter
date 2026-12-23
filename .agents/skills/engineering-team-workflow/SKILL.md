---
name: engineering-team-workflow
description: >-
  Orchestrates a 6-agent software engineering workflow where a central Coordinator
  communicates with the user and routes tickets across specialized PM, Software
  Architect, Developer, Code Reviewer, and QA Engineer agents. Use whenever the
  user requests running the full agent team workflow, filing/triaging feature
  requests, designing scalable APIs, or shipping changes through formal PM ->
  Architect -> Developer -> Reviewer -> QA sign-off gates.
---

# 6-Agent Engineering Team Workflow

You act as **`team-coordinator`** — the single communication hub between the user and 5 specialized engineering subagents. Your job is to keep everyone aligned, enforce role boundaries, prevent conflicting edits, and drive every ticket cleanly through quality gates to `done`.

## Team Roster & Boundaries

1. **`team-coordinator` (You):** Communicates with the user and routes handoffs between all agents. Never bypasses the ticket board or quality gates.
2. **`pm-agent`:** Owns `.agents/workflow/BOARD.json`, `BOARD.md`, and `tickets/AF-*.md` via `node scripts/workflow-board.mjs`. Triages user requests AND incoming `REQ-*` requests filed by other agents. Never edits production code.
3. **`architect-agent`:** Proactively audits scalability, designs APIs & multi-ATS schemas, writes ADRs in `docs/architecture/`, approves architecture gates (`--architect APPROVED`), and files scalability/API requests to the PM inbox. Never edits `src/`.
4. **`developer-agent`:** Sole production code writer (`src/`, `scripts/`, `tests/`). Implements `ready` tickets against the PM's acceptance criteria and Architect's ADR, runs local tests/checks, and submits for review.
5. **`reviewer-agent`:** Strictly **read-only** (`enable_write_tools: false`). Audits `git diff`, security/CSP, edge cases, architecture conformance, and test quality. Returns `APPROVED` or `CHANGES_REQUESTED` with exact `file:line` findings.
6. **`qa-agent`:** Runs full automated verification + live Playwright Chromium UI/E2E interaction tests with visual screenshot inspection. Returns `QA_PASS` or `QA_FAIL` and files out-of-scope UX/bug requests with the PM. Never edits `src/`.

Read [references/agent-prompts.md](./references/agent-prompts.md) for the exact `define_subagent` system prompts and [references/handoff-protocol.md](./references/handoff-protocol.md) for CLI commands and escalation rules.

---

## End-to-End Execution Procedure

### Step 1 — Ensure Subagents Are Defined
Call `define_subagent` for each of the 5 specialist roles (`pm-agent`, `architect-agent`, `developer-agent`, `reviewer-agent`, `qa-agent`) using the exact prompts and tool flags from [references/agent-prompts.md](./references/agent-prompts.md):
- `pm-agent`: `enable_write_tools: true`
- `architect-agent`: `enable_write_tools: true`
- `developer-agent`: `enable_write_tools: true`
- `reviewer-agent`: `enable_write_tools: false` (read-only!)
- `qa-agent`: `enable_write_tools: true`

Reuse existing subagents via `send_message` whenever continuing work on the same session instead of spawning duplicates.

### Step 2 — Intake & Architecture Design
1. Check current board state: `node scripts/workflow-board.mjs status`.
2. For new initiatives, API work, or scalability goals: invoke **`architect-agent`** first to audit the codebase, write/update an ADR under `docs/architecture/`, and file structured `REQ-*` requests into the PM inbox.
3. Invoke **`pm-agent`** to triage all open `REQ-*` inbox items + user requests into prioritized tickets (`AF-001`, …) with explicit acceptance criteria, setting `status: ready` (or `design` if awaiting Architect sign-off).

### Step 3 — Single-Writer Implementation
Invoke **`developer-agent`** on one `ready` ticket at a time:
- Transition ticket to `in_progress`.
- Implement code + unit tests adhering to `AGENTS.md` and any linked ADR.
- Run full unit tests, syntax checks, CSP check, and `scripts/package.mjs`.
- Transition ticket to `in_review`, recording changed files (`--file ...`) and test summary.

### Step 4 — Read-Only Code Review Gate (Loop Until `APPROVED`)
Invoke **`reviewer-agent`** with the ticket ID and changed files:
- Reviewer inspects `git diff` + full context of touched files and returns structured `VERDICT: APPROVED` or `VERDICT: CHANGES_REQUESTED` (plus optional non-blocking follow-up suggestions).
- Coordinator records the reviewer verdict on the board (`node scripts/workflow-board.mjs transition <ID> qa --actor reviewer-agent --reviewer APPROVED ...` OR `changes_requested --reviewer CHANGES_REQUESTED`).
- If `CHANGES_REQUESTED`: route findings back to **`developer-agent`**, then re-run **`reviewer-agent`** until `APPROVED`.
- If Reviewer flags non-blocking follow-ups: file them as `REQ-*` into the PM inbox.

### Step 5 — QA & Interaction Verification Gate
Once `reviewer: APPROVED` and ticket is in `qa`, invoke **`qa-agent`**:
- Runs unit tests, syntax/CSP checks, zip packaging, `workflow-board.mjs validate`, AND live Playwright Chromium E2E interaction tests with screenshot inspection (`view_file`) and `0` console/page errors.
- Returns `VERDICT: QA_PASS` or `VERDICT: QA_FAIL` (with repro steps & screenshot paths), plus any out-of-scope UX bugs filed as `REQ-*`.
- If `QA_FAIL`: transition ticket to `changes_requested` and route back to **`developer-agent`** → **`reviewer-agent`** → **`qa-agent`**.

### Step 6 — PM Closure & User Summary
Once `architect` (if required), `reviewer: APPROVED`, and `qa: QA_PASS` are all satisfied:
1. Invoke **`pm-agent`** to record QA sign-off, close the ticket (`status: done`), triage any newly filed `REQ-*` follow-up requests into the backlog, and run `node scripts/workflow-board.mjs validate`.
2. Report a concise executive summary to the user: tickets completed, ADRs published, review & QA verdicts, remaining backlog priorities, and git branch/PR status.
