import { expect, Page } from '@playwright/test';
import * as E from '../elements';

export const WORKGROUP_FOLDER_TASK = 'CreateWorkgroupFolder';

export async function addWorkgroupFolderResource(page: Page) {
  const actionSelect = page.locator(E.WORKGROUP_FOLDER_ACTION_SELECT).first();
  await expect(actionSelect, 'Permissioned Resources displays the resource action dropdown').toBeEnabled();
  await actionSelect.selectOption({ label: WORKGROUP_FOLDER_TASK });

  const dialog = page.locator(E.WORKGROUP_FOLDER_DIALOG).first();
  await expect(dialog, 'CreateWorkgroupFolder dialog is displayed').toBeVisible();
  await expect(page.locator(E.WORKGROUP_FOLDER_DIALOG_TITLE).first(), 'CreateWorkgroupFolder dialog title').toBeVisible();
  await expect(page.locator(E.WORKGROUP_FOLDER_DESCRIPTION).first(), 'CreateWorkgroupFolder dialog description').toBeVisible();
  await expect(
    page.locator(E.WORKGROUP_FOLDER_LOCATION_RADIO),
    'Location is selected as Outside Vinci - FileOutsideVINCI',
  ).toBeChecked();

  await page.locator(E.WORKGROUP_FOLDER_SAVE_BUTTON).first().click();
  await expect(dialog, 'CreateWorkgroupFolder dialog is closed after clicking Save').toBeHidden();
}

// A Hold task is only listed on All Tasks.
export async function verifyWorkgroupFolderTaskOnHold(page: Page, workgroupName: string) {
  const allTasksTab = page.locator(E.ALL_TASKS_TAB).first();
  await allTasksTab.click();
  await expect(allTasksTab).toHaveAttribute('aria-selected', 'true');
  const filter = page.locator(E.TASK_WORKGROUP_NAME_FILTER).first();
  await filter.fill(workgroupName);
  await filter.press('Enter');
  const holdRow = page
    .locator(E.ALL_TASKS_ROWS)
    .filter({ hasText: workgroupName })
    .filter({ hasText: WORKGROUP_FOLDER_TASK })
    .filter({ hasText: 'Hold' });
  await expect(holdRow.first(), `${workgroupName}'s ${WORKGROUP_FOLDER_TASK} task is in Hold status`).toBeVisible();
}
