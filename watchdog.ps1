$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$StartScript = Join-Path $Root "start.ps1"
$LogPath = Join-Path $env:TEMP "rvp-watchdog.log"

function Test-RvpHealth {
  param([string]$Url)

  try {
    $response = Invoke-WebRequest -UseBasicParsing -Uri $Url -TimeoutSec 5
    return $response.StatusCode -eq 200 -and $response.Content -match '"ok"\s*:\s*true'
  } catch {
    return $false
  }
}

$localOk = Test-RvpHealth "http://127.0.0.1:3001/api/health"
$publicOk = Test-RvpHealth "https://set.rvp.my.id/api/health"

if ($localOk -and $publicOk) { return }

$failedChecks = @()
if (-not $localOk) { $failedChecks += "local" }
if (-not $publicOk) { $failedChecks += "public" }
$reason = $failedChecks -join ","
$timestamp = Get-Date -Format o
Add-Content -Path $LogPath -Value "$timestamp restarting; failed=$reason"

try {
  & $StartScript
} catch {
  Add-Content -Path $LogPath -Value "$timestamp restart failed: $($_.Exception.Message)"
  throw
}
