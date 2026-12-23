<#
  Server update. Unzip the new version anywhere and run its update.cmd, or:
    powershell -ExecutionPolicy Bypass -File update.ps1 [-InstallDir C:\WorkforcePayroll] [-Yes] [-DryRun]
  1. a whole-database backup (backups\database, listed on Platform > Backups)
  2. the program stops; the old program is kept as app.previous
  3. new program, Node.js, tools (PostgreSQL too when its major version is the same)
  4. database updates and starting data; the program starts again and is checked
  Settings, data and backups are never touched.
#>
param(
  [string]$InstallDir = 'C:\WorkforcePayroll',
  [switch]$Yes,
  [switch]$DryRun
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')

Start-Elevated -Script $PSCommandPath -Bound $PSBoundParameters -DryRun:$DryRun
$Kit = $PSScriptRoot
$InstallDir = [IO.Path]::GetFullPath($InstallDir)
$P = Get-Paths $InstallDir

Write-Title "$Product server update"
if (-not (Test-Path $P.ServerEnv)) { throw "The program is not installed in $InstallDir. Run setup.cmd instead (or give -InstallDir)." }
if ($Kit -eq $InstallDir) { throw 'Run update.cmd from the folder of the NEW version (where you unzipped it), not from the installed folder.' }
$new = Get-Content (Join-Path $Kit 'version.json') -Raw | ConvertFrom-Json
$oldFile = Join-Path $InstallDir 'version.json'
$old = if (Test-Path $oldFile) { Get-Content $oldFile -Raw | ConvertFrom-Json } else { $null }
Write-Host ("Installed: {0}   New: {1}" -f $(if ($old) { $old.version } else { 'unknown' }), $new.version)
$samePg = $old -and ($old.postgresMajor -eq $new.postgresMajor)
if (-not $samePg) { Write-Host "PostgreSQL stays at the installed version (the new one is $($new.postgresMajor); moving data between major versions is a separate job)." -ForegroundColor Yellow }
if (-not $Yes -and -not $DryRun) {
  Write-Host 'Everyone should stop working: the program stops for a few minutes.'
  if ((Read-Host 'Go ahead? (y/n)') -notmatch '^[yY]') { Write-Host 'Nothing was changed.'; exit 1 }
}
if (-not $DryRun) { Start-Transcript -Path (Join-Path $P.Logs ("update-{0:yyyyMMdd-HHmmss}.txt" -f (Get-Date))) | Out-Null }
try {
  Step 'Whole-database backup before anything changes' {
    Start-Service $Svc.Db
    $r = Invoke-Manage $P @('backup', '--install-dir', $InstallDir)
    Write-Host "  saved $($r.file)"
    if ($r.copied) { Write-Host "  and copied to $($r.copied)" }
  }
  Step 'Stopping the program' {
    foreach ($id in $Svc.Caddy, $Svc.Api) { if (Get-Service $id -ErrorAction SilentlyContinue) { Stop-Service $id -Force } }
    if (Get-Service $Svc.Tunnel -ErrorAction SilentlyContinue) { Stop-Service $Svc.Tunnel -Force }
  }
  Step 'Installing the new program (the old one is kept as app.previous)' {
    $prev = Join-Path $InstallDir 'app.previous'
    if (Test-Path $prev) { Remove-Item -Recurse -Force $prev }
    Move-Item $P.App $prev
    Copy-Item -Recurse -Force (Join-Path $Kit 'app') $P.App
    $nodeDir = Join-Path $InstallDir 'runtime\node'
    Remove-Item -Recurse -Force $nodeDir
    Copy-Item -Recurse -Force (Join-Path $Kit 'runtime\node') $nodeDir
    foreach ($f in Get-ChildItem (Join-Path $Kit 'tools') -File) { Copy-Item -Force $f.FullName $P.Tools }
    foreach ($id in $Svc.Api, $Svc.Caddy) { if (Test-Path (Join-Path $P.Tools "$id.exe")) { Copy-Item -Force (Join-Path $P.Tools 'winsw.exe') (Join-Path $P.Tools "$id.exe") } }
    foreach ($f in Get-ChildItem $Kit -File) { Copy-Item -Force $f.FullName $InstallDir }
  }
  if ($samePg) {
    Step "Updating PostgreSQL program files ($($new.postgres))" {
      Stop-Service $Svc.Db -Force
      $pg = Join-Path $InstallDir 'runtime\pgsql'
      Remove-Item -Recurse -Force $pg
      Copy-Item -Recurse -Force (Join-Path $Kit 'runtime\pgsql') $pg
    }
  }
  Step 'Starting the database' {
    Start-Service $Svc.Db
    $dbPort = ((Get-Content (Join-Path $P.Config 'database.env')) | Where-Object { $_ -match '^DB_PORT=' }) -replace '^DB_PORT=', ''
    Wait-Port 127.0.0.1 ([int]$dbPort) 60
  }
  Step 'Refreshing the program service definition' { Invoke-Manage $P @('init', '--install-dir', $InstallDir) | Out-Null }
  Step 'Applying database updates and starting data' { Invoke-Manage $P @('db-update', '--install-dir', $InstallDir) | Out-Null }
  Step 'Starting the program' {
    Start-Service $Svc.Api
    Invoke-Manage $P @('wait', '--install-dir', $InstallDir, '--timeout', '90') | Out-Null
    foreach ($id in $Svc.Caddy, $Svc.Tunnel) { if (Get-Service $id -ErrorAction SilentlyContinue) { Start-Service $id } }
  }
  if ($DryRun) { Write-Host ''; Write-Host 'Dry run: nothing was changed.' -ForegroundColor Yellow; exit 0 }
  Write-Host ''
  Write-Host "Updated to $($new.version). Everyone can sign in again." -ForegroundColor Green
}
catch {
  Write-Host ''
  Write-Host "The update stopped: $($_.Exception.Message)" -ForegroundColor Red
  Write-Host 'The backup made at the start is in the backups\database folder. The old program is in app.previous.'
  Write-Host 'Send the update log from the logs folder to support before trying again.'
  throw
}
finally {
  if (-not $DryRun) { Stop-Transcript | Out-Null }
}
