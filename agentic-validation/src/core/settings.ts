import type { Severity } from './types';

export type FailOn = 'error' | 'warning' | 'never';

const integer = (name: string, fallback: number) => {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0) throw new Error(`${name} must be a non-negative integer, got '${raw}'`);
  return value;
};

const failOn = (): FailOn => {
  const raw = (process.env.AGENTIC_FAIL_ON ?? 'error').toLowerCase();
  if (raw !== 'error' && raw !== 'warning' && raw !== 'never') throw new Error(`AGENTIC_FAIL_ON must be error, warning or never, got '${raw}'`);
  return raw;
};

/** Runtime knobs, all optional environment variables. */
export const agenticSettings = {
  /** AGENTIC_MAX_PAGES: pages to read; 0 (default) reads every page. */
  maxPages: integer('AGENTIC_MAX_PAGES', 0),
  /** AGENTIC_SORT_CHECKS=false skips clicking every header to verify sorting. */
  sortChecks: (process.env.AGENTIC_SORT_CHECKS ?? 'true').toLowerCase() !== 'false',
  /** AGENTIC_FAIL_ON: lowest severity that fails a rule step (default error). */
  failOn: failOn(),
  /** AGENTIC_TIMEOUT_MINUTES: test timeout for large tables (default 60). */
  testTimeoutMs: integer('AGENTIC_TIMEOUT_MINUTES', 60) * 60_000,
};

export const isBlocking = (severity: Severity, threshold: FailOn): boolean =>
  threshold === 'error' ? severity === 'error' : threshold === 'warning' ? severity !== 'info' : false;
