import { Page } from '@playwright/test';
import { expect } from './fixtures';
import { HomePage } from './pages/workgroup-pages';

const WORKGROUP_TYPES = ['Research', 'Healthcare Operations', 'Internal', 'SDP Operations'];

export async function verifyNewWorkgroupBasicInfo(page: Page) {
  const home = new HomePage(page);
  await home.open();
  const workgroups = await home.openManageWorkgroups();
  const form = await workgroups.openNewWorkgroup();

  await expect(form.heading, 'New Workgroup heading is displayed').toBeVisible();
  await expect(form.basicInfoHeading, 'Basic Info section is displayed').toBeVisible();

  await form.workgroupTypeDropdown.click();
  await expect(form.workgroupTypeOptions, 'Workgroup Type dropdown displays four options').toHaveCount(WORKGROUP_TYPES.length);
  for (const name of WORKGROUP_TYPES) {
    await expect(form.workgroupTypeOption(name), `Workgroup Type option '${name}' is displayed`).toBeVisible();
  }
  await form.workgroupTypeOption('Healthcare Operations').click();
  await expect(form.workgroupTypeSelected, 'Healthcare Operations is selected').toContainText('Healthcare Operations');
  await expect(form.notApplicableRadio, 'Not Applicable Launchpad Type is selected by default').toBeChecked();

  await form.expectFieldDisplayed('Workgroup Type', form.workgroupTypeDropdown);
  await expect(form.launchpadTypeRadios, 'Launchpad Type label and all three options are displayed').toHaveCount(3);
  for (const radio of await form.launchpadTypeRadios.all()) {
    await expect(radio).toBeVisible();
  }
  await form.expectFieldDisplayed('Default Environment', form.defaultEnvironment);
  await form.expectFieldDisplayed('VA Sponsor', form.vaSponsor);
  await form.expectFieldDisplayed('VA Sponsor Description', form.vaSponsorDescription);

  await form.launchpadRadio.click();
  await expect(form.launchpadRadio, 'Launchpad is selected').toBeChecked();
  await expect(form.defaultEnvironmentSelected).toContainText('AZEVIP - Hybrid environment with Dedicated Resource Group');
  await expect(form.secondaryEnvironmentSelected).toHaveText('None');
  await form.expectDisabledDropdown(form.defaultEnvironment);
  await form.expectDisabledDropdown(form.secondaryEnvironment);
}
