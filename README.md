<p align="center">
  <a href="https://terryting991.github.io/staffing-board/"><img src="docs/images/banner.svg" alt="Staffing Board: see who has room before you assign the work" width="100%"></a>
</p>

<p align="center">
  <a href="https://github.com/TerryTing991/staffing-board/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/TerryTing991/staffing-board/actions/workflows/ci.yml/badge.svg"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-0b5f58"></a>
  <a href="https://github.com/TerryTing991/staffing-board/releases"><img alt="Latest release" src="https://img.shields.io/github/v/release/TerryTing991/staffing-board?color=0b5f58"></a>
</p>

<p align="center">
  <a href="https://terryting991.github.io/staffing-board/"><strong>Try the live demo</strong></a>
  &nbsp;·&nbsp;
  <a href="#run-it-yourself">Run it yourself</a>
  &nbsp;·&nbsp;
  <a href="README.zh-TW.md">繁體中文</a>
</p>

A new project arrives and has to be split across your team. Who has room during those exact dates?

Staffing Board is a planning tool for the one person who hands out the work. You enter projects from the project's point of view, and it answers from each person's: everyone's load, week by week, with the item's dates highlighted. There is no account and no server, and your data stays in your browser.

<p align="center">
  <a href="https://terryting991.github.io/staffing-board/"><img src="docs/images/demo.gif" alt="Captioned walkthrough: see closing projects, split a new project into items, assign each one to someone with room, then check the team and the week" width="100%"></a>
</p>

## How it works

1. **Split the project.** Create it under Overview, say how many items it breaks into, and adjust each item's dates.

2. **Compare the team.** On the Assign tab, select an item. Everyone stays in the same place, including people with no work at all, and the weeks outside the item's dates fade out.
3. **Assign.** One click assigns the item, updates the numbers and moves to the next unassigned item.

<p align="center">
  <img src="docs/images/plan.png" alt="The Assign tab: the whole team's weekly load with the selected item's weeks outlined" width="100%">
</p>

## Features

- **Explains every number.** Point at a week to see which project items are behind it.
- **Names stay put.** People keep the same row as you move between items, so you always know where to look.
- **Measures item dates, not project dates.** A six-month project with a three-month item only counts for three months.
- **Shows the whole timeline.** The team view has one row per person and one column per week, from your earliest open project to your latest, with this week outlined.
- **Handles a real portfolio.** A searchable list groups projects by whether they still need people, tested with 40 projects, 354 items and 32 people.
- **Shows what closes soon.** Overview lists every active project, soonest to close first, and marks the ones ending this month and next month. A project that runs late can be extended from the same list, and items that ended on the old date move with it.
- **Shows the week at a glance.** The Weekly tab lists each project's items and owners for this week and next week.
- **Handles people coming and going.** Add new hires with their joining date, and they are offered only work that starts after it. When someone leaves, enter their last day: work under way is split at that date, and the remainder goes back on the list for a new owner.
- **Keeps closed work.** Closing a project releases its people immediately and files it in a searchable archive. You can reopen it at any time.
- **Your data is portable.** Back up to a JSON file, and restore it on any computer.

<p align="center">
  <img src="docs/images/team-load.png" alt="Team view with one row per person and one column per week, colored by load" width="100%">
</p>

## How load is calculated

Load is the number of items a person has at the same time.

| Number | Meaning |
| --- | --- |
| **Max load** | The highest number on a person's row in the team view |
| **Each colored cell** | The busiest day in that period, so two items in the same week that never overlap show as 1 |

If an item already has an owner, their numbers include it. Everyone else shows the load they have now, before taking this item. Closed projects do not count.

## Privacy

Your names and plans never leave your device.

- Data is saved in your browser's local storage. The app has no server, account, analytics or tracking.
- The built page ships a Content Security Policy that stops it from contacting other hosts. Fonts are bundled.
- Clearing your browsing data erases your board, so **download a backup regularly**.
- Never commit a backup to a public repository. This project's `.gitignore` excludes them by name, but it cannot protect a renamed file.

## Run it yourself

The [live demo](https://terryting991.github.io/staffing-board/) is the full app. To run your own copy, you need [Node.js](https://nodejs.org) 22 or newer:

```bash
git clone https://github.com/TerryTing991/staffing-board.git
cd staffing-board
npm ci
npm run dev
```

To host it, run `npm run build` and serve the `dist` folder from any static host. Each [release](https://github.com/TerryTing991/staffing-board/releases) also includes a ready-made zip of that folder. Browsers block parts of the app when it is opened directly from the file system, so use a local web server.

## Limitations

Staffing Board is deliberately small. Knowing these up front may save you time:

- **One planner, one browser.** There is no shared board, sign-in or permissions, so teammates cannot report progress in it.
- **It does not assign for you.** It ranks people by availability. Skills and judgment stay with you.
- **Every item counts the same.** A small task and a full-time role both count as 1, and load reflects the dates you enter, not time actually worked.

## Project layout

| Path | Contents |
| --- | --- |
| `src/core/` | Dates, load calculation and backup validation, with no browser dependencies |
| `src/ui/` | Rendering and event handling |
| `public/example-40.json` | Fictional demo data, generated by `scripts/generate-example.mjs` |
| `docs/` | [Architecture notes](docs/ARCHITECTURE.md) and images |

## Contributing

Bug reports and focused improvements are welcome. Please read the [contributing guide](CONTRIBUTING.md) first. To report a security problem, see the [security policy](SECURITY.md).

## License

[MIT](LICENSE). The bundled [IBM Plex](https://github.com/IBM/plex) fonts use the SIL Open Font License 1.1.
