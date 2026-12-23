# Shared by setup.ps1, update.ps1 and uninstall.ps1. Windows PowerShell 5.1 and later.

$Svc = @{ Db = 'WFPDB'; Api = 'WFPAPI'; Caddy = 'WFPCaddy'; Tunnel = 'Cloudflared' }
# The program shows the name set on the platform branding page; these scripts use the kit's name (version.json).
$Product = 'Workforce and payroll'
$versionFile = Join-Path $PSScriptRoot 'version.json'
if (Test-Path $versionFile) { $v = (Get-Content $versionFile -Raw | ConvertFrom-Json); if ($v.product) { $Product = $v.product } }

function Get-Paths([string]$dir) {
  @{
    Root      = $dir
    App       = Join-Path $dir 'app'
    Manage    = Join-Path $dir 'app\manage.js'
    Node      = Join-Path $dir 'runtime\node\node.exe'
    PgBin     = Join-Path $dir 'runtime\pgsql\bin'
    Tools     = Join-Path $dir 'tools'
    Config    = Join-Path $dir 'config'
    ServerEnv = Join-Path $dir 'config\server.env'
    PgData    = Join-Path $dir 'data\pgdata'
    Logs      = Join-Path $dir 'logs'
  }
}

function Write-Title([string]$text) {
  Write-Host ''
  Write-Host $text -ForegroundColor Cyan
  Write-Host ('-' * $text.Length) -ForegroundColor Cyan
}

# Runs a step, or only names it with -DryRun. A failing step stops the script with its message.
function Step([string]$name, [scriptblock]$action) {
  if ($DryRun) { Write-Host "[dry run] $name"; return }
  Write-Host "> $name" -ForegroundColor Cyan
  & $action
}

function Test-Admin {
  ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

# Starts the script again "as administrator" (Windows asks), with the same parameters.
function Start-Elevated([string]$Script, $Bound, [switch]$DryRun) {
  if ($DryRun -or (Test-Admin)) { return }
  $argList = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-NoExit', '-File', "`"$Script`"")
  foreach ($k in $Bound.Keys) {
    $v = $Bound[$k]
    if ($v -is [switch] -or $v -is [bool]) { if ($v) { $argList += "-$k" } }
    else { $argList += "-$k"; $argList += "`"$v`"" }
  }
  Write-Host 'Asking Windows for administrator rights...'
  Start-Process powershell.exe -Verb RunAs -ArgumentList $argList
  exit 0
}

function Assert-Windows64 {
  if (-not [Environment]::Is64BitOperatingSystem) { throw 'This program needs 64-bit Windows.' }
}

# The same rule as the program's own (at least 8 characters); the program checks it again.
function Read-NewPassword {
  while ($true) {
    $a = Read-Host 'Platform owner password (at least 8 characters)' -AsSecureString
    $b = Read-Host 'Type it again' -AsSecureString
    $pa = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($a))
    $pb = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($b))
    if ($pa -ne $pb) { Write-Host 'The two passwords differ. Try again.' -ForegroundColor Yellow; continue }
    if ($pa.Length -lt 8) { Write-Host 'The password must be at least 8 characters.' -ForegroundColor Yellow; continue }
    if (-not $pa.Trim()) { Write-Host 'The password cannot be only spaces.' -ForegroundColor Yellow; continue }
    return $pa
  }
}

# Runs app\manage.js with the bundled Node.js. Progress goes to the screen; the last line is JSON.
function Invoke-Manage($P, [string[]]$cmdArgs) {
  $out = & $P.Node $P.Manage @cmdArgs
  $json = ($out | Where-Object { $_ -match '^\{' } | Select-Object -Last 1)
  if (-not $json) { throw "manage.js $($cmdArgs[0]) gave no answer." }
  $r = $json | ConvertFrom-Json
  if (-not $r.ok) { throw $r.error }
  return $r
}

function Wait-Port([string]$hostName, [int]$port, [int]$seconds) {
  $until = (Get-Date).AddSeconds($seconds)
  while ((Get-Date) -lt $until) {
    $c = New-Object Net.Sockets.TcpClient
    try { $c.Connect($hostName, $port); return } catch { Start-Sleep -Milliseconds 500 } finally { $c.Close() }
  }
  throw "Nothing answers on port $port after $seconds seconds. See the database log in the data folder (pgdata\log)."
}

# A Windows service run by WinSW: tools\<id>.exe (a copy of winsw.exe) next to tools\<id>.xml.
function Install-WinSW($P, [string]$id) {
  $exe = Join-Path $P.Tools "$id.exe"
  Copy-Item -Force (Join-Path $P.Tools 'winsw.exe') $exe
  if (-not (Get-Service $id -ErrorAction SilentlyContinue)) {
    & $exe install | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "The service $id could not be installed." }
  }
}

function Stop-WfpServices {
  foreach ($id in $Svc.Caddy, $Svc.Api, $Svc.Db) {
    $s = Get-Service $id -ErrorAction SilentlyContinue
    if ($s -and $s.Status -ne 'Stopped') { Stop-Service $id -Force }
  }
}
