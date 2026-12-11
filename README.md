# AshbyFilter

AshbyFilter adds years-of-experience badges and a maximum requirement filter to public Ashby-hosted employer job boards.

## Load locally in Chrome

1. Open chrome://extensions and turn on **Developer mode**.
2. Select **Load unpacked** and choose the AshbyFilter directory containing manifest.json. The extension is ready to load as-is.
3. Open [Ashby’s careers page](https://jobs.ashbyhq.com/ashby) or another jobs.ashbyhq.com company board. Refresh any board you had open before installing.
4. Set **Max required years** to your limit. **Show all** temporarily restores every role on the current board. Clear the input to turn off filtering.

The number is saved locally across boards and browser sessions. Badges show whatever the parser can establish from the posting. Hover over a numeric badge to see its source wording. Preferred, ambiguous, missing and unmatched requirements stay visible. An unavailable feed leaves the listings visible with a retry option.

## Development

Run the regression checks with Node using `node --test tests/*.test.mjs`. After edits, click **Reload** on the extension card and refresh the job board.

The background worker validates the board URL and requests the public feed from api.ashbyhq.com without credentials. It briefly caches extracted experience data in memory. The extension stores only the numeric limit and uses no analytics. The parser is independent of Ashby so future adapters can reuse it.

- [MVP plan](MVP_PLAN.md)
- [Ashby public Job Postings API](https://developers.ashbyhq.com/docs/public-job-posting-api)
- [Chrome’s instructions for loading an unpacked extension](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked)
