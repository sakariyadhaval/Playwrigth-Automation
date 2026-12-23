import { Locator, Page } from '@playwright/test';
import { test, expect } from '../support/fixtures';
import { appRoute, config, hasCloudResourceEditButton } from '../support/config';
import * as E from '../support/elements';
import { autocompleteOf, checkboxWrapper, columnCell, populatedRows } from '../support/locators';
import { findAccountOptionIndex } from '../support/flows/account-search.flow';
import { waitForJiraGeneration } from '../support/flows/jira.flow';
import {
  assertClearanceDatasetEnabledAndSelected,
  assertDisabledDropdown,
  assertEditFieldValue,
  assertFieldDisplayed,
  assertLaunchpadTypeDisplayed,
  assertPointOfContactIndicator,
  assertProvisionerTaskStatus,
  assertReviewFieldValue,
  assertValidationMessageDisplayed,
  assertWorkgroupTypeOptionDisplayed,
  clickResiliently,
  completeProvisionerTask,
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
  reopenFilteredProvisionerTasks,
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
import {
  addAllExtraProdResources,
  ALL_EXTRA_RESOURCE_TYPES,
  editAndVerifyAllProdResources,
  EXTRA_PROD_RESOURCES,
} from '../support/flows/cloud-resources.flow';
import {
  addAllAzureAiResources,
  AddedAiResource,
  assertAiResourceEditButtons,
  AZURE_AI_PARENT_TYPES,
} from '../support/flows/ai-resources.flow';

const EXPECTED_COMPLETE_TASK_TYPES = ['CreateWorkgroup', 'AddWorkgroupMember', 'AddPersonaMembership', 'AddWorkgroupClearance'];
const PARENT_PROD_RESOURCE_TYPES = [
  'Azure Data Lake Storage',
  'Azure Databricks',
  'Azure Data Factory',
  ...EXTRA_PROD_RESOURCES.map((r) => r.type),
  // Azure AI Search and Vision are already among the extra resources.
  ...AZURE_AI_PARENT_TYPES.filter((t) => !EXTRA_PROD_RESOURCES.some((r) => r.type === t)),
];
const ALL_PROD_RESOURCE_TYPES = [
  ...PARENT_PROD_RESOURCE_TYPES,
  'Azure Linked Service',
  'Azure SHIR Service',
  'Azure AI Foundry Project',
  ...ALL_EXTRA_RESOURCE_TYPES.filter((t) => !PARENT_PROD_RESOURCE_TYPES.includes(t)),
];
const DATA_FACTORY_NAME = 'vac20cngadf201cTBD';
const DATA_LAKE_NAME = 'vac20cngasa201cTBD';
const LINKED_SERVICE_NAME = 'ls_vha_203';
const SHIR_NAME = 'AITC-SHIR';
// Dev deployment: pending Prod resources show Edit, except the auto-added defaults below.
const PENDING_PROD_WITHOUT_EDIT = {
  types: ['Azure Data Lake Storage', 'Azure Databricks'],
  names: ['Built-in Default', 'DfltSparkPool Default'],
};
async function assertPendingProdEditButton(row: Locator, resourceType: string, resourceName: string) {
  const editButton = row.locator(E.buttonText('Edit'));
  if (!hasCloudResourceEditButton) return assertCloudResourceEditButtonHidden(row, `Edit button is hidden for pending Prod resource: ${resourceName}`);
  if (PENDING_PROD_WITHOUT_EDIT.types.includes(resourceType) || PENDING_PROD_WITHOUT_EDIT.names.includes(resourceName)) {
    await expect(editButton, `Edit button is hidden for the default pending Prod resource: ${resourceName}`).toHaveCount(0);
    return;
  }
  const description = `Edit button is available and enabled for pending Prod resource: ${resourceName} (${resourceType})`;
  await expect(editButton, description).toHaveCount(1);
  await expect(editButton, description).toBeEnabled();
}
// Removal tasks that complete automatically when the delete request is processed.
const AUTO_COMPLETE_REMOVAL_TASKS = ['RemoveWorkgroupClearance', 'RemoveWorkgroupMember', 'RemovePersonaMembership'];
const CHILD_TASK = /(LinkedService|SHIR|SQLDatabase|DedicatedSQLPool|ServerlessSQLPool|SparkPool)/;
const SHARED_DEPENDENCY_TASK = /^Remove(AzureDataLakeStorage|AzureAppServicePlan|AzureApplicationInsights)$/;
// Children are removed first, then dependent resources, then the shared dependencies, then the persona group and the workgroup.
const removalRank = (task: string) => {
  if (task === 'DeleteWorkgroup') return 4;
  if (task === 'RemovePersonaGroup') return 3;
  if (SHARED_DEPENDENCY_TASK.test(task)) return 2;
  return CHILD_TASK.test(task) ? 0 : 1;
};
// Parents are provisioned before their children.
const creationRank = (task: string) => (task === 'AddPersonaGroup' ? 2 : CHILD_TASK.test(task) ? 1 : 0);
const LAUNCHPAD_EXTRA = /^\s*Launchpad\s*Extra\s*$/;
const LAUNCHPAD_EXTRA_LABEL = 'Launchpad Extra';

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
    .toBeGreaterThan(baseTaskTypes.length + ALL_PROD_RESOURCE_TYPES.length - 1);
  const submitted = await readTaskTypesAndStatuses(page);
  const submittedDescription = `Removal Associated Tasks for the workgroup and every Prod resource have status Submitted (actual: ${describeTasks(submitted)})`;
  expect(submitted.types, submittedDescription).toEqual(expect.arrayContaining(baseTaskTypes));
  expect(
    submitted.types.filter((t) => t.startsWith('RemoveAzure')).length,
    submittedDescription,
  ).toBeGreaterThanOrEqual(ALL_PROD_RESOURCE_TYPES.length);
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

async function completeRemovalTasksInOrder(
  page: Page,
  workgroupName: string,
  processedAt: number,
  removalTasks: string[],
) {
  await page.getByText('Provision Resources', { exact: true }).click();
  await expect(page).toHaveURL(appRoute(/\/task/));
  await expect(page.locator(E.TASKS_HEADING).first()).toBeVisible();
  // Jira tickets take about five minutes to generate after the request is processed.
  await waitForJiraDelay(processedAt);

  const remaining = [...removalTasks];
  const deadline = Date.now() + 90 * 60 * 1000;
  while (remaining.length > 0) {
    expect(
      Date.now() < deadline,
      `All removal tasks were completed in time (still pending: ${remaining.join(', ')})`,
    ).toBe(true);
    await reopenFilteredProvisionerTasksAllowEmpty(page, workgroupName);
    const visible = (await columnCell(findWorkgroupTaskRows(page, workgroupName), 5).allTextContents()).map(
      (t) => t.trim(),
    );
    // A parent task only becomes Assigned once its child tasks are complete, so take the first visible one in order.
    const next = remaining
      .filter((t) => visible.includes(t))
      .sort((a, b) => removalRank(a) - removalRank(b))[0];
    if (!next) {
      await delay(30_000);
      continue;
    }
    await completeRemovalTask(page, workgroupName, next, next !== 'DeleteWorkgroup', LAUNCHPAD_EXTRA);
    remaining.splice(remaining.indexOf(next), 1);
    info(`${next} completed`);
  }
}

// Completes every non-Complete task after Process. Child tasks stay on Hold until their parent is Complete, so keep polling.
async function completeCreationTasksInOrder(page: Page, workgroupName: string, taskTypes: string[]) {
  const remaining = [...taskTypes];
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
    const next = remaining.filter((t) => visible.includes(t)).sort((a, b) => creationRank(a) - creationRank(b))[0];
    if (!next) {
      await delay(30_000);
      continue;
    }
    await completeRemovalTask(page, workgroupName, next, true, LAUNCHPAD_EXTRA);
    remaining.splice(remaining.indexOf(next), 1);
    info(`${next} completed`);
  }
}

test(
  'hco-launchpad-extra-edit-button-funcitonalities.spec -> Create a HCO LaunchpadExtra Workgroup with every Prod Cloud Resource type and child resource, Edit each resource after provisioning, then Delete this Workgroup',
  {
    annotation: {
      type: 'description',
      description:
        'Create an HCO Launchpad Extra workgroup with Azure Data Lake Storage, Azure Databricks, and Azure Data Factory (with Azure Linked Service and Azure SHIR Service child resources). Verify the review details and associated task statuses, complete all provisioning tasks (CreateAzureSHIR stays on Hold until CreateAzureDataFactory is Complete) while capturing Jira links, verify the workgroup in Manage Workgroups, then delete it and complete all removal tasks.',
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
    let aiResources: AddedAiResource[] = [];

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
      uniqueWorkgroupName = `tsthcoedtbtn${nextWorkgroupSequence('tsthcoedtbtn-counter.txt')}`;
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
    });

    await test.step('Add Azure Data Factory with Linked Service and SHIR child resources', async () => {
      await page.locator(E.CLOUD_RESOURCES_TAB).first().click();
      const prodTable = page.locator(E.CLOUD_RESOURCE_ENVIRONMENTS).nth(0);
      const prodRows = prodTable.locator('tbody tr');

      await page.locator(E.ADD_CLOUD_RESOURCE_INPUTS).first().locator('xpath=./ancestor::p-autocomplete//button').first().click();
      await page.locator(E.resourceTypeOption('Azure Data Factory')).click();
      const form = page.locator(E.AZURE_RESOURCE_FORM);
      const dataFactoryDialogDescription =
        "Selecting Azure Data Factory prompts the 'Azure Data Factory - Prod' dialog with the AzureDataLakeStorage and Instance fields";
      await expect(page.locator(E.MEMBER_DIALOG_TITLE), dataFactoryDialogDescription).toHaveText('Azure Data Factory - Prod');
      await expect(form.getByText('AzureDataLakeStorage', { exact: true }), dataFactoryDialogDescription).toBeVisible();
      await expect(form.locator("xpath=.//label[contains(normalize-space(),'Instance')]"), dataFactoryDialogDescription).toBeVisible();

      const dataLakeSelect = page.locator(E.DATA_LAKE_STORAGE_SELECT);
      const dataLakeOptions = (await dataLakeSelect.locator('option').allTextContents()).map((t) => t.trim());
      const dataLakeOption = dataLakeOptions.find((t) => t.includes(DATA_LAKE_NAME)) ?? dataLakeOptions.find((t) => t !== '' && !t.startsWith('--'));
      if (!dataLakeOption) throw new Error('No AzureDataLakeStorage option is available in the Azure Data Factory dialog.');
      await dataLakeSelect.selectOption({ label: dataLakeOption });
      await page.locator(E.DATA_FACTORY_INSTANCE_SELECT).selectOption({ index: 1 });
      await page.locator(E.DIALOG_SAVE_BUTTON).first().click();
      await expect(form, 'Azure Data Factory - Prod dialog closes after Save').toBeHidden();

      const dataFactoryRow = prodRows.filter({ hasText: 'Azure Data Factory' }).first();
      const dataFactoryDescription = `Prod lists the Azure Data Factory '${DATA_FACTORY_NAME}' with the dependency '${DATA_LAKE_NAME} (AzureDataLakeStorage)'`;
      await expect(dataFactoryRow, dataFactoryDescription).toBeVisible();
      await expect(dataFactoryRow, dataFactoryDescription).toContainText(DATA_FACTORY_NAME);
      await expect(dataFactoryRow, dataFactoryDescription).toContainText(/vac20cngasa201cTBD\s*\(\s*AzureDataLakeStorage\s*\)/);
      await expect(prodRows.filter({ hasText: 'Azure Data Lake Storage' }), dataFactoryDescription).not.toHaveCount(0);
      await expect(prodRows.filter({ hasText: 'Azure Databricks' }), dataFactoryDescription).not.toHaveCount(0);

      const openChildMenu = async () => {
        await dataFactoryRow.locator("xpath=.//button[contains(normalize-space(.),'Add')]").first().click();
      };
      await openChildMenu();
      const childMenuDescription = 'The Add menu on Azure Data Factory offers the Azure Linked Service and Azure SHIR Service child resources';
      await expect(page.locator(E.childResourceMenuItem('Azure Linked Service')).first(), childMenuDescription).toBeVisible();
      await expect(page.locator(E.childResourceMenuItem('Azure SHIR Service')).first(), childMenuDescription).toBeVisible();

      await page.locator(E.childResourceMenuItem('Azure Linked Service')).first().click();
      const resourceDialog = page.locator(E.RESOURCE_DIALOG).first();
      const linkedServiceDialogDescription = `The 'Azure Linked Service - Prod' dialog shows AzureDataFactory ${DATA_FACTORY_NAME}`;
      await expect(resourceDialog, linkedServiceDialogDescription).toContainText('Azure Linked Service - Prod');
      await expect(resourceDialog, linkedServiceDialogDescription).toContainText('AzureDataFactory');
      await expect(resourceDialog.getByRole('textbox').first(), linkedServiceDialogDescription).toHaveValue(DATA_FACTORY_NAME);
      await page.locator(E.DIALOG_SAVE_BUTTON).first().click();
      await expect(resourceDialog, 'Azure Linked Service dialog closes after Save').toBeHidden();
      await expect(
        prodRows.filter({ hasText: LINKED_SERVICE_NAME }),
        'Prod lists the Azure Linked Service child resource under Azure Data Factory',
      ).toHaveCount(1);

      await openChildMenu();
      await page.locator(E.childResourceMenuItem('Azure SHIR Service')).first().click();
      const shirDialogDescription = `The 'Azure SHIR Service - Prod' dialog shows AzureDataFactory ${DATA_FACTORY_NAME} and Default/Required as Yes`;
      await expect(resourceDialog, shirDialogDescription).toContainText('Azure SHIR Service - Prod');
      await expect(resourceDialog.getByRole('textbox').first(), shirDialogDescription).toHaveValue(DATA_FACTORY_NAME);
      await expect(resourceDialog, shirDialogDescription).toContainText('Default/Required');
      await expect
        .poll(
          () => page.locator(E.SHIR_DEFAULT_REQUIRED_SELECT).first().evaluate((el) => (el as HTMLSelectElement).selectedOptions[0]?.textContent?.trim() ?? ''),
          shirDialogDescription,
        )
        .toBe('Yes');
      await page.locator(E.DIALOG_SAVE_BUTTON).first().click();
      await expect(resourceDialog, 'Azure SHIR Service dialog closes after Save').toBeHidden();

      const childDescription = `Prod lists the Azure Linked Service '${LINKED_SERVICE_NAME}' and Azure SHIR Service '${SHIR_NAME}' under Azure Data Factory`;
      const linkedServiceRow = prodRows.filter({ hasText: LINKED_SERVICE_NAME }).first();
      const shirRow = prodRows.filter({ hasText: SHIR_NAME }).first();
      await expect(linkedServiceRow, childDescription).toBeVisible();
      await expect(linkedServiceRow, childDescription).toContainText('Azure Linked Service');
      await expect(shirRow, childDescription).toBeVisible();
      await expect(shirRow, childDescription).toContainText('Azure SHIR Service');
      await expect(prodRows, childDescription).toHaveCount(5);

      await test.step('Add every other Prod cloud resource type with its child resources', async () => {
        await addAllExtraProdResources(page);
        aiResources = await addAllAzureAiResources(page);
        for (const prodRow of await prodRows.all()) {
          const resourceName = ((await prodRow.locator('td').nth(1).textContent()) ?? '').trim();
          const rType = ((await prodRow.locator('td').nth(2).textContent()) ?? '').trim();
          await assertPendingProdEditButton(prodRow, rType, resourceName);
        }
      });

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
        'AzureDataLakeStorage',
        DATA_FACTORY_NAME,
        'Azure Data Factory',
        LINKED_SERVICE_NAME,
        'Azure Linked Service',
        SHIR_NAME,
        'Azure SHIR Service',
        ...ALL_PROD_RESOURCE_TYPES,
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
      const submittedDescription = `Associated Tasks (${submitted.types.length}) all have status Submitted and include ${EXPECTED_COMPLETE_TASK_TYPES.join(', ')} plus a Create task per Prod resource (actual: ${describeTasks(submitted)})`;
      expect(submitted.types, submittedDescription).toEqual(expect.arrayContaining(EXPECTED_COMPLETE_TASK_TYPES));
      expect(
        submitted.types.filter((t) => t.startsWith('CreateAzure')).length,
        submittedDescription,
      ).toBeGreaterThanOrEqual(ALL_PROD_RESOURCE_TYPES.length);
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
            return {
              complete: tasksWithStatus(tasks, 'Complete'),
              submitted: tasksWithStatus(tasks, 'Submitted'),
            };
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
      await completeCreationTasksInOrder(page, createdWorkgroupName, provisionerTaskTypes);
    });

    await test.step('Verify created workgroup details', async () => {
      await verifyCreatedWorkgroupDetails(page, createdWorkgroupName, LAUNCHPAD_EXTRA_LABEL, {
        prodResourceTypes: PARENT_PROD_RESOURCE_TYPES,
      });
    });

    await test.step('Expand, Edit and verify every Prod cloud resource and child resource', async () => {
      // The edit loop skips rows without an Edit button, so require one on every AI resource first.
      await assertAiResourceEditButtons(page, aiResources, 'Saved');
      await editAndVerifyAllProdResources(page);
    });

    await test.step('Delete workgroup and process delete request', async () => {
      ({ processedAt: deleteProcessedAt, provisionerRemovalTasks } = await deleteWorkgroupAndProcessRequest(
        page,
        createdWorkgroupName,
      ));
    });

    await test.step('Complete delete request tasks', async () => {
      await completeRemovalTasksInOrder(page, createdWorkgroupName, deleteProcessedAt, provisionerRemovalTasks);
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
