import { environmentName } from './config';
import { invalidateJiraTickets, readJiraLinksSince } from './jira-invalidate';

// After every Stage or Prod run, moves the Jira tickets created by that run from Not Started to Invalid.
// JIRA_INVALIDATE=false skips it; JIRA_INVALIDATE=true forces it in any environment (e.g. to try it in Dev).
export default async function globalTeardown(): Promise<void> {
  const since = process.env.RUN_STARTED_AT;
  const forced = process.env.JIRA_INVALIDATE === 'true';
  const enabled = forced || (['stage', 'prod'].includes(environmentName) && process.env.JIRA_INVALIDATE !== 'false');
  if (!since || !enabled || process.env.CI) return;
  await invalidateJiraTickets(readJiraLinksSince(since));
}
