import type { AnalysisContext, Finding, RowRecord } from '../../core/types';
import { formatByName, isFormatName, type FormatName } from '../../utils/formats';
import { TYPE_CONFIDENCE_THRESHOLD } from '../column-profiler';

/** Findings per column/check kept in full; the rest are rolled into one summary finding so reports stay readable. */
export const MAX_FINDINGS_PER_CHECK = 50;

export function capFindings(findings: Finding[], label: string, limit = MAX_FINDINGS_PER_CHECK): Finding[] {
  if (findings.length <= limit) return findings;
  const hidden = findings.slice(limit);
  const rows = hidden.flatMap((f) => f.rows ?? []);
  const worst = hidden.some((f) => f.severity === 'error') ? 'error' : hidden.some((f) => f.severity === 'warning') ? 'warning' : 'info';
  return [
    ...findings.slice(0, limit),
    { ...hidden[0], severity: worst, value: undefined, message: `${hidden.length} more ${label} finding(s) not listed individually`, rows },
  ];
}

export interface ExpectedFormat {
  name: string;
  description: string;
  test(value: string): boolean;
  inferred: boolean;
}

/** Schema format/pattern first; otherwise a confidently inferred format. */
export function expectedFormat(ctx: AnalysisContext, column: string): ExpectedFormat | undefined {
  const hint = ctx.hint(column);
  if (hint.pattern) {
    const pattern = hint.pattern;
    return { name: 'pattern', description: String(pattern), test: (v) => pattern.test(v), inferred: false };
  }
  if (hint.format) {
    const format = formatByName(hint.format);
    return { ...format, inferred: false };
  }
  const profile = ctx.profiles[column];
  if (profile && isFormatName(profile.inferredType) && profile.typeConfidence >= TYPE_CONFIDENCE_THRESHOLD) {
    const format = formatByName(profile.inferredType as FormatName);
    return { ...format, inferred: true };
  }
  return undefined;
}

export const refsOf = (records: RowRecord[]) => records.map((r) => r.ref);
