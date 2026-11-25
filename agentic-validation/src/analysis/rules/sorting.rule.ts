import type { AnalysisContext, Finding, ValidationRule } from '../../core/types';
import { findSortViolations, type SortKey } from '../../utils/compare';
import { preview } from '../../utils/text';
import { capFindings } from './rule-helpers';

/** Sort key from the schema, else from the column's inferred type. */
export function sortKeyFor(ctx: Pick<AnalysisContext, 'hint' | 'profiles'>, column: string): SortKey {
  const hinted = ctx.hint(column).sortKey;
  if (hinted) return hinted;
  switch (ctx.profiles[column]?.inferredType) {
    case 'datetime':
      return 'datetime';
    case 'date':
      return 'date';
    case 'integer':
    case 'decimal':
      return 'number';
    default:
      return 'text';
  }
}

export const sortingRule: ValidationRule = {
  id: 'sorting',
  title: 'Sorting issues',
  description: 'Default order across every page read, and the order produced by clicking each sortable header.',

  plan(ctx) {
    const parts: string[] = [];
    const defaultSort = ctx.schema.defaultSort;
    if (defaultSort && ctx.columns.includes(defaultSort.column)) parts.push(`default ${defaultSort.direction} order of ${defaultSort.column} across ${ctx.capture.pages.length} page(s)`);
    if (ctx.capture.sortSnapshots.length) parts.push(`${ctx.capture.sortSnapshots.length} header sort result(s)`);
    return parts.length ? { apply: true, reason: `Checking ${parts.join(' and ')}` } : { apply: false, reason: 'No default sort declared and no header sorting captured' };
  },

  run(ctx) {
    const findings: Finding[] = [];
    const blankOrder = ctx.schema.blankOrder ?? 'low';
    const defaultSort = ctx.schema.defaultSort;

    if (defaultSort && ctx.columns.includes(defaultSort.column)) {
      const { column, direction } = defaultSort;
      const key = sortKeyFor(ctx, column);
      const values = ctx.records.map((r) => r.data[column]);
      const violations = findSortViolations(values, direction, key, blankOrder).map((v): Finding => {
        const [previous, current] = [ctx.records[v.index - 1], ctx.records[v.index]];
        const crossesPage = previous && previous.ref.page !== current.ref.page;
        return {
          rule: 'sorting',
          severity: 'error',
          column,
          value: current.data[column],
          expected: `${direction} (${key})`,
          message: `Default order: '${preview(v.previous)}' comes before '${preview(v.current)}' — ${v.reason}${crossesPage ? ' (across a page boundary)' : ''}`,
          rows: previous ? [previous.ref, current.ref] : [current.ref],
        };
      });
      findings.push(...capFindings(violations, `${column} default-order`));
    }

    for (const snapshot of ctx.capture.sortSnapshots) {
      const { column, direction, sortKey } = snapshot;
      if (snapshot.ariaSort !== direction) {
        findings.push({
          rule: 'sorting',
          severity: 'error',
          column,
          expected: direction,
          value: snapshot.ariaSort ?? '(none)',
          message: `Clicking the '${column}' header did not mark it ${direction} (aria-sort is '${snapshot.ariaSort ?? 'missing'}')`,
        });
        continue;
      }
      const violations = findSortViolations(snapshot.values, direction, sortKey, blankOrder).map((v): Finding => ({
        rule: 'sorting',
        severity: 'error',
        column,
        value: v.current,
        expected: `${direction} (${sortKey})`,
        message: `Sorted ${direction} by '${column}': '${preview(v.previous)}' comes before '${preview(v.current)}' — ${v.reason}`,
        rows: [{ page: 1, row: v.index }, { page: 1, row: v.index + 1 }],
      }));
      findings.push(...capFindings(violations, `${column} ${direction}`));
    }
    return findings;
  },
};
