import type {
  FullConfig,
  FullResult,
  Reporter,
  Suite,
  TestCase,
  TestError,
  TestResult,
  TestStep,
} from '@playwright/test/reporter';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type {
  AssertionDetails,
  AttachmentEntry,
  AttemptEntry,
  ErrorEntry,
  LogEntry,
  LogLevel,
  ReportData,
  RunSummary,
  StepEntry,
  StepStats,
  TestEntry,
  TestStatus,
} from './report-types';

export interface ExtentReporterOptions {
  outputFolder?: string;
  title?: string;
  reportName?: string;
  /** Extra rows for the Environment view (Extent's setSystemInfo). REPORT_ENV_<NAME> variables are added too. */
  environment?: Record<string, string>;
  /** Copies each finished report to <archiveFolder>/Report_<timestamp>. */
  archive?: boolean;
  archiveFolder?: string;
  /** Archived reports older than this are deleted at the end of each run; 0 keeps them forever. */
  retentionHours?: number;
  historyLimit?: number;
}

const ARTIFACT_KINDS = ['videos', 'traces', 'screenshots', 'attachments'];
const LOG_LEVELS: LogLevel[] = ['info', 'pass', 'warning', 'fail', 'skip', 'error'];
const META_ANNOTATIONS = ['author', 'category', 'device', 'description', 'testcase'];
const PREFIX_TO_LEVEL: Record<string, LogLevel> = {
  INFO: 'info',
  PASS: 'pass',
  WARN: 'warning',
  WARNING: 'warning',
  FAIL: 'fail',
  SKIP: 'skip',
  ERROR: 'error',
};
const ANSI = /\u001b\[[0-9;]*m/g;
const strip = (s?: string) => (s ?? '').replace(ANSI, '');
/** First meaningful line of an error, without the "Error: " prefix. */
const headline = (e?: ErrorEntry) => (e?.message ?? '').split('\n').find((l) => l.trim())?.replace(/^\w*Error:\s*/, '').trim() ?? '';
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
function fmtDur(ms: number) {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  return m ? `${m}m ${s % 60}s` : `${(ms / 1000).toFixed(1)}s`;
}

export default class ExtentReporter implements Reporter {
  private readonly options: Required<Omit<ExtentReporterOptions, 'environment'>> & { environment: Record<string, string> };
  private config!: FullConfig;
  private rootSuite!: Suite;
  private startTime = Date.now();
  private outputDir = '';
  private dataDir = '';
  private readonly logs = new Map<TestResult, LogEntry[]>();
  private readonly copied = new Map<string, string>();

  constructor(options: ExtentReporterOptions = {}) {
    this.options = {
      outputFolder: options.outputFolder ?? process.env.EXTENT_REPORT_DIR ?? 'extent-report',
      title: options.title ?? 'Automation Report',
      reportName: options.reportName ?? 'Test Execution Report',
      environment: options.environment ?? {},
      archive: options.archive ?? false,
      archiveFolder: options.archiveFolder ?? 'reports-archive',
      retentionHours: options.retentionHours ?? 24,
      historyLimit: options.historyLimit ?? 20,
    };
  }

  printsToStdio() {
    return false;
  }

  onBegin(config: FullConfig, suite: Suite) {
    this.config = config;
    this.rootSuite = suite;
    this.startTime = Date.now();
    this.outputDir = path.resolve(this.options.outputFolder);
    this.dataDir = path.join(this.outputDir, 'artifacts');
  }

  onStdOut(chunk: string | Buffer, _test?: TestCase, result?: TestResult) {
    if (result) this.captureLog(result, chunk.toString(), 'info');
  }

  onStdErr(chunk: string | Buffer, _test?: TestCase, result?: TestResult) {
    if (result) this.captureLog(result, chunk.toString(), 'error');
  }

  async onEnd(result: FullResult) {
    const history = this.readHistory();
    fs.rmSync(this.dataDir, { recursive: true, force: true });
    fs.rmSync(path.join(this.outputDir, 'data'), { recursive: true, force: true });
    for (const kind of ARTIFACT_KINDS) fs.mkdirSync(path.join(this.dataDir, kind), { recursive: true });

    const tests = this.rootSuite.allTests().map((t) => this.buildTest(t));
    const summary: RunSummary = {
      start: this.startTime,
      duration: Date.now() - this.startTime,
      total: tests.length,
      passed: tests.filter((t) => t.status === 'passed').length,
      failed: tests.filter((t) => t.status === 'failed').length,
      skipped: tests.filter((t) => t.status === 'skipped').length,
      flaky: tests.filter((t) => t.status === 'flaky').length,
    };
    const fullHistory = [...history, summary].slice(-this.options.historyLimit);

    const data: ReportData = {
      title: this.options.title,
      reportName: this.options.reportName,
      start: this.startTime,
      duration: summary.duration,
      status: result.status,
      environment: this.environment(),
      tests,
      history: fullHistory,
    };

    fs.writeFileSync(path.join(this.outputDir, 'history.json'), JSON.stringify(fullHistory, null, 2));
    fs.writeFileSync(path.join(this.outputDir, 'index.html'), this.render(data));
    if (this.options.archive) this.archive();
    this.purgeOldReports();
    console.log(`\nExtent report: ${path.join(this.outputDir, 'index.html')}`);
  }

  private captureLog(result: TestResult, text: string, fallback: LogLevel) {
    const entries = this.logs.get(result) ?? [];
    for (const line of strip(text).split(/\r?\n/)) {
      if (!line.trim()) continue;
      const match = /^\[(INFO|PASS|WARN|WARNING|FAIL|SKIP|ERROR)\]\s?(.*)$/.exec(line);
      const level = match ? PREFIX_TO_LEVEL[match[1]] : fallback;
      const message = match ? match[2] : line;
      // Multi-line console output (e.g. summaries) continues the previous entry.
      const last = entries[entries.length - 1];
      if (!match && last && /^\s/.test(line) && Date.now() - last.time < 50) last.message += `\n${line}`;
      else entries.push({ level, message, time: Date.now() });
    }
    this.logs.set(result, entries);
  }

  private buildTest(test: TestCase): TestEntry {
    const project = test.parent.project()?.name ?? '';
    const suites = test.titlePath().slice(3, -1);
    const attempts = test.results.map((r) => this.buildAttempt(r));
    const last = test.results[test.results.length - 1];
    const annotations = (last as TestResult & { annotations?: TestCase['annotations'] })?.annotations ?? test.annotations;
    const pick = (type: string) => [...new Set(annotations.filter((a) => a.type === type).map((a) => a.description ?? ''))];
    const tags = [...new Set([...test.tags.map((t) => t.replace(/^@/, '')), ...pick('category')])];
    const status = this.status(test);
    const lastAttempt = attempts[attempts.length - 1];
    const skipReason = annotations.find((a) => a.type === 'skip' && a.description)?.description;
    let executionMessage = lastAttempt?.executionMessage ?? `Test was not executed${skipReason ? `: ${skipReason}` : ''}.`;
    if (status === 'flaky') executionMessage = `Flaky: failed on the first run and passed on retry ${attempts.length - 1}. ${executionMessage}`;
    if (status === 'skipped' && skipReason && !executionMessage.includes(skipReason)) executionMessage = `Test skipped: ${skipReason}`;

    return {
      id: crypto.createHash('md5').update(test.id + project).digest('hex').slice(0, 12),
      testCaseId: pick('testcase')[0] || undefined,
      title: test.title,
      description: pick('description').filter(Boolean).join('\n') || undefined,
      executionMessage,
      stats: lastAttempt?.stats ?? emptyStats(),
      fullTitle: test.titlePath().slice(1).filter(Boolean).join(' › '),
      file: path.relative(process.cwd(), test.location.file).replace(/\\/g, '/'),
      line: test.location.line,
      project,
      suites,
      status,
      start: test.results[0]?.startTime.getTime() ?? this.startTime,
      duration: test.results.reduce((sum, r) => sum + r.duration, 0),
      tags,
      authors: pick('author'),
      devices: [...new Set([project, ...pick('device')].filter(Boolean))],
      annotations: annotations.filter((a) => ![...META_ANNOTATIONS, ...LOG_LEVELS].includes(a.type)),
      attempts,
    };
  }

  private status(test: TestCase): TestStatus {
    switch (test.outcome()) {
      case 'expected':
        return test.results.every((r) => r.status === 'skipped') ? 'skipped' : 'passed';
      case 'flaky':
        return 'flaky';
      case 'skipped':
        return 'skipped';
      default:
        return 'failed';
    }
  }

  private buildAttempt(result: TestResult): AttemptEntry {
    const attachmentMap = new Map<TestResult['attachments'][number], AttachmentEntry>();
    const attachments = result.attachments.map((a) => {
      const entry = this.copyAttachment(a);
      attachmentMap.set(a, entry);
      return entry;
    });

    const failed = result.status !== 'passed' && result.status !== 'skipped';
    const errors = result.errors.map((e) => this.error(e));
    const steps = result.steps.map((s) => this.buildStep(s, attachmentMap)).filter((s): s is StepEntry => !!s);
    this.finalizeSteps(steps, failed, errors[0]);
    const attemptLogs: LogEntry[] = [];
    const logs = [...(this.logs.get(result) ?? [])];

    // Annotation-only logs (e.g. helpers that don't print) have no timestamp, so they attach to the attempt.
    const annotations = (result as TestResult & { annotations?: { type: string; description?: string }[] }).annotations ?? [];
    for (const a of annotations) {
      if (!LOG_LEVELS.includes(a.type as LogLevel) || !a.description) continue;
      if (!logs.some((l) => l.message === a.description)) attemptLogs.push({ level: a.type as LogLevel, message: a.description, time: 0 });
    }
    for (const log of logs) {
      if (!this.placeLog(steps, log)) attemptLogs.push(log);
    }

    const stats = collectStats(steps);
    const skipReason = annotations.find((a) => a.type === 'skip' && a.description)?.description;
    return {
      retry: result.retry,
      status: result.status,
      start: result.startTime.getTime(),
      duration: result.duration,
      workerIndex: result.workerIndex,
      errors,
      logs: attemptLogs,
      steps,
      attachments,
      stats,
      executionMessage: this.executionMessage(result, steps, stats, errors, skipReason),
    };
  }

  private executionMessage(result: TestResult, steps: StepEntry[], stats: StepStats, errors: ErrorEntry[], skipReason?: string) {
    const dur = fmtDur(result.duration);
    const verified = `${plural(stats.assertionsPassed, 'assertion')} verified`;
    switch (result.status) {
      case 'passed':
        return `Test passed in ${dur}: ${stats.stepsPassed}/${plural(stats.stepsTotal, 'step')} completed and ${verified}` +
          `${stats.stepsSkipped ? `, ${stats.stepsSkipped} skipped` : ''}.`;
      case 'skipped':
        return `Test skipped${skipReason ? `: ${skipReason}` : '.'}`;
      case 'interrupted':
        return `Test was interrupted after ${dur} (run stopped before completion).`;
      default: {
        const failedPath = failingStepPath(steps);
        const where = failedPath.length ? ` at step '${failedPath.join(' › ')}'` : '';
        const reason = headline(errors[0]) || 'Unknown error';
        const prefix = result.status === 'timedOut' ? `Test timed out after ${dur}${where}` : `Test failed${where}`;
        return `${prefix}. Reason: ${reason}. ${stats.stepsPassed}/${plural(stats.stepsTotal, 'step')} passed and ${verified} before the failure.`;
      }
    }
  }

  private buildStep(step: TestStep, attachmentMap: Map<TestResult['attachments'][number], AttachmentEntry>): StepEntry | undefined {
    if (step.category === 'fixture' && !step.error && step.steps.length === 0) return undefined;
    const stepAttachments = ((step as TestStep & { attachments?: TestResult['attachments'] }).attachments ?? [])
      .map((a) => attachmentMap.get(a))
      .filter((a): a is AttachmentEntry => !!a);
    const stepAnnotations = (step as TestStep & { annotations?: { type: string; description?: string }[] }).annotations ?? [];
    const skip = stepAnnotations.find((a) => a.type === 'skip');
    const error = step.error ? this.error(step.error) : undefined;
    return {
      title: step.title,
      category: step.category,
      status: skip ? 'skipped' : error ? 'failed' : 'passed',
      message: skip?.description,
      subtitle: step.category === 'pw:api' ? (step as TestStep & { subtitle?: string }).subtitle : undefined,
      params: step.category === 'pw:api' ? stringParams((step as TestStep & { params?: Record<string, unknown> }).params) : undefined,
      start: step.startTime.getTime(),
      duration: step.duration,
      error,
      logs: [],
      attachments: stepAttachments,
      steps: step.steps.map((s) => this.buildStep(s, attachmentMap)).filter((s): s is StepEntry => !!s),
    };
  }

  /**
   * Marks failures that did not propagate to their parent as handled (try/catch, toPass, expect.poll retries),
   * then writes the PASS/FAIL/SKIP message for every test.step and assertion.
   */
  private finalizeSteps(steps: StepEntry[], parentFailed: boolean, parentError?: ErrorEntry) {
    const failed = steps.filter((s) => s.status === 'failed');
    const cause = parentFailed
      ? failed.find((s) => parentError && s.error?.message === parentError.message) ?? failed[failed.length - 1]
      : undefined;
    for (const s of steps) {
      if (s.status === 'failed' && s !== cause) s.handled = true;
      this.finalizeSteps(s.steps, s.status === 'failed' && !s.handled, s.error);
      if (s.category === 'expect') {
        s.assertion = assertionDetails(s.error);
        s.message = assertionMessage(s.title, s.error, !!s.handled);
      } else if (s.category === 'test.step') {
        s.message = this.stepMessage(s, s.message);
      }
    }
  }

  private stepMessage(step: StepEntry, skipReason?: string) {
    if (step.status === 'skipped') return `Step skipped${skipReason ? `: ${skipReason}` : ''}.`;
    const s = collectStats(step.steps);
    const checks = `${plural(s.assertionsPassed, 'assertion')} passed`;
    if (step.status === 'passed') {
      const recovered = step.steps.some((c) => c.handled) ? ' (a retried/caught failure inside was recovered)' : '';
      return `Step completed successfully in ${fmtDur(step.duration)}; ${checks}${recovered}.`;
    }
    if (step.handled) return `Step failed but the failure was handled by the test: ${headline(step.error)}`;
    return `Step failed after ${fmtDur(step.duration)}: ${headline(step.error)}${s.assertionsPassed ? ` (${checks} before the failure)` : ''}.`;
  }

  /** Places a log in the deepest test.step running at the time it was written. */
  private placeLog(steps: StepEntry[], log: LogEntry): boolean {
    const candidates = steps.filter((s) => s.category === 'test.step');
    // stdout reaches the reporter a few ms after it is written, so fall back to a step that just ended.
    const step =
      candidates.find((s) => log.time >= s.start && log.time <= s.start + s.duration) ??
      candidates.filter((s) => log.time > s.start + s.duration && log.time - (s.start + s.duration) < 250).pop();
    if (!step) return false;
    if (!this.placeLog(step.steps, log)) step.logs.push(log);
    return true;
  }

  private error(e: TestError): ErrorEntry {
    return {
      message: strip(e.message ?? e.value ?? 'Unknown error'),
      stack: strip(e.stack),
      snippet: strip(e.snippet),
      location: e.location ? `${path.relative(process.cwd(), e.location.file).replace(/\\/g, '/')}:${e.location.line}` : undefined,
    };
  }

  private copyAttachment(a: TestResult['attachments'][number]): AttachmentEntry {
    const entry: AttachmentEntry = { name: a.name, contentType: a.contentType };
    if (a.name === 'Jira Links' && a.body) {
      try {
        entry.jiraLinks = JSON.parse(a.body.toString('utf8'));
      } catch {
        // Malformed payload: fall through and treat it as a regular attachment.
      }
      if (entry.jiraLinks) return entry;
    }
    if (a.body && a.contentType.startsWith('text/plain') && a.body.length < 20_000) {
      entry.text = a.body.toString('utf8');
      return entry;
    }
    try {
      if (a.path) {
        if (!fs.existsSync(a.path)) return entry;
        const cached = this.copied.get(a.path);
        if (cached) return { ...entry, path: cached };
        // Traces and videos run to hundreds of MB, so name them from path/size/mtime instead of reading their content.
        const stat = fs.statSync(a.path);
        const target = this.uniqueName(Buffer.from(`${path.resolve(a.path)}|${stat.size}|${stat.mtimeMs}`), path.extname(a.path) || this.ext(a.contentType));
        const rel = this.artifactPath(a, target);
        linkOrCopy(a.path, path.join(this.outputDir, rel));
        this.copied.set(a.path, rel);
        entry.path = rel;
      } else if (a.body) {
        const target = this.uniqueName(a.body, this.ext(a.contentType));
        const rel = this.artifactPath(a, target);
        fs.writeFileSync(path.join(this.outputDir, rel), a.body);
        entry.path = rel;
      }
    } catch {
      // A missing or locked artifact must not break report generation.
    }
    return entry;
  }

  /** Relative (forward-slash) link under artifacts/<videos|traces|screenshots|attachments>. */
  private artifactPath(a: TestResult['attachments'][number], file: string) {
    const ct = a.contentType.split(';')[0];
    const ext = path.extname(file).toLowerCase();
    const kind =
      ct.startsWith('video/') || ext === '.webm'
        ? 'videos'
        : a.name === 'trace' || ext === '.zip'
          ? 'traces'
          : ct.startsWith('image/')
            ? 'screenshots'
            : 'attachments';
    return `artifacts/${kind}/${file}`;
  }

  private uniqueName(content: Buffer, ext: string) {
    return crypto.createHash('sha1').update(content).digest('hex') + ext;
  }

  private ext(contentType: string) {
    const map: Record<string, string> = {
      'image/png': '.png',
      'image/jpeg': '.jpg',
      'video/webm': '.webm',
      'application/zip': '.zip',
      'application/json': '.json',
      'text/html': '.html',
      'text/plain': '.txt',
    };
    return map[contentType.split(';')[0]] ?? '.bin';
  }

  private environment(): Record<string, string> {
    const projectUse = (this.config.projects[0]?.use ?? {}) as Record<string, unknown>;
    const testEnv = (process.env.TEST_ENV ?? 'dev').toLowerCase();
    let version = '';
    try {
      const versionFile = path.resolve('run-logs', 'app-version.txt');
      const startedAt = Date.parse(process.env.RUN_STARTED_AT ?? '') || 0;
      if (fs.statSync(versionFile).mtimeMs >= startedAt) version = fs.readFileSync(versionFile, 'utf8').trim();
    } catch {
      // The version is written by the first test that reaches a BaseCamp page.
    }
    const env: Record<string, string> = {
      'Environment': testEnv.charAt(0).toUpperCase() + testEnv.slice(1),
      'Version': version || 'Unknown',
      'User': os.userInfo().username,
      'Browsers / Projects': this.config.projects.map((p) => p.name).join(', '),
      'Base URL': String(projectUse.baseURL ?? ''),
      'Headless': String(projectUse.headless ?? ''),
      'Workers': String(this.config.workers),
      'Retries': String(this.config.projects[0]?.retries ?? 0),
      'CI': process.env.CI ? 'Yes' : 'No',
    };
    for (const [key, value] of Object.entries(process.env)) {
      if (key.startsWith('REPORT_ENV_') && value) env[key.slice(11).replace(/_/g, ' ')] = value;
    }
    return { ...env, ...this.options.environment };
  }

  private readHistory(): RunSummary[] {
    try {
      return JSON.parse(fs.readFileSync(path.join(this.outputDir, 'history.json'), 'utf8')) as RunSummary[];
    } catch {
      return [];
    }
  }

  private render(data: ReportData) {
    const templateDir = path.join(__dirname, 'template');
    const html = fs.readFileSync(path.join(templateDir, 'index.html'), 'utf8');
    const css = fs.readFileSync(path.join(templateDir, 'styles.css'), 'utf8');
    const js = fs.readFileSync(path.join(templateDir, 'app.js'), 'utf8');
    // Escaping '<' keeps "</script>" inside test output from terminating the data block.
    const json = JSON.stringify(data).replace(/</g, '\\u003c');
    return html
      .replace('{{TITLE}}', () => escapeHtml(data.title))
      .replace('/*{{STYLES}}*/', () => css)
      .replace('/*{{SCRIPT}}*/', () => js)
      .replace('{{DATA}}', () => json);
  }

  private archive() {
    const stamp = new Date(this.startTime).toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const target = path.resolve(this.options.archiveFolder, `Report_${stamp}`);
    linkTree(this.outputDir, target);
  }

  private purgeOldReports() {
    if (!this.options.retentionHours) return;
    const root = path.resolve(this.options.archiveFolder);
    if (!fs.existsSync(root)) return;
    const cutoff = Date.now() - this.options.retentionHours * 3_600_000;
    for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
      if (!entry.isDirectory() || !entry.name.startsWith('Report_')) continue;
      const dir = path.join(root, entry.name);
      try {
        if (fs.statSync(dir).mtimeMs < cutoff) fs.rmSync(dir, { recursive: true, force: true });
      } catch {
        // A report open in another program must not fail the run.
      }
    }
  }
}

// Large files (videos/traces) are hard-linked so the archive is instant; they are only ever deleted, never rewritten.
// Small files such as index.html and history.json are rewritten in place each run, so they must be real copies.
function linkTree(src: string, dest: string) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const from = path.join(src, entry.name);
    const to = path.join(dest, entry.name);
    if (entry.isDirectory()) linkTree(from, to);
    else if (fs.statSync(from).size < 5_000_000) fs.copyFileSync(from, to);
    else linkOrCopy(from, to);
  }
}

// Playwright never rewrites a finished artifact (test-results is deleted, not edited, on the next run), so a hard link is a safe instant copy.
function linkOrCopy(from: string, to: string) {
  try {
    fs.linkSync(from, to);
  } catch {
    fs.copyFileSync(from, to);
  }
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

function emptyStats(): StepStats {
  return { stepsTotal: 0, stepsPassed: 0, stepsFailed: 0, stepsSkipped: 0, assertionsTotal: 0, assertionsPassed: 0, assertionsFailed: 0 };
}

/** Counts test.step and expect entries; handled (caught/retried) failures are not counted. */
function stringParams(params?: Record<string, unknown>): Record<string, string> | undefined {
  if (!params) return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(params)) {
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') out[k] = String(v).slice(0, 200);
  }
  return Object.keys(out).length ? out : undefined;
}

function collectStats(steps: StepEntry[], stats = emptyStats()): StepStats {
  for (const s of steps) {
    if (s.category === 'test.step') {
      stats.stepsTotal++;
      if (s.status === 'skipped') stats.stepsSkipped++;
      else if (s.status === 'passed' || s.handled) stats.stepsPassed++;
      else stats.stepsFailed++;
    } else if (s.category === 'expect' && !s.handled) {
      // Nested expects (inside toPass / expect.poll) are retries of their parent assertion.
      stats.assertionsTotal++;
      if (s.status === 'failed') stats.assertionsFailed++;
      else stats.assertionsPassed++;
      continue;
    }
    collectStats(s.steps, stats);
  }
  return stats;
}

function failingStepPath(steps: StepEntry[]): string[] {
  const failed = steps.filter((s) => s.category === 'test.step' && s.status === 'failed' && !s.handled).pop();
  return failed ? [failed.title, ...failingStepPath(failed.steps)] : [];
}

function assertionDetails(error?: ErrorEntry): AssertionDetails | undefined {
  if (!error) return undefined;
  const grab = (label: string) =>
    new RegExp(`^\\s*${label}:\\s*(.+)$`, 'im').exec(error.message)?.[1]?.trim();
  const details: AssertionDetails = {
    expected: grab('Expected(?: string| pattern| value)?'),
    actual: grab('Received(?: string| value)?'),
    locator: grab('Locator'),
  };
  return details.expected || details.actual || details.locator ? details : undefined;
}

function assertionMessage(title: string, error: ErrorEntry | undefined, handled: boolean) {
  // Without a custom message Playwright titles the step e.g. 'Expect "toBeVisible"'.
  const generic = /^expect(\.soft|\.poll)?\b/i.test(title);
  const what = generic ? title.replace(/^expect(\.soft|\.poll)?\s*/i, '').replace(/"/g, '') : title;
  if (!error) return generic ? `Assertion passed: ${what}` : `Verified: ${what}`;
  const reason = headline(error);
  const detail = reason && reason !== title ? ` — ${reason}` : '';
  return handled ? `Assertion retried/handled: ${what}${detail}` : `Assertion failed: ${what}${detail}`;
}
