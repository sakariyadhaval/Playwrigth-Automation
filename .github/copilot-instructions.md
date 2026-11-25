# Playwright test standards

- Locator order: `getByTestId` -> `getByRole` (with name) -> `getByLabel` -> `getByPlaceholder` -> `getByText` -> CSS (last resort). No XPath, `nth-child`, positional or dynamic-class selectors unless nothing else works.
- Locators live in `tests/support/elements.ts` or page objects under `tests/support/pages/`. Specs never contain raw selectors.
- Before writing a test, reuse existing page objects and `tests/support/helpers.ts`; add a page-object method instead of repeating steps.
- Use web-first assertions (`expect(locator).toBeVisible()`, `toHaveText`, `toHaveCount`). No `waitForTimeout`, `networkidle`, or `force: true`; wait on a meaningful UI state.
- Specs read as business steps; put flow detail in page objects/flows (see `tests/support/workgroup-navigation-flow.ts`).
- Never hardcode secrets (PIN comes from `SMARTCARD_PIN`).

# Running tests and reporting

- Always produce the Extent report (`extent-report/index.html`): never pass `--reporter`, because it replaces the reporters in `playwright.config.ts`. Run with `npm test -- <spec files>` or `npm run test:all`.
- Always run headed (never headless) in Chromium (Chrome), without being asked. Don't set `HEADLESS=true`; it is off by default in `playwright.config.ts`. Environment: set `TEST_ENV=dev|test|stage|prod` (dev unless told otherwise).
- To run specs in parallel, use one command with `--workers=<n>` (e.g. `npm test -- <spec A> <spec B> --workers=2`) so a single Extent report covers all of them.
- Utility specs (`internal-utility-accounts-*`) are excluded from full runs unless asked.
- Extent report layout is set in `tests/support/reporting/template/app.js`; keep it: the No. / Test / Browser / Status / Duration ("Test Table") table directly below the pie charts, a mood face next to the Tests chart title (😊 all passed, 😐 flaky or skipped, 😢 any failed), and a ⏱️ stopwatch next to the Duration time.
