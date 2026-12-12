# Privacy and Disclaimer

AO3 Last Read runs through Violentmonkey on `https://archiveofourown.org/`. Its reading history belongs to the browser profile and is shared across AO3 accounts using the same site storage. Other code running on the same origin may be able to read it.

## Data Handling

### What the browser stores

- **Reading history** — Each `ao3lr:work:<workId>` entry in `localStorage` can include the work ID and title, author and relationship names and links, single-chapter status and separate reading positions. A position can include chapter details, progress, a timestamp and excerpts from the saved passage and its neighbors.
- **Pending saves** — When you hide or leave a page, the script may temporarily store an unfinished save and work details under `ao3lr:pending:`. It tries to recover pending saves when AO3 opens again. Failed saves may remain for a later attempt.
- **Resume confirmation** — After you approve a move to another view, `ao3lr:resume` in this tab's `sessionStorage` holds the work ID, position key, destination path and query, saved timestamp and expiry. The script removes the entry when it reads it. Approval is valid for up to one minute and only for the matching destination and position.

The userscript does not upload reading history or contact external services in the background. Following a link or confirming a move to another AO3 page makes your browser load the destination.

### Backups

**Export JSON** creates a plain-text file containing saved work records, including story excerpts, and the export time. The file excludes resume approvals, pending records and the clear marker. Anyone with the file can read your history.

**Import JSON** reads the selected file locally. The file must use the `ao3-last-read` format with numeric version `1`. It merges valid positions by timestamp and reports invalid or failed entries. If storage fills up during import, works already written remain saved.

Import and export each have limits of 4,000,000 bytes and 10,000 works. Oversized exports omit the oldest works by first save time until the file fits. Omitted works remain in browser storage and cannot be restored from that file.

### Clearing data

After confirmation, the Violentmonkey clear command removes saved works (`ao3lr:work:`) and pending saves (`ao3lr:pending:`) from AO3's `localStorage`. It also removes the `ao3lr:resume` approval from this tab's `sessionStorage`. It leaves a new random value at `ao3lr:clear-revision` to prevent older pending writes from restoring deleted history. This value contains no reading history.

Downloaded files, data from older versions and session entries in other tabs remain. Scrolling in another open tab can create new progress. If the script reports **Clear incomplete**, some data may remain.

## User Responsibility

Review [ao3-last-read.user.js](ao3-last-read.user.js) before installation. Keep backups private, especially on shared devices. Check your browser's site storage and sync settings. Clearing AO3 site data can erase your history. A browser shutdown or full storage can interrupt the last save.

## Disclaimer

This project is provided as-is, without warranty of any kind. The author is not responsible for lost data, incorrect saved progress, changed AO3 behavior, browser storage issues, account issues, security problems caused by user modifications, or other damages arising from use of this project.

This project is unofficial and is not affiliated with Archive of Our Own, the Organization for Transformative Works, or Violentmonkey.
