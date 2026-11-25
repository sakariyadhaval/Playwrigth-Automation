import type { Finding, QualityReport, RuleResult, Severity } from '../core/types';
import { formatRefs, percent } from '../utils/text';

/** Findings rendered per rule; the JSON report always holds all of them. */
const MAX_FINDINGS_RENDERED = 200;

const escapeHtml = (value: unknown): string =>
  String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const STATUS_ICON: Record<RuleResult['status'], string> = { passed: '✅', warning: '⚠️', failed: '❌', skipped: '⏭️' };
const SEVERITY_ORDER: Record<Severity, number> = { error: 0, warning: 1, info: 2 };

function findingRows(findings: Finding[]): string {
  const sorted = [...findings].sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
  const rows = sorted.slice(0, MAX_FINDINGS_RENDERED).map(
    (f) => `<tr>
      <td><span class="sev ${f.severity}">${f.severity}</span>${f.inferred ? '<span class="tag" title="Expectation inferred from the data">inferred</span>' : ''}</td>
      <td>${escapeHtml(f.column ?? '—')}</td>
      <td>${escapeHtml(f.message)}${f.expected ? `<div class="muted">Expected: ${escapeHtml(f.expected)}</div>` : ''}</td>
      <td class="mono">${escapeHtml(formatRefs(f.rows) || '—')}</td>
    </tr>`,
  );
  const more = sorted.length > MAX_FINDINGS_RENDERED ? `<tr><td colspan="4" class="muted">${sorted.length - MAX_FINDINGS_RENDERED} more finding(s) in quality-report.json</td></tr>` : '';
  return rows.join('') + more;
}

function ruleSection(result: RuleResult): string {
  const counts = (['error', 'warning', 'info'] as Severity[])
    .map((s) => [s, result.findings.filter((f) => f.severity === s).length] as const)
    .filter(([, n]) => n)
    .map(([s, n]) => `<span class="sev ${s}">${n} ${s}</span>`)
    .join(' ');
  const body = result.findings.length
    ? `<table><thead><tr><th>Severity</th><th>Column</th><th>Finding</th><th>Rows (page:row)</th></tr></thead><tbody>${findingRows(result.findings)}</tbody></table>`
    : `<p class="muted">${result.status === 'skipped' ? 'Not applicable.' : 'No issues found.'}</p>`;
  return `<details class="rule ${result.status}" ${result.status === 'failed' ? 'open' : ''}>
    <summary><span>${STATUS_ICON[result.status]} <b>${escapeHtml(result.title)}</b> — ${result.status.toUpperCase()}</span><span>${counts}</span></summary>
    <p class="muted">${escapeHtml(result.description)}<br/>Agent decision: ${escapeHtml(result.reason)}</p>
    ${body}
  </details>`;
}

export function renderHtmlReport(report: QualityReport): string {
  const s = report.summary;
  const card = (label: string, value: string | number, cls = '') => `<div class="card ${cls}"><div class="value">${escapeHtml(value)}</div><div class="label">${escapeHtml(label)}</div></div>`;
  const scoreClass = s.qualityScore >= 95 ? 'good' : s.qualityScore >= 80 ? 'fair' : 'bad';
  const profiles = report.profiles
    .map(
      (p) => `<tr><td>${escapeHtml(p.column)}</td><td>${escapeHtml(p.inferredType)}</td><td>${percent(p.typeConfidence)}</td><td>${percent(p.fillRate)}</td><td>${p.blank}</td><td>${p.distinct}</td><td class="mono">${escapeHtml(p.dominantShape)}</td>
        <td>${escapeHtml(p.topValues.slice(0, 3).map((v) => `${v.value} (${v.count})`).join(', '))}</td></tr>`,
    )
    .join('');

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>${escapeHtml(report.title)}</title>
<style>
  body{font-family:Segoe UI,Arial,sans-serif;margin:0;background:#f4f6f9;color:#1f2933}
  header{background:#1e3a5f;color:#fff;padding:20px 32px}header h1{margin:0 0 4px;font-size:22px}
  header .meta{opacity:.85;font-size:13px}main{padding:24px 32px;max-width:1400px}
  h2{font-size:17px;margin:28px 0 10px}
  .cards{display:flex;flex-wrap:wrap;gap:12px}.card{background:#fff;border-radius:8px;padding:14px 18px;min-width:120px;box-shadow:0 1px 3px #0002}
  .card .value{font-size:24px;font-weight:600}.card .label{font-size:12px;color:#616e7c;text-transform:uppercase}
  .card.good .value{color:#1b873f}.card.fair .value{color:#b7791f}.card.bad .value,.card.err .value{color:#c53030}.card.warn .value{color:#b7791f}
  table{width:100%;border-collapse:collapse;background:#fff;font-size:13px}th,td{padding:6px 10px;border-bottom:1px solid #e4e7eb;text-align:left;vertical-align:top}
  th{background:#eef2f7}.mono{font-family:Consolas,monospace;font-size:12px}.muted{color:#616e7c;font-size:12px}
  .sev{display:inline-block;border-radius:10px;padding:1px 8px;font-size:11px;font-weight:600;text-transform:uppercase;margin-right:4px}
  .sev.error{background:#fde8e8;color:#c53030}.sev.warning{background:#fef3c7;color:#92400e}.sev.info{background:#e0ecff;color:#1e429f}
  .tag{font-size:10px;color:#616e7c;border:1px solid #cbd2d9;border-radius:8px;padding:0 6px}
  details.rule{background:#fff;border-radius:8px;margin:10px 0;box-shadow:0 1px 3px #0002;border-left:5px solid #9aa5b1}
  details.rule.passed{border-color:#1b873f}details.rule.warning{border-color:#d69e2e}details.rule.failed{border-color:#c53030}
  details.rule summary{cursor:pointer;padding:12px 16px;display:flex;justify-content:space-between;gap:12px}
  details.rule > p, details.rule > table{margin:0 16px 12px;width:calc(100% - 32px)}
  ul{background:#fff;border-radius:8px;padding:12px 32px;box-shadow:0 1px 3px #0002;font-size:14px}li{margin:4px 0}
</style></head>
<body>
<header><h1>🤖 ${escapeHtml(report.title)}</h1>
<div class="meta">Table: ${escapeHtml(report.table)} · ${escapeHtml(report.url)}${report.environment ? ` · Environment: ${escapeHtml(report.environment)}` : ''} · Captured ${escapeHtml(report.capturedAt)} · Analysed in ${report.analysisMs} ms</div></header>
<main>
<h2>Summary</h2>
<div class="cards">
  ${card('Quality score', `${s.qualityScore}%`, scoreClass)}
  ${card('Rows read', s.totalRows)}
  ${card('Pages read', `${s.pagesRead}${s.reportedTotalPages ? ` / ${s.reportedTotalPages}` : ''}`)}
  ${card('Clean rows', s.cleanRows)}
  ${card('Errors', s.errors, s.errors ? 'err' : '')}
  ${card('Warnings', s.warnings, s.warnings ? 'warn' : '')}
  ${card('Info', s.infos)}
  ${card('Rules passed', `${s.rulesPassed} / ${report.results.length - s.rulesSkipped}`)}
</div>
<h2>Validation results</h2>
${report.results.map(ruleSection).join('\n')}
<h2>Recommendations</h2>
<ul>${report.recommendations.map((r) => `<li>${escapeHtml(r)}</li>`).join('')}</ul>
<h2>Column profiles (inferred)</h2>
<table><thead><tr><th>Column</th><th>Inferred type</th><th>Confidence</th><th>Populated</th><th>Blank</th><th>Distinct</th><th>Dominant pattern</th><th>Top values</th></tr></thead><tbody>${profiles}</tbody></table>
<h2>Agent observations</h2>
<ul>${report.observations.map((o) => `<li>${escapeHtml(o)}</li>`).join('')}</ul>
</main></body></html>`;
}

/** Plain-text summary for logs and the Extent step output. */
export function renderTextSummary(report: QualityReport): string {
  const s = report.summary;
  const lines = [
    `${report.title}`,
    `Rows: ${s.totalRows} | Pages: ${s.pagesRead}${s.reportedTotalPages ? `/${s.reportedTotalPages}` : ''} | Quality score: ${s.qualityScore}% | Errors: ${s.errors} | Warnings: ${s.warnings} | Info: ${s.infos}`,
    ...report.results.map((r) => `  ${STATUS_ICON[r.status]} ${r.title}: ${r.status} (${r.findings.length} finding(s)) — ${r.reason}`),
  ];
  return lines.join('\n');
}
