# AshbyFilter

AshbyFilter adds color-coded years-of-experience badges, requirement evidence popovers, and 100% local resume keyword matching to public Ashby-hosted employer job boards (`jobs.ashbyhq.com/*`).

## Features

- **Conservative YOE extraction:** Highlights stated minimums (`5+ YOE`, `2–4 YOE`, `≤2 YOE`), preferred ranges (`3+ YOE pref.`), and roles needing manual review (`Review YOE`) while safely keeping preferred, alternative-degree, and unlisted roles visible.
- **On-device Resume & Match Studio:** Import a PDF or `.txt` resume (or paste resume text) to extract canonical engineering skills and separate project/domain tags cleanly—zero AI rewrites, zero server uploads, raw resume text discarded immediately on save.
- **Board ranking & Top Matches:** Score every posting (`Best match` CSS sorting inside departments), inspect the cross-department **Top Matches** shortlist card, and hover or tap match badges for **Matched Skills**, **Matched Projects**, and **Missing JD Keywords**.
- **Job Detail Keyword Gap & Market Trends:** View extracted YOE evidence, coverage progress, and 1-click `+ Add` missing skill chips on any role detail page, plus aggregated **Top Board Keywords** from boards you browse.
- **Origin-inspired light & dark UI:** Clean hairline cards across board panels, popovers, toolbar popup, and Studio page with automatic dark-mode adaptation.

## Load locally in Chrome

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Select **Load unpacked** and choose the `AshbyFilter` directory containing `manifest.json`.
3. Open [Ashby’s careers page](https://jobs.ashbyhq.com/ashby) or any `jobs.ashbyhq.com/<company>` board, or click the **AshbyFilter** toolbar icon to launch **Resume & Match Studio**.
4. Set **Max YOE** or import your resume. Settings and tag lists remain strictly local in `chrome.storage.local`.

## Privacy & architecture

- **Minimal permissions:** Requests only `storage` and public read access to `https://api.ashbyhq.com/*` (credentials omitted, redirects disabled, 32 MB stream cap). Resume parsing runs 100% in browser memory; PII is stripped before tag extraction.
- **Strict DOM safety:** All UI nodes, PDF text, and posting excerpts are rendered via DOM text APIs (`textContent`) with zero HTML string injection (`innerHTML` / `eval`).
- **Tests:** Run the unit test suite with Node using `node --test tests/*.test.mjs`.

## References

- [MVP plan](MVP_PLAN.md)
- [Ashby public Job Postings API](https://developers.ashbyhq.com/docs/public-job-posting-api)
- [Chrome’s instructions for loading an unpacked extension](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked)
