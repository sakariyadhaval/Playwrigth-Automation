import { expect, Locator, Page } from '@playwright/test';
import * as E from '../elements';
import { autocompleteOf } from '../locators';

export interface ProdResourcePlanItem {
  type: string;
  children?: string[];
}

// Parents other than Azure Data Lake Storage, Databricks and Data Factory (already added by the spec).
// Resources that others depend on (App Service Plan, Application Insights) come first.
export const EXTRA_PROD_RESOURCES: ProdResourcePlanItem[] = [
  { type: 'Azure App Service Plan' },
  { type: 'Azure Application Insights' },
  { type: 'Azure AI Search' },
  { type: 'Azure AI Vision' },
  { type: 'Azure API For FHIR' },
  { type: 'Azure API Management' },
  { type: 'Azure App Service Environment' },
  { type: 'Azure Cognitive Services' },
  { type: 'Azure Container Registry' },
  { type: 'Azure CosmosDB' },
  { type: 'Azure Custom Vision' },
  { type: 'Azure Document Intelligence' },
  { type: 'Azure Event Hubs Namespace' },
  { type: 'Azure Key Vault' },
  { type: 'Azure Log Analytics' },
  { type: 'Azure Logic App' },
  { type: 'Azure Machine Learning' },
  { type: 'Azure Managed SQL Instance', children: ['Azure SQL Database'] },
  { type: 'Azure OpenAI' },
  { type: 'Azure PostgreSQL' },
  { type: 'Azure Private DNS Zone' },
  { type: 'Azure Service Principal' },
  { type: 'Azure Speech' },
  { type: 'Azure SQL Server', children: ['Azure SQL Database'] },
  { type: 'Azure Starburst' },
  {
    type: 'Azure Synapse Workspace',
    children: [
      'Azure Synapse Dedicated SQL Pool',
      'Azure Synapse Serverless SQL Pool Database',
      'Azure Synapse Spark Pool',
    ],
  },
  { type: 'Azure Translator' },
  { type: 'Azure Virtual Machine' },
  { type: 'Azure Windows Function App' },
  { type: 'Azure Windows Web App' },
  { type: 'Azure Linux Web App' },
];

export const ALL_EXTRA_RESOURCE_TYPES = EXTRA_PROD_RESOURCES.flatMap((r) => [r.type, ...(r.children ?? [])]);

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const prodTable = (page: Page) => page.locator(E.CLOUD_RESOURCE_ENVIRONMENTS).nth(0);

export const prodRowsOfType = (page: Page, type: string): Locator =>
  prodTable(page)
    .locator('tbody tr')
    .filter({
      has: page.locator('td:nth-child(3)').filter({ hasText: new RegExp(`^\\s*${escapeRe(type)}\\s*$`) }),
    });

async function selectFirstOption(select: Locator) {
  await expect(async () => {
    await expect(select.locator('option')).not.toHaveCount(1, { timeout: 2_000 });
    const needsValue = await select.evaluate(
      (el) => (el as HTMLSelectElement).selectedIndex <= 0 || el.classList.contains('ng-invalid'),
    );
    if (needsValue) {
      const labels = (await select.locator('option').allTextContents()).map((t) => t.trim());
      const label = labels.find((t) => t !== '' && !t.startsWith('--'));
      if (!label) throw new Error('No selectable option is available');
      await select.selectOption({ label }, { timeout: 2_000 });
    }
    // The Angular form control (not just the DOM) must accept the value.
    await expect(select).not.toHaveClass(/ng-invalid/, { timeout: 2_000 });
  }).toPass({ timeout: 20_000, intervals: [500, 1_000] });
}

async function fillEmptyTextInputs(dialog: Locator) {
  for (const input of await dialog.locator(E.DIALOG_EDITABLE_TEXT_INPUTS).all()) {
    if ((await input.inputValue()) !== '') continue;
    const inputId = (await input.getAttribute('id')) ?? '';
    await input.fill(/email/i.test(inputId) ? 'automation@va.gov' : 'Auto');
  }
}

export async function fillResourceDialog(dialog: Locator) {
  // The form can re-render while its dependency options load, so settle the selects and then re-verify them.
  for (const select of await dialog.locator(E.DIALOG_EDITABLE_SELECTS).all()) await selectFirstOption(select);
  for (const select of await dialog.locator(E.DIALOG_EDITABLE_SELECTS).all()) await selectFirstOption(select);
  await fillEmptyTextInputs(dialog);
}

type DialogStep = (dialog: Locator) => Promise<void>;

export async function saveDialog(page: Page, dialog: Locator, description: string, beforeSave?: DialogStep) {
  // A late re-render can blank a dependency select or a required text field, so re-validate them before every Save attempt.
  await expect(async () => {
    for (const select of await dialog.locator(E.DIALOG_EDITABLE_SELECTS).all()) await selectFirstOption(select);
    await fillEmptyTextInputs(dialog);
    await beforeSave?.(dialog);
    await page.locator(E.DIALOG_SAVE_BUTTON).first().click();
    await expect(dialog).toBeHidden({ timeout: 5_000 });
  }, description).toPass({ timeout: 60_000, intervals: [1_000] });
}

// Windows apps need a Windows plan and the Linux app a Linux plan, and the app's instance must match the plan's instance.
const choosePlan =
  (planName: string, instance: string): DialogStep =>
  async (dialog) => {
    for (const select of await dialog.locator(E.DIALOG_EDITABLE_SELECTS).all()) {
      const labels = (await select.locator('option').allTextContents()).map((t) => t.trim());
      const label = labels.find((t) => t.includes(planName));
      if (label) await select.selectOption({ label }, { timeout: 2_000 });
    }
    await dialog.locator(E.RESOURCE_INSTANCE_SELECT).selectOption({ label: instance });
  };

const LINUX_PLAN_INSTANCE = '2';

const configureLinuxPlan: DialogStep = async (dialog) => {
  await dialog.locator(E.ASP_INSTANCE_SELECT).selectOption({ label: LINUX_PLAN_INSTANCE });
  await dialog.locator(E.ASP_OS_TYPE_SELECT).selectOption({ label: 'Linux' });
};

export async function addResource(page: Page, type: string, configure?: DialogStep) {
  const rows = prodRowsOfType(page, type);
  const before = await rows.count();
  await autocompleteOf(page.locator(E.ADD_CLOUD_RESOURCE_INPUTS).first()).locator('button').first().click();
  const option = page.locator(E.resourceTypeOption(type)).first();
  await option.scrollIntoViewIfNeeded();
  await option.click();
  const dialog = page.locator(E.RESOURCE_DIALOG).first();
  await expect(dialog, `The '${type} - Prod' dialog is displayed`).toContainText(`${type} - Prod`);
  await fillResourceDialog(dialog);
  await configure?.(dialog);
  await saveDialog(page, dialog, `${type} - Prod dialog closes after Save`, configure);
  await expect(rows, `Prod lists the new ${type} resource`).toHaveCount(before + 1);
}

async function addChildResource(page: Page, parentType: string, childType: string) {
  const childRows = prodRowsOfType(page, childType);
  const before = await childRows.count();
  const parentRow = prodRowsOfType(page, parentType).first();
  await parentRow.locator(E.CLOUD_ROW_ADD_CHILD_BUTTON).first().click();
  const menuItem = parentRow.locator(E.childMenuItemInRow(childType)).first();
  await expect(menuItem, `The Add menu on ${parentType} offers ${childType}`).toBeVisible();
  await menuItem.click();
  const dialog = page.locator(E.RESOURCE_DIALOG).first();
  await expect(dialog, `The '${childType} - Prod' dialog is displayed`).toContainText(`${childType} - Prod`);
  await fillResourceDialog(dialog);
  // Two SQL databases named "Default" make Edit open the wrong one, so name the SQL Server's database uniquely.
  if (parentType === 'Azure SQL Server' && childType === 'Azure SQL Database') {
    await dialog.locator(E.SQL_DATABASE_NAME_INPUT).fill('ServerDb');
  }
  await saveDialog(page, dialog, `${childType} - Prod dialog closes after Save`);
  await expect(childRows, `Prod lists the new ${childType} under ${parentType}`).toHaveCount(before + 1);
}

export async function addAllExtraProdResources(page: Page) {
  let windowsPlan = '';
  let linuxPlan = '';
  const planNames = async () =>
    (await prodRowsOfType(page, 'Azure App Service Plan').locator('td:nth-child(2)').allTextContents()).map((t) =>
      t.trim(),
    );
  for (const resource of EXTRA_PROD_RESOURCES) {
    if (resource.type === 'Azure App Service Plan') {
      await addResource(page, resource.type);
      [windowsPlan] = await planNames();
      await addResource(page, resource.type, configureLinuxPlan);
      linuxPlan = (await planNames()).find((name) => name !== windowsPlan) ?? '';
      expect(linuxPlan, 'The Linux App Service Plan has its own name').not.toBe('');
      continue;
    }
    const plan =
      resource.type === 'Azure Linux Web App'
        ? { name: linuxPlan, instance: LINUX_PLAN_INSTANCE }
        : ['Azure Windows Web App', 'Azure Windows Function App'].includes(resource.type)
          ? { name: windowsPlan, instance: '1' }
          : undefined;
    await addResource(page, resource.type, plan && choosePlan(plan.name, plan.instance));
    for (const child of resource.children ?? []) {
      await addChildResource(page, resource.type, child);
    }
  }
}

type Parameters = Record<string, string>;

// Expands the row's Parameters section (if collapsed) and returns its label/value pairs.
export async function expandAndReadParameters(row: Locator, description: string): Promise<Parameters> {
  const expandButton = row.locator(E.CLOUD_ROW_EXPAND_BUTTON);
  const collapseButton = row.locator(E.CLOUD_ROW_COLLAPSE_BUTTON);
  // Resources without parameters (e.g. Azure Cognitive Services) have no chevron.
  if ((await expandButton.count()) === 0 && (await collapseButton.count()) === 0) return {};
  if ((await expandButton.count()) > 0) await expandButton.first().click();
  await expect(collapseButton, `${description}: Parameters section is expanded`).toHaveCount(1);
  const detail = row.locator('xpath=following-sibling::tr[1]');
  await expect(detail, `${description}: Parameters section is displayed`).toContainText('Parameters');
  const items = (await detail.locator(E.CLOUD_ROW_PARAMETER_ITEMS).allTextContents()).map((t) =>
    t.replace(/\s+/g, ' ').trim(),
  );
  const parameters: Parameters = {};
  for (const item of items) {
    const separator = item.indexOf(':');
    parameters[item.slice(0, separator).trim()] = item.slice(separator + 1).trim();
  }
  return parameters;
}

interface AppliedChange {
  label: string;
  value: string;
}

async function labelOf(control: Locator): Promise<string> {
  const controlId = await control.getAttribute('id');
  const label = controlId ? control.page().locator(`label[for='${controlId}']`).first() : null;
  return label && (await label.count()) > 0 ? ((await label.textContent()) ?? '').trim() : (controlId ?? '');
}

async function modifyDialogFields(dialog: Locator): Promise<AppliedChange[]> {
  const changes: AppliedChange[] = [];
  for (const select of await dialog.locator(E.DIALOG_EDITABLE_SELECTS).all()) {
    // Changing a plan's OS type breaks the validation of the web/function apps that depend on it.
    if ((await select.getAttribute('id')) === 'asp_os_type') continue;
    const options = (await select.locator('option').allTextContents()).map((t) => t.trim());
    const current = await select.evaluate((el) => (el as HTMLSelectElement).selectedIndex);
    const target = current + 1 < options.length ? current + 1 : current - 1;
    if (target < 1) continue;
    await select.selectOption({ label: options[target] });
    changes.push({ label: await labelOf(select), value: options[target] });
  }
  for (const input of await dialog.locator(E.DIALOG_EDITABLE_TEXT_INPUTS).all()) {
    const inputId = (await input.getAttribute('id')) ?? '';
    const current = await input.inputValue();
    // Boolean text fields (e.g. Logic App "standard") are rejected by the provisioner task unless they stay true/false.
    const value = /email/i.test(inputId)
      ? 'edited.automation@va.gov'
      : /^(true|false)$/i.test(current)
        ? String(current.toLowerCase() !== 'true')
        : `${current}1`;
    await input.fill(value);
    changes.push({ label: await labelOf(input), value });
  }
  for (const input of await dialog.locator(E.DIALOG_EDITABLE_NUMBER_INPUTS).all()) {
    const value = String(Number(await input.inputValue()) + 1);
    await input.fill(value);
    changes.push({ label: await labelOf(input), value });
  }
  for (const checkbox of await dialog.locator(E.DIALOG_CHECKBOXES).all()) {
    await checkbox.click();
  }
  return changes;
}

const valueMatches = (actual: string, expected: string) =>
  actual === expected || actual.includes(expected) || expected.includes(actual);

// For every parent and child Prod resource: expand Parameters, click Edit, change the fields, Save, then verify the expanded Parameters.
export async function editAndVerifyAllProdResources(page: Page) {
  const rows = prodTable(page).locator('tbody tr').filter({ has: page.locator('td:nth-child(3)') });
  const count = await rows.count();
  const resources: { type: string; occurrence: number; name: string }[] = [];
  const seen: Record<string, number> = {};
  for (let i = 0; i < count; i++) {
    const cells = rows.nth(i).locator('td');
    const type = ((await cells.nth(2).textContent()) ?? '').trim();
    if (type === '') continue;
    const name = ((await cells.nth(1).textContent()) ?? '').trim();
    resources.push({ type, occurrence: seen[type] ?? 0, name });
    seen[type] = (seen[type] ?? 0) + 1;
  }

  for (const { type, occurrence, name } of resources) {
    const description = `${type} '${name}'`;
    const row = () => prodRowsOfType(page, type).nth(occurrence);
    await row().scrollIntoViewIfNeeded();
    const before = await expandAndReadParameters(row(), description);

    // System-managed "Default" rows have no Edit button.
    if ((await row().getByRole('button', { name: 'Edit', exact: true }).count()) === 0) continue;
    await row().getByRole('button', { name: 'Edit', exact: true }).click();
    const dialog = page.locator(E.RESOURCE_DIALOG).first();
    await expect(dialog, `The Edit ${type} - Prod dialog is displayed`).toContainText(`Edit ${type}`);
    const changes = await modifyDialogFields(dialog);
    if (changes.length === 0) {
      await page.locator(E.RESOURCE_DIALOG_CANCEL_BUTTON).first().click();
      await expect(dialog, `${description} has no editable fields; Edit dialog closes after Cancel`).toBeHidden();
      continue;
    }
    await saveDialog(page, dialog, `Edit ${type} dialog closes after Save`);

    const after = await expandAndReadParameters(row(), description);
    expect(after, `${description}: expanded Parameters reflect the saved changes`).not.toEqual(before);
    const values = Object.values(after);
    for (const change of changes) {
      expect(
        values.some((v) => valueMatches(v, change.value)),
        `${description}: expanded Parameters show '${change.value}' for ${change.label} (actual: ${JSON.stringify(after)})`,
      ).toBe(true);
    }
    if (type === 'Azure App Service Plan') {
      // Windows apps need a Windows plan and Linux apps a Linux plan, so an edit must keep each plan's OS type.
      const os = Object.values(before).find((v) => v === 'Windows' || v === 'Linux');
      expect(os, `${description}: OS type is shown in Parameters (actual: ${JSON.stringify(before)})`).toBeDefined();
      expect(values, `${description}: OS type is still ${os} after the edit (actual: ${JSON.stringify(after)})`).toContain(os);
    }
  }
}
