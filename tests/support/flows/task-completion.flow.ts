import { expect, Page } from '@playwright/test';
import { columnCell } from '../locators';
import { completeRemovalTask, delay, findWorkgroupTaskRows, reopenFilteredProvisionerTasksAllowEmpty } from '../helpers';

export interface OrderedTaskOptions {
  rank: (taskType: string) => number;
  needsJiraLink: (taskType: string) => boolean;
  launchpadType: string | RegExp;
}

// Tasks waiting on another resource stay on Hold (not listed), so keep completing the lowest-ranked visible one.
export async function completeTasksInOrder(
  page: Page,
  workgroupName: string,
  taskTypes: string[],
  { rank, needsJiraLink, launchpadType }: OrderedTaskOptions,
) {
  const remaining = [...taskTypes];
  const deadline = Date.now() + 90 * 60 * 1000;
  while (remaining.length > 0) {
    expect(Date.now() < deadline, `All tasks were completed in time (still pending: ${remaining.join(', ')})`).toBe(true);
    await reopenFilteredProvisionerTasksAllowEmpty(page, workgroupName);
    const visible = (await columnCell(findWorkgroupTaskRows(page, workgroupName), 5).allTextContents()).map((t) =>
      t.trim(),
    );
    const next = remaining.filter((t) => visible.includes(t)).sort((a, b) => rank(a) - rank(b))[0];
    if (!next) {
      await delay(30_000);
      continue;
    }
    await completeRemovalTask(page, workgroupName, next, needsJiraLink(next), launchpadType);
    remaining.splice(remaining.indexOf(next), 1);
  }
}
