import type { Finding, ValidationRule } from '../../core/types';
import { groupBy, isBlank, percent, preview, valueShape } from '../../utils/text';
import { capFindings, expectedFormat, refsOf } from './rule-helpers';

/** Free-text columns whose values share one shape this strongly get their outliers flagged as info. */
const DOMINANT_SHAPE_SHARE = 0.95;
const MIN_VALUES_FOR_SHAPE = 20;

export const formatRule: ValidationRule = {
  id: 'formats',
  title: 'Incorrect formats',
  description: 'Values that do not match the schema format, a confidently inferred format, or the column’s dominant pattern.',

  plan(ctx) {
    const formatted = ctx.columns.filter((c) => expectedFormat(ctx, c));
    return formatted.length
      ? { apply: true, reason: `Format expectations for ${formatted.map((c) => `${c} (${expectedFormat(ctx, c)!.name})`).join(', ')}` }
      : { apply: true, reason: 'No format is declared or inferable; checking dominant value patterns only' };
  },

  run(ctx) {
    const findings: Finding[] = [];
    for (const column of ctx.columns) {
      const filled = ctx.records.filter((r) => !isBlank(r.data[column]));
      const format = expectedFormat(ctx, column);
      const hint = ctx.hint(column);
      if (format) {
        const invalid = filled.filter((r) => !format.test(r.data[column]));
        const columnFindings = [...groupBy(invalid, (r) => r.data[column]).entries()].map(([value, group]): Finding => ({
          rule: 'formats',
          severity: format.inferred ? 'warning' : 'error',
          column,
          value,
          expected: format.description,
          message: format.inferred
            ? `'${preview(value)}' does not match the ${format.name} format shared by ${percent(ctx.profiles[column].typeConfidence)} of '${column}'`
            : `'${preview(value)}' is not a valid ${format.name} (${format.description})`,
          rows: refsOf(group),
          inferred: format.inferred,
        }));
        findings.push(...capFindings(columnFindings, `${column} format`));
        continue;
      }
      // Status columns are checked against their value set, and free text has no single pattern to enforce.
      const profile = ctx.profiles[column];
      if (hint.allowedValues || hint.status || profile.inferredType === 'enum') continue;
      if (filled.length < MIN_VALUES_FOR_SHAPE || profile.dominantShapeShare < DOMINANT_SHAPE_SHARE || profile.dominantShapeShare === 1) continue;
      const outliers = filled.filter((r) => valueShape(r.data[column]) !== profile.dominantShape);
      const columnFindings = [...groupBy(outliers, (r) => r.data[column]).entries()].map(([value, group]): Finding => ({
        rule: 'formats',
        severity: 'info',
        column,
        value,
        expected: profile.dominantShape,
        message: `'${preview(value)}' deviates from the pattern '${profile.dominantShape}' used by ${percent(profile.dominantShapeShare)} of '${column}'`,
        rows: refsOf(group),
        inferred: true,
      }));
      findings.push(...capFindings(columnFindings, `${column} pattern`));
    }
    return findings;
  },
};
