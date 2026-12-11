# AshbyFilter MVP

A job seeker with two years of professional experience should be able to open an employer’s Ashby careers page, see which openings explicitly require more experience, and shortlist the remaining roles using evidence from their resume and projects. The first release covers public, Ashby-hosted company listings in Chrome.

## First session

1. Open a supported board. Show experience badges without requiring a resume or account.
2. Enter a maximum required experience and enable automatic filtering. Show the hidden count and a reversible “Show all” control. Preserve the employer’s search, filters and application links.
3. Optionally import a text-based PDF or paste resume text. Review suggested skills and project tags, correct professional years manually and save the profile locally.
4. Sort available roles by matching skills and project tags. Show the matching terms and the employer’s experience wording so applicants can decide for themselves.

## Decision rules

| Employer wording | Behavior for a two-year limit |
| --- | --- |
| “At least 4 years of professional experience required” | Show the source sentence and hide when filtering is enabled |
| “2–4 years of experience” | Use the lower bound and keep visible |
| “3 years preferred” | Label preferred and keep visible |
| “BS and 5 years or MS and 2 years” | Show the alternatives and keep visible |
| Missing, contradictory or unclear requirement | Keep visible and label for review |

Record the type of experience as well as its duration. Three years using Python and three years of total professional experience can describe the same period. Never sum them. Track project skills separately from professional tenure. Begin ranking with counts of distinct matched skills, show the evidence and preserve board order for ties. A missing keyword alone never hides a role.

## Implementation sequence

| Milestone | Work | Acceptance check |
| --- | --- | --- |
| 1. Board filtering | Build the conservative experience parser, Ashby adapter, Manifest V3 worker and listing UI. Match rows by posting URL. | Two roles with the same title receive their own badges. Changing the limit restores eligible rows immediately. A failed fetch leaves the original board usable. |
| 2. Local profile | Bundle a PDF text parser, add paste fallback, an editable preview, save and delete. Discard original input after import. | A user can correct a skill, reopen Chrome and see the saved correction. Deleting the profile clears it. A scanned PDF offers a paste fallback. |
| 3. Personalized shortlist | Compare job descriptions with approved skill and project tags. Add best-match ordering and explanations. | A project can surface a relevant role without changing the applicant’s professional years. Native navigation and filters continue to work. |
| 4. Pilot | Test on varied public boards and label a sample of 100 descriptions. Measure explicit-minimum accuracy and which suitable jobs were hidden. | Target at least 90% accuracy on explicit requirements and fewer than 2% of suitable roles incorrectly hidden. Review every false hide before release. |

## Portal architecture and growth

Each adapter detects its supported board URL, reads listed openings, normalizes them into a shared job record and identifies matching rows. The record carries provider, board, posting ID, canonical URL, title and description. The decision engine takes this record and an approved profile and returns evidence, visibility and ranking independently of browser or portal code.

For Ashby, derive the board name from the validated tab URL and fetch the public board feed once. Use listed postings and plain descriptions. Cache per board briefly, deduplicate concurrent requests and respect rate limits. Perform scoring on the device. User growth then increases aggregate provider traffic, while profile storage and scoring stay distributed across browsers. Measure traffic and throttling before considering a shared cache of public postings.

Greenhouse is the next adapter. Verify its public job board API, normalize its descriptions and run the same contract fixtures before enabling its hosts. Google Careers and Amazon Jobs each need their own discovery step. Evaluate the public listings, stable identifiers, pagination, permitted access and page changes individually. Enable a portal once its adapter passes fixtures and a browser smoke test. Keep authenticated applicant portals outside the MVP.

Give each filtering rule an identifier and a version. A change that hides additional jobs needs labeled examples and a regression check. Keep saved profile data versioned so later releases can migrate existing preferences.

## Security and privacy

- Request host access only for shipped board pages and their documented public feed origins. The worker constructs the feed URL from a validated board name and rejects arbitrary URLs and messages from unsupported senders.
- Fetch public postings without credentials. Treat all descriptions and filenames as untrusted, render text through DOM text APIs and bundle executable code with the extension.
- Parse resumes inside an extension-owned page. Cap input size and page count. Save only confirmed fields in extension-local storage restricted to trusted extension contexts. Keep resumes, contact details and project text out of logs and page DOM. Display private match details inside extension UI.
- Keep account creation, cloud sync and analytics outside the initial release. Provide a delete-profile action. Local storage relies on the security of the user's Chrome profile.
- Before pilot release, test malformed documents, oversized API responses, unsupported domains, redirects, offline behavior and deletion. Inspect outgoing requests during import and matching to verify that profile data stays on the device.

## References

[Ashby public posting feed](https://developers.ashbyhq.com/docs/public-job-posting-api) · [Greenhouse Job Board API](https://developers.greenhouse.io/job-board.html) · [Chrome extension storage](https://developer.chrome.com/docs/extensions/reference/api/storage)
