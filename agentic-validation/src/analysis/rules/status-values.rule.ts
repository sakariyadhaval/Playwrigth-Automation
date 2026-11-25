import type { AnalysisContext, Finding, RowRecord, ValidationRule } from '../../core/types';
import { canonical, groupBy, isBlank, normalizeWhitespace, preview } from '../../utils/text';
import { capFindings } from './rule-helpers';

/** With this many values, a value used only once in an inferred status column is suspicious. */
const MIN_VALUES_FOR_RARE_CHECK = 50;
const RARE_SHARE = 0.01;

const statusColumns = (ctx: AnalysisContext) =>
  ctx.columns.filter((c) => {
    const hint = ctx.hint(c);
    const type = ctx.profiles[c].inferredType;
    return hint.allowedValues || hint.status || type === 'enum' || type === 'boolean';
  });

function statusValues(ctx: AnalysisContext, column: string): { value: string; record: RowRecord }[] {
  const separator = ctx.hint(column).multiValueSeparator;
  return ctx.records.flatMap((record) => {
    const cell = record.data[column];
    if (isBlank(cell)) return [];
    const parts = separator ? cell.split(separator) : [cell];
    return parts.map(normalizeWhitespace).filter(Boolean).map((value) => ({ value, record }));
  });
}

export const statusValuesRule: ValidationRule = {
  id: 'status-values',
  title: 'Invalid status values',
  description: 'Status/enum values outside the allowed set, inconsistent casing, and rare values that look like typos.',

  plan(ctx) {
    const columns = statusColumns(ctx);
    if (!columns.length) return { apply: false, reason: 'No status-like column was declared or inferred' };
    const describe = (c: string) => (ctx.hint(c).allowedValues ? `${c} (allowed list)` : `${c} (inferred ${ctx.profiles[c].inferredType})`);
    return { apply: true, reason: `Status columns: ${columns.map(describe).join(', ')}` };
  },

  run(ctx) {
    const findings: Finding[] = [];
    for (const column of statusColumns(ctx)) {
      const allowed = ctx.hint(column).allowedValues;
      const values = statusValues(ctx, column);
      const columnFindings: Finding[] = [];
      const byValue = groupBy(values, (v) => v.value);

      if (allowed) {
        const allowedCanonical = new Map(allowed.map((a) => [canonical(a), a]));
        for (const [value, hits] of byValue) {
          if (allowed.includes(value)) continue;
          const caseVariant = allowedCanonical.get(canonical(value));
          columnFindings.push({
            rule: 'status-values',
            severity: caseVariant ? 'warning' : 'error',
            column,
            value,
            expected: allowed.join(' | '),
            message: caseVariant
              ? `'${preview(value)}' differs only in casing from the allowed value '${caseVariant}'`
              : `'${preview(value)}' is not an allowed ${column} (allowed: ${allowed.join(', ')})`,
            rows: hits.map((h) => h.record.ref),
          });
        }
      } else {
        for (const variants of groupBy([...byValue.keys()], canonical).values()) {
          if (variants.length < 2) continue;
          const rows = variants.flatMap((v) => byValue.get(v)!.map((h) => h.record.ref));
          columnFindings.push({
            rule: 'status-values',
            severity: 'warning',
            column,
            value: variants.join(' / '),
            message: `'${column}' uses inconsistent casing for one value: ${variants.map((v) => `'${v}'`).join(', ')}`,
            rows,
            inferred: true,
          });
        }
        if (values.length >= MIN_VALUES_FOR_RARE_CHECK && byValue.size > 1) {
          for (const [value, hits] of byValue) {
            if (hits.length / values.length >= RARE_SHARE || hits.length > 1) continue;
            columnFindings.push({
              rule: 'status-values',
              severity: 'warning',
              column,
              value,
              message: `'${preview(value)}' occurs once among ${values.length} '${column}' values; possible typo or unexpected status`,
              rows: hits.map((h) => h.record.ref),
              inferred: true,
            });
          }
        }
      }
      findings.push(...capFindings(columnFindings, `${column} status`));
    }
    return findings;
  },
};
