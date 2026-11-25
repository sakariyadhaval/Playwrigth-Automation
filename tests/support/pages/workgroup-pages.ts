import { Locator, Page } from '@playwright/test';
import { expect } from '../fixtures';
import { config } from '../config';
import * as E from '../elements';

// Locator hierarchy for new code: getByTestId -> getByRole -> getByLabel -> getByPlaceholder -> getByText -> CSS (last resort).
// Raw selectors belong in elements.ts or page objects, never in spec files.

export class HomePage {
  constructor(readonly page: Page) {}

  get body() {
    return this.page.locator(E.HOME_BODY);
  }
  get manageWorkgroupsLink() {
    return this.page.getByText('Manage Workgroups', { exact: true });
  }

  async open() {
    await this.page.goto(process.env.BASE_URL ?? config.baseUrl);
    await expect(this.page).toHaveTitle(config.expectedTitle);
    expect(this.page.url(), 'Home page URL is correct').toContain(config.expectedPath);
    await expect(this.body, 'BaseCamp home page body is displayed').toBeVisible();
  }

  async openManageWorkgroups(): Promise<ManageWorkgroupsPage> {
    // Prod and cloud already land on Manage Workgroups, so there is no navigation to wait for.
    if (!this.page.url().includes(config.workgroupsPath)) {
      await this.manageWorkgroupsLink.click();
      await expect(this.page).toHaveURL(new RegExp(config.workgroupsPath));
    }
    expect(this.page.url(), 'Manage Workgroups page is displayed').toContain(config.workgroupsPath);
    return new ManageWorkgroupsPage(this.page);
  }
}

export class ManageWorkgroupsPage {
  constructor(readonly page: Page) {}

  get addWorkgroupButton() {
    return this.page.locator(E.ADD_WORKGROUP_BUTTON);
  }

  async openNewWorkgroup(): Promise<NewWorkgroupPage> {
    const workgroupsUrl = this.page.url();
    await expect(this.addWorkgroupButton, 'Add Workgroup button is displayed').toBeVisible();
    await this.addWorkgroupButton.click();
    await expect(this.page).toHaveURL(new RegExp(config.newWorkgroupPath));
    expect(this.page.url(), 'Clicking on Add Workgroup Button').not.toBe(workgroupsUrl);
    return new NewWorkgroupPage(this.page);
  }
}

export class NewWorkgroupPage {
  constructor(readonly page: Page) {}

  get heading() {
    return this.page.locator(E.NEW_WORKGROUP_HEADING);
  }
  get basicInfoHeading() {
    return this.page.locator(E.BASIC_INFO_HEADING);
  }
  get workgroupTypeDropdown() {
    return this.page.locator(E.WORKGROUP_TYPE_DROPDOWN);
  }
  get workgroupTypeOptions() {
    return this.page.locator(E.WORKGROUP_TYPE_OPTIONS);
  }
  get workgroupTypeSelected() {
    return this.page.locator(E.WORKGROUP_TYPE_SELECTED_LABEL);
  }
  get launchpadTypeRadios() {
    return this.page.locator(E.LAUNCHPAD_TYPE_RADIOS);
  }
  get notApplicableRadio() {
    return this.page.locator(E.NOT_APPLICABLE_RADIO);
  }
  get launchpadRadio() {
    return this.page.locator(E.LAUNCHPAD_RADIO);
  }
  get defaultEnvironment() {
    return this.page.locator(E.DEFAULT_ENVIRONMENT_DROPDOWN);
  }
  get defaultEnvironmentSelected() {
    return this.page.locator(E.DEFAULT_ENVIRONMENT_SELECTED_LABEL);
  }
  get secondaryEnvironment() {
    return this.page.locator(E.SECONDARY_ENVIRONMENT_DROPDOWN);
  }
  get secondaryEnvironmentSelected() {
    return this.page.locator(E.SECONDARY_ENVIRONMENT_SELECTED_LABEL);
  }
  get vaSponsor() {
    return this.page.locator(E.VA_SPONSOR_DROPDOWN);
  }
  get vaSponsorDescription() {
    return this.page.locator(E.VA_SPONSOR_DESCRIPTION);
  }

  workgroupTypeOption(name: string): Locator {
    return this.page.locator(E.workgroupTypeOption(name));
  }

  async selectWorkgroupType(name: string) {
    await this.workgroupTypeDropdown.click();
    await this.workgroupTypeOption(name).click();
    await expect(this.workgroupTypeSelected, `${name} is selected`).toContainText(name);
  }

  async expectFieldDisplayed(label: string, control: Locator) {
    await expect(this.page.locator(E.fieldLabel(label)), `${label} label is displayed`).toBeVisible();
    await expect(control, `${label} field is displayed`).toBeVisible();
  }

  async expectDisabledDropdown(dropdown: Locator) {
    await expect(dropdown).toHaveClass(/p-disabled/);
    await expect(dropdown.getByRole('combobox')).toBeDisabled();
  }
}
