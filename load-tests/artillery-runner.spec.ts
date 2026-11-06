import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { spawn } from 'child_process';
import { test } from '@playwright/test';
import { config } from '../tests/support/config';
import { StepSample, UserResult, openReport, stats, writeLoadReport } from './load-report';
import { BARRIER_POINTS, BARRIER_TIMEOUT_MS, STEP_TIMEOUT_MS } from './workgroup-flow';

const USERS = Number(process.env.LOAD_USERS ?? 30);
const SLA_P95_MS = Number(process.env.LOAD_P95_SLA_MS ?? 10_000);
const RAMP_SECONDS = Math.max(1, Number(process.env.LOAD_RAMP_SECONDS ?? 1));
const SYNC = process.env.LOAD_SYNC ? process.env.LOAD_SYNC === 'true' : RAMP_SECONDS <= 1;
const SUBMIT_RETRIES = Number(process.env.LOAD_SUBMIT_RETRIES ?? 0);
const PROFILE = `${USERS} users ${RAMP_SECONDS <= 1 ? 'starting together' : `arriving over ${RAMP_SECONDS} s`}, ${
  SYNC ? 'synchronized at Submit and Process Request' : 'no synchronization'
}, ${SUBMIT_RETRIES > 0 ? `up to ${SUBMIT_RETRIES} Submit retries` : 'no retries'}`;

interface RetryEvent {
  type: 'retry';
  user: number;
  step: string;
  attempt: number;
  reason: string;
}

interface StepEvent {
  type: 'step';
  user: number;
  step: string;
  startedAt: number;
  durationMs: number;
  ok: boolean;
  error?: string;
}
interface UserEvent extends UserResult {
  type: 'user';
}
interface ApiEvent {
  type: 'api';
  key: string;
  durationMs: number;
  status: number;
}

function artilleryVersion() {
  try {
    const manifest = path.join(process.cwd(), 'node_modules', 'artillery', 'package.json');
    return JSON.parse(fs.readFileSync(manifest, 'utf8')).version as string;
  } catch {
    return 'unknown';
  }
}

// Runs the Artillery definition as a child process, then turns its per-user events into the HTML report.
test(`Artillery load test with ${USERS} concurrent users`, async () => {
  test.setTimeout(60 * 60 * 1000);

  const runId = new Date().toISOString().replace(/[:.]/g, '-');
  const eventsRelative = `load-results/artillery-events-${runId}.jsonl`;
  const summaryRelative = `load-results/artillery-${runId}.json`;
  fs.mkdirSync(path.join(process.cwd(), 'load-results'), { recursive: true });

  const startedIso = new Date().toISOString();
  const exitCode = await new Promise<number>((resolve, reject) => {
    const child = spawn('npx', ['artillery', 'run', '--output', summaryRelative, 'load-tests/artillery/hco-na-load.ts'], {
      cwd: process.cwd(),
      env: { ...process.env, LOAD_USERS: String(USERS), LOAD_RUN_FILE: path.join(process.cwd(), eventsRelative) },
      shell: true,
      stdio: 'inherit',
    });
    child.on('error', reject);
    child.on('exit', (code) => resolve(code ?? 1));
  });
  console.log(`Artillery exited with code ${exitCode}`);

  const eventsFile = path.join(process.cwd(), eventsRelative);
  const lines = fs.existsSync(eventsFile) ? fs.readFileSync(eventsFile, 'utf8').split('\n').filter(Boolean) : [];
  const events = lines.map((line) => JSON.parse(line) as StepEvent | UserEvent | ApiEvent | RetryEvent);
  const stepEvents = events.filter((e): e is StepEvent => e.type === 'step').sort((a, b) => a.startedAt - b.startedAt);
  const results = events
    .filter((e): e is UserEvent => e.type === 'user')
    .sort((a, b) => a.user - b.user)
    .map(({ type: _type, ...rest }) => rest as UserResult);
  const apiEvents = events.filter((e): e is ApiEvent => e.type === 'api');
  const retryEvents = events.filter((e): e is RetryEvent => e.type === 'retry');
  const retriedUsers = new Set(retryEvents.map((e) => e.user)).size;

  const origin = stepEvents.length ? stepEvents[0].startedAt : Date.now();
  const lastEnd = stepEvents.reduce((max, e) => Math.max(max, e.startedAt + e.durationMs), origin);
  const samples: StepSample[] = stepEvents.map((e) => ({
    user: e.user,
    step: e.step,
    startMs: e.startedAt - origin,
    durationMs: e.durationMs,
    ok: e.ok,
    error: e.error,
  }));

  const stepOrder: string[] = [];
  stepEvents.forEach((e) => {
    if (!stepOrder.includes(e.step)) stepOrder.push(e.step);
  });
  const okByStep: Record<string, number[]> = {};
  const errorsByStep: Record<string, number> = {};
  stepEvents.forEach((e) => {
    if (e.ok) (okByStep[e.step] ??= []).push(e.durationMs);
    else errorsByStep[e.step] = (errorsByStep[e.step] ?? 0) + 1;
  });

  const apiByKey: Record<string, number[]> = {};
  const apiErrors: Record<string, number> = {};
  apiEvents.forEach((e) => {
    (apiByKey[e.key] ??= []).push(e.durationMs);
    if (e.status >= 400) apiErrors[e.key] = (apiErrors[e.key] ?? 0) + 1;
  });

  const failed = results.filter((r) => !r.ok);
  console.log(`Users completed: ${results.length - failed.length}/${USERS}`);
  console.log(`Load profile: ${PROFILE}; Submit retries used: ${retryEvents.length} (${retriedUsers} users)`);
  failed.forEach((r) => console.log(`  user ${r.user} (${r.workgroup}) failed: ${r.error}`));
  console.log('Created workgroups are not deleted by this test; remove them afterwards.');

  const { html, json } = writeLoadReport(
    {
      title: `BaseCamp Load Test (Artillery) - HCO Workgroup Creation (${USERS} users${
        RAMP_SECONDS <= 1 ? ' at once' : `, ${RAMP_SECONDS} s ramp`
      })`,
      generatedAt: new Date().toISOString(),
      startedAt: startedIso,
      finishedAt: new Date().toISOString(),
      wallSeconds: (lastEnd - origin) / 1000,
      users: USERS,
      slaP95Ms: SLA_P95_MS,
      barrierPoints: BARRIER_POINTS,
      environment: {
        'Load tool': `Artillery ${artilleryVersion()} (Playwright engine)`,
        'Base URL': process.env.BASE_URL ?? config.baseUrl,
        Headless: String(process.env.HEADLESS !== 'false'),
        'Concurrent users': String(USERS),
        'Load profile': PROFILE,
        'Submit retries used': `${retryEvents.length} retries across ${retriedUsers} users`,
        'p95 SLA per step': `${SLA_P95_MS} ms`,
        'Step timeout': `${STEP_TIMEOUT_MS} ms`,
        'Barrier timeout': `${BARRIER_TIMEOUT_MS} ms`,
        'Artillery summary file': summaryRelative,
        'Load generator OS': `${os.platform()} ${os.release()}`,
        'Load generator CPU': `${os.cpus().length} x ${os.cpus()[0]?.model ?? 'unknown'}`,
        'Load generator memory': `${(os.totalmem() / 1024 ** 3).toFixed(1)} GB`,
        Node: process.version,
      },
      results,
      stepOrder,
      samples,
      steps: stepOrder.map((name) => ({
        name,
        stat: okByStep[name]?.length ? stats(okByStep[name]) : null,
        errors: errorsByStep[name] ?? 0,
      })),
      api: Object.keys(apiByKey)
        .sort()
        .map((name) => ({ name, stat: stats(apiByKey[name]), errors: apiErrors[name] ?? 0 })),
    },
    path.join(process.cwd(), 'load-results'),
  );
  console.log(`Report: ${html}\nRaw data: ${json}`);
  openReport(html);

  if (process.env.LOAD_FAIL_ON_ERRORS === 'true' && (failed.length > 0 || exitCode !== 0)) {
    throw new Error(`${failed.length} of ${USERS} users did not complete the flow (Artillery exit code ${exitCode})`);
  }
});
