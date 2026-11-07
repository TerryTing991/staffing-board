# Changelog

Notable changes are listed here. Versions follow [Semantic Versioning](https://semver.org/).

## [0.1.0] - 2026-11-06

First public release.

### Added

- Projects split into dated items, chosen from a searchable list grouped by whether they still need people.
- Weekly load grid for the whole team, with the selected item's weeks highlighted and names that stay in place.
- One-click assignment that moves to the next unassigned item, with undo.
- Team view with one column per week, from the earliest open project to the latest.
- Backups with impossible dates, or items and projects ending before they start, are refused with a clear message.
- An Overview tab listing every active project, with those ending this month and next month marked, and an Extend button that moves an end date later, along with the items ending on it.
- A Weekly tab listing items and owners for this week and next week.
- New hires with a joining date, and departures that split work under way at the last day and return the rest for reassignment.
- Closed projects that stop counting toward load and can be searched and reopened.
- JSON backup and import with validation, and 40 fictional projects to try.

[0.1.0]: https://github.com/TerryTing991/staffing-board/releases/tag/v0.1.0
