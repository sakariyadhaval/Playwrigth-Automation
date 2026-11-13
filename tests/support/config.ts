// Values ported from src/test/resources/config.properties.
export const environments = {
  dev: 'https://dev.basecamp.cdw.va.gov/App/home',
  test: 'https://test.basecamp.cdw.va.gov/App/home',
  stage: 'https://stage.basecamp.cdw.va.gov/App/home',
  prod: 'https://basecamp.cdw.va.gov/App/workgroup',
} as const;

export type EnvironmentName = keyof typeof environments;

// Dev unless TEST_ENV names another environment; BASE_URL (full URL) still overrides everything.
const requested = (process.env.TEST_ENV ?? 'dev').toLowerCase();
if (!(requested in environments)) {
  throw new Error(`Unknown TEST_ENV '${requested}'. Use one of: ${Object.keys(environments).join(', ')}`);
}
export const environmentName = requested as EnvironmentName;

// Recorded video size; the browser window itself stays maximized.
export const VIDEO_SIZE = { width: 1600, height: 900 };

export const config = {
  baseUrl: environments[environmentName],
  expectedTitle: 'BaseCamp',
  expectedPath: '/App/home',
  workgroupsPath: '/App/workgroup',
  newWorkgroupPath: '/App/workgroup/new',
};
