import type { Finding, ValidationRule } from '../../core/types';
import { canonical, groupBy, isBlank, percent, preview, rowKey } from '../../utils/text';
import { capFindings, refsOf } from './rule-helpers';

/** Columns that are nearly unique are treated as natural keys even without a schema hint. */
const NEAR_UNIQUE_RATIO = 0.98;
const MIN_ROWS_FOR_KEY_INFERENCE = 20;

export const duplicateRowsRule: ValidationRule = {
  id: 'duplicates',
  title: 'Duplicate rows',
  description: 'Identical rows, and repeated values in columns that must (or appear to) be unique.',

  plan(ctx) {
    return ctx.records.length < 2
      ? { apply: false, reason: 'Fewer than two rows were read' }
      : { apply: true, reason: `Comparing ${ctx.records.length} rows across ${ctx.columns.length} columns` };
  },

  run(ctx) {
    const findings: Finding[] = [];

    for (const group of groupBy(ctx.records, (r) => rowKey(r.data, ctx.columns)).values()) {
      if (group.length < 2) continue;
      const sample = ctx.columns.map((c) => group[0].data[c]).filter((v) => !isBlank(v)).join(' | ');
      findings.push({
        rule: 'duplicates',
        severity: 'error',
        message: `Row appears ${group.length} times: ${preview(sample, 120)}`,
        rows: refsOf(group),
      });
    }

    for (const column of ctx.columns) {
      const hint = ctx.hint(column);
      const profile = ctx.profiles[column];
      const inferredKey =
        !hint.unique &&
        hint.unique !== false &&
        profile.filled >= MIN_ROWS_FOR_KEY_INFERENCE &&
        profile.distinctRatio >= NEAR_UNIQUE_RATIO &&
        profile.distinctRatio < 1 &&
        (profile.inferredType === 'email' || profile.inferredType === 'text');
      if (!hint.unique && !inferredKey) continue;

      const columnFindings: Finding[] = [];
      const filled = ctx.records.filter((r) => !isBlank(r.data[column]));
      for (const group of groupBy(filled, (r) => canonical(r.data[column])).values()) {
        if (group.length < 2) continue;
        // Identical rows are already reported as whole-row duplicates.
        if (new Set(group.map((r) => rowKey(r.data, ctx.columns))).size === 1) continue;
        columnFindings.push({
          rule: 'duplicates',
          severity: hint.unique ? 'error' : 'warning',
          column,
          value: group[0].data[column],
          message: hint.unique
            ? `'${preview(group[0].data[column])}' must be unique but appears ${group.length} times`
            : `'${preview(group[0].data[column])}' appears ${group.length} times in a column that is otherwise unique (${percent(profile.distinctRatio)} distinct)`,
          rows: refsOf(group),
          inferred: !hint.unique,
        });
      }
      findings.push(...capFindings(columnFindings, `${column} duplicate`));
    }
    return findings;
  },
};
