# AshbyFilter

AshbyFilter adds conservative years-of-experience filtering, multi-track local resume matching, and private job triage (`Save` / `Applied` / `Dismiss`) to public Ashby-hosted employer job boards (`jobs.ashbyhq.com/*`).

## Features

- **Conservative YOE filtering:** Highlights stated minimums (`5+ YOE`, `2–4 YOE`, `≤2 YOE`), preferred ranges (`3+ YOE pref.`), and roles needing manual review (`Review YOE`) via a compact unified **`[ ≤ 2 yrs ▾ ]`** popover—keeping board rows calm by hiding `No YOE listed` wallpaper pills.
- **Multi-Track Resume & Match Studio:** Maintain up to 5 tailored local profiles (e.g., *Backend / Infra* vs. *Applied AI*) with per-profile YOE limits, switchable directly from any Ashby board bar or job detail card. Import PDF/TXT or paste text completely in browser memory; raw resume text is discarded immediately on save.
- **Honest JD Scoring & `Matched` Filter:** Collapse 900-role boards down to skill-matched roles with 1 click, sort within departments via CSS flexbox (`Best match`), inspect `5/8 JD` match pills and popovers, and browse title-deduplicated **Top Matches** with `Show more` and instant `×` dismiss + Undo.
- **Private Job Triage & Cross-Board Workspace:** Save, mark Applied, or Dismiss roles on hover or from job detail cards (with 4-second Undo and subtle `Viewed` dots), manage your **Cross-Board Matches** and **Saved & Applied** queue inside Studio (with private notes and CSV/JSON export), and explore domain-filtered **Market Trends**.
- **Origin × Braintrust Light & Dark UI:** Calm 2-row desktop toolbar, compact mobile filter drawer, adaptive dark-mode cards, and custom popup switches.

## Load locally in Chrome

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Select **Load unpacked** and choose the `AshbyFilter` directory containing `manifest.json`.
3. Open [Ashby’s careers page](https://jobs.ashbyhq.com/ashby) or any `jobs.ashbyhq.com/<company>` board, or click the **AshbyFilter** toolbar icon to launch **Resume & Match Studio**.
4. Import your resume or create profiles. Everything stays strictly local in `chrome.storage.local`.

## Privacy & architecture

- **Minimal permissions:** Requests only `storage` and public read access to `https://api.ashbyhq.com/*` (credentials omitted, redirects disabled, 32 MB stream cap). Zero servers, zero tracking, zero resume uploads.
- **Strict DOM safety:** All UI nodes, PDF text, and posting excerpts are rendered via DOM text APIs (`textContent`) with zero `innerHTML` or `eval`.
- **Tests:** Run the full unit test suite with Node using `node --test tests/*.test.mjs`.

## References

- [MVP plan](MVP_PLAN.md)
- [Ashby public Job Postings API](https://developers.ashbyhq.com/docs/public-job-posting-api)
- [Chrome’s instructions for loading an unpacked extension](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked)
