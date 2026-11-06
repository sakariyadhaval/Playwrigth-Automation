import * as os from 'os';
import * as path from 'path';
import { test, expect, Page } from '@playwright/test';
import { config } from '../tests/support/config';
import { nextWorkgroupSequence } from '../tests/support/helpers';
import { stats, StepSample, UserResult, writeLoadReport, openReport } from './load-report';
import {
  BARRIER_POINTS,
  BARRIER_TIMEOUT_MS,
  STEP_TIMEOUT_MS,
  createBarriers,
  describeFailure,
  plain,
  prepareLoadPage,
  recordApiCalls,
  runWorkgroupFlow,
} from './workgroup-flow';

const USERS = Number(process.env.LOAD_USERS ?? 30);
const SLA_P95_MS = Number(process.env.LOAD_P95_SLA_MS ?? 10_000);

const stepOrder: string[] = [];
const stepSamples: Record<string, number[]> = {};
const stepErrors: Record<string, number> = {};
const apiSamples: Record<string, number[]> = {};
const apiHttpErrors: Record<string, number> = {};

function noteStep(step: string) {
  if (!stepOrder.includes(step)) stepOrder.push(step);
}

const allSamples: StepSample[] = [];
const failedStepByUser = new Map<number, string>();
let runStart = 0;

async function timedStep<T>(user: number, step: string, fn: () => Promise<T>): Promise<T> {
  noteStep(step);
  const start = performance.now();
  try {
    const result = await fn();
    const durationMs = performance.now() - start;
    (stepSamples[step] ??= []).push(durationMs);
    allSamples.push({ user, step, startMs: start - runStart, durationMs, ok: true });
    return result;
  } catch (error) {
    stepErrors[step] = (stepErrors[step] ?? 0) + 1;
    allSamples.push({
      user,
      step,
      startMs: start - runStart,
      durationMs: performance.now() - start,
      ok: false,
      error: plain(String(error)).split('\n')[0],
    });
    if (!failedStepByUser.has(user)) failedStepByUser.set(user, step);
    throw error;
  }
}

function trackApi(page: Page) {
  recordApiCalls(page, (key, duration, status) => {
    (apiSamples[key] ??= []).push(duration);
    if (status >= 400) apiHttpErrors[key] = (apiHttpErrors[key] ?? 0) + 1;
  });
}

const ms = (value: number) => `${Math.round(value)}`.padStart(7);

function printTable(title: string, rows: { name: string; samples: number[]; errors: number }[]) {
  const nameWidth = Math.max(10, ...rows.map((r) => r.name.length));
  const lines = [
    `\n${title}`,
    `${'Name'.padEnd(nameWidth)} | count |     min |     avg |     p50 |     p90 |     p95 |     max | errors`,
  ];
  for (const row of rows) {
    if (row.samples.length === 0) {
      lines.push(`${row.name.padEnd(nameWidth)} |     0 | no successful samples | ${row.errors}`);
      continue;
    }
    const s = stats(row.samples);
    lines.push(
      `${row.name.padEnd(nameWidth)} | ${String(s.count).padStart(5)} | ${ms(s.min)} | ${ms(s.avg)} | ${ms(s.p50)} | ${ms(s.p90)} | ${ms(s.p95)} | ${ms(s.max)} | ${row.errors}`,
    );
  }
  console.log(lines.join('\n'));
}

test(`HCO NA workgroup load test with ${USERS} concurrent users`, async ({ browser }) => {
  test.setTimeout(60 * 60 * 1000);

  const names = Array.from({ length: USERS }, () => `HCOLT${nextWorkgroupSequence('hcona-load-counter.txt')}`);
  const barriers = createBarriers(USERS);
  const contexts = await Promise.all(names.map(() => browser.newContext({ viewport: { width: 1600, height: 900 } })));

  const startedIso = new Date().toISOString();
  const startedAt = performance.now();
  runStart = startedAt;
  const results: UserResult[] = await Promise.all(
    contexts.map(async (context, index) => {
      const user = index + 1;
      const page = await context.newPage();
      await prepareLoadPage(page);
      trackApi(page);
      const totalMs = () =>
        allSamples.filter((s) => s.user === user).reduce((sum, s) => sum + s.durationMs, 0);
      try {
        await runWorkgroupFlow(page, user, names[index], barriers, (step, fn) => timedStep(user, step, fn));
        return { user, workgroup: `a_${names[index]}`, ok: true, error: '', totalMs: totalMs() };
      } catch (error) {
        Object.values(barriers).forEach((barrier) => barrier.leave(user));
        const detail = await describeFailure(page, user);
        return {
          user,
          workgroup: `a_${names[index]}`,
          ok: false,
          error: `${plain(String(error)).split('\n')[0]} [${detail}]`,
          failedStep: failedStepByUser.get(user),
          totalMs: totalMs(),
        };
      }
    }),
  );
  const totalSeconds = (performance.now() - startedAt) / 1000;
  await Promise.all(contexts.map((context) => context.close()));

  const failed = results.filter((r) => !r.ok);
  printTable(
    `UI step timings in ms (${USERS} users, wall time ${totalSeconds.toFixed(1)}s)`,
    stepOrder.map((name) => ({ name, samples: stepSamples[name] ?? [], errors: stepErrors[name] ?? 0 })),
  );
  printTable(
    'API call timings in ms (XHR/fetch, time to response end)',
    Object.keys(apiSamples)
      .sort()
      .map((name) => ({ name, samples: apiSamples[name], errors: apiHttpErrors[name] ?? 0 })),
  );
  console.log(`\nUsers completed: ${results.length - failed.length}/${USERS}`);
  failed.forEach((r) => console.log(`  user ${r.user} (${r.workgroup}) failed: ${r.error}`));
  console.log('Created workgroups are not deleted by this test; remove them afterwards.');

  const outputDir = path.join(process.cwd(), 'load-results');
  const { html, json } = writeLoadReport(
    {
      title: `BaseCamp Load Test - HCO Workgroup Creation (${USERS} concurrent users)`,
      generatedAt: new Date().toISOString(),
      startedAt: startedIso,
      finishedAt: new Date().toISOString(),
      wallSeconds: totalSeconds,
      users: USERS,
      slaP95Ms: SLA_P95_MS,
      barrierPoints: BARRIER_POINTS,
      environment: {
        'Base URL': process.env.BASE_URL ?? config.baseUrl,
        Browser: `${browser.browserType().name()} ${browser.version()}`,
        Headless: String(process.env.HEADLESS !== 'false'),
        'Concurrent users': String(USERS),
        'p95 SLA per step': `${SLA_P95_MS} ms`,
        'Step timeout': `${STEP_TIMEOUT_MS} ms`,
        'Barrier timeout': `${BARRIER_TIMEOUT_MS} ms`,
        'Load generator OS': `${os.platform()} ${os.release()}`,
        'Load generator CPU': `${os.cpus().length} x ${os.cpus()[0]?.model ?? 'unknown'}`,
        'Load generator memory': `${(os.totalmem() / 1024 ** 3).toFixed(1)} GB`,
        Node: process.version,
      },
      results,
      stepOrder,
      samples: allSamples,
      steps: stepOrder.map((name) => ({
        name,
        stat: stepSamples[name]?.length ? stats(stepSamples[name]) : null,
        errors: stepErrors[name] ?? 0,
      })),
      api: Object.keys(apiSamples)
        .sort()
        .map((name) => ({ name, stat: stats(apiSamples[name]), errors: apiHttpErrors[name] ?? 0 })),
    },
    outputDir,
  );
  console.log(`Report: ${html}\nRaw data: ${json}`);
  openReport(html);

  // Application errors under load are findings shown in the report; set LOAD_FAIL_ON_ERRORS=true to also fail the run.
  if (process.env.LOAD_FAIL_ON_ERRORS === 'true') {
    expect(failed.length, `${failed.length} of ${USERS} users did not complete the flow`).toBe(0);
  }
});
