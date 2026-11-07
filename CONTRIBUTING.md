# Contributing

Thanks for helping. Staffing Board stays small on purpose, so please open an issue before starting on a new feature. Bug fixes can go straight to a pull request.

## Set up

You need Node.js 22 or newer.

```bash
npm ci
npm run dev
```

## Before you open a pull request

```bash
npm run build   # type checks, then builds
npm test
```

- Add a test for any change to `src/core/`. Load calculations must be right before anything else.
- Keep `src/core/` free of browser APIs.
- Do not add a runtime dependency without discussing it first.
- Nothing may send data off the device. The Content Security Policy in `vite.config.ts` stays strict.
- Use only fictional names in tests, screenshots and issues. Never attach a real backup.

## Regenerating assets

- `npm run example` rebuilds the demo data.
- `npm run capture` rebuilds the screenshots and GIF. It needs Google Chrome and [ffmpeg](https://ffmpeg.org).

## Commit messages

Use a short imperative summary, such as `Fix peak load for one-day items`.

By contributing, you agree that your work is released under the [MIT License](LICENSE) and that you will follow the [code of conduct](CODE_OF_CONDUCT.md).
