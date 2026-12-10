<#
.SYNOPSIS
  Applies a user-supplied brand icon to every place a Forma desktop app reads it.

.DESCRIPTION
  A single .ico is not enough: the Windows PE resource uses the .ico, but the
  running app embeds PNGs for the window icon and the host/update icon. This
  script writes both, resizing to each required canvas so no oversized PNG is
  embedded in the binary.

  Used by .github/workflows/build-slides-engine.yml and
  .github/workflows/build-sheets-engine.yml on windows-latest.

  NOTE: this file is deliberately pure ASCII. Windows PowerShell 5.1 reads
  BOM-less .ps1 files as ANSI, where a UTF-8 em dash decodes to a smart quote
  and breaks parsing.

.EXAMPLE
  pwsh .github/scripts/apply-brand-icon.ps1 `
      -Source assets/brand/slides/icon.png `
      -IcoDestination engine/slides-src/assets/app-icon/deckcraft.ico `
      -HicolorRoot engine/slides-src/assets/app-icon/hicolor `
      -HicolorName ai.storyteller.deckcraft `
      -CopyTo engine/slides-src/assets/app-icon/deckcraft-1024.png
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][string]$Source,

  # Windows PE icon resource (multi-size .ico).
  [string]$IcoDestination,

  # hicolor theme root; combined with -HicolorName and -Sizes.
  [string]$HicolorRoot,
  [string]$HicolorName,
  [int[]]$Sizes = @(16, 24, 32, 48, 64, 128, 256, 512),

  # Extra explicit 'path=size' targets, passed as a single comma-separated value.
  [string[]]$PngTarget = @(),

  # Optional verbatim copy (e.g. the 1024 px marketing PNG).
  [string]$CopyTo
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

if (-not (Test-Path $Source)) {
  Write-Host "No brand icon at $Source - leaving the upstream artwork in place."
  exit 0
}

$sourcePath = (Resolve-Path $Source).Path
$src = [System.Drawing.Image]::FromFile($sourcePath)
Write-Host "Brand icon: $sourcePath ($($src.Width)x$($src.Height))"

function Save-Resized([System.Drawing.Image]$image, [string]$path, [int]$size) {
  $dir = Split-Path -Parent $path
  if ($dir -and -not (Test-Path $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
  $bmp = New-Object System.Drawing.Bitmap($size, $size)
  $gfx = [System.Drawing.Graphics]::FromImage($bmp)
  $gfx.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $gfx.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $gfx.Clear([System.Drawing.Color]::Transparent)
  $gfx.DrawImage($image, 0, 0, $size, $size)
  $gfx.Dispose()
  $bmp.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
  Write-Host "  wrote $path (${size}x${size})"
}

if ($IcoDestination) {
  & (Join-Path $PSScriptRoot 'png-to-ico.ps1') -Source $Source -Destination $IcoDestination
}

if ($HicolorRoot -and $HicolorName) {
  foreach ($size in $Sizes) {
    # Built by interpolation rather than Join-Path: Windows PowerShell 5.1
    # Join-Path only accepts two path arguments.
    $target = "$HicolorRoot/$($size)x$($size)/apps/$HicolorName.png"
    Save-Resized $src $target $size
  }
} elseif ($HicolorRoot -or $HicolorName) {
  throw "HicolorRoot and HicolorName must be supplied together."
}

foreach ($entry in $PngTarget) {
  $parts = $entry -split '='
  if ($parts.Count -ne 2) { throw "PngTarget must be 'path=size', got '$entry'" }
  Save-Resized $src $parts[0] ([int]$parts[1])
}

if ($CopyTo) {
  $dir = Split-Path -Parent $CopyTo
  if ($dir -and -not (Test-Path $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
  Copy-Item $sourcePath $CopyTo -Force
  Write-Host "  copied to $CopyTo"
}

$src.Dispose()
Write-Host "Brand icon applied."
