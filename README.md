# AO3 Last Read

AO3 Last Read is a userscript that saves and resumes reading progress on Archive of Our Own works.

The project is unofficial and is not affiliated with Archive of Our Own, the Organization for Transformative Works, or Violentmonkey.

<p align="center">
  <img src="assets/ao3_last_read.PNG" alt="AO3 Last Read reading history" width="720">
</p>

<p align="center">
  <img src="assets/ao3_last_read_1.PNG" alt="AO3 Last Read resume reading" width="720">
</p>

The screenshots use fictional reading history for illustration.

## Video tutorial

[Watch the step-by-step installation guide on YouTube](https://www.youtube.com/watch?v=Do9n59FAqJQ)

The tutorial uses a real AO3 work to demonstrate how to use the script.

- Work: [And thus I choose you, my only universe](https://archiveofourown.org/works/67745956)
- Author: [VanToRia](https://archiveofourown.org/users/VanToRia/pseuds/VanToRia)
- Series: [The Death and the Pale Dawn](https://archiveofourown.org/series/4966846)

The referenced work, author profile, and series belong to their respective AO3 creator.

## Features

- Save your place in single-chapter works, individual chapters and Entire Work view, including works opened through collections.
- Choose **Resume** to return to a saved passage or **Stay here** to keep your current location.
- Open the floating book button to see your most recently read works, with progress, chapter, time, authors and relationships when available.
- Browse 20 works per page or filter by local date and time. History updates across open AO3 tabs.
- Export your history as JSON, merge a backup into this browser or clear saved progress from the Violentmonkey menu.

## Files

- [ao3-last-read.user.js](ao3-last-read.user.js) is the complete Violentmonkey userscript.
- [NOTICE.md](NOTICE.md) lists copyright and icon credits.
- [PRIVACY.md](PRIVACY.md) explains storage, backups and deletion.
- [AI_AUDIT_GUIDE.md](AI_AUDIT_GUIDE.md) provides a prompt for reviewing the userscript before installation.

## How it works

### Saving and resuming

As you scroll, AO3 Last Read saves a short passage near the top of the screen and text on either side. It measures progress over the story area, excluding comments. Each chapter and Entire Work view have separate positions. Simply leaving a tab open does not advance the last-read time.

When you choose **Resume**, the script looks for the saved passage in the current text. If the passage has changed too much or several matches are too similar, it reports the problem and leaves you in place. You can interrupt restoration by scrolling.

- On the main work page, **Resume** can take you to the most recently saved chapter or Entire Work view.
- On a direct chapter link, the script offers to switch to a different saved location only if its progress is below 95%. Otherwise it looks for a position in the chapter you opened.
- Entire Work view uses its own position. A link with a fragment such as `#comments` takes priority and skips the resume prompt.

### Reading history

Each work appears once. Select its title to open the view you last saved. To see works read at or after a particular time, choose **Filter by date/time**, enter local time as `YYYY-MM-DD HH:mm` and select **Apply**. **Clear** resets the filter.

The badge stops counting a work at 95% progress in Entire Work, a one-shot or the final chapter of a completed work. When reading individual chapters, ongoing works (such as 7/? or 7/10) stay in the count even at 100%.

### Backups and deletion

**Export JSON** downloads all saved works, including those hidden by the filter. **Import JSON** accepts the `ao3-last-read` format with numeric version `1` and merges valid positions individually. A newer position replaces an older one, and the local position wins a tie. Check the import summary for skipped or failed entries.

Both operations accept up to 10,000 works and 4,000,000 bytes. If the export exceeds the byte limit, the script omits whole works from the file, oldest first, until it fits. It reports how many were omitted and keeps all browser history. Order follows the first save, estimated from the earliest remaining position for older records. Export stops if pending saves remain, the work count exceeds the limit or the newest work alone cannot fit.

To remove this version's history, open the Violentmonkey menu on AO3, choose **AO3 Last Read: Clear all saved data** and confirm with **Clear data**.

## Installation

1. Install Violentmonkey in a browser that supports the Web Locks API. Allow site storage on AO3.
2. Create a new userscript in Violentmonkey.
3. Replace the editor contents with the full text of [ao3-last-read.user.js](ao3-last-read.user.js).
4. Save the script with **Ctrl + S**.
5. Open a work on AO3 and scroll. Select the book button to check your history.

Without Web Locks, the script runs in read-only mode. Saving, importing and clearing are unavailable.

## Configuration

The default settings work without editing. To adjust them, search for these constants in `ao3-last-read.user.js`.

| Constant | Default | Effect |
| --- | --- | --- |
| `SAVE_DELAY_MS` | `1_000` | Time in milliseconds to collect scroll updates before saving. |
| `PAGE_SIZE` | `20` | Works per history page. |
| `COMPLETION_THRESHOLD` | `0.95` | Progress cutoff for the badge and offers to switch from a direct chapter link. |
| `RESUME_TTL_MS` | `60_000` | How long a confirmed resume can skip a second prompt after navigation, in milliseconds. |

## Privacy

Reading history stays in this browser's AO3 site storage. The userscript does not send it to the author or to external services. Backups contain readable story excerpts and links. Keep them private.

See [PRIVACY.md](PRIVACY.md) for details and [AI_AUDIT_GUIDE.md](AI_AUDIT_GUIDE.md) for an independent review checklist.

## Acknowledgements

This project was inspired by PhaiRice, the Phainon x Castorice pairing from Honkai: Star Rail (miHoYo). They are the reason behind the name phairiceismyotp and the blue-purple alternating theme in the reading history panel.

My deepest thanks go to the friends and beta testers from the PhaiRice shipper community. Your support, testing, and suggestions helped shape this project from a small personal tool into something worth sharing.

Thank you, sincerely.

## License

AO3 Last Read is licensed under AGPL-3.0-only. See `LICENSE` for the full license text.

Copyright (c) 2026 phairiceismyotp (or3zz - Nguyen Tin)
