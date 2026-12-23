<#
  Removes the program's services and firewall rules. Never deletes the data, backups or settings:
  delete the install folder yourself afterwards if you really want them gone (copy the backups first).
    powershell -ExecutionPolicy Bypass -File uninstall.ps1 [-InstallDir C:\WorkforcePayroll] [-Yes] [-DryRun]
#>
param(
  [string]$InstallDir = 'C:\WorkforcePayroll',
  [switch]$Yes,
  [switch]$DryRun
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')

Start-Elevated -Script $PSCommandPath -Bound $PSBoundParameters -DryRun:$DryRun
$InstallDir = [IO.Path]::GetFullPath($InstallDir)
$P = Get-Paths $InstallDir

Write-Title "Remove the $Product services"
Write-Host 'The services stop and are removed. The data, backups and settings in the install folder stay.'
if (-not $Yes -and -not $DryRun) { if ((Read-Host 'Go ahead? (y/n)') -notmatch '^[yY]') { Write-Host 'Nothing was changed.'; exit 1 } }

Step 'Cloudflare Tunnel' {
  if (Get-Service $Svc.Tunnel -ErrorAction SilentlyContinue) { & (Join-Path $P.Tools 'cloudflared.exe') service uninstall }
}
foreach ($id in $Svc.Caddy, $Svc.Api) {
  Step "Service $id" {
    if (Get-Service $id -ErrorAction SilentlyContinue) {
      Stop-Service $id -Force
      & (Join-Path $P.Tools "$id.exe") uninstall | Out-Null
    }
  }
}
Step "Service $($Svc.Db)" {
  if (Get-Service $Svc.Db -ErrorAction SilentlyContinue) {
    Stop-Service $Svc.Db -Force
    & (Join-Path $P.PgBin 'pg_ctl.exe') unregister -N $Svc.Db
  }
}
Step 'Firewall rules' {
  foreach ($n in "$Product (office network)", "$Product (HTTPS)") { Get-NetFirewallRule -DisplayName $n -ErrorAction SilentlyContinue | Remove-NetFirewallRule }
}
if ($DryRun) { Write-Host ''; Write-Host 'Dry run: nothing was changed.' -ForegroundColor Yellow; exit 0 }
Write-Host ''
Write-Host "Services removed. Your data and backups are still in $InstallDir." -ForegroundColor Green
Write-Host 'To set it up again later, run setup.cmd: it finds the data and keeps it.'
