# AshbyFilter

AshbyFilter is a zero-build, zero-dependency Chrome Manifest V3 extension and Node.js CLI toolkit for public Ashby-hosted job boards (`jobs.ashbyhq.com`). It provides conservative years-of-experience parsing, multi-dimensional job filtering (YOE, seniority, work mode, location, employment type, role family), local on-device multi-track role-fit matching (`PRODUCT` / `SWE`), grounded Overleaf/LaTeX bullet tailoring, self-serve long-tail Ashby board discovery, and reproducible offline/live backtesting.

## Load locally in Chrome

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Select **Load unpacked** and choose the `AshbyFilter` directory containing `manifest.json`. No build step is required.
3. Open [Ashby’s careers page](https://jobs.ashbyhq.com/ashby) or any `jobs.ashbyhq.com/<board>` careers page.
4. Use the filter bar (**Max YOE**, **Max level**, **Mode**, **Location**, **Family**, **Type**, **Entry-level preset**) to narrow roles. **Show all** temporarily restores every listing on the page.
5. Click **Manage Profile** (or the extension popup) to import local `.pdf`, `.tex`, or pasted resumes into multiple tracks (e.g., `SWE` and `PRODUCT`), confirm your full-time years separately from internships/projects, and enable local fit badges, reversible **Best match** sorting, and the **Inspect & Tailor** Overleaf prep panel.

## Privacy & Security

- **Minimal permissions:** `permissions: ["storage"]` and `host_permissions: ["https://api.ashbyhq.com/*"]` only.
- **100% on-device matching:** Your profile, skills, projects, and bullets are stored locally in `chrome.storage.local` (`TRUSTED_CONTEXTS`) and are never transmitted over the network or injected into host-page DOM.
- **Zero fabrication:** Grounded Overleaf `\item` bullets are automatically verified against your source bullet metrics, entities, and wording, failing closed to verbatim source text on any mismatch.
- **Human-in-the-loop:** Direct Ashby `applyUrl` links only — no automated form submission.

## CLI Tools & Development

- **Run all unit tests:** `node --test tests/*.test.mjs`
- **Discover long-tail Ashby boards (HN Algolia, YC OSS Hiring, curated seeds, custom URLs):**
  `node src/cli/discover.mjs --sources hn,yc,seeds --top 30`
- **Run offline backtest & >=100 labeled audit:**
  `node src/cli/backtest.mjs --mode offline`
- **Run live benchmark with local resumes:**
  `node src/cli/backtest.mjs --mode live --resume product=/path/to/PRODUCT_RESUME.pdf --resume swe=/path/to/SWE_RESUME.pdf --out-md reports/benchmark-report.md --out-json reports/benchmark-report.json`

- [MVP plan](MVP_PLAN.md)
- [Ashby public Job Postings API](https://developers.ashbyhq.com/docs/public-job-posting-api)
- [Chrome’s instructions for loading an unpacked extension](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked)
