import * as fs from 'fs';
import * as path from 'path';
import type { Config, Scenario } from 'artillery';
import type { Page } from '@playwright/test';
import { config as appConfig } from '../../tests/support/config';
import { nextWorkgroupSequence } from '../../tests/support/helpers';
import {
  createBarriers,
  describeFailure,
  plain,
  prepareLoadPage,
  recordApiCalls,
  runWorkgroupFlow,
} from '../workgroup-flow';

const USERS = Number(process.env.LOAD_USERS ?? 30);
// Spreading arrivals over LOAD_RAMP_SECONDS turns off the sync barriers unless LOAD_SYNC=true.
const RAMP_SECONDS = Math.max(1, Number(process.env.LOAD_RAMP_SECONDS ?? 1));
const SYNC = process.env.LOAD_SYNC ? process.env.LOAD_SYNC === 'true' : RAMP_SECONDS <= 1;
const baseUrl = process.env.BASE_URL ?? appConfig.baseUrl;
const eventsFile = process.env.LOAD_RUN_FILE ?? path.join(process.cwd(), 'load-results', 'artillery-events.jsonl');

// Local runs keep every virtual user in one worker, so users can share these barriers.
const barriers = createBarriers(USERS, SYNC);
let userCounter = 0;

function record(event: Record<string, unknown>) {
  fs.mkdirSync(path.dirname(eventsFile), { recursive: true });
  fs.appendFileSync(eventsFile, `${JSON.stringify(event)}\n`);
}

const metricName = (step: string) => step.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

export const config: Config = {
  target: new URL(baseUrl).origin,
  phases: [{ name: `${USERS} users over ${RAMP_SECONDS}s`, duration: RAMP_SECONDS, arrivalCount: USERS }],
  engines: {
    playwright: {
      launchOptions: {
        headless: process.env.HEADLESS !== 'false',
        channel: process.env.BROWSER === 'edge' ? 'msedge' : 'chrome',
      },
      contextOptions: { viewport: { width: 1600, height: 900 } },
      defaultNavigationTimeout: 120,
      extendedMetrics: true,
    },
  },
};

async function hcoWorkgroupFlow(
  page: Page,
  _vuContext: unknown,
  _events: unknown,
  test: { step: <T>(name: string, fn: () => Promise<T>) => Promise<T> },
) {
  const user = ++userCounter;
  const workgroupName = `HCOLT${nextWorkgroupSequence('hcona-load-counter.txt')}`;
  const workgroup = `a_${workgroupName}`;
  let failedStep: string | undefined;
  let activeMs = 0;

  await prepareLoadPage(page);
  recordApiCalls(page, (key, durationMs, status) => record({ type: 'api', key, durationMs, status }));

  const timed = async <T>(step: string, fn: () => Promise<T>): Promise<T> => {
    const startedAt = Date.now();
    const start = performance.now();
    try {
      const result = await test.step(metricName(step), fn);
      const durationMs = performance.now() - start;
      activeMs += durationMs;
      record({ type: 'step', user, step, startedAt, durationMs, ok: true });
      return result;
    } catch (error) {
      const durationMs = performance.now() - start;
      activeMs += durationMs;
      failedStep ??= step;
      record({ type: 'step', user, step, startedAt, durationMs, ok: false, error: plain(String(error)).split('\n')[0] });
      throw error;
    }
  };

  try {
    await runWorkgroupFlow(page, user, workgroupName, barriers, timed, {
      onSubmitRetry: (attempt, reason) => record({ type: 'retry', user, step: 'Submit workgroup', attempt, reason }),
    });
    record({ type: 'user', user, workgroup, ok: true, error: '', totalMs: activeMs });
  } catch (error) {
    Object.values(barriers).forEach((barrier) => barrier.leave(user));
    const detail = await describeFailure(page, user);
    record({
      type: 'user',
      user,
      workgroup,
      ok: false,
      error: `${plain(String(error)).split('\n')[0]} [${detail}]`,
      failedStep,
      totalMs: activeMs,
    });
    throw error;
  }
}

export const scenarios: Scenario[] = [
  { name: 'HCO workgroup creation', engine: 'playwright', testFunction: hcoWorkgroupFlow },
];
