# Draws the installer's pictures from the built-in branding (run by scripts/package.mjs, Windows only):
#   installerSidebar.bmp  164 x 314  first/last page of the installer and the uninstaller
#   installerHeader.bmp   150 x  57  top right of the other installer pages
# -Brand: a JSON file { name, tagline, color, supportPhone, supportWebsite } (UTF-8). -Logo: a PNG/JPG (optional).
param(
  [Parameter(Mandatory = $true)][string]$Brand,
  [string]$Logo = '',
  [Parameter(Mandatory = $true)][string]$OutDir
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$b = [IO.File]::ReadAllText($Brand, [Text.Encoding]::UTF8) | ConvertFrom-Json
$accent = [System.Drawing.Color]::FromArgb(13, 13, 13)
if ($b.color -match '^#[0-9a-fA-F]{6}$') { $accent = [System.Drawing.ColorTranslator]::FromHtml($b.color) }
$text = [System.Drawing.Color]::FromArgb(13, 13, 13)
$muted = [System.Drawing.Color]::FromArgb(110, 110, 128)
$img = $null
if ($Logo -and (Test-Path $Logo)) { $img = [System.Drawing.Image]::FromFile($Logo) }

function New-Canvas([int]$w, [int]$h) {
  $bmp = New-Object System.Drawing.Bitmap($w, $h, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'; $g.InterpolationMode = 'HighQualityBicubic'; $g.TextRenderingHint = 'ClearTypeGridFit'
  $g.Clear([System.Drawing.Color]::White)
  return @($bmp, $g)
}

function Write-Text($g, [string]$s, [float]$size, $style, $color, [float]$x, [float]$y, [float]$w, [float]$h, $align = 'Center') {
  if (-not $s) { return }
  $font = New-Object System.Drawing.Font('Segoe UI', $size, $style, [System.Drawing.GraphicsUnit]::Point)
  $fmt = New-Object System.Drawing.StringFormat
  $fmt.Alignment = $align; $fmt.LineAlignment = 'Near'; $fmt.Trimming = 'EllipsisWord'
  $brush = New-Object System.Drawing.SolidBrush($color)
  $g.DrawString($s, $font, $brush, (New-Object System.Drawing.RectangleF($x, $y, $w, $h)), $fmt)
  $font.Dispose(); $brush.Dispose()
}

# ---- Sidebar ----
$c = New-Canvas 164 314; $bmp = $c[0]; $g = $c[1]
$band = New-Object System.Drawing.SolidBrush($accent)
$g.FillRectangle($band, 0, 0, 164, 6)
$g.FillRectangle($band, 0, 308, 164, 6)
if ($img) { $g.DrawImage($img, 32, 34, 100, 100) }
Write-Text $g $b.name 13 ([System.Drawing.FontStyle]::Bold) $text 8 150 148 52
Write-Text $g $b.tagline 8.5 ([System.Drawing.FontStyle]::Regular) $muted 10 204 144 40
$contact = (@($b.supportPhone, $b.supportWebsite) | Where-Object { $_ }) -join "`n"
Write-Text $g $contact 8 ([System.Drawing.FontStyle]::Regular) $muted 6 262 152 40
$bmp.Save((Join-Path $OutDir 'installerSidebar.bmp'), [System.Drawing.Imaging.ImageFormat]::Bmp)
$g.Dispose(); $bmp.Dispose()

# ---- Header (shown at the top right) ----
$c = New-Canvas 150 57; $bmp = $c[0]; $g = $c[1]
if ($img) { $g.DrawImage($img, 101, 6, 45, 45) }
Write-Text $g $b.name 8.5 ([System.Drawing.FontStyle]::Bold) $text 2 12 96 36 'Far'
$bmp.Save((Join-Path $OutDir 'installerHeader.bmp'), [System.Drawing.Imaging.ImageFormat]::Bmp)
$g.Dispose(); $bmp.Dispose()
if ($img) { $img.Dispose() }
$band.Dispose()
Write-Host "Installer pictures: $OutDir"
