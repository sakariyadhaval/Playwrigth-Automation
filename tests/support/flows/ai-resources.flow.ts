import { expect, Locator, Page } from '@playwright/test';
import * as E from '../elements';
import { autocompleteOf } from '../locators';
import { assertCloudResourceEditButton } from '../helpers';
import { expandAndReadParameters, fillResourceDialog, prodRowsOfType, saveDialog } from './cloud-resources.flow';

// Azure AI Foundry comes first because Content Understanding depends on it.
const AI_PARAMETER_LABELS: Record<string, string[]> = {
  'Azure AI Foundry': ['Custom Subdomain', 'Instance', 'Sku'],
  'Azure AI Content Safety': ['Account Kind', 'Custom Subdomain', 'Instance', 'Sku'],
  'Azure AI Content Understanding': ['Custom Subdomain', 'Instance', 'Sku'],
  'Azure AI Face': ['Account Kind', 'Custom Subdomain', 'Instance', 'Sku'],
  'Azure AI Immersive Reader': ['Account Kind', 'Custom Subdomain', 'Instance', 'Sku'],
  'Azure AI Language': ['Custom Subdomain', 'Instance', 'Sku'],
  'Azure AI Search': ['Instance'],
  'Azure AI Video Indexer': ['Account Type', 'Indexing Language', 'Instance'],
  'Azure AI Vision': ['Instance'],
  'Azure AI Foundry Project': ['Description', 'Display Name', 'Purpose'],
};

export const AZURE_AI_PARENT_TYPES = Object.keys(AI_PARAMETER_LABELS).filter((t) => t !== 'Azure AI Foundry Project');

// Every mandatory field of these dialogs is prefilled, so an unchanged Save is accepted.
const PREFILLED_AI_TYPES = ['Azure AI Search', 'Azure AI Vision'];

export interface AddedAiResource {
  type: string;
  enteredValues: string[];
}

const randomValue = () => `auto${Math.random().toString(36).slice(2, 8)}`;

// Clicks Save without changing anything; returns true when the dialog stays open with mandatory-field errors.
async function saveUnchanged(page: Page, dialog: Locator): Promise<boolean> {
  const errors = dialog.locator(E.DIALOG_REQUIRED_MESSAGES);
  // A Save click during the dialog's opening animation can be ignored, so retry until it has an effect.
  await expect(async () => {
    if (await dialog.isVisible()) await page.locator(E.DIALOG_SAVE_BUTTON).first().click({ timeout: 2_000 });
    await expect
      .poll(async () => (await dialog.isHidden()) || (await errors.count()) > 0, { timeout: 3_000 })
      .toBe(true);
  }).toPass({ timeout: 30_000 });
  return dialog.isVisible();
}

async function validateAndSaveDialog(page: Page, type: string): Promise<AddedAiResource> {
  const dialog = page.locator(E.RESOURCE_DIALOG).first();
  await expect(dialog, `The '${type} - Prod' dialog is displayed`).toContainText(`${type} - Prod`);
  const rows = prodRowsOfType(page, type);
  const before = await rows.count();
  const enteredValues: string[] = [];

  const rejected = await saveUnchanged(page, dialog);
  if (PREFILLED_AI_TYPES.includes(type)) {
    expect(rejected, `${type}: mandatory fields are prefilled, so Save is accepted`).toBe(false);
  } else {
    expect(rejected, `${type}: Save with empty mandatory fields keeps the dialog open`).toBe(true);
    await expect(
      dialog.locator(E.DIALOG_REQUIRED_MESSAGES).first(),
      `${type}: Save shows 'This field is required.' for mandatory fields`,
    ).toBeVisible();
    await expect(rows, `${type} is not added while mandatory fields are empty`).toHaveCount(before);

    for (const input of await dialog.locator(E.DIALOG_EDITABLE_TEXT_INPUTS).all()) {
      if ((await input.inputValue()) !== '') continue;
      const value = randomValue();
      await input.fill(value);
      enteredValues.push(value);
    }
    await fillResourceDialog(dialog);
    await saveDialog(page, dialog, `${type} - Prod dialog closes after Save`);
  }
  return { type, enteredValues };
}

async function addAiResource(page: Page, type: string, verifyOptions: boolean): Promise<AddedAiResource> {
  const rows = prodRowsOfType(page, type);
  const before = await rows.count();
  await autocompleteOf(page.locator(E.ADD_CLOUD_RESOURCE_INPUTS).first()).locator('button').first().click();
  const option = page.locator(E.resourceTypeOption(type)).first();
  await expect(option).toBeVisible();
  if (verifyOptions) {
    const offered = (await page.locator(E.ALL_RESOURCE_TYPE_OPTIONS).allInnerTexts())
      .map((t) => t.trim())
      .filter((t) => t.startsWith('Azure AI '))
      .sort();
    expect(offered, 'Add Cloud Resource offers exactly the Azure AI resources this test adds').toEqual(
      [...AZURE_AI_PARENT_TYPES].sort(),
    );
  }
  await option.scrollIntoViewIfNeeded();
  await option.click();
  const added = await validateAndSaveDialog(page, type);
  await expect(rows, `Prod lists the new ${type} resource`).toHaveCount(before + 1);
  return added;
}

async function addAllChildResources(page: Page, parentType: string): Promise<AddedAiResource[]> {
  const parentRow = prodRowsOfType(page, parentType).first();
  const addButton = parentRow.locator(E.CLOUD_ROW_ADD_CHILD_BUTTON).first();
  if ((await addButton.count()) === 0) return [];

  await addButton.click();
  const menuItems = parentRow.locator(E.CHILD_MENU_ITEMS_IN_ROW);
  await expect(menuItems.first(), `The Add menu on ${parentType} is displayed`).toBeVisible();
  const childTypes = (await menuItems.allInnerTexts())
    .map((t) => t.trim())
    .filter((t) => t !== '' && t !== 'Child Resource');
  expect(childTypes.length, `The Add menu on ${parentType} offers child resources`).toBeGreaterThan(0);

  const added: AddedAiResource[] = [];
  for (const [index, childType] of childTypes.entries()) {
    const childRows = prodRowsOfType(page, childType);
    const before = await childRows.count();
    if (index > 0) await addButton.click();
    await parentRow.locator(E.childMenuItemInRow(childType)).first().click();
    added.push(await validateAndSaveDialog(page, childType));
    await expect(childRows, `Prod lists the new ${childType} under ${parentType}`).toHaveCount(before + 1);
  }
  return added;
}

export async function addAllAzureAiResources(page: Page): Promise<AddedAiResource[]> {
  const added: AddedAiResource[] = [];
  const missing: string[] = [];
  for (const type of AZURE_AI_PARENT_TYPES) {
    if ((await prodRowsOfType(page, type).count()) === 0) missing.push(type);
    else added.push({ type, enteredValues: [] });
  }
  // The offered options are only checked on a list with no AI resources yet.
  const verifyOptions = missing.length === AZURE_AI_PARENT_TYPES.length;
  for (const [index, type] of missing.entries()) {
    added.push(await addAiResource(page, type, verifyOptions && index === 0));
  }
  for (const type of AZURE_AI_PARENT_TYPES) {
    added.push(...(await addAllChildResources(page, type)));
  }
  return added;
}

export async function assertAiResourceEditButtons(page: Page, resources: AddedAiResource[], state: string) {
  for (const { type } of resources) {
    const row = prodRowsOfType(page, type).first();
    await assertCloudResourceEditButton(row, `${state} ${type} has an available, enabled Edit button`);
  }
}

export async function verifyAiResourceParameters(page: Page, resources: AddedAiResource[]) {
  for (const { type, enteredValues } of resources) {
    const row = prodRowsOfType(page, type).first();
    await row.scrollIntoViewIfNeeded();
    const parameters = await expandAndReadParameters(row, type);
    const shown = JSON.stringify(parameters);
    const labels = Object.keys(parameters);
    for (const expected of AI_PARAMETER_LABELS[type] ?? []) {
      expect(
        labels.some((label) => label.includes(expected)),
        `${type}: Parameters section displays ${expected} (actual: ${shown})`,
      ).toBe(true);
    }
    expect(labels.length, `${type}: Parameters section lists parameters`).toBeGreaterThan(0);
    for (const value of enteredValues) {
      expect(Object.values(parameters), `${type}: Parameters section displays the entered value '${value}'`).toContain(value);
    }
  }
}
