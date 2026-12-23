# Handoff Protocol & State Machine Reference

## Ticket Lifecycle State Diagram

```mermaid
flowchart LR
  Inbox["PM Inbox (REQ-*)"] --> Backlog["backlog"]
  Backlog --> Design["design (Architect)"]
  Backlog --> Ready["ready"]
  Design --> Ready
  Ready --> InProgress["in_progress (Developer)"]
  InProgress --> InReview["in_review (Reviewer)"]
  InReview -->|"CHANGES_REQUESTED"| ChangesReq["changes_requested"]
  ChangesReq --> InProgress
  InReview -->|"APPROVED"| QA["qa (QA Agent)"]
  QA -->|"QA_FAIL"| ChangesReq
  QA -->|"QA_PASS + PM Closure"| Done["done"]
```

## Mandatory Quality Gates (Enforced by `scripts/workflow-board.mjs`)

A ticket **cannot** transition to `done` unless:
1. `gates.architect` is `APPROVED` (if `requiresArchitect` or `type === 'architecture'`) or `not_required`
2. `gates.reviewer === 'APPROVED'`
3. `gates.qa === 'QA_PASS'`

## Standard CLI Commands

```bash
# Inspect board & PM inbox
node scripts/workflow-board.mjs status

# Any agent files an incoming feature, bug, or scalability request to PM
node scripts/workflow-board.mjs request \
  --from architect-agent \
  --type architecture \
  --priority P1 \
  --title "Multi-ATS Provider Registry" \
  --details "Abstract Ashby provider behind a registry ready for Greenhouse & Lever."

# PM triages an inbox request into a tracked ticket
node scripts/workflow-board.mjs triage REQ-001 \
  --status design \
  --owner architect-agent \
  --requires-architect \
  --ac "Define provider interface in src/providers/registry.mjs" \
  --ac "Register Ashby adapter with zero regression"

# Architect signs off ADR and hands off to Developer
node scripts/workflow-board.mjs transition AF-001 ready \
  --actor architect-agent \
  --owner developer-agent \
  --adr docs/architecture/ADR-001-multi-ats-provider-registry.md \
  --architect APPROVED \
  --note "Published ADR-001 with normalized provider contract."

# Developer claims ticket and submits for Code Review
node scripts/workflow-board.mjs transition AF-001 in_progress --actor developer-agent
node scripts/workflow-board.mjs transition AF-001 in_review \
  --actor developer-agent \
  --owner reviewer-agent \
  --file src/providers/registry.mjs \
  --note "Implemented registry + unit tests (85/85 passing)."

# Coordinator records read-only Reviewer verdict
node scripts/workflow-board.mjs transition AF-001 qa \
  --actor reviewer-agent \
  --owner qa-agent \
  --reviewer APPROVED \
  --note "LGTM: clean diff, CSP safe, matches ADR-001."

# Coordinator / PM records QA sign-off and closes ticket
node scripts/workflow-board.mjs transition AF-001 done \
  --actor qa-agent \
  --qa QA_PASS \
  --note "All unit, CSP, packaging, and live Chromium E2E checks passed."

# Validate board integrity (also runs in CI)
node scripts/workflow-board.mjs validate
```

## Escalation & Conflict Rules

1. **Single-Writer Rule:** Only `developer-agent` edits `src/`, `scripts/`, and `tests/`. Never run two code-writing developer instances concurrently on overlapping files.
2. **Review Loop Cap:** If a ticket cycles `in_review -> changes_requested` more than twice, `team-coordinator` escalates to `architect-agent` (for design ambiguity) or the user (for product trade-off).
3. **Out-of-Scope Discoveries:** If Developer, Reviewer, or QA uncovers an unrelated bug or improvement, they file a `REQ-*` into the PM inbox rather than expanding the active ticket's scope.
4. **User Communication:** Only `team-coordinator` speaks directly to the user, summarizing concrete status, verdicts, and decisions clearly.
