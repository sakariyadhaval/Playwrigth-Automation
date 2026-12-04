New-Item -ItemType Directory -Force run-logs | Out-Null
$log = "run-logs\all-results.txt"
"Run started $(Get-Date)" | Out-File $log
# CI=1 stops the reporter opening the report after every spec; it is opened once at the end.
$env:CI = '1'
$specs = Get-ChildItem tests -Recurse -Filter *.spec.ts | Where-Object { $_.Directory.Name -ne 'Utilities Test Cases' }
$maxAttempts = 5
foreach ($s in $specs) {
  $attempt = 0
  do {
    $attempt++
    "=== $($s.Name) attempt $attempt ($(Get-Date)) ===" | Tee-Object -Append $log
    npx playwright test ($s.FullName.Substring((Get-Location).Path.Length + 1).Replace('\', '/')) 2>&1 | Tee-Object -Append $log | Out-Null
    $code = $LASTEXITCODE
    "RESULT: $($s.Name) attempt $attempt -> $(if ($code -eq 0) {'PASSED'} else {'FAILED'})" | Tee-Object -Append $log
  } while ($code -ne 0 -and $attempt -lt $maxAttempts)
}
"Run finished $(Get-Date)" | Out-File $log -Append
Select-String -Path $log -Pattern '^RESULT:' | ForEach-Object { $_.Line } | Out-File $log -Append
Remove-Item Env:CI
Invoke-Item (Resolve-Path 'extent-report\index.html')
