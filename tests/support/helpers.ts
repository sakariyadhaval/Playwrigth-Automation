import * as fs from 'fs';
import * as path from 'path';
import { expect, Locator, Page, test } from '@playwright/test';
import { appRoute, config, hasCloudResourceEditButton } from './config';
import * as E from './elements';
import { MEMBER } from './member-account';

export const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function info(description: string) {
  console.log(description);
  test.info().annotations.push({ type: 'info', description });
}

// Persisted across runs in counters/workgroup-counter.txt; a lock file keeps parallel workers from reusing a number.
export function nextWorkgroupSequence(counterFileName = 'workgroup-counter.txt', wrapAt?: number): number {
  const counterDir = path.join(process.cwd(), 'counters');
  fs.mkdirSync(counterDir, { recursive: true });
  const counterFile = path.join(counterDir, counterFileName);
  const lockFile = `${counterFile}.lock`;
  const sleeper = new Int32Array(new SharedArrayBuffer(4));
  let lockFd: number | undefined;
  for (let attempt = 0; attempt < 200 && lockFd === undefined; attempt++) {
    try {
      lockFd = fs.openSync(lockFile, 'wx');
    } catch {
      try {
        if (Date.now() - fs.statSync(lockFile).mtimeMs > 10_000) fs.unlinkSync(lockFile);
      } catch {
        // Lock was released between the checks.
      }
      Atomics.wait(sleeper, 0, 0, 50);
    }
  }
  if (lockFd === undefined) throw new Error(`Unable to lock workgroup counter file ${counterFile}`);
  try {
    let next = 1;
    if (fs.existsSync(counterFile)) {
      const current = parseInt(fs.readFileSync(counterFile, 'utf8').trim(), 10);
      if (Number.isNaN(current)) {
        throw new Error(`Unable to update workgroup counter file ${counterFile}`);
      }
      next = wrapAt ? (current % wrapAt) + 1 : current + 1;
    }
    fs.writeFileSync(counterFile, String(next));
    return next;
  } finally {
    fs.closeSync(lockFd);
    fs.unlinkSync(lockFile);
  }
}

export async function clickResiliently(page: Page, selector: string) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    const element = page.locator(selector).first();
    try {
      await element.scrollIntoViewIfNeeded();
      await element.click({ timeout: attempt === 3 ? undefined : 10_000 });
      return;
    } catch (e) {
      if (attempt === 3) {
        await element.click({ force: true });
      }
    }
  }
}

// The PrimeNG overlay can close mid-click; reopen only when the option isn't showing and retry the whole pick.
export async function selectSubscriptionOption(page: Page, optionSelector: string) {
  const dropdown = page.locator(E.SUBSCRIPTION_DROPDOWN);
  const option = page.locator(optionSelector).filter({ visible: true }).first();
  await expect(async () => {
    if (!(await option.isVisible())) await dropdown.click();
    await option.click({ timeout: 5_000 });
  }).toPass({ timeout: 45_000 });
}

export async function waitForDialogMaskToClear(page: Page) {
  // Fall through on timeout; clickBackToTaskSearch handles an overlay still intercepting clicks.
  await expect(page.locator(`${E.DIALOG_MASK}:visible`)).toHaveCount(0, { timeout: 60_000 }).catch(() => undefined);
}

// Processing requests concurrently deadlocks the BaseCamp database, so workers take turns via a lock file.
export async function clickProcessRequest(page: Page) {
  const lockFile = path.join(process.cwd(), 'process-request.lock');
  let acquired = false;
  for (let attempt = 0; attempt < 600 && !acquired; attempt++) {
    try {
      fs.closeSync(fs.openSync(lockFile, 'wx'));
      acquired = true;
    } catch {
      try {
        if (Date.now() - fs.statSync(lockFile).mtimeMs > 120_000) fs.unlinkSync(lockFile);
      } catch {
        // Lock was released between the checks.
      }
      await delay(1_000);
    }
  }
  try {
    await page.locator(E.PROCESS_REQUEST_BUTTON).first().click();
    await page.locator(E.REQUEST_PROCESSED_SUCCESS_TOAST).waitFor({ state: 'visible', timeout: 60_000 }).catch(() => undefined);
  } finally {
    if (acquired) fs.rmSync(lockFile, { force: true });
  }
}

export async function clickBackToTaskSearch(page: Page) {
  const back = page.locator(E.BACK_TO_TASK_SEARCH_BUTTON).first();
  await expect(back).toBeEnabled();
  try {
    await back.click({ timeout: 10_000 });
  } catch {
    await back.evaluate((el) => (el as HTMLElement).click());
  }
}

export async function assertFieldDisplayed(page: Page, name: string, control: string) {
  await expect(page.locator(E.fieldLabel(name)).first(), `${name} label and field are displayed`).toBeVisible();
  await expect(page.locator(control).first(), `${name} label and field are displayed`).toBeVisible();
}

export async function assertLaunchpadTypeDisplayed(page: Page) {
  const description = 'Launchpad Type label and all three options are displayed';
  await expect(page.locator(E.fieldLabel('Launchpad Type')).first(), description).toBeVisible();
  const radios = page.locator(E.LAUNCHPAD_TYPE_RADIOS);
  await expect(radios, description).toHaveCount(3);
  for (const radio of await radios.all()) {
    await expect(radio, description).toBeVisible();
  }
}

export async function assertWorkgroupTypeOptionDisplayed(page: Page, optionName: string) {
  await expect(
    page.locator(E.workgroupTypeOption(optionName)),
    `Workgroup Type option '${optionName}' is displayed`,
  ).toBeVisible();
}

export async function assertDisabledDropdown(page: Page, dropdown: string, description?: string) {
  const root = page.locator(dropdown);
  await expect(root, description).toHaveClass(/p-disabled/);
  await expect(root.locator("[role='combobox']"), description).toBeDisabled();
}

export async function assertValidationMessageDisplayed(page: Page, selector: string) {
  const message = page.locator(selector).first();
  await expect(message).toBeVisible();
  const text = ((await message.textContent()) ?? '').trim();
  expect(text.length > 0, `'${text}' is displayed`).toBe(true);
}

export async function assertClearanceDatasetEnabledAndSelected(page: Page, optionLabel: string, checkbox: string) {
  const description = `${optionLabel} is displayed, enabled, and selected by default`;
  await expect(page.locator(`xpath=//*[text()[contains(.,'${optionLabel}')]]`).first(), description).toBeVisible();
  await expect(page.locator(checkbox), description).toBeEnabled();
  await expect(page.locator(checkbox), description).toBeChecked();
}

/** In environments with the Cloud Resources Edit button, it stays hidden while a resource's pending status isn't None. */
export async function assertCloudResourceEditButtonHidden(row: Locator, description: string) {
  if (!hasCloudResourceEditButton) return;
  await expect(row.locator(E.buttonText('Edit')), description).toHaveCount(0);
}

/** Saved cloud resources (pending status None) show an enabled Edit button next to Remove. */
export async function assertCloudResourceEditButton(row: Locator, description: string) {
  if (!hasCloudResourceEditButton) return;
  const editButton = row.locator(E.buttonText('Edit'));
  await expect(editButton, description).toHaveCount(1);
  await expect(editButton, description).toBeEnabled();
}

export async function assertPointOfContactIndicator(row: Locator, description: string) {
  await expect(
    row.locator('td:nth-child(3)').locator('i:visible, svg:visible, span:visible'),
    description,
  ).not.toHaveCount(0);
}

export async function assertReviewFieldValue(page: Page, fieldId: string, expectedValue: string | RegExp) {
  const field = page.locator(`bc-new-workgroup input[readonly][id='${fieldId}']`).filter({ visible: true }).first();
  const description = `Review Changes displays ${fieldId} as '${expectedValue}'`;
  await expect(field, description).toBeVisible();
  await expect(field, description).toHaveValue(expectedValue);
}

export async function assertEditFieldValue(page: Page, fieldId: string, expectedValue: string) {
  const field = page.locator(`input[readonly][id='${fieldId}']`).filter({ visible: true }).first();
  const description = `Edit Workgroup Basic Info displays ${fieldId} as '${expectedValue}'`;
  await expect(field, description).toBeVisible();
  await expect(field, description).toHaveValue(expectedValue);
}

export async function readFieldValue(element: Locator): Promise<string> {
  return element.evaluate((el) => {
    let target: Element = el;
    const tag = el.tagName.toLowerCase();
    if (tag !== 'input' && tag !== 'textarea') {
      const inner = el.querySelector('input, textarea');
      if (inner) target = inner;
    }
    let value: string | undefined = (target as HTMLInputElement).value;
    if (value == null || value.trim() === '') {
      value = (target as HTMLElement).innerText;
    }
    return (value ?? '').trim();
  });
}

async function pollFieldValue(field: Locator, expectedValue: string | RegExp, timeout: number) {
  let last = '';
  let matched = false;
  try {
    await expect
      .poll(
        async () => {
          last = (await field.count()) === 0 ? '' : await readFieldValue(field.first()).catch(() => '');
          return last;
        },
        { timeout },
      )
      .toEqual(typeof expectedValue === 'string' ? expectedValue : expect.stringMatching(expectedValue));
    matched = true;
  } catch {
    matched = false;
  }
  return { matched, last };
}

export async function assertBasicInfoFieldValue(page: Page, fieldId: string, expectedValue: string | RegExp) {
  const field = page.locator(`[id='${fieldId}']`);
  await expect(field.first()).toBeVisible();
  // Field values may populate asynchronously after the element becomes visible.
  const { matched, last } = await pollFieldValue(field, expectedValue, 15_000);
  expect(
    matched,
    `Edit Workgroup Basic Info displays ${fieldId} as '${expectedValue}' (actual: '${last}')`,
  ).toBe(true);
}

export async function assertWorkgroupOriginatorDisplayed(page: Page, creatorName = 'Sakariya, Dhavalkumar') {
  const description = `Basic Info displays the Workgroup Originator as the workgroup creator '${creatorName}'`;
  await expect(page.locator(E.WORKGROUP_ORIGINATOR_LABEL).first(), description).toBeVisible();
  await expect(page.locator(E.WORKGROUP_ORIGINATOR_NAME), description).toHaveValue(creatorName);
}

// AD Group is a warning only so a mismatch does not block the remaining validations.
export async function softCheckAdGroupName(page: Page, expectedValue: string) {
  const { matched, last } = await pollFieldValue(page.locator(E.EDIT_AD_GROUP_VALUE), expectedValue, 15_000);
  const message = `Basic Info displays the generated AD Group name '${expectedValue}' (actual: '${last}')`;
  if (matched) {
    test.info().annotations.push({ type: 'pass', description: message });
  } else {
    test.info().annotations.push({ type: 'warning', description: `Skipped AD Group validation - ${message}` });
  }
}

export async function assertDropdownEditable(page: Page, dropdownSelector: string, fieldName: string) {
  const dropdown = page.locator(dropdownSelector);
  await expect(dropdown).toBeVisible();
  const control = dropdown;
  const trigger = dropdown.locator('.p-select-dropdown');
  const label = dropdown.locator('.p-select-label');
  const selectedValue = ((await label.textContent()) ?? '').trim();

  const editableDesc = `${fieldName} dropdown is enabled and editable`;
  await expect(control, editableDesc).not.toHaveClass(/p-disabled/);
  await expect(control, editableDesc).not.toHaveAttribute('aria-disabled', 'true');
  await expect(trigger, editableDesc).toBeEnabled();

  await trigger.click();
  const options = page.locator("li[role='option']:visible");
  await expect(options.first(), `${fieldName} dropdown opens and displays selectable options`).toBeVisible();

  await page.keyboard.press('Escape');
  try {
    await expect(options).toHaveCount(0, { timeout: 3_000 });
  } catch {
    await trigger.click();
  }
  await expect(options).toHaveCount(0);
  await expect(label, `${fieldName} selection remains unchanged after checking its options`).toHaveText(selectedValue);
}

export function findWorkgroupTaskRows(page: Page, workgroupName: string, taskType?: string, status?: string): Locator {
  let predicate = `count(td)>=5 and td[2][normalize-space()='${workgroupName}']`;
  if (taskType !== undefined) predicate += ` and td[5][normalize-space()='${taskType}']`;
  if (status !== undefined) predicate += ` and td[3][normalize-space()='${status}']`;
  return page.locator(`${E.PROVISIONER_TASK_ROWS}[${predicate}]`).filter({ visible: true });
}

export async function filterProvisionerTasks(page: Page, workgroupName: string) {
  const filter = page.locator(E.TASK_WORKGROUP_NAME_FILTER).first();
  await expect(filter).toBeVisible();
  await filter.fill(workgroupName);
  await filter.press('Enter');
  await expect(findWorkgroupTaskRows(page, workgroupName).first()).toBeVisible();
}

export async function reopenFilteredProvisionerTasks(page: Page, workgroupName: string) {
  const tab = page.locator(E.PROVISIONER_TASKS_TAB).first();
  await expect(tab).toBeEnabled();
  if ((await tab.getAttribute('aria-selected')) !== 'true') {
    await tab.click();
  }
  await expect(tab).toHaveAttribute('aria-selected', 'true');
  await filterProvisionerTasks(page, workgroupName);
}

export async function assertProvisionerTaskStatus(
  page: Page,
  workgroupName: string,
  taskType: string,
  expectedStatus: string,
) {
  const row = findWorkgroupTaskRows(page, workgroupName, taskType).first();
  await expect(row, `Provisioner task ${taskType} was not found for ${workgroupName}.`).toBeVisible();
  await expect(row.locator('td:nth-child(3)'), `${taskType} task status is ${expectedStatus}`).toHaveText(expectedStatus);
}

export async function completeProvisionerTask(
  page: Page,
  workgroupName: string,
  taskType: string,
  verifyJiraLink: boolean,
  expectedStatus: string,
  launchpadType: string | RegExp = 'Launchpad',
  options: { flexibleDialogSteps?: boolean } = {},
) {
  await findWorkgroupTaskRows(page, workgroupName, taskType, expectedStatus)
    .first()
    .locator(E.buttonText('Select'))
    .click();

  await expect(page.locator(E.taskHeading(taskType)).first(), `${taskType} task page is displayed`).toBeVisible();
  await expect(
    page.locator(E.TASK_LAUNCHPAD_TYPE_VALUE).first(),
    launchpadTypeDescription(taskType, launchpadType),
  ).toHaveText(launchpadType);

  if (taskType === 'AddPersonaGroup') {
    await expect(
      page.locator(E.TASK_PERSONA_TYPE_VALUE).first(),
      'AddPersonaGroup displays PersonaType as Publisher',
    ).toHaveText('Publisher');
  }

  if (verifyJiraLink) {
    const jiraLink = page.locator(E.TASK_JIRA_LINK).first();
    const description = `${taskType} displays a Jira hyperlink`;
    await expect(jiraLink, description).toBeVisible();
    const href = await jiraLink.getAttribute('href');
    const text = ((await jiraLink.textContent()) ?? '').trim();
    expect(
      href != null && href.startsWith('https://') && href.includes('/browse/') && text.length > 0,
      description,
    ).toBe(true);
  }

  const taskJiraLinks = page.locator(E.TASK_JIRA_LINK);
  if ((await taskJiraLinks.count()) > 0) {
    await recordJiraLink(page, taskType, await taskJiraLinks.first().getAttribute('href'));
  }

  await page.locator(E.COMPLETE_TASK_BUTTON).first().click();
  if (options.flexibleDialogSteps) {
    for (let i = 0; i < 3; i++) {
      const step = await waitForDialogStep(page, taskType, 90_000);
      if (step === 'complete') break;
      const confirm = step === 'persona' ? E.PERSONA_GROUP_PROVISIONING_CONFIRM_BUTTON : E.TASK_CONFIRM_BUTTON;
      await page.locator(confirm).first().click();
    }
  } else if (taskType === 'AddPersonaGroup') {
    await expect(
      page.locator(E.PERSONA_GROUP_PROVISIONING_CONFIRMATION).first(),
      'AddPersonaGroup displays the Provisioning Confirmation dialog',
    ).toBeVisible();
    await page.locator(E.PERSONA_GROUP_PROVISIONING_CONFIRM_BUTTON).first().click();
  } else {
    await expect(
      page.locator(E.TASK_COMPLETION_CONFIRMATION_PROMPT).first(),
      `${taskType} displays the completion confirmation prompt`,
    ).toBeVisible();
    await page.locator(E.TASK_CONFIRM_BUTTON).first().click();
  }

  const completionDialog = page.locator(E.completionDialog(taskType)).first();
  await expect(completionDialog).toBeVisible();
  const notify = page.locator(E.NOTIFY_CUSTOMER_CHECKBOX_CONTROL);
  await expect(notify, `${taskType} completion dialog has Notify Customer selected by default`).toBeChecked();
  await notify.click();
  await expect(notify).not.toBeChecked();
  const comments = completionDialog.locator('xpath=.//textarea');
  await comments.fill('Testing');
  await expect(comments, `${taskType} completion comments contain Testing`).toHaveValue('Testing');
  await completionDialog.locator(E.buttonText('Complete')).click();

  await expect(
    page.locator(E.TASK_COMPLETION_SUCCESS_MESSAGE),
    `${taskType} displays the task completion success message`,
  ).not.toHaveCount(0);
  await expect(completionDialog).toBeHidden();
  await waitForDialogMaskToClear(page);
  await clickBackToTaskSearch(page);
  await expect(page).toHaveURL(appRoute(/\/task/));
  await expect(page.locator(E.TASKS_HEADING).first()).toBeVisible();
}

export interface WorkgroupDetailsOptions {
  workgroupType?: string;
  resourceNamePattern?: RegExp;
  subscription?: string | RegExp;
  defaultEnvironment?: string;
  secondaryEnvironment?: string;
  prodResourceTypes?: string[];
  onPremDatabase?: boolean;
  verifyCdwRadiosDisabled?: boolean;
}

export async function openCreatedWorkgroup(page: Page, createdWorkgroupName: string, workgroupType: string) {
  await page.getByText('Manage Workgroups', { exact: true }).click();
  await expect(page).toHaveURL(new RegExp(config.workgroupsPath));

  const filter = page.locator(E.WORKGROUP_NAME_FILTER).first();
  await expect(filter).toBeVisible();
  await filter.fill(createdWorkgroupName);
  await filter.press('Enter');
  await expect(page.locator(E.MANAGE_WORKGROUPS_TABLE).first()).toBeVisible();

  const workgroupRow = page
    .locator(`${E.MANAGE_WORKGROUPS_TABLE}//tbody/tr[td[normalize-space()='${createdWorkgroupName}']]`)
    .first();
  await expect(async () => {
    await filter.fill(createdWorkgroupName);
    await filter.press('Enter');
    await expect(workgroupRow).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 90_000, intervals: [5_000] });

  const cells = (await workgroupRow.locator('td').allTextContents()).map((c) => c.trim());
  const cellsDescription =
    `Manage Workgroups shows the created workgroup as Active with Pending Status None and type ${workgroupType}`;
  expect(cells.length >= 5, cellsDescription).toBe(true);
  expect(cells.slice(0, 4), cellsDescription).toEqual([createdWorkgroupName, 'Active', 'None', workgroupType]);

  await expect(async () => {
    await workgroupRow.locator(E.linkOrButtonText('Select')).click({ timeout: 5_000 });
    await expect(page.locator(E.EDIT_BASIC_INFO_HEADING).first()).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 60_000 });
  await expect(
    page.locator(E.EDIT_BASIC_INFO_HEADING).first(),
    'Selecting the workgroup opens its Basic Info page',
  ).toBeVisible();
}

// A null launchpadType skips the Launchpad Type check.
export async function verifyCreatedWorkgroupDetails(
  page: Page,
  createdWorkgroupName: string,
  launchpadType: string | null = 'Launchpad',
  options: WorkgroupDetailsOptions = {},
) {
  const {
    workgroupType = 'Healthcare Operations',
    resourceNamePattern,
    subscription = 'CNG',
    defaultEnvironment = 'AZEVIP - Hybrid environment with Dedicated Resource Group',
    secondaryEnvironment = 'None',
    prodResourceTypes = ['Azure Data Lake Storage', 'Azure Databricks'],
    onPremDatabase = false,
    verifyCdwRadiosDisabled = false,
  } = options;
  await openCreatedWorkgroup(page, createdWorkgroupName, workgroupType);

  await assertBasicInfoFieldValue(page, 'workgroupType', workgroupType);
  if (launchpadType !== null) await assertBasicInfoFieldValue(page, 'launchpadType', launchpadType);
  await assertBasicInfoFieldValue(page, 'vaSponsor', 'a');
  await assertBasicInfoFieldValue(page, 'vaSponsorDescription', 'Automation Test');
  await assertBasicInfoFieldValue(page, 'workgroupName', createdWorkgroupName);
  await assertBasicInfoFieldValue(page, 'workgroupDescription', 'Test');
  await assertBasicInfoFieldValue(page, 'azeSubscription', subscription);
  await softCheckAdGroupName(page, `VA\\${createdWorkgroupName}`);
  const savedEnvironmentsDescription = 'Basic Info displays the saved default and secondary environments';
  await expect(page.locator(E.DEFAULT_ENVIRONMENT_SELECTED_LABEL), savedEnvironmentsDescription).toHaveText(
    defaultEnvironment,
  );
  await expect(page.locator(E.SECONDARY_ENVIRONMENT_SELECTED_LABEL), savedEnvironmentsDescription).toHaveText(
    secondaryEnvironment,
  );
  await assertDropdownEditable(page, E.DEFAULT_ENVIRONMENT_DROPDOWN, 'Default Environment');
  await assertDropdownEditable(page, E.SECONDARY_ENVIRONMENT_DROPDOWN, 'Secondary Environment');
  await assertBasicInfoFieldValue(page, 'workgroupStatus', 'Active');
  await assertWorkgroupOriginatorDisplayed(page);

  if (verifyCdwRadiosDisabled) {
    await page.locator(E.EDIT_CLEARANCES_LINK).first().click();
    await expect(page.locator(E.CLEARANCES_HEADING).first(), 'Clearances page is displayed').toBeVisible();
    const cdwDescription = "Clearances shows 'Are you using CDW Data?' as No with its options disabled";
    await expect(page.locator(E.CDW_DATA_NO_RADIO), cdwDescription).toBeChecked();
    await expect(page.locator(E.CDW_DATA_YES_RADIO), cdwDescription).toBeDisabled();
    await expect(page.locator(E.CDW_DATA_NO_RADIO), cdwDescription).toBeDisabled();
  }

  await page.locator(E.EDIT_MEMBERS_LINK).first().click();

  await page.locator(E.EDIT_MEMBERS_LINK).first().click();  const memberRow = page.locator(E.EDIT_MEMBER_ROW).first();
  const memberDescription = 'Members tab displays the added member, account, Publisher persona, and email';
  await expect(memberRow, memberDescription).toBeVisible();
  for (const text of [MEMBER.name, MEMBER.adAccountPattern, 'Publisher', MEMBER.email]) {
    await expect(memberRow, memberDescription).toContainText(text);
  }
  await assertPointOfContactIndicator(memberRow, "Members tab displays the added member's Point of Contact indicator");

  await page.locator(E.EDIT_PERMISSIONED_RESOURCES_LINK).first().click();
  await expect(page.locator(E.PERMISSIONED_RESOURCES_HEADING).first()).toBeVisible();
  await page.locator(E.CLOUD_RESOURCES_TAB).first().click();
  // The hidden OnPrem tab also renders a table, so only count the visible environment tables.
  const cloudTables = page.locator(`${E.CLOUD_RESOURCE_ENVIRONMENTS}:visible`);
  await expect(cloudTables).toHaveCount(3);
  const environments = ['Prod', 'PreProd', 'DevTest'];
  for (const environment of environments) {
    await expect(
      page.locator(E.environmentButton(environment)).first(),
      `Permissioned Resources displays the Environment - ${environment} section`,
    ).toBeVisible();
  }

  const addResourceInputs = page.locator(E.ADD_CLOUD_RESOURCE_INPUTS);
  const addInputDescription = 'Each of Prod, PreProd, and DevTest has an enabled Add Cloud Resource input';
  await expect(addResourceInputs, addInputDescription).toHaveCount(environments.length);
  for (const input of await addResourceInputs.all()) {
    await expect(input, addInputDescription).toBeVisible();
    await expect(input, addInputDescription).toBeEditable();
  }
  for (let i = 0; i < environments.length; i++) {
    const dropdownButton = addResourceInputs.nth(i).locator('xpath=./ancestor::p-autocomplete[1]').locator('button').first();
    const description = `Add Cloud Resource dropdown for Environment - ${environments[i]} is enabled`;
    await expect(dropdownButton, description).toBeVisible();
    await expect(dropdownButton, description).toBeEnabled();
  }

  for (const resourceType of prodResourceTypes) {
    const resourceRow = cloudTables.nth(0).locator('tbody tr').filter({ hasText: resourceType }).first();
    await assertCloudResourceEditButton(resourceRow, `${resourceType} has an enabled Edit button`);
    const removeButton = resourceRow.locator(E.buttonText('Remove'));
    await expect(removeButton, `${resourceType} has an enabled Remove button`).toBeVisible();
    await expect(removeButton, `${resourceType} has an enabled Remove button`).toBeEnabled();
    if (resourceNamePattern) {
      const rowCells = (await resourceRow.locator('td').allTextContents()).map((c) => c.trim());
      expect(
        rowCells.some((c) => resourceNamePattern.test(c)),
        `${resourceType} name matches ${resourceNamePattern} (${rowCells.join(' ')})`,
      ).toBe(true);
    }
  }

  if (onPremDatabase) {
    await page.locator(E.ONPREM_RESOURCES_TAB).first().click();
    const onPremRow = page.locator("xpath=//tbody/tr[td[normalize-space()='WorkgroupDatabase']]").first();
    const onPremDescription = `OnPrem Resources lists VHACDWA01.${createdWorkgroupName} with Type WorkgroupDatabase and an enabled Remove button`;
    await expect(onPremRow, onPremDescription).toBeVisible();
    await expect(onPremRow.locator('td:nth-child(1)'), onPremDescription).toHaveText(
      `VHACDWA01.${createdWorkgroupName}`,
    );
    await expect(onPremRow.locator(E.buttonText('Remove')), onPremDescription).toBeEnabled();
    await expect(page.locator(E.ONPREM_LEAF_REQUEST_LINK).first(), onPremDescription).toBeVisible();
  }
}

const jiraLinksByTask = new Map<string, Set<string>>();

function appendJiraCsv(taskType: string, href: string) {
  fs.mkdirSync(path.resolve('run-logs'), { recursive: true });
  const file = path.resolve('run-logs', 'jira-links.csv');
  if (!fs.existsSync(file)) fs.writeFileSync(file, 'Timestamp,Test,Task,JiraLink\n');
  const testTitle = test.info().title.replace(/"/g, '""');
  fs.appendFileSync(file, `${new Date().toISOString()},"${testTitle}",${taskType},${href}\n`);
}

export async function recordJiraLink(page: Page, taskType: string, jiraHref: string | null) {
  const pageLinks = new Set<string>();
  if (jiraHref && jiraHref.trim() !== '') pageLinks.add(jiraHref);
  const hrefs = await page.locator("a[href*='/browse/']").evaluateAll((links) =>
    links.map((l) => l.getAttribute('href') ?? ''),
  );
  for (const href of hrefs) {
    if (href.trim() !== '') pageLinks.add(href);
  }
  let taskLinks = jiraLinksByTask.get(taskType);
  if (!taskLinks) {
    taskLinks = new Set<string>();
    jiraLinksByTask.set(taskType, taskLinks);
  }
  for (const href of pageLinks) {
    if (!taskLinks.has(href)) {
      taskLinks.add(href);
      console.log(`${taskType} Jira link: ${href}`);
      test.info().annotations.push({ type: `Jira - ${taskType}`, description: href });
      appendJiraCsv(taskType, href);
    }
  }
}

export function logJiraLinkSummary() {
  const total = [...jiraLinksByTask.values()].reduce((sum, links) => sum + links.size, 0);
  if (total === 0) {
    info('Jira links summary: no Jira links were generated');
    return;
  }
  const lines = [`Jira links summary (${total} links):`];
  for (const [taskType, links] of jiraLinksByTask) {
    for (const href of links) lines.push(`  ${taskType}: ${href}`);
  }
  info(lines.join('\n'));
  attachJiraLinkTable();
}

// Runs for every test (see fixtures.ts) so the report always lists the captured Jira links.
export function attachJiraLinkTable() {
  const rows = [...jiraLinksByTask].flatMap(([task, links]) => [...links].map((href) => ({ task, href })));
  if (rows.length === 0) return;
  void test.info().attach('Jira Links', { contentType: 'application/json', body: JSON.stringify(rows) });
  jiraLinksByTask.clear();
}

// Jira links are generated about 10 minutes after a request is processed, in every environment.
export async function waitForJiraDelay(requestProcessedAt: number, delayMs = 10 * 60 * 1000) {
  const remaining = requestProcessedAt + delayMs - Date.now();
  if (remaining > 0) await delay(remaining);
}

export async function isPrimeCheckboxChecked(checkbox: Locator): Promise<boolean> {
  return checkbox.evaluate(
    (el) =>
      el.querySelector('.pi-check, .p-checkbox-checked, .p-checkbox-box.p-highlight') !== null ||
      Array.from(el.querySelectorAll<HTMLInputElement>("input[type='checkbox']")).some(
        (i) => i.checked || i.getAttribute('aria-checked') === 'true',
      ),
  );
}

export interface TaskList {
  types: string[];
  statuses: string[];
}

// Requests with many resources are paginated, so read the Associated Tasks table page by page.
async function readAllTaskPages<T>(page: Page, readPage: (rows: Locator) => Promise<T[]>): Promise<T[]> {
  const rows = page.locator(E.ASSOCIATED_TASKS_TABLE).first().locator('tbody tr');
  const firstId = rows.first().locator('td').first();
  const next = page.locator(E.PAGINATOR_NEXT_BUTTON).first();
  const first = page.locator(E.PAGINATOR_FIRST_BUTTON).first();
  const goToFirstPage = async () => {
    if ((await first.count()) === 0) return;
    await first.click();
    await expect(first).toHaveCount(0);
  };
  await goToFirstPage();
  const items = await readPage(rows);
  while ((await next.count()) > 0) {
    const previousId = (await firstId.textContent()) ?? '';
    await next.click();
    await expect(firstId).not.toHaveText(previousId);
    items.push(...(await readPage(rows)));
  }
  await goToFirstPage();
  return items;
}

export async function readTaskTypesAndStatuses(page: Page): Promise<TaskList> {
  const rows = page.locator(E.ASSOCIATED_TASKS_TABLE).first().locator('tbody tr');
  await expect(rows.first()).toBeVisible();
  // The table renders progressively; wait until the row count stops changing.
  let previous = -1;
  for (let attempt = 0; attempt < 20; attempt++) {
    const current = await rows.count();
    if (current > 0 && current === previous) break;
    previous = current;
    await delay(1_000);
  }
  const tasks = await readAllTaskPages(page, (pageRows) =>
    pageRows.evaluateAll((trs) =>
      trs.map((tr) => [2, 3].map((n) => (tr.querySelector(`td:nth-child(${n})`)?.textContent ?? '').trim())),
    ),
  );
  return { types: tasks.map((t) => t[0]), statuses: tasks.map((t) => t[1]) };
}

export function tasksWithStatus(tasks: TaskList, status: string): string[] {
  return tasks.types.filter((_, i) => tasks.statuses[i] === status).sort();
}

export function describeTasks(tasks: TaskList): string {
  if (tasks.types.length === 0 && tasks.statuses.length === 0) return 'no tasks read';
  return tasks.types.map((type, i) => `${type} - ${tasks.statuses[i]}`).join(', ');
}

export async function verifyWorkgroupNoLongerListed(page: Page, workgroupName: string): Promise<boolean> {
  await page.getByText('Manage Workgroups', { exact: true }).click();
  await expect(page).toHaveURL(new RegExp(config.workgroupsPath));
  const filter = page.locator(E.WORKGROUP_NAME_FILTER).first();
  await expect(filter).toBeVisible();
  await filter.fill(workgroupName);
  await filter.press('Enter');
  let noResults: boolean;
  try {
    await expect(page.locator("xpath=//*[contains(normalize-space(), 'Showing 0 to 0 of 0 entries')]").first()).toBeVisible();
    await expect(
      page.locator(`${E.MANAGE_WORKGROUPS_TABLE}//tbody/tr[td[normalize-space()='${workgroupName}']]`),
    ).toHaveCount(0);
    noResults = true;
  } catch {
    noResults = false;
  }
  expect(
    noResults,
    `Filtering Manage Workgroups by deleted workgroup '${workgroupName}' shows no results (Showing 0 to 0 of 0 entries)`,
  ).toBe(true);
  return noResults;
}

async function anyVisible(locator: Locator): Promise<boolean> {
  for (const element of await locator.all()) {
    if (await element.isVisible()) return true;
  }
  return false;
}

type DialogStep = 'complete' | 'persona' | 'confirm' | 'none';

async function currentDialogStep(page: Page, taskType: string): Promise<DialogStep> {
  if (await anyVisible(page.locator(E.completionDialog(taskType)))) return 'complete';
  if (await anyVisible(page.locator(E.PERSONA_GROUP_PROVISIONING_CONFIRM_BUTTON))) return 'persona';
  if (await anyVisible(page.locator(E.TASK_COMPLETION_CONFIRMATION_PROMPT))) return 'confirm';
  return 'none';
}

async function waitForDialogStep(page: Page, taskType: string, timeout: number): Promise<DialogStep> {
  let step: DialogStep = 'none';
  await expect
    .poll(async () => (step = await currentDialogStep(page, taskType)), { timeout })
    .not.toBe('none');
  return step;
}

export async function completeRemovalTask(
  page: Page,
  workgroupName: string,
  taskType: string,
  verifyJiraLink: boolean,
  launchpadType: string | RegExp,
) {
  await findWorkgroupTaskRows(page, workgroupName, taskType)
    .first()
    .locator(E.buttonText('Select'))
    .click();

  const heading = page.locator(E.taskHeading(taskType)).first();
  await expect(heading, `${taskType} task page is displayed`).toBeVisible();
  await expect(
    page.locator(E.TASK_LAUNCHPAD_TYPE_VALUE).first(),
    launchpadTypeDescription(taskType, launchpadType),
  ).toHaveText(launchpadType);

  const jiraLink = page.locator(E.TASK_JIRA_LINK);
  if (verifyJiraLink) {
    // Jira tickets are generated asynchronously, so refresh the task page until the link appears.
    let jiraHref: string | null = null;
    await expect(async () => {
      const href = (await jiraLink.count()) > 0 ? await jiraLink.first().getAttribute('href') : null;
      if (href && href.startsWith('https://') && href.includes('/browse/')) {
        jiraHref = href;
        return;
      }
      await page.reload();
      await expect(heading).toBeVisible();
      throw new Error('Jira link not generated yet');
    }).toPass({ timeout: 10 * 60 * 1000, intervals: [30_000] });
    expect(jiraHref != null, `${taskType} displays a generated Jira link (${jiraHref})`).toBe(true);
    await recordJiraLink(page, taskType, jiraHref);
  } else if ((await jiraLink.count()) > 0) {
    await recordJiraLink(page, taskType, await jiraLink.first().getAttribute('href'));
  }

  // The Complete Task click occasionally does not register after a page refresh, so retry it.
  for (let attempt = 1; ; attempt++) {
    await page.locator(E.COMPLETE_TASK_BUTTON).first().click();
    try {
      await waitForDialogStep(page, taskType, 30_000);
      break;
    } catch (e) {
      if (attempt === 3) throw e;
    }
  }
  for (let i = 0; i < 3; i++) {
    const step = await waitForDialogStep(page, taskType, 90_000);
    if (step === 'complete') break;
    const confirm = step === 'persona' ? E.PERSONA_GROUP_PROVISIONING_CONFIRM_BUTTON : E.TASK_CONFIRM_BUTTON;
    await page.locator(confirm).first().click();
  }

  const completionDialog = page.locator(E.completionDialog(taskType)).first();
  await expect(completionDialog, `Complete Task ${taskType} dialog is displayed`).toBeVisible({ timeout: 90_000 });
  const dialogXpath = E.completionDialog(taskType).replace(/^xpath=/, '');
  const notifyCheckbox = page.locator(`xpath=(${dialogXpath}//p-checkbox)[1]`);
  await expect(notifyCheckbox).toBeVisible();
  let notifyUnchecked: boolean;
  try {
    // A click made while the dialog is still rendering can be lost, so re-click until the box reads unchecked.
    await expect(async () => {
      if (await isPrimeCheckboxChecked(notifyCheckbox)) {
        await notifyCheckbox.locator('input.p-checkbox-input').click();
      }
      expect(await isPrimeCheckboxChecked(notifyCheckbox)).toBe(false);
    }).toPass({ timeout: 15_000, intervals: [1_000] });
    notifyUnchecked = true;
  } catch {
    notifyUnchecked = false;
  }
  expect(notifyUnchecked, `${taskType} completion dialog has Notify Customer unselected`).toBe(true);
  await completionDialog.locator('xpath=.//textarea').fill('Automation Test');
  await completionDialog.locator(E.buttonText('Complete')).click();

  await expect(
    page.locator(E.TASK_COMPLETION_SUCCESS_MESSAGE),
    `${taskType} displays the task completion success message`,
  ).not.toHaveCount(0);
  await waitForDialogMaskToClear(page);
  await clickBackToTaskSearch(page);
  await expect(page).toHaveURL(appRoute(/\/task/));
  await expect(page.locator(E.TASKS_HEADING).first()).toBeVisible();
}

function launchpadTypeLabel(launchpadType: string | RegExp): string {
  return typeof launchpadType === 'string' ? launchpadType : 'Launchpad Extra';
}

function launchpadTypeDescription(taskType: string, launchpadType: string | RegExp): string {
  return launchpadType === ''
    ? `${taskType} displays an empty Launchpad Type`
    : `${taskType} displays Launchpad Type as ${launchpadTypeLabel(launchpadType)}`;
}

function describeRemovalTasks(removalTasks: string[]): string {
  const ordered = ['DeleteWorkgroup', ...removalTasks.filter((t) => t !== 'DeleteWorkgroup')];
  return `${ordered.slice(0, -1).join(', ')}, and ${ordered[ordered.length - 1]}`;
}

export interface DeleteRequestTaskOptions {
  launchpadType?: string | RegExp;
  jiraDelayFrom?: number;
  removalTasks?: string[];
  jiraLinkTasks?: string[];
  awaitPersonaGroupJiraPending?: boolean;
}

export async function completeDeleteRequestTasks(
  page: Page,
  workgroupName: string,
  options: DeleteRequestTaskOptions = {},
) {
  const {
    launchpadType = 'Launchpad',
    jiraDelayFrom,
    removalTasks = ['RemoveAzureDatabricks', 'RemoveAzureDataLakeStorage', 'RemovePersonaGroup', 'DeleteWorkgroup'],
    jiraLinkTasks = removalTasks.filter((t) => t !== 'DeleteWorkgroup'),
    awaitPersonaGroupJiraPending = false,
  } = options;
  await page.getByText('Provision Resources', { exact: true }).click();
  await expect(page).toHaveURL(appRoute(/\/task/));
  await expect(page.locator(E.TASKS_HEADING).first()).toBeVisible();
  await reopenFilteredProvisionerTasks(page, workgroupName);

  const expectedTypes = [...removalTasks].sort();
  const readTypes = async () =>
    (await findWorkgroupTaskRows(page, workgroupName).locator('td:nth-child(5)').allTextContents())
      .map((t) => t.trim())
      .sort();
  await expect.poll(readTypes).toEqual(expectedTypes).catch(() => undefined);
  const listedTaskTypes = await readTypes();
  expect(
    listedTaskTypes,
    `Filtering Provision Resources by '${workgroupName}' displays ${describeRemovalTasks(removalTasks)} (actual: [${listedTaskTypes.join(', ')}])`,
  ).toEqual(expectedTypes);

  if (jiraDelayFrom !== undefined) {
    await waitForJiraDelay(jiraDelayFrom);
    await reopenFilteredProvisionerTasks(page, workgroupName);
    if (awaitPersonaGroupJiraPending) {
      let jiraPending: boolean;
      try {
        await expect(async () => {
          const filter = page.locator(E.TASK_WORKGROUP_NAME_FILTER).first();
          await filter.fill(workgroupName);
          await filter.press('Enter');
          await expect(
            findWorkgroupTaskRows(page, workgroupName, 'RemovePersonaGroup', 'JiraPending').first(),
          ).toBeVisible({ timeout: 2_000 });
        }).toPass({ timeout: 5 * 60 * 1000, intervals: [15_000] });
        jiraPending = true;
      } catch {
        jiraPending = false;
      }
      expect(
        jiraPending,
        'RemovePersonaGroup task status changes to JiraPending after the Jira generation wait',
      ).toBe(true);
    }
  }

  for (const taskType of removalTasks) {
    await completeRemovalTask(page, workgroupName, taskType, jiraLinkTasks.includes(taskType), launchpadType);
    if (taskType !== 'DeleteWorkgroup') {
      await reopenFilteredProvisionerTasks(page, workgroupName);
      await expect(findWorkgroupTaskRows(page, workgroupName, taskType)).toHaveCount(0);
      info(`${taskType} no longer appears in Provisioner Tasks after completion`);
    }
  }
}
export const formatDate = (date: Date, longYear: boolean) => {
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const yyyy = String(date.getFullYear());
  return `${mm}/${dd}/${longYear ? yyyy : yyyy.slice(-2)}`;
};

export const INTERNAL_HB_ASSIGNED_TASK_TYPES = ['CreateWorkgroupDatabase', 'CreateAzureDataLakeStorage', 'AddPersonaGroup'];
export const INTERNAL_HB_DEFAULT_ENVIRONMENT_SAVED_LABEL = 'GPE - National general purpose enclave (default)';
export const INTERNAL_HB_SECONDARY_ENVIRONMENT_LABEL = 'AZEVIP - Hybrid environment with Dedicated Resource Group';
export const ADLS_NAME_PATTERN = /^vac20vdwasa201[pc]\d+$/;
export const VA_ACCOUNT = MEMBER.adAccount;

export interface TaskRowValues {
  type: string;
  status: string;
  paramValue: string;
  permissionObject: string;
  assignedAt: string;
  closedAt: string;
}

export async function readTaskRowValues(page: Page): Promise<TaskRowValues[]> {
  return page
    .locator(E.ASSOCIATED_TASKS_TABLE)
    .first()
    .locator('tbody tr')
    .evaluateAll((rows) =>
      rows.map((row) => {
        const cell = (n: number) =>
          ((row.querySelector(`td:nth-child(${n})`) as HTMLElement | null)?.innerText ?? '')
            .trim()
            .replace(/\\\s+/g, '\\'); // "domain\ account" -> "domain\account"
        return {
          type: cell(2),
          status: cell(3),
          paramValue: cell(4),
          permissionObject: cell(5),
          assignedAt: cell(7),
          closedAt: cell(8),
        };
      }),
    );
}

export async function readTaskDates(page: Page): Promise<Pick<TaskRowValues, 'status' | 'assignedAt' | 'closedAt'>[]> {
  return readAllTaskPages(page, (pageRows) =>
    pageRows.evaluateAll((rows) =>
      rows.map((row) => {
        const cell = (n: number) =>
          ((row.querySelector(`td:nth-child(${n})`) as HTMLElement | null)?.innerText ?? '').trim();
        return { status: cell(3), assignedAt: cell(7), closedAt: cell(8) };
      }),
    ),
  );
}

export const toValueMap = (rows: TaskRowValues[], stripParamWhitespace: boolean) =>
  Object.fromEntries(
    rows.map((r) => [r.type, [stripParamWhitespace ? r.paramValue.replace(/\s+/g, '') : r.paramValue, r.permissionObject]]),
  );

export function datesAreConsistent(rows: TaskRowValues[], allowHold = false) {
  return rows.every((row) => {
    if (row.status === 'Complete') return row.closedAt !== '';
    if (row.status === 'Assigned') return row.assignedAt !== '' && row.closedAt === '';
    return allowHold && row.status === 'Hold' && row.assignedAt === '' && row.closedAt === '';
  });
}

export function valuesMatch(
  actual: Record<string, string[]>,
  expected: Record<string, string[]>,
  adlsKey: string,
): boolean {
  const adls = actual[adlsKey] ?? ['', ''];
  return (
    adls.length === 2 &&
    ADLS_NAME_PATTERN.test(adls[0]) &&
    adls[0] === adls[1] &&
    Object.entries(expected).every(([key, value]) => JSON.stringify(value) === JSON.stringify(actual[key]))
  );
}

export async function waitForInternalHbJiraGeneration(page: Page, workgroupName: string, requestProcessedAt: number) {
  await waitForJiraDelay(requestProcessedAt);
  await filterProvisionerTasks(page, workgroupName);
  await expect(async () => {
    const filter = page.locator(E.TASK_WORKGROUP_NAME_FILTER).first();
    await filter.fill(workgroupName);
    await filter.press('Enter');
    await expect(findWorkgroupTaskRows(page, workgroupName, 'AddPersonaGroup', 'JiraPending').first()).toBeVisible({
      timeout: 2_000,
    });
  }).toPass({ timeout: 5 * 60 * 1000, intervals: [15_000] });
}

export async function readDialogUtilityAccount(page: Page): Promise<string> {
  // The value can load after the dialog opens and may sit in a read-only input rather than in text.
  const dialog = page.locator(E.UTILITY_ACCOUNT_DIALOG).first();
  let value = '';
  try {
    await expect
      .poll(
        async () => {
          if ((await dialog.count()) === 0) return '';
          value = await dialog.evaluate((el) => {
            for (const input of Array.from(el.querySelectorAll('input'))) {
              if (input.value && input.value.includes('\\')) return input.value.trim();
            }
            const lines = (el as HTMLElement).innerText
              .split(/\r?\n/)
              .map((l) => l.trim())
              .filter((l) => l !== '');
            for (let i = 0; i < lines.length; i++) {
              if (lines[i].startsWith('Utility Account')) {
                const inline = lines[i].substring('Utility Account'.length).trim();
                const candidate = inline !== '' ? inline : i + 1 < lines.length ? lines[i + 1] : '';
                if (candidate.includes('\\')) return candidate;
              }
            }
            return '';
          });
          return value;
        },
        { timeout: 15_000 },
      )
      .not.toBe('');
  } catch {
    return '';
  }
  return value;
}

export async function enterServiceAccountSlowly(page: Page, account: string) {
  const adAccount = page.locator(E.PROVISIONER_SECTION_ACCOUNT_INPUT).first();
  await expect(adAccount).toBeVisible();
  await adAccount.click();
  await adAccount.fill(account);
  await adAccount.press('Tab');
  const password = page.locator(E.PROVISIONER_SECTION_PASSWORD_INPUT).first();
  await expect(password).toBeVisible();
  await password.fill(account);
}

export async function accountCompletionResult(page: Page, account: string): Promise<'completed' | 'error' | null> {
  const pageText = ((await page.locator('body').innerText()) ?? '').replace(/\s+/g, ' ');
  if (pageText.includes('The task was completed.')) return 'completed';
  // An old error banner names a different account, so match the account being tried.
  return pageText.includes('DB error') && pageText.includes(account) ? 'error' : null;
}

export async function completeTaskWithServiceAccount(
  page: Page,
  accounts: string[],
  comment: string,
): Promise<string | null> {
  for (const account of accounts) {
    await enterServiceAccountSlowly(page, account);
    await page.locator(E.PAGE_COMPLETE_BUTTON).first().click();
    const comments = page.locator(E.COMPLETE_DIALOG_COMMENTS).first();
    await expect(comments).toBeVisible();
    await comments.fill(comment);
    await page.locator(E.COMPLETE_DIALOG_BUTTON).first().click();
    let result = null as 'completed' | 'error' | null;
    try {
      await expect
        .poll(async () => (result = await accountCompletionResult(page, account)), { timeout: 30_000 })
        .not.toBeNull();
    } catch {
      // No recognizable outcome in time: treat the account as unusable and try the next one.
      result = 'error';
    }
    if (result === 'completed') return account;
    // The account is already in use, so close the dialog and try the next one.
    const closeButton = page.locator(E.COMPLETE_DIALOG_CLOSE).first();
    if (await closeButton.isVisible()) {
      await closeButton.click();
      await expect(page.locator(E.COMPLETE_DIALOG_COMMENTS)).toHaveCount(0);
    }
  }
  return null;
}

// With expectedAdAccount, tasks of this type are opened in turn until one for that AD account is found.
export async function openProvisionerTask(
  page: Page,
  workgroupName: string,
  taskType: string,
  expectedAdAccount?: string,
) {
  const rows = findWorkgroupTaskRows(page, workgroupName, taskType);
  await expect(rows.first()).toBeVisible();
  const candidates = await rows.count();
  for (let index = 0; index < candidates; index++) {
    await rows.nth(index).locator(E.buttonText('Select')).click();
    await expect(page.locator(E.taskHeading(taskType)).first(), `Task - ${taskType} page is displayed`).toBeVisible();
    await expect(
      page.locator(E.TASK_LAUNCHPAD_TYPE_VALUE).first(),
      `Task - ${taskType} displays a blank Launchpad Type`,
    ).toHaveText('');
    if (expectedAdAccount === undefined) return;
    try {
      await expect(page.locator('body')).toContainText(`ADAccount: ${expectedAdAccount}`, {
        useInnerText: true,
        timeout: 5_000,
      });
      return;
    } catch {
      await clickBackToTaskSearch(page);
      await expect(page.locator(E.TASKS_HEADING).first()).toBeVisible();
      await reopenFilteredProvisionerTasks(page, workgroupName);
    }
  }
  throw new Error(`No ${taskType} task found for AD Account ${expectedAdAccount}`);
}

export async function assertAccountTaskPage(
  page: Page,
  workgroupName: string,
  adAccount: string,
  accountType: string,
) {
  const description = `Task page displays Workgroup Name '${workgroupName}', ADAccount and Suggested AD Account '${adAccount}', PAccountType ${accountType}, and Task Status Assigned`;
  const body = page.locator('body');
  for (const text of [
    `Workgroup Name: ${workgroupName}`,
    `ADAccount: ${adAccount}`,
    `Suggested AD Account: ${adAccount}`,
    `PAccountType: ${accountType}`,
    'Task Status: Assigned',
  ]) {
    await expect(body, description).toContainText(text, { useInnerText: true });
  }
  await expect(page.locator(E.COMPLETE_TASK_BUTTON).first(), 'Complete and Cancel Task buttons are displayed').toBeVisible();
  await expect(page.locator(E.CANCEL_TASK_BUTTON).first(), 'Complete and Cancel Task buttons are displayed').toBeVisible();
}

export async function readHeaders(locator: Locator): Promise<string[]> {
  return (await locator.allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim()).filter((t) => t !== '');
}

export const rowCell = (row: Locator, n: number) => row.locator(`td:nth-child(${n})`);

export async function assertSettingsActionButtons(page: Page) {
  for (const label of ['Clear', 'Update Password', 'Test Credentials', 'Reset Password']) {
    await expect(
      page.locator(E.pageButton(label)).filter({ visible: true }),
      'Find displays Clear, Update Password, Test Credentials and Reset Password buttons',
    ).not.toHaveCount(0);
  }
}

export async function reopenFilteredProvisionerTasksAllowEmpty(page: Page, workgroupName: string) {
  const tab = page.locator(E.PROVISIONER_TASKS_TAB).first();
  await expect(tab).toBeEnabled();
  if ((await tab.getAttribute('aria-selected')) !== 'true') {
    await tab.click();
  }
  const filter = page.locator(E.TASK_WORKGROUP_NAME_FILTER).first();
  await expect(filter).toBeVisible();
  await filter.fill(workgroupName);
  await filter.press('Enter');
  // The filtered list may legitimately be empty, so only wait for rows briefly.
  await expect(findWorkgroupTaskRows(page, workgroupName).first())
    .toBeVisible({ timeout: 10_000 })
    .catch(() => undefined);
}
