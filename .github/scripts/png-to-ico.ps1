<#
.SYNOPSIS
  Converts a PNG into a multi-size Windows .ico file.

.DESCRIPTION
  Used by the cloud engine build workflows to turn the user-supplied brand icons
  (assets/brand/<app>/icon.png) into the .ico files embedded by the Rust desktop
  apps. Runs on windows-latest (and on any Windows dev box) with no extra
  tooling -- System.Drawing is part of .NET.

  Icons are stored as PNG payloads inside the ICO container (supported since
  Windows Vista), which preserves full 32-bit alpha.

.EXAMPLE
  pwsh .github/scripts/png-to-ico.ps1 -Source assets/brand/sheets/icon.png `
      -Destination engine/sheets-src/assets/app-icon/gridcraft.ico
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)]
  [string]$Source,

  [Parameter(Mandatory = $true)]
  [string]$Destination,

  [int[]]$Sizes = @(16, 24, 32, 48, 64, 128, 256)
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$sourcePath = (Resolve-Path $Source).Path
$src = [System.Drawing.Image]::FromFile($sourcePath)
Write-Host "Source: $sourcePath ($($src.Width)x$($src.Height))"

$entries = @()
foreach ($size in $Sizes) {
  $bmp = New-Object System.Drawing.Bitmap($size, $size)
  $gfx = [System.Drawing.Graphics]::FromImage($bmp)
  $gfx.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $gfx.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $gfx.Clear([System.Drawing.Color]::Transparent)
  $gfx.DrawImage($src, 0, 0, $size, $size)
  $gfx.Dispose()

  $ms = New-Object System.IO.MemoryStream
  $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
  $entries += [pscustomobject]@{ Size = $size; Data = $ms.ToArray() }
  $bmp.Dispose()
  $ms.Dispose()
}
$src.Dispose()

$destDir = Split-Path -Parent $Destination
if ($destDir -and -not (Test-Path $destDir)) {
  New-Item -ItemType Directory -Force -Path $destDir | Out-Null
}

$out = New-Object System.IO.MemoryStream
$writer = New-Object System.IO.BinaryWriter($out)

# ICONDIR: reserved, type (1 = icon), image count
$writer.Write([uint16]0)
$writer.Write([uint16]1)
$writer.Write([uint16]$entries.Count)

$offset = 6 + (16 * $entries.Count)
foreach ($entry in $entries) {
  $dim = if ($entry.Size -ge 256) { 0 } else { $entry.Size }
  $writer.Write([byte]$dim)          # width  (0 means 256)
  $writer.Write([byte]$dim)          # height (0 means 256)
  $writer.Write([byte]0)             # colour count (0 = truecolour)
  $writer.Write([byte]0)             # reserved
  $writer.Write([uint16]1)           # colour planes
  $writer.Write([uint16]32)          # bits per pixel
  $writer.Write([uint32]$entry.Data.Length)
  $writer.Write([uint32]$offset)
  $offset += $entry.Data.Length
}

foreach ($entry in $entries) {
  $writer.Write($entry.Data)
}

$writer.Flush()
[System.IO.File]::WriteAllBytes($Destination, $out.ToArray())
$writer.Dispose()
$out.Dispose()

$written = (Get-Item $Destination).Length
Write-Host "Wrote $Destination ($written bytes, $($entries.Count) sizes: $($Sizes -join ', '))"

# Fail loudly if the result is not a loadable icon.
$check = New-Object System.Drawing.Icon($Destination)
Write-Host "Verified icon loads: $($check.Width)x$($check.Height)"
$check.Dispose()
