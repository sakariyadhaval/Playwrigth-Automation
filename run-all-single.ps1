# Single run of all specs using config reporters (Extent report). Runs against dev unless -Environment (dev|test|stage|prod) or -BaseUrl is given.
param([ValidateSet('dev', 'test', 'stage', 'prod')][string]$Environment = 'dev', [string]$BaseUrl)
$env:TEST_ENV = $Environment
if ($BaseUrl) { $env:BASE_URL = $BaseUrl }
$files = Get-ChildItem tests -Filter *.spec.ts |
  Where-Object { $_.Name -ne 'internal-utility-accounts-full-e2e.spec.ts' } |
  ForEach-Object { "tests/$($_.Name)" }
npx playwright test @files
