import type { FormatName } from '../utils/formats';
import type { BlankOrder, SortDirection, SortKey } from '../utils/compare';

/** One table row converted to a JSON object keyed by column header. */
export type DataRow = Record<string, string>;

/** Human-readable (1-based) location of a row in the UI. */
export interface RowRef {
  page: number;
  row: number;
}

export interface RowRecord {
  ref: RowRef;
  data: DataRow;
}

export interface PageSnapshot {
  /** Position of the page in the crawl (1-based). */
  pageNumber: number;
  /** Page number the paginator claimed to show while the rows were read. */
  reportedPage?: number;
  reportedTotalPages?: number;
  rows: DataRow[];
}

export interface SortSnapshot {
  column: string;
  direction: SortDirection;
  /** aria-sort value of the header after sorting (null when the header exposes none). */
  ariaSort: string | null;
  sortKey: SortKey;
  /** Column values of the first page after sorting, in display order. */
  values: string[];
}

/** Everything the agent observed in the UI; the analysis never touches the browser. */
export interface DatasetCapture {
  table: string;
  url: string;
  capturedAt: string;
  headers: string[];
  pageSize?: number;
  reportedTotalPages?: number;
  pages: PageSnapshot[];
  /** Page 1 read again after the crawl, to prove the order is stable. */
  revisitedFirstPage?: DataRow[];
  /** Page numbers whose rows did not change after the paginator moved to them. */
  stalledTransitions: number[];
  sortSnapshots: SortSnapshot[];
  /** True when the crawl stopped at the page limit before the last page. */
  truncated: boolean;
}

export interface ColumnHint {
  /** Blank values are errors. */
  required?: boolean;
  /** Values must match this built-in format. */
  format?: FormatName;
  /** Values must match this custom pattern. */
  pattern?: RegExp;
  /** Values must be one of these (case-sensitive) status values. */
  allowedValues?: string[];
  /** Treat as a status/enum column even without an allowed-values list. */
  status?: boolean;
  /** Splits a cell holding several status values (e.g. "Internal, Research"). */
  multiValueSeparator?: RegExp;
  /** Non-blank values must be unique across the table. */
  unique?: boolean;
  /** Set false for columns that cannot be sorted. */
  sortable?: boolean;
  /** How the UI is expected to order the column; inferred from the data when omitted. */
  sortKey?: SortKey;
}

export interface TableSchema {
  name: string;
  /** Expected columns and their (optional) rules; columns not listed are profiled and validated by inference. */
  columns: Record<string, ColumnHint>;
  /** Headers to leave out of the data (e.g. action-button columns). */
  ignoreColumns?: string[];
  defaultSort?: { column: string; direction: SortDirection };
  pageSize?: number;
  /** Where blank values sort; defaults to 'low' (first when ascending, last when descending). */
  blankOrder?: BlankOrder;
}

export type Severity = 'error' | 'warning' | 'info';

export type RuleId = 'duplicates' | 'missing-fields' | 'formats' | 'status-values' | 'sorting' | 'pagination';

export interface Finding {
  rule: RuleId;
  severity: Severity;
  message: string;
  column?: string;
  value?: string;
  expected?: string;
  rows?: RowRef[];
  /** True when the expectation came from inference rather than the schema. */
  inferred?: boolean;
}

export type SemanticType = FormatName | 'enum' | 'text' | 'empty';

export interface ColumnProfile {
  column: string;
  total: number;
  filled: number;
  blank: number;
  fillRate: number;
  distinct: number;
  distinctRatio: number;
  inferredType: SemanticType;
  /** Share of non-blank values that support the inferred type (0..1). */
  typeConfidence: number;
  formatShares: Partial<Record<FormatName, number>>;
  dominantShape: string;
  dominantShapeShare: number;
  topValues: { value: string; count: number }[];
}

export interface AnalysisContext {
  capture: DatasetCapture;
  schema: TableSchema;
  /** Data columns (headers minus ignored and blank headers). */
  columns: string[];
  records: RowRecord[];
  profiles: Record<string, ColumnProfile>;
  hint(column: string): ColumnHint;
}

export interface RuleDecision {
  apply: boolean;
  reason: string;
}

export interface ValidationRule {
  id: RuleId;
  title: string;
  description: string;
  /** Lets the agent decide, from the observed data, whether the rule is meaningful. */
  plan(ctx: AnalysisContext): RuleDecision;
  run(ctx: AnalysisContext): Finding[];
}

export type RuleStatus = 'passed' | 'warning' | 'failed' | 'skipped';

export interface RuleResult {
  rule: RuleId;
  title: string;
  description: string;
  status: RuleStatus;
  reason: string;
  findings: Finding[];
  durationMs: number;
}

export interface QualitySummary {
  totalRows: number;
  pagesRead: number;
  reportedTotalPages?: number;
  truncated: boolean;
  errors: number;
  warnings: number;
  infos: number;
  rulesPassed: number;
  rulesWithWarnings: number;
  rulesFailed: number;
  rulesSkipped: number;
  /** Rows not referenced by any error or warning. */
  cleanRows: number;
  /** Percentage of clean rows (0..100). */
  qualityScore: number;
}

export interface QualityReport {
  title: string;
  table: string;
  url: string;
  environment?: string;
  capturedAt: string;
  generatedAt: string;
  analysisMs: number;
  columns: string[];
  profiles: ColumnProfile[];
  observations: string[];
  results: RuleResult[];
  summary: QualitySummary;
  recommendations: string[];
}
