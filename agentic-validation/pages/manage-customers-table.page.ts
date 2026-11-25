import type { Page } from '@playwright/test';
import { expect } from '../../tests/support/fixtures';
import { appUrl } from '../../tests/support/config';
import type { ObservableTable } from '../src/core/data-collector';
import { PrimeNgPaginator } from '../src/core/primeng-paginator';
import { TableReader } from '../src/core/table-reader';

// Locator hierarchy: getByTestId -> getByRole -> getByLabel -> getByPlaceholder -> getByText -> CSS (last resort).
// The PrimeNG paginator report, selected page and loading mask have no accessible role or name, so they use CSS.

/** Manage Customers search results (PrimeNG p-table + p-paginator) exposed to the data-quality agent. */
export class ManageCustomersTablePage implements ObservableTable {
  readonly name = 'Manage Customers';
  readonly reader: TableReader;
  readonly paginator: PrimeNgPaginator;

  constructor(readonly page: Page) {
    const table = page.getByRole('table').first();
    this.reader = new TableReader({
      headerCells: table.locator('thead').getByRole('row').first().getByRole('columnheader'),
      // "No records" placeholder rows are a single cell spanning the table.
      bodyRows: table.locator('tbody').getByRole('row').filter({ hasNot: page.locator('td[colspan]') }),
      loadingIndicator: page.locator('.p-datatable-mask, .p-datatable-loading-overlay'),
    });
    const pager = page.locator('p-paginator');
    this.paginator = new PrimeNgPaginator({
      currentPageReport: pager.locator('.p-paginator-current'),
      selectedPage: pager.locator('.p-paginator-page-selected'),
      rowsPerPage: pager.locator('p-select .p-select-label'),
      firstButton: pager.getByRole('button', { name: 'First Page' }),
      nextButton: pager.getByRole('button', { name: 'Next Page' }),
    });
  }

  get heading() {
    return this.page.getByRole('heading', { name: 'Manage Customers' });
  }

  get firstRowSelectButton() {
    return this.page.getByRole('table').first().getByRole('button', { name: 'Select' }).first();
  }

  url(): string {
    return appUrl('/customers');
  }

  async open(): Promise<void> {
    await this.page.goto(this.url());
    await expect(this.heading, 'Manage Customers heading is displayed').toBeVisible();
    await expect(this.firstRowSelectButton, 'Customer table lists customers').toBeVisible();
  }
}
