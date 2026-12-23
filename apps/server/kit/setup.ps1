<#
  Server setup (Windows). Run setup.cmd, or:
    powershell -ExecutionPolicy Bypass -File setup.ps1 [-InstallDir C:\WorkforcePayroll] [-Access lan|tunnel|caddy] [-Domain payroll.example.com]
                                                       [-TunnelToken <token>] [-OwnerLogin admin] [-Port 4320] [-DbPort 54332]
                                                       [-BackupDir D:\Backups] [-BackupCopyDir E:\Backups | -NoBackupCopy] [-Yes] [-DryRun]
  Asks for anything it needs that was not given. Safe to run again: settings, data and backups are kept, and it can add
  internet access (tunnel or domain) or a second backup folder to a server that is already running.
  -DryRun shows every step without doing it (no admin rights needed).
#>
param(
  [string]$InstallDir = 'C:\WorkforcePayroll',
  [string]$BackupDir = '',
  [string]$BackupCopyDir = '',
  [switch]$NoBackupCopy,
  [int]$Port = 4320,
  [int]$DbPort = 54332,
  [string]$OwnerLogin = '',
  [string]$OwnerPassword = '',
  [ValidateSet('', 'lan', 'tunnel', 'caddy')][string]$Access = '',
  [string]$Domain = '',
  [string]$TunnelToken = '',
  [switch]$Yes,
  [switch]$DryRun
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')

Start-Elevated -Script $PSCommandPath -Bound $PSBoundParameters -DryRun:$DryRun
$Kit = $PSScriptRoot
$InstallDir = [IO.Path]::GetFullPath($InstallDir)
$P = Get-Paths $InstallDir
$existing = Test-Path $P.ServerEnv
# Setup again: the backup folders stay as they are unless given.
$backupGiven = [bool]$BackupDir
if (-not $BackupDir) { $BackupDir = Join-Path $InstallDir 'backups' }

Write-Title "$Product server setup"
Assert-Windows64
$kitVersion = (Get-Content (Join-Path $Kit 'version.json') -Raw | ConvertFrom-Json)
Write-Host ("Version {0} (PostgreSQL {1}, Node.js {2})" -f $kitVersion.version, $kitVersion.postgresMajor, $kitVersion.node)
if ($existing) { Write-Host "It is already installed in $InstallDir. Its settings, data and backups are kept." -ForegroundColor Yellow }

# ---------- questions ----------
if (-not $existing) {
  if (-not $OwnerLogin) { $OwnerLogin = Read-Host 'Platform owner User ID (signs in first, e.g. admin)' }
  if (-not $OwnerPassword) { $OwnerPassword = Read-NewPassword }
  elseif ($OwnerPassword.Length -lt 8) { throw 'The platform owner password must be at least 8 characters.' }
}
if (-not $Access) {
  Write-Host ''
  Write-Host 'How will people reach the program?'
  Write-Host '  1  Office network only (http://this-computer:port)'
  Write-Host '  2  Office network + internet through Cloudflare Tunnel (no router changes; needs a Cloudflare account)'
  Write-Host '  3  Office network + internet with your own domain and HTTPS (ports 80 and 443 must reach this computer)'
  $pick = Read-Host 'Type 1, 2 or 3'
  $Access = @{ '1' = 'lan'; '2' = 'tunnel'; '3' = 'caddy' }[$pick.Trim()]
  if (-not $Access) { throw 'Type 1, 2 or 3.' }
}
if ($Access -eq 'caddy' -and -not $Domain) { $Domain = Read-Host 'Internet address (domain), e.g. payroll.example.com' }
if ($Access -eq 'tunnel' -and -not $TunnelToken) {
  Write-Host 'In Cloudflare: Zero Trust > Networks > Tunnels > Create a tunnel (Cloudflared). Copy the token shown in the install command.'
  $TunnelToken = Read-Host 'Tunnel token'
}
if ($Access -eq 'tunnel' -and $TunnelToken -notmatch '^[A-Za-z0-9+/=_-]{40,}$') { throw 'That does not look like a tunnel token. Copy the long text after "service install" in Cloudflare.' }

# The outside copy: asked on the first setup; on a later one only when -BackupCopyDir or -NoBackupCopy is given.
$copyGiven = $NoBackupCopy -or [bool]$BackupCopyDir
if (-not $existing -and -not $copyGiven -and -not $Yes) {
  Write-Host ''
  Write-Host 'A second folder for a copy of every daily backup keeps them safe if this disk breaks.'
  Write-Host 'Best: another disk, a USB disk that stays plugged in, or a folder OneDrive or Google Drive keeps in the cloud.'
  $BackupCopyDir = (Read-Host 'Second backup folder (e.g. E:\Backups), or press Enter for none').Trim()
  $copyGiven = $true
}
if ($NoBackupCopy) { $BackupCopyDir = '' }
if ($BackupCopyDir) { $BackupCopyDir = [IO.Path]::GetFullPath($BackupCopyDir) }

Write-Host ''
Write-Host 'Setup will:' -ForegroundColor Cyan
Write-Host "  install into      $InstallDir"
if (-not $existing -or $backupGiven) { Write-Host "  keep backups in   $BackupDir" }
if ($copyGiven) { Write-Host ("  copy backups to   " + $(if ($BackupCopyDir) { $BackupCopyDir } else { 'nowhere else (no second folder)' })) }
Write-Host "  program port      $Port (office network)    database port $DbPort (this computer only)"
Write-Host ("  internet access   " + @{ lan = 'none'; tunnel = 'Cloudflare Tunnel'; caddy = "https://$Domain" }[$Access])
if (-not $existing) { Write-Host "  platform owner    $OwnerLogin" }
if (-not $Yes -and -not $DryRun) { if ((Read-Host 'Go ahead? (y/n)') -notmatch '^[yY]') { Write-Host 'Nothing was changed.'; exit 1 } }

if (-not $DryRun) {
  New-Item -ItemType Directory -Force -Path $P.Logs | Out-Null
  Start-Transcript -Path (Join-Path $P.Logs ("setup-{0:yyyyMMdd-HHmmss}.txt" -f (Get-Date))) | Out-Null
}
try {
  # ---------- program files ----------
  Step 'Stopping the services (if running)' { Stop-WfpServices }
  if ($Kit -ne $InstallDir) {
    Step "Copying the program to $InstallDir" {
      New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
      foreach ($d in 'app', 'runtime', 'tools') {
        $target = Join-Path $InstallDir $d
        if (Test-Path $target) { Remove-Item -Recurse -Force $target }
        Copy-Item -Recurse -Force (Join-Path $Kit $d) $target
      }
      foreach ($f in Get-ChildItem $Kit -File) { Copy-Item -Force $f.FullName $InstallDir }
    }
  }

  # ---------- settings and database folder ----------
  $initArgs = @('init', '--install-dir', $InstallDir, '--port', "$Port", '--db-port', "$DbPort", '--access', $Access)
  if (-not $existing -or $backupGiven) { $initArgs += @('--backup-dir', $BackupDir) }
  if ($copyGiven) { $initArgs += @('--backup-copy-dir', $(if ($BackupCopyDir) { $BackupCopyDir } else { 'none' })) }
  if ($Domain) { $initArgs += @('--domain', $Domain) }
  Step 'Writing settings and creating the database folder' { $r = Invoke-Manage $P $initArgs; $script:Port = $r.port; $script:DbPort = $r.dbPort }
  Step 'Locking the settings folder (administrators and Windows only)' {
    & icacls $P.Config /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' | Out-Null
  }
  Step 'Letting the database service use its folder' {
    & icacls $P.PgData /grant '*S-1-5-20:(OI)(CI)M' /T /Q | Out-Null
  }

  # ---------- database service ----------
  Step "Database service ($($Svc.Db))" {
    if (-not (Get-Service $Svc.Db -ErrorAction SilentlyContinue)) {
      & (Join-Path $P.PgBin 'pg_ctl.exe') register -N $Svc.Db -U 'NT AUTHORITY\NetworkService' -D $P.PgData -S auto -w
      if ($LASTEXITCODE -ne 0) { throw 'The database service could not be registered.' }
      & sc.exe description $Svc.Db "${Product}: the database (this computer only)." | Out-Null
      & sc.exe failure $Svc.Db reset= 3600 actions= restart/10000/restart/30000/restart/60000 | Out-Null
    }
    Start-Service $Svc.Db
    Wait-Port 127.0.0.1 $DbPort 60
  }
  if ($existing) {
    Step 'Applying database updates and starting data' { Invoke-Manage $P @('db-update', '--install-dir', $InstallDir) | Out-Null }
  } else {
    Step 'Creating the database, its security and the platform owner' {
      $env:WFP_OWNER_LOGIN = $OwnerLogin; $env:WFP_OWNER_PASSWORD = $OwnerPassword
      try { Invoke-Manage $P @('db-setup', '--install-dir', $InstallDir) | Out-Null }
      finally { Remove-Item Env:WFP_OWNER_LOGIN, Env:WFP_OWNER_PASSWORD -ErrorAction SilentlyContinue }
    }
  }

  # ---------- program service ----------
  Step "Program service ($($Svc.Api))" {
    Install-WinSW $P $Svc.Api
    Start-Service $Svc.Api
    Invoke-Manage $P @('wait', '--install-dir', $InstallDir, '--timeout', '90') | Out-Null
  }
  Step "Firewall: office network may use port $Port" {
    Get-NetFirewallRule -DisplayName "$Product (office network)" -ErrorAction SilentlyContinue | Remove-NetFirewallRule
    New-NetFirewallRule -DisplayName "$Product (office network)" -Direction Inbound -Protocol TCP -LocalPort $Port -Action Allow -Profile Private, Domain | Out-Null
  }

  # ---------- internet access ----------
  if ($Access -eq 'caddy') {
    Step "HTTPS for $Domain (Caddy)" {
      Get-NetFirewallRule -DisplayName "$Product (HTTPS)" -ErrorAction SilentlyContinue | Remove-NetFirewallRule
      New-NetFirewallRule -DisplayName "$Product (HTTPS)" -Direction Inbound -Protocol TCP -LocalPort 80, 443 -Action Allow -Profile Any | Out-Null
      Install-WinSW $P $Svc.Caddy
      Start-Service $Svc.Caddy
    }
  }
  if ($Access -eq 'tunnel') {
    Step 'Cloudflare Tunnel' {
      $cf = Join-Path $P.Tools 'cloudflared.exe'
      if (Get-Service $Svc.Tunnel -ErrorAction SilentlyContinue) { & $cf service uninstall | Out-Null; Start-Sleep -Seconds 2 }
      & $cf service install $TunnelToken
      if ($LASTEXITCODE -ne 0) { throw 'The tunnel could not be installed. Check the token.' }
    }
  }

  # ---------- done ----------
  if ($DryRun) { Write-Host ''; Write-Host 'Dry run: nothing was changed.' -ForegroundColor Yellow; exit 0 }
  $info = Invoke-Manage $P @('info', '--install-dir', $InstallDir)
  $lines = @("$Product is running.", '', "On this computer:   $($info.here)")
  foreach ($a in $info.lan) { $lines += "Office network:     $a" }
  if ($Access -eq 'caddy') { $lines += "Internet:           https://$Domain   (works once the domain points to this computer's public IP)" }
  if ($Access -eq 'tunnel') { $lines += 'Internet:           the public hostname you add to the tunnel in Cloudflare, with service http://localhost:' + $info.port }
  $lines += @('', "Program files:      $InstallDir", "Backups:            $($info.backupDir)")
  $lines += ("Second copy:        " + $(if ($info.backupCopyDir) { $info.backupCopyDir } else { 'none (run setup again with -BackupCopyDir to add one)' }))
  $lines += @("Logs:               $($P.Logs)", '',
    'It starts by itself when Windows starts. Backups run every day at 02:00 (change it on Platform settings).',
    'To update: unzip the new version and run update.cmd.')
  $lines | Set-Content -Encoding UTF8 (Join-Path $InstallDir 'install-info.txt')
  Write-Host ''
  $lines | ForEach-Object { Write-Host $_ -ForegroundColor Green }
}
finally {
  if (-not $DryRun) { Stop-Transcript | Out-Null }
}
