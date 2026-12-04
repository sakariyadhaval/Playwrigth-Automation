import { expect, Locator } from '@playwright/test';

export async function findAccountOptionIndex(accountOptions: Locator, expectedAccount: string): Promise<number> {
  const readAccountTexts = async () => (await accountOptions.allTextContents()).map((t) => t.trim());
  await expect.poll(async () => (await readAccountTexts()).includes(expectedAccount)).toBe(true);
  return (await readAccountTexts()).indexOf(expectedAccount);
}
