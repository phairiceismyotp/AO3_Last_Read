# AI Audit Guide

Use this guide to review AO3 Last Read before installing it.

## What To Audit

Provide the full contents of [ao3-last-read.user.js](ao3-last-read.user.js), including the userscript metadata, with the prompt below. The review needs only this file.

Keep private AO3 pages, account details, browser profiles and JSON backups out of the conversation. Backups contain readable story excerpts and reading history.

## Suggested AI Prompt

```text
Review the attached AO3 Last Read userscript for privacy and security before I install it. Base your conclusions on the supplied code. Treat the intended behavior as a claim to verify.

1. List the sites, frames and execution timing covered by the metadata. Compare declared permissions with the APIs actually used.
2. Trace data from AO3 pages, browser storage and selected JSON files to its destinations. Include the history panel, navigation, downloads and any network requests. Distinguish links from requests the script initiates automatically.
3. List each localStorage and sessionStorage key or prefix. Explain what it contains, when it changes, who can read it and when it is removed. Distinguish Web Locks from stored records.
4. Check whether any code reads credentials or cookies, transmits reading data, loads remote code or executes dynamically generated code. Cite evidence for each conclusion.
5. Explain how the script selects story text, calculates progress and matches a saved passage. Describe what happens when a match is missing or ambiguous.
6. Trace resume confirmation, destination selection and one-time approval. Check direct chapter links, Entire Work view, URL fragments and changes made in another tab.
7. Examine how imported records and links are validated and displayed. Explain timestamp conflicts, backup limits, partial imports and what the exported file contains.
8. Trace pending saves and the clear command across tabs. Identify what can remain after clearing, what can be recovered and any circumstances in which progress may be lost.

For each finding, cite a function, metadata field, storage key or line number. Explain the impact and conditions required. Separate confirmed issues from normal behavior, browser settings and questions that need runtime testing. State severity for confirmed risks. Say when the code provides insufficient evidence.

Do not rewrite the script or request private reading data.
```

## Expected Behavior To Verify

- The script runs at `document-end` on `https://archiveofourown.org/*` outside frames. Its only grant is `GM_registerMenuCommand` for the clear command.
- The book icon is embedded. The GitHub credit is a link. The script should make no background requests to third parties.
- The history panel uses an open Shadow DOM. Each work summary comes from the latest position in its `ao3lr:work:<workId>` record. The script keeps no separate persistent work index.
- Progress is measured over the story text. At 0%, the script returns to the top of the page. Otherwise, it matches the saved passage and nearby text, stopping if the match is unreliable.
- Switching views to resume reading requires confirmation and stays within the same AO3 work. A matching one-time approval in `sessionStorage` under `ao3lr:resume` can skip a second prompt for up to 60 seconds.
- Web Locks coordinate writes. Without them, history is read-only. Temporary `ao3lr:pending:` records in `localStorage` help recover unfinished saves after leaving a page.
- JSON transfers run locally. Import requires the `ao3-last-read` format and numeric version `1`. It keeps the newer position for each reading mode or chapter. The local position wins a tie.
- Clearing removes `ao3lr:work:` and `ao3lr:pending:` records from AO3's `localStorage` and the current tab's `ao3lr:resume` approval from `sessionStorage`. It writes a new random `ao3lr:clear-revision` marker to prevent stale writes. Downloaded backups, other tabs' approvals and records under older storage prefixes remain untouched.

## Important Limit

An AI review cannot guarantee safety or establish how every browser will behave. Check the installed script and its permissions yourself. See [PRIVACY.md](PRIVACY.md) for details about shared browser profiles, backups and deletion.
