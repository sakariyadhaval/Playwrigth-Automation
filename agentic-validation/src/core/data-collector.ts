import { expect } from '@playwright/test';
import type { TablePaginator } from './primeng-paginator';
import type { TableReader } from './table-reader';
import type { DataRow, DatasetCapture, PageSnapshot, SortSnapshot, TableSchema } from './types';
import type { SortDirection, SortKey } from '../utils/compare';

/** A UI table the agent can observe. Page objects implement this. */
export interface ObservableTable {
  readonly name: string;
  readonly reader: TableReader;
  readonly paginator?: TablePaginator;
  /** Navigates to the table and waits until rows are listed. */
  open(): Promise<void>;
  url(): string;
}

export interface CaptureOptions {
  /** Stop after this many pages; 0 or undefined reads every page. */
  maxPages?: number;
  /** Re-read page 1 after the crawl to check the order is stable. Default true. */
  revisitFirstPage?: boolean;
  onProgress?: (message: string) => void;
}

export interface SortCheck {
  column: string;
  sortKey: SortKey;
}

const PAGE_CHANGE_TIMEOUT = 15_000;
const signature = (rows: DataRow[]) => JSON.stringify(rows);

/** Observes the table: every page as JSON rows, and what the paginator claims. No judgement happens here. */
export async function captureDataset(table: ObservableTable, schema: TableSchema, options: CaptureOptions = {}): Promise<DatasetCapture> {
  const { reader, paginator } = table;
  const progress = options.onProgress ?? (() => undefined);
  const ignore = schema.ignoreColumns ?? [];
  const maxPages = options.maxPages && options.maxPages > 0 ? options.maxPages : Number.POSITIVE_INFINITY;

  await table.open();
  await paginator?.first();
  const headers = await reader.readHeaders();
  const initial = await paginator?.state();
  const pageSize = await paginator?.pageSize();
  const pages: PageSnapshot[] = [];
  const stalledTransitions: number[] = [];
  let truncated = false;

  progress(`Reading '${table.name}': ${headers.filter(Boolean).length} columns, ${initial ? `${initial.total} page(s) reported` : 'no paginator'}`);

  for (let pageNumber = 1; ; pageNumber++) {
    const state = await paginator?.state();
    const rows = await reader.readRows(headers, ignore);
    pages.push({ pageNumber, reportedPage: state?.current, reportedTotalPages: state?.total, rows });
    if (pageNumber === 1 || pageNumber % 10 === 0) progress(`Read page ${pageNumber}${state ? ` of ${state.total}` : ''} (${rows.length} rows)`);

    if (!paginator || !(await paginator.hasNext())) break;
    if (pageNumber >= maxPages) {
      truncated = true;
      progress(`Stopped at the page limit (${maxPages}); remaining pages were not read`);
      break;
    }
    const before = signature(rows);
    await paginator.next();
    const changed = await expect
      .poll(async () => signature(await reader.readRows(headers, ignore)), { timeout: PAGE_CHANGE_TIMEOUT })
      .not.toBe(before)
      .then(() => true, () => false);
    if (!changed) stalledTransitions.push(pageNumber + 1);
  }

  let revisitedFirstPage: DataRow[] | undefined;
  if (paginator && pages.length > 1 && options.revisitFirstPage !== false) {
    await paginator.first();
    await expect.poll(async () => signature(await reader.readRows(headers, ignore)), { timeout: PAGE_CHANGE_TIMEOUT })
      .not.toBe(signature(pages[pages.length - 1].rows))
      .catch(() => undefined);
    revisitedFirstPage = await reader.readRows(headers, ignore);
  }

  const totalRows = pages.reduce((sum, p) => sum + p.rows.length, 0);
  progress(`Captured ${totalRows} rows from ${pages.length} page(s)`);

  return {
    table: table.name,
    url: table.url(),
    capturedAt: new Date().toISOString(),
    headers,
    pageSize,
    reportedTotalPages: initial?.total,
    pages,
    revisitedFirstPage,
    stalledTransitions,
    sortSnapshots: [],
    truncated,
  };
}

/** Sorts by each column through its header (ascending, then descending) and records the resulting first page. */
export async function captureSortSnapshots(
  table: ObservableTable,
  headers: string[],
  checks: SortCheck[],
  onProgress: (message: string) => void = () => undefined,
): Promise<SortSnapshot[]> {
  const snapshots: SortSnapshot[] = [];
  for (const { column, sortKey } of checks) {
    if (!headers.includes(column)) continue;
    for (const direction of ['ascending', 'descending'] as SortDirection[]) {
      const ariaSort = await table.reader.sortBy(column, direction, headers);
      snapshots.push({ column, direction, ariaSort, sortKey, values: await table.reader.readColumn(column, headers) });
    }
    onProgress(`Sorted by ${column} ascending and descending`);
  }
  return snapshots;
}
