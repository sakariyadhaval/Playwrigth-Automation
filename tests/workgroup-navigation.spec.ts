import { Page } from '@playwright/test';
import { test, expect } from './support/fixtures';
import { config } from './support/config';
import * as E from './support/elements';

async function assertFieldDisplayed(page: Page, name: string, control: string) {
  await expect(page.locator(E.fieldLabel(name)), `${name} label is displayed`).toBeVisible();
  await expect(page.locator(control), `${name} field is displayed`).toBeVisible();
}

async function assertDisabledDropdown(page: Page, dropdown: string) {
  const root = page.locator(dropdown);
  await expect(root.locator('.p-dropdown')).toHaveClass(/p-disabled/);
  await expect(root.locator('input[disabled]')).toBeDisabled();
}

test('Open Add Workgroup Page: verify the New Workgroup page, Basic Info section, and all workgroup type options', async ({ page }) => {
  await page.goto(process.env.BASE_URL ?? config.baseUrl);
  await expect(page).toHaveTitle(config.expectedTitle);
  expect(page.url(), 'Home page URL is correct').toContain(config.expectedPath);
  await expect(page.locator(E.HOME_BODY), 'BaseCamp home page body is displayed').toBeVisible();

  const homeUrl = page.url();
  await page.getByText('Manage Workgroups', { exact: true }).click();
  await expect(page).not.toHaveURL(homeUrl);
  expect(page.url(), 'Manage Workgroups page is displayed').toContain(config.workgroupsPath);

  const workgroupsUrl = page.url();
  const addWorkgroup = page.locator("xpath=//*[self::a or self::button][normalize-space()='Add Workgroup']");
  await expect(addWorkgroup, 'Add Workgroup button is displayed').toBeVisible();
  await addWorkgroup.click();

  await expect(page).toHaveURL(new RegExp(config.newWorkgroupPath));
  expect(page.url(), 'Clicking on Add Workgroup Button').not.toBe(workgroupsUrl);
  await expect(page.locator(E.NEW_WORKGROUP_HEADING), 'New Workgroup heading is displayed').toBeVisible();
  await expect(page.locator(E.BASIC_INFO_HEADING), 'Basic Info section is displayed').toBeVisible();

  await page.locator(E.WORKGROUP_TYPE_DROPDOWN).click();
  const options = page.locator(E.WORKGROUP_TYPE_OPTIONS);
  await expect(options, 'Workgroup Type dropdown displays four options').toHaveCount(4);
  for (const name of ['Research', 'Healthcare Operations', 'Internal', 'SDP Operations']) {
    await expect(
      page.locator(`li[role='option'][aria-label='${name}']`),
      `Workgroup Type option '${name}' is displayed`,
    ).toBeVisible();
  }
  await page.locator("li[role='option'][aria-label='Healthcare Operations']").click();
  await expect(page.locator(E.WORKGROUP_TYPE_SELECTED_LABEL), 'Healthcare Operations is selected')
    .toContainText('Healthcare Operations');
  await expect(page.locator(E.NOT_APPLICABLE_RADIO), 'Not Applicable Launchpad Type is selected by default')
    .toBeChecked();

  await assertFieldDisplayed(page, 'Workgroup Type', E.WORKGROUP_TYPE_DROPDOWN);
  await expect(page.locator(E.fieldLabel('Launchpad Type'))).toBeVisible();
  const radios = page.locator(E.LAUNCHPAD_TYPE_RADIOS);
  await expect(radios, 'Launchpad Type label and all three options are displayed').toHaveCount(3);
  for (const radio of await radios.all()) {
    await expect(radio).toBeVisible();
  }
  await assertFieldDisplayed(page, 'Default Environment', E.DEFAULT_ENVIRONMENT_DROPDOWN);
  await assertFieldDisplayed(page, 'VA Sponsor', E.VA_SPONSOR_DROPDOWN);
  await assertFieldDisplayed(page, 'VA Sponsor Description', E.VA_SPONSOR_DESCRIPTION);

  await page.locator('#Launchpad').click();
  await expect(page.locator('#Launchpad'), 'Launchpad is selected').toBeChecked();
  await expect(page.locator(E.DEFAULT_ENVIRONMENT_SELECTED_LABEL))
    .toContainText('AZEVIP - Hybrid environment with Dedicated Resource Group');
  await expect(page.locator(E.SECONDARY_ENVIRONMENT_SELECTED_LABEL)).toHaveText('None');
  await assertDisabledDropdown(page, E.DEFAULT_ENVIRONMENT_DROPDOWN);
  await assertDisabledDropdown(page, E.SECONDARY_ENVIRONMENT_DROPDOWN);
});
