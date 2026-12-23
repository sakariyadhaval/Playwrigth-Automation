export type LogLevel = 'info' | 'pass' | 'warning' | 'fail' | 'skip' | 'error';
export type TestStatus = 'passed' | 'failed' | 'skipped' | 'flaky';

export interface LogEntry {
  level: LogLevel;
  message: string;
  time: number;
}

export interface AttachmentEntry {
  name: string;
  contentType: string;
  /** Relative to the report folder; missing when the source file no longer exists. */
  path?: string;
  text?: string;
  jiraLinks?: { task: string; href: string }[];
}

export interface ErrorEntry {
  message: string;
  stack?: string;
  snippet?: string;
  location?: string;
}

export interface AssertionDetails {
  expected?: string;
  actual?: string;
  locator?: string;
}

export interface StepStats {
  stepsTotal: number;
  stepsPassed: number;
  stepsFailed: number;
  stepsSkipped: number;
  assertionsTotal: number;
  assertionsPassed: number;
  assertionsFailed: number;
}

export interface StepEntry {
  title: string;
  category: string;
  status: 'passed' | 'failed' | 'skipped';
  /** A failed assertion that was caught or retried (try/catch, toPass, expect.poll) and did not fail the test. */
  handled?: boolean;
  /** Human-readable outcome for test.step entries. */
  message?: string;
  assertion?: AssertionDetails;
  /** Target of a browser action (locator, or its describe() text); used for video subtitles. */
  subtitle?: string;
  params?: Record<string, string>;
  start: number;
  duration: number;
  error?: ErrorEntry;
  logs: LogEntry[];
  attachments: AttachmentEntry[];
  steps: StepEntry[];
}

export interface AttemptEntry {
  retry: number;
  status: string;
  start: number;
  duration: number;
  workerIndex: number;
  errors: ErrorEntry[];
  logs: LogEntry[];
  steps: StepEntry[];
  attachments: AttachmentEntry[];
  stats: StepStats;
  executionMessage: string;
}

export interface TestEntry {
  id: string;
  testCaseId?: string;
  title: string;
  description?: string;
  executionMessage: string;
  stats: StepStats;
  fullTitle: string;
  file: string;
  line: number;
  project: string;
  suites: string[];
  status: TestStatus;
  start: number;
  duration: number;
  tags: string[];
  authors: string[];
  devices: string[];
  annotations: { type: string; description?: string }[];
  attempts: AttemptEntry[];
}

export interface RunSummary {
  start: number;
  duration: number;
  total: number;
  passed: number;
  failed: number;
  skipped: number;
  flaky: number;
}

export interface ReportData {
  title: string;
  reportName: string;
  start: number;
  duration: number;
  status: string;
  environment: Record<string, string>;
  tests: TestEntry[];
  history: RunSummary[];
}
