# Architecture

Staffing Board is a static single-page app with no framework and no backend.

```text
index.html, src/styles.css     Page structure and theme
src/ui/app.ts                  State, rendering and events
src/core/board.ts              Data model and sorted lists
src/core/load.ts               Load calculation
src/core/dates.ts              Whole-day dates and table columns
src/core/backup.ts             Backup validation
localStorage                   The only place data is saved
```

## Decisions

**Dates are whole days.** An ISO date becomes a count of days since the epoch, so daylight saving and month lengths cannot produce an off-by-one day.

**Load is calculated per day.** `dailyLoad` adds each item's start and end to a difference array, then accumulates it. This stays linear in the length of the period, whatever the number of items.

**Rendering is plain strings.** Each view rebuilds its HTML, and everything from the user passes through `esc`. Backup files are also validated before use, so ids can safely appear in attributes.

**Typing is never interrupted.** A render skips fields that have focus, and they catch up on blur.

**The project list is custom.** A native select lets the operating system decide its height and position, which changes as the selection moves. This list keeps a fixed size with its own scroll bar, and is not rewritten while open.

**Date fields are plain text.** A native date input takes its language and format from the browser, and reports every keystroke, so 12 arrives as 1 first. Text fields with our own calendar stay in English everywhere, and are checked when they are left.

**Departures split items.** `markLeft` ends the leaver's part at their last day and creates an unassigned item for the rest. Nothing is flagged or special afterwards, so history stays accurate and the normal assignment flow handles the remainder.

**Example dates move.** The demo's dates are shifted relative to today when loaded, so it always looks current.

## Testing

`npm test` runs in jsdom. The core tests include a separate day-by-day calculation checked against `dailyLoad` for every item and person in the example data. `src/ui/app.test.ts` walks through a whole planning session.
