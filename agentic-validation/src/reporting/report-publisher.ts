import { test } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';
import type { DatasetCapture, QualityReport } from '../core/types';
import { slugify } from '../utils/text';
import { renderHtmlReport, renderTextSummary } from './html-report';

export const REPORTS_ROOT = path.resolve(__dirname, '..', '..', 'reports');

export interface PublishedReport {
  directory: string;
  htmlPath: string;
  jsonPath: string;
  dataPath: string;
  summary: string;
}

/**
 * Writes quality-report.html, quality-report.json and table-data.json (every row as a JSON object)
 * to agentic-validation/reports/<table>-<timestamp>/ and attaches them to the running test (Extent report).
 */
export async function publishReport(report: QualityReport, capture: DatasetCapture, root = REPORTS_ROOT): Promise<PublishedReport> {
  const stamp = report.generatedAt.replace(/[:.]/g, '-');
  const directory = path.join(root, `${slugify(report.table)}-${stamp}`);
  fs.mkdirSync(directory, { recursive: true });

  const htmlPath = path.join(directory, 'quality-report.html');
  const jsonPath = path.join(directory, 'quality-report.json');
  const dataPath = path.join(directory, 'table-data.json');
  const rows = capture.pages.flatMap((p) => p.rows.map((row, i) => ({ page: p.pageNumber, row: i + 1, ...row })));

  fs.writeFileSync(htmlPath, renderHtmlReport(report), 'utf8');
  fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2), 'utf8');
  fs.writeFileSync(dataPath, JSON.stringify({ table: capture.table, url: capture.url, capturedAt: capture.capturedAt, headers: capture.headers, rows }, null, 2), 'utf8');

  const summary = renderTextSummary(report);
  const info = test.info();
  await info.attach('Data-quality report (HTML)', { path: htmlPath, contentType: 'text/html' });
  await info.attach('Data-quality report (JSON)', { path: jsonPath, contentType: 'application/json' });
  await info.attach('Table data (JSON rows)', { path: dataPath, contentType: 'application/json' });
  await info.attach('Data-quality summary', { body: summary, contentType: 'text/plain' });

  return { directory, htmlPath, jsonPath, dataPath, summary };
}
