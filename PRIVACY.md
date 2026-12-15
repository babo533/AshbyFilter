# Privacy Policy — AshbyFilter

**Effective date:** December 14, 2026

AshbyFilter is built to run **100% locally in your browser**. We do not operate any backend servers, analytics pipelines, advertising trackers, or cloud databases.

## Data We Collect or Transmit

- **None.** AshbyFilter does **not** collect, transmit, sell, or share any personal data, browsing history, resume contents, skills, job triage notes, or usage telemetry with the developer or any third party.

## How Local Data Works

When you use AshbyFilter:

1. **Resume parsing (in-memory only):** If you drop a PDF/TXT resume or paste text into **Resume Slots**, AshbyFilter extracts structured skill keywords, target role suggestions, and an estimated years-of-experience count entirely inside local browser memory. Raw resume text is **never uploaded** and is discarded from memory as soon as you save or discard the draft.
2. **Local storage (`chrome.storage.local`):** Your saved resume slot tags (skills, focus areas, target role titles, YOE caps), private job shortlist (`Saved` / `Applied` / `Passed` + personal notes), and compact public job metadata from Ashby boards you visit are stored exclusively on your device via Chrome’s local extension storage. You can export or permanently delete all local data anytime from the **Privacy** tab in AshbyFilter Studio.
3. **Public Ashby job board reads (`https://api.ashbyhq.com/*`):** When you visit a public `jobs.ashbyhq.com/<company>` page, AshbyFilter fetches that company’s public job postings JSON directly from Ashby’s public Job Postings API with credentials omitted (`credentials: "omit"`) and redirects disabled. No user profile, resume, or identifying information is sent in these requests.

## Chrome Extension Permissions Justification

- **`storage`:** Stores your local resume slots, filter preferences, and private shortlist/notes in `chrome.storage.local` on your device.
- **`https://api.ashbyhq.com/*`:** Reads public job posting descriptions from Ashby’s public Job Postings API for the specific `jobs.ashbyhq.com/*` career board you are viewing, solely to extract years-of-experience requirements and match against your local resume slot tags.

## Contact

Questions or privacy inquiries can be opened via GitHub Issues on the [AshbyFilter repository](https://github.com/sarafujimoto/AshbyFilter).
