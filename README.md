# AshbyFilter

AshbyFilter adds color-coded years-of-experience badges, requirement evidence popovers, and instant experience filtering to public Ashby-hosted employer job boards (`jobs.ashbyhq.com/*`).

## Features

- **Conservative requirement extraction:** Highlights stated minimums (`5+ YOE`, `2–4 YOE`, `≤2 YOE`), preferred ranges (`3+ YOE pref.`), and roles needing manual review (`Review YOE`) while safely keeping preferred, alternative-degree, and unlisted roles visible.
- **Instant evidence popovers & job detail card:** Hover or keyboard-focus any badge to read the exact extracted requirement lines, or view the Experience Summary Card directly on individual job pages (`/board/<uuid>`).
- **Fast local filtering:** Set **Max YOE**, tap quick presets (`Any`, `0`, `2`, `5`, `8`), filter by keyword (`title`, `team`, `city`), optionally toggle **Hide unlisted**, collapse empty department sections automatically, or click **Show all** to preview dimmed over-limit roles.
- **Toolbar popup & dark-mode support:** Configure defaults from the Chrome toolbar popup (synced live across open tabs) with automatic dark-mode adaptation on dark employer boards.

## Load locally in Chrome

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Select **Load unpacked** and choose the `AshbyFilter` directory containing `manifest.json`.
3. Open [Ashby’s careers page](https://jobs.ashbyhq.com/ashby) or any `jobs.ashbyhq.com/<company>` board (or click the **AshbyFilter** toolbar icon to jump straight to sample boards).
4. Set **Max YOE** or choose a preset. Your preferences are stored locally in `chrome.storage.local` across boards and browser sessions.

## Privacy & architecture

- **Minimal permissions:** Requests only `storage` and public read access to `https://api.ashbyhq.com/*` (credentials omitted, redirects disabled, 32 MB stream cap). No accounts, cloud sync, or analytics.
- **Strict DOM safety:** All UI nodes and extracted posting text are rendered via DOM text APIs (`textContent`) with zero HTML string injection.
- **Tests:** Run the unit test suite with Node using `node --test tests/*.test.mjs`.

## References

- [MVP plan](MVP_PLAN.md)
- [Ashby public Job Postings API](https://developers.ashbyhq.com/docs/public-job-posting-api)
- [Chrome’s instructions for loading an unpacked extension](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked)
