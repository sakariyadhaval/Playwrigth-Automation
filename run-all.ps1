$log = "all-results.txt"
"Run started $(Get-Date)" | Out-File $log
$specs = Get-ChildItem tests -Filter *.spec.ts | Where-Object { $_.Name -ne 'internal-utility-accounts-full-e2e.spec.ts' }
$maxAttempts = 5
foreach ($s in $specs) {
  $attempt = 0
  do {
    $attempt++
    "=== $($s.Name) attempt $attempt ($(Get-Date)) ===" | Tee-Object -Append $log
    npx playwright test "tests/$($s.Name)" --reporter=list 2>&1 | Tee-Object -Append $log | Out-Null
    $code = $LASTEXITCODE
    "RESULT: $($s.Name) attempt $attempt -> $(if ($code -eq 0) {'PASSED'} else {'FAILED'})" | Tee-Object -Append $log
  } while ($code -ne 0 -and $attempt -lt $maxAttempts)
}
"Run finished $(Get-Date)" | Out-File $log -Append
Select-String -Path $log -Pattern '^RESULT:' | ForEach-Object { $_.Line } | Out-File $log -Append
