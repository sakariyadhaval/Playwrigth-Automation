import { sharedBrowserTest as test, expect } from '../../../tests/support/fixtures';
import { environmentName } from '../../../tests/support/config';
import { report } from '../../../tests/support/reporting/report-logger';
import { DataQualityAgent } from '../../src/analysis/data-quality-agent';
import { captureDataset, captureSortSnapshots } from '../../src/core/data-collector';
import { agenticSettings, isBlocking } from '../../src/core/settings';
import type { Finding } from '../../src/core/types';
import { publishReport } from '../../src/reporting/report-publisher';
import { formatRefs } from '../../src/utils/text';
import { ManageCustomersTablePage } from '../../pages/manage-customers-table.page';
import { manageCustomersSchema } from '../../schemas/manage-customers.schema';

const FINDINGS_LOGGED_PER_RULE = 15;

const logFinding = (f: Finding) => {
  const line = `${f.column ? `[${f.column}] ` : ''}${f.message}${f.rows?.length ? ` @ ${formatRefs(f.rows, 5)}` : ''}`;
  if (f.severity === 'error') report.fail(line);
  else if (f.severity === 'warning') report.warning(line);
  else report.info(line);
};

test.describe('Agentic data validation', () => {
  test('Manage Customers table: agentic data-quality analysis', async ({ page }) => {
    test.setTimeout(agenticSettings.testTimeoutMs);
    report.category('Agentic validation', 'Data quality');
    report.description(
      'Reads every page of the Manage Customers table into JSON rows, profiles the data, and validates duplicates, missing fields, formats, status values, sorting and pagination.',
    );

    const table = new ManageCustomersTablePage(page);
    const agent = new DataQualityAgent(manageCustomersSchema, { environment: environmentName });

    const capture = await test.step('Observe: read every page of the customer table into JSON rows', () =>
      captureDataset(table, manageCustomersSchema, { maxPages: agenticSettings.maxPages, onProgress: report.info }),
    );
    expect(capture.pages[0]?.rows.length ?? 0, 'The customer table lists rows to analyse').toBeGreaterThan(0);

    if (agenticSettings.sortChecks) {
      await test.step('Plan and act: sort by each column through its header', async () => {
        const checks = agent.planSortChecks(capture);
        report.info(`Planned sort checks: ${checks.map((c) => `${c.column} (${c.sortKey})`).join(', ')}`);
        capture.sortSnapshots = await captureSortSnapshots(table, capture.headers, checks, report.info);
      });
    } else {
      await report.skipStep('Plan and act: sort by each column through its header', 'AGENTIC_SORT_CHECKS=false');
    }

    const result = await test.step('Analyse: profile the columns and run the data-quality rules', () => {
      const analysis = agent.analyze(capture);
      analysis.observations.forEach((o) => report.info(o));
      return analysis;
    });

    await test.step('Report: publish the data-quality report', async () => {
      const published = await publishReport(result, capture);
      report.info(`Data-quality report written to ${published.htmlPath}`);
      report.info(`Quality score ${result.summary.qualityScore}% (${result.summary.cleanRows}/${result.summary.totalRows} clean rows)`);
    });

    for (const rule of result.results) {
      await test.step(`Validate: ${rule.title}`, async (step) => {
        step.skip(rule.status === 'skipped', rule.reason);
        report.info(rule.reason);
        rule.findings.slice(0, FINDINGS_LOGGED_PER_RULE).forEach(logFinding);
        if (rule.findings.length > FINDINGS_LOGGED_PER_RULE) {
          report.info(`${rule.findings.length - FINDINGS_LOGGED_PER_RULE} more finding(s) are in the data-quality report`);
        }
        const blocking = rule.findings.filter((f) => isBlocking(f.severity, agenticSettings.failOn));
        await report.verify(
          `${rule.title}: no ${agenticSettings.failOn === 'warning' ? 'errors or warnings' : 'errors'} (${rule.findings.length} finding(s) in total)`,
          () => expect(blocking.length, `${rule.title} blocking findings`).toBe(0),
          { soft: true },
        );
      });
    }
  });
});
