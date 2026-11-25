import { expect, type Locator } from '@playwright/test';
import type { DataRow } from './types';
import type { SortDirection } from '../utils/compare';
import { normalizeWhitespace } from '../utils/text';

export interface TableLocators {
  /** Header cells of the column-title row, in display order. */
  headerCells: Locator;
  /** Data rows only (exclude "no records" placeholder rows). */
  bodyRows: Locator;
  /** Busy indicator shown while the table reloads, if the table has one. */
  loadingIndicator?: Locator;
}

const SORT_TIMEOUT = 15_000;

/** Reads any HTML table into JSON rows keyed by header text, and drives header sorting through aria-sort. */
export class TableReader {
  constructor(private readonly locators: TableLocators) {}

  async waitUntilReady(): Promise<void> {
    if (this.locators.loadingIndicator) await expect(this.locators.loadingIndicator).toHaveCount(0, { timeout: 30_000 });
  }

  /** Header names; blank headers (action columns) stay as '' so cell positions line up. Repeated names get a suffix. */
  async readHeaders(): Promise<string[]> {
    const seen = new Map<string, number>();
    return (await this.locators.headerCells.allInnerTexts()).map((text) => {
      const name = normalizeWhitespace(text);
      if (!name) return '';
      const count = (seen.get(name) ?? 0) + 1;
      seen.set(name, count);
      return count === 1 ? name : `${name} (${count})`;
    });
  }

  /** Raw cell text per row, read in one browser round trip. Empty cells fall back to checkbox state or an accessible label. */
  async readMatrix(): Promise<string[][]> {
    await this.waitUntilReady();
    return this.locators.bodyRows.evaluateAll((rows) =>
      rows.map((row) =>
        Array.from(row.querySelectorAll(':scope > td, :scope > th')).map((cell) => {
          const element = cell as HTMLElement;
          const text = (element.innerText ?? element.textContent ?? '').trim();
          if (text) return text;
          const checkbox = element.querySelector<HTMLInputElement>('input[type="checkbox"]');
          if (checkbox) return checkbox.checked ? 'Yes' : 'No';
          const labelled = element.querySelector('[aria-label], [title], img[alt]');
          return labelled?.getAttribute('aria-label') ?? labelled?.getAttribute('title') ?? labelled?.getAttribute('alt') ?? '';
        }),
      ),
    );
  }

  /** Rows as JSON objects; columns with a blank header or listed in `ignore` are left out. */
  async readRows(headers?: string[], ignore: string[] = []): Promise<DataRow[]> {
    const names = headers ?? (await this.readHeaders());
    const matrix = await this.readMatrix();
    return matrix.map((cells) => {
      const row: DataRow = {};
      names.forEach((name, index) => {
        if (name && !ignore.includes(name)) row[name] = normalizeWhitespace(cells[index]);
      });
      return row;
    });
  }

  async readColumn(column: string, headers?: string[]): Promise<string[]> {
    const names = headers ?? (await this.readHeaders());
    const index = names.indexOf(column);
    if (index < 0) throw new Error(`Column '${column}' is not in the table (headers: ${names.filter(Boolean).join(', ')})`);
    return (await this.readMatrix()).map((cells) => normalizeWhitespace(cells[index]));
  }

  header(column: string, headers: string[]): Locator {
    const index = headers.indexOf(column);
    if (index < 0) throw new Error(`Column '${column}' is not in the table`);
    return this.locators.headerCells.nth(index);
  }

  /**
   * Clicks the header until aria-sort reports the direction (at most 3 clicks, covering unsorted/asc/desc cycles),
   * then waits for the rows to reload. Returns the final aria-sort so callers can report headers that never sort.
   */
  async sortBy(column: string, direction: SortDirection, headers: string[]): Promise<string | null> {
    const header = this.header(column, headers);
    for (let click = 0; click < 3; click++) {
      const before = await header.getAttribute('aria-sort');
      if (before === direction) break;
      const rowsBefore = JSON.stringify(await this.readMatrix());
      await header.click();
      const changed = await expect
        .poll(() => header.getAttribute('aria-sort'), { timeout: SORT_TIMEOUT })
        .not.toBe(before)
        .then(() => true, () => false);
      if (!changed) break;
      // Rows can legitimately keep their order (e.g. one row), so a timeout here is not an error.
      await expect
        .poll(async () => JSON.stringify(await this.readMatrix()), { timeout: 5_000 })
        .not.toBe(rowsBefore)
        .catch(() => undefined);
    }
    await this.waitUntilReady();
    return header.getAttribute('aria-sort');
  }
}
