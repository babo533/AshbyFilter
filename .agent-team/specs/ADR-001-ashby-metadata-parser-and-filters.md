# ADR-001: Ashby Provider Metadata, Versioned Experience Parser & Multi-Dimensional Filter Engine

- **Status:** Accepted
- **Date:** 2026-12-26
- **Author:** Software Architect (`architect`)
- **Linked Tickets:** `TKT-001`
- **Depends On:** None (foundational domain & provider layer)

---

## 1. Context & Problem Statement

AshbyFilter v0.1 extracts only `{ id, description }` from the public Ashby Posting API and filters strictly on single-line numeric years-of-experience (YOE) regex matching. Live audits of public Ashby boards (`ashby`, `linear`, `vanta`, etc.) revealed three major gaps:

1. **Discarded structured metadata:** Ashby's public feed (`GET https://api.ashbyhq.com/posting-api/job-board/<slug>`) already provides `title`, `location`, `secondaryLocations`, `isRemote`, `workplaceType`, `department`, `team`, `employmentType`, `publishedAt`, `jobUrl`, and `applyUrl`, all of which are currently dropped in `src/providers/ashby.mjs`.
2. **Four empirical false-review parser causes in `src/core/experience.mjs`:**
   - **Non-alternative `or` lists:** `conditionalWording` rejects any line containing `\bor\b` (other than `or more`), causing valid requirements such as `"3+ years in field marketing, event marketing, or B2B events"` or `"5+ years of experience as an engineer or designer"` to fall into `review`.
   - **Leading verbs & label prefixes:** Requirements prefixed with `"Have 5+ years..."`, `"Minimum 3+ years..."`, `"Bring 4+ years..."`, `"Possess 5+ years..."`, or short bolded prefixes like `"Proven Pre-Sales Leader: Have 5+ years..."` fail the line-start anchor and fall into `review`.
   - **`N+ years in <domain>` / role-action phrasing:** Real postings frequently omit the literal word `"experience"` immediately after `"years"`, e.g. `"8+ years in a Solutions Engineering, Pre-Sales, or similar role"` or `"4+ years building distributed systems"`.
   - **Comma-separated & alphanumeric adjectives:** `(?:[a-z]+(?:-[a-z]+)*\s+){0,5}` fails on `"5+ years of customer-facing, technical experience"` (comma), `"B2B/SaaS"` (digits/slash), or `"0-to-1"` modifiers.
3. **No innate multi-dimensional filtering or seniority inference:** When a posting omits explicit YOE (e.g., `"Staff Software Engineer"` or `"Director of Product"` vs. `"New Grad Software Engineer"` or `"Associate Product Manager"`), users cannot filter by seniority, work mode (remote/hybrid/onsite), location, employment type, or role family, and downstream discovery/matching engines cannot identify early-career roles reliably.

Additionally, `MVP_PLAN.md` mandates that every filtering rule carry a stable identifier and version, and that parser changes maintain **>=90% explicit-minimum accuracy** and **<2% false-hide rate** on labeled real Ashby postings.

---

## 2. Architecture & Module Boundaries

All modules are **zero-dependency native ESM (`*.mjs`)** shared identically across Node.js 22 CLI/tests and the Chrome Manifest V3 service worker (`src/background.mjs`). No browser globals (`window`, `document`, `chrome`) may appear in `src/core/*` or `src/providers/*`.

```
src/providers/ashby.mjs       ──▶ NormalizedJob[] (provider-normalized public listing)
src/core/experience.mjs       ──▶ ExperienceAssessment (v2 conservative parser + rule IDs)
src/core/seniority.mjs        ──▶ SeniorityAssessment (ordered ladder + early-career signal)
src/core/filters.mjs          ──▶ RoleFamily + WorkMode + evaluateJobFilters() (innate multi-dim engine)
```

---

## 3. Public API & Data Contracts

### 3.1 Normalized Job Record (`src/providers/ashby.mjs`)

Preserve `boardFromUrl(value)` and `fetchListedJobs(board, options?)` exports. Upgrade `listedJobs(payload, board)` to return an array of `NormalizedJob` objects (deduplicated by lowercase UUID `id`, preserving feed order for first/latest entry via `Map`).

```ts
export const JOB_RECORD_SCHEMA_VERSION = 1;

export type WorkplaceType = 'Remote' | 'Hybrid' | 'OnSite' | null;
export type EmploymentType = 'FullTime' | 'PartTime' | 'Intern' | 'Contract' | 'Temporary' | null;

export interface NormalizedJob {
  schemaVersion: 1;
  id: string;                       // lowercase UUID from canonical jobUrl path
  provider: 'ashby';
  board: string;                    // canonical lowercase board slug validated against boardSegment
  title: string;                    // trimmed string, '' if missing
  location: string;                 // trimmed primary location string, '' if missing
  secondaryLocations: string[];     // deduplicated non-empty trimmed location labels
  isRemote: boolean | null;         // boolean when present on payload, else null
  workplaceType: WorkplaceType;     // normalized enum or null
  department: string;               // trimmed string, '' if missing
  team: string;                     // trimmed string, '' if missing
  employmentType: EmploymentType;   // normalized enum or null
  publishedAt: string | null;       // ISO-8601 string if valid string, else null
  jobUrl: string;                   // canonical origin + pathname (query/hash stripped): https://jobs.ashbyhq.com/<boardSegmentFromUrl>/<uuid>
  applyUrl: string;                 // validated https://jobs.ashbyhq.com/... URL, else `${jobUrl}/application`
  description: string;              // descriptionPlain if string, else ''
}
```

#### Provider Normalization & Security Invariants
1. **Strict Origin & Route Validation:**
   - `jobUrl` MUST parse as `https://jobs.ashbyhq.com` with no `username`/`password`, matching `^/([a-z0-9][a-z0-9._-]{0,99})/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})/?$`.
   - Board segment in `jobUrl` MUST match `board` case-insensitively.
   - `jobUrl` stored on `NormalizedJob` strips query strings and fragments (`url.origin + url.pathname.replace(/\/$/, '')`).
   - `applyUrl`: accept `job.applyUrl` ONLY if it passes `urlAtBoardOrigin(job.applyUrl)` AND its pathname starts with `/${path[1]}/${path[2]}` (case-insensitive) with optional `/application`; otherwise derive `${canonicalJobUrl}/application`. Never emit arbitrary external redirect URLs.
2. **Secondary Locations Normalization:**
   - Ashby returns `secondaryLocations` as an array of `{ location: string, address?: { postalAddress?: ... } }` (or occasionally plain strings). Extract `typeof item === 'string' ? item : item?.location`, trim, drop empty strings, deduplicate case-insensitively while preserving order.
3. **Enum Normalization:**
   - `workplaceType`: normalize case-insensitively (`'remote'` -> `'Remote'`, `'hybrid'` -> `'Hybrid'`, `'onsite'`/`'on-site'`/`'in-person'` -> `'OnSite'`, else `null`).
   - `employmentType`: normalize case-insensitively (`'fulltime'`/`'full-time'`/`'full_time'` -> `'FullTime'`, `'parttime'`/`'part-time'` -> `'PartTime'`, `'intern'`/`'internship'` -> `'Intern'`, `'contract'`/`'contractor'` -> `'Contract'`, `'temporary'`/`'temp'` -> `'Temporary'`, else `null`).
4. **Network Safety (`fetchListedJobs(board, options = {})`):**
   - Optional `options`: `{ fetchImpl = fetch, timeoutMs = 12_000, maxResponseBytes = 32 * 1024 * 1024, signal }`.
   - Always pass `{ credentials: 'omit', redirect: 'error' }`.
   - Maintain the 32 MB streaming byte cap (`maximumResponseBytes`) and explicit error on non-OK HTTP status, missing body, oversized payload, invalid board slug, or malformed JSON (`!Array.isArray(payload?.jobs)` -> throws `Error('Unexpected Ashby response')`).
   - Validate `board` strictly against `boardRoute` and reject `/`, `%`, whitespace, or control chars.

#### Backward Compatibility Note for Existing Tests
`tests/ashby.test.mjs` currently asserts `assert.deepEqual(jobs, [{ id: first, description: ... }, ...])`. Under `TKT-001`, update that test to verify the full `NormalizedJob` contract while keeping the exact invariant tested (same-title distinct UUID separation, `isListed: false` excluded, different board/origin excluded, malformed feed throws).

---

### 3.2 Upgraded Conservative Experience Parser (`src/core/experience.mjs`)

```ts
export const EXPERIENCE_PARSER_VERSION = '2.0.0';

export type ExperienceKind = 'stated' | 'preferred' | 'review' | 'unspecified';

export type ExperienceRuleId =
  | 'EXP-STATED-MIN'
  | 'EXP-STATED-RANGE'
  | 'EXP-STATED-DOMAIN'
  | 'EXP-PREFERRED-INLINE'
  | 'EXP-PREFERRED-SECTION'
  | 'EXP-PREFERRED-APPROX'
  | 'EXP-REVIEW-ALTERNATIVE'
  | 'EXP-REVIEW-CONFLICT'
  | 'EXP-REVIEW-MULTI-CLAUSE'
  | 'EXP-REVIEW-UNPARSED'
  | 'EXP-UNSPECIFIED';

export interface ExperienceAssessment {
  kind: ExperienceKind;
  minimum?: number;          // present when kind is 'stated' | 'preferred'
  maximum?: number | null;   // upper bound if range, else null (present when stated | preferred)
  openEnded?: boolean;       // true for N+, "at least N", "N or more"
  evidence?: string;         // trimmed source line, capped at 350 chars
  filterable: boolean;       // true ONLY when kind === 'stated' and unambiguously required
  ruleId: ExperienceRuleId;
  ruleVersion: string;       // '2.0.0'
  parserVersion: string;     // '2.0.0'
}

export function extractExperience(description: string): ExperienceAssessment;
export function assessExperience(description: string, limit: number | null): ExperienceAssessment & { hidden: boolean };
```

#### Exact Parsing & Safety Rules (v2.0.0)

1. **Line Normalization (per line in `String(description ?? '').split(/\r?\n/)`):**
   - Trim, strip leading bullet markers (`^[-•*▪◦‣]\s+`), strip leading emoji clusters, collapse internal whitespace to single spaces.
   - Track section context (`'neutral' | 'required' | 'preferred'`) using existing heading rules (including optional headings like `If you have the majority of these skills...:` and preferred sections, as well as required sections `Minimum Qualifications`, `Requirements`, `Must-haves`, `Basic Qualifications`, `What you bring:` -> `'neutral'` unless explicitly required/preferred).
   - Also recognize short bold-style lead-in prefixes on a bullet before matching the experience clause:
     `^(?:[A-Za-z][A-Za-z0-9 &/'-]{1,45}:\s+)` — e.g. `"Proven Pre-Sales Leader: Have 5+ years of..."` strips `"Proven Pre-Sales Leader: "` for clause parsing while keeping the full normalized line in `evidence`.

2. **Non-Requirement & Upper-Cap Exclusions (MUST NEVER match as filterable minimum):**
   - Reject / exclude any line matching:
     - Benefits/company-age/past-window phrasing: `\b(?:our company has|we have been|founded \d+ years|after \d+ years|every \d+ years|years? ago|in the (?:last|past) \d+ years|over the (?:last|past) \d+ years|within \d+ years|paid (?:sabbatical|month off|leave) after)\b/i` -> ignore completely (do NOT even mark `unclear` when it's clearly a benefit/company tenure sentence like `"Paid month off after 4 years & every 2 years thereafter"` or `"Our company has 12 years of experience."`!).
     - Upper-cap / anti-requirement phrasing: `\b(?:up to|no more than|less than|fewer than|under|without|at most|maximum of)\s+\d{1,2}\b/i` -> do NOT match as a minimum; if it mentions `experience`, keep conservative (`unclear = true` so `kind: 'review'`, `filterable: false`, ensuring junior caps like `"no more than 2 years"` never hide!).

3. **Fix #1 — Contextual `or` Classification (Alternative Qualification vs. Benign Enumeration):**
   - Remove the blanket `\bor\b(?!\s+more\b)` ban from `conditionalWording`.
   - Define **`alternativeQualificationPattern`** (triggers `EXP-REVIEW-ALTERNATIVE`, `unclear = true`, `filterable: false`):
     - Standalone alternative line following a prior match: `matches.length > 0 && /^(?:or|alternatively)\b/i.test(line)`
     - Explicit waiver/substitution keywords anywhere on a requirement line: `\b(?:depending on|alternatively|alternatives?|waived|substitut\w*)\b/i`
     - `equivalent` when referring to qualifications/experience/education/combination (NOT a benign role title list):
       - Flag `unclear` if `\bequivalent\b` appears WITHOUT immediately following a role/title list like `as a ... or equivalent(?: role)?\b`, OR whenever `\bequivalent\b` co-occurs with `\b(?:experience|education|degree|combination|project|practical|training|years?|qualifications?)\b` (e.g., `"or equivalent practical experience"`, `"Equivalent project experience accepted over 2 years"` MUST remain `unclear` / `filterable: false`!).
       - Safe exception: `"as a Solutions Engineer, Sales Engineer, or equivalent(?: role)?"` where `"equivalent"` is strictly a trailing role-list placeholder with NO degree/experience/education waiver terms in the sentence.
     - Degree/number alternative clauses with `or`:
       - `\bor\s+(?:a\s+|an\s+)?(?:relevant\s+|related\s+|advanced\s+|graduate\s+)?(?:degree|bachelor'?s?|master'?s?|b\.?s\.?|m\.?s\.?|mba|ph\.?d\.?|doctorate)\b/i`
       - `\bor\s+(?:\d{1,2}\+?\s*(?:years?|yrs?)|(?:at least|minimum)\s+\d{1,2})\b/i` (catches `"BS and 5 years or MS and 2 years"` and `"5 years or 3 years with MS"`)
       - `\b(?:bs|b\.s\.|ba|b\.a\.|bachelor'?s?)\b[^.]{0,40}\bor\b[^.]{0,40}\b(?:ms|m\.s\.|master'?s?|ph\.?d\.?|doctorate)\b/i`
   - Any other `\bor\b` inside a skill/domain/role list (`"React, Vue, or Angular"`, `"field marketing, event marketing, or B2B events"`, `"as an Engineer or Designer"`, `"Solutions Engineering, Pre-Sales, or similar role"`) is treated as **benign enumeration** and does NOT poison the requirement!

4. **Fix #2 — Leading Verbs & Prefixes:**
   - Allow optional leading phrases at start of the (prefix-stripped) clause:
     `^(?:experience:\s*|(?:you\s+)?(?:have|bring|possess)\s+|we\s+require\s+|with\s+|must\s+have\s+|requires?\s+)?(?:(at least|a minimum of|minimum of|minimum)\s+)?`
   - Soft approximators (`around`, `roughly`, `approximately`, `about`, `ideally`) at the start of the clause (e.g. `"Around 2+ years of experience..."`) MUST NOT be marked `filterable: true`: classify as `kind: 'preferred'`, `filterable: false`, `ruleId: 'EXP-PREFERRED-APPROX'` to preserve `<2%` false-hide safety.

5. **Fix #3 — `N+ years in <domain>` & Action-Verb Experience Phrasing:**
   - Match two structured patterns on the primary clause:
     - **Pattern A (`EXP-STATED-MIN` / `EXP-STATED-RANGE`):** `<lead> <num><plus-or-range> years? (?:of )? <modifiers> experience\b`
     - **Pattern B (`EXP-STATED-DOMAIN`):** `<lead> <num><plus-or-range> years? (?:of )?(?:(?:in|as an?|working (?:in|with|on|as)|building|developing|designing|leading|managing|selling|operating|shipping|architecting)\b)`
   - Guard against false matches on Pattern B: require `<num>` to have an explicit lower-bound marker (`+`, range `N-M`, `at least`/`minimum`, `required`/`must have`, or `context === 'required'`) to be `filterable: true`. A bare `"3 years in SaaS"` in a neutral section with no `+`/range/`minimum`/`required` stays `filterable: false`.

6. **Fix #4 — Comma-Separated & Alphanumeric Modifiers:**
   - Replace `(?:[a-z]+(?:-[a-z]+)*\s+){0,5}` with:
     `(?:[a-z0-9][a-z0-9/&+'.-]*,?\s+){0,8}`
   - Handles `"customer-facing, technical experience"`, `"hands-on, B2B/SaaS production experience"`, `"full-stack, 0-to-1 product experience"`.

7. **Multi-Clause & Sentence-Scoped Preference Safety:**
   - **Multiple distinct year requirements in a single line** (e.g., `"Have 5+ years of customer-facing experience..., plus 4+ years of hands-on security experience"`): count all year expressions matching `yearCount` inside the requirement line. If `> 1` distinct year thresholds appear on the same line (not counting a single range `3–5 years`), mark `unclear = true` (`EXP-REVIEW-MULTI-CLAUSE`, `filterable: false`), consistent with the multi-line conflict rule (`EXP-REVIEW-CONFLICT`)!
   - **Sentence-scoped preference check:** Split the matched line on sentence boundaries (`(?<=[.!?])\s+`) and evaluate inline `preferredWording` on the **sentence containing the matched year expression** (NOT unrelated follow-up sentences like `"3+ years in field marketing. Experience in developer tools is a plus."`). However, if `"ideally"` / `"preferred"` / `"a plus"` / `"nice to have"` appears in the **same sentence** as the year threshold, keep it conservatively as `kind: 'preferred'`, `filterable: false` (`EXP-PREFERRED-INLINE`) unless an explicit hard-requirement marker (`required`, `must have`, `minimum`) precedes the year count.
   - **Range sanity:** `maximum !== null && maximum < minimum` -> `unclear = true`, `filterable: false`.
   - **Plausible human YOE cap:** Reject numbers `> 30` as non-career-YOE noise (prevents matching `"50+ years of combined leadership"` or `"100 years of history"`).

8. **Final Selection Precedence:**
   - If `unclear === true`: return `{ kind: 'review', filterable: false, ruleId: <specific review ruleId>, ruleVersion, parserVersion, evidence? }`.
   - Filter `requirements = matches.filter(m => m.kind === 'stated')`.
   - If `requirements.length === 1`: return `requirements[0]`.
   - If `requirements.length > 1`:
     - If ALL stated requirements have the exact same `minimum`, `maximum`, and `openEnded` (e.g., job repeats `"5+ years"` in summary and bullets), select the first `filterable` one (or first one).
     - Otherwise return `{ kind: 'review', filterable: false, ruleId: 'EXP-REVIEW-CONFLICT', ... }`.
   - Else if `matches.length === 1`: return `matches[0]` (single `preferred` match).
   - Else if `matches.length > 1`: if all `preferred` with identical minimum, return first; else `{ kind: 'review', filterable: false, ruleId: 'EXP-REVIEW-CONFLICT', ... }`.
   - Else: `{ kind: 'unspecified', filterable: false, ruleId: 'EXP-UNSPECIFIED', ... }`.

---

### 3.3 Seniority Inference (`src/core/seniority.mjs`)

```ts
export const SENIORITY_RULES_VERSION = '1.0.0';

export const SENIORITY_ORDER = Object.freeze({
  intern: 0,
  entry: 1,
  mid: 2,
  senior: 3,
  staff: 4,
  manager: 5,
  director: 6,
  executive: 7,
});

export type SeniorityLevel = keyof typeof SENIORITY_ORDER | 'unknown';
export type EntryLevelSignal = 'explicit' | 'likely' | 'none';

export interface SeniorityAssessment {
  level: SeniorityLevel;
  rank: number | null;                   // 0..7 or null for 'unknown'
  confidence: 'high' | 'medium' | 'low';
  isEntryLevelFriendly: boolean;         // true for explicit 0-2 YOE / New Grad / Junior / Associate / APM / SWE I (excludes intern unless requested)
  isIntern: boolean;
  entryLevelSignal: EntryLevelSignal;
  ruleId: string;                        // e.g. 'SEN-TITLE-ENTRY', 'SEN-TITLE-DIRECTOR', 'SEN-YOE-ENTRY', 'SEN-UNKNOWN'
  ruleVersion: string;                   // '1.0.0'
  evidence: string;
}

export function inferSeniority(job: { title?: string; employmentType?: string | null; description?: string }, experience?: ExperienceAssessment): SeniorityAssessment;
```

#### Precedence & Compound-Title Guardrails (Critical!)
Evaluate in strict precedence order so compound titles are NEVER misclassified as entry-level:
1. **Intern (`SEN-TITLE-INTERN`):** `employmentType === 'Intern'` OR title matches `\b(?:intern|internship|co-op|summer analyst|student researcher)\b/i` -> `level: 'intern'`, `isIntern: true`, `isEntryLevelFriendly: false` (tracked separately from full-time entry-level!).
2. **Executive (`SEN-TITLE-EXEC`):** title matches `\b(?:chief\s+\w+\s+officer|c[eotfimp]o|vp|vice president|svp|evp|avp|associate vice president|head of|president|general manager)\b/i` -> `level: 'executive'`.
3. **Director (`SEN-TITLE-DIRECTOR`):** title matches `\b(?:director|associate director|senior director|managing director)\b/i` -> `level: 'director'`.
4. **Manager / Lead (`SEN-TITLE-MANAGER`):** title matches `\b(?:engineering manager|product manager,?\s*(?:lead|group)|group product manager|gpm|manager|engineering leader|team lead|tech lead manager|tlm)\b/i` (NOTE: exclude `"Product Manager"`, `"Associate Product Manager"`, `"Account Manager"`, `"Customer Success Manager"`, `"Project Manager"`, `"Program Manager"`, `"Community Manager"`, `"Marketing Manager"` — those are IC role titles unless modified by `Senior`/`Lead`/`Director`/`Manager of`!).
   - Concrete regex rule: classify as `manager` for `\b(?:engineering manager|design manager|data science manager|analytics manager|security manager|sales manager|group product manager|people manager|hiring manager|engineering leader|manager,\s*\w+\s+engineering|manager of)\b/i`.
5. **Staff / Principal / Distinguished (`SEN-TITLE-STAFF`):** title matches `\b(?:staff|principal|distinguished|fellow|architect|l6|l7|ic5|ic6|founding\s+(?:staff|principal))\b/i` (note: exclude `"Solutions Architect"` from auto-staff unless paired with `Senior`/`Principal`/`Staff`!).
6. **Senior / Lead (`SEN-TITLE-SENIOR`):** title matches `\b(?:senior|sr\.?|lead|l5|ic4|iii|iv)\b/i` (note: exclude `"Lead Generation"`).
7. **Explicit Entry-Level / Early-Career (`SEN-TITLE-ENTRY`):**
   - Title matches `\b(?:new grad(?:uate)?|university grad(?:uate)?|campus|early career|entry[- ]level|junior|jr\.?|apm|associate product manager|associate software engineer|associate engineer|software engineer\s+i\b|engineer\s+i\b|swe\s+i\b|sde\s+i\b|pm\s+i\b|analyst\s+i\b|l3\b|ic1\b|ic2\b|graduate\s+(?:software\s+)?engineer)\b/i` -> `level: 'entry'`, `isEntryLevelFriendly: true`, `entryLevelSignal: 'explicit'`, `confidence: 'high'`.
   - Also plain `\bassociate\b` in title ONLY AFTER rules 2–6 did NOT match (so `Associate Director`, `Associate VP`, `Senior Associate` are already handled cleanly!).
8. **Mid-Level Explicit Title (`SEN-TITLE-MID`):** title matches `\b(?:mid[- ]level|software engineer\s+ii\b|engineer\s+ii\b|swe\s+ii\b|sde\s+ii\b|l4\b|ic3\b)\b/i` -> `level: 'mid'`.
9. **Description / Experience Fallback (when title carries no seniority token, e.g., `"Software Engineer"`, `"Product Manager"`, `"Founding Engineer"`):**
   - If `experience?.kind === 'stated'` and `experience.minimum !== undefined`:
     - `minimum <= 2` -> `level: 'entry'`, `isEntryLevelFriendly: true`, `entryLevelSignal: 'explicit'`, `confidence: 'medium'`, `ruleId: 'SEN-YOE-ENTRY'`.
     - `minimum >= 3 && minimum <= 4` -> `level: 'mid'`, `confidence: 'medium'`, `ruleId: 'SEN-YOE-MID'`.
     - `minimum >= 5 && minimum <= 7` -> `level: 'senior'`, `confidence: 'medium'`, `ruleId: 'SEN-YOE-SENIOR'`.
     - `minimum >= 8` -> `level: 'staff'`, `confidence: 'medium'`, `ruleId: 'SEN-YOE-STAFF'`.
   - Else if description explicitly mentions early-career signals (`\b(?:no more than [12] years?|0[-–—][12]\s+years?|recent grad(?:uate)?|new grad(?:uate)?|early in your career|0\+?\s*years?)\b/i`):
     - `level: 'entry'`, `isEntryLevelFriendly: true`, `entryLevelSignal: 'explicit'`, `confidence: 'medium'`, `ruleId: 'SEN-DESC-ENTRY'`.
   - Else if title mentions `\bfounding\b/i` with no `senior/staff/lead` and no `>2` YOE:
     - `level: 'unknown'`, `entryLevelSignal: 'likely'`, `isEntryLevelFriendly: false`, `confidence: 'low'`, `ruleId: 'SEN-FOUNDING-AMBIGUOUS'` (kept visible by filters!).
   - Else: `level: 'unknown'`, `rank: null`, `isEntryLevelFriendly: false`, `entryLevelSignal: 'none'`, `confidence: 'low'`, `ruleId: 'SEN-UNKNOWN'`.

---

### 3.4 Role-Family, Work-Mode & Innate Multi-Dimensional Filter Engine (`src/core/filters.mjs`)

```ts
export const FILTER_ENGINE_VERSION = '1.0.0';

export type RoleFamily =
  | 'engineering'
  | 'product'
  | 'design'
  | 'data_ml'
  | 'security'
  | 'gtm_sales'
  | 'operations'
  | 'people_legal_finance'
  | 'other';

export type WorkMode = 'remote' | 'hybrid' | 'onsite' | 'unknown';

export interface FilterCriteria {
  maxYears?: number | null;              // e.g. 2; null = disabled
  maxSeniority?: SeniorityLevel | null;  // e.g. 'entry' | 'mid' | 'senior'; null = disabled
  workModes?: WorkMode[];                // [] = any; e.g. ['remote', 'hybrid']
  locationQuery?: string;                // '' = any; comma-separated OR tokens e.g. "San Francisco, New York, Remote"
  employmentTypes?: EmploymentType[];    // [] = any; e.g. ['FullTime']
  roleFamilies?: RoleFamily[];           // [] = any; e.g. ['engineering', 'product']
  entryLevelOnly?: boolean;              // default false; keeps explicit entry-level + 0-2 YOE roles
  includeUnknownMetadata?: boolean;      // default true (conservative: missing workMode/employmentType doesn't silently drop roles)
}

export interface FilterReason {
  dimension: 'experience' | 'seniority' | 'workMode' | 'location' | 'employmentType' | 'roleFamily' | 'entryLevel';
  ruleId: string;
  ruleVersion: string;
  reasonCode: string;
  evidence: string;
}

export interface JobFilterEvaluation {
  jobId: string;
  visible: boolean;
  hidden: boolean;
  hiddenBy: FilterReason[];
  experience: ExperienceAssessment;
  seniority: SeniorityAssessment;
  roleFamily: { family: RoleFamily; ruleId: string; ruleVersion: string; evidence: string };
  workMode: { mode: WorkMode; ruleId: string; ruleVersion: string; evidence: string };
  employmentType: EmploymentType;
}

export function normalizeWorkMode(job: NormalizedJob): { mode: WorkMode; ruleId: string; ruleVersion: string; evidence: string };
export function classifyRoleFamily(job: NormalizedJob): { family: RoleFamily; ruleId: string; ruleVersion: string; evidence: string };
export function evaluateJobFilters(job: NormalizedJob, criteria?: FilterCriteria): JobFilterEvaluation;
export function filterJobs(jobs: NormalizedJob[], criteria?: FilterCriteria): { evaluations: JobFilterEvaluation[]; visibleCount: number; hiddenCount: number };
```

#### Filter Dimension Semantics & Invariants
1. **Immutability & Reversibility:** `evaluateJobFilters` and `filterJobs` NEVER mutate input `job` objects and NEVER drop jobs from `evaluations`. Every posting gets a full `JobFilterEvaluation` so UI "Show all" toggles and backtester breakdowns are 100% lossless and reversible.
2. **Experience (`FLT-YOE-MAX@1.0.0`):** Hides ONLY when `criteria.maxYears != null && Number.isFinite(criteria.maxYears) && criteria.maxYears >= 0` AND `experience.filterable === true` AND `experience.minimum > criteria.maxYears`. (`preferred`, `review`, `unspecified` NEVER hide.)
3. **Seniority (`FLT-SEN-MAX@1.0.0`):** Hides ONLY when `criteria.maxSeniority` is a valid key in `SENIORITY_ORDER` AND `seniority.rank !== null` AND `seniority.rank > SENIORITY_ORDER[criteria.maxSeniority]`. (`unknown` NEVER hides!)
4. **Work Mode (`FLT-WORKMODE@1.0.0`):**
   - Normalization priority:
     1. `workplaceType === 'Remote'` or `isRemote === true` -> `'remote'`
     2. `workplaceType === 'Hybrid'` or `/\bhybrid\b/i.test(location)` -> `'hybrid'`
     3. `workplaceType === 'OnSite'` or `/\b(?:on-?site|in[- ]person|in[- ]office)\b/i.test(location)` -> `'onsite'`
     4. `/\bremote\b/i.test(location)` or `secondaryLocations.some(l => /\bremote\b/i.test(l))` -> `'remote'`
     5. `isRemote === false && location.length > 0` -> `'onsite'`
     6. Else `'unknown'`.
   - When `criteria.workModes?.length > 0`: hide if `mode !== 'unknown' && !criteria.workModes.includes(mode)`. If `mode === 'unknown'`, keep visible when `includeUnknownMetadata !== false`.
5. **Location Query (`FLT-LOCATION@1.0.0`):**
   - Split `locationQuery` on `,` or `;` into trimmed lowercase non-empty terms. Match if ANY term is a case-insensitive substring of `job.location` or any entry in `job.secondaryLocations` (also support common aliases: `'sf'` <-> `'san francisco'`, `'nyc'` <-> `'new york'`, `'la'` <-> `'los angeles'`, `'us'` <-> `'united states'`).
   - If job has NO location strings at all (`!location && !secondaryLocations.length`), keep visible when `includeUnknownMetadata !== false`.
6. **Employment Type (`FLT-EMPTYPE@1.0.0`):**
   - When `criteria.employmentTypes?.length > 0`: hide if `job.employmentType !== null && !criteria.employmentTypes.includes(job.employmentType)`.
7. **Role Family (`FLT-ROLEFAMILY@1.0.0`):**
   - Classify using `title` (primary weight) then `department` + `team` (secondary):
     - `security`: security, appsec, infosec, cyber, grc, threat, soc, trust & safety
     - `product`: product manager, product management, apm, product operations, product ops, product strategy
     - `design`: designer, ux, ui/ux, design engineer (note: design engineer -> `design` or `engineering`? Classify `design engineer` as `engineering` if department is Engineering, else `design`), product design, brand design
     - `data_ml`: machine learning, ml engineer, ai researcher, data scientist, data engineer, analytics engineer, applied ai, research scientist, llm
     - `engineering`: software, engineer, developer, backend, frontend, fullstack, full-stack, ios, android, mobile, infrastructure, devops, sre, platform, systems, firmware, qa, test engineer, solutions engineer (if eng dept)
     - `gtm_sales`: sales, account executive, bdr, sdr, solutions architect, customer success, marketing, growth, partnerships, revenue, field marketing
     - `operations`: operations, bizops, strategy & operations, supply chain, workplace, chief of staff
     - `people_legal_finance`: recruiting, talent, people, hr, legal, counsel, finance, accounting, controller
     - `other`: fallback
   - When `criteria.roleFamilies?.length > 0`: hide if `!criteria.roleFamilies.includes(roleFamily.family)`.
8. **Entry-Level Preset (`FLT-ENTRY-ONLY@1.0.0`):**
   - When `criteria.entryLevelOnly === true`: hide if `seniority.rank !== null && seniority.rank > SENIORITY_ORDER.entry` OR (`experience.filterable && experience.minimum > 2`). Still keeps `unknown` seniority + `unspecified` YOE? Wait: for a strict `entryLevelOnly` preset, keep `seniority.isEntryLevelFriendly === true` OR (`experience.kind === 'stated' && experience.minimum <= 2`) OR (`seniority.level === 'unknown' && !experience.filterable`)? Decision: `entryLevelOnly` hides roles explicitly classified above `entry` (`mid`..`executive`) OR `intern` OR explicit YOE `> 2`, while keeping explicit entry-level AND truly unspecified generic IC roles (which can be narrowed via `maxSeniority: 'entry'`). Wait — document clearly that for **ranking/counting** (`entryLevelJobCount` in ADR-002), ONLY `seniority.isEntryLevelFriendly === true` (explicit 0–2 YOE / New Grad / Junior / Associate / APM / SWE I) is counted so counts are never inflated!

---

## 4. Scalability, Concurrency & Failure-Mode Analysis

- **Time Complexity:** `extractExperience`, `inferSeniority`, `classifyRoleFamily`, and `evaluateJobFilters` are all single-pass $O(L)$ over description lines/length, zero backtracking catastrophic regexes (bounded repetition `{0,8}` and `{0,45}` — no nested unbounded quantifiers like `(a+)+`).
- **Memory:** Pure stateless functions; zero global mutable state. Safe for concurrent invocation across Promise pools and MV3 service worker requests.
- **Failure Modes:**
  - Null/undefined/non-string inputs (`description: null`, `title: undefined`, `secondaryLocations: null`) coerce safely without throwing.
  - Malformed Ashby API payloads throw explicit errors (`Unexpected Ashby response`, `Ashby feed unavailable`, `Ashby feed is too large`), enabling graceful degradation in `background.mjs` and `content.js`.
  - ReDoS prevention: all regexes in `experience.mjs`, `seniority.mjs`, and `filters.mjs` use bounded quantifiers and anchored line scans.

---

## 5. Concrete File-Level Guidance for Developer

1. **`src/providers/ashby.mjs`**:
   - Export `JOB_RECORD_SCHEMA_VERSION`, `boardFromUrl`, `listedJobs`, `fetchListedJobs`, `normalizeBoardSlug`.
   - Validate and normalize all `NormalizedJob` fields; preserve `32 * 1024 * 1024` byte cap and `credentials: 'omit'`, `redirect: 'error'`.
2. **`src/core/experience.mjs`**:
   - Export `EXPERIENCE_PARSER_VERSION`, `extractExperience`, `assessExperience`.
   - Implement the 4 empirical fixes, rule IDs/versions, sentence-scoped preference check, multi-clause check, and non-requirement benefit exclusions.
3. **`src/core/seniority.mjs`** (new):
   - Export `SENIORITY_RULES_VERSION`, `SENIORITY_ORDER`, `inferSeniority`.
   - Implement strict compound-title precedence so `Associate Director`/`Associate VP` never become `entry`, and `Product Manager`/`Account Manager` never become `manager`.
4. **`src/core/filters.mjs`** (new):
   - Export `FILTER_ENGINE_VERSION`, `ROLE_FAMILIES`, `normalizeWorkMode`, `classifyRoleFamily`, `evaluateJobFilters`, `filterJobs`.
5. **Unit tests**:
   - Update `tests/ashby.test.mjs` for rich `NormalizedJob` metadata + security checks (`applyUrl` external-origin rejection, secondaryLocations normalization).
   - Keep all 17 existing test invariants in `tests/experience.test.mjs` green and add tests for all 4 empirical fixes + rule IDs/versions + benefit line exclusions + multi-clause conservative review.
   - Add `tests/filters.test.mjs` covering `inferSeniority`, `classifyRoleFamily`, `normalizeWorkMode`, and `evaluateJobFilters` across all dimensions and reversibility.

---

## 6. Critical Edge Cases for QA

1. **False-hide regression checks (MUST stay `hidden: false` at limit 2):**
   - `"BS and 5 years or MS and 2 years"`
   - `"5 years of experience required\nEquivalent project experience accepted over 2 years"`
   - `"5+ years of experience required\nOr a relevant graduate degree."`
   - `"Junior Design Engineer - You should have no more than 2 years of industry experience"`
   - `"Paid month off after 4 years & every 2 years thereafter"`
   - `"Around 3+ years of experience designing for web"`
   - `"Have 5+ years of customer-facing experience, plus 4+ years of hands-on security experience"` (multi-clause -> `review`)
2. **False-review reduction checks (MUST now parse as `stated` / `filterable: true`):**
   - `"Have 5+ years of customer-facing, technical experience as a solutions engineer, sales engineer, or equivalent role"` -> `minimum: 5, filterable: true`
   - `"8+ years in a Solutions Engineering, Pre-Sales, or similar role at a high-growth SaaS company"` -> `minimum: 8, filterable: true`
   - `"3+ years in field marketing, event marketing, or B2B events. Experience in developer tools is a plus."` -> `minimum: 3, filterable: true`
   - `"Minimum 4+ years building distributed backend systems in Go or Rust"` -> `minimum: 4, filterable: true`
   - `"Proven Leader: Bring 6+ years of B2B, enterprise sales experience"` -> `minimum: 6, filterable: true`
3. **Seniority precedence traps:**
   - `"Associate Director of Engineering"` -> `director` (NOT `entry`)
   - `"Associate Product Manager"` -> `entry` (`isEntryLevelFriendly: true`)
   - `"Product Manager"` with no YOE -> `unknown` (NOT `manager`, kept visible)
   - `"Software Engineer Intern"` -> `intern` (`isIntern: true`, `isEntryLevelFriendly: false`)
   - `"Software Engineer"` with `"1–2 years of experience"` -> `entry` (`isEntryLevelFriendly: true`)
4. **Provider security checks:**
   - Malicious `applyUrl: "https://evil.example/phish"` on an Ashby payload is rejected and replaced with canonical `https://jobs.ashbyhq.com/<board>/<id>/application`.
   - `descriptionPlain` containing `<script>alert(1)</script>` or `100,000` repeated characters causes no ReDoS lag (<50ms).

---

## 7. Non-Goals & Rejected Trade-Offs

- **Rejected: LLM/cloud-based YOE extraction.** Violates zero-dependency, offline, zero-latency, and privacy constraints. Deterministic rule-based parsing with explicit rule IDs guarantees auditability and reproducible <2% false-hide rates.
- **Rejected: Aggressive guessing on ambiguous multi-number lines.** Guessing `min(5, 4)` or `max(5, 4)` on `"5+ years X, plus 4+ years Y"` risks false hides when the two counts overlap or are alternatives; conservative `review` keeps users safe.
- **Non-Goal:** Greenhouse / Lever / Workday adapters (deferred until after Ashby pilot per `MVP_PLAN.md`, though `NormalizedJob` is already provider-agnostic with `provider: 'ashby'`).
