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
- Specs are grouped by area under `tests/` (`HCO Test Cases/`, `SDP Test Cases/`, `Internal Test Cases/`, `Utilities Test Cases/`, `Common Test Cases/`, `Manage Customers Test Cases/`); put new specs in the matching folder and import shared code from `../support/...`.
- Utility specs (`tests/Utilities Test Cases/`) are excluded from full runs unless asked.
- Keep the "Execution Video" speed buttons in `app.js`: 0.25x slow, 0.5x slow, 0.75x slow, 1x, 1.5x, 2x, 4x.
- Video subtitles must stay in sync and start at Step 1 at 0:00. `videoStartOffset` in `app.js` counts back from the start of "Close context" ("Close page" in cloud), never its end, because that step includes saving the video. After changing subtitle, video or fixture code, check this in a generated report.
- Extent report layout is set in `tests/support/reporting/template/app.js` (grid styles in `styles.css`); keep it: the No. / Test / Browser / Status / Duration ("Test Table") table directly below the pie charts, a mood face next to the Tests chart title (😊 all passed, 😐 flaky or skipped, 😢 any failed), a ⏱️ stopwatch next to the Duration time, 👍 (100%) / 👎 (below 100%) next to the Pass Rate, ✅ next to the Assertions title, 📝 next to the Log Events title, and full grid lines (`grid-lines` class) on the Test Table, Run Timeline, Failed & Flaky Tests, Browsers / Projects, Test Case Summary and Jira Links tables. The dashboard has no Execution Trend card; the compact "Environment / System Info" table (`env-compact` class, small font) sits beside Run Timeline in its place, without the Operating System, Host Name, Node.js and Playwright rows. Its first row is "Environment" (Dev, Test, Stage or Prod, from `TEST_ENV`) and its second row is "Version" (the BaseCamp version from the upper-right info icon, captured by `recordAppVersion` in `tests/support/fixtures.ts` into `run-logs/app-version.txt`, shown as "Unknown" if not captured); both are built in `environment()` in `tests/support/reporting/extent-reporter.ts`. Keep it that way. Tests, Test Steps, Assertions and Log Events charts share one row (4 columns).

# Jira ticket invalidation

- After every run, `tests/support/global-teardown.ts` invalidates the Jira tickets recorded during that run (rows in `run-logs/jira-links.csv` since `RUN_STARTED_AT`) via `tests/support/jira-invalidate.ts`. It applies to all specs that create Jira tickets; any new spec must record its links through `recordJiraLink` in `tests/support/helpers.ts` so it is covered.
- Runs only for Stage and Prod. `JIRA_INVALIDATE=true` forces it in any environment (e.g. Dev testing); `JIRA_INVALIDATE=false` disables it.
- Sign in once (smartcard), keep the first tab open, and open every other ticket in a new tab of the same browser.
- Child tickets: change status Not Started -> Invalid (`#opsbar-transitions_more` -> "Invalidate").
- Parent tickets: if a ticket shows a parent in its breadcrumb (Bedrock Sandbox / parent / child, `#parent_issue_summary`), collect the parent and handle it only after all child tickets are done. For each parent: click the Fix Version/s pencil, type "CUSTENBL-CRM", press Enter to select "BS - CUSTENBL-CRM Release", save, then change status New -> Invalid.

# UAT scripts

- The UAT team approved the format of `UAT/Reference/UAT-Script-Reference.xlsx`; use it for every new UAT script unless asked otherwise. Don't overwrite the reference file. The 20-25 step limit, shorter wording and "easy" rewrite are not wanted for this format.
- Excel (`.xlsx`) saved in `UAT/`, generated from the spec and the shared helpers it calls (no test run needed).
- "Instructions" tab: title, Overview (environment URL, objective, duration), Prerequisites, Test Data, How to record results, Results Summary (total, Passed, Failed, Blocked counts) and Sign-off (tester name, date, overall result, signature).
- "UAT Script" tab: columns Step #, Action, Expected Result, Actual Result, Pass / Fail (Pass/Fail/Blocked dropdown, colour-coded), Comments; frozen, repeated header; landscape, fit to one page wide; shaded numbered section rows between groups of steps.
- Detail level: one user action per step, with exact button labels, messages, field values, task names and statuses in the expected result (the reference has 64 steps in 12 sections).