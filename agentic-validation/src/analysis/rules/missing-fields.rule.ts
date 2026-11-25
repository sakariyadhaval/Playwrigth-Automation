import type { Finding, ValidationRule } from '../../core/types';
import { isBlank, percent } from '../../utils/text';
import { refsOf } from './rule-helpers';

/** A column this full is expected to be complete; its gaps are reported as anomalies. */
const MOSTLY_FILLED = 0.9;
const MIN_ROWS_FOR_INFERENCE = 20;

export const missingFieldsRule: ValidationRule = {
  id: 'missing-fields',
  title: 'Missing fields',
  description: 'Expected columns that are absent, blank required values, unusual gaps and sparse rows.',

  plan(ctx) {
    return ctx.capture.headers.length === 0
      ? { apply: false, reason: 'The table exposes no headers' }
      : { apply: true, reason: `Checking ${ctx.columns.length} columns (${Object.values(ctx.schema.columns).filter((h) => h.required).length} required by the schema)` };
  },

  run(ctx) {
    const findings: Finding[] = [];
    const ignored = ctx.schema.ignoreColumns ?? [];

    for (const expected of Object.keys(ctx.schema.columns)) {
      if (!ignored.includes(expected) && !ctx.columns.includes(expected)) {
        findings.push({ rule: 'missing-fields', severity: 'error', column: expected, message: `Expected column '${expected}' is not displayed` });
      }
    }
    for (const column of ctx.columns) {
      if (!(column in ctx.schema.columns)) {
        findings.push({ rule: 'missing-fields', severity: 'info', column, message: `Column '${column}' is not described by the schema; validated by inference only` });
      }
    }
    if (!ctx.records.length) return findings;

    for (const column of ctx.columns) {
      const hint = ctx.hint(column);
      const profile = ctx.profiles[column];
      const blanks = ctx.records.filter((r) => isBlank(r.data[column]));
      if (hint.required && blanks.length) {
        findings.push({
          rule: 'missing-fields',
          severity: 'error',
          column,
          message: `Required '${column}' is blank in ${blanks.length} of ${ctx.records.length} rows`,
          rows: refsOf(blanks),
        });
      } else if (hint.required === undefined && ctx.records.length >= MIN_ROWS_FOR_INFERENCE) {
        if (profile.fillRate >= MOSTLY_FILLED && blanks.length) {
          findings.push({
            rule: 'missing-fields',
            severity: 'warning',
            column,
            message: `'${column}' is ${percent(profile.fillRate)} populated; its ${blanks.length} blank value(s) look like missing data`,
            rows: refsOf(blanks),
            inferred: true,
          });
        } else if (profile.fillRate === 0) {
          findings.push({ rule: 'missing-fields', severity: 'warning', column, message: `'${column}' is blank in every row`, inferred: true });
        }
      }
    }

    if (ctx.columns.length >= 2) {
      const threshold = Math.ceil(ctx.columns.length / 2);
      const sparse = ctx.records.filter((r) => ctx.columns.filter((c) => isBlank(r.data[c])).length >= threshold);
      if (sparse.length) {
        findings.push({
          rule: 'missing-fields',
          severity: 'error',
          message: `${sparse.length} row(s) have ${threshold} or more of ${ctx.columns.length} fields blank`,
          rows: refsOf(sparse),
        });
      }
    }
    return findings;
  },
};
