import { test, expect } from './support/fixtures';
import { config } from './support/config';
import * as E from './support/elements';
import {
  assertClearanceDatasetEnabledAndSelected,
  assertDisabledDropdown,
  assertFieldDisplayed,
  assertLaunchpadTypeDisplayed,
  assertPointOfContactIndicator,
  assertValidationMessageDisplayed,
  assertWorkgroupTypeOptionDisplayed,
  clickResiliently,
  nextWorkgroupSequence,
} from './support/helpers';

test(
  'Create a HCO Launchpad Extra Workgroup with Default Environment and CDW Subscription then change it back to Launchpad type',
  {
    annotation: {
      type: 'description',
      description:
        'Create a HCO Launchpad Extra Workgroup with Default Environment and CDW Subscription then change it back to Launchpad type to make sure that Added additional resources while creating Launchpad extra option is getting removed after selection of LaunchPad type',
    },
  },
  async ({ page }) => {
    test.setTimeout(30 * 60 * 1000);
    const next = () => page.locator(E.NEXT_BUTTON).first();
    const extraRadio = () => page.locator(E.LAUNCHPAD_EXTRA_RADIO).first();
    const cloudTables = () => page.locator(E.CLOUD_RESOURCE_ENVIRONMENTS);
    let uniqueWorkgroupName = '';

    const assertClearanceNoPreselected = async (noRadio: string, question: string) => {
      await expect(page.locator(noRadio), `'${question}' is preselected as No`).toBeChecked();
    };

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

    await test.step('Basic Info (Launchpad Extra)', async () => {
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

      await extraRadio().click();
      await expect(extraRadio(), 'Launchpad Extra is selected').toBeChecked();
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
      await expect(page.locator(E.WORKGROUP_NAME_PREFIX), "Workgroup Name field has the 'a_' prefix").toBeVisible();

      const subscriptionDropdown = page.locator(E.SUBSCRIPTION_DROPDOWN);
      await subscriptionDropdown.click();
      try {
        await expect(page.locator(E.SUBSCRIPTION_OPTIONS).first()).toBeVisible({ timeout: 5_000 });
      } catch {
        await subscriptionDropdown.click();
      }
      await expect(page.locator(E.SUBSCRIPTION_OPTIONS).first()).toBeVisible();
      const subscriptionNames = (await page.locator(`${E.SUBSCRIPTION_OPTIONS}:visible`).allTextContents()).map((t) =>
        t.trim(),
      );
      expect(subscriptionNames.length === 3, `Subscription dropdown displays exactly three options (found: ${JSON.stringify(subscriptionNames)})`).toBe(true);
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
      uniqueWorkgroupName = `tstlnchpdneg${nextWorkgroupSequence('launchpad-extra-counter.txt', 9)}`;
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

      await subscriptionDropdown.click();
      await page.locator(E.subscriptionOption('CDW')).click();
      await expect(page.locator(E.SUBSCRIPTION_SELECTED_LABEL), 'CDW is selected as the subscription').toHaveText(
        'CDW',
      );
      await next().click();
    });

    await test.step('Clearances (Launchpad Extra)', async () => {
      await expect(page.locator(E.CLEARANCES_HEADING).first(), 'User is on the Clearances page').toBeVisible();
      await assertClearanceNoPreselected(E.CDW_DATA_NO_RADIO, 'Are you using CDW Data?');
      await assertClearanceNoPreselected(
        E.PATIENT_DATA_NO_RADIO,
        'Will Patient identifying data ever be written to workgroup containers?',
      );

      await page.locator(E.TERMS_AGREEMENT_CHECKBOX).click();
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
      await expect(memberDialog, 'Member dialog is displayed').toBeVisible();
      await expect(page.locator(E.MEMBER_DIALOG_TITLE), 'Member dialog is displayed').toHaveText('Member');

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
      const expectedAccount = 'Sakariya, Dhavalkumar - VA\\OITTAMSAKARD, Dhavalkumar.Sakariya@va.gov';
      const accountSearchDescription = 'Account search displays the requested VA account among three matching options';
      await expect(accountOptions, accountSearchDescription).toHaveCount(3);
      const accountTexts = (await accountOptions.allTextContents()).map((t) => t.trim());
      const accountIndex = accountTexts.indexOf(expectedAccount);
      expect(accountIndex, 'Requested account was not present in the search suggestions.').toBeGreaterThanOrEqual(0);
      const requestedAccountOption = accountOptions.nth(accountIndex);
      await expect(requestedAccountOption, accountSearchDescription).toBeVisible();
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

    await test.step('Permissioned Resources (Launchpad Extra) - add Azure Data Factory', async () => {
      await page.locator(E.PERMISSIONED_RESOURCES_BUTTON).first().click();
      await expect(
        page.locator(E.PERMISSIONED_RESOURCES_HEADING).first(),
        'Permissioned Resources tab is displayed',
      ).toBeVisible();

      await page.locator(E.CLOUD_RESOURCES_TAB).first().click();
      await expect(page.locator(E.environmentButton('Prod')).first()).toBeVisible();
      const cloudDescription = 'Cloud Resources displays Prod, PreProd, and DevTest environment tables';
      await expect(cloudTables(), cloudDescription).toHaveCount(3);
      for (const env of ['Prod', 'PreProd', 'DevTest']) {
        await expect(page.locator(E.environmentButton(env)).first(), cloudDescription).toBeVisible();
      }

      const prodRows = cloudTables().nth(0).locator('tbody tr');
      const prodDescription =
        'Prod lists Azure Data Lake Storage and Azure Databricks resources with the expected dependency';
      await expect(prodRows, prodDescription).toHaveCount(2);
      await expect(prodRows.nth(0), prodDescription).toContainText('vac20cdwasa201cTBD');
      await expect(prodRows.nth(0), prodDescription).toContainText('Azure Data Lake Storage');
      await expect(prodRows.nth(1), prodDescription).toContainText('vac20cdwbrk201cTBD');
      await expect(prodRows.nth(1), prodDescription).toContainText('Azure Databricks');
      await expect(prodRows.nth(1), prodDescription).toContainText('vac20cdwasa201cTBD');
      for (const environmentIndex of [1, 2]) {
        const description = `${environmentIndex === 1 ? 'PreProd' : 'DevTest'} has the Resource Type column and no resource entries`;
        await expect(cloudTables().nth(environmentIndex), description).toContainText('Resource Type');
        await expect(cloudTables().nth(environmentIndex).locator('tbody tr').filter({ hasNotText: 'No resources found' }), description).toHaveCount(0);
      }

      await page
        .locator(E.ADD_CLOUD_RESOURCE_INPUTS)
        .first()
        .locator('xpath=./ancestor::p-autocomplete//button')
        .first()
        .click();
      await page.locator(E.resourceTypeOption('Azure Data Factory')).click();
      const form = page.locator(E.AZURE_RESOURCE_FORM);
      await expect(page.locator(E.DATA_LAKE_STORAGE_SELECT)).toBeVisible();
      const dialogDescription =
        "Selecting Azure Data Factory prompts the 'Azure Data Factory - Prod' dialog with the AzureDataLakeStorage and Instance fields";
      await expect(page.locator(E.MEMBER_DIALOG_TITLE), dialogDescription).toHaveText('Azure Data Factory - Prod');
      await expect(form.locator("xpath=.//label[normalize-space()='AzureDataLakeStorage']"), dialogDescription).toBeVisible();
      await expect(form.locator("xpath=.//label[contains(normalize-space(),'Instance')]"), dialogDescription).toBeVisible();

      const dataLakeSelect = page.locator(E.DATA_LAKE_STORAGE_SELECT);
      const optionTexts = (await dataLakeSelect.locator('option').allTextContents()).map((t) => t.trim());
      const availableDataLakeOption = optionTexts.find((t) => t !== '' && !t.startsWith('--'));
      if (!availableDataLakeOption) {
        throw new Error('No AzureDataLakeStorage option is available in the Azure Data Factory dialog.');
      }
      await dataLakeSelect.selectOption({ label: availableDataLakeOption });
      const selectedText = await dataLakeSelect.evaluate(
        (el) => (el as HTMLSelectElement).selectedOptions[0]?.textContent?.trim() ?? '',
      );
      expect(selectedText, `AzureDataLakeStorage '${availableDataLakeOption}' is selected`).toBe(
        availableDataLakeOption,
      );

      await page.locator(E.DATA_FACTORY_INSTANCE_SELECT).selectOption({ index: 1 });

      await page.locator(E.DIALOG_SAVE_BUTTON).first().click();
      await expect(form, 'Azure Data Factory - Prod dialog closes after Save').toBeHidden();

      const dataFactoryRow = page.locator(E.DATA_FACTORY_ROW).first();
      const updatedProdRows = cloudTables().nth(0).locator('tbody tr');
      const dataFactoryDescription =
        "Prod lists the new Azure Data Factory resource 'vac20cdwadf201cTBD' with the dependency 'vac20cdwasa201cTBD (AzureDataLakeStorage)' alongside the existing resources";
      await expect(dataFactoryRow, dataFactoryDescription).toBeVisible();
      await expect(updatedProdRows, dataFactoryDescription).toHaveCount(3);
      await expect(dataFactoryRow, dataFactoryDescription).toContainText('vac20cdwadf201cTBD');
      await expect(dataFactoryRow, dataFactoryDescription).toContainText('Azure Data Factory');
      await expect(dataFactoryRow, dataFactoryDescription).toContainText(
        /vac20cdwasa201cTBD\s*\(\s*AzureDataLakeStorage\s*\)/,
      );
      await expect(updatedProdRows.filter({ hasText: 'Azure Data Lake Storage' }), dataFactoryDescription).not.toHaveCount(0);
      await expect(updatedProdRows.filter({ hasText: 'Azure Databricks' }), dataFactoryDescription).not.toHaveCount(0);
    });

    await test.step('Navigate back to Basic Info', async () => {
      await page.locator(E.PREVIOUS_BUTTON).first().click();
      await expect(
        page.locator(E.CLEARANCES_HEADING).first(),
        'Clicking Previous on Permissioned Resources returns the user to the Clearances page',
      ).toBeVisible();
      await assertClearanceNoPreselected(E.CDW_DATA_NO_RADIO, 'Are you using CDW Data?');
      await assertClearanceNoPreselected(
        E.PATIENT_DATA_NO_RADIO,
        'Will Patient identifying data ever be written to workgroup containers?',
      );
      await expect(
        page.locator(E.TERMS_AGREEMENT_CHECKED_INPUT),
        "'I agree with terms and conditions' remains selected on the Clearances page",
      ).toHaveAttribute('aria-checked', 'true');

      await page.locator(E.PREVIOUS_BUTTON).first().click();
      await expect(
        page.locator(E.BASIC_INFO_HEADING).first(),
        'Clicking Previous on Clearances returns the user to the Basic Info page',
      ).toBeVisible();
      const retained =
        'Basic Info retains Launchpad Extra, Secondary Environment None, and the entered Workgroup Name and Subscription';
      await expect(extraRadio(), retained).toBeChecked();
      await expect(page.locator(E.SECONDARY_ENVIRONMENT_SELECTED_LABEL), retained).toHaveText('None');
      await expect(page.locator(E.WORKGROUP_NAME_INPUT), retained).toHaveValue(uniqueWorkgroupName);
      await expect(page.locator(E.SUBSCRIPTION_SELECTED_LABEL), retained).toHaveText('CDW');
    });

    await test.step('Change to Launchpad type', async () => {
      await page.locator(E.LAUNCHPAD_RADIO).click();
      await expect(page.locator(E.LAUNCHPAD_RADIO), 'Launchpad is selected').toBeChecked();
      const description = 'Selecting Launchpad disables the Secondary Environment dropdown, which stays None';
      await assertDisabledDropdown(page, E.SECONDARY_ENVIRONMENT_DROPDOWN, description);
      await expect(page.locator(E.SECONDARY_ENVIRONMENT_SELECTED_LABEL), description).toHaveText('None');

      await next().click();
      await expect(
        page.locator(E.CLEARANCES_HEADING).first(),
        'Clicking Next with Launchpad selected lands the user on the Clearances page',
      ).toBeVisible();
      await expect(
        page.locator(E.CDW_DATA_YES_RADIO),
        "'Are you using CDW Data?' is selected as Yes by default",
      ).toBeChecked();
      await assertClearanceDatasetEnabledAndSelected(
        page,
        'CDW SQL Datasets: Basic Read Access (CDW_Full)',
        E.CDW_FULL_CHECKBOX,
      );
      await assertClearanceDatasetEnabledAndSelected(
        page,
        'CDW SQL Datasets: Privileged Read Patient Access (CDW_SPatient)',
        E.CDW_SPATIENT_CHECKBOX,
      );
      await assertClearanceDatasetEnabledAndSelected(
        page,
        'CDW SQL Datasets: Staff Real SSN Access (CDW_SStaff)',
        E.CDW_SSTAFF_CHECKBOX,
      );

      await next().click();
      await expect(
        page.locator(E.MEMBERS_HEADING).first(),
        'Clicking Next on Clearances lands the user on the Members page',
      ).toBeVisible();
    });

    await test.step('Permissioned Resources (Launchpad) - added resources removed', async () => {
      await page.locator(E.PERMISSIONED_RESOURCES_BUTTON).first().click();
      await expect(page.locator(E.PERMISSIONED_RESOURCES_HEADING).first()).toBeVisible();
      await expect(page.locator(E.environmentButton('Prod')).first()).toBeVisible();
      const cloudDescription = 'Cloud Resources displays the Prod, PreProd, and DevTest environment tables';
      await expect(cloudTables(), cloudDescription).toHaveCount(3);
      for (const env of ['Prod', 'PreProd', 'DevTest']) {
        await expect(page.locator(E.environmentButton(env)).first(), cloudDescription).toBeVisible();
      }

      const notEditable =
        'Prod, PreProd, and DevTest are not editable: no Add Cloud Resource dropdowns or Cancel buttons';
      await expect(page.locator(`${E.ADD_CLOUD_RESOURCE_INPUTS}:visible`), notEditable).toHaveCount(0);
      await expect(
        cloudTables().locator("xpath=.//button[normalize-space()='Cancel']").locator('visible=true'),
        notEditable,
      ).toHaveCount(0);

      const prodRows = cloudTables().nth(0).locator('tbody tr');
      const removedDescription =
        'The previously added Azure Data Factory resource is removed and Prod lists only Azure Data Lake Storage and Azure Databricks';
      await expect(prodRows, removedDescription).toHaveCount(2);
      await expect(cloudTables().nth(0), removedDescription).not.toContainText('Azure Data Factory');
      await expect(cloudTables().nth(0), removedDescription).not.toContainText('vac20cdwadf201cTBD');
      await expect(prodRows.nth(0), removedDescription).toContainText('vac20cdwasa201cTBD');
      await expect(prodRows.nth(0), removedDescription).toContainText('Azure Data Lake Storage');
      await expect(prodRows.nth(1), removedDescription).toContainText('vac20cdwbrk201cTBD');
      await expect(prodRows.nth(1), removedDescription).toContainText('Azure Databricks');
      await expect(prodRows.nth(1), removedDescription).toContainText(
        /vac20cdwasa201cTBD\s*\(\s*AzureDataLakeStorage\s*\)/,
      );
      for (const environmentIndex of [1, 2]) {
        await expect(
          cloudTables().nth(environmentIndex).locator('tbody tr').filter({ hasNotText: 'No resources found' }),
          `${environmentIndex === 1 ? 'PreProd' : 'DevTest'} has no resource entries`,
        ).toHaveCount(0);
      }
    });
  },
);
