# Security policy

## Supported versions

Only the latest release and the [live demo](https://terryting991.github.io/staffing-board/) receive fixes.

## Reporting a problem

Please do not open a public issue. Use [private vulnerability reporting](https://github.com/TerryTing991/staffing-board/security/advisories/new) instead, and include the steps to reproduce it. You can expect a first reply within a week.

## What matters most here

Staffing Board holds people's names and work plans in the browser and promises they stay there. These are the reports we care about most:

- Anything that sends data off the device.
- A crafted backup file that runs code when imported.
- Ways around the Content Security Policy.

Remember that anyone with access to your browser profile can read your board, because local storage is not encrypted.
