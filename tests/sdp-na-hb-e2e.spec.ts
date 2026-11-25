import { Page } from '@playwright/test';
import { test, expect } from './support/fixtures';
import { appRoute, config } from './support/config';
import * as E from './support/elements';
import {
  datesAreConsistent,
  INTERNAL_HB_ASSIGNED_TASK_TYPES,
  INTERNAL_HB_DEFAULT_ENVIRONMENT_SAVED_LABEL,
  INTERNAL_HB_SECONDARY_ENVIRONMENT_LABEL,
  readTaskRowValues,
  toValueMap,
  valuesMatch,
  VA_ACCOUNT,
  waitForInternalHbJiraGeneration,
  assertEditFieldValue,
  assertFieldDisplayed,
  assertLaunchpadTypeDisplayed,
  assertPointOfContactIndicator,
  assertProvisionerTaskStatus,
  assertReviewFieldValue,
  assertValidationMessageDisplayed,
  assertWorkgroupTypeOptionDisplayed,
  clickResiliently,
  completeDeleteRequestTasks,
  completeProvisionerTask,
  describeTasks,
  filterProvisionerTasks,
  findWorkgroupTaskRows,
  formatDate,
  logJiraLinkSummary,
  nextWorkgroupSequence,
  readTaskTypesAndStatuses,
  reopenFilteredProvisionerTasks,
  TaskList,
  tasksWithStatus,
  verifyCreatedWorkgroupDetails,
  verifyWorkgroupNoLongerListed,
  waitForJiraDelay,
  clickProcessRequest,
} from './support/helpers';

const EXPECTED_ASSIGNED_TASK_TYPES = INTERNAL_HB_ASSIGNED_TASK_TYPES;
const DEFAULT_ENVIRONMENT_SAVED_LABEL = INTERNAL_HB_SECONDARY_ENVIRONMENT_LABEL;
const SECONDARY_ENVIRONMENT_LABEL = INTERNAL_HB_DEFAULT_ENVIRONMENT_SAVED_LABEL;
const waitForJiraGeneration = waitForInternalHbJiraGeneration;

async function deleteWorkgroupAndProcessRequest(page: Page, workgroupName: string): Promise<number> {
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

  const expectedTaskTypes = [
    'DeleteWorkgroup',
    'RemoveWorkgroupClearance',
    'RemoveWorkgroupMember',
    'RemoveWorkgroupDatabase',
    'RemoveAzureDataLakeStorage',
    'RemovePersonaGroup',
    'RemovePersonaMembership',
  ];
  await expect
    .poll(async () => (await readTaskTypesAndStatuses(page)).types.length)
    .toBe(expectedTaskTypes.length);
  const submitted = await readTaskTypesAndStatuses(page);
  const submittedDescription =
    'These seven Associated Tasks have status Submitted: DeleteWorkgroup, RemoveWorkgroupClearance, RemoveWorkgroupMember, RemoveWorkgroupDatabase, RemoveAzureDataLakeStorage, RemovePersonaGroup, and RemovePersonaMembership';
  expect([...submitted.types].sort(), submittedDescription).toEqual([...expectedTaskTypes].sort());
  expect(submitted.statuses.every((status) => status === 'Submitted'), submittedDescription).toBe(true);

  const deletePersonaGroup = `VA-AZURE-VDW-${workgroupName.replace(/_/g, '-')}-Publishers`;
  const databaseName = `VHACDWA01.${workgroupName}`;
  const deleteTaskValues = toValueMap(await readTaskRowValues(page), false);
  expect(
    valuesMatch(
      deleteTaskValues,
      {
        DeleteWorkgroup: [workgroupName, ''],
        RemoveWorkgroupClearance: ['NCDW_nonPHI', ''],
        RemoveWorkgroupMember: [VA_ACCOUNT, ''],
        RemoveWorkgroupDatabase: [databaseName, databaseName],
        RemovePersonaGroup: [deletePersonaGroup, deletePersonaGroup],
        RemovePersonaMembership: ['', `${deletePersonaGroup}_${VA_ACCOUNT}`],
      },
      'RemoveAzureDataLakeStorage',
    ),
    `Delete request tasks display the expected Relevant Param Value and Permission Object (actual=${JSON.stringify(deleteTaskValues)})`,
  ).toBe(true);

  await clickProcessRequest(page);
  const deleteProcessedAt = Date.now();
  const expectedAssigned = [
    'DeleteWorkgroup',
    'RemoveWorkgroupDatabase',
    'RemoveAzureDataLakeStorage',
    'RemovePersonaGroup',
  ].sort();
  const expectedComplete = ['RemoveWorkgroupClearance', 'RemoveWorkgroupMember', 'RemovePersonaMembership'].sort();
  let lastSeen: TaskList = { types: [], statuses: [] };
  let processedAsExpected: boolean;
  try {
    await expect
      .poll(
        async () => {
          lastSeen = await readTaskTypesAndStatuses(page);
          return {
            assigned: tasksWithStatus(lastSeen, 'Assigned'),
            complete: tasksWithStatus(lastSeen, 'Complete'),
          };
        },
        { timeout: 30_000 },
      )
      .toEqual({ assigned: expectedAssigned, complete: expectedComplete });
    processedAsExpected = true;
  } catch {
    processedAsExpected = false;
  }
  expect(
    processedAsExpected,
    `After Process: DeleteWorkgroup, RemoveWorkgroupDatabase, RemoveAzureDataLakeStorage, and RemovePersonaGroup are Assigned; RemoveWorkgroupClearance, RemoveWorkgroupMember, and RemovePersonaMembership are Complete (actual: ${describeTasks(lastSeen)})`,
  ).toBe(true);

  const processedRows = await readTaskRowValues(page);
  const processedDeleteValues = toValueMap(processedRows, false);
  const processedPersonaMembership = `${deletePersonaGroup}_${VA_ACCOUNT}`;
  expect(
    valuesMatch(
      processedDeleteValues,
      {
        DeleteWorkgroup: [workgroupName, ''],
        RemoveWorkgroupClearance: ['NCDW_nonPHI', ''],
        RemoveWorkgroupMember: [VA_ACCOUNT, ''],
        RemoveWorkgroupDatabase: [databaseName, databaseName],
        RemovePersonaGroup: [deletePersonaGroup, deletePersonaGroup],
        RemovePersonaMembership: [processedPersonaMembership, processedPersonaMembership],
      },
      'RemoveAzureDataLakeStorage',
    ),
    `After Process, delete tasks display the expected Relevant Param Value and Permission Object (actual=${JSON.stringify(processedDeleteValues)})`,
  ).toBe(true);
  const deleteTaskDates = processedRows.map(
    (r) => `${r.type} [${r.status}, assigned='${r.assignedAt}', closed='${r.closedAt}']`,
  );
  expect(
    datesAreConsistent(processedRows),
    `Complete delete tasks display a Closed date and Assigned tasks display an Assigned date with no Closed date (actual: [${deleteTaskDates.join(', ')}])`,
  ).toBe(true);
  return deleteProcessedAt;
}

test(
  "sdp-na-hb-e2e.spec -> Create and Delete an SDP Operations Workgroup with Launchpad Type as 'Not Applicable', Default Environment as 'AZEVIP' and Secondary Environment as 'GPE' and CXI (VDW) Subscription then Delete this Workgroup",
  {
    annotation: {
      type: 'description',
      description:
        'Create and provision an SDP Operations workgroup, then verify its management details, member, environments, and permissioned resources.',
    },
  },
  async ({ page }) => {
    test.setTimeout(40 * 60 * 1000);
    const next = () => page.locator(E.NEXT_BUTTON).first();
    let uniqueWorkgroupName = '';
    let createdWorkgroupName = '';
    let requestProcessedAt = 0;
    let deleteProcessedAt = 0;
    await test.step('Home page', async () => {
      await page.goto(process.env.BASE_URL ?? config.baseUrl);
      await expect(page).toHaveTitle(config.expectedTitle);
      expect(page.url(), 'Home page URL is correct').toContain(config.expectedPath);
      await expect(page.locator(E.HOME_BODY), 'BaseCamp home page body is displayed').toBeVisible();
    });

    await test.step('Manage Workgroups and Add Workgroup', async () => {
      if (!page.url().includes(config.workgroupsPath)) {
        const homeUrl = page.url();
        await page.getByText('Manage Workgroups', { exact: true }).click();
        await expect(page).not.toHaveURL(homeUrl);
      }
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
      await page.locator(E.workgroupTypeOption('SDP Operations')).click();
      await expect(
        page.locator(E.WORKGROUP_TYPE_SELECTED_LABEL),
        'SDP Operations is selected as the Workgroup Type',
      ).toContainText('SDP Operations');
      const launchpadTypeDescription = 'Launchpad Type is displayed with Not Applicable selected by default';
      await assertLaunchpadTypeDisplayed(page);
      await expect(page.locator(E.NOT_APPLICABLE_RADIO), launchpadTypeDescription).toBeChecked();

      await assertFieldDisplayed(page, 'Workgroup Type', E.WORKGROUP_TYPE_DROPDOWN);
      await assertFieldDisplayed(page, 'Default Environment', E.DEFAULT_ENVIRONMENT_DROPDOWN);
      await assertFieldDisplayed(page, 'VA Sponsor', E.VA_SPONSOR_DROPDOWN);
      await assertFieldDisplayed(page, 'VA Sponsor Description', E.VA_SPONSOR_DESCRIPTION);

      await page.locator(E.DEFAULT_ENVIRONMENT_DROPDOWN).click();
      await clickResiliently(page, E.environmentOption('AZEVIP'));
      await expect(page.locator(E.DEFAULT_ENVIRONMENT_SELECTED_LABEL), 'Default Environment is AZEVIP').toContainText(
        'AZEVIP',
      );

      await page.locator(E.SECONDARY_ENVIRONMENT_DROPDOWN).click();
      await clickResiliently(page, E.environmentOption('GPE'));
      await page.locator(E.CONSULTATION_NO_BUTTON).first().click();
      await expect(page.locator(E.CONSULTATION_NO_BUTTON)).toHaveCount(0);
      await expect(
        page.locator(E.SECONDARY_ENVIRONMENT_SELECTED_LABEL),
        `Secondary Environment is ${SECONDARY_ENVIRONMENT_LABEL}`,
      ).toContainText(SECONDARY_ENVIRONMENT_LABEL);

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

      const subscriptionDropdown = page.locator(E.SUBSCRIPTION_DROPDOWN);
      await subscriptionDropdown.click();
      await expect(page.locator(E.SUBSCRIPTION_OPTIONS).first()).toBeVisible();
      const subscriptionOptions = page.locator(`${E.SUBSCRIPTION_OPTIONS}:visible`);
      const subscriptionNames = (await subscriptionOptions.allTextContents()).map((t) => t.trim());
      const expectedSubscriptions =       ['CNG', 'SDP', 'CXI (VDW)', 'KSS'];
            expect(subscriptionNames.length === 4, 'Subscription dropdown displays exactly four options').toBe(true);
      expect(
        expectedSubscriptions.every((n) => subscriptionNames.includes(n)),
              'Subscription dropdown displays CNG, SDP, CXI (VDW), and KSS',
      ).toBe(true);
      for (const subscription of expectedSubscriptions) {
        expect(subscriptionNames, `Subscription option ${subscription} is displayed`).toContain(subscription);
      }

      await next().click();
      await assertValidationMessageDisplayed(page, E.VA_SPONSOR_DESCRIPTION_ERROR);
      await assertValidationMessageDisplayed(page, E.WORKGROUP_NAME_ERROR);
      await assertValidationMessageDisplayed(page, E.WORKGROUP_DESCRIPTION_ERROR);
      await assertValidationMessageDisplayed(page, E.SUBSCRIPTION_ERROR);

      const sponsorDescriptionField = page.locator(E.VA_SPONSOR_DESCRIPTION);
      await sponsorDescriptionField.fill('Automation Test');
      uniqueWorkgroupName = `SDPNAHB${nextWorkgroupSequence('sdpnahb-counter.txt')}`;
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

      const cxiOption = page.locator(E.subscriptionOption('CXI (VDW)')).first();
      // Clicking the trigger toggles the overlay, so only click when the options are not already showing.
      await expect(async () => {
        if (!(await cxiOption.isVisible())) await subscriptionDropdown.click();
        await expect(cxiOption).toBeVisible({ timeout: 3000 });
      }).toPass({ timeout: 30_000 });
      await cxiOption.click();
      await expect(
        page.locator(E.SUBSCRIPTION_SELECTED_LABEL),
        'CXI (VDW) is selected as the subscription',
      ).toHaveText('CXI (VDW)');
      await next().click();
    });

    await test.step('Clearances', async () => {
      await expect(page.locator(E.CLEARANCES_HEADING).first(), 'User is on the Clearances page').toBeVisible();
      const cdwDescription = "'Are you using CDW Data?' is selected as No by default";
      await expect(page.locator(E.CDW_DATA_NO_RADIO), cdwDescription).toBeChecked();
      await expect(page.locator(E.CDW_DATA_YES_RADIO), cdwDescription).not.toBeChecked();
      const cdwDisabledDescription = "'Are you using CDW Data?' Yes and No options are disabled";
      await expect(page.locator(E.CDW_DATA_YES_RADIO), cdwDisabledDescription).toBeDisabled();
      await expect(page.locator(E.CDW_DATA_NO_RADIO), cdwDisabledDescription).toBeDisabled();
      const patientDescription =
        "'Will Patient identifying data ever be written to workgroup containers?' is selected as No by default";
      await expect(page.locator(E.PATIENT_DATA_NO_RADIO), patientDescription).toBeChecked();
      await expect(page.locator(E.PATIENT_DATA_YES_RADIO), patientDescription).not.toBeChecked();
      const patientEnabledDescription =
        "'Will Patient identifying data ever be written to workgroup containers?' Yes and No options are selectable";
      await expect(page.locator(E.PATIENT_DATA_YES_RADIO), patientEnabledDescription).toBeEnabled();
      await expect(page.locator(E.PATIENT_DATA_NO_RADIO), patientEnabledDescription).toBeEnabled();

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
      await expect(accountInput, accountDescription).toHaveAttribute('placeholder', 'Start typing...Lastname, Firstname');

      const pocCheckbox = page.locator(E.MEMBER_POC_CHECKBOX);
      const pocDescription = 'Is Point of Contact checkbox and description are displayed and unchecked by default';
      await expect(
        memberDialog.getByText('Is Point of Contact', { exact: true }),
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
        memberDialog.getByText('Has permission to resources', { exact: true }),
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

      await accountInput.pressSequentially('Sakariya');
      const accountOptions = page.locator(E.MEMBER_ACCOUNT_OPTIONS);
      const expectedAccount = 'Sakariya, Dhavalkumar - VA\\OITTAMSAKARD, Dhavalkumar.Sakariya@va.gov';
      // The number of matching accounts differs per environment, so wait for the requested one rather than a fixed count.
      const requestedAccountOption = accountOptions.filter({ hasText: expectedAccount });
      await expect(
        requestedAccountOption,
        'Account search displays the requested VA account among the matching options',
      ).toBeVisible();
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

      for (const environmentIndex of [0, 1, 2]) {
        const environmentLabel = ['Prod', 'PreProd', 'DevTest'][environmentIndex];
        const description = `${environmentLabel} has the Name, Resource Type and Dependency columns and no resources are added by default`;
        for (const column of ['Name', 'Resource Type', 'Dependency']) {
          await expect(cloudTables.nth(environmentIndex), description).toContainText(column);
        }
        await expect(cloudTables.nth(environmentIndex).locator('tbody tr').filter({ hasNotText: 'No resources found' }), description).toHaveCount(0);
      }

      const environmentNames = ['Prod', 'PreProd', 'DevTest'];
      const addResourceInputs = page.locator(E.ADD_CLOUD_RESOURCE_INPUTS);
      const addInputDescription = 'Each of Prod, PreProd, and DevTest has an enabled Add Cloud Resource input';
      await expect(addResourceInputs, addInputDescription).toHaveCount(environmentNames.length);
      for (const input of await addResourceInputs.all()) {
        await expect(input, addInputDescription).toBeVisible();
        await expect(input, addInputDescription).toBeEditable();
      }
      const addResourceDropdownButton = (index: number) =>
        addResourceInputs.nth(index).locator('xpath=./ancestor::p-autocomplete[1]').locator('button').first();
      for (let i = 0; i < environmentNames.length; i++) {
        const description = `Add Cloud Resource dropdown for Environment - ${environmentNames[i]} is enabled`;
        await expect(addResourceDropdownButton(i), description).toBeVisible();
        await expect(addResourceDropdownButton(i), description).toBeEnabled();
      }

      await addResourceDropdownButton(0).click();
      await clickResiliently(page, E.resourceTypeOption('Azure Data Lake Storage'));
      const dataLakeDialog = page.locator(E.DATA_LAKE_PROD_DIALOG).first();
      await expect(dataLakeDialog, 'Azure Data Lake Storage - Prod dialog is displayed').toBeVisible();
      // A Save click during the dialog's opening animation can be ignored, so retry until the dialog closes.
      for (let attempt = 1; attempt <= 3; attempt++) {
        await page.locator(E.DATA_LAKE_PROD_SAVE_BUTTON).first().click();
        try {
          await expect(dataLakeDialog).toBeHidden({ timeout: 10_000 });
          break;
        } catch (e) {
          if (attempt === 3) throw e;
        }
      }
      await expect(dataLakeDialog, 'Azure Data Lake Storage - Prod dialog is closed after clicking Save').toBeHidden();

      const prodRowDescription =
        'Prod lists vac20vdwasa201pTBD (or the AzureDataLakeStorage1 placeholder) as an Azure Data Lake Storage resource with a Cancel button';
      const addedProdRow = page.locator(E.ADDED_PROD_RESOURCE_ROW).first();
      await expect(addedProdRow, prodRowDescription).toBeVisible();
      // The unsaved row shows a placeholder name until the suggested name is resolved.
      await expect(addedProdRow, prodRowDescription).toContainText(/vac20vdwasa201[pc]TBD|AzureDataLakeStorage1/);
      await expect(addedProdRow, prodRowDescription).toContainText('Azure Data Lake Storage');
      await expect(addedProdRow.locator(E.buttonText('Cancel')), prodRowDescription).toBeEnabled();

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

      const onPremSelect = page.locator(E.ONPREM_ACTION_SELECT).first();
      await expect(onPremSelect, 'OnPrem Resources displays the new action dropdown').toBeVisible();
      await expect(onPremSelect, 'OnPrem Resources displays the new action dropdown').toBeEnabled();
      await onPremSelect.selectOption({ label: 'CreateWorkgroupDatabase' });

      const databaseDialog = page.locator(E.WORKGROUP_DATABASE_DIALOG).first();
      await expect(databaseDialog, 'CreateWorkgroupDatabase dialog is displayed').toBeVisible();
      const maxDbSize = page.locator(E.MAX_DB_SIZE_INPUT);
      await expect(maxDbSize).toBeVisible();
      await maxDbSize.fill('1');
      await expect(maxDbSize, 'Max DB Size (GB) is changed to 1').toHaveValue('1');
      await page.locator(E.WORKGROUP_DATABASE_SAVE_BUTTON).first().click();
      await expect(
        databaseDialog,
        'CreateWorkgroupDatabase dialog is closed after clicking Save',
      ).toBeHidden();
      const addedDatabaseRow = page.locator(E.ADDED_ONPREM_DATABASE_ROW).first();
      const databaseRowDescription = 'OnPrem Resources lists the added Type WorkgroupDatabase with a Cancel button';
      await expect(addedDatabaseRow, databaseRowDescription).toBeVisible();
      await expect(
        addedDatabaseRow.locator(E.buttonText('Cancel')),
        databaseRowDescription,
      ).toBeEnabled();

      await page.locator(E.UTILITY_ACCOUNTS_BUTTON).first().click();
      await expect(page.locator(E.UTILITY_ACCOUNTS_HEADING).first(), 'Utility Accounts page is displayed').toBeVisible();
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
      const readUtilityHeaders = async () =>
        (await page.locator(E.UTILITY_ACCOUNTS_HEADERS).allInnerTexts())
          .map((t) => t.replace(/\s+/g, ' ').trim())
          .filter((t) => t !== '');
      await expect.poll(readUtilityHeaders).toHaveLength(expectedUtilityHeaders.length);
      const actualUtilityHeaders = await readUtilityHeaders();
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

      await assertReviewFieldValue(page, 'workgroupType', 'SDP Operations');
      await assertReviewFieldValue(page, 'defaultEnvironment', 'AZEVIP');
      await assertReviewFieldValue(page, 'secondEnvironment', 'GPE');
      await assertReviewFieldValue(page, 'vaSponsor', 'a');
      await assertReviewFieldValue(page, 'vaSponsorDescription', 'Automation Test');
      await assertReviewFieldValue(page, 'workgroupName', `a_${uniqueWorkgroupName}`);
      await assertReviewFieldValue(page, 'workgroupDescription', 'Test');
      await assertReviewFieldValue(page, 'azeSubscription', 'VDW');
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
        'Review Changes lists the selected member account, point-of-contact status, Publisher persona, and email';
      await expect(reviewedMemberRow, reviewedMemberDescription).toBeVisible();
      for (const text of ['Sakariya, Dhavalkumar', 'VA\\OITTAMSAKARD', 'Publisher', 'Dhavalkumar.Sakariya@va.gov']) {
        await expect(reviewedMemberRow, reviewedMemberDescription).toContainText(text);
      }
      await assertPointOfContactIndicator(reviewedMemberRow, reviewedMemberDescription);

      const reviewedCloudTables = page.locator(E.REVIEW_CLOUD_RESOURCE_TABLES);
      const reviewedCloudDescription = `Review Changes lists the Azure Data Lake Storage Prod resource and empty PreProd and DevTest tables (tables=${await reviewedCloudTables.count()})`;
      await expect(reviewedCloudTables, reviewedCloudDescription).toHaveCount(3);
      for (const text of ['Azure Data Lake Storage', /vac20vdwasa201[pc]TBD|AzureDataLakeStorage1/]) {
        await expect(reviewedCloudTables.nth(0), reviewedCloudDescription).toContainText(text);
      }
      await expect(reviewedCloudTables.nth(1).locator('tbody tr').filter({ hasNotText: 'No resources found' }), reviewedCloudDescription).toHaveCount(0);
      await expect(reviewedCloudTables.nth(2).locator('tbody tr').filter({ hasNotText: 'No resources found' }), reviewedCloudDescription).toHaveCount(0);

      await page.locator(E.REVIEW_ONPREM_RESOURCES_TAB).first().click();
      const reviewedOnPremRow = page.locator(E.REVIEW_ONPREM_DATABASE_ROW).first();
      const reviewedOnPremDescription = `Review Changes OnPrem Resources lists Resource 'a_${uniqueWorkgroupName}' with Type WorkgroupDatabase, and the Power BI LEAF Requests link`;
      await expect(reviewedOnPremRow, reviewedOnPremDescription).toBeVisible();
      const reviewedOnPremTable = reviewedOnPremRow.locator('xpath=./ancestor::table[1]');
      await expect(reviewedOnPremTable, reviewedOnPremDescription).toContainText('Resource');
      await expect(reviewedOnPremTable, reviewedOnPremDescription).toContainText('Type');
      await expect(reviewedOnPremRow.locator('td:nth-child(1)'), reviewedOnPremDescription).toHaveText(
        `a_${uniqueWorkgroupName}`,
      );
      await expect(page.locator(E.ONPREM_LEAF_REQUEST_LINK).first(), reviewedOnPremDescription).toBeVisible();

      const noneDescription =
        'Review Changes confirms there are no utility accounts or supporting documents, and shows Previous and Submit buttons';
      await expect(page.locator(E.REVIEW_NO_UTILITY_ACCOUNTS).first(), noneDescription).toBeVisible();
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

      await assertEditFieldValue(page, 'workgroupType', 'SDP Operations');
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
        'Request Details displays a blank Launchpad Type',
      ).toHaveText('');

      const associatedTasksTab = page.locator(E.ASSOCIATED_TASKS_TAB).first();
      await associatedTasksTab.click();
      await expect(associatedTasksTab).toHaveAttribute('aria-selected', 'true');
      await expect(page.locator(E.ASSOCIATED_TASKS_TABLE).first()).toBeVisible();

      const expectedTaskTypes = [
        'CreateWorkgroup',
        'AddWorkgroupMember',
        'AddPersonaMembership',
        'CreateWorkgroupDatabase',
        'CreateAzureDataLakeStorage',
        'AddWorkgroupClearance',
        'AddPersonaGroup',
      ];
      const submitted = await readTaskTypesAndStatuses(page);
      const submittedDescription = `These seven Associated Tasks have status Submitted: CreateWorkgroup, AddWorkgroupMember, AddPersonaMembership, CreateWorkgroupDatabase, CreateAzureDataLakeStorage, AddWorkgroupClearance, and AddPersonaGroup (actual=[${submitted.types.join(', ')}])`;
      expect([...submitted.types].sort(), submittedDescription).toEqual([...expectedTaskTypes].sort());
      expect(submitted.statuses, submittedDescription).toEqual(Array(7).fill('Submitted'));

      const personaGroupName = `VA-AZURE-VDW-a-${uniqueWorkgroupName}-Publishers`;
      const expectedParamValues: Record<string, string> = {
        CreateWorkgroup: `a_${uniqueWorkgroupName}`,
        AddWorkgroupMember: VA_ACCOUNT,
        AddPersonaMembership: `VAECGroupName=${personaGroupName},ADAccount=${VA_ACCOUNT}`,
        CreateWorkgroupDatabase: `DatabaseName=VHACDWA01.a_${uniqueWorkgroupName}`,
        CreateAzureDataLakeStorage: 'SuggestedName=vac20vdwasa201cTBD',
        AddWorkgroupClearance: '',
        AddPersonaGroup: personaGroupName,
      };
      const actualParamValues = Object.fromEntries(
        (await readTaskRowValues(page)).map((r) => [r.type, r.paramValue.replace(/\s+/g, '')]),
      );
      if (/^SuggestedName=(vac20vdwasa201[pc]TBD|AzureDataLakeStorage1)$/.test(actualParamValues.CreateAzureDataLakeStorage ?? '')) {
        expectedParamValues.CreateAzureDataLakeStorage = actualParamValues.CreateAzureDataLakeStorage;
      }
      expect(
        actualParamValues,
        `Associated Tasks display the expected Relevant Param Value for each Task Type (actual=${JSON.stringify(actualParamValues)})`,
      ).toEqual(expectedParamValues);

      await clickProcessRequest(page);
      requestProcessedAt = Date.now();
      const processedSuccessMessage = 'The request was successfully processed.';

      const expectedComplete = [
        'CreateWorkgroup',
        'AddWorkgroupMember',
        'AddPersonaMembership',
        'AddWorkgroupClearance',
      ].sort();
      const expectedAssigned = [...EXPECTED_ASSIGNED_TASK_TYPES].sort();
      await expect
        .poll(
          async () => {
            const tasks = await readTaskTypesAndStatuses(page);
            if (tasks.types.length !== 7) return null;
            return { complete: tasksWithStatus(tasks, 'Complete'), assigned: tasksWithStatus(tasks, 'Assigned') };
          },
          { timeout: 120_000 },
        )
        .toEqual({ complete: expectedComplete, assigned: expectedAssigned });
      const processed = await readTaskTypesAndStatuses(page);
      expect(
        tasksWithStatus(processed, 'Complete'),
        'These tasks are in Complete status: CreateWorkgroup, AddWorkgroupMember, AddPersonaMembership, and AddWorkgroupClearance',
      ).toEqual(expectedComplete);
      expect(
        tasksWithStatus(processed, 'Assigned'),
        'These tasks are in Assigned status: CreateWorkgroupDatabase, CreateAzureDataLakeStorage, and AddPersonaGroup',
      ).toEqual(expectedAssigned);

      const processedRows = await readTaskRowValues(page);
      const processedValues = toValueMap(processedRows, true);
      expect(
        valuesMatch(
          processedValues,
          {
            CreateWorkgroup: [`a_${uniqueWorkgroupName}`, ''],
            AddWorkgroupMember: [VA_ACCOUNT, ''],
            AddPersonaMembership: [
              `VAECGroupName=${personaGroupName},ADAccount=${VA_ACCOUNT}`,
              `${personaGroupName}_${VA_ACCOUNT}`,
            ],
            CreateWorkgroupDatabase: [`VHACDWA01.a_${uniqueWorkgroupName}`, `VHACDWA01.a_${uniqueWorkgroupName}`],
            AddWorkgroupClearance: ['NCDW_nonPHI', ''],
            AddPersonaGroup: [personaGroupName, personaGroupName],
          },
          'CreateAzureDataLakeStorage',
        ),
        `Processed tasks display the expected Relevant Param Value and Permission Object (actual=${JSON.stringify(processedValues)})`,
      ).toBe(true);
      expect(
        datesAreConsistent(processedRows),
        'Complete tasks display a Closed date and Assigned tasks display an Assigned date with no Closed date',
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
      const filterDescription = `Filtering by '${createdWorkgroupName}' displays the three expected Provisioner Tasks, all with Assigned status`;
      await expect(taskRows, filterDescription).toHaveCount(3);
      const filteredTypes = (await taskRows.locator('td:nth-child(5)').allTextContents()).map((t) => t.trim()).sort();
      expect(filteredTypes, filterDescription).toEqual([...EXPECTED_ASSIGNED_TASK_TYPES].sort());
      const filteredStatuses = (await taskRows.locator('td:nth-child(3)').allTextContents()).map((t) => t.trim());
      expect(filteredStatuses, filterDescription).toEqual(Array(3).fill('Assigned'));

      // Jira tickets take about five minutes to generate, so wait before completing any task.
      await waitForJiraGeneration(page, createdWorkgroupName, requestProcessedAt);
      await assertProvisionerTaskStatus(page, createdWorkgroupName, 'AddPersonaGroup', 'JiraPending');
      const flexible = { flexibleDialogSteps: true };
      await completeProvisionerTask(page, createdWorkgroupName, 'AddPersonaGroup', true, 'JiraPending', '', flexible);
      await reopenFilteredProvisionerTasks(page, createdWorkgroupName);
      await completeProvisionerTask(
        page,
        createdWorkgroupName,
        'CreateAzureDataLakeStorage',
        false,
        'Assigned',
        '',
        flexible,
      );
      await reopenFilteredProvisionerTasks(page, createdWorkgroupName);
      await completeProvisionerTask(page, createdWorkgroupName, 'CreateWorkgroupDatabase', false, 'Assigned', '', flexible);
    });

    await test.step('Verify created workgroup details', async () => {
      await verifyCreatedWorkgroupDetails(page, createdWorkgroupName, null, {
        workgroupType: 'SDP Operations',
        subscription: 'VDW',
        defaultEnvironment: DEFAULT_ENVIRONMENT_SAVED_LABEL,
        secondaryEnvironment: SECONDARY_ENVIRONMENT_LABEL,
        prodResourceTypes: ['Azure Data Lake Storage'],
        resourceNamePattern: /^vac20vdwasa201[pc]\d+$/,
        onPremDatabase: true,
        verifyCdwRadiosDisabled: true,
      });
    });

    await test.step('Delete workgroup and process delete request', async () => {
      deleteProcessedAt = await deleteWorkgroupAndProcessRequest(page, createdWorkgroupName);
    });

    await test.step('Complete delete request tasks', async () => {
      await completeDeleteRequestTasks(page, createdWorkgroupName, {
        launchpadType: '',
        jiraDelayFrom: deleteProcessedAt,
        removalTasks: ['RemoveWorkgroupDatabase', 'RemoveAzureDataLakeStorage', 'RemovePersonaGroup', 'DeleteWorkgroup'],
        jiraLinkTasks: ['RemovePersonaGroup', 'RemoveAzureDataLakeStorage'],
        awaitPersonaGroupJiraPending: true,
      });
    });

    await test.step('Verify workgroup is no longer listed', async () => {
      const workgroupDeleted = await verifyWorkgroupNoLongerListed(page, createdWorkgroupName);
      logJiraLinkSummary();
      expect(workgroupDeleted, `"${createdWorkgroupName}" workgroup created and deleted successfully`).toBe(true);
    });
  },
);
