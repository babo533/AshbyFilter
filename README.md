# AshbyFilter

AshbyFilter adds conservative years-of-experience filtering, multi-track local resume matching, and private job triage (`Save` / `Applied` / `Dismiss`) to public Ashby-hosted employer job boards (`jobs.ashbyhq.com/*`).

## Features

- **Conservative YOE filtering:** Highlights stated minimums (`5+ YOE`, `2–4 YOE`, `≤2 YOE`), preferred ranges (`3+ YOE pref.`), and roles needing manual review (`Review YOE`) via a compact unified **`[ ≤ 2 yrs ▾ ]`** popover—keeping board rows calm by hiding `No YOE listed` wallpaper pills.
- **Multi-Resume Slots & Target Role Matching:** Store up to **5 tailored resume slots** (e.g., *Frontend*, *Applied AI*, *Product Manager*), each with its own extracted skills, **target role titles**, and independent YOE cap. Switching resume slots in Studio or on any Ashby board immediately surfaces matching roles, boosts title matches, and alerts you with a 1-click **Better fit** switch banner whenever another resume fits a role stronger.
- **Honest JD Scoring & `Matched` Filter:** Collapse 900-role boards down to skill-matched roles with 1 click, sort within departments via CSS flexbox (`Best match`), inspect `5/8 JD` match pills and popovers, and browse title-deduplicated **For You** matches across every visited company.
- **Private Shortlist & Cross-Board Workspace:** Save (`♥`), mark Applied, or Pass roles on hover or from job detail cards (with 4-second Undo and subtle `Viewed` dots), manage your **Shortlist** with private notes and CSV/JSON export, and explore domain-filtered **Insights**.
- **High-Contrast Marketplace UI:** Jet-black top bar, crisp white card grid with 1-click heart saves, elevated sticky Action Sheet, adaptive dark-mode Ashby overlays, and offline bundled `Plus Jakarta Sans` typography.

## Load locally in Chrome

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Select **Load unpacked** and choose the `AshbyFilter` directory containing `manifest.json`.
3. Open [Ashby’s careers page](https://jobs.ashbyhq.com/ashby) or any `jobs.ashbyhq.com/<company>` board, or click the **AshbyFilter** toolbar icon to launch **Studio**.
4. Import your resume(s) into one or more **Resume Slots** and pick target roles. Everything stays strictly local in `chrome.storage.local`.

## Privacy & architecture

- **Minimal permissions:** Requests only `storage` and public read access to `https://api.ashbyhq.com/*` (credentials omitted, redirects disabled, 32 MB stream cap). Zero servers, zero tracking, zero resume uploads. See [PRIVACY.md](PRIVACY.md).
- **Strict DOM safety:** All UI nodes, PDF text, and posting excerpts are rendered via DOM text APIs (`textContent`) with zero `innerHTML` or `eval`.
- **Tests:** Run the full offline unit test suite with Node using `node --test tests/*.test.mjs`.
- **Release bundle:** Build a clean Chrome Web Store `.zip` (`manifest.json`, `icons/`, `fonts/`, `src/` only) with `node scripts/package.mjs`.

## Multi-Company Backtest CLI

Benchmark both YOE extraction (`src/core/experience.mjs` v2.1.0) and resume/skill matching (`src/core/skills.mjs` v1.1.0) across **67 live public Ashby boards** spanning 6 industry verticals (AI, DevTools, Enterprise, Fintech, Consumer, Frontier — ~5,500 live postings):

```bash
# Run full 67-company live backtest
node scripts/backtest.mjs --concurrency=8

# Filter by sector or specific boards, or save/replay a deterministic snapshot
node scripts/backtest.mjs --sector=ai --out=/tmp/ai-report.json --md=/tmp/ai-report.md
node scripts/backtest.mjs --boards=openai,snowflake,ramp --save-corpus=/tmp/corpus.json
node scripts/backtest.mjs --corpus=/tmp/corpus.json
```

Latest 67-company live benchmark (`5,522` postings): **66.8% filterable** (`0` unparsed year-qualification misses, `0` false hides on audited flags), **3.7% review**, **1.2% preferred**, and **95.7%** technical role keyword coverage (avg `4.56` canonical skills/posting).

## References

- [Privacy Policy](PRIVACY.md)
- [MIT License](LICENSE)
- [MVP plan](MVP_PLAN.md)
- [Ashby public Job Postings API](https://developers.ashbyhq.com/docs/public-job-posting-api)
- [Chrome’s instructions for loading an unpacked extension](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked)
