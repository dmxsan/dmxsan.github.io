# dmxsan.github.io

GitHub Pages portal for [dmxsan.dev](https://dmxsan.dev) and [lab.dmxsan.dev](https://lab.dmxsan.dev), with dynamic discovery of active `*.dmxsan.dev` subdomains and GitHub Pages repositories.

## Recover from a missing route

Follow Portal home from the missing-page screen. Check that the experiment link points to the XLab domain and isolates the new tab.

Use Node.js 22.22.1 or later and npm 10.8.2 or later in a disposable checkout. Run from the repository root.

```sh
npm ci --prefix tests
tests/node_modules/.bin/playwright install chromium --only-shell
tests/node_modules/.bin/playwright test tests/workflow.spec.mjs
```

Playwright uses local files in a fresh Chromium context and blocks external requests. A failure identifies the action or assertion in the terminal. Inspect the page snapshot in `test-results/` when available. Count skipped tests separately.
