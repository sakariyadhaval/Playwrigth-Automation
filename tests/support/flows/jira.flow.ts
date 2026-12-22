import { expect, Page } from '@playwright/test';
import * as E from '../elements';
import { filterProvisionerTasks, findWorkgroupTaskRows, waitForJiraDelay } from '../helpers';

export async function waitForJiraGeneration(page: Page, workgroupName: string, requestProcessedAt: number) {
  await waitForJiraDelay(requestProcessedAt);
  await filterProvisionerTasks(page, workgroupName);
  await expect(async () => {
    const filter = page.locator(E.TASK_WORKGROUP_NAME_FILTER).first();
    await filter.fill(workgroupName);
    await filter.press('Enter');
    await expect(findWorkgroupTaskRows(page, workgroupName, 'AddPersonaGroup', 'JiraPending').first()).toBeVisible({
      timeout: 2_000,
    });
  }).toPass({ timeout: 10 * 60 * 1000, intervals: [15_000] });
}
