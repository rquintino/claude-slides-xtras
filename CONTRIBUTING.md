# Contributing

Thanks for helping. Small, focused changes are easiest to review.

## Ground rules

- **No new permissions** and no new match patterns without a strong reason in the pull request.
- **No network access, no remote code, no `eval`, no `innerHTML`.** Show text with `textContent`.
- **No runtime dependencies and no build step.** The `extension` folder must load as it is.
- Every new key, pointer, click or wheel handler checks `event.isTrusted`.
- Every value read from the page or from storage goes through `extension/validate.js`.
- Use synthetic demo content only. No real deck titles or personal data in tests, docs or screenshots.

## Setup and checks

Node 22.12 or later.

```sh
npm ci --ignore-scripts
npm run lint
npm test
```

The end-to-end tests need Chromium for Playwright (`npx playwright install chromium` once). They run against the mock deck in `test/mock`.

If you change what is shown on screen, re-record the README pictures with `node scripts/record-media.mjs` and check them.

### The demo video

`scripts/record-demo.mjs` records the README demo from the mock deck. It needs `ffmpeg` on the path.

```sh
npm run demo                                          # silent video
npm run demo -- --music path/to/track.m4a --drop 9.05 # with a soundtrack
```

- Output: `dist/demo/demo.mp4` (1920x1080, 30 fps) and `dist/demo/poster.png`. Both are ignored by git.
- `--drop` is the second in the track where the beat comes in. The script lines it up with the moment the deck appears.
- Audio is normalised to about -15 LUFS with a true peak of -1.5 dB.
- No music ships with the repo. Use a track you have the rights to publish.
- The scenes run in order after the line `const t0 = Date.now()`. Each one calls `chapter`, `say` (caption and sub-line) and the key helpers. Edit captions and timings there.

## Pull requests

- Describe the presenting problem the change solves.
- Add or update tests. Pure logic gets a unit test; behaviour on the page gets an end-to-end test.
- Update README.md if a key, a feature or a limit changes, and add a line to CHANGELOG.md.

## Security problems

Do not open a public issue. See [SECURITY.md](SECURITY.md).
