import { test, expect } from '@playwright/test';
import { DataQualityAgent } from '../../src/analysis/data-quality-agent';
import type { DataRow, DatasetCapture, QualityReport, RuleId, TableSchema } from '../../src/core/types';
import { renderHtmlReport } from '../../src/reporting/html-report';

const schema: TableSchema = {
  name: 'Synthetic customers',
  columns: {
    Name: { required: true },
    Email: { required: true, format: 'email', unique: true },
    Status: { allowedValues: ['Active', 'Inactive'] },
  },
  defaultSort: { column: 'Name', direction: 'ascending' },
  pageSize: 3,
};

const row = (Name: string, Email: string, Status = 'Active'): DataRow => ({ Name, Email, Status });

function capture(pages: DataRow[][], overrides: Partial<DatasetCapture> = {}): DatasetCapture {
  return {
    table: 'Synthetic customers',
    url: 'about:blank',
    capturedAt: new Date(0).toISOString(),
    headers: ['Name', 'Email', 'Status', ''],
    pageSize: 3,
    reportedTotalPages: pages.length,
    pages: pages.map((rows, i) => ({ pageNumber: i + 1, reportedPage: i + 1, reportedTotalPages: pages.length, rows })),
    revisitedFirstPage: pages[0],
    stalledTransitions: [],
    sortSnapshots: [],
    truncated: false,
    ...overrides,
  };
}

const messages = (report: QualityReport, rule: RuleId) => report.results.find((r) => r.rule === rule)!.findings.map((f) => f.message);
const statusOf = (report: QualityReport, rule: RuleId) => report.results.find((r) => r.rule === rule)!.status;

test.describe('DataQualityAgent', () => {
  test('a clean, consistently paged table passes every rule', () => {
    const pages = [
      [row('Adams, Amy', 'amy@va.gov'), row('Baker, Bob', 'bob@va.gov'), row('Clark, Cy', 'cy@va.gov', 'Inactive')],
      [row('Davis, Dee', 'dee@va.gov'), row('Evans, Eve', 'eve@va.gov'), row('Ford, Fay', 'fay@va.gov')],
      [row('Green, Gus', 'gus@va.gov')],
    ];
    const report = new DataQualityAgent(schema).analyze(
      capture(pages, {
        sortSnapshots: [
          { column: 'Name', direction: 'ascending', ariaSort: 'ascending', sortKey: 'text', values: ['Adams, Amy', 'Baker, Bob', 'Clark, Cy'] },
          { column: 'Name', direction: 'descending', ariaSort: 'descending', sortKey: 'text', values: ['Green, Gus', 'Ford, Fay', 'Evans, Eve'] },
        ],
      }),
    );

    expect(report.summary).toMatchObject({ totalRows: 7, errors: 0, warnings: 0, rulesFailed: 0, qualityScore: 100 });
    expect(report.results.filter((r) => r.status !== 'passed').map((r) => r.rule)).toEqual([]);
  });

  test('seeded defects are reported by the matching rule with their page and row', () => {
    const pages = [
      [row('Adams, Amy', 'amy@va.gov'), row('Baker, Bob', 'bob-at-va.gov'), row('Clark, Cy', 'cy@va.gov', 'Actve')],
      [row('Davis, Dee', 'dee@va.gov'), row('Davis, Dee', 'dee@va.gov'), row('Abbott, Al', '', 'Inactive')],
      [row('Clark, Cy', 'cy@va.gov', 'Actve')],
    ];
    const report = new DataQualityAgent(schema).analyze(
      capture(pages, {
        reportedTotalPages: 4,
        revisitedFirstPage: [pages[0][1], pages[0][0], pages[0][2]],
        stalledTransitions: [3],
        sortSnapshots: [{ column: 'Name', direction: 'ascending', ariaSort: null, sortKey: 'text', values: [] }],
      }),
    );

    for (const rule of ['duplicates', 'missing-fields', 'formats', 'status-values', 'sorting', 'pagination'] as RuleId[]) {
      expect(statusOf(report, rule), `${rule} fails`).toBe('failed');
    }

    const davis = report.results.find((r) => r.rule === 'duplicates')!.findings.find((f) => f.message.includes('Davis'));
    expect(davis?.rows).toEqual([{ page: 2, row: 1 }, { page: 2, row: 2 }]);
    expect(messages(report, 'missing-fields')).toContain("Required 'Email' is blank in 1 of 7 rows");
    expect(messages(report, 'formats').some((m) => m.includes("'bob-at-va.gov' is not a valid email"))).toBe(true);
    expect(messages(report, 'status-values').some((m) => m.includes("'Actve' is not an allowed Status"))).toBe(true);
    expect(messages(report, 'sorting').some((m) => m.includes("'Davis, Dee' comes before 'Abbott, Al'"))).toBe(true);
    expect(messages(report, 'sorting').some((m) => m.includes("did not mark it ascending"))).toBe(true);

    const pagination = messages(report, 'pagination');
    expect(pagination).toContain('Paginator reports 4 page(s) but 3 could be navigated');
    expect(pagination.some((m) => m.startsWith('Row is repeated on pages 1, 3'))).toBe(true);
    expect(pagination.some((m) => m.startsWith('Returning to page 1 shows different rows'))).toBe(true);
    expect(pagination).toContain('Moving to page 3 did not change the rows shown');
    expect(report.summary.qualityScore).toBeLessThan(100);
  });

  test('columns missing from the schema are validated from inferred types and value sets', () => {
    const rows = Array.from({ length: 25 }, (_, i): DataRow => ({
      Name: `Person${String.fromCharCode(97 + (i % 26))}, Test`,
      Email: `p${i}@va.gov`,
      Status: 'Active',
      Contact: i === 7 ? 'not-an-email' : `c${i}@va.gov`,
      Tier: i === 3 ? 'gold' : i % 2 ? 'Gold' : 'Silver',
    }));
    const report = new DataQualityAgent({ ...schema, pageSize: 25, defaultSort: undefined }).analyze(
      capture([rows], { headers: ['Name', 'Email', 'Status', 'Contact', 'Tier'], pageSize: 25 }),
    );

    const contact = report.results.find((r) => r.rule === 'formats')!.findings.find((f) => f.column === 'Contact');
    expect(contact).toMatchObject({ severity: 'warning', inferred: true, value: 'not-an-email', rows: [{ page: 1, row: 8 }] });
    const tier = report.results.find((r) => r.rule === 'status-values')!.findings.find((f) => f.column === 'Tier');
    expect(tier).toMatchObject({ severity: 'warning', inferred: true });
    expect(tier?.message).toContain('inconsistent casing');
  });

  test('the HTML report escapes table values', () => {
    const report = new DataQualityAgent(schema).analyze(capture([[row('<script>alert(1)</script>, X', 'bad')]]));
    const html = renderHtmlReport(report);
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;');
  });
});
