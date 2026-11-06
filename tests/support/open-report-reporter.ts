import type { FullResult, Reporter } from '@playwright/test/reporter';
import { spawn } from 'child_process';
import * as path from 'path';

// Opens the HTML report in the default browser once every reporter has written its output (like TestNG's report).
export default class OpenReportReporter implements Reporter {
  printsToStdio() {
    return false;
  }

  async onExit() {
    if (process.env.CI || process.env.NO_OPEN_REPORT) return;
    const report = path.resolve(process.env.EXTENT_REPORT_DIR ?? 'extent-report', 'index.html');
    spawn('cmd', ['/c', 'start', '""', report], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  }

  onEnd(_result: FullResult) {}
}
