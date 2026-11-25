import { expect, type Locator } from '@playwright/test';
import { normalizeWhitespace } from '../utils/text';

export interface PaginatorState {
  current: number;
  total: number;
}

/** What the crawler needs from any paginator implementation. */
export interface TablePaginator {
  state(): Promise<PaginatorState | undefined>;
  pageSize(): Promise<number | undefined>;
  hasNext(): Promise<boolean>;
  next(): Promise<void>;
  first(): Promise<void>;
}

export interface PrimeNgPaginatorLocators {
  currentPageReport: Locator;
  selectedPage: Locator;
  rowsPerPage: Locator;
  firstButton: Locator;
  nextButton: Locator;
}

const NAVIGATION_TIMEOUT = 30_000;

/** PrimeNG <p-paginator> adapter ("{current} of {total}" page report, First/Next buttons). */
export class PrimeNgPaginator implements TablePaginator {
  constructor(private readonly locators: PrimeNgPaginatorLocators) {}

  async state(): Promise<PaginatorState | undefined> {
    if (!(await this.locators.currentPageReport.isVisible())) return undefined;
    const report = normalizeWhitespace(await this.locators.currentPageReport.innerText());
    const pages = report.match(/^(?:page\s+)?(\d+)\s+of\s+(\d+)$/i);
    if (pages) return { current: Number(pages[1]), total: Number(pages[2]) };
    const selected = Number(normalizeWhitespace(await this.locators.selectedPage.first().innerText().catch(() => '')));
    return Number.isFinite(selected) && selected > 0 ? { current: selected, total: Number.NaN } : undefined;
  }

  async pageSize(): Promise<number | undefined> {
    if (!(await this.locators.rowsPerPage.isVisible())) return undefined;
    const size = Number(normalizeWhitespace(await this.locators.rowsPerPage.innerText()));
    return Number.isFinite(size) && size > 0 ? size : undefined;
  }

  async hasNext(): Promise<boolean> {
    return (await this.locators.nextButton.isVisible()) && (await this.locators.nextButton.isEnabled());
  }

  async next(): Promise<void> {
    const before = await this.state();
    await this.locators.nextButton.click();
    if (before) {
      await expect
        .poll(async () => (await this.state())?.current, { message: `Paginator moves to page ${before.current + 1}`, timeout: NAVIGATION_TIMEOUT })
        .toBe(before.current + 1);
    }
  }

  async first(): Promise<void> {
    if ((await this.state())?.current === 1) return;
    await this.locators.firstButton.click();
    await expect
      .poll(async () => (await this.state())?.current, { message: 'Paginator returns to page 1', timeout: NAVIGATION_TIMEOUT })
      .toBe(1);
  }
}
