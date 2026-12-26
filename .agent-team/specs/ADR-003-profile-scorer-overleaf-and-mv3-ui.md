# ADR-003: Multi-Track Candidate Profile, Transparent Role-Fit Scorer, Grounded Overleaf Tailor & Zero-Build MV3 UI

- **Status:** Accepted
- **Date:** 2026-12-26
- **Author:** Software Architect (`architect`)
- **Linked Tickets:** `TKT-003`, `TKT-004`, `TKT-006`
- **Depends On:** `ADR-001` (`TKT-001`)

---

## 1. Context & Problem Statement

Early-career candidates frequently apply across two distinct tracks (for example, `PRODUCT` / APM / Product Operations vs. `SWE` / Software Engineering) using tailored versions of their resume, often authored in Overleaf/LaTeX. Today, AshbyFilter has no local profile, no role-fit matching, no bullet tailoring, and only a single numeric YOE input in `src/content.js`.

We must design four tightly aligned layers under strict **zero-build, zero-dependency ESM** and **`MVP_PLAN.md` security/privacy** constraints:
1. **Multi-Track Profile & Local Importer (`TKT-003`):** Versioned local profile supporting multiple tracks (`PRODUCT`, `SWE`, etc.), strictly separating full-time professional tenure from internships and projects, with zero-dependency text-based PDF + plain-text + `.tex` import and immediate disposal of raw input after confirmed save.
2. **Transparent Role-Fit Matcher (`TKT-003`):** Deterministic 0–100 scoring across all tracks with explicit evidence, track recommendation rationale, missing-keyword non-hiding invariant, and tie-preserving stable sort.
3. **Grounded Overleaf / LaTeX Bullet Tailor & Apply-Prep Engine (`TKT-004`):** Verified bullet bank, `.tex` plug-in adapter (`\item` / `\resumeItem{...}` extraction and patching), zero-fabrication tailoring with automated grounding verification and verbatim fallback, and structured human-in-the-loop apply-prep briefs (never blind auto-submit).
4. **Zero-Build Manifest V3 Chrome Extension UI (`TKT-006`):** Solves the classic non-module `content.js` vs. MV3 ESM module boundary cleanly while enforcing trusted-context storage isolation, DOM text-only rendering (`textContent`, never `innerHTML`), zero outbound profile transmission, and React-safe reversible best-match sorting on live Ashby boards.

---

## 2. Multi-Track Candidate Profile Schema (`src/core/profile.mjs`)

```ts
export const PROFILE_SCHEMA_VERSION = 1;
export const PROFILE_STORAGE_KEY = 'ashbyFilterProfileV1';
export const PREFERENCES_STORAGE_KEY = 'ashbyFilterPrefsV1';
export const LEGACY_MAX_YEARS_KEY = 'ashbyFilterMaxYears';

export type WorkCategory = 'full_time' | 'internship' | 'part_time' | 'research';

export interface WorkHistoryEntry {
  id: string;
  organization: string;
  role: string;
  category: WorkCategory;
  startDate: string;      // e.g. 'Aug 2026' or '2026-08'
  endDate: string;        // e.g. 'Present' or 'Aug 2026'
  durationMonths: number; // computed conservatively (>= 0), never auto-merged across categories
  location: string;
}

export interface ProjectEntry {
  id: string;
  name: string;
  techStack: string[];
  dates: string;
}

export interface VerifiedBullet {
  id: string;                      // stable e.g. 'swe-exp-01', 'product-proj-02'
  trackId: string;
  section: 'experience' | 'projects';
  organization: string;            // company or project name
  roleOrProject: string;           // role title or project name
  dates: string;
  rawText: string;                 // plain verified text (ground truth)
  latexSource: string | null;      // original raw .tex command if imported from .tex
  latexMacro: string;              // '\\item' or '\\resumeItem' etc.
  verifiedNumbers: string[];       // extracted numeric/metric tokens: ['4,000', '3', '4–5', '50+', '80%', '10,000+']
  verifiedEntities: string[];      // extracted proper nouns, tools, orgs, technical terms
  skills: string[];                // canonical skill tags present in this bullet
}

export interface CandidateTrack {
  id: string;                      // lowercase slug e.g. 'product', 'swe'
  label: string;                   // display name e.g. 'PRODUCT', 'SWE'
  targetRoleFamilies: RoleFamily[];// e.g. ['product', 'operations'] vs ['engineering', 'security', 'data_ml']
  approvedSkills: string[];        // user-confirmed canonical skills
  projectTags: string[];           // user-confirmed project skills/domains (NEVER inflate professional years)
  domainKeywords: string[];        // e.g. ['aml', 'cybersecurity', 'saas', 'developer tools', 'llm']
  workHistory: WorkHistoryEntry[];
  projects: ProjectEntry[];
  bulletBank: VerifiedBullet[];
}

export interface CandidateProfile {
  schemaVersion: 1;
  updatedAt: string;               // ISO-8601
  defaultTrackId: string;          // e.g. 'swe'
  professionalExperience: {
    confirmedYears: number;        // manually editable full-time professional years (0..50); NEVER sums skill years or internships/projects
    computedFullTimeMonths: number;// sum of non-overlapping full_time workHistory months ONLY
    internshipMonths: number;      // tracked strictly separately; NEVER added to confirmedYears
    projectCount: number;          // tracked strictly separately; NEVER added to confirmedYears
  };
  education: Array<{
    id: string;
    institution: string;
    degree: string;
    field: string;
    graduationDate: string;
    gpa: string | null;
  }>;
  tracks: Record<string, CandidateTrack>;
}
```

### Profile Invariants (`src/core/profile.mjs`)
- `createEmptyProfile()`, `validateProfile(profile)`, `migrateProfile(raw)`, `computeTenureSummary(workHistory, projects)`, `sanitizeProfileForStorage(profile)`.
- **Strict Tenure Separation:**
  - `computeTenureSummary` computes `computedFullTimeMonths` strictly from entries where `category === 'full_time'` (merging overlapping full-time date ranges so concurrent jobs aren't double-counted!).
  - `internshipMonths` is computed strictly from `category === 'internship'` and NEVER added to `confirmedYears` or `computedFullTimeMonths`.
  - Per-skill durations (e.g., "3 years Python + 3 years SQL") are NEVER tracked as additive years and NEVER summed into `confirmedYears`.
  - `projectTags` are stored separately from `professionalExperience`; matching a project tag boosts role-fit score without changing `confirmedYears`.
- **PII Stripping:** Profile schema intentionally has **NO fields** for phone number, email address, street address, LinkedIn URL, or raw resume blob. `sanitizeProfileForStorage` strips any unknown keys before persisting to `chrome.storage.local`.

---

## 3. Zero-Dependency Resume, PDF & `.tex` Importer (`src/core/resume-import.mjs`)

```ts
export const IMPORT_LIMITS = Object.freeze({
  maxInputBytes: 2 * 1024 * 1024,  // 2 MB
  maxPdfPages: 10,
  maxTextChars: 100_000,
  minExtractedChars: 80,           // below this -> scanned_or_unreadable_pdf fallback
});

export interface ResumeImportResult {
  ok: boolean;
  sourceKind: 'pdf' | 'text' | 'tex';
  reason?: 'input_too_large' | 'too_many_pages' | 'invalid_pdf' | 'scanned_or_unreadable_pdf' | 'empty_input';
  fallback?: 'paste_text';
  warnings: string[];
  draft?: {
    trackId: string;
    label: string;
    suggestedSkills: string[];
    suggestedProjectTags: string[];
    suggestedDomainKeywords: string[];
    suggestedRoleFamilies: RoleFamily[];
    suggestedFullTimeYears: number;
    internshipMonths: number;
    education: CandidateProfile['education'];
    workHistory: WorkHistoryEntry[];
    projects: ProjectEntry[];
    bulletBank: VerifiedBullet[];
  };
}

export async function extractTextFromPdfBytes(bytes: Uint8Array, options?: { maxPages?: number; maxInputBytes?: number }): Promise<{ ok: boolean; text?: string; pageCount?: number; reason?: string; warnings: string[] }>;
export function parseResumeTextToDraft(rawText: string, options: { trackId: string; label?: string }): ResumeImportResult;
export async function importResumeInput(input: { kind: 'pdf'; bytes: Uint8Array } | { kind: 'text' | 'tex'; text: string }, options: { trackId: string; label?: string }): Promise<ResumeImportResult>;
```

### Zero-Dependency Text-Based PDF Extraction Design
Verified directly against Overleaf/pdflatex PDF 1.5 resumes (`PRODUCT_RESUME.pdf`, `SWE_RESUME.pdf`):
1. **Guardrails first:** Check `bytes.byteLength <= maxInputBytes`, verify `%PDF-` header within first 1024 bytes, count `/Type\s*\/Page\b` (excluding `/Pages`) and reject if `> maxPdfPages` (`reason: 'too_many_pages'`).
2. **Stream Inflation (Cross-Platform Web Standard):** Locate `stream\r?\n...\r?\nendstream` blocks; for `/FlateDecode` streams, inflate via standard Web API **`new DecompressionStream('deflate')`** (natively supported in both Chrome 102+ and Node.js 22 with zero dependencies; fall back to `deflate-raw` if zlib header absent; cap decompressed stream output at 5 MB per stream to defend against zip-bomb PDFs!).
3. **Content Stream Text Extraction:**
   - Parse `BT ... ET` blocks, tracking `Td`/`TD`/`Tm`/`T*` vertical jumps (`|dy| > 2`) as newlines and horizontal `TJ` negative kerning offsets (`<= -180`) as spaces.
   - Decode PDF literal strings `(...)` (including balanced nested parens and octal escapes `\ddd`) and hex strings `<...>`.
   - Parse optional `beginbfchar` / `beginbfrange` `ToUnicode` CMaps when present (for Word/Google Docs/Chrome-printed PDFs).
   - Handle Overleaf Computer Modern / OT1 / CMSY10 font conventions cleanly:
     - Octal `\017` (`0x0F`) at bullet start -> `• `
     - Standard OT1 ligatures (`\013`->`ff`, `\014`->`fi`, `\015`->`fl`, `\016`->`ffi`, `\017` intra-word -> `ffl`)
     - CMSY10 pipe glyph `(j)` isolated between contact segments -> ` | `
4. **Scanned / Unreadable PDF Detection:**
   - Compute printable alphanumeric character count and printable ratio. If `< minExtractedChars` (80) or ratio `< 0.55`, return `{ ok: false, reason: 'scanned_or_unreadable_pdf', fallback: 'paste_text', warnings: [...] }`.
5. **PII Disposal & Editable Preview:**
   - Strip top contact line (emails, phone numbers, URLs) before constructing the draft.
   - `draft` is returned for user review/editing; raw `bytes` and `rawText` are NOT stored on `draft` and are discarded immediately after confirmation.

---

## 4. Transparent Multi-Track Role-Fit Scorer (`src/core/matcher.mjs`)

```ts
export const MATCHER_VERSION = '1.0.0';

export interface TrackMatchScore {
  trackId: string;
  trackLabel: string;
  score: number;                   // integer 0..100
  breakdown: {
    skillScore: number;            // 0..45
    projectScore: number;          // 0..20
    roleFamilyScore: number;       // 0..20
    experienceFitScore: number;    // 0..15
  };
  matchedSkills: string[];         // distinct canonical skills matched in job
  matchedProjects: Array<{ tag: string; projectName: string }>;
  roleAlignment: {
    matched: boolean;
    jobRoleFamily: RoleFamily;
    trackTargets: RoleFamily[];
  };
  experienceFit: {
    status: 'strong' | 'unspecified' | 'stretch' | 'above_limit';
    rationale: string;
  };
  gaps: string[];                  // up to 6 high-signal job skills not in track (informational ONLY)
}

export interface JobMatchResult {
  jobId: string;
  matcherVersion: string;
  recommendedTrackId: string;
  recommendedTrackLabel: string;
  recommendedScore: number;        // 0..100
  recommendationRationale: string;
  perTrack: Record<string, TrackMatchScore>;
}

export function scoreJobForProfile(job: NormalizedJob, profile: CandidateProfile, evaluation?: JobFilterEvaluation): JobMatchResult;
export function sortJobsByMatch<T extends { id: string; boardIndex: number; match?: JobMatchResult | null }>(items: T[]): T[];
```

### Canonical Skill Taxonomy & Scoring Formula
- **Canonical Alias Normalization (`src/core/skills-taxonomy.mjs`):**
  - Maps aliases to canonical tokens with word-boundary-safe matching (handling `C++`, `C#`, `.NET`, `Node.js`, `Next.js`, `HTML/CSS`, `UI/UX`, `A/B testing`, `CI/CD`):
    - e.g., `js` -> `JavaScript`, `ts` -> `TypeScript`, `postgres`/`postgresql` -> `PostgreSQL`, `k8s` -> `Kubernetes`, `llm`/`llms`/`large language models` -> `LLMs`, `ai agents`/`agentic` -> `AI Agents`, `rest`/`restful`/`rest apis` -> `REST APIs`, `a/b testing`/`ab testing`/`experimentation` -> `A/B Testing`, `pm`/`product management` -> `Product Management`.
- **Component Weights (Total = 100):**
  1. **`skillScore` (0..45):** Count distinct matched `track.approvedSkills` found in `job.title` (weight `1.5`) or `job.description` (weight `1.0`). Normalize smoothly against the job's detected skill demand `Math.max(4, Math.min(12, jobKnownSkills.length))` so roles with concise JDs aren't unfairly penalized: `Math.round(45 * Math.min(1, weightedMatches / denom))`.
  2. **`projectScore` (0..20):** Count distinct matched `track.projectTags` (plus project `techStack` / project domain terms) present in the job; up to 4 distinct matches -> `Math.min(20, matchedProjectTags.length * 6)` (so 1 strong project match yields +6, 2 yields +12, 3 yields +18, 4+ yields 20). Surfaces relevant roles without changing professional tenure!
  3. **`roleFamilyScore` (0..20):**
     - `16` points if `jobRoleFamily` is in `track.targetRoleFamilies` (plus `+4` if any `track.domainKeywords` or track-specific title signal matches, e.g., `"Product Manager"` / `"APM"` for `PRODUCT`, `"Software Engineer"` / `"Full Stack"` / `"iOS"` for `SWE`).
     - `8` points for adjacent family (e.g., `data_ml` or `security` for `SWE`, `design` or `gtm_sales` for `PRODUCT`).
     - `0` points for unrelated family.
  4. **`experienceFitScore` (0..15):**
     - Uses `profile.professionalExperience.confirmedYears` (NEVER inflated by internships/projects!):
     - `15` (`'strong'`): `seniority.isEntryLevelFriendly` OR (`experience.kind === 'stated'` and `experience.minimum <= confirmedYears + 1`).
     - `10` (`'unspecified'`): `experience.kind === 'unspecified' | 'review' | 'preferred'` and `seniority.rank` is `null` or `<= SENIORITY_ORDER.mid`.
     - `5` (`'stretch'`): `experience.minimum === confirmedYears + 2` OR `seniority.level === 'mid'` when `confirmedYears <= 1`.
     - `0` (`'above_limit'`): `experience.filterable && experience.minimum > confirmedYears + 2` OR `seniority.rank >= SENIORITY_ORDER.senior`.
- **Invariants:**
  - **Missing keyword NEVER hides a role:** `scoreJobForProfile` has zero `hidden` side-effects.
  - **Deterministic tie-break:**
    - Track tie-break: higher `score` -> `profile.defaultTrackId` -> alphabetical `trackId`.
    - Job list sort (`sortJobsByMatch`): higher `recommendedScore` -> original `boardIndex` ascending (exact board order preserved on ties!).

---

## 5. Grounded Overleaf / LaTeX Bullet Tailor & Apply-Prep Engine (`src/core/overleaf.mjs`)

```ts
export const OVERLEAF_VERSION = '1.0.0';

export interface ParsedTexBullet {
  id: string;
  macro: string;          // '\\item' | '\\resumeItem' | '\\resumeSubItem'
  rawLatex: string;       // exact original LaTeX command
  plainText: string;      // unescaped plain text for grounding
  startIndex: number;     // offset in original .tex string
  endIndex: number;
}

export interface GroundingVerification {
  verified: boolean;
  reasons: string[];      // empty when verified === true
  checkedNumbers: string[];
  checkedEntities: string[];
}

export interface TailoredBullet {
  sourceBulletId: string;
  organization: string;
  roleOrProject: string;
  dates: string;
  relevanceScore: number;
  matchedTerms: string[];
  mode: 'grounded_emphasis' | 'verbatim_fallback';
  latex: string;          // ready-to-paste Overleaf \item or original macro
  plainText: string;
  verification: GroundingVerification;
  fallbackUsed: boolean;
}

export interface ApplyPrepBrief {
  schemaVersion: 1;
  generatedAt: string;
  job: {
    id: string;
    board: string;
    title: string;
    location: string;
    workMode: WorkMode;
    department: string;
    employmentType: EmploymentType;
    jobUrl: string;
    applyUrl: string;
  };
  match: {
    recommendedTrackId: string;
    recommendedTrackLabel: string;
    recommendedScore: number;
    rationale: string;
    matchedSkills: string[];
    matchedProjects: Array<{ tag: string; projectName: string }>;
    gaps: string[];
  };
  tailoredBullets: TailoredBullet[];
  overleafBlock: string;  // ready-to-paste LaTeX block with % Source: <bulletId> comments
  checklist: string[];    // explicit human-in-the-loop verification items; NO auto-submit
}

export function escapeLatex(text: string): string;
export function unescapeLatexToPlain(latex: string): string;
export function parseTexBullets(texSource: string, options?: { trackId?: string }): ParsedTexBullet[];
export function patchTexBullets(texSource: string, replacements: Map<string, string>): string;
export function extractVerifiedNumbers(text: string): string[];
export function extractVerifiedEntities(text: string): string[];
export function verifyGroundedBullet(sourceBullet: VerifiedBullet, candidateLatex: string): GroundingVerification;
export function tailorBulletsForJob(job: NormalizedJob, track: CandidateTrack, options?: { maxBullets?: number; emphasizeMatches?: boolean }): TailoredBullet[];
export function buildApplyPrepBrief(job: NormalizedJob, matchResult: JobMatchResult, tailoredBullets: TailoredBullet[]): ApplyPrepBrief;
export function formatApplyPrepMarkdown(brief: ApplyPrepBrief): string;
```

### Zero-Fabrication Grounding Architecture
1. **LaTeX Escaping (`escapeLatex`):**
   - Escapes `\`, `{`, `}`, `%`, `&`, `$`, `#`, `_`, `~`, `^` in single pass using a lookup map (`\` -> `\textbackslash{}`, `&` -> `\&`, `%` -> `\%`, `$` -> `\$`, `#` -> `\#`, `_` -> `\_`, `{` -> `\{`, `}` -> `\}`, `~` -> `\textasciitilde{}`, `^` -> `\textasciicircum{}`).
   - Preserves clean typographic dashes (`–` -> `--`, `—` -> `---`) safely for pdflatex/Overleaf!
2. **`.tex` Plug-in Adapter (`parseTexBullets` & `patchTexBullets`):**
   - Supports standard `\item ...` (up to next `\item` or `\end{itemize}`/`\end{enumerate}`) AND brace-balanced Overleaf resume macros (`\resumeItem{...}`, `\resumeSubItem{...}{...}`).
   - `patchTexBullets` replaces ONLY matched bullet spans in reverse offset order, preserving 100% of surrounding `\documentclass`, preamble, custom commands, spacing macros, and section headers!
3. **Fact-Preserving Tailoring (`tailorBulletsForJob`):**
   - Ranks `track.bulletBank` by distinct overlap with job title/description skills, project tags, and domain tokens (with mild diversity cap so a single role doesn't crowd out top project bullets unless clearly dominant).
   - For each top bullet, builds an Overleaf-ready `\item` (or original `bullet.latexMacro` wrapper):
     - Starts from `escapeLatex(bullet.rawText)`.
     - If `emphasizeMatches !== false`, wraps up to 3 **exact verbatim matched substrings** already inside `bullet.rawText` with `\textbf{...}` (never inserting new words, never rewording claims, never altering metrics!).
   - Runs `verifyGroundedBullet(sourceBullet, candidateLatex)` on EVERY generated bullet (and exposes `verifyGroundedBullet` directly so QA can test adversarial fabricated bullets!).
4. **Automated Grounding Verifier (`verifyGroundedBullet`):**
   - Strips allowed formatting macros (`\textbf{...}`, `\emph{...}`, `\textit{...}`, `\item`, `\resumeItem{...}`) and unescapes LaTeX symbols back to normalized plain text.
   - **Check 1 — Balanced Braces & No Unescaped Specials:** Rejects unbalanced `{`/`}` or unescaped `%`, `&`, `$`, `#`, `_` outside macro commands (`reason: 'unsafe_latex_syntax'`).
   - **Check 2 — Numeric/Metric Invariance:** Every numeric/metric token extracted from candidate (`/\d[\d,.]*(?:\s*[-–—]\s*\d[\d,.]*)?(?:\+|%|x|k|m|b)?/gi`) MUST appear with equal-or-lesser multiplicity in `sourceBullet.verifiedNumbers` (`reason: 'unverified_number:<token>'`). Rejects ANY invented metric (e.g., changing `4,000` -> `40,000` or adding `99%`).
   - **Check 3 — Entity & Technical Term Invariance:** Every entity/proper-noun/skill token in candidate MUST exist in `sourceBullet.rawText` / `sourceBullet.verifiedEntities` (case-insensitive normalized). Rejects ANY injected tool/employer (e.g., adding `Kubernetes` or `Google` when not in source!).
   - **Check 4 — Lexical Containment:** Every normalized alphanumeric word token (`len >= 3`) in candidate MUST exist in the source bullet's word set (`reason: 'unverified_claim_token:<word>'`). Zero hallucinated achievements or action verbs!
   - **Fail-Closed Verbatim Fallback:** If `verification.verified === false`, `tailorBulletsForJob` MUST discard the candidate, emit `formatVerbatimLatex(sourceBullet)`, re-verify it, and set `mode: 'verbatim_fallback'`, `fallbackUsed: true`.

---

## 6. Zero-Build Manifest V3 Chrome Extension Architecture (`TKT-006`)

### 6.1 Solving the Classic Content Script vs. MV3 ESM Boundary

In Chrome Manifest V3, `content_scripts` run as classic scripts (cannot specify `"type": "module"` directly in `manifest.json`), while `background.service_worker` (`"type": "module"`) and extension pages (`src/ui/*.html` with `<script type="module">`) support native ESM with **zero build step**.

**Architectural Decision:** Keep **all core ESM logic inside trusted extension contexts** (`src/background.mjs` + `src/ui/*.mjs`) and keep `src/content.js` as a thin, pure-DOM, classic-script view controller that talks to `src/background.mjs` via validated `chrome.runtime.sendMessage` contracts.

```
┌─────────────────────────────────────────────────────────────────────────┐
│ HOST PAGE: https://jobs.ashbyhq.com/<board> (UNTRUSTED DOM)             │
│                                                                         │
│  src/content.js (classic IIFE, DOM text APIs ONLY, ZERO innerHTML)      │
│   • Renders innate multi-dim filter bar + "Show all" + "Best match"     │
│   • Renders YOE badge + Seniority/WorkMode chip + Fit badge (84% · SWE) │
│   • Renders "Match & Overleaf" button -> asks worker to open Inspector  │
│   • NEVER receives raw resume text, bullets, project text, or PII!      │
└───────────────────────────────┬─────────────────────────────────────────┘
                                │ chrome.runtime.sendMessage (validated)
                                ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ TRUSTED EXTENSION CONTEXTS (chrome-extension://<id>)                    │
│                                                                         │
│  src/background.mjs (MV3 ES Module Service Worker)                      │
│   • chrome.storage.local.setAccessLevel({ accessLevel:'TRUSTED_CONTEXTS'})
│   • Imports src/providers/ashby.mjs + src/core/{experience,seniority,   │
│     filters,profile,matcher,overleaf}.mjs directly (ZERO build step!)   │
│   • Fetches https://api.ashbyhq.com/posting-api/job-board/<board> ONLY  │
│   • Caches normalized board jobs (5m TTL, max 20 boards, deduped)       │
│   • Evaluates filters & scores locally on-device (ZERO network egress)  │
│   • Returns ONLY public job metadata + aggregate numeric fit to content │
│   • Serves full match evidence + Overleaf bullets ONLY to extension UI  │
│                                                                         │
│  src/ui/popup.html + popup.mjs     (action.default_popup)               │
│   • Active tab status, quick jump to Profile Manager & Inspector        │
│                                                                         │
│  src/ui/profile.html + profile.mjs (options_page — Multi-Track Manager) │
│   • PDF upload (ArrayBuffer -> resume-import.mjs), paste fallback,      │
│     raw .tex bullet import, editable skills/projects/full-time tenure,  │
│     Save Confirmed Profile, Delete Profile (clears storage completely)  │
│                                                                         │
│  src/ui/inspector.html + inspector.mjs (Match & Overleaf Panel)         │
│   • Opened via chrome-extension://<id>/src/ui/inspector.html?board=&id= │
│   • Displays full private match breakdown, matched skills/projects,     │
│     gaps, verified Overleaf \item bullets, 1-click Copy, direct Apply   │
└─────────────────────────────────────────────────────────────────────────┘
```

### 6.2 Updated `manifest.json` Contract
- Keep `"manifest_version": 3`, `"minimum_chrome_version": "102"`.
- Keep `"permissions": ["storage"]` (no extra broad permissions needed! `chrome.tabs.create` and `chrome.runtime.openOptionsPage` require ZERO extra permissions!).
- Keep `"host_permissions": ["https://api.ashbyhq.com/*"]` strictly minimal!
- Add:
  - `"action": { "default_title": "AshbyFilter", "default_popup": "src/ui/popup.html" }`
  - `"options_page": "src/ui/profile.html"`
- Note: NO `web_accessible_resources` needed because `content.js` does not dynamically import modules or embed iframes into the host page — eliminating an entire class of host-page probing / fingerprinting surfaces!

### 6.3 Typed Message Protocol (`src/background.mjs`)

Every message handler MUST validate `sender.id === chrome.runtime.id`.

#### A. Content-Script Messages (requires `Boolean(sender.tab) && sender.frameId === 0` AND valid `boardFromUrl(sender.url)`):
1. **`ashbyfilter:get-board-data`** (and backward-compatible alias **`ashbyfilter:get-experience`**):
   - Request: `{ type: 'ashbyfilter:get-board-data', filters?: FilterCriteria }`
   - Response:
     ```ts
     {
       ok: true,
       board: string,
       hasProfile: boolean,
       preferences: StoredFilterPreferences,
       jobs: Array<{
         id: string;
         title: string;
         location: string;
         secondaryLocations: string[];
         workMode: WorkMode;
         employmentType: EmploymentType;
         roleFamily: RoleFamily;
         applyUrl: string;
         experience: ExperienceAssessment;
         seniority: SeniorityAssessment;
         filterDecision: { visible: boolean; hidden: boolean; hiddenBy: FilterReason[] };
         // Aggregate-only fit summary (ZERO private resume/project text leaked to host DOM!)
         fitSummary: {
           recommendedTrackId: string;
           recommendedTrackLabel: string;
           recommendedScore: number;
           matchedSkillCount: number;
           matchedProjectCount: number;
         } | null;
       }>
     }
     ```
2. **`ashbyfilter:save-preferences`**:
   - Request: `{ type: 'ashbyfilter:save-preferences', preferences: StoredFilterPreferences }`
   - Validates and sanitizes all filter fields before saving under `PREFERENCES_STORAGE_KEY` in `chrome.storage.local` (also migrates legacy `ashbyFilterMaxYears` on first read).
3. **`ashbyfilter:open-inspector`**:
   - Request: `{ type: 'ashbyfilter:open-inspector', jobId: string }`
   - Validates `jobId` against strict UUID regex and `board` from `sender.url`, then calls `chrome.tabs.create({ url: chrome.runtime.getURL(`src/ui/inspector.html?board=${encodeURIComponent(board)}&jobId=${encodeURIComponent(jobId)}`) })`.
4. **`ashbyfilter:open-profile`**:
   - Request: `{ type: 'ashbyfilter:open-profile' }` -> calls `chrome.runtime.openOptionsPage()`.

#### B. Trusted Extension-Page-Only Messages (requires `sender.origin === new URL(chrome.runtime.getURL('')).origin` — REJECTS all content scripts / `https://` senders!):
1. **`ashbyfilter:get-profile`** -> returns `{ ok: true, profile: CandidateProfile | null }`.
2. **`ashbyfilter:save-profile`** -> validates & sanitizes via `sanitizeProfileForStorage`, writes to `chrome.storage.local` under `PROFILE_STORAGE_KEY`, notifies active Ashby tabs (or tabs re-query on storage/message trigger).
3. **`ashbyfilter:delete-profile`** -> calls `chrome.storage.local.remove(PROFILE_STORAGE_KEY)`, returns `{ ok: true }`.
4. **`ashbyfilter:get-job-inspector`** -> Request: `{ type: 'ashbyfilter:get-job-inspector', board: string, jobId: string }`. Validates `board` and `jobId`, loads cached/fetched job + stored `CandidateProfile`, runs `scoreJobForProfile` + `tailorBulletsForJob` + `buildApplyPrepBrief`, returns full private `ApplyPrepBrief` + `JobMatchResult` + `ExperienceAssessment` + `SeniorityAssessment` strictly to the extension-owned inspector page!

### 6.4 React-Safe Reversible Best-Match Sorting in `src/content.js`

Ashby boards are React SPAs. Moving DOM nodes with `appendChild`/`insertBefore` breaks React reconciliation when the user types in Ashby's native search box or selects Ashby's native department/location dropdowns.

**Solution — Pure CSS `order` Sorting:**
- Track each annotated row's native DOM index `boardIndex` (captured in document order on each `render()` pass).
- When `sortByBestMatch === true` and `hasProfile === true`:
  - Group visible rows by their direct parent element `container = row.parentElement`.
  - Add `.ashbyfilter-sorted-container` (`display: flex; flex-direction: column;`) ONLY to containers holding `>= 2` job rows (leaving single-row containers and department wrappers untouched).
  - Compute stable sort over each container's rows by `(fitSummary?.recommendedScore ?? -1) desc`, tie-breaking by `boardIndex asc`.
  - Assign `row.style.order = String(sortedIndex)` (non-job siblings inside the container keep `order: -1` if they precede the first job row, e.g. section headers!).
- When `sortByBestMatch === false` OR `showAll` / reset:
  - Remove `.ashbyfilter-sorted-container` from all touched containers and clear `row.style.order = ''`.
- Result: 100% reversible, exact tie-order preservation, and ZERO React DOM-tree mutation crashes!

### 6.5 Strict Security & Privacy Controls (All `MVP_PLAN.md` Gates)
1. **Zero `innerHTML` / `outerHTML` / `insertAdjacentHTML` / `document.write`:** Every UI file (`src/content.js`, `src/ui/popup.mjs`, `src/ui/profile.mjs`, `src/ui/inspector.mjs`) builds DOM strictly via `document.createElement`, `textContent`, and validated `href` (`https://jobs.ashbyhq.com/...` only for apply links!).
2. **Trusted Storage Isolation:** `background.mjs` calls `chrome.storage.local.setAccessLevel?.({ accessLevel: 'TRUSTED_CONTEXTS' })` at module initialization so host-page/content-script contexts cannot directly read `ashbyFilterProfileV1`.
3. **Zero Outbound Profile Transmission:** No `fetch` call anywhere accepts or serializes profile, resume, skill, project, or bullet data. Only `https://api.ashbyhq.com/posting-api/job-board/<validatedBoard>` is fetched by the extension, with `credentials: 'omit'`.
4. **Zero Sensitive Logging:** No `console.log` of resume text, contact info, profile contents, or job bullets.
5. **Graceful Degradation:** If `background.mjs` is unreachable or Ashby API fails, `content.js` displays an error banner with a `Retry` button and keeps ALL native Ashby listings visible and interactive.
6. **Trusted Events:** Control handlers in `content.js` check `event.isTrusted` before modifying state or invoking extension messages.

---

## 7. Scalability, Concurrency & Failure-Mode Analysis

- **MV3 Service Worker Lifecycle:** MV3 service workers suspend after ~30s of inactivity, clearing the in-memory `cache` Map. If a user clicks `"Match & Overleaf"` after worker sleep, `ashbyfilter:get-job-inspector` transparently re-fetches `board` via `fetchListedJobs` (deduplicated via `pending` Map) — zero broken inspector pages after idle wakeup!
- **Storage Quota:** `chrome.storage.local` provides 10 MB (plenty for multi-track JSON profiles, which average 15–50 KB after stripping raw PDF bytes). Enforce a 512 KB sanity cap on serialized profile size before saving.
- **UI Responsiveness:** `content.js` batches `MutationObserver` callbacks via `requestAnimationFrame` (`schedule()`), and requests filter re-evaluation cleanly (or caches the board's public `jobs` metadata array in `content.js` and sends filter updates only when preferences persist, OR runs fast local filter evaluation in `background.mjs` via message <5ms per board!). Note: computing filter decisions in `background.mjs` guarantees single-source-of-truth parity with `src/core/filters.mjs` without duplicating logic in `content.js`!
- **Clipboard Fallback:** In `inspector.mjs`, use `navigator.clipboard.writeText(latex)` with graceful fallback selection/status message if clipboard permission is unavailable.

---

## 8. Concrete File-Level Guidance for Developer

1. **TKT-003 modules:**
   - `src/core/skills-taxonomy.mjs`: Canonical skill dictionary, alias normalization, word-boundary matcher (handling `C++`, `C#`, `Node.js`, `HTML/CSS`, `A/B testing`).
   - `src/core/profile.mjs`: Versioned schema, tenure calculator (strict full-time vs internship/project separation), migration, validation, PII sanitizer.
   - `src/core/resume-import.mjs`: Zero-dependency Web `DecompressionStream` PDF text extractor, scanned-PDF detection, paste/text/tex draft parser, size/page caps.
   - `src/core/matcher.mjs`: Multi-track scorer (0–100), track recommendation + rationale, gap reporter (never hides), tie-preserving `sortJobsByMatch`.
   - `tests/profile-matcher.test.mjs`: Comprehensive unit tests (synthetic personas only!).
2. **TKT-004 modules:**
   - `src/core/overleaf.mjs`: `escapeLatex`, `unescapeLatexToPlain`, `parseTexBullets`, `patchTexBullets`, `extractVerifiedNumbers`, `extractVerifiedEntities`, `verifyGroundedBullet`, `tailorBulletsForJob`, `buildApplyPrepBrief`, `formatApplyPrepMarkdown`.
   - `tests/overleaf.test.mjs`: Includes adversarial fabrication-rejection tests (invented percentages, altered metrics, injected unverified skills/employers, malformed LaTeX braces/unescaped `%`/`&`, `.tex` macro preservation, verbatim fallback guarantee).
3. **TKT-006 modules:**
   - `manifest.json`: Add `action` (`src/ui/popup.html`) and `options_page` (`src/ui/profile.html`); keep minimal `permissions: ["storage"]` and `host_permissions: ["https://api.ashbyhq.com/*"]`.
   - `src/background.mjs`: Export testable pure handler factory `createBackgroundController({ storage, fetchBoard, openTab, openOptions })` (so Node tests can test `background.mjs` thoroughly with mocked Chrome APIs!) alongside MV3 Chrome listener wiring, trusted-context `setAccessLevel`, sender origin/tab enforcement, and message routing.
   - `src/content.js` & `src/content.css`: Upgrade filter bar (max YOE, max seniority, work mode, location search, employment type, role family, `Show all`, `Best match` sort toggle, `Manage Profile` link), per-row badges (YOE + seniority/mode + fit score/track + `Match & Overleaf` button), CSS-`order` reversible sorting, strict `textContent` rendering.
   - `src/ui/popup.html`, `src/ui/popup.mjs`, `src/ui/profile.html`, `src/ui/profile.mjs`, `src/ui/inspector.html`, `src/ui/inspector.mjs`, `src/ui/ui.css`: Clean, accessible, zero-dependency extension pages using ES modules and DOM text APIs only.
   - `tests/extension.test.mjs`: Automated Node tests verifying controller sender validation, legacy preference migration, profile persistence & deletion, zero outbound profile network transmission (spy on `fetch`), XSS/untrusted string safety (no `innerHTML` static audit + DOM renderer test), and reversible filter/sort logic.

---

## 9. Critical Edge Cases for QA

1. **Tenure Separation:** Candidate with 4 months full-time + 3 internships (9 months) + 2 projects + 15 skills MUST compute `computedFullTimeMonths: 4`, `internshipMonths: 9`, `confirmedYears: 0` (or user-confirmed `0`–`1`), NEVER `1.1` or `15+` years!
2. **Oversized & Malformed Resumes:** PDF > 2 MB -> `input_too_large`; PDF > 10 pages -> `too_many_pages`; random bytes / truncated PDF -> `invalid_pdf`; image-only PDF with no text operators -> `scanned_or_unreadable_pdf` + `fallback: 'paste_text'`.
3. **Adversarial Grounding Verification:**
   - Source: `"Built Slack delivery reaching 10,000+ employees across 10 clients."`
   - Fabricated candidate `"Built Slack delivery reaching 50,000+ employees across 10 clients."` -> REJECTED (`unverified_number:50,000+`).
   - Fabricated candidate `"Built Kubernetes Slack delivery reaching 10,000+ employees across 10 clients."` -> REJECTED (`unverified_entity`/`unverified_claim_token:kubernetes`).
   - Unescaped `"Measured 80% rate & 100% uptime"` -> REJECTED (`unsafe_latex_syntax`).
   - Verify `tailorBulletsForJob` falls back to properly escaped verbatim source bullet (`fallbackUsed: true`, `verification.verified: true`).
4. **Missing Keyword Never Hides & Tie Stability:** Job matching 0 skills still gets `visible: true` (never hidden by scorer); two jobs with identical score `72` remain in exact original board order.
5. **MV3 Privacy & XSS Audit:**
   - Content script sender attempting `ashbyfilter:get-profile` or `ashbyfilter:get-job-inspector` MUST be rejected (`{ ok: false }`).
   - Untrusted job title/description `<img src=x onerror=alert(1)>` rendered via `textContent` appears literally as text, never parsed as HTML.
   - `ashbyfilter:get-board-data` response contains ZERO raw resume text, bullets, contact details, or project descriptions.
   - `Delete Profile` completely removes `ashbyFilterProfileV1` from `chrome.storage.local` and resets board badges to non-personalized mode.
   - Zero static occurrences of `innerHTML`, `outerHTML`, `insertAdjacentHTML`, or `eval` across `src/`.

---

## 10. Non-Goals & Rejected Trade-Offs

- **Rejected: Bundling `pdf.js` or a build step (Webpack/Vite/esbuild).** Breaks the zero-build "Load unpacked directly from repo root" workflow and adds megabytes of vendored code. A focused, bounded pure-ESM `DecompressionStream` PDF extractor handles text-based PDFs (including Overleaf/pdflatex) in ~250 lines and gracefully directs scanned/exotic PDFs to the paste fallback required by `MVP_PLAN.md`.
- **Rejected: Injecting private match details or Overleaf bullets into the Ashby host page DOM (even via Shadow DOM).** Host page scripts can still inspect or tamper with open shadow roots or observe DOM mutations; `MVP_PLAN.md` explicitly requires keeping private match details inside extension-owned UI (`chrome-extension://`).
- **Rejected: Auto-filling or auto-submitting job applications.** Violates human-in-the-loop safety guarantees; apply-prep briefs always link directly to the validated Ashby `applyUrl` for manual candidate review and submission.
- **Rejected: DOM node reordering via `appendChild` for best-match sorting.** Corrupts React SPA reconciliation on Ashby boards; CSS `order` on flex-column containers achieves exact, reversible sorting without moving a single DOM node.
