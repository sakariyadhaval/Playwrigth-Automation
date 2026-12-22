// Values ported from src/test/resources/config.properties.
export const environments = {
  dev: 'https://dev.basecamp.cdw.va.gov/App/home',
  test: 'https://test.basecamp.cdw.va.gov/App/home',
  stage: 'https://stage.basecamp.cdw.va.gov/App/home',
  prod: 'https://basecamp.cdw.va.gov/App/home',
  // Azure-hosted build: served from the site root (no /App prefix) behind Microsoft Entra ID sign-in.
  cloud: 'https://sdp-core-basecamp-wwa-basecamp-801p23251.azurewebsites.us/home',
} as const;

export type EnvironmentName = keyof typeof environments;

// Dev unless TEST_ENV names another environment; BASE_URL (full URL) still overrides everything.
const requested = (process.env.TEST_ENV ?? 'dev').toLowerCase();
if (!(requested in environments)) {
  throw new Error(`Unknown TEST_ENV '${requested}'. Use one of: ${Object.keys(environments).join(', ')}`);
}
export const environmentName = requested as EnvironmentName;

// Cloud Resources rows show an Edit button before Remove/Cancel; so far deployed to Dev only.
export const hasCloudResourceEditButton = environmentName === 'dev';

// Recorded video size; matches the viewport of a maximized Chrome window on a 1920x1080 screen
// (1920x911), so the recording has no black bars. Override with VIDEO_WIDTH / VIDEO_HEIGHT on other screens.
export const VIDEO_SIZE = {
  width: Number(process.env.VIDEO_WIDTH) || 1920,
  height: Number(process.env.VIDEO_HEIGHT) || 911,
};
// Browser windows open maximized unless MAXIMIZED=false.
export const MAXIMIZED = process.env.MAXIMIZED !== 'false';

const effectiveBaseUrl = process.env.BASE_URL ?? environments[environmentName];

// On-prem builds live under /App; the cloud build is served from the site root.
const appPrefix = /^\/App(\/|$)/i.test(new URL(effectiveBaseUrl).pathname) ? '/App' : '';

/** Application route with the environment's path prefix, e.g. appPath('/customers') -> '/App/customers'. */
export function appPath(route: string): string {
  return `${appPrefix}${route}`;
}

/** Absolute application URL for a route, e.g. appUrl('/customers'). */
export function appUrl(route: string): string {
  return new URL(appPath(route), effectiveBaseUrl).toString();
}

/** URL pattern for a route written without the prefix, e.g. appRoute(/\/customers\/edit\/\d+/). */
export function appRoute(pattern: RegExp | string): RegExp {
  const source = typeof pattern === 'string' ? pattern : pattern.source;
  const flags = typeof pattern === 'string' ? '' : pattern.flags;
  return new RegExp(appPrefix.replace(/\//g, '\\/') + source, flags);
}

// Saved Entra ID session for environments that require interactive sign-in (see tests/support/global-setup.ts).
export const authStatePath =
  environmentName === 'cloud' && !process.env.BASE_URL ? 'playwright/.auth/cloud.json' : undefined;

export const config = {
  baseUrl: effectiveBaseUrl,
  expectedTitle: 'BaseCamp',
  expectedPath: appPath('/home'),
  workgroupsPath: appPath('/workgroup'),
  newWorkgroupPath: appPath('/workgroup/new'),
};
