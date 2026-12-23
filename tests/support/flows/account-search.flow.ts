import { expect, Locator } from '@playwright/test';

export async function findAccountOptionIndex(accountOptions: Locator, expectedAccount: RegExp): Promise<number> {
  const findIndex = async () =>
    (await accountOptions.allTextContents()).findIndex((t) => expectedAccount.test(t.trim()));
  await expect.poll(findIndex).toBeGreaterThanOrEqual(0);
  return findIndex();
}
