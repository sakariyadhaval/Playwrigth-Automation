import type { Finding, ValidationRule } from '../../core/types';
import { groupBy, isBlank, preview, rowKey } from '../../utils/text';
import { capFindings } from './rule-helpers';

export const paginationRule: ValidationRule = {
  id: 'pagination',
  title: 'Pagination consistency',
  description: 'Page counts and sizes, paginator claims, rows repeated across pages, stalled page changes and page-1 stability.',

  plan(ctx) {
    const { pages, reportedTotalPages } = ctx.capture;
    if (!pages.length) return { apply: false, reason: 'No page was read' };
    if (pages.length === 1 && !reportedTotalPages) return { apply: false, reason: 'The table has a single page and no paginator' };
    return { apply: true, reason: `Checking ${pages.length} page(s)${reportedTotalPages ? ` against ${reportedTotalPages} reported` : ''}` };
  },

  run(ctx) {
    const { capture, columns } = ctx;
    const findings: Finding[] = [];
    const pages = capture.pages;
    const pageSize = ctx.schema.pageSize ?? capture.pageSize;
    const total = capture.reportedTotalPages;

    if (ctx.schema.pageSize && capture.pageSize && ctx.schema.pageSize !== capture.pageSize) {
      findings.push({ rule: 'pagination', severity: 'error', expected: String(ctx.schema.pageSize), value: String(capture.pageSize), message: `Rows per page shows ${capture.pageSize}, expected ${ctx.schema.pageSize}` });
    }
    if (total !== undefined && Number.isFinite(total) && !capture.truncated && pages.length !== total) {
      findings.push({ rule: 'pagination', severity: 'error', expected: String(total), value: String(pages.length), message: `Paginator reports ${total} page(s) but ${pages.length} could be navigated` });
    }

    pages.forEach((page, i) => {
      const isLast = i === pages.length - 1 && !capture.truncated;
      if (page.reportedPage !== undefined && page.reportedPage !== page.pageNumber) {
        findings.push({ rule: 'pagination', severity: 'error', expected: String(page.pageNumber), value: String(page.reportedPage), message: `Page ${page.pageNumber} was labelled page ${page.reportedPage} by the paginator` });
      }
      if (total !== undefined && page.reportedTotalPages !== undefined && Number.isFinite(total) && page.reportedTotalPages !== total) {
        findings.push({ rule: 'pagination', severity: 'error', expected: String(total), value: String(page.reportedTotalPages), message: `Total page count changed to ${page.reportedTotalPages} on page ${page.pageNumber} (was ${total})` });
      }
      if (!page.rows.length) {
        findings.push({ rule: 'pagination', severity: 'error', message: `Page ${page.pageNumber} lists no rows`, rows: [{ page: page.pageNumber, row: 0 }] });
      } else if (pageSize && !isLast && page.rows.length !== pageSize) {
        findings.push({ rule: 'pagination', severity: 'error', expected: String(pageSize), value: String(page.rows.length), message: `Page ${page.pageNumber} lists ${page.rows.length} rows; every page except the last should list ${pageSize}` });
      } else if (pageSize && isLast && page.rows.length > pageSize) {
        findings.push({ rule: 'pagination', severity: 'error', expected: `<= ${pageSize}`, value: String(page.rows.length), message: `Last page lists ${page.rows.length} rows, more than the page size ${pageSize}` });
      }
    });

    for (const pageNumber of capture.stalledTransitions) {
      findings.push({ rule: 'pagination', severity: 'error', message: `Moving to page ${pageNumber} did not change the rows shown`, rows: [{ page: pageNumber, row: 0 }] });
    }

    const overlaps: Finding[] = [];
    for (const group of groupBy(ctx.records, (r) => rowKey(r.data, columns)).values()) {
      const pagesSeen = [...new Set(group.map((r) => r.ref.page))];
      if (pagesSeen.length < 2) continue;
      const sample = columns.map((c) => group[0].data[c]).filter((v) => !isBlank(v)).join(' | ');
      overlaps.push({
        rule: 'pagination',
        severity: 'error',
        message: `Row is repeated on pages ${pagesSeen.join(', ')}: ${preview(sample, 100)}`,
        rows: group.map((r) => r.ref),
      });
    }
    findings.push(...capFindings(overlaps, 'cross-page repeat'));

    if (capture.revisitedFirstPage && pages[0]) {
      const original = pages[0].rows.map((r) => rowKey(r, columns));
      const revisited = capture.revisitedFirstPage.map((r) => rowKey(r, columns));
      const moved = original.map((key, i) => (revisited[i] === key ? -1 : i)).filter((i) => i >= 0);
      if (moved.length || original.length !== revisited.length) {
        findings.push({
          rule: 'pagination',
          severity: 'error',
          message: `Returning to page 1 shows different rows: ${moved.length} position(s) changed, ${original.length} row(s) before vs ${revisited.length} after`,
          rows: moved.slice(0, 50).map((i) => ({ page: 1, row: i + 1 })),
        });
      }
    }

    if (capture.truncated) {
      findings.push({ rule: 'pagination', severity: 'info', message: `Only the first ${pages.length} of ${total ?? 'unknown'} page(s) were read (page limit); total-page and last-page checks were skipped` });
    }
    return findings;
  },
};
