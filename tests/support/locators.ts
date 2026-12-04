import { Locator } from '@playwright/test';

// Relative lookups that repeat across specs; keeping them here keeps raw selectors out of the spec files.

export const checkboxWrapper = (checkbox: Locator) => checkbox.locator('xpath=./ancestor::p-checkbox');

export const autocompleteOf = (input: Locator) => input.locator('xpath=./ancestor::p-autocomplete[1]');

export const tableOf = (cell: Locator) => cell.locator('xpath=./ancestor::table[1]');

export const populatedRows = (table: Locator) =>
  table.locator('tbody tr').filter({ hasNotText: 'No resources found' });

export const columnCell = (row: Locator, column: number) => row.locator(`td:nth-child(${column})`);
