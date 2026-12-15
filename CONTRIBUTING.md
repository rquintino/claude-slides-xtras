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

## Pull requests

- Describe the presenting problem the change solves.
- Add or update tests. Pure logic gets a unit test; behaviour on the page gets an end-to-end test.
- Update README.md if a key, a feature or a limit changes, and add a line to CHANGELOG.md.

## Security problems

Do not open a public issue. See [SECURITY.md](SECURITY.md).
