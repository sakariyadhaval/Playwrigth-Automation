import * as fs from 'fs';
import * as path from 'path';
import { spawn } from 'child_process';

export interface Stat {
  count: number;
  min: number;
  avg: number;
  p50: number;
  p90: number;
  p95: number;
  max: number;
}

export interface StepSample {
  user: number;
  step: string;
  startMs: number;
  durationMs: number;
  ok: boolean;
  error?: string;
}

export interface UserResult {
  user: number;
  workgroup: string;
  ok: boolean;
  error: string;
  failedStep?: string;
  totalMs: number;
}

export interface LoadReportData {
  title: string;
  generatedAt: string;
  startedAt: string;
  finishedAt: string;
  wallSeconds: number;
  users: number;
  slaP95Ms: number;
  barrierPoints: string[];
  environment: Record<string, string>;
  results: UserResult[];
  stepOrder: string[];
  samples: StepSample[];
  steps: { name: string; stat: Stat | null; errors: number }[];
  api: { name: string; stat: Stat; errors: number }[];
}

export function stats(values: number[]): Stat {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (p: number) => sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)];
  const sum = sorted.reduce((a, b) => a + b, 0);
  return {
    count: sorted.length,
    min: sorted[0],
    avg: sum / sorted.length,
    p50: at(50),
    p90: at(90),
    p95: at(95),
    max: sorted[sorted.length - 1],
  };
}

export function openReport(file: string) {
  if (process.env.CI || process.env.NO_OPEN_REPORT) return;
  spawn('cmd', ['/c', 'start', '""', file], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
}

function readHistory(outDir: string, currentId: string) {
  if (!fs.existsSync(outDir)) return [];
  const runs: unknown[] = [];
  for (const file of fs.readdirSync(outDir).filter((f) => /^load-.*\.json$/.test(f))) {
    try {
      const old = JSON.parse(fs.readFileSync(path.join(outDir, file), 'utf8')) as Partial<LoadReportData>;
      if (!old.generatedAt || old.generatedAt === currentId || !Array.isArray(old.steps) || !Array.isArray(old.results)) continue;
      const passed = old.results.filter((r) => r.ok).length;
      runs.push({
        generatedAt: old.generatedAt,
        users: old.users ?? old.results.length,
        successRate: old.results.length ? (passed / old.results.length) * 100 : 0,
        wallSeconds: old.wallSeconds ?? 0,
        breaches: old.steps.filter((s) => s.stat && s.stat.p95 > (old.slaP95Ms ?? Infinity)).length,
        steps: Object.fromEntries(
          old.steps.filter((s) => s.stat).map((s) => [s.name, { avg: s.stat!.avg, p95: s.stat!.p95 }]),
        ),
      });
    } catch {
      // Ignore files that are not load results.
    }
  }
  return (runs as { generatedAt: string }[]).sort((a, b) => a.generatedAt.localeCompare(b.generatedAt)).slice(-10);
}

// Writes the raw JSON plus a self-contained HTML report (no external assets) and returns both paths.
export function writeLoadReport(data: LoadReportData, outDir: string): { html: string; json: string } {
  fs.mkdirSync(outDir, { recursive: true });
  const stamp = data.generatedAt.replace(/[:.]/g, '-');
  const json = path.join(outDir, `load-${stamp}.json`);
  const html = path.join(outDir, `load-report-${stamp}.html`);
  fs.writeFileSync(json, JSON.stringify(data, null, 2));

  const templateDir = path.join(__dirname, 'report');
  const template = fs.readFileSync(path.join(templateDir, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(templateDir, 'styles.css'), 'utf8');
  const js = fs.readFileSync(path.join(templateDir, 'app.js'), 'utf8');
  const payload = JSON.stringify({ ...data, history: readHistory(outDir, data.generatedAt) }).replace(/</g, '\\u003c');
  const page = template
    .replace('{{TITLE}}', () => data.title.replace(/</g, '&lt;'))
    .replace('/*{{STYLES}}*/', () => css)
    .replace('{{DATA}}', () => payload)
    .replace('/*{{SCRIPT}}*/', () => js);
  fs.writeFileSync(html, page);
  fs.copyFileSync(html, path.join(outDir, 'latest-report.html'));
  return { html, json };
}
