import type {
  AnalysisContext,
  DatasetCapture,
  Finding,
  QualityReport,
  QualitySummary,
  RowRecord,
  RuleResult,
  RuleStatus,
  TableSchema,
  ValidationRule,
} from '../core/types';
import type { SortCheck } from '../core/data-collector';
import { isFormatName } from '../utils/formats';
import { formatRef, percent } from '../utils/text';
import { profileColumns } from './column-profiler';
import { defaultRules, sortKeyFor } from './rules';

export interface AgentOptions {
  rules?: readonly ValidationRule[];
  title?: string;
  environment?: string;
}

const RECOMMENDATIONS: Record<string, string> = {
  duplicates: 'Investigate duplicate records at the source (missing unique constraints or double inserts) and de-duplicate the affected rows.',
  'missing-fields': 'Backfill the blank required values, or relax the schema if the field is genuinely optional.',
  formats: 'Normalise the badly formatted values at entry (input masks / server-side validation) and correct the existing records.',
  'status-values': 'Map unexpected status values to the allowed set and enforce the list with a lookup or enum constraint.',
  sorting: 'Check the sort key/collation used by the server for the affected columns and that every page uses the same order.',
  pagination: 'Check the paging query (stable ORDER BY with a unique tie-breaker, offset/limit) and the paginator page counts.',
};

/**
 * Rule-based data-quality agent: observe (capture) -> profile -> plan -> validate -> reflect.
 * Everything runs locally on the captured data; no table data leaves the machine.
 */
export class DataQualityAgent {
  private readonly rules: readonly ValidationRule[];

  constructor(private readonly schema: TableSchema, private readonly options: AgentOptions = {}) {
    this.rules = options.rules ?? defaultRules;
  }

  /** Builds the analysis context: JSON row records plus a profile of every column. */
  buildContext(capture: DatasetCapture): AnalysisContext {
    const ignored = new Set(this.schema.ignoreColumns ?? []);
    const columns = capture.headers.filter((h) => h && !ignored.has(h));
    const records: RowRecord[] = capture.pages.flatMap((page) =>
      page.rows.map((data, i) => ({ ref: { page: page.pageNumber, row: i + 1 }, data })),
    );
    const schema = this.schema;
    return {
      capture,
      schema,
      columns,
      records,
      profiles: profileColumns(columns, records),
      hint: (column) => schema.columns[column] ?? {},
    };
  }

  /** Header sort checks worth performing in the UI, planned from the observed data and the schema. */
  planSortChecks(capture: DatasetCapture): SortCheck[] {
    const ctx = this.buildContext(capture);
    return ctx.columns.filter((c) => ctx.hint(c).sortable !== false).map((column) => ({ column, sortKey: sortKeyFor(ctx, column) }));
  }

  analyze(capture: DatasetCapture): QualityReport {
    const started = Date.now();
    const ctx = this.buildContext(capture);
    const results = this.rules.map((rule) => this.runRule(rule, ctx));
    const summary = this.summarize(ctx, results);

    return {
      title: this.options.title ?? `${capture.table} data-quality report`,
      table: capture.table,
      url: capture.url,
      environment: this.options.environment,
      capturedAt: capture.capturedAt,
      generatedAt: new Date().toISOString(),
      analysisMs: Date.now() - started,
      columns: ctx.columns,
      profiles: ctx.columns.map((c) => ctx.profiles[c]),
      observations: this.observe(ctx),
      results,
      summary,
      recommendations: this.recommend(results, summary),
    };
  }

  private runRule(rule: ValidationRule, ctx: AnalysisContext): RuleResult {
    const started = Date.now();
    const base = { rule: rule.id, title: rule.title, description: rule.description };
    let decision;
    let findings: Finding[] = [];
    try {
      decision = rule.plan(ctx);
      if (decision.apply) findings = rule.run(ctx);
    } catch (error) {
      decision ??= { apply: true, reason: 'Planning failed' };
      findings = [{ rule: rule.id, severity: 'error', message: `Rule crashed: ${(error as Error)?.message ?? error}` }];
    }
    const status: RuleStatus = !decision.apply
      ? 'skipped'
      : findings.some((f) => f.severity === 'error')
        ? 'failed'
        : findings.some((f) => f.severity === 'warning')
          ? 'warning'
          : 'passed';
    return { ...base, status, reason: decision.reason, findings, durationMs: Date.now() - started };
  }

  private summarize(ctx: AnalysisContext, results: RuleResult[]): QualitySummary {
    const findings = results.flatMap((r) => r.findings);
    const count = (severity: Finding['severity']) => findings.filter((f) => f.severity === severity).length;
    const flagged = new Set(findings.filter((f) => f.severity !== 'info').flatMap((f) => (f.rows ?? []).filter((r) => r.row > 0).map(formatRef)));
    const totalRows = ctx.records.length;
    const cleanRows = ctx.records.filter((r) => !flagged.has(formatRef(r.ref))).length;
    const status = (s: RuleStatus) => results.filter((r) => r.status === s).length;
    return {
      totalRows,
      pagesRead: ctx.capture.pages.length,
      reportedTotalPages: ctx.capture.reportedTotalPages,
      truncated: ctx.capture.truncated,
      errors: count('error'),
      warnings: count('warning'),
      infos: count('info'),
      rulesPassed: status('passed'),
      rulesWithWarnings: status('warning'),
      rulesFailed: status('failed'),
      rulesSkipped: status('skipped'),
      cleanRows,
      qualityScore: totalRows ? Math.round((cleanRows / totalRows) * 1000) / 10 : 0,
    };
  }

  /** The agent's reasoning: what it saw and what it inferred about each column. */
  private observe(ctx: AnalysisContext): string[] {
    const { capture } = ctx;
    const lines = [
      `Read ${ctx.records.length} rows from ${capture.pages.length} page(s)${capture.reportedTotalPages ? ` (paginator reports ${capture.reportedTotalPages})` : ''}${capture.truncated ? ', stopped at the page limit' : ''}.`,
      `Detected ${ctx.columns.length} data columns: ${ctx.columns.join(', ')}.`,
    ];
    for (const column of ctx.columns) {
      const p = ctx.profiles[column];
      const hint = ctx.hint(column);
      const declared = [hint.required && 'required', hint.unique && 'unique', hint.format && `format ${hint.format}`, hint.allowedValues && `${hint.allowedValues.length} allowed values`]
        .filter(Boolean)
        .join(', ');
      const type =
        p.inferredType === 'enum'
          ? `status/enum with ${p.distinct} values (${p.topValues.slice(0, 5).map((v) => `${v.value}: ${v.count}`).join(', ')})`
          : isFormatName(p.inferredType)
            ? `${p.inferredType} (${percent(p.typeConfidence)} of values match)`
            : p.inferredType;
      lines.push(`${column}: inferred ${type}; ${percent(p.fillRate)} populated, ${percent(p.distinctRatio)} distinct${declared ? `; schema: ${declared}` : '; not in schema'}.`);
    }
    return lines;
  }

  private recommend(results: RuleResult[], summary: QualitySummary): string[] {
    const recommendations = results
      .filter((r) => r.status === 'failed' || r.status === 'warning')
      .map((r) => `${r.title}: ${RECOMMENDATIONS[r.rule]}`);
    if (summary.truncated) recommendations.push('Only part of the table was read; run with AGENTIC_MAX_PAGES=0 for full coverage.');
    if (!recommendations.length) recommendations.push('No action needed: every applicable data-quality rule passed.');
    return recommendations;
  }
}
