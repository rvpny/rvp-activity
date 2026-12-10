# One-command start: server + named Cloudflare tunnel `rvp-set` → https://set.rvp.my.id
# Usage:  powershell -ExecutionPolicy Bypass -File .\start.ps1
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root

$HostName = "set.rvp.my.id"
$PublicUrl = "https://$HostName"
$TunnelName = "rvp-set"

if (-not (Test-Path ".env")) {
  Write-Host "Belum ada .env. Isi DISCORD_CLIENT_ID dan DISCORD_CLIENT_SECRET dulu." -ForegroundColor Red
  exit 1
}
if (-not (Test-Path "node_modules")) { npm install }
if (-not (Test-Path "client/dist/index.html")) { npm run build }

if (-not (Test-Path "$env:USERPROFILE\.cloudflared\config.yml")) {
  Write-Host "Cloudflare tunnel belum di-setup. Jalankan .\setup-tunnel.ps1 (atau cloudflared tunnel login/create/route)." -ForegroundColor Red
  exit 1
}

Clear-DnsClientCache -ErrorAction SilentlyContinue

Write-Host "Stopping old server..." -ForegroundColor DarkGray
Get-NetTCPConnection -LocalPort 3001 -State Listen -ErrorAction SilentlyContinue |
  Select-Object -ExpandProperty OwningProcess -Unique |
  Where-Object { $_ -gt 0 } |
  ForEach-Object { taskkill /PID $_ /T /F 2>&1 | Out-Null }

# Children get their own log files; inheriting this console's pipe makes the caller hang.
Start-Process -FilePath "node" -ArgumentList "server/src/index.js" -WorkingDirectory $root -WindowStyle Hidden `
  -RedirectStandardOutput (Join-Path $env:TEMP "set-server.log") `
  -RedirectStandardError (Join-Path $env:TEMP "set-server.err.log")

$localOk = $false
for ($i = 0; $i -lt 20 -and -not $localOk; $i++) {
  Start-Sleep -Milliseconds 400
  try { $localOk = (Invoke-WebRequest -UseBasicParsing "http://127.0.0.1:3001/api/health" -TimeoutSec 3).StatusCode -eq 200 } catch { }
}
if (-not $localOk) { Write-Host "Server gagal start. Cek $env:TEMP\set-server.err.log" -ForegroundColor Red; exit 1 }

Write-Host "Restarting named tunnel '$TunnelName'..." -ForegroundColor DarkGray
Get-CimInstance Win32_Process -Filter "Name='cloudflared.exe'" -ErrorAction SilentlyContinue |
  Where-Object { $_.CommandLine -like "*$TunnelName*" -or $_.CommandLine -like "*localhost:3001*" -or $_.CommandLine -like "*trycloudflare.com*" } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

$log = Join-Path $env:TEMP "set-tunnel.log"
Remove-Item $log -ErrorAction SilentlyContinue

$cf = (Get-Command cloudflared -ErrorAction SilentlyContinue).Source
if (-not $cf) { $cf = "C:\Program Files (x86)\cloudflared\cloudflared.exe" }
Start-Process -FilePath $cf -ArgumentList "tunnel run $TunnelName" -WindowStyle Hidden `
  -RedirectStandardOutput (Join-Path $env:TEMP "set-tunnel.out.log") `
  -RedirectStandardError $log

$ok = $false
for ($i = 0; $i -lt 30 -and -not $ok; $i++) {
  Start-Sleep -Milliseconds 800
  Clear-DnsClientCache -ErrorAction SilentlyContinue
  try {
    $r = Invoke-WebRequest -UseBasicParsing "$PublicUrl/api/health" -TimeoutSec 5
    $ok = $r.StatusCode -eq 200 -and $r.Content -like '*"ok":true*'
  } catch { }
}

if (-not $ok -and (Get-Command curl.exe -ErrorAction SilentlyContinue)) {
  # Local DNS may still cache the old nameserver; verify against a public resolver + Cloudflare edge.
  try {
    $doh = Invoke-WebRequest -UseBasicParsing -TimeoutSec 8 -Headers @{ accept = "application/dns-json" } `
      -Uri "https://1.1.1.1/dns-query?name=$HostName&type=A" | ConvertFrom-Json
    foreach ($ip in ($doh.Answer.data | Select-Object -First 2)) {
      $probe = curl.exe -s -m 8 -w "`n%{http_code}" --resolve "${HostName}:443:$ip" "$PublicUrl/api/health"
      if ("$probe" -match '"ok":true') { $ok = $true; break }
    }
  } catch { }
}

Set-Content -Path (Join-Path $root "tunnel-url.txt") -Value $HostName -Encoding UTF8

Write-Host ""
Write-Host "Server : http://127.0.0.1:3001" -ForegroundColor Green
Write-Host "Tunnel : $PublicUrl" -ForegroundColor Green
Write-Host "Health : $(if ($ok) { 'OK' } else { 'BELUM OK' })" -ForegroundColor $(if ($ok) { 'Green' } else { 'Yellow' })
if (-not $ok) { Write-Host "Cek log tunnel: $log" -ForegroundColor DarkGray }
Write-Host ""
Write-Host "URL Mapping Discord (prefix /):  $HostName" -ForegroundColor Cyan
