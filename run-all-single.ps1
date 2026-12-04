# Single run of all specs using config reporters (Extent report). Runs against dev unless -Environment (dev|test|stage|prod) or -BaseUrl is given.
param([ValidateSet('dev', 'test', 'stage', 'prod')][string]$Environment = 'dev', [string]$BaseUrl)
$env:TEST_ENV = $Environment
if ($BaseUrl) { $env:BASE_URL = $BaseUrl }
$files = Get-ChildItem tests -Recurse -Filter *.spec.ts |
  Where-Object { $_.Directory.Name -ne 'Utilities Test Cases' } |
  ForEach-Object { $_.FullName.Substring((Get-Location).Path.Length + 1).Replace('\', '/') }
npx playwright test @files
