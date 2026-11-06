# Drives the native certificate picker (Edge/Chrome) and the Windows Security smart card PIN dialog via UI Automation.
# Inputs come from env vars so the PIN never appears on a command line: PW_SC_ACTION = cert|pin, PW_SC_CERT, PW_SC_PIN.
param([int]$TimeoutSeconds = 45)

Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms
$AE = [System.Windows.Automation.AutomationElement]
$CT = [System.Windows.Automation.ControlType]
$Scope = [System.Windows.Automation.TreeScope]

Add-Type -Namespace PwSmartCard -Name Mouse -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
[DllImport("user32.dll")] public static extern void mouse_event(uint flags, uint dx, uint dy, uint data, System.UIntPtr extra);
'@

function Click-Element($element, [switch]$TopRow) {
  $r = $element.Current.BoundingRectangle
  $y = if ($TopRow) { $r.Y + [Math]::Min($r.Height / 2, 30) } else { $r.Y + $r.Height / 2 }
  [PwSmartCard.Mouse]::SetCursorPos([int]($r.X + $r.Width / 2), [int]$y) | Out-Null
  Start-Sleep -Milliseconds 200
  [PwSmartCard.Mouse]::mouse_event(0x2, 0, 0, 0, [System.UIntPtr]::Zero)
  [PwSmartCard.Mouse]::mouse_event(0x4, 0, 0, 0, [System.UIntPtr]::Zero)
}

function New-Cond($property, $value) { New-Object System.Windows.Automation.PropertyCondition($property, $value) }

function Get-TopWindows([string[]]$processNames) {
  $ids = @(Get-Process -Name $processNames -ErrorAction SilentlyContinue | ForEach-Object { $_.Id })
  if ($ids.Count -eq 0) { return @() }
  $AE::RootElement.FindAll($Scope::Children, [System.Windows.Automation.Condition]::TrueCondition) |
    Where-Object { $ids -contains $_.Current.ProcessId }
}

function Find-Button($container, [string]$name) {
  $cond = New-Object System.Windows.Automation.AndCondition((New-Cond $AE::ControlTypeProperty $CT::Button), (New-Cond $AE::NameProperty $name))
  $container.FindFirst($Scope::Descendants, $cond)
}

function Invoke-Element($element) {
  $pattern = $null
  if ($element.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$pattern)) {
    $pattern.Invoke()
  } else {
    $element.SetFocus()
    [System.Windows.Forms.SendKeys]::SendWait('{ENTER}')
  }
}

function Complete-CertificatePicker([string]$certName) {
  $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
  while ((Get-Date) -lt $deadline) {
    foreach ($window in Get-TopWindows @('msedge', 'chrome')) {
      $title = $window.FindFirst($Scope::Descendants, (New-Cond $AE::NameProperty 'Select a certificate for authentication'))
      if (-not $title) { continue }
      $cert = $window.FindAll($Scope::Descendants, [System.Windows.Automation.Condition]::TrueCondition) |
        Where-Object { $_.Current.Name -like "*$certName*" } | Select-Object -First 1
      $ok = Find-Button $window 'OK'
      if ($cert -and $ok) {
        # The certificate row exposes no selection pattern, so it needs a real click.
        Click-Element $cert -TopRow
        Start-Sleep -Milliseconds 500
        Click-Element $ok
        Start-Sleep -Milliseconds 1500
        if (-not (Find-Button $window 'OK')) {
          Write-Output 'certificate selected'
          return
        }
      }
    }
    Start-Sleep -Milliseconds 500
  }
  throw 'Certificate picker not found'
}

function Find-PinDialog {
  $hostProcesses = @('CredentialUIBroker', 'consent', 'LogonUI', 'msedge', 'chrome')
  foreach ($window in $AE::RootElement.FindAll($Scope::Children, [System.Windows.Automation.Condition]::TrueCondition)) {
    $name = $window.Current.Name
    $class = $window.Current.ClassName
    if ($name -eq 'Windows Security' -or $class -eq 'Credential Dialog Xaml Host') { return $window }
    $proc = (Get-Process -Id $window.Current.ProcessId -ErrorAction SilentlyContinue).ProcessName
    if ($hostProcesses -contains $proc -and $window.FindFirst($Scope::Descendants, (New-Cond $AE::NameProperty 'Smart Card'))) {
      return $window
    }
  }
  return $null
}

function Complete-PinPrompt([string]$pin) {
  $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
  while ((Get-Date) -lt $deadline) {
    $dialog = Find-PinDialog
    if ($dialog) {
      $edit = $dialog.FindFirst($Scope::Descendants, (New-Cond $AE::ControlTypeProperty $CT::Edit))
      if ($edit) {
        $value = $null
        if ($edit.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$value) -and -not $value.Current.IsReadOnly) {
          $value.SetValue($pin)
        } else {
          Click-Element $edit
          Start-Sleep -Milliseconds 300
          [System.Windows.Forms.SendKeys]::SendWait($pin)
        }
        Start-Sleep -Milliseconds 300
        $ok = Find-Button $dialog 'OK'
        if ($ok) { Invoke-Element $ok } else { [System.Windows.Forms.SendKeys]::SendWait('{ENTER}') }
        Write-Output 'pin entered'
        return
      }
    }
    Start-Sleep -Milliseconds 500
  }
  $windows = $AE::RootElement.FindAll($Scope::Children, [System.Windows.Automation.Condition]::TrueCondition) | ForEach-Object {
    "[$($_.Current.Name)|$($_.Current.ClassName)|$((Get-Process -Id $_.Current.ProcessId -ErrorAction SilentlyContinue).ProcessName)]"
  }
  throw "Windows Security PIN dialog not found. Top-level windows: $($windows -join ' ')"
}

switch ($env:PW_SC_ACTION) {
  'cert' { Complete-CertificatePicker $env:PW_SC_CERT }
  'pin' { Complete-PinPrompt $env:PW_SC_PIN }
  default { throw "Unknown PW_SC_ACTION '$($env:PW_SC_ACTION)'" }
}
