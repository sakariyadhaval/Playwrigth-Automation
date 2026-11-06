import { execFileSync } from 'child_process';
import * as path from 'path';
import { Page } from '@playwright/test';
import { test, expect } from './support/fixtures';
import { config } from './support/config';
import * as E from './support/elements';
import { APP_ACCOUNTS, ETL_ACCOUNTS } from './support/service-utility-accounts';
import {
  assertAccountTaskPage,
  assertBasicInfoFieldValue,
  assertEditFieldValue,
  assertFieldDisplayed,
  assertPointOfContactIndicator,
  assertReviewFieldValue,
  assertSettingsActionButtons,
  assertValidationMessageDisplayed,
  assertWorkgroupTypeOptionDisplayed,
  clickBackToTaskSearch,
  clickResiliently,
  completeRemovalTask,
  completeTaskWithServiceAccount,
  datesAreConsistent,
  delay,
  filterProvisionerTasks,
  findWorkgroupTaskRows,
  formatDate,
  nextWorkgroupSequence,
  openProvisionerTask,
  readDialogUtilityAccount,
  readFieldValue,
  readHeaders,
  readTaskRowValues,
  reopenFilteredProvisionerTasks,
  reopenFilteredProvisionerTasksAllowEmpty,
  rowCell,
  TaskRowValues,
  VA_ACCOUNT,
  verifyWorkgroupNoLongerListed,
  clickProcessRequest,
} from './support/helpers';

const nameOf = (adAccount: string) => adAccount.substring(adAccount.indexOf('\\') + 1);
const INNER = { useInnerText: true };
const trimmed = (texts: string[]) => texts.map((t) => t.trim());
const JUSTIFICATION_PDF = path.join(__dirname, 'fixtures', 'test-justification.pdf');

const taskSummary = (rows: TaskRowValues[]) =>
  rows.map((r) => `${r.type}|${r.paramValue.replace(/\s+/g, '')}|${r.permissionObject}|${r.status}`).sort();

const SMARTCARD_SCRIPT = path.join(__dirname, 'support', 'smartcard.ps1');

// Inputs go through env vars so the PIN is never shown in the process list.
function runSmartCardScript(action: 'cert' | 'pin', env: Record<string, string>) {
  const output = execFileSync(
    'powershell',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', SMARTCARD_SCRIPT],
    { env: { ...process.env, PW_SC_ACTION: action, ...env }, encoding: 'utf8' },
  );
  console.log(output.trim());
}

// The certificate picker and PIN prompt are native windows, so they are driven through Windows UI Automation.
async function completeSmartCardPrompts(page: Page) {
  // The URL only changes to certauth after a certificate is chosen, so wait for the page text instead.
  try {
    await page.getByText('Sign in with your certificate').first().waitFor({ state: 'visible', timeout: 60_000 });
  } catch {
    return;
  }
  runSmartCardScript('cert', { PW_SC_CERT: process.env.SMARTCARD_CERT ?? 'Affiliate' });
  const pin = process.env.SMARTCARD_PIN;
  if (!pin || pin.trim() === '') {
    console.log('SMARTCARD_PIN is not set, so the PIN must be entered manually.');
    return;
  }
  if (!/^\d+$/.test(pin)) {
    console.log('SMARTCARD_PIN must contain digits only, so the PIN must be entered manually.');
    return;
  }
  runSmartCardScript('pin', { PW_SC_PIN: pin });
}

async function clickVisibleMenuItem(page: Page, label: string) {
  const item = page.locator(E.sharePointMenuItem(label)).filter({ visible: true }).first();
  await expect(item).toBeVisible();
  try {
    await item.click({ timeout: 10_000 });
  } catch {
    await item.evaluate((el) => (el as HTMLElement).click());
  }
}

async function completeAccountTask(
  page: Page,
  workgroupName: string,
  taskType: string,
  expectedAdAccount: string,
  comment: string,
): Promise<string | null> {
  await openProvisionerTask(page, workgroupName, taskType, expectedAdAccount);
  const body = page.locator('body');
  const pageText = ((await body.innerText()) ?? '').replace(/\s+/g, ' ');
  const suggestedAccount = /Suggested AD Account: (\S+)/.exec(pageText)?.[1] ?? expectedAdAccount;
  const description = `Task - ${taskType} page displays Workgroup Name '${workgroupName}', ADAccount and Suggested AD Account '${expectedAdAccount}', and Task Status Assigned`;
  for (const text of [
    `Workgroup Name: ${workgroupName}`,
    `ADAccount: ${expectedAdAccount}`,
    `Suggested AD Account: ${expectedAdAccount}`,
    'Task Status: Assigned',
  ]) {
    await expect(body, description).toContainText(text, INNER);
  }
  const usedAccount = await completeTaskWithServiceAccount(page, [suggestedAccount], comment);
  expect(
    usedAccount !== null,
    `${taskType} task for '${expectedAdAccount}' was completed using account '${usedAccount}'`,
  ).toBe(true);
  await expect(body, `Task status is Complete with comment '${comment}'`).toContainText('Task Status: Complete', INNER);
  await clickBackToTaskSearch(page);
  await expect(page.locator(E.TASKS_HEADING).first()).toBeVisible();
  await reopenFilteredProvisionerTasks(page, workgroupName);
  return usedAccount;
}

test(
  'Test Utility Accounts',
  {
    annotation: {
      type: 'description',
      description: 'Test Utility Accounts functionality',
    },
  },
  async ({ page }, testInfo) => {
    test.setTimeout(60 * 60 * 1000);
    const next = () => page.locator(E.NEXT_BUTTON).first();
    const body = page.locator('body');
    let uniqueWorkgroupName = '';
    let createdWorkgroupName = '';
    let utilityAccountValue = '';
    let etlUtilityAccountValue = '';
    let pbiUtilityAccountValue = '';
    let ssisUtilityAccountValue = '';
    let usedEtlAccount: string | null = null;
    let usedAppAccount: string | null = null;
    const expectedUtilityHeaders = [
      'AD Account',
      'Name',
      'Type',
      'Has PBI Access',
      "Is in workgroup's AD group",
      'Has External Access',
      'External Access Details',
      'Justification',
    ];
    const utilityRowRows = () => page.locator(E.NEW_UTILITY_ACCOUNT_ROWS).filter({ visible: true });

    await test.step('Home page', async () => {
      await page.goto(process.env.BASE_URL ?? config.baseUrl);
      await expect(page).toHaveTitle(config.expectedTitle);
      expect(page.url(), 'Home page URL is correct').toContain(config.expectedPath);
      await expect(page.locator(E.HOME_BODY), 'BaseCamp home page body is displayed').toBeVisible();
    });

    await test.step('Manage Workgroups and Add Workgroup', async () => {
      const homeUrl = page.url();
      await page.getByText('Manage Workgroups', { exact: true }).click();
      await expect(page).not.toHaveURL(homeUrl);
      expect(page.url(), 'Manage Workgroups page is displayed').toContain(config.workgroupsPath);

      const workgroupsUrl = page.url();
      const addWorkgroup = page.locator(E.ADD_WORKGROUP_BUTTON).first();
      await expect(addWorkgroup, 'Add Workgroup button is displayed').toBeVisible();
      await addWorkgroup.click();

      await expect(page).not.toHaveURL(workgroupsUrl);
      await expect(page).toHaveURL(new RegExp(config.newWorkgroupPath));
      expect(page.url(), 'Clicking on Add Workgroup Button').not.toBe(workgroupsUrl);
      expect(page.url(), 'New Workgroup page URL is correct').toContain(config.newWorkgroupPath);
      await expect(page.locator(E.NEW_WORKGROUP_HEADING).first(), 'New Workgroup heading is displayed').toBeVisible();
      await expect(page.locator(E.BASIC_INFO_HEADING).first(), 'Basic Info section is displayed').toBeVisible();
    });

    await test.step('Basic Info', async () => {
      await page.locator(E.WORKGROUP_TYPE_DROPDOWN).click();
      await expect(page.locator(E.WORKGROUP_TYPE_OPTIONS).first()).toBeVisible();
      await expect(
        page.locator(E.WORKGROUP_TYPE_OPTIONS),
        'Workgroup Type dropdown displays four options',
      ).toHaveCount(4);
      for (const name of ['Research', 'Healthcare Operations', 'Internal', 'SDP Operations']) {
        await assertWorkgroupTypeOptionDisplayed(page, name);
      }
      await page.locator(E.workgroupTypeOption('Internal')).click();
      await expect(
        page.locator(E.WORKGROUP_TYPE_SELECTED_LABEL),
        'Internal is selected as the Workgroup Type',
      ).toContainText('Internal');
      const launchpadTypeDescription = 'Launchpad Type field is not displayed for Internal Workgroup Type';
      await expect(page.locator(E.fieldLabel('Launchpad Type')).filter({ visible: true }), launchpadTypeDescription).toHaveCount(0);
      await expect(page.locator(E.LAUNCHPAD_TYPE_RADIOS).filter({ visible: true }), launchpadTypeDescription).toHaveCount(0);

      await assertFieldDisplayed(page, 'Workgroup Type', E.WORKGROUP_TYPE_DROPDOWN);
      await assertFieldDisplayed(page, 'Default Environment', E.DEFAULT_ENVIRONMENT_DROPDOWN);
      await assertFieldDisplayed(page, 'VA Sponsor', E.VA_SPONSOR_DROPDOWN);
      await assertFieldDisplayed(page, 'VA Sponsor Description', E.VA_SPONSOR_DESCRIPTION);

      await page.locator(E.DEFAULT_ENVIRONMENT_DROPDOWN).click();
      await clickResiliently(page, E.environmentOption('GPE'));
      await page.locator(E.CONSULTATION_NO_BUTTON).first().click();
      await expect(page.locator(E.CONSULTATION_NO_BUTTON)).toHaveCount(0);
      await expect(page.locator(E.DEFAULT_ENVIRONMENT_SELECTED_LABEL), 'Default Environment is GPE').toContainText(
        'GPE',
      );

      const vaSponsorInput = page.locator(E.VA_SPONSOR_INPUT);
      await expect(vaSponsorInput).toBeVisible();
      await vaSponsorInput.pressSequentially('a');
      await expect(vaSponsorInput, "VA Sponsor field contains 'a'").toHaveValue('a');

      const workgroupName = page.locator(E.WORKGROUP_NAME_INPUT);
      await expect(workgroupName).toBeVisible();
      const sponsorDescriptionBox = await page.locator(E.VA_SPONSOR_DESCRIPTION).boundingBox();
      const workgroupNameBox = await workgroupName.boundingBox();
      expect(
        sponsorDescriptionBox !== null &&
          workgroupNameBox !== null &&
          workgroupNameBox.y > sponsorDescriptionBox.y + sponsorDescriptionBox.height,
        'Workgroup Name field is displayed below VA Sponsor Description',
      ).toBe(true);
      await expect(
        page.locator(E.WORKGROUP_NAME_PREFIX),
        "Workgroup Name field has the 'a_' prefix",
      ).toBeVisible();

      await next().click();
      await assertValidationMessageDisplayed(page, E.VA_SPONSOR_DESCRIPTION_ERROR);
      await assertValidationMessageDisplayed(page, E.WORKGROUP_NAME_ERROR);
      await assertValidationMessageDisplayed(page, E.WORKGROUP_DESCRIPTION_ERROR);

      const sponsorDescriptionField = page.locator(E.VA_SPONSOR_DESCRIPTION);
      await sponsorDescriptionField.fill('Automation Test');
      uniqueWorkgroupName = `Iutil${nextWorkgroupSequence('internalutility-counter.txt')}`;
      const workgroupNameInput = page.locator(E.WORKGROUP_NAME_INPUT);
      await workgroupNameInput.fill(uniqueWorkgroupName);
      const workgroupDescription = page.locator(E.WORKGROUP_DESCRIPTION);
      await workgroupDescription.fill('Test');
      await expect(sponsorDescriptionField, "VA Sponsor Description contains 'Automation Test'").toHaveValue(
        'Automation Test',
      );
      await expect(
        workgroupNameInput,
        `Workgroup Name contains the unique value '${uniqueWorkgroupName}'`,
      ).toHaveValue(uniqueWorkgroupName);
      await expect(workgroupDescription, "Workgroup Description contains 'Test'").toHaveValue('Test');
      await next().click();
    });

    await test.step('Clearances', async () => {
      await expect(page.locator(E.CLEARANCES_HEADING).first(), 'User is on the Clearances page').toBeVisible();
      const cdwDescription = "'Are you using CDW Data?' is selected as No by default";
      await expect(page.locator(E.CDW_DATA_NO_RADIO), cdwDescription).toBeChecked();
      await expect(page.locator(E.CDW_DATA_YES_RADIO), cdwDescription).not.toBeChecked();
      const patientDescription =
        "'Will Patient identifying data ever be written to workgroup containers?' is selected as No by default";
      await expect(page.locator(E.PATIENT_DATA_NO_RADIO), patientDescription).toBeChecked();
      await expect(page.locator(E.PATIENT_DATA_YES_RADIO), patientDescription).not.toBeChecked();

      await page.locator(E.TERMS_CHECKBOX_CLICK_TARGET).click();
      await expect(
        page.locator(E.TERMS_AGREEMENT_CHECKED_INPUT),
        "'I agree with terms and conditions' is selected",
      ).toHaveAttribute('aria-checked', 'true');
      await next().click();
    });

    await test.step('Members', async () => {
      await expect(page.locator(E.MEMBERS_HEADING).first(), 'User lands on the Members page').toBeVisible();
      await page.locator(E.ADD_MEMBER_BUTTON).click();

      const memberDialog = page.locator(E.MEMBER_DIALOG);
      const memberDialogTitle = page.locator(E.MEMBER_DIALOG_TITLE);
      await expect(memberDialog, 'Member dialog is displayed').toBeVisible();
      await expect(memberDialogTitle, 'Member dialog is displayed').toHaveText('Member');

      const accountInput = page.locator(E.MEMBER_ACCOUNT_INPUT);
      await expect(accountInput).toBeVisible();
      const accountDescription = 'Account field and its search placeholder are displayed';
      await expect(memberDialog.locator("xpath=.//label[normalize-space()='Account']"), accountDescription).toBeVisible();
      await expect(accountInput, accountDescription).toHaveAttribute('placeholder', 'Start typing...Lastname, Firstname');

      const pocCheckbox = page.locator(E.MEMBER_POC_CHECKBOX);
      const pocDescription = 'Is Point of Contact checkbox and description are displayed and unchecked by default';
      await expect(
        memberDialog.locator("xpath=.//label[normalize-space()='Is Point of Contact']"),
        pocDescription,
      ).toBeVisible();
      await expect(pocCheckbox.locator('xpath=./ancestor::p-checkbox'), pocDescription).toBeVisible();
      await expect(pocCheckbox, pocDescription).toBeEnabled();
      await expect(pocCheckbox, pocDescription).toHaveAttribute('aria-checked', 'false');
      await expect(page.locator(E.MEMBER_POC_HELP_TEXT).first(), pocDescription).toBeVisible();

      const resourceCheckbox = page.locator(E.MEMBER_RESOURCE_PERMISSION_CHECKBOX);
      const resourceDescription =
        'Has permission to resources checkbox and description are displayed and checked by default';
      await expect(
        memberDialog.locator("xpath=.//label[normalize-space()='Has permission to resources']"),
        resourceDescription,
      ).toBeVisible();
      await expect(resourceCheckbox.locator('xpath=./ancestor::p-checkbox'), resourceDescription).toBeVisible();
      await expect(resourceCheckbox, resourceDescription).toBeEnabled();
      await expect(resourceCheckbox, resourceDescription).toHaveAttribute('aria-checked', 'true');
      await expect(page.locator(E.MEMBER_RESOURCE_PERMISSION_HELP_TEXT).first(), resourceDescription).toBeVisible();

      const expirationInput = page.locator(E.MEMBER_EXPIRATION_DATE_INPUT);
      const expirationDescription = 'Expiration Date field and calendar control are displayed';
      await expect(expirationInput).toBeVisible();
      await expect(
        memberDialog.locator("xpath=.//label[normalize-space()='Expiration Date']"),
        expirationDescription,
      ).toBeVisible();
      await expect(expirationInput, expirationDescription).toBeVisible();
      const calendarButton = page.locator(E.MEMBER_EXPIRATION_DATE_CALENDAR_BUTTON);
      await expect(calendarButton, expirationDescription).toBeVisible();
      await expect(calendarButton, expirationDescription).toBeEnabled();

      const saveButton = page.locator(E.MEMBER_SAVE_BUTTON);
      await expect(saveButton, 'Save button is displayed').toBeVisible();
      await expect(saveButton, 'Save button is displayed').toBeEnabled();

      await accountInput.pressSequentially('Sakariya');
      const accountOptions = page.locator(E.MEMBER_ACCOUNT_OPTIONS);
      await expect(accountOptions).toHaveCount(3);
      const expectedAccount = 'Sakariya, Dhavalkumar - VA\\OITTAMSAKARD, Dhavalkumar.Sakariya@va.gov';
      const accountTexts = (await accountOptions.allTextContents()).map((t) => t.trim());
      const accountIndex = accountTexts.indexOf(expectedAccount);
      if (accountIndex < 0) {
        throw new Error('Requested account was not present in the search suggestions.');
      }
      const requestedAccountOption = accountOptions.nth(accountIndex);
      await expect(
        requestedAccountOption,
        'Account search displays the requested VA account among three matching options',
      ).toBeVisible();
      await requestedAccountOption.click();

      await page.locator(E.MEMBER_POC_CHECKBOX_TARGET).click();
      await expect(pocCheckbox, 'Is Point of Contact is selected').toHaveAttribute('aria-checked', 'true');
      await expect(resourceCheckbox, 'Has permission to resources remains selected').toHaveAttribute(
        'aria-checked',
        'true',
      );

      await saveButton.click();
      await expect(memberDialog).toBeHidden();
      const savedMemberRow = page.locator(E.SAVED_MEMBER_ROW).first();
      const savedMemberDescription = 'Saved member row displays Sakariya, Dhavalkumar, VA account, and email';
      await expect(savedMemberRow, savedMemberDescription).toBeVisible();
      for (const text of ['Sakariya, Dhavalkumar', 'VA\\OITTAMSAKARD', 'Dhavalkumar.Sakariya@va.gov']) {
        await expect(savedMemberRow, savedMemberDescription).toContainText(text);
      }
      const expectedMemberHeaders = ['Name', 'AD Account', 'POC', 'Email', 'Date Added'];
      await expect
        .poll(() => readHeaders(page.locator(E.MEMBERS_TABLE_HEADERS)))
        .toHaveLength(expectedMemberHeaders.length)
        .catch(() => undefined);
      const membersTableHeaders = await readHeaders(page.locator(E.MEMBERS_TABLE_HEADERS));
      expect(
        membersTableHeaders,
        `Members table displays Name, AD Account, POC, Email and Date Added columns (actual=[${membersTableHeaders.join(', ')}])`,
      ).toEqual(expectedMemberHeaders);
      const addedDate = formatDate(new Date(), false);
      await expect(
        rowCell(savedMemberRow, 5),
        `Saved member row displays Date Added as ${addedDate}`,
      ).toHaveText(addedDate);
      await assertPointOfContactIndicator(
        savedMemberRow,
        'Saved member row displays the selected Point of Contact indicator',
      );
    });

    await test.step('Utility Accounts', async () => {
      await page.locator(E.UTILITY_ACCOUNTS_BUTTON).first().click();
      await expect(page.locator(E.UTILITY_ACCOUNTS_HEADING).first(), 'Utility Accounts page is displayed').toBeVisible();
      await expect
        .poll(() => readHeaders(page.locator(E.UTILITY_ACCOUNTS_HEADERS)))
        .toHaveLength(expectedUtilityHeaders.length)
        .catch(() => undefined);
      const actualUtilityHeaders = await readHeaders(page.locator(E.UTILITY_ACCOUNTS_HEADERS));
      expect(
        actualUtilityHeaders,
        `Utility Accounts table headers are displayed as [${expectedUtilityHeaders.join(', ')}] (actual=[${actualUtilityHeaders.join(', ')}])`,
      ).toEqual(expectedUtilityHeaders);
      await expect(
        page.locator(E.REVIEW_NO_UTILITY_ACCOUNTS).first(),
        "Utility Accounts displays 'No Utility Accounts found'",
      ).toBeVisible();

      await page.locator(E.ADD_UTILITY_ACCOUNT_BUTTON).click();
      const expectedUtilityOptions = [
        'App Account',
        'PBI Account',
        'EXT Account',
        'ETL Account',
        'SSIS Account',
        'SSAS Account',
      ];
      const utilityOptions = page.locator(E.UTILITY_ACCOUNT_OPTIONS).filter({ visible: true });
      await expect(utilityOptions.first()).toBeVisible();
      const actualUtilityOptions = (await utilityOptions.allInnerTexts()).map((t) => t.trim());
      expect(
        actualUtilityOptions,
        `Add Utility Account displays options [${expectedUtilityOptions.join(', ')}] (actual=[${actualUtilityOptions.join(', ')}])`,
      ).toEqual(expectedUtilityOptions);

      await page.locator(E.utilityAccountMenuOption('App Account')).first().click();
      const appDialog = page.locator(E.utilityAccountDialog('Add App Account')).first();
      await expect(appDialog, 'Add App Account dialog is displayed').toBeVisible();
      await expect(page.locator(E.UTILITY_ACCOUNT_DIALOG_LABEL).filter({ visible: true }).first()).toBeVisible();
      utilityAccountValue = await readDialogUtilityAccount(page);
      expect(
        utilityAccountValue !== '',
        `Utility Account has a value and is not blank (actual='${utilityAccountValue}')`,
      ).toBe(true);
      for (const question of ['Has PBI Access', 'Is in workgroup', 'Has access to external applications']) {
        const description = `'${question}' is selected as No by default`;
        await expect(page.locator(E.appAccountRadio(question, 'No')), description).toBeChecked();
        await expect(page.locator(E.appAccountRadio(question, 'Yes')), description).not.toBeChecked();
      }

      const externalYes = page.locator(E.appAccountRadio('Has access to external applications', 'Yes'));
      await externalYes.evaluate((el) => (el as HTMLElement).click());
      await expect(externalYes, "'Has access to external applications' is selected as Yes").toBeChecked();
      const externalApplications = page.locator(E.EXTERNAL_APPLICATIONS_INPUT).first();
      await expect(
        externalApplications,
        'External Applications field is displayed after selecting Yes',
      ).toBeVisible();
      await externalApplications.fill('TestExternal123');
      await expect(externalApplications, "External Applications field contains 'TestExternal123'").toHaveValue(
        'TestExternal123',
      );
      const justificationDescription =
        "Justification section with template link and 'Choose a file' / 'Clear' buttons is displayed";
      for (const control of [
        E.UTILITY_DIALOG_JUSTIFICATION_LABEL,
        E.UTILITY_DIALOG_TEMPLATE_LINK,
        E.UTILITY_DIALOG_CHOOSE_FILE,
        E.UTILITY_DIALOG_CLEAR,
      ]) {
        await expect(page.locator(control), justificationDescription).not.toHaveCount(0);
      }

      // Setting the path on the file input avoids the unreliable native file dialog.
      await page.locator(E.UTILITY_DIALOG_FILE_INPUT).first().setInputFiles(JUSTIFICATION_PDF);
      await expect(page.locator(E.UTILITY_DIALOG).first())
        .toContainText('test-justification.pdf', { timeout: 5_000 })
        .catch(() => undefined);

      await page.locator(E.UTILITY_DIALOG_SAVE_BUTTON).first().click();
      await expect(
        page.locator(E.utilityAccountDialog('Add App Account')).filter({ visible: true }),
        'Add App Account dialog is closed after clicking Save',
      ).toHaveCount(0);
      const expectedUtilityName = nameOf(utilityAccountValue);
      const appRow = page.locator(E.utilityAccountTableRow(utilityAccountValue)).first();
      const appRowDescription = `Utility Accounts table lists AD Account '${utilityAccountValue}', Name '${expectedUtilityName}', Type 'App' and a Cancel button`;
      await expect(appRow, appRowDescription).toBeVisible();
      await expect(rowCell(appRow, 1), appRowDescription).toHaveText(utilityAccountValue);
      await expect(rowCell(appRow, 2), appRowDescription).toHaveText(expectedUtilityName);
      await expect(rowCell(appRow, 3), appRowDescription).toHaveText('App');
      await expect(appRow.locator("xpath=.//button[normalize-space()='Cancel']"), appRowDescription).toBeEnabled();
      const externalAccessDescription =
        "Utility Accounts table shows Has External Access 'Yes', External Access Details 'TestExternal123' and a justification PDF";
      await expect(rowCell(appRow, 6), externalAccessDescription).toHaveText('Yes');
      await expect(rowCell(appRow, 7), externalAccessDescription).toHaveText('TestExternal123');
      await expect(rowCell(appRow, 8), externalAccessDescription).toHaveText(/\.pdf\s*$/);

      await page.locator(E.ADD_UTILITY_ACCOUNT_BUTTON).click();
      await page.locator(E.utilityAccountMenuOption('ETL Account')).first().click();
      const etlDialog = page.locator(E.utilityAccountDialog('Add ETL Account')).first();
      await expect(etlDialog, 'Add ETL Account dialog is displayed').toBeVisible();
      await expect(page.locator(E.UTILITY_ACCOUNT_DIALOG_LABEL).filter({ visible: true }).first()).toBeVisible();
      etlUtilityAccountValue = await readDialogUtilityAccount(page);
      expect(
        etlUtilityAccountValue !== '',
        `ETL Utility Account has a value and is not blank (actual='${etlUtilityAccountValue}')`,
      ).toBe(true);
      const externalLocations = "'Has access to external locations' is selected as No by default";
      await expect(page.locator(E.appAccountRadio('Has access to external locations', 'No')), externalLocations).toBeChecked();
      await expect(
        page.locator(E.appAccountRadio('Has access to external locations', 'Yes')),
        externalLocations,
      ).not.toBeChecked();

      await page.locator(E.UTILITY_DIALOG_SAVE_BUTTON).first().click();
      await expect(
        page.locator(E.utilityAccountDialog('Add ETL Account')).filter({ visible: true }),
        'Add ETL Account dialog is closed after clicking Save',
      ).toHaveCount(0);
      const expectedEtlName = nameOf(etlUtilityAccountValue);
      const etlRow = page.locator(E.utilityAccountTableRow(etlUtilityAccountValue)).first();
      const etlRowDescription = `Utility Accounts table lists AD Account '${etlUtilityAccountValue}', Name '${expectedEtlName}', Type 'ETL' and a Cancel button`;
      await expect(etlRow, etlRowDescription).toBeVisible();
      await expect(rowCell(etlRow, 1), etlRowDescription).toHaveText(etlUtilityAccountValue);
      await expect(rowCell(etlRow, 2), etlRowDescription).toHaveText(expectedEtlName);
      await expect(rowCell(etlRow, 3), etlRowDescription).toHaveText('ETL');
      await expect(etlRow.locator("xpath=.//button[normalize-space()='Cancel']"), etlRowDescription).toBeEnabled();
      await expect(
        utilityRowRows(),
        'Utility Accounts table displays both the App and ETL accounts',
      ).toHaveCount(2);

      await page.locator(E.ADD_UTILITY_ACCOUNT_BUTTON).click();
      await page.locator(E.utilityAccountMenuOption('PBI Account')).first().click();
      const pbiDialog = page.locator(E.utilityAccountDialog('Add PBI Account')).first();
      await expect(pbiDialog, 'Add PBI Account dialog is displayed').toBeVisible();
      await expect(page.locator(E.UTILITY_ACCOUNT_DIALOG_LABEL).filter({ visible: true }).first()).toBeVisible();
      pbiUtilityAccountValue = await readDialogUtilityAccount(page);
      expect(
        pbiUtilityAccountValue !== '',
        `PBI Utility Account has a value and is not blank (actual='${pbiUtilityAccountValue}')`,
      ).toBe(true);
      await expect(
        page.locator(E.appAccountRadio('Has PBI Access', 'Yes')),
        "'Has PBI Access' is selected as Yes by default",
      ).toBeChecked();
      for (const question of ['Is in workgroup', 'Has access to external applications']) {
        const description = `'${question}' is selected as No by default in the PBI dialog`;
        await expect(page.locator(E.appAccountRadio(question, 'No')), description).toBeChecked();
        await expect(page.locator(E.appAccountRadio(question, 'Yes')), description).not.toBeChecked();
      }
      await page.locator(E.UTILITY_DIALOG_SAVE_BUTTON).first().click();
      await expect(
        page.locator(E.utilityAccountDialog('Add PBI Account')).filter({ visible: true }),
        'Add PBI Account dialog is closed after clicking Save',
      ).toHaveCount(0);
      const expectedPbiName = nameOf(pbiUtilityAccountValue);
      const pbiRow = page.locator(E.utilityAccountTableRow(pbiUtilityAccountValue)).first();
      const pbiRowDescription = `Utility Accounts table lists AD Account '${pbiUtilityAccountValue}', Name '${expectedPbiName}', Type 'PBI', Has PBI Access 'Yes' and a Cancel button`;
      await expect(pbiRow, pbiRowDescription).toBeVisible();
      await expect(rowCell(pbiRow, 1), pbiRowDescription).toHaveText(pbiUtilityAccountValue);
      await expect(rowCell(pbiRow, 2), pbiRowDescription).toHaveText(expectedPbiName);
      await expect(rowCell(pbiRow, 3), pbiRowDescription).toHaveText('PBI');
      await expect(rowCell(pbiRow, 4), pbiRowDescription).toHaveText('Yes');
      await expect(pbiRow.locator("xpath=.//button[normalize-space()='Cancel']"), pbiRowDescription).toBeEnabled();
      await expect(
        utilityRowRows(),
        'Utility Accounts table displays the App, ETL and PBI accounts',
      ).toHaveCount(3);

      await page.locator(E.ADD_UTILITY_ACCOUNT_BUTTON).click();
      await page.locator(E.utilityAccountMenuOption('SSIS Account')).first().click();
      // SSIS Account has no dialog; selecting it adds the account row directly.
      const addedSsisRow = page.locator(E.SSIS_ACCOUNT_ROW).first();
      await expect(addedSsisRow).toBeVisible();
      ssisUtilityAccountValue = (await rowCell(addedSsisRow, 1).innerText()).trim();
      expect(
        ssisUtilityAccountValue !== '',
        `SSIS Utility Account has a value and is not blank (actual='${ssisUtilityAccountValue}')`,
      ).toBe(true);
      const expectedSsisName = nameOf(ssisUtilityAccountValue);
      const ssisRow = page.locator(E.utilityAccountTableRow(ssisUtilityAccountValue)).first();
      const ssisRowDescription = `Utility Accounts table lists AD Account '${ssisUtilityAccountValue}', Name '${expectedSsisName}', Type 'SSIS' and a Cancel button`;
      await expect(ssisRow, ssisRowDescription).toBeVisible();
      await expect(rowCell(ssisRow, 1), ssisRowDescription).toHaveText(ssisUtilityAccountValue);
      await expect(rowCell(ssisRow, 2), ssisRowDescription).toHaveText(expectedSsisName);
      await expect(rowCell(ssisRow, 3), ssisRowDescription).toHaveText('SSIS');
      await expect(ssisRow.locator("xpath=.//button[normalize-space()='Cancel']"), ssisRowDescription).toBeEnabled();
      await expect(
        utilityRowRows(),
        'Utility Accounts table displays the App, ETL, PBI and SSIS accounts',
      ).toHaveCount(4);
    });

    await test.step('Permissioned Resources', async () => {
      await page.locator(E.PERMISSIONED_RESOURCES_BUTTON).first().click();
      const resourceAction = page.locator(E.PERMISSIONED_RESOURCES_ACTION_SELECT).first();
      await expect(resourceAction).toBeVisible();
      await resourceAction.selectOption({ label: 'CreateWorkgroupDatabase' });
      await expect(
        page.locator(E.WORKGROUP_DATABASE_DIALOG).first(),
        'CreateWorkgroupDatabase dialog is displayed',
      ).toBeVisible();
      const maxDbSize = page.locator(E.DIALOG_MAX_DB_SIZE_INPUT).first();
      await expect(maxDbSize).toBeVisible();
      await maxDbSize.fill('1');
      await expect(maxDbSize, 'Max DB Size (GB) is changed to 1').toHaveValue('1');
      const appSchema = page.locator(E.APP_SCHEMA_PERMISSION_CHECKBOX);
      if (!(await appSchema.isChecked())) {
        await appSchema.evaluate((el) => (el as HTMLElement).click());
      }
      await expect(appSchema, "'App Account Permissioned on App Schema' is selected").toBeChecked();
      const appAccountSelect = page.locator(E.PERMISSIONED_APP_ACCOUNT_SELECT);
      await expect(appAccountSelect).toBeVisible();
      await expect.poll(() => appAccountSelect.locator('option').count()).toBeGreaterThan(1);
      await appAccountSelect.selectOption({ index: 1 });
      const selectedAppAccount = await appAccountSelect.evaluate((el) =>
        ((el as HTMLSelectElement).selectedOptions[0]?.text ?? '').trim(),
      );
      expect(
        selectedAppAccount.includes('App'),
        `First available App Utility Account is selected (actual='${selectedAppAccount}')`,
      ).toBe(true);
      await page.locator(E.ANY_DIALOG_SAVE_BUTTON).first().click();
      await expect(page.locator(E.WORKGROUP_DATABASE_DIALOG).filter({ visible: true })).toHaveCount(0);
      const databaseRow = page.locator(E.PERMISSIONED_DATABASE_RESOURCE_ROW).first();
      const databaseDescription = 'Permissioned Resources table lists a WorkgroupDatabase resource with a Cancel button';
      await expect(databaseRow, databaseDescription).toBeVisible();
      await expect(rowCell(databaseRow, 1), databaseDescription).toHaveText(/^\s*a_/);
      await expect(databaseRow.locator("xpath=.//button[normalize-space()='Cancel']"), databaseDescription).toBeEnabled();

      await next().click();
      const membersMessage =
        'The request only has one workgroup member. Please consider adding more members. Continue Anyways?';
      const membersDescription = `Members popup displays: "${membersMessage}" with Yes and No buttons`;
      const membersPopup = page.locator(E.popupDialog('Members')).first();
      await expect(membersPopup, membersDescription).toBeVisible();
      await expect(membersPopup, membersDescription).toContainText(membersMessage, INNER);
      await expect(page.locator(E.popupButton('Members', 'Yes')).first(), membersDescription).toBeVisible();
      await expect(page.locator(E.popupButton('Members', 'No')).first(), membersDescription).toBeVisible();
      await page.locator(E.popupButton('Members', 'Yes')).first().click();
      await expect(page.locator(E.popupDialog('Members')).filter({ visible: true })).toHaveCount(0);
    });

    await test.step('Supporting Documents', async () => {
      const supportingStep = page
        .locator(`${E.SUPPORTING_DOCUMENTS_HEADING}:visible`)
        .filter({ hasText: 'Supporting Documents' })
        .first();
      await expect(supportingStep, 'User lands on the Supporting Documents page').toBeVisible();
      await expect(supportingStep, 'User lands on the Supporting Documents page').toContainText('Supporting Documents');

      const chooseFiles = page.locator(E.SUPPORTING_DOCUMENTS_CHOOSE_FILES_BUTTON);
      const chooseDescription = 'Choose files control is enabled and limited to PDF files';
      await expect(chooseFiles, chooseDescription).toBeVisible();
      await expect(chooseFiles, chooseDescription).toBeEnabled();
      await expect(page.locator(E.SUPPORTING_DOCUMENTS_PDF_MESSAGE).first(), chooseDescription).toBeVisible();
      const accepts = await page
        .locator(E.SUPPORTING_DOCUMENTS_FILE_INPUT)
        .evaluateAll((inputs) => inputs.map((i) => (i.getAttribute('accept') ?? '').toLowerCase()));
      expect(
        accepts.some((a) => a === 'application/pdf' || a === '.pdf'),
        chooseDescription,
      ).toBe(true);
      const clearButton = page.locator(E.SUPPORTING_DOCUMENTS_CLEAR_BUTTON);
      await expect(clearButton, 'Clear button is displayed and disabled before files are chosen').toBeVisible();
      await expect(clearButton, 'Clear button is displayed and disabled before files are chosen').toBeDisabled();
      await next().click();
    });

    await test.step('Review Changes', async () => {
      const reviewStep = page
        .locator(`${E.REVIEW_CHANGES_STEP}:visible`)
        .filter({ hasText: 'Review Changes' })
        .first();
      await expect(reviewStep, 'User lands on the Review Changes page').toBeVisible();
      await expect(reviewStep, 'User lands on the Review Changes page').toContainText('Review Changes');

      await assertReviewFieldValue(page, 'workgroupType', 'Internal');
      await assertReviewFieldValue(page, 'defaultEnvironment', 'GPE');
      await expect(
        page.locator(E.REVIEW_SECOND_ENVIRONMENT),
        'Review Changes displays Secondary Environment as blank',
      ).toHaveValue('');
      await assertReviewFieldValue(page, 'vaSponsor', 'a');
      await assertReviewFieldValue(page, 'vaSponsorDescription', 'Automation Test');
      await assertReviewFieldValue(page, 'workgroupName', `a_${uniqueWorkgroupName}`);
      await assertReviewFieldValue(page, 'workgroupDescription', 'Test');
      await assertReviewFieldValue(page, 'workgroupStatus', 'Active');

      const reviewContent = page.locator(E.REVIEW_CHANGE_CONTENT).first();
      const clearanceDescription = 'Review Changes lists the NCDW_nonPHI clearance as NOT using PHI Data';
      await expect(page.locator(E.REVIEW_CLEARANCE_NCDW_NONPHI).first(), clearanceDescription).toBeVisible();
      await expect(reviewContent, clearanceDescription).toContainText('NCDW_nonPHI');
      await expect(reviewContent, clearanceDescription).toContainText('NOT using PHI Data');
      await expect(reviewContent, clearanceDescription).not.toContainText('CDW_Full');

      const reviewedMemberRow = page.locator(E.REVIEW_MEMBER_ROW).first();
      await expect(reviewedMemberRow).toBeVisible();
      const reviewedMemberDetails = (await reviewedMemberRow.innerText()).replace(/\s+/g, ' ');
      const today = new Date();
      const todayLong = formatDate(today, true);
      expect(
        reviewedMemberDetails.includes(todayLong) || reviewedMemberDetails.includes(formatDate(today, false)),
        `Review Changes lists the member Date Added as the current date (${todayLong})`,
      ).toBe(true);
      const reviewedMemberDescription =
        'Review Changes lists the selected member account, point-of-contact status, and email';
      for (const text of ['Sakariya, Dhavalkumar', 'VA\\OITTAMSAKARD', 'Dhavalkumar.Sakariya@va.gov']) {
        await expect(reviewedMemberRow, reviewedMemberDescription).toContainText(text);
      }
      await assertPointOfContactIndicator(reviewedMemberRow, reviewedMemberDescription);

      const reviewResourcesDescription =
        'Review Changes Permissioned Resources displays the Power BI LEAF Requests link and the WorkgroupDatabase resource';
      await expect(page.locator(E.ONPREM_LEAF_REQUEST_LINK).first(), reviewResourcesDescription).toBeVisible();
      await expect(
        page.locator(E.reviewWorkgroupDatabaseRow(`a_${uniqueWorkgroupName}`)).first(),
        reviewResourcesDescription,
      ).toBeVisible();
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      for (const [adAccount, type] of [
        [utilityAccountValue, 'App'],
        [etlUtilityAccountValue, 'ETL'],
        [pbiUtilityAccountValue, 'PBI'],
        [ssisUtilityAccountValue, 'SSIS'],
      ]) {
        const row = page.locator(E.reviewUtilityAccountRowByAdAccount(adAccount)).first();
        const description = `Review Changes Utility Accounts lists AD Account '${adAccount}' with Type '${type}'`;
        await expect(row, description).toBeVisible();
        await expect(rowCell(row, 2), description).toHaveText(nameOf(adAccount));
        await expect(rowCell(row, 3), description).toHaveText(type);
      }
      const reviewedAppRow = page.locator(E.reviewUtilityAccountRowByAdAccount(utilityAccountValue)).first();
      const reviewedExternalDescription =
        "Review Changes App account shows Has External Access 'Yes', External Access Details 'TestExternal123' and a justification PDF";
      await expect(rowCell(reviewedAppRow, 6), reviewedExternalDescription).toHaveText('Yes');
      await expect(rowCell(reviewedAppRow, 7), reviewedExternalDescription).toHaveText('TestExternal123');
      await expect(rowCell(reviewedAppRow, 8), reviewedExternalDescription).toHaveText(/\.pdf\s*$/);
      await expect(
        rowCell(page.locator(E.reviewUtilityAccountRowByAdAccount(pbiUtilityAccountValue)).first(), 4),
        "Review Changes PBI account shows Has PBI Access 'Yes'",
      ).toHaveText('Yes');
      const reviewedUtilityTypes = trimmed(
        await page
          .locator(E.REVIEW_UTILITY_TABLE_ROWS)
          .filter({ visible: true })
          .locator('td:nth-child(3)')
          .allTextContents(),
      ).filter((t) => t !== '');
      expect(
        reviewedUtilityTypes,
        `Review Changes Utility Accounts lists the App, ETL, PBI and SSIS accounts in the order added (actual=[${reviewedUtilityTypes.join(', ')}])`,
      ).toEqual(['App', 'ETL', 'PBI', 'SSIS']);

      const noneDescription =
        'Review Changes confirms there are no supporting documents, and shows Previous and Submit buttons';
      await expect(page.locator(E.REVIEW_NO_DOCUMENTS).first(), noneDescription).toBeVisible();
      await expect(page.locator(E.PREVIOUS_BUTTON_EXACT).first(), noneDescription).toBeVisible();
      await expect(page.locator(E.REVIEW_SUBMIT_BUTTON), noneDescription).toBeEnabled();
      await page.locator(E.REVIEW_SUBMIT_BUTTON).click();
    });

    await test.step('Edit Workgroup after submission', async () => {
      const editHeading = page.locator(E.EDIT_WORKGROUP_HEADING).first();
      await expect(editHeading, 'Submitting the workgroup opens its Edit Workgroup page').toBeVisible();
      await expect(editHeading, 'Submitting the workgroup opens its Edit Workgroup page').toContainText(
        `a_${uniqueWorkgroupName}`,
      );
      await expect(page.locator(E.WORKGROUP_STATUS_READONLY).first()).toBeVisible();
      await expect(
        page.locator(E.EDIT_BASIC_INFO_HEADING).first(),
        'Edit Workgroup Basic Info section is displayed',
      ).toBeVisible();

      await assertEditFieldValue(page, 'workgroupType', 'Internal');
      await assertEditFieldValue(page, 'defaultEnvironment', 'GPE');
      await assertEditFieldValue(page, 'workgroupStatus', 'Requested');

      const pendingMessage =
        'Since there is a pending request associated with this workgroup, some of the changes made and/or resources requested as well as some operations will not be available until the request is processed or withdrawn.';
      const banner = page.locator(E.PENDING_REQUEST_BANNER);
      await expect(banner, `Yellow banner displays: "${pendingMessage}"`).toBeVisible();
      await expect(banner, `Yellow banner displays: "${pendingMessage}"`).toContainText(pendingMessage);

      const goToRequest = page.locator(E.GO_TO_REQUEST_BUTTON).first();
      const reportIssue = page.locator(E.REPORT_ISSUE_BUTTON).first();
      const buttonsDescription = 'Go to Request and Report Issue buttons are displayed and enabled';
      await expect(goToRequest, buttonsDescription).toBeVisible();
      await expect(goToRequest, buttonsDescription).toBeEnabled();
      await expect(reportIssue, buttonsDescription).toBeVisible();
      await expect(reportIssue, buttonsDescription).toBeEnabled();
      await goToRequest.click();
    });

    await test.step('Request details and associated tasks', async () => {
      await expect(page).toHaveURL(/\/App\/request\/edit\//);
      const requestDetailsTab = page.locator(E.REQUEST_DETAILS_TAB).first();
      await expect(requestDetailsTab, 'Request Details tab is displayed').toBeVisible();
      await expect(requestDetailsTab, 'Request Details tab is displayed').toHaveAttribute('aria-selected', 'true');
      await expect(
        page.locator(E.REQUEST_DETAILS_LAUNCHPAD_TYPE_VALUE).first(),
        'Request Details displays a blank Launchpad Type',
      ).toHaveText('');

      const associatedTasksTab = page.locator(E.ASSOCIATED_TASKS_TAB).first();
      await associatedTasksTab.click();
      await expect(associatedTasksTab).toHaveAttribute('aria-selected', 'true');
      await expect(page.locator(E.ASSOCIATED_TASKS_TABLE).first()).toBeVisible();

      const expectedTaskTypes = [
        'CreateWorkgroup',
        'CreateAppAccount',
        'CreateETLAccount',
        'CreateAppAccount',
        'CreateETLAccount',
        'AddWorkgroupMember',
        'CreateWorkgroupDatabase',
        'GrantAppAccountPermission',
        'AddWorkgroupClearance',
      ];
      await expect.poll(async () => (await readTaskRowValues(page)).length).toBe(expectedTaskTypes.length);
      const submittedRows = await readTaskRowValues(page);
      const submittedTypes = submittedRows.map((r) => r.type);
      const submittedStatuses = submittedRows.map((r) => r.status);
      const submittedDescription = `These nine Associated Tasks have status Submitted: CreateWorkgroup, CreateAppAccount (App), CreateETLAccount (ETL), CreateAppAccount (PBI), CreateETLAccount (SSIS), AddWorkgroupMember, CreateWorkgroupDatabase, GrantAppAccountPermission, and AddWorkgroupClearance (actual=[${submittedTypes.join(', ')}], statuses=[${submittedStatuses.join(', ')}])`;
      expect([...submittedTypes].sort(), submittedDescription).toEqual([...expectedTaskTypes].sort());
      expect(submittedStatuses, submittedDescription).toEqual(Array(9).fill('Submitted'));

      const expectedTaskParams = [
        `CreateWorkgroup|a_${uniqueWorkgroupName}`,
        'CreateAppAccount|UtilityAccountType=App',
        'CreateETLAccount|UtilityAccountType=ETL',
        'CreateAppAccount|UtilityAccountType=PBI',
        'CreateETLAccount|UtilityAccountType=SSIS',
        `AddWorkgroupMember|${VA_ACCOUNT}`,
        `CreateWorkgroupDatabase|DatabaseName=VHACDWA01.a_${uniqueWorkgroupName}`,
        'GrantAppAccountPermission|',
        'AddWorkgroupClearance|',
      ].sort();
      const actualTaskParams = submittedRows.map((r) => `${r.type}|${r.paramValue.replace(/\s+/g, '')}`).sort();
      expect(
        actualTaskParams,
        `Associated Tasks display the expected Relevant Param Value for each Task Type (actual=[${actualTaskParams.join(', ')}])`,
      ).toEqual(expectedTaskParams);
    });

    await test.step('Approve the justification document in SharePoint', async () => {
      await page.locator(E.SUPPORTING_DOCUMENTS_TAB).first().click();
      const justificationFileName = `${nameOf(utilityAccountValue)}_App_Justification.pdf`;
      await expect(page.locator(E.supportingDocumentLink(justificationFileName)).first()).toBeVisible();
      await expect(
        page.locator(E.supportingDocumentRow(justificationFileName)).first(),
        `Supporting Documents lists '${justificationFileName}' with Approval Status 'Pending'`,
      ).toContainText('Pending');

      const viewInFolderLink = page.locator(E.VIEW_IN_FOLDER_LINK).first();
      await viewInFolderLink.scrollIntoViewIfNeeded();
      let [sharePoint] = await Promise.all([page.context().waitForEvent('page'), viewInFolderLink.click()]);

      try {
        await sharePoint.waitForURL(/login\.microsoftonline\.com|sharepoint\.com/, { timeout: 30_000 });
        if (sharePoint.url().includes('login.microsoftonline.com')) {
          // Microsoft can skip the email page and go straight to the certificate prompt.
          const emailInput = sharePoint.locator(E.SIGN_IN_EMAIL_INPUT).first();
          if (await emailInput.waitFor({ state: 'visible', timeout: 15_000 }).then(() => true, () => false)) {
            await emailInput.fill('dhavalkumar.sakariya@va.gov');
            await sharePoint.locator(E.SIGN_IN_NEXT_BUTTON).first().click();
          }
          if (process.env.SMARTCARD_PIN) {
            await completeSmartCardPrompts(sharePoint);
          } else {
            console.log('Select the certificate and enter the smart card PIN manually.');
          }
        }
      } catch (e) {
        console.log(`Automatic SharePoint sign-in failed; finish it manually. ${e}`);
      }
      // Sign-in can replace or close the original tab, so pick up whichever open tab reaches SharePoint.
      const findSharePointTab = () =>
        page.context().pages().find((p) => !p.isClosed() && /sharepoint\.com/.test(p.url()));
      let sharePointTab: Page | undefined;
      const deadline = Date.now() + 5 * 60 * 1000;
      while (!(sharePointTab = findSharePointTab()) && Date.now() < deadline) {
        await delay(1000);
      }
      if (!sharePointTab) {
        if (!sharePoint.isClosed()) {
          await sharePoint.screenshot({ path: testInfo.outputPath('debug-sharepoint.png') }).catch(() => undefined);
        }
        throw new Error(`SharePoint did not open; current URL is ${sharePoint.isClosed() ? '(tab closed)' : sharePoint.url()}`);
      }
      sharePoint = sharePointTab;
      await sharePoint.bringToFront();
      await sharePoint.waitForLoadState('domcontentloaded');
      expect(sharePoint.url(), 'View in Folder opens the SharePoint site').toContain('sharepoint.com');

      const documentRow = sharePoint.locator(E.sharePointDocumentRow(justificationFileName)).first();
      await expect(documentRow).toBeVisible();
      // Right-click the file name itself; the row centre can be an empty area.
      const fileNameTarget = documentRow
        .locator(`xpath=.//*[contains(normalize-space(text()),'${justificationFileName}')]`)
        .filter({ visible: true })
        .first();
      await ((await fileNameTarget.count()) > 0 ? fileNameTarget : documentRow).click({ button: 'right' });
      await clickVisibleMenuItem(sharePoint, 'More');
      await clickVisibleMenuItem(sharePoint, 'Approve/Reject');
      const approveRejectDialog = sharePoint.locator(E.APPROVE_REJECT_DIALOG);
      await expect(
        approveRejectDialog.first(),
        `Approve/Reject dialog is displayed for '${justificationFileName}'`,
      ).toBeVisible();
      await sharePoint.locator(E.APPROVE_REJECT_APPROVED_OPTION).filter({ visible: true }).first().click();
      await sharePoint.locator(E.APPROVE_REJECT_OK_BUTTON).first().click();
      await expect(approveRejectDialog.filter({ visible: true })).toHaveCount(0);
      await expect(
        documentRow,
        "Approve/Reject dialog is closed and the document Approval Status is 'Approved'",
      ).toContainText('Approved');
      await sharePoint.close();
      await page.bringToFront();
      await page.locator(E.ASSOCIATED_TASKS_TAB).first().click();
    });

    await test.step('Process the request and verify tasks', async () => {
      await clickProcessRequest(page);
      const processedSuccessMessage = 'The request was successfully processed.';

      const expectedProcessedTasks = [
        `CreateWorkgroup|a_${uniqueWorkgroupName}||Complete`,
        'CreateAppAccount|UtilityAccountType=App||Assigned',
        'CreateAppAccount|UtilityAccountType=PBI||Assigned',
        'CreateETLAccount|UtilityAccountType=ETL||Assigned',
        'CreateETLAccount|UtilityAccountType=SSIS||Assigned',
        `AddWorkgroupMember|${VA_ACCOUNT}||Complete`,
        `CreateWorkgroupDatabase|VHACDWA01.a_${uniqueWorkgroupName}|VHACDWA01.a_${uniqueWorkgroupName}|Assigned`,
        'GrantAppAccountPermission|||Hold',
        'AddWorkgroupClearance|NCDW_nonPHI||Complete',
      ].sort();
      await expect
        .poll(
          async () => {
            const rows = await readTaskRowValues(page);
            return rows.length === 9 ? taskSummary(rows) : null;
          },
          { timeout: 30_000 },
        )
        .toEqual(expectedProcessedTasks);
      const processedRows = await readTaskRowValues(page);
      const processedSummary = taskSummary(processedRows);
      expect(
        processedSummary,
        `Complete: CreateWorkgroup, AddWorkgroupMember, AddWorkgroupClearance; Assigned: both CreateAppAccount, both CreateETLAccount, CreateWorkgroupDatabase; Hold: GrantAppAccountPermission, with the expected Relevant Param Value and Permission Object (actual=[${processedSummary.join(', ')}])`,
      ).toEqual(expectedProcessedTasks);
      expect(
        datesAreConsistent(processedRows, true),
        'Complete tasks display a Closed date, Assigned tasks display an Assigned date with no Closed date, and the Hold task has neither',
      ).toBe(true);

      await expect(page.locator(E.REQUEST_PROCESSED_SUCCESS_TOAST)).toBeVisible();
      await expect(page.locator(E.REQUEST_PROCESSED_SUCCESS_TOAST), processedSuccessMessage).toContainText(
        processedSuccessMessage,
      );
    });

    await test.step('Provisioner Tasks', async () => {
      await page.getByText('Provision Resources', { exact: true }).click();
      await expect(page).toHaveURL(/\/App\/task/);
      await expect(page.locator(E.TASKS_HEADING).first(), 'Tasks page is displayed').toBeVisible();

      createdWorkgroupName = `a_${uniqueWorkgroupName}`;
      await page.locator(E.ALL_TASKS_TAB).first().click();
      const allTasksFilter = page.locator(E.TASK_WORKGROUP_NAME_FILTER).first();
      await expect(allTasksFilter).toBeVisible();
      await allTasksFilter.fill(createdWorkgroupName);
      await allTasksFilter.press('Enter');
      const expectedAllTasks = [
        'CreateWorkgroup|Complete',
        'CreateAppAccount|Assigned',
        'CreateAppAccount|Assigned',
        'CreateETLAccount|Assigned',
        'CreateETLAccount|Assigned',
        'AddWorkgroupMember|Complete',
        'CreateWorkgroupDatabase|Assigned',
        'GrantAppAccountPermission|Hold',
        'AddWorkgroupClearance|Complete',
      ].sort();
      const readAllTasks = () =>
        page.locator(E.ALL_TASKS_ROWS).evaluateAll((rows, workgroup) => {
          const cell = (row: Element, n: number) =>
            ((row.querySelector(`td:nth-child(${n})`) as HTMLElement | null)?.innerText ?? '').trim();
          return rows
            .filter((row) => (row as HTMLElement).offsetParent !== null && cell(row, 2) === workgroup)
            .map((row) => `${cell(row, 5)}|${cell(row, 3)}`)
            .sort();
        }, createdWorkgroupName);
      await expect.poll(readAllTasks).toEqual(expectedAllTasks);
      const allTasksSummary = await readAllTasks();
      expect(
        allTasksSummary,
        `Provision Resources All Tasks search for '${createdWorkgroupName}' lists the nine tasks with their statuses (actual=[${allTasksSummary.join(', ')}])`,
      ).toEqual(expectedAllTasks);

      const provisionerTab = page.locator(E.PROVISIONER_TASKS_TAB).first();
      await expect(provisionerTab).toBeEnabled();
      await provisionerTab.click();
      await expect(provisionerTab, 'Provisioner Tasks tab is selected').toHaveAttribute('aria-selected', 'true');

      await filterProvisionerTasks(page, createdWorkgroupName);
      const taskRows = findWorkgroupTaskRows(page, createdWorkgroupName);
      const expectedInitialProvisionerTasks = [
        'CreateAppAccount',
        'CreateAppAccount',
        'CreateETLAccount',
        'CreateETLAccount',
        'CreateWorkgroupDatabase',
      ];
      const filterDescription = `Filtering by '${createdWorkgroupName}' displays the five expected Provisioner Tasks, all with Assigned status, and GrantAppAccountPermission is not listed`;
      await expect(taskRows, filterDescription).toHaveCount(5);
      const filteredTypes = trimmed(await taskRows.locator('td:nth-child(5)').allTextContents()).sort();
      expect(filteredTypes, filterDescription).toEqual(expectedInitialProvisionerTasks);
      const filteredStatuses = trimmed(await taskRows.locator('td:nth-child(3)').allTextContents());
      expect(filteredStatuses, filterDescription).toEqual(Array(5).fill('Assigned'));

      await openProvisionerTask(page, createdWorkgroupName, 'CreateETLAccount', etlUtilityAccountValue);
      await assertAccountTaskPage(page, createdWorkgroupName, etlUtilityAccountValue, 'ETL');
      usedEtlAccount = await completeTaskWithServiceAccount(page, ETL_ACCOUNTS, 'Testing ETL');
      expect(
        usedEtlAccount !== null,
        `CreateETLAccount task was completed using ETL account '${usedEtlAccount}'`,
      ).toBe(true);
      await expect(
        body,
        "Task status is Complete with comment 'Complete: Testing ETL'",
      ).toContainText('Task Status: Complete', INNER);

      await clickBackToTaskSearch(page);
      await expect(page.locator(E.TASKS_HEADING).first()).toBeVisible();
      await reopenFilteredProvisionerTasks(page, createdWorkgroupName);

      await openProvisionerTask(page, createdWorkgroupName, 'CreateAppAccount', utilityAccountValue);
      await assertAccountTaskPage(page, createdWorkgroupName, utilityAccountValue, 'App');
      usedAppAccount = await completeTaskWithServiceAccount(page, APP_ACCOUNTS, 'Test');
      expect(
        usedAppAccount !== null,
        `CreateAppAccount task was completed using App account '${usedAppAccount}'`,
      ).toBe(true);
      await expect(body, "Task status is Complete with comment 'Complete: Test'").toContainText(
        'Task Status: Complete',
        INNER,
      );

      await clickBackToTaskSearch(page);
      await expect(page.locator(E.TASKS_HEADING).first()).toBeVisible();
      const pendingProvisionerTab = page.locator(E.PROVISIONER_TASKS_TAB).first();
      await expect(pendingProvisionerTab).toBeEnabled();
      if ((await pendingProvisionerTab.getAttribute('aria-selected')) !== 'true') {
        await pendingProvisionerTab.click();
      }
      const pendingFilter = page.locator(E.TASK_WORKGROUP_NAME_FILTER).first();
      await expect(pendingFilter).toBeVisible();
      await pendingFilter.fill(createdWorkgroupName);
      await pendingFilter.press('Enter');
      const readRemainingTypes = async () =>
        trimmed(await findWorkgroupTaskRows(page, createdWorkgroupName).locator('td:nth-child(5)').allTextContents()).sort();
      await expect
        .poll(readRemainingTypes)
        .toEqual(['CreateAppAccount', 'CreateETLAccount', 'CreateWorkgroupDatabase']);
      const remainingStatuses = trimmed(
        await findWorkgroupTaskRows(page, createdWorkgroupName).locator('td:nth-child(3)').allTextContents(),
      );
      expect(
        remainingStatuses.every((s) => s === 'Assigned'),
        `After completing the first CreateAppAccount task, the remaining Provisioner Tasks are all Assigned and GrantAppAccountPermission is not listed yet (actual=[${(await readRemainingTypes()).join(', ')}])`,
      ).toBe(true);

      await completeAccountTask(page, createdWorkgroupName, 'CreateAppAccount', pbiUtilityAccountValue, 'Test');
      const grantStatuses = () =>
        findWorkgroupTaskRows(page, createdWorkgroupName, 'GrantAppAccountPermission')
          .locator('td:nth-child(3)')
          .allTextContents()
          .then(trimmed);
      await expect.poll(grantStatuses).toEqual(['Assigned']);
      expect(
        await grantStatuses(),
        'After completing all CreateAppAccount tasks, GrantAppAccountPermission is Assigned and listed',
      ).toEqual(['Assigned']);
      await completeAccountTask(page, createdWorkgroupName, 'CreateETLAccount', ssisUtilityAccountValue, 'Testing SSIS');
      await completeRemovalTask(page, createdWorkgroupName, 'CreateWorkgroupDatabase', false, '');
      await reopenFilteredProvisionerTasksAllowEmpty(page, createdWorkgroupName);
      if ((await findWorkgroupTaskRows(page, createdWorkgroupName, 'GrantAppAccountPermission').count()) > 0) {
        await completeRemovalTask(page, createdWorkgroupName, 'GrantAppAccountPermission', false, '');
        await reopenFilteredProvisionerTasksAllowEmpty(page, createdWorkgroupName);
      }
      await expect(
        findWorkgroupTaskRows(page, createdWorkgroupName),
        `No pending Provisioner Tasks remain for workgroup '${createdWorkgroupName}'`,
      ).toHaveCount(0);
    });

    await test.step('BaseCamp Settings utility accounts', async () => {
      const appAccount = usedAppAccount as string;
      const etlAccount = usedEtlAccount as string;
      await page.getByText('BaseCamp Settings', { exact: true }).click();
      await expect(page.locator(E.SETTINGS_HEADING).first(), 'BaseCamp Settings page is displayed').toBeVisible();
      const settingsMenuItems = [
        'Environment',
        'Environment Server',
        'Environment Steward',
        'Server',
        'Staff',
        'Email',
        'Utility Accounts',
      ];
      for (const item of settingsMenuItems) {
        await expect(
          page.locator(E.settingsMenuItem(item)),
          `BaseCamp Settings menu lists [${settingsMenuItems.join(', ')}]`,
        ).not.toHaveCount(0);
      }

      await page.locator(E.SETTINGS_MENU_UTILITY_ACCOUNTS).first().click();
      await expect(page).toHaveURL(/\/settings\/utilaccount/);
      const settingsDescription =
        'Utility Accounts settings page is displayed with the Utility Account field and Find button';
      await expect(page.locator(E.SETTINGS_UTILITY_ACCOUNTS_HEADING).first(), settingsDescription).toBeVisible();
      await expect(page.locator(E.UTILITY_ACCOUNT_LABEL_ANY).first(), settingsDescription).toBeVisible();
      await expect(page.locator(E.FIND_BUTTON).first(), settingsDescription).toBeVisible();

      const searchInput = page.locator(E.UTILITY_ACCOUNT_SEARCH_INPUT).first();
      await expect(searchInput).toBeVisible();
      await searchInput.fill(appAccount);
      await expect(
        searchInput,
        `Utility Account field contains the completed App account '${appAccount}'`,
      ).toHaveValue(appAccount);
      await page.locator(E.FIND_BUTTON).first().click();

      const foundAccountName = nameOf(appAccount);
      await expect(page.locator(E.UTILITY_ACCOUNT_NAME_LABEL).first()).toBeVisible();
      const foundDescription = `Find displays Utility Account Name '${foundAccountName}' and Password '${appAccount}'`;
      await expect(body, foundDescription).toContainText(`Utility Account Name ${foundAccountName}`, INNER);
      await expect(body, foundDescription).toContainText(`Password ${appAccount}`, INNER);
      await assertSettingsActionButtons(page);
      // PrimeNG hides the native input, so check the visible p-checkbox wrapper and the input's state.
      const memberCheckbox = page.locator(E.WORKGROUP_MEMBER_CHECKBOX).first();
      const memberInput = memberCheckbox.locator('input').first();
      const memberDescription = 'Workgroup Member checkbox is displayed and unchecked';
      await expect(memberCheckbox, memberDescription).toBeVisible();
      await expect(memberInput, memberDescription).not.toBeChecked();
      await expect(memberInput, memberDescription).not.toHaveAttribute('aria-checked', 'true');

      await page.locator(E.pageButton('Reset Password')).first().click();
      await expect(
        page.locator(E.PASSWORD_UPDATED_TOAST).first(),
        "Success message 'Password updated successfully.' is displayed after clicking Reset Password",
      ).toBeVisible();
      await expect(body, 'Password is changed from the previous value after Reset Password').not.toContainText(
        `Password ${appAccount}`,
        INNER,
      );

      await page.locator(E.pageButton('Test Credentials')).first().click();
      await expect(
        page.locator(E.CREDENTIALS_VALID_TOAST).first(),
        "Success message 'Credentials are valid.' is displayed after clicking Test Credentials",
      ).toBeVisible();

      await page.locator(E.pageButton('Clear')).first().click();
      await expect(page.locator(E.UTILITY_ACCOUNT_NAME_LABEL).filter({ visible: true })).toHaveCount(0);
      const clearDescription = 'Clear empties the Utility Account field and hides the account details';
      await expect(page.locator(E.UTILITY_ACCOUNT_SEARCH_INPUT).first(), clearDescription).toHaveValue('');
      await expect(page.locator(E.FIND_BUTTON).filter({ visible: true }), clearDescription).not.toHaveCount(0);
      await expect(page.locator(E.pageButton('Reset Password')).filter({ visible: true }), clearDescription).toHaveCount(0);

      const etlSearchInput = page.locator(E.UTILITY_ACCOUNT_SEARCH_INPUT).first();
      await expect(etlSearchInput).toBeVisible();
      await etlSearchInput.fill(etlAccount);
      await expect(
        etlSearchInput,
        `Utility Account field contains the completed ETL account '${etlAccount}'`,
      ).toHaveValue(etlAccount);

      await page.locator(E.FIND_BUTTON).first().click();
      const foundEtlName = nameOf(etlAccount);
      await expect(page.locator(E.UTILITY_ACCOUNT_NAME_LABEL).first()).toBeVisible();
      const foundEtlDescription = `Find displays Utility Account Name '${foundEtlName}' and Password '${etlAccount}'`;
      await expect(body, foundEtlDescription).toContainText(`Utility Account Name ${foundEtlName}`, INNER);
      await expect(body, foundEtlDescription).toContainText(`Password ${etlAccount}`, INNER);
      await assertSettingsActionButtons(page);
      await expect(
        page.locator(E.WORKGROUP_MEMBER_LABEL).filter({ visible: true }),
        'Workgroup Member checkbox is not displayed for an ETL account',
      ).toHaveCount(0);

      await page.locator(E.pageButton('Reset Password')).first().click();
      await expect(
        page.locator(E.PASSWORD_UPDATED_TOAST).first(),
        "Success message 'Password updated successfully.' is displayed after clicking Reset Password",
      ).toBeVisible();
      await expect(body, 'ETL Password is changed from the previous value after Reset Password').not.toContainText(
        `Password ${etlAccount}`,
        INNER,
      );

      await page.locator(E.pageButton('Test Credentials')).first().click();
      await expect(
        page.locator(E.CREDENTIALS_VALID_TOAST).first(),
        "Success message 'Credentials are valid.' is displayed after clicking Test Credentials",
      ).toBeVisible();
    });

    await test.step('Verify workgroup in Manage Workgroups and Edit Workgroup', async () => {
      const appAccount = usedAppAccount as string;
      const etlAccount = usedEtlAccount as string;
      await page.getByText('Manage Workgroups', { exact: true }).click();
      await expect(page).toHaveURL(new RegExp(config.workgroupsPath));
      const filter = page.locator(E.WORKGROUP_NAME_FILTER).first();
      await expect(filter).toBeVisible();
      await filter.fill(createdWorkgroupName);
      await filter.press('Enter');
      const createdRow = page.locator(E.manageWorkgroupRow(createdWorkgroupName)).first();
      const listedDescription = `Manage Workgroups lists '${createdWorkgroupName}' with Status Active, Pending Status None and Type Internal`;
      await expect(createdRow, listedDescription).toBeVisible();
      await expect(rowCell(createdRow, 2), listedDescription).toHaveText('Active');
      await expect(rowCell(createdRow, 3), listedDescription).toHaveText('None');
      await expect(rowCell(createdRow, 4), listedDescription).toHaveText('Internal');

      await createdRow.locator("xpath=.//button[normalize-space()='Select']").click();
      const editHeading = page.locator(E.EDIT_WORKGROUP_HEADING).first();
      await expect(editHeading, 'Selecting the workgroup opens its Edit Workgroup page').toBeVisible();
      await expect(editHeading, 'Selecting the workgroup opens its Edit Workgroup page').toContainText(
        createdWorkgroupName,
      );
      await expect(page.locator(E.EDIT_BASIC_INFO_HEADING).first(), 'Basic Info page is displayed').toBeVisible();
      await assertBasicInfoFieldValue(page, 'workgroupType', 'Internal');
      await assertBasicInfoFieldValue(page, 'vaSponsor', 'a');
      await assertBasicInfoFieldValue(page, 'vaSponsorDescription', 'Automation Test');
      await assertBasicInfoFieldValue(page, 'workgroupName', createdWorkgroupName);
      await assertBasicInfoFieldValue(page, 'workgroupDescription', 'Test');
      // Workgroup Status is a select whose text reads like "0: Active".
      const statusField = page.locator("[id='workgroupStatus']").first();
      await expect.poll(() => readFieldValue(statusField)).toMatch(/Active$/).catch(() => undefined);
      const basicInfoStatus = await readFieldValue(statusField);
      expect(
        basicInfoStatus.endsWith('Active'),
        `Edit Workgroup Basic Info displays workgroupStatus as Active (actual: '${basicInfoStatus}')`,
      ).toBe(true);
      const environmentsDescription = 'Basic Info displays Default Environment GPE and Secondary Environment None';
      await expect(page.locator(E.DEFAULT_ENVIRONMENT_SELECTED_LABEL), environmentsDescription).toHaveText(
        'GPE - National general purpose enclave (default)',
      );
      await expect(page.locator(E.SECONDARY_ENVIRONMENT_SELECTED_LABEL), environmentsDescription).toHaveText('None');

      await page.locator(E.EDIT_UTILITY_ACCOUNTS_LINK).first().click();
      const editUtilityDescription = 'Utility Accounts page is displayed with the Add Utility Account button';
      await expect(page.locator(E.EDIT_ADD_UTILITY_BUTTON).first(), editUtilityDescription).toBeVisible();
      await expect(
        page.locator(E.EDIT_UTILITY_ACCOUNTS_TITLE).filter({ visible: true }),
        editUtilityDescription,
      ).not.toHaveCount(0);
      await expect
        .poll(() => readHeaders(page.locator(E.EDIT_UTILITY_HEADERS)))
        .toHaveLength(expectedUtilityHeaders.length)
        .catch(() => undefined);
      const editUtilityHeaders = await readHeaders(page.locator(E.EDIT_UTILITY_HEADERS));
      expect(
        editUtilityHeaders,
        `Utility Accounts table headers are displayed as [${expectedUtilityHeaders.join(', ')}] (actual=[${editUtilityHeaders.join(', ')}])`,
      ).toEqual(expectedUtilityHeaders);

      for (const [adAccount, type] of [
        [etlAccount, 'ETL'],
        [appAccount, 'App'],
      ]) {
        const row = page.locator(E.editUtilityAccountRow(adAccount)).first();
        const isEtl = type === 'ETL';
        const description = `Utility Accounts lists '${adAccount}' with Name '${nameOf(adAccount)}', Type '${type}'${
          isEtl ? ", Is in workgroup's AD group 'Yes'" : ' and a Show Password link'
        }, and Validate, Edit and Remove buttons`;
        await expect(row, description).toBeVisible();
        await expect(rowCell(row, 2), description).toHaveText(nameOf(adAccount));
        await expect(rowCell(row, 3), description).toHaveText(type);
        if (isEtl) {
          await expect(rowCell(row, 5), description).toHaveText('Yes');
        } else {
          await expect(row.locator("xpath=.//*[normalize-space()='Show Password']"), description).not.toHaveCount(0);
        }
        for (const label of ['Validate', 'Edit', 'Remove']) {
          await expect(row.locator(`xpath=.//button[normalize-space()='${label}']`).first(), description).toBeVisible();
        }
      }

      for (const validatedAccount of [etlAccount, appAccount]) {
        const row = page.locator(E.editUtilityAccountRow(validatedAccount)).first();
        await expect(row).toBeVisible();
        await row.locator("xpath=.//button[normalize-space()='Validate']").click();
        const validateAlert = page.locator(E.accountValidAlert(validatedAccount)).first();
        await expect(validateAlert).toBeVisible();
        const validateDescription = `Validate displays 'Account ${validatedAccount} is valid.' with Last Login and Last Password Reset`;
        for (const text of [`Account ${validatedAccount} is valid.`, 'Last Login =', 'Last Password Reset =']) {
          await expect(validateAlert, validateDescription).toContainText(text, INNER);
        }
      }

      await page.locator(E.EDIT_PERMISSIONED_RESOURCES_LINK).first().click();
      const onPremTab = page.locator(E.ONPREM_RESOURCES_TAB).first();
      if ((await onPremTab.count()) > 0 && (await onPremTab.isVisible())) {
        await onPremTab.click();
      }
      await expect(
        page.locator(E.EDIT_WORKGROUP_DATABASE_TEXT).first(),
        'Permissioned Resources page lists the saved WorkgroupDatabase resource',
      ).toBeVisible();
    });

    await test.step('Delete workgroup and process delete request', async () => {
      await page.locator(E.DELETE_WORKGROUP_BUTTON).first().click();
      const deleteDialog = page.locator(E.DELETE_WORKGROUP_DIALOG).first();
      await expect(deleteDialog).toBeVisible();
      const deleteDialogDescription =
        "Delete Workgroup dialog lists the deletion actions, including that any ETL or App account will be deleted, and asks 'Are you sure you want to proceed?'";
      for (const text of [
        'Delete Workgroup',
        'Any ETL or App account for this workgroup will be deleted.',
        'Are you sure you want to proceed?',
      ]) {
        await expect(deleteDialog, deleteDialogDescription).toContainText(text, INNER);
      }
      await page.locator(E.DELETE_WORKGROUP_REASON_INPUT).first().fill('Test Automation');
      await page.locator(E.DELETE_WORKGROUP_YES_BUTTON).first().click();
      await expect(
        page.locator(E.DELETE_WORKGROUP_DIALOG).filter({ visible: true }),
        'Delete Workgroup dialog closes after clicking Yes',
      ).toHaveCount(0);

      await expect(page).toHaveURL((url) => url.href.includes(config.workgroupsPath) && !url.href.includes('/edit/'));
      const filter = page.locator(E.WORKGROUP_NAME_FILTER).first();
      await expect(filter, 'Manage Workgroups page is displayed after deleting the workgroup').toBeVisible();
      await filter.fill(createdWorkgroupName);
      await filter.press('Enter');

      const deletedRow = page.locator(E.manageWorkgroupRow(createdWorkgroupName)).first();
      const deletedDescription = `Manage Workgroups lists '${createdWorkgroupName}' with Status Active, Pending Status Open and Type Internal`;
      await expect(deletedRow, deletedDescription).toBeVisible();
      await expect(rowCell(deletedRow, 2), deletedDescription).toHaveText('Active');
      await expect(rowCell(deletedRow, 3), deletedDescription).toHaveText('Open');
      await expect(rowCell(deletedRow, 4), deletedDescription).toHaveText('Internal');

      await deletedRow.locator("xpath=.//*[self::a or self::button][normalize-space()='Select']").click();
      await page.locator(E.GO_TO_REQUEST_BUTTON).first().click();
      await expect(page).toHaveURL(/\/App\/request\/edit\//);
      const associatedTasksTab = page.locator(E.ASSOCIATED_TASKS_TAB).first();
      await associatedTasksTab.click();
      await expect(associatedTasksTab).toHaveAttribute('aria-selected', 'true');

      const requiredDeleteTaskTypes = [
        'DeleteWorkgroup',
        'RemoveETLAccount',
        'RemoveETLAccount',
        'RemoveAppAccount',
        'RemoveAppAccount',
        'RemoveWorkgroupClearance',
        'RemoveWorkgroupMember',
      ];
      await expect
        .poll(async () => (await readTaskRowValues(page)).length)
        .toBeGreaterThanOrEqual(requiredDeleteTaskTypes.length);
      const deleteSubmittedRows = await readTaskRowValues(page);
      const deleteSubmittedTypes = deleteSubmittedRows.map((r) => r.type);
      const deleteSubmittedStatuses = deleteSubmittedRows.map((r) => r.status);
      const deleteTaskParams = deleteSubmittedRows.map((r) => `${r.type}|${r.paramValue.replace(/\s+/g, '')}`);
      const remainingRequiredTypes = [...requiredDeleteTaskTypes];
      for (const type of deleteSubmittedTypes) {
        const index = remainingRequiredTypes.indexOf(type);
        if (index >= 0) remainingRequiredTypes.splice(index, 1);
      }
      expect(
        remainingRequiredTypes.length === 0 && deleteSubmittedStatuses.every((s) => s === 'Submitted'),
        `Associated Tasks include [${requiredDeleteTaskTypes.join(', ')}], all with status Submitted (actual=[${deleteSubmittedTypes.join(', ')}], statuses=[${deleteSubmittedStatuses.join(', ')}])`,
      ).toBe(true);
      const expectedDeleteParams = [
        `DeleteWorkgroup|${createdWorkgroupName}`,
        'RemoveETLAccount|UtilityAccountType=ETL',
        'RemoveETLAccount|UtilityAccountType=SSIS',
        'RemoveAppAccount|UtilityAccountType=App',
        'RemoveAppAccount|UtilityAccountType=PBI',
        'RemoveWorkgroupClearance|NCDW_nonPHI',
        `RemoveWorkgroupMember|${VA_ACCOUNT}`,
      ];
      expect(
        expectedDeleteParams.every((p) => deleteTaskParams.includes(p)),
        `Delete request tasks display the expected Relevant Param Value (actual=[${deleteTaskParams.join(', ')}])`,
      ).toBe(true);
      const deleteTaskCount = deleteSubmittedRows.length;

      await clickProcessRequest(page);
      await expect
        .poll(async () => {
          const rows = await readTaskRowValues(page);
          return rows.length === deleteTaskCount && rows.every((r) => r.status !== 'Submitted');
        })
        .toBe(true);
      const processedDeleteRows = await readTaskRowValues(page);
      const deleteStatuses = Object.fromEntries(processedDeleteRows.map((r) => [r.type, r.status]));
      expect(
        ['RemoveWorkgroupClearance', 'RemoveWorkgroupMember'].every((t) => deleteStatuses[t] === 'Complete') &&
          deleteStatuses['DeleteWorkgroup'] === 'Assigned',
        `RemoveWorkgroupClearance and RemoveWorkgroupMember are Complete and DeleteWorkgroup is Assigned (actual=${JSON.stringify(deleteStatuses)})`,
      ).toBe(true);
      expect(
        processedDeleteRows.every((r) => (r.status === 'Complete' ? r.closedAt !== '' : r.closedAt === '')),
        'Complete tasks display a Closed date and the other tasks display no Closed date',
      ).toBe(true);
      const processedMessage = 'The request was successfully processed.';
      await expect(page.locator(E.REQUEST_PROCESSED_SUCCESS_TOAST), processedMessage).toBeVisible();
      await expect(page.locator(E.REQUEST_PROCESSED_SUCCESS_TOAST), processedMessage).toContainText(processedMessage);
    });

    await test.step('Complete delete request tasks', async () => {
      await page.getByText('Provision Resources', { exact: true }).click();
      await expect(page).toHaveURL(/\/App\/task/);
      await expect(page.locator(E.TASKS_HEADING).first()).toBeVisible();
      await reopenFilteredProvisionerTasks(page, createdWorkgroupName);
      // Complete RevokeAppAccountPermission before RemoveAppAccount, and DeleteWorkgroup last.
      for (let guard = 0; guard < 20; guard++) {
        const pendingRemovalTypes = trimmed(
          await findWorkgroupTaskRows(page, createdWorkgroupName).locator('td:nth-child(5)').allTextContents(),
        ).filter((type) => type !== 'DeleteWorkgroup');
        const nextRemovalTask = pendingRemovalTypes.includes('RevokeAppAccountPermission')
          ? 'RevokeAppAccountPermission'
          : (pendingRemovalTypes.find((type) => type !== 'RemoveAppAccount') ?? pendingRemovalTypes[0] ?? null);
        if (nextRemovalTask === null) break;
        await completeRemovalTask(page, createdWorkgroupName, nextRemovalTask, false, '');
        await reopenFilteredProvisionerTasks(page, createdWorkgroupName);
      }
      await completeRemovalTask(page, createdWorkgroupName, 'DeleteWorkgroup', false, '');
    });

    await test.step('Verify workgroup is no longer listed', async () => {
      await verifyWorkgroupNoLongerListed(page, createdWorkgroupName);
    });
  },
);
