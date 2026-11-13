# Playwright test standards

- Locator order: `getByTestId` -> `getByRole` (with name) -> `getByLabel` -> `getByPlaceholder` -> `getByText` -> CSS (last resort). No XPath, `nth-child`, positional or dynamic-class selectors unless nothing else works.
- Locators live in `tests/support/elements.ts` or page objects under `tests/support/pages/`. Specs never contain raw selectors.
- Before writing a test, reuse existing page objects and `tests/support/helpers.ts`; add a page-object method instead of repeating steps.
- Use web-first assertions (`expect(locator).toBeVisible()`, `toHaveText`, `toHaveCount`). No `waitForTimeout`, `networkidle`, or `force: true`; wait on a meaningful UI state.
- Specs read as business steps; put flow detail in page objects/flows (see `tests/support/workgroup-navigation-flow.ts`).
- Never hardcode secrets (PIN comes from `SMARTCARD_PIN`).
