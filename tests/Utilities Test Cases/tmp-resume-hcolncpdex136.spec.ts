import { test, expect } from '../support/fixtures';
import { appRoute, config } from '../support/config';
import * as E from '../support/elements';
import { deleteWorkgroupAndProcessRequest } from '../support/flows/delete-workgroup.flow';
import { DELETE_PROFILE_DATABRICKS } from '../support/data/delete-profiles';
import {
  assertProvisionerTaskStatus,
  completeDeleteRequestTasks,
  completeProvisionerTask,
  filterProvisionerTasks,
  logJiraLinkSummary,
  reopenFilteredProvisionerTasks,
  verifyCreatedWorkgroupDetails,
  verifyWorkgroupNoLongerListed,
} from '../support/helpers';

const LAUNCHPAD_EXTRA = /^\s*Launchpad\s*Extra\s*$/;
const WORKGROUP = 'a_HCOlncpdex136';

test(`Resume ${WORKGROUP} from Provision Resources`, async ({ page }) => {
  test.setTimeout(60 * 60 * 1000);

  await test.step('Provisioner Tasks', async () => {
    await page.goto(process.env.BASE_URL ?? config.baseUrl);
    await expect(page.locator(E.HOME_BODY)).toBeVisible();
    await page.getByText('Provision Resources', { exact: true }).click();
    await expect(page).toHaveURL(appRoute(/\/task/));
    const provisionerTab = page.locator(E.PROVISIONER_TASKS_TAB).first();
    await provisionerTab.click();
    await expect(provisionerTab).toHaveAttribute('aria-selected', 'true');
    await filterProvisionerTasks(page, WORKGROUP);

    await assertProvisionerTaskStatus(page, WORKGROUP, 'AddPersonaGroup', 'JiraPending');
    await completeProvisionerTask(page, WORKGROUP, 'CreateAzureDataLakeStorage', false, 'Assigned', LAUNCHPAD_EXTRA);
    await reopenFilteredProvisionerTasks(page, WORKGROUP);
    await completeProvisionerTask(page, WORKGROUP, 'CreateAzureDatabricks', true, 'Assigned', LAUNCHPAD_EXTRA);
    await reopenFilteredProvisionerTasks(page, WORKGROUP);
    await assertProvisionerTaskStatus(page, WORKGROUP, 'AddPersonaGroup', 'JiraPending');
    await completeProvisionerTask(page, WORKGROUP, 'AddPersonaGroup', true, 'JiraPending', LAUNCHPAD_EXTRA);
  });

  await test.step('Verify created workgroup details', async () => {
    await verifyCreatedWorkgroupDetails(page, WORKGROUP, 'Launchpad Extra');
  });

  let deleteProcessedAt = 0;
  await test.step('Delete workgroup and process delete request', async () => {
    deleteProcessedAt = await deleteWorkgroupAndProcessRequest(page, WORKGROUP, DELETE_PROFILE_DATABRICKS);
  });

  await test.step('Complete delete request tasks', async () => {
    await completeDeleteRequestTasks(page, WORKGROUP, { launchpadType: LAUNCHPAD_EXTRA, jiraDelayFrom: deleteProcessedAt });
  });

  await test.step('Verify workgroup is no longer listed', async () => {
    const deleted = await verifyWorkgroupNoLongerListed(page, WORKGROUP);
    logJiraLinkSummary();
    expect(deleted, `"${WORKGROUP}" created and deleted successfully`).toBe(true);
  });
});
