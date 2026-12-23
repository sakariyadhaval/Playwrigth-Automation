import * as fs from 'fs';
import * as path from 'path';
import { Locator, Page } from '@playwright/test';
import { test, expect } from '../support/fixtures';
import { appRoute, config, environmentName } from '../support/config';
import * as E from '../support/elements';
import { autocompleteOf, checkboxWrapper, columnCell, populatedRows } from '../support/locators';
import { findAccountOptionIndex } from '../support/flows/account-search.flow';
import { addResource, editAndVerifyAllProdResources, expandAndReadParameters, fillResourceDialog } from '../support/flows/cloud-resources.flow';
import { waitForJiraGeneration } from '../support/flows/jira.flow';
import {
  assertClearanceDatasetEnabledAndSelected,
  assertDisabledDropdown,
  assertEditFieldValue,
  assertFieldDisplayed,
  assertLaunchpadTypeDisplayed,
  assertPointOfContactIndicator,
  assertReviewFieldValue,
  assertValidationMessageDisplayed,
  assertWorkgroupTypeOptionDisplayed,
  clickResiliently,
  completeRemovalTask,
  delay,
  describeTasks,
  filterProvisionerTasks,
  findWorkgroupTaskRows,
  formatDate,
  info,
  logJiraLinkSummary,
  nextWorkgroupSequence,
  readTaskTypesAndStatuses,
  reopenFilteredProvisionerTasksAllowEmpty,
  TaskList,
  tasksWithStatus,
  verifyCreatedWorkgroupDetails,
  verifyWorkgroupNoLongerListed,
  waitForJiraDelay,
  clickProcessRequest,
  selectSubscriptionOption,
  readTaskDates,
  assertCloudResourceEditButtonHidden,
} from '../support/helpers';

const EXPECTED_COMPLETE_TASK_TYPES = ['CreateWorkgroup', 'AddWorkgroupMember', 'AddPersonaMembership', 'AddWorkgroupClearance'];
const LAUNCHPAD_EXTRA = /^\s*Launchpad\s*Extra\s*$/;
const LAUNCHPAD_EXTRA_LABEL = 'Launchpad Extra';
// Prod resources added through the dedicated AzureDataLakeStorage checkbox flow (instances 1 is the default ADLS and Databricks).
const DEDICATED_DATA_FACTORY_2 = 'vac20cngadf202cTBD';
const DEDICATED_DATA_LAKE_2 = 'vac20cngasa202cTBD';
const DEDICATED_DATA_FACTORY_3 = 'vac20cngadf203cTBD';
const DEDICATED_DATA_LAKE_3 = 'vac20cngasa203cTBD';
const DATABRICKS_3 = 'vac20cngbrk203cTBD';
const DATABRICKS_4 = 'vac20cngbrk204cTBD';
const DEDICATED_DATA_LAKE_4 = 'vac20cngasa204cTBD';
const AUTO_COMPLETE_REMOVAL_TASKS = ['RemoveWorkgroupClearance', 'RemoveWorkgroupMember', 'RemovePersonaMembership'];
// Removal order: dependent resources first, then the shared Data Lake Storage, then the persona group and the workgroup.
const removalRank = (task: string) => {
  if (task === 'DeleteWorkgroup') return 3;
  if (task === 'RemovePersonaGroup') return 2;
  return task === 'RemoveAzureDataLakeStorage' ? 1 : 0;
};
// Data Lake Storage is provisioned before the resources that depend on it.
const creationRank = (task: string) =>
  task === 'AddPersonaGroup' ? 2 : task === 'CreateAzureDataLakeStorage' ? 0 : 1;

const prodRowOf = (page: Page, type: string, name: string) =>
  page.locator(E.CLOUD_RESOURCE_ENVIRONMENTS).nth(0).locator('tbody tr').filter({ hasText: type }).filter({ hasText: name });

async function openProdResourceDialog(page: Page, resourceType: string) {
  const option = page.locator(E.resourceTypeOption(resourceType));
  await page.locator(E.ADD_CLOUD_RESOURCE_INPUTS).first().locator('xpath=./ancestor::p-autocomplete//button').first().click();
  await option.click();
  await expect(page.locator(E.MEMBER_DIALOG_TITLE), `'${resourceType} - Prod' dialog is displayed`).toHaveText(
    `${resourceType} - Prod`,
  );
}

async function tickDedicatedDataLake(page: Page, instance: number) {
  const form = page.locator(E.AZURE_RESOURCE_FORM);
  const checkbox = form.getByRole('checkbox', { name: 'Create a dedicated AzureDataLakeStorage' });
  const dataLakeSelect = page.locator(E.AZURE_RESOURCE_DATA_LAKE_SELECT);
  const defaultDescription =
    "The 'Create a dedicated AzureDataLakeStorage' checkbox is displayed unticked and the AzureDataLakeStorage dropdown is enabled by default";
  await expect(checkbox, defaultDescription).toBeVisible();
  await expect(checkbox, defaultDescription).not.toBeChecked();
  await expect(dataLakeSelect, defaultDescription).toBeEnabled();

  const dedicatedDescription = `Ticking 'Create a dedicated AzureDataLakeStorage' checks the box, disables the AzureDataLakeStorage dropdown and shows the hint for a new AzureDataLakeStorage (instance ${instance})`;
  await page.locator(E.DEDICATED_DATA_LAKE_LABEL).first().click();
  await expect(checkbox, dedicatedDescription).toBeChecked();
  await expect(dataLakeSelect, dedicatedDescription).toBeDisabled();
  await expect(form, dedicatedDescription).toContainText(
    new RegExp(`A new AzureDataLakeStorage \\(instance ${instance}\\) will be created`),
  );
}

async function selectInstanceAndSave(page: Page, instance: number, closeDescription: string) {
  await page.locator(E.AZURE_RESOURCE_INSTANCE_SELECT).selectOption({ label: String(instance) });
  await page.locator(E.DIALOG_SAVE_BUTTON).first().click();
  await expect(page.locator(E.AZURE_RESOURCE_FORM), closeDescription).toBeHidden();
}

// Adds the dedicated Data Lake Storage, Data Factory and Databricks resources from the new checkbox feature.
async function addDedicatedDataLakeResources(page: Page) {
  const form = page.locator(E.AZURE_RESOURCE_FORM);

  await openProdResourceDialog(page, 'Azure Data Factory');
  await expect(form.getByText('Create a dedicated AzureDataLakeStorage'), 'Azure Data Factory dialog offers the dedicated AzureDataLakeStorage checkbox').toBeVisible();
  await tickDedicatedDataLake(page, 2);
  await page.locator(E.DIALOG_SAVE_BUTTON).first().click();
  const mismatchDescription =
    'Saving with Instance 1 shows the Data Factory and Storage Account instance number mismatch error';
  await expect(page.locator(E.RESOURCE_DIALOG).first(), mismatchDescription).toContainText(
    /Instance number 1 of AzureDataFactory \(vac20cngadf201cTBD\) does not match with Target Resource AzureDataLakeStorage \(vac20cngasa202cTBD\) instance number 2\. Datafactory instance must have matching Storage Account instance/,
  );
  await selectInstanceAndSave(page, 2, 'Azure Data Factory - Prod dialog closes after saving with Instance 2');
  const firstFactoryDescription = `Prod lists Azure Data Factory '${DEDICATED_DATA_FACTORY_2}' with dependency '${DEDICATED_DATA_LAKE_2} (AzureDataLakeStorage)' and the new Data Lake Storage '${DEDICATED_DATA_LAKE_2}'`;
  const firstFactoryRow = prodRowOf(page, 'Azure Data Factory', DEDICATED_DATA_FACTORY_2);
  await expect(firstFactoryRow, firstFactoryDescription).toHaveCount(1);
  await expect(firstFactoryRow, firstFactoryDescription).toContainText(
    new RegExp(`${DEDICATED_DATA_LAKE_2}\\s*\\(\\s*AzureDataLakeStorage\\s*\\)`),
  );
  await expect(prodRowOf(page, 'Azure Data Lake Storage', DEDICATED_DATA_LAKE_2), firstFactoryDescription).toHaveCount(1);

  await openProdResourceDialog(page, 'Azure Data Factory');
  await tickDedicatedDataLake(page, 3);
  await selectInstanceAndSave(page, 3, 'Azure Data Factory - Prod dialog closes after saving with Instance 3');
  const secondFactoryDescription = `Prod lists Azure Data Factory '${DEDICATED_DATA_FACTORY_3}' and the new Data Lake Storage '${DEDICATED_DATA_LAKE_3}'`;
  await expect(prodRowOf(page, 'Azure Data Factory', DEDICATED_DATA_FACTORY_3), secondFactoryDescription).toHaveCount(1);
  await expect(prodRowOf(page, 'Azure Data Lake Storage', DEDICATED_DATA_LAKE_3), secondFactoryDescription).toHaveCount(1);

  await openProdResourceDialog(page, 'Azure Databricks');
  const dataLakeSelect = page.locator(E.AZURE_RESOURCE_DATA_LAKE_SELECT);
  await expect(
    dataLakeSelect.locator('option').filter({ hasText: DEDICATED_DATA_LAKE_3 }),
    `Azure Databricks dialog offers the existing Data Lake Storage '${DEDICATED_DATA_LAKE_3}'`,
  ).toHaveCount(1);
  const dataLakeOptions = (await dataLakeSelect.locator('option').allTextContents()).map((t) => t.trim());
  const existingDataLake = dataLakeOptions.find((t) => t.includes(DEDICATED_DATA_LAKE_3));
  if (!existingDataLake) throw new Error(`${DEDICATED_DATA_LAKE_3} is not offered in the Azure Databricks dialog (options: ${dataLakeOptions.join(', ')}).`);
  await dataLakeSelect.selectOption({ label: existingDataLake });
  await selectInstanceAndSave(page, 3, 'Azure Databricks - Prod dialog closes after saving with Instance 3');
  const firstDatabricksDescription = `Prod lists Azure Databricks '${DATABRICKS_3}' using the existing Data Lake Storage '${DEDICATED_DATA_LAKE_3}'`;
  const firstDatabricksRow = prodRowOf(page, 'Azure Databricks', DATABRICKS_3);
  await expect(firstDatabricksRow, firstDatabricksDescription).toHaveCount(1);
  await expect(firstDatabricksRow, firstDatabricksDescription).toContainText(DEDICATED_DATA_LAKE_3);

  await openProdResourceDialog(page, 'Azure Databricks');
  await tickDedicatedDataLake(page, 4);
  await selectInstanceAndSave(page, 4, 'Azure Databricks - Prod dialog closes after saving with Instance 4');
  const secondDatabricksDescription = `Prod lists Azure Databricks '${DATABRICKS_4}' and the new Data Lake Storage '${DEDICATED_DATA_LAKE_4}'`;
  await expect(prodRowOf(page, 'Azure Databricks', DATABRICKS_4), secondDatabricksDescription).toHaveCount(1);
  await expect(prodRowOf(page, 'Azure Data Lake Storage', DEDICATED_DATA_LAKE_4), secondDatabricksDescription).toHaveCount(1);

  await verifyParentChildParameters(page, 'Azure Data Factory', DEDICATED_DATA_FACTORY_2, DEDICATED_DATA_LAKE_2);
  await verifyParentChildParameters(page, 'Azure Data Factory', DEDICATED_DATA_FACTORY_3, DEDICATED_DATA_LAKE_3);
  await verifyParentChildParameters(page, 'Azure Databricks', DATABRICKS_3, DEDICATED_DATA_LAKE_3);
  await verifyParentChildParameters(page, 'Azure Databricks', DATABRICKS_4, DEDICATED_DATA_LAKE_4);
}

// The parent row's Dependencies cell must name the child exactly, and the expanded Parameters of both rows must show the same instance number.
async function verifyParentChildParameters(page: Page, parentType: string, parentName: string, childName: string) {
  const description = `${parentType} '${parentName}' -> Azure Data Lake Storage '${childName}'`;
  const instance = childName.match(/sa20(\d+)c/)![1];
  const parentRow = prodRowOf(page, parentType, parentName);
  await expect(
    parentRow.getByRole('cell', { name: `${childName}(AzureDataLakeStorage)`, exact: true }),
    `${description}: the parent's Dependencies column lists its child Data Lake Storage exactly`,
  ).toHaveCount(1);

  const parentParameters = await expandAndReadParameters(parentRow, `${description} (parent)`);
  info(`${description}: parent Parameters ${JSON.stringify(parentParameters)}`);
  expect(parentParameters.Instance, `${description}: the parent's expanded Parameters show Instance ${instance}`).toBe(instance);

  const childParameters = await expandAndReadParameters(prodRowOf(page, 'Azure Data Lake Storage', childName), `${description} (child)`);
  info(`${description}: child Parameters ${JSON.stringify(childParameters)}`);
  expect(childParameters.Instance, `${description}: the child's expanded Parameters show Instance ${instance}`).toBe(instance);
}

async function readProdResourceTypeOptions(page: Page): Promise<string[]> {
  await page.locator(E.ADD_CLOUD_RESOURCE_INPUTS).first().locator('xpath=./ancestor::p-autocomplete//button').first().click();
  const options = page.locator(E.ALL_RESOURCE_TYPE_OPTIONS);
  await expect(options.first(), 'The Add Cloud Resource dropdown lists the resource types').toBeVisible();
  const types = (await options.allTextContents()).map((t) => t.trim()).filter((t) => t !== '');
  await page.keyboard.press('Escape');
  await expect(options, 'The Add Cloud Resource dropdown closes after reading its options').toHaveCount(0);
  return types;
}

// Resource types known to offer the dedicated checkbox are cached per environment, so later runs probe only those.
// Set DEDICATED_CHECKBOX_REFRESH=true to scan every dropdown option again.
const DEDICATED_CACHE_FILE = path.join(process.cwd(), 'counters', 'dedicated-checkbox-resources.json');

function readDedicatedCache(): string[] | undefined {
  if (process.env.DEDICATED_CHECKBOX_REFRESH === 'true' || !fs.existsSync(DEDICATED_CACHE_FILE)) return undefined;
  const cache = JSON.parse(fs.readFileSync(DEDICATED_CACHE_FILE, 'utf8')) as Record<string, string[]>;
  return cache[environmentName];
}

function writeDedicatedCache(types: string[]) {
  const cache = fs.existsSync(DEDICATED_CACHE_FILE)
    ? (JSON.parse(fs.readFileSync(DEDICATED_CACHE_FILE, 'utf8')) as Record<string, string[]>)
    : {};
  cache[environmentName] = types;
  fs.mkdirSync(path.dirname(DEDICATED_CACHE_FILE), { recursive: true });
  fs.writeFileSync(DEDICATED_CACHE_FILE, JSON.stringify(cache, null, 2));
}

// Already covered by the dedicated Data Factory / Databricks flow above, so these are only probed and cancelled.
const ALREADY_ADDED_DEDICATED_TYPES = ['Azure Data Factory', 'Azure Databricks', 'Azure Data Lake Storage'];

// These types must use an App Service Plan whose instance matches the instance of the new Data Lake Storage.
const PLAN_MATCHED_DEDICATED_TYPES = ['Azure Logic App', 'Azure Windows Function App'];

// The dialog is open with the dedicated checkbox unticked: tick it, save with the instance from the hint, and verify the new Data Lake Storage is added too.
async function addWithDedicatedDataLake(page: Page, type: string): Promise<boolean> {
  let dialog = page.locator(E.RESOURCE_DIALOG).first();
  const prodRows = page.locator(E.CLOUD_RESOURCE_ENVIRONMENTS).nth(0).locator('tbody tr');
  const dataLakeRows = prodRows.filter({ hasText: 'Azure Data Lake Storage' });
  const typeRows = prodRows.filter({ hasText: type });
  const dataLakesBefore = await dataLakeRows.count();
  const typeRowsBefore = await typeRows.count();
  const readHintInstance = async () => {
    await page.locator(E.DEDICATED_CHECKBOX_LABEL).first().click();
    const hint = ((await page.locator(E.AZURE_RESOURCE_FORM).textContent()) ?? '').match(
      /A new AzureDataLakeStorage \(instance (\d+)\) will be created/,
    );
    expect(hint, `${type} - Prod shows the hint for the new AzureDataLakeStorage instance after ticking the checkbox`).not.toBeNull();
    return Number(hint![1]);
  };

  const planMatched = PLAN_MATCHED_DEDICATED_TYPES.includes(type);
  if (planMatched) {
    // The service plan's instance must equal the new storage's instance, so create that plan first and reopen the dialog.
    const plannedInstance = await readHintInstance();
    await page.locator(E.RESOURCE_DIALOG_CANCEL_BUTTON).first().click();
    await expect(dialog, `${type} - Prod dialog closes after Cancel`).toBeHidden();
    await addResource(page, 'Azure App Service Plan', async (planDialog) => {
      await planDialog.locator(E.ASP_INSTANCE_SELECT).selectOption({ label: String(plannedInstance) });
    });
    await openProdResourceDialog(page, type);
    dialog = page.locator(E.RESOURCE_DIALOG).first();
  }

  await fillResourceDialog(dialog);
  const instance = await readHintInstance();
  if (planMatched) {
    for (const select of await dialog.locator(E.DIALOG_EDITABLE_SELECTS).all()) {
      const labels = (await select.locator('option').allTextContents()).map((t) => t.trim());
      const plan = labels.find((t) => t.includes(`asp20${instance}c`));
      if (plan) await select.selectOption({ label: plan });
    }
  }
  await page.locator(E.AZURE_RESOURCE_INSTANCE_SELECT).selectOption({ label: String(instance) });
  await page.locator(E.DIALOG_SAVE_BUTTON).first().click();
  await expect(dialog, `${type} - Prod dialog closes after saving with the dedicated checkbox (Instance ${instance})`).toBeHidden();

  const addedDescription = `Saving ${type} with the dedicated checkbox adds the ${type} and a new Azure Data Lake Storage (instance ${instance}) to Prod`;
  await expect(typeRows, addedDescription).toHaveCount(typeRowsBefore + 1);
  await expect(dataLakeRows, addedDescription).toHaveCount(dataLakesBefore + 1);
  await expect(dataLakeRows.filter({ hasText: new RegExp(`sa20${instance}c`) }), addedDescription).toHaveCount(1);
  return true;
}

// Resources that the dedicated-checkbox types depend on (Logic App / Function App need an App Service Plan, Machine Learning needs Application Insights and Key Vault).
const DEDICATED_PREREQUISITES = ['Azure App Service Plan', 'Azure Application Insights', 'Azure Key Vault'];

// Other resource types may also offer a "Create a dedicated ..." checkbox: verify it where present, otherwise cancel so nothing is added.
async function verifyDedicatedCheckboxOnOtherResources(page: Page) {
  for (const prerequisite of DEDICATED_PREREQUISITES) await addResource(page, prerequisite);
  const prodRows = page.locator(E.CLOUD_RESOURCE_ENVIRONMENTS).nth(0).locator('tbody tr');
  const rowsBefore = await prodRows.count();
  const withCheckbox: string[] = [];
  const withoutCheckbox: string[] = [];
  const addedTypes: string[] = [];
  const cachedTypes = readDedicatedCache();
  const resourceTypes = cachedTypes ?? (await readProdResourceTypeOptions(page));
  expect(resourceTypes.length, 'There are resource types to probe for the dedicated checkbox').toBeGreaterThan(0);
  info(
    cachedTypes
      ? `Probing only the resource types saved with the dedicated checkbox (${resourceTypes.length}): ${resourceTypes.join(', ')}`
      : `Probing the dedicated checkbox on every dropdown option (${resourceTypes.length}): ${resourceTypes.join(', ')}`,
  );
  for (const type of resourceTypes) {
    await openProdResourceDialog(page, type);
    const form = page.locator(E.AZURE_RESOURCE_FORM);
    const dedicatedLabel = page.locator(E.DEDICATED_CHECKBOX_LABEL).first();
    if (cachedTypes) {
      await expect(dedicatedLabel, `${type} - Prod still offers the 'Create a dedicated' checkbox`).toBeVisible();
    }
    if ((await page.locator(E.DEDICATED_CHECKBOX_LABEL).count()) > 0) {
      const checkbox = form.getByRole('checkbox', { name: /Create a dedicated/ });
      const description = `${type} - Prod offers a 'Create a dedicated' checkbox: unticked by default, ticking it checks the box, shows the new-resource hint and disables the dependency dropdown, and unticking restores them`;
      await expect(checkbox, description).not.toBeChecked();
      await expect(form.locator('select:disabled'), description).toHaveCount(0);
      await dedicatedLabel.click();
      await expect(checkbox, description).toBeChecked();
      await expect(form, description).toContainText(/A new \w+ \(instance \d+\) will be created/);
      await expect(form.locator('select:disabled'), description).not.toHaveCount(0);
      await dedicatedLabel.click();
      await expect(checkbox, description).not.toBeChecked();
      await expect(form, description).not.toContainText(/A new \w+ \(instance \d+\) will be created/);
      await expect(form.locator('select:disabled'), description).toHaveCount(0);
      withCheckbox.push(type);
      if (!ALREADY_ADDED_DEDICATED_TYPES.includes(type)) {
        if (await addWithDedicatedDataLake(page, type)) addedTypes.push(type);
        continue;
      }
    } else {
      await expect(
        form.getByRole('checkbox', { name: /Create a dedicated/ }),
        `${type} - Prod has no 'Create a dedicated' checkbox, so the dialog is cancelled`,
      ).toHaveCount(0);
      withoutCheckbox.push(type);
    }
    await page.locator(E.RESOURCE_DIALOG_CANCEL_BUTTON).first().click();
    await expect(page.locator(E.RESOURCE_DIALOG), `${type} - Prod dialog closes after Cancel`).toHaveCount(0);
  }
  info(`Dedicated checkbox present on: ${withCheckbox.join(', ') || 'none'}`);
  info(`Dedicated checkbox absent on (cancelled): ${withoutCheckbox.join(', ') || 'none'}`);
  if (!cachedTypes) writeDedicatedCache(withCheckbox);
  await expect
    .poll(
      () => prodRows.count(),
      `The resources saved with the dedicated checkbox (${addedTypes.join(', ') || 'none'}) and their new Data Lake Storage were added to Prod (some types also add other resources)`,
    )
    .toBeGreaterThanOrEqual(rowsBefore + addedTypes.length * 2);
}

// Completes every non-Complete task after Process. Child tasks stay on Hold until their parent is Complete, so keep polling.
async function completeTasksInOrder(
  page: Page,
  workgroupName: string,
  tasks: string[],
  rank: (task: string) => number,
  verifyJiraLink: (task: string) => boolean,
) {
  const remaining = [...tasks];
  const deadline = Date.now() + 90 * 60 * 1000;
  while (remaining.length > 0) {
    expect(
      Date.now() < deadline,
      `All provisioner tasks were completed in time (still pending: ${remaining.join(', ')})`,
    ).toBe(true);
    await reopenFilteredProvisionerTasksAllowEmpty(page, workgroupName);
    const visible = (await columnCell(findWorkgroupTaskRows(page, workgroupName), 5).allTextContents()).map((t) =>
      t.trim(),
    );
    const next = remaining.filter((t) => visible.includes(t)).sort((a, b) => rank(a) - rank(b))[0];
    if (!next) {
      await delay(30_000);
      continue;
    }
    await completeRemovalTask(page, workgroupName, next, verifyJiraLink(next), LAUNCHPAD_EXTRA);
    remaining.splice(remaining.indexOf(next), 1);
    info(`${next} completed`);
  }
}

async function deleteWorkgroupAndProcessRequest(
  page: Page,
  workgroupName: string,
): Promise<{ processedAt: number; provisionerRemovalTasks: string[] }> {
  await page.locator(E.DELETE_WORKGROUP_BUTTON).first().click();
  const deleteDialog = page.locator(E.DELETE_WORKGROUP_DIALOG).first();
  const dialogDescription = "Delete Workgroup dialog is displayed with the 'Are you sure you want to proceed?' prompt";
  await expect(deleteDialog, dialogDescription).toBeVisible();
  await expect(deleteDialog, dialogDescription).toContainText('Are you sure you want to proceed?');
  await page.locator(E.DELETE_WORKGROUP_REASON_INPUT).first().fill('Automation Testing');
  await page.locator(E.DELETE_WORKGROUP_YES_BUTTON).first().click();
  await expect(page.locator(E.DELETE_WORKGROUP_DIALOG)).toHaveCount(0);

  await expect(page).toHaveURL((url) => url.href.includes(config.workgroupsPath) && !url.href.includes('/edit/'));
  const filter = page.locator(E.WORKGROUP_NAME_FILTER).first();
  await expect(filter, 'Delete Workgroup dialog closes and Manage Workgroups page is displayed').toBeVisible();
  await filter.fill(workgroupName);
  await filter.press('Enter');

  const workgroupRow = page
    .locator(`${E.MANAGE_WORKGROUPS_TABLE}//tbody/tr[td[normalize-space()='${workgroupName}']]`)
    .first();
  await expect(workgroupRow).toBeVisible();
  const pendingStatus = ((await workgroupRow.locator('td').nth(2).textContent()) ?? '').trim();
  expect(
    pendingStatus,
    `Manage Workgroups shows deleted workgroup ${workgroupName} with Pending Status Open (actual: '${pendingStatus}')`,
  ).toBe('Open');

  await workgroupRow.locator(E.linkOrButtonText('Select')).click();
  await page.locator(E.GO_TO_REQUEST_BUTTON).first().click();
  await expect(page).toHaveURL(appRoute(/\/request\/edit\//));

  const associatedTasksTab = page.locator(E.ASSOCIATED_TASKS_TAB).first();
  await associatedTasksTab.click();
  await expect(associatedTasksTab).toHaveAttribute('aria-selected', 'true');

  const baseTaskTypes = ['DeleteWorkgroup', ...AUTO_COMPLETE_REMOVAL_TASKS, 'RemovePersonaGroup'];
  await expect
    .poll(async () => (await readTaskTypesAndStatuses(page)).types.length, { timeout: 120_000 })
    .toBeGreaterThan(baseTaskTypes.length + 1);
  const submitted = await readTaskTypesAndStatuses(page);
  const submittedDescription = `Removal Associated Tasks for the workgroup and every Prod resource have status Submitted (actual: ${describeTasks(submitted)})`;
  expect(submitted.types, submittedDescription).toEqual(expect.arrayContaining(baseTaskTypes));
  expect(submitted.types, submittedDescription).toEqual(
    expect.arrayContaining(['RemoveAzureDataLakeStorage', 'RemoveAzureDatabricks', 'RemoveAzureDataFactory']),
  );
  expect(
    submitted.types.filter((t) => t === 'RemoveAzureDataLakeStorage').length,
    submittedDescription,
  ).toBeGreaterThanOrEqual(4);
  expect(submitted.statuses.every((status) => status === 'Submitted'), submittedDescription).toBe(true);

  await clickProcessRequest(page);
  const processedAt = Date.now();
  let lastSeen: TaskList = { types: [], statuses: [] };
  let processedAsExpected: boolean;
  try {
    await expect
      .poll(
        async () => {
          lastSeen = await readTaskTypesAndStatuses(page);
          return {
            complete: tasksWithStatus(lastSeen, 'Complete'),
            submitted: tasksWithStatus(lastSeen, 'Submitted'),
          };
        },
        { timeout: 3 * 60 * 1000, intervals: [2_000, 5_000, 10_000] },
      )
      .toEqual({ complete: [...AUTO_COMPLETE_REMOVAL_TASKS].sort(), submitted: [] });
    processedAsExpected = true;
  } catch {
    processedAsExpected = false;
  }
  expect(
    processedAsExpected,
    `After Process: ${AUTO_COMPLETE_REMOVAL_TASKS.join(', ')} are Complete and the remaining removal tasks are no longer Submitted (actual: ${describeTasks(lastSeen)})`,
  ).toBe(true);
  return {
    processedAt,
    provisionerRemovalTasks: submitted.types.filter((t) => !AUTO_COMPLETE_REMOVAL_TASKS.includes(t)),
  };
}

test(
  'hco-launchpad-extra-e2e.spec -> Create and Delete a HCO LaunchpadExtra Workgroup with Default Environment and CNG Subscription then Delete this Workgroup',
  {
    annotation: {
      type: 'description',
      description:
        'Create and provision an HCO Launchpad workgroup, then verify its management details, member, environments, and permissioned resources.',
    },
  },
  async ({ page, wizard }) => {
    test.setTimeout(4 * 60 * 60 * 1000);
      const { next } = wizard;
    let uniqueWorkgroupName = '';
    let createdWorkgroupName = '';
    let requestProcessedAt = 0;
    let deleteProcessedAt = 0;
    let provisionerRemovalTasks: string[] = [];
    let provisionerTaskTypes: string[] = [];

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
      await page.locator(E.workgroupTypeOption('Healthcare Operations')).click();
      await expect(
        page.locator(E.WORKGROUP_TYPE_SELECTED_LABEL),
        'Healthcare Operations is selected',
      ).toContainText('Healthcare Operations');
      await expect(
        page.locator(E.NOT_APPLICABLE_RADIO),
        'Not Applicable Launchpad Type is selected by default',
      ).toBeChecked();

      await assertFieldDisplayed(page, 'Workgroup Type', E.WORKGROUP_TYPE_DROPDOWN);
      await assertLaunchpadTypeDisplayed(page);
      await assertFieldDisplayed(page, 'Default Environment', E.DEFAULT_ENVIRONMENT_DROPDOWN);
      await assertFieldDisplayed(page, 'VA Sponsor', E.VA_SPONSOR_DROPDOWN);
      await assertFieldDisplayed(page, 'VA Sponsor Description', E.VA_SPONSOR_DESCRIPTION);

      await page.locator(E.LAUNCHPAD_EXTRA_RADIO).first().click();
      await expect(page.locator(E.LAUNCHPAD_EXTRA_RADIO).first(), 'Launchpad Extra is selected').toBeChecked();
      await expect(page.locator(E.DEFAULT_ENVIRONMENT_SELECTED_LABEL)).toContainText(
        'AZEVIP - Hybrid environment with Dedicated Resource Group',
      );
      await expect(page.locator(E.SECONDARY_ENVIRONMENT_SELECTED_LABEL)).toContainText('None');
      await assertDisabledDropdown(page, E.DEFAULT_ENVIRONMENT_DROPDOWN, 'Default Environment dropdown is disabled');
      await expect(
        page.locator(E.SECONDARY_ENVIRONMENT_DROPDOWN),
        'Secondary Environment dropdown is enabled',
      ).not.toHaveClass(/p-disabled/);
      await expect(
        page.locator(E.DEFAULT_ENVIRONMENT_SELECTED_LABEL),
        'Default Environment is AZEVIP - Hybrid environment with Dedicated Resource Group',
      ).toContainText('AZEVIP - Hybrid environment with Dedicated Resource Group');
      await expect(page.locator(E.SECONDARY_ENVIRONMENT_SELECTED_LABEL), 'Secondary Environment is None').toHaveText(
        'None',
      );

      const vaSponsorInput = page.locator(E.VA_SPONSOR_INPUT);
      await expect(vaSponsorInput).toBeVisible();
      // VA Sponsor is an editable select whose filter overlay steals focus from typed keys, so set the text and close the overlay.
      await vaSponsorInput.fill('a');
      await page.keyboard.press('Escape');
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
      await expect(page.locator(E.WORKGROUP_NAME_PREFIX), "Workgroup Name field has the 'a_' prefix").toBeVisible();

      const subscriptionDropdown = page.locator(E.SUBSCRIPTION_DROPDOWN);
      await subscriptionDropdown.click();
      try {
        await expect(page.locator(E.SUBSCRIPTION_OPTIONS).first()).toBeVisible({ timeout: 5_000 });
      } catch {
        await subscriptionDropdown.click();
      }
      await expect(page.locator(E.SUBSCRIPTION_OPTIONS).first()).toBeVisible();
      const subscriptionOptions = page.locator(`${E.SUBSCRIPTION_OPTIONS}:visible`);
      const subscriptionNames = (await subscriptionOptions.allTextContents()).map((t) => t.trim());
      expect(subscriptionNames.length === 3, 'Subscription dropdown displays exactly three options').toBe(true);
      expect(
        ['CNG', 'CDW', 'KSS'].every((n) => subscriptionNames.includes(n)),
        'Subscription dropdown displays CNG, CDW, and KSS',
      ).toBe(true);
      expect(subscriptionNames, 'Subscription option CNG is displayed').toContain('CNG');
      expect(subscriptionNames, 'Subscription option CDW is displayed').toContain('CDW');
      expect(subscriptionNames, 'Subscription option KSS is displayed').toContain('KSS');

      await next().click();
      await assertValidationMessageDisplayed(page, E.VA_SPONSOR_DESCRIPTION_ERROR);
      await assertValidationMessageDisplayed(page, E.WORKGROUP_NAME_ERROR);
      await assertValidationMessageDisplayed(page, E.WORKGROUP_DESCRIPTION_ERROR);
      await assertValidationMessageDisplayed(page, E.SUBSCRIPTION_ERROR);

      const sponsorDescriptionField = page.locator(E.VA_SPONSOR_DESCRIPTION);
      await sponsorDescriptionField.fill('Automation Test');
      uniqueWorkgroupName = `HCOdedckbx${nextWorkgroupSequence('hcodedckbx-counter.txt')}`;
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

      await selectSubscriptionOption(page, E.SUBSCRIPTION_CNG_OPTION);
      await expect(page.locator(E.SUBSCRIPTION_SELECTED_LABEL), 'CNG is selected as the subscription').toHaveText(
        'CNG',
      );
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
      await expect(memberDialog.getByText('Account', { exact: true }), accountDescription).toBeVisible();
      await expect(accountInput, accountDescription).toHaveAttribute('placeholder', /^Start typing\.\.\.Lastname, Firstname/);

      const pocCheckbox = page.locator(E.MEMBER_POC_CHECKBOX);
      const pocDescription = 'Is Point of Contact checkbox and description are displayed and unchecked by default';
      await expect(
        memberDialog.getByText('Is Point of Contact', { exact: true }),
        pocDescription,
      ).toBeVisible();
      await expect(checkboxWrapper(pocCheckbox), pocDescription).toBeVisible();
      await expect(pocCheckbox, pocDescription).toBeEnabled();
      await expect(pocCheckbox, pocDescription).toHaveAttribute('aria-checked', 'false');
      await expect(page.locator(E.MEMBER_POC_HELP_TEXT).first(), pocDescription).toBeVisible();

      const resourceCheckbox = page.locator(E.MEMBER_RESOURCE_PERMISSION_CHECKBOX);
      const resourceDescription =
        'Has permission to resources checkbox and description are displayed and checked by default';
      await expect(
        memberDialog.getByText('Has permission to resources', { exact: true }),
        resourceDescription,
      ).toBeVisible();
      await expect(checkboxWrapper(resourceCheckbox), resourceDescription).toBeVisible();
      await expect(resourceCheckbox, resourceDescription).toBeEnabled();
      await expect(resourceCheckbox, resourceDescription).toHaveAttribute('aria-checked', 'true');
      await expect(page.locator(E.MEMBER_RESOURCE_PERMISSION_HELP_TEXT).first(), resourceDescription).toBeVisible();

      const expirationInput = page.locator(E.MEMBER_EXPIRATION_DATE_INPUT);
      const expirationDescription = 'Expiration Date field and calendar control are displayed';
      await expect(expirationInput).toBeVisible();
      await expect(
        memberDialog.getByText('Expiration Date', { exact: true }),
        expirationDescription,
      ).toBeVisible();
      await expect(expirationInput, expirationDescription).toBeVisible();
      const calendarButton = page.locator(E.MEMBER_EXPIRATION_DATE_CALENDAR_BUTTON);
      await expect(calendarButton, expirationDescription).toBeVisible();
      await expect(calendarButton, expirationDescription).toBeEnabled();

      const saveButton = page.locator(E.MEMBER_SAVE_BUTTON);
      await expect(saveButton, 'Save button is displayed').toBeVisible();
      await expect(saveButton, 'Save button is displayed').toBeEnabled();

      await accountInput.click();
      await accountInput.      pressSequentially('Dhavalkumar.Sakariya@va.gov', { delay: 100 });
            await expect(accountInput, 'Account field contains the typed search text').toHaveValue('Dhavalkumar.Sakariya@va.gov');
      const accountOptions = page.locator(E.MEMBER_ACCOUNT_OPTIONS);
      const expectedAccount = 'Sakariya, Dhavalkumar - VA\\OITTAMSAKARD, Dhavalkumar.Sakariya@va.gov';
      const accountIndex = await findAccountOptionIndex(accountOptions, expectedAccount);
      const requestedAccountOption = accountOptions.nth(accountIndex);
      await expect(requestedAccountOption, 'Account search displays the requested VA account').toBeVisible();
      await requestedAccountOption.click();

      const personaSection = page.locator(E.MEMBER_PERSONA_SECTION).first();
      const personaSectionDescription = 'Persona section is displayed below Expiration Date after selecting the account';
      await expect(personaSection, personaSectionDescription).toBeVisible();
      const expirationBox = await expirationInput.boundingBox();
      const personaBox = await personaSection.boundingBox();
      expect(
        expirationBox !== null && personaBox !== null && expirationBox.y < personaBox.y,
        personaSectionDescription,
      ).toBe(true);

      const personaRadios = page.locator(E.MEMBER_PERSONA_RADIOS);
      const personaDescription =
        'Persona options None, Viewer, Developer, and Publisher are displayed with None selected by default';
      await expect(personaRadios, personaDescription).toHaveCount(4);
      for (const radio of await personaRadios.all()) {
        await expect(radio, personaDescription).toBeVisible();
      }
      const personaNames = ['None', 'Viewer', 'Developer', 'Publisher'];
      for (let i = 0; i < personaNames.length; i++) {
        await expect(page.locator(E.memberPersonaFieldset(i)).first(), personaDescription).toContainText(
          personaNames[i],
        );
      }
      await expect(personaRadios.nth(0), personaDescription).toBeChecked();

      await page.locator(E.MEMBER_POC_CHECKBOX_TARGET).click();
      await expect(pocCheckbox, 'Is Point of Contact is selected').toHaveAttribute('aria-checked', 'true');

      await clickResiliently(page, E.MEMBER_PUBLISHER_RADIO_TARGET);
      await expect(page.locator(E.MEMBER_PUBLISHER_RADIO), 'Publisher persona is selected').toBeChecked();

      await saveButton.click();
      await expect(memberDialog).toBeHidden();
      const savedMemberRow = page.locator(E.SAVED_MEMBER_ROW).first();
      const savedMemberDescription =
        'Saved member row displays Sakariya, Dhavalkumar, VA account, Publisher persona, and email';
      await expect(savedMemberRow, savedMemberDescription).toBeVisible();
      for (const text of ['Sakariya, Dhavalkumar', 'VA\\OITTAMSAKARD', 'Publisher', 'Dhavalkumar.Sakariya@va.gov']) {
        await expect(savedMemberRow, savedMemberDescription).toContainText(text);
      }
      await assertPointOfContactIndicator(
        savedMemberRow,
        'Saved member row displays the selected Point of Contact indicator',
      );
    });

    await test.step('Permissioned Resources', async () => {
      await page.locator(E.PERMISSIONED_RESOURCES_BUTTON).first().click();
      await expect(
        page.locator(E.PERMISSIONED_RESOURCES_HEADING).first(),
        'Permissioned Resources tab is displayed',
      ).toBeVisible();

      await page.locator(E.CLOUD_RESOURCES_TAB).first().click();
      await expect(page.locator(E.environmentButton('Prod')).first()).toBeVisible();
      const cloudTables = page.locator(E.CLOUD_RESOURCE_ENVIRONMENTS);
      const cloudDescription = 'Cloud Resources displays Prod, PreProd, and DevTest environment tables';
      await expect(cloudTables, cloudDescription).toHaveCount(3);
      for (const env of ['Prod', 'PreProd', 'DevTest']) {
        await expect(page.locator(E.environmentButton(env)).first(), cloudDescription).toBeVisible();
      }

      const prodRows = cloudTables.nth(0).locator('tbody tr');
      const prodDescription =
        'Prod lists Azure Data Lake Storage and Azure Databricks resources with the expected dependency';
      await expect(prodRows, prodDescription).toHaveCount(2);
      await expect(prodRows.nth(0), prodDescription).toContainText('vac20cngasa201cTBD');
      await expect(prodRows.nth(0), prodDescription).toContainText('Azure Data Lake Storage');
      await expect(prodRows.nth(1), prodDescription).toContainText('vac20cngbrk201cTBD');
      await expect(prodRows.nth(1), prodDescription).toContainText('Azure Databricks');
      await expect(prodRows.nth(1), prodDescription).toContainText('vac20cngasa201cTBD');
      for (const environmentIndex of [1, 2]) {
        const description = `${environmentIndex === 1 ? 'PreProd' : 'DevTest'} has the Resource Type column and no resource entries`;
        await expect(cloudTables.nth(environmentIndex), description).toContainText('Resource Type');
        await expect(populatedRows(cloudTables.nth(environmentIndex)), description).toHaveCount(0);
      }

      const environments = ['Prod', 'PreProd', 'DevTest'];
      const addResourceInputs = page.locator(E.ADD_CLOUD_RESOURCE_INPUTS);
      const addInputDescription = 'Each of Prod, PreProd, and DevTest has an enabled Add Cloud Resource input';
      await expect(addResourceInputs, addInputDescription).toHaveCount(environments.length);
      for (const input of await addResourceInputs.all()) {
        await expect(input, addInputDescription).toBeVisible();
        await expect(input, addInputDescription).toBeEditable();
      }
      for (let i = 0; i < environments.length; i++) {
        const dropdownButton = autocompleteOf(addResourceInputs.nth(i))
          .locator('button')
          .first();
        const description = `Add Cloud Resource dropdown for Environment - ${environments[i]} is enabled`;
        await expect(dropdownButton, description).toBeVisible();
        await expect(dropdownButton, description).toBeEnabled();
      }
      for (const prodRow of await prodRows.all()) {
        const resourceName = ((await prodRow.locator('td').nth(1).textContent()) ?? '').trim();
        await assertCloudResourceEditButtonHidden(prodRow, `Edit button is hidden for pending Prod resource: ${resourceName}`);
        const cancelButtons = prodRow.locator(E.buttonText('Cancel'));
        const description = `Cancel button is available and enabled for Prod resource: ${resourceName}`;
        await expect(cancelButtons, description).toHaveCount(1);
        await expect(cancelButtons.first(), description).toBeVisible();
        await expect(cancelButtons.first(), description).toBeEnabled();
      }

      await addDedicatedDataLakeResources(page);
      await verifyDedicatedCheckboxOnOtherResources(page);
      // Edit the just-added Prod resources (including the dedicated-checkbox ones) before the request is submitted and processed.
      await editAndVerifyAllProdResources(page);

      await page.locator(E.ONPREM_RESOURCES_TAB).first().click();
      const onPremContent = page.locator(E.ONPREM_RESOURCES_CONTENT).first();
      await expect(onPremContent, 'OnPrem Resources tab is displayed').toBeVisible();
      await expect(page.locator(E.ONPREM_RESOURCES_TAB).first(), 'OnPrem Resources tab is displayed').toHaveAttribute(
        'aria-selected',
        'true',
      );
      const onPremDescription =
        'OnPrem Resources displays the Power BI LEAF request instructions and no-resources message';
      await expect(page.locator(E.ONPREM_NO_RESOURCES_MESSAGE).first(), onPremDescription).toBeVisible();
      await expect(page.locator(E.ONPREM_LEAF_REQUEST_LINK).first(), onPremDescription).toBeVisible();
      await expect(
        onPremContent.locator('select, p-select, p-dropdown'),
        'OnPrem Resources has no resource-add dropdown options available',
      ).toHaveCount(0);

      await next().click();
      const confirmationDescription =
        'Members confirmation dialog warns that the request has only one workgroup member';
      await expect(page.locator(E.MEMBERS_CONFIRMATION_DIALOG).first(), confirmationDescription).toBeVisible();
      await expect(page.locator(E.MEMBERS_CONFIRMATION_MESSAGE).first(), confirmationDescription).toBeVisible();
      const confirmationYes = page.locator(E.MEMBERS_CONFIRMATION_YES_BUTTON).first();
      await expect(confirmationYes, confirmationDescription).toBeVisible();
      await confirmationYes.click();
      await expect(page.locator(E.MEMBERS_CONFIRMATION_DIALOG)).toHaveCount(0);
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

      await assertReviewFieldValue(page, 'workgroupType', 'Healthcare Operations');
      await assertReviewFieldValue(page, 'launchpadType', LAUNCHPAD_EXTRA_LABEL);
      await assertReviewFieldValue(page, 'defaultEnvironment', 'AZEVIP');
      await assertReviewFieldValue(page, 'secondEnvironment', '');
      await assertReviewFieldValue(page, 'vaSponsor', 'a');
      await assertReviewFieldValue(page, 'vaSponsorDescription', 'Automation Test');
      await assertReviewFieldValue(page, 'workgroupName', `a_${uniqueWorkgroupName}`);
      await assertReviewFieldValue(page, 'workgroupDescription', 'Test');
      await assertReviewFieldValue(page, 'azeSubscription', 'CNG');
      await assertReviewFieldValue(page, 'workgroupStatus', 'Active');

      const reviewContent = page.locator(E.REVIEW_CHANGE_CONTENT).first();
      const clearanceDescription = 'Review Changes lists the NCDW_nonPHI clearance as NOT using PHI Data';
      await expect(
        page
          .locator(
            "xpath=//bc-new-workgroup//*[normalize-space(.)='NCDW_nonPHI']/following-sibling::*[contains(normalize-space(.), 'NOT using PHI Data')] | //bc-new-workgroup//*[contains(normalize-space(text()), 'NCDW_nonPHI')]",
          )
          .first(),
        clearanceDescription,
      ).toBeVisible();
      await expect(reviewContent, clearanceDescription).toContainText('NCDW_nonPHI');
      await expect(reviewContent, clearanceDescription).toContainText('NOT using PHI Data');
      await expect(reviewContent, clearanceDescription).not.toContainText('CDW_Full');

      const reviewedMemberRow = page.locator(E.REVIEW_MEMBER_ROW).first();
      await expect(reviewedMemberRow).toBeVisible();
      const reviewedMemberDetails = (await reviewedMemberRow.innerText()).replace(/\s+/g, ' ');
      const today = new Date();
      const todayLong = formatDate(today, true);
      const todayShort = formatDate(today, false);
      expect(
        reviewedMemberDetails.includes(todayLong) || reviewedMemberDetails.includes(todayShort),
        `Review Changes lists the member Date Added as the current date (${todayLong})`,
      ).toBe(true);
      const reviewedMemberDescription =
        'Review Changes lists the selected member account, point-of-contact status, Publisher persona, and email';
      for (const text of ['Sakariya, Dhavalkumar', 'VA\\OITTAMSAKARD', 'Publisher', 'Dhavalkumar.Sakariya@va.gov']) {
        await expect(reviewedMemberRow, reviewedMemberDescription).toContainText(text);
      }
      await assertPointOfContactIndicator(reviewedMemberRow, reviewedMemberDescription);

      const reviewedCloudTables = page.locator(E.REVIEW_CLOUD_RESOURCE_TABLES);
      const tableCount = await reviewedCloudTables.count();
      const prodText = tableCount === 0 ? '' : (await reviewedCloudTables.nth(0).innerText()).replace(/\s+/g, ' ');
      const reviewedCloudDescription = `Review Changes includes the Prod cloud resources and empty PreProd and DevTest resource tables (tables=${tableCount}, prod='${prodText}')`;
      await expect(reviewedCloudTables, reviewedCloudDescription).toHaveCount(3);
      for (const text of [
        'vac20cngasa201cTBD',
        'Azure Data Lake Storage',
        'vac20cngbrk201cTBD',
        'Azure Databricks',
        'Azure Data Factory',
        'AzureDataLakeStorage',
        DEDICATED_DATA_FACTORY_2,
        DEDICATED_DATA_LAKE_2,
        DEDICATED_DATA_FACTORY_3,
        DEDICATED_DATA_LAKE_3,
        DATABRICKS_3,
        DATABRICKS_4,
        DEDICATED_DATA_LAKE_4,
      ]) {
        await expect(reviewedCloudTables.nth(0), reviewedCloudDescription).toContainText(text);
      }
      await expect(populatedRows(reviewedCloudTables.nth(1)), reviewedCloudDescription).toHaveCount(0);
      await expect(populatedRows(reviewedCloudTables.nth(2)), reviewedCloudDescription).toHaveCount(0);

      const noneDescription =
        'Review Changes confirms there are no utility accounts or supporting documents, and shows Previous and Submit buttons';
      await expect(page.locator(E.REVIEW_NO_UTILITY_ACCOUNTS).first(), noneDescription).toBeVisible();
      await expect(page.locator(E.REVIEW_NO_DOCUMENTS).first(), noneDescription).toBeVisible();
      await expect(page.locator(E.buttonText('Previous')).first(), noneDescription).toBeVisible();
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

      await assertEditFieldValue(page, 'workgroupType', 'Healthcare Operations');
      await assertEditFieldValue(page, 'launchpadType', LAUNCHPAD_EXTRA_LABEL);
      await assertEditFieldValue(page, 'defaultEnvironment', 'AZEVIP');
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
      await expect(page).toHaveURL(appRoute(/\/request\/edit\//));
      const requestDetailsTab = page.locator(E.REQUEST_DETAILS_TAB).first();
      await expect(requestDetailsTab, 'Request Details tab is displayed').toBeVisible();
      await expect(requestDetailsTab, 'Request Details tab is displayed').toHaveAttribute('aria-selected', 'true');
      await expect(
        page.locator(E.REQUEST_DETAILS_LAUNCHPAD_TYPE_VALUE).first(),
        'Request Details displays Launchpad Type as Launchpad Extra',
      ).toHaveText(LAUNCHPAD_EXTRA);

      const associatedTasksTab = page.locator(E.ASSOCIATED_TASKS_TAB).first();
      await associatedTasksTab.click();
      await expect(associatedTasksTab).toHaveAttribute('aria-selected', 'true');
      await expect(page.locator(E.ASSOCIATED_TASKS_TABLE).first()).toBeVisible();

      const submitted = await readTaskTypesAndStatuses(page);
      const submittedDescription = `Associated Tasks (${submitted.types.length}) all have status Submitted and include ${EXPECTED_COMPLETE_TASK_TYPES.join(', ')}, AddPersonaGroup and a Create task per Prod resource (actual: ${describeTasks(submitted)})`;
      expect(submitted.types, submittedDescription).toEqual(
        expect.arrayContaining([
          ...EXPECTED_COMPLETE_TASK_TYPES,
          'AddPersonaGroup',
          'CreateAzureDataLakeStorage',
          'CreateAzureDatabricks',
          'CreateAzureDataFactory',
        ]),
      );
      expect(
        submitted.types.filter((t) => t === 'CreateAzureDataLakeStorage').length,
        submittedDescription,
      ).toBeGreaterThanOrEqual(4);
      expect(submitted.statuses.every((s) => s === 'Submitted'), submittedDescription).toBe(true);
      const expectedTaskCount = submitted.types.length;

      await clickProcessRequest(page);
      requestProcessedAt = Date.now();
      const processedSuccessMessage = 'The request was successfully processed.';

      const expectedComplete = [...EXPECTED_COMPLETE_TASK_TYPES].sort();
      await expect
        .poll(
          async () => {
            const tasks = await readTaskTypesAndStatuses(page);
            if (tasks.types.length !== expectedTaskCount) return null;
            return { complete: tasksWithStatus(tasks, 'Complete'), submitted: tasksWithStatus(tasks, 'Submitted') };
          },
          { timeout: 180_000 },
        )
        .toEqual({ complete: expectedComplete, submitted: [] });
      const processed = await readTaskTypesAndStatuses(page);
      expect(
        tasksWithStatus(processed, 'Complete'),
        `These tasks are in Complete status: ${expectedComplete.join(', ')}`,
      ).toEqual(expectedComplete);
      expect(
        processed.statuses.every((s) => ['Complete', 'Assigned', 'Hold'].includes(s)),
        `Every other task is Assigned, or on Hold until its parent resource is Complete (actual: ${describeTasks(processed)})`,
      ).toBe(true);
      provisionerTaskTypes = processed.types.filter((_, i) => processed.statuses[i] !== 'Complete');

      const processedRows = await readTaskDates(page);
      expect(
        processedRows.every((row) =>
          row.status === 'Complete'
            ? row.closedAt !== ''
            : (row.status === 'Assigned' || row.status === 'Hold') && row.assignedAt !== '' && row.closedAt === '',
        ),
        'Complete tasks display a Closed date and Assigned or Hold tasks display an Assigned date with no Closed date',
      ).toBe(true);

      await expect(page.locator(E.REQUEST_PROCESSED_SUCCESS_TOAST)).toBeVisible();
      await expect(page.locator(E.REQUEST_PROCESSED_SUCCESS_TOAST), processedSuccessMessage).toContainText(
        processedSuccessMessage,
      );
    });

    await test.step('Provisioner Tasks', async () => {
      await page.getByText('Provision Resources', { exact: true }).click();
      await expect(page).toHaveURL(appRoute(/\/task/));
      await expect(page.locator(E.TASKS_HEADING).first(), 'Tasks page is displayed').toBeVisible();

      const provisionerTab = page.locator(E.PROVISIONER_TASKS_TAB).first();
      await expect(provisionerTab).toBeEnabled();
      await provisionerTab.click();
      await expect(provisionerTab, 'Provisioner Tasks tab is selected').toHaveAttribute('aria-selected', 'true');

      createdWorkgroupName = `a_${uniqueWorkgroupName}`;
      await filterProvisionerTasks(page, createdWorkgroupName);
      const taskRows = findWorkgroupTaskRows(page, createdWorkgroupName);
      const filterDescription = `Filtering by '${createdWorkgroupName}' displays the Assigned Provisioner Tasks (tasks on Hold are not listed)`;
      await expect(taskRows.first(), filterDescription).toBeVisible();
      const filteredStatuses = (await columnCell(taskRows, 3).allTextContents()).map((t) => t.trim());
      expect(
        filteredStatuses.every((s) => s === 'Assigned' || s === 'JiraPending'),
        filterDescription,
      ).toBe(true);

      // Jira tickets take about five minutes to generate, so wait before completing any task.
      await waitForJiraGeneration(page, createdWorkgroupName, requestProcessedAt);
      await completeTasksInOrder(page, createdWorkgroupName, provisionerTaskTypes, creationRank, () => true);
    });

    await test.step('Verify created workgroup details', async () => {
      await verifyCreatedWorkgroupDetails(page, createdWorkgroupName, LAUNCHPAD_EXTRA_LABEL, {
        prodResourceTypes: ['Azure Data Lake Storage', 'Azure Databricks', 'Azure Data Factory'],
      });
    });

    await test.step('Delete workgroup and process delete request', async () => {
      ({ processedAt: deleteProcessedAt, provisionerRemovalTasks } = await deleteWorkgroupAndProcessRequest(
        page,
        createdWorkgroupName,
      ));
    });

    await test.step('Complete delete request tasks', async () => {
      await page.getByText('Provision Resources', { exact: true }).click();
      await expect(page).toHaveURL(appRoute(/\/task/));
      await expect(page.locator(E.TASKS_HEADING).first()).toBeVisible();
      // Jira tickets take about five minutes to generate after the request is processed.
      await waitForJiraDelay(deleteProcessedAt);
      await completeTasksInOrder(
        page,
        createdWorkgroupName,
        provisionerRemovalTasks,
        removalRank,
        (task) => task !== 'DeleteWorkgroup',
      );
    });

    await test.step('Verify workgroup is no longer listed', async () => {
      const workgroupDeleted = await verifyWorkgroupNoLongerListed(page, createdWorkgroupName);
      logJiraLinkSummary();
      expect(workgroupDeleted, `"${createdWorkgroupName}" LaunchPad workgroup created and deleted successfully`).toBe(
        true,
      );
    });
  },
);
