import { test, expect } from '../support/fixtures';
import { appRoute, config } from '../support/config';
import * as E from '../support/elements';
import { checkboxWrapper, tableOf } from '../support/locators';
import {
  datesAreConsistent,
  readTaskRowValues,
  toValueMap,
  VA_ACCOUNT,
  assertEditFieldValue,
  assertFieldDisplayed,
  assertPointOfContactIndicator,
  assertReviewFieldValue,
  assertValidationMessageDisplayed,
  assertWorkgroupTypeOptionDisplayed,
  clickResiliently,
  describeTasks,
  formatDate,
  nextWorkgroupSequence,
  readTaskTypesAndStatuses,
  tasksWithStatus,
  clickProcessRequest,
} from '../support/helpers';
import {
  addWorkgroupFolderResource,
  verifyWorkgroupFolderTaskOnHold,
  WORKGROUP_FOLDER_TASK,
} from '../support/flows/workgroup-folder.flow';

const EXPECTED_COMPLETE_TASK_TYPES = ['CreateWorkgroup', 'AddWorkgroupMember', 'AddWorkgroupClearance'];
const EXPECTED_TASK_TYPES = [...EXPECTED_COMPLETE_TASK_TYPES, WORKGROUP_FOLDER_TASK];

// Each attempt creates a new workgroup, so a failed run is not retried.
test.describe.configure({ retries: 0 });

test(
  "internal-onprm-wrkgrpfolder-creation.spec -> Create an Internal Workgroup with Default Environment as 'GPE' and a CreateWorkgroupFolder resource",
  {
    annotation: {
      type: 'description',
      description:
        'Create and provision an Internal workgroup with a CreateWorkgroupFolder resource, then verify its CreateWorkgroupFolder task is in Hold status.',
    },
  },
  async ({ page, wizard }) => {
    test.setTimeout(10 * 60 * 1000);
    const { next } = wizard;
    let uniqueWorkgroupName = '';
    let createdWorkgroupName = '';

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
      uniqueWorkgroupName = `Inrnlwgfldr${nextWorkgroupSequence('internalwgfldr-counter.txt')}`;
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

      const saveButton = page.locator(E.MEMBER_SAVE_BUTTON);
      await expect(saveButton, 'Save button is displayed').toBeVisible();
      await expect(saveButton, 'Save button is displayed').toBeEnabled();

      await accountInput.click();
      await accountInput.      pressSequentially('Dhavalkumar.Sakariya@va.gov', { delay: 100 });
            await expect(accountInput, 'Account field contains the typed search text').toHaveValue('Dhavalkumar.Sakariya@va.gov');
      const accountOptions = page.locator(E.MEMBER_ACCOUNT_OPTIONS);
      const expectedAccount = 'Sakariya, Dhavalkumar - VA\\OITTAMSAKARD, Dhavalkumar.Sakariya@va.gov';
      // The number of matching accounts differs per environment, so wait for the requested one rather than a fixed count.
      const requestedAccountOption = accountOptions.filter({ hasText: expectedAccount });
      await expect(
        requestedAccountOption,
        'Account search displays the requested VA account among the matching options',
      ).toBeVisible();
      await requestedAccountOption.click();

      await page.locator(E.MEMBER_POC_CHECKBOX_TARGET).click();
      await expect(pocCheckbox, 'Is Point of Contact is selected').toHaveAttribute('aria-checked', 'true');
      await expect(resourceCheckbox, 'Has permission to resources is selected').toHaveAttribute('aria-checked', 'true');

      await saveButton.click();
      await expect(memberDialog).toBeHidden();
      const savedMemberRow = page.locator(E.SAVED_MEMBER_ROW).first();
      const savedMemberDescription = 'Saved member row displays Sakariya, Dhavalkumar, VA account, and email';
      await expect(savedMemberRow, savedMemberDescription).toBeVisible();
      for (const text of ['Sakariya, Dhavalkumar', 'VA\\OITTAMSAKARD', 'Dhavalkumar.Sakariya@va.gov']) {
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
      await expect(
        page.locator(E.ONPREM_NO_RESOURCES_MESSAGE).first(),
        'Permissioned Resources displays no resources by default',
      ).toBeVisible();

      await addWorkgroupFolderResource(page);

      const addedFolderRow = page.locator(E.ADDED_WORKGROUP_FOLDER_ROW).first();
      const folderRowDescription = 'Permissioned Resources lists the added Type WorkgroupFolder with a Cancel button';
      await expect(addedFolderRow, folderRowDescription).toBeVisible();
      await expect(tableOf(addedFolderRow), folderRowDescription).toContainText('Resource');
      await expect(tableOf(addedFolderRow), folderRowDescription).toContainText('Type');
      await expect(addedFolderRow.locator(E.buttonText('Cancel')), folderRowDescription).toBeEnabled();

      await page.locator(E.UTILITY_ACCOUNTS_BUTTON).first().click();
      await expect(page.locator(E.UTILITY_ACCOUNTS_HEADING).first(), 'Utility Accounts page is displayed').toBeVisible();
      await expect(
        page.locator(E.REVIEW_NO_UTILITY_ACCOUNTS).first(),
        "Utility Accounts displays 'No Utility Accounts found'",
      ).toBeVisible();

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
      await assertReviewFieldValue(page, 'secondEnvironment', '');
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
      await expect(reviewedMemberRow, reviewedMemberDescription).toBeVisible();
      for (const text of ['Sakariya, Dhavalkumar', 'VA\\OITTAMSAKARD', 'Dhavalkumar.Sakariya@va.gov']) {
        await expect(reviewedMemberRow, reviewedMemberDescription).toContainText(text);
      }
      await assertPointOfContactIndicator(reviewedMemberRow, reviewedMemberDescription);

      const reviewedFolderRow = page.locator(E.REVIEW_WORKGROUP_FOLDER_ROW).first();
      const reviewedFolderDescription = 'Review Changes lists the Permissioned Resource with Type WorkgroupFolder';
      await expect(reviewedFolderRow, reviewedFolderDescription).toBeVisible();
      await expect(tableOf(reviewedFolderRow), reviewedFolderDescription).toContainText('Resource');
      await expect(tableOf(reviewedFolderRow), reviewedFolderDescription).toContainText('Type');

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
      await expect(page).toHaveURL(appRoute(/\/request\/edit\//));
      const requestDetailsTab = page.locator(E.REQUEST_DETAILS_TAB).first();
      await expect(requestDetailsTab, 'Request Details tab is displayed').toBeVisible();
      await expect(requestDetailsTab, 'Request Details tab is displayed').toHaveAttribute('aria-selected', 'true');

      const associatedTasksTab = page.locator(E.ASSOCIATED_TASKS_TAB).first();
      await associatedTasksTab.click();
      await expect(associatedTasksTab).toHaveAttribute('aria-selected', 'true');
      await expect(page.locator(E.ASSOCIATED_TASKS_TABLE).first()).toBeVisible();

      const submitted = await readTaskTypesAndStatuses(page);
      const submittedDescription = `These ${EXPECTED_TASK_TYPES.length} Associated Tasks have status Submitted: ${EXPECTED_TASK_TYPES.join(', ')} (actual: ${describeTasks(submitted)})`;
      expect([...submitted.types].sort(), submittedDescription).toEqual([...EXPECTED_TASK_TYPES].sort());
      expect(submitted.statuses, submittedDescription).toEqual(Array(EXPECTED_TASK_TYPES.length).fill('Submitted'));

      await clickProcessRequest(page);
      const processedSuccessMessage = 'The request was successfully processed.';

      const expectedComplete = [...EXPECTED_COMPLETE_TASK_TYPES].sort();
      const expectedHold = [WORKGROUP_FOLDER_TASK];
      await expect
        .poll(
          async () => {
            const tasks = await readTaskTypesAndStatuses(page);
            if (tasks.types.length !== EXPECTED_TASK_TYPES.length) return null;
            return { complete: tasksWithStatus(tasks, 'Complete'), hold: tasksWithStatus(tasks, 'Hold') };
          },
          { timeout: 120_000 },
        )
        .toEqual({ complete: expectedComplete, hold: expectedHold });
      const processed = await readTaskTypesAndStatuses(page);
      expect(
        tasksWithStatus(processed, 'Complete'),
        `These tasks are in Complete status: ${expectedComplete.join(', ')} (actual: ${describeTasks(processed)})`,
      ).toEqual(expectedComplete);
      expect(
        tasksWithStatus(processed, 'Hold'),
        `${WORKGROUP_FOLDER_TASK} is in Hold status (actual: ${describeTasks(processed)})`,
      ).toEqual(expectedHold);

      const processedRows = await readTaskRowValues(page);
      const processedValues = toValueMap(processedRows, true);
      const expectedValues: Record<string, string[]> = {
        CreateWorkgroup: [`a_${uniqueWorkgroupName}`, ''],
        AddWorkgroupMember: [VA_ACCOUNT, ''],
        AddWorkgroupClearance: ['NCDW_nonPHI', ''],
      };
      for (const [taskType, expectedValue] of Object.entries(expectedValues)) {
        expect(
          processedValues[taskType],
          `${taskType} displays the expected Relevant Param Value and Permission Object (actual=${JSON.stringify(processedValues[taskType])})`,
        ).toEqual(expectedValue);
      }
      expect(
        datesAreConsistent(processedRows, true),
        'Complete tasks display a Closed date and the Hold task displays no Assigned or Closed date',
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
      console.log(`WORKGROUP_NAME=${createdWorkgroupName}`);
      await verifyWorkgroupFolderTaskOnHold(page, createdWorkgroupName);
    });
  },
);
