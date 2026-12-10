<#
.SYNOPSIS
  Applies the Forma Sheets rebrand to a checked-out GridCraft source tree.

.DESCRIPTION
  Run by .github/workflows/build-sheets-engine.yml after the GridCraft fork is
  checked out and before cargo builds it.

  Two independent jobs:

    1. ICON INJECTION - converts assets/brand/sheets/icon.png into the .ico and
       PNG files the app actually embeds (PE resource, window icon, host icon).
       Best effort: if the source tree has no assets/app-icon directory, the
       step reports it and continues.

    2. TEXT REBRAND - replaces brand tokens, but ONLY inside the files listed in
       rebrand-targets.txt. Nothing else in the tree is touched, so crate names,
       module paths, file extensions, URIs and env vars can never be broken by a
       blind search-and-replace. Add a glob line per file once you have inspected
       your fork.

  This file is deliberately pure ASCII: Windows PowerShell 5.1 reads BOM-less
  .ps1 files as ANSI, where a UTF-8 em dash decodes to a smart quote and breaks
  parsing.
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][string]$SourceRoot,

  [string]$IconSource = "assets/brand/sheets/icon.png",

  [string]$TargetsFile = "engine/sheets-patch/rebrand-targets.txt",

  [string]$IconDir = "assets/app-icon"
)

$ErrorActionPreference = 'Stop'

if (-not (Test-Path $SourceRoot)) {
  throw "SourceRoot not found: $SourceRoot"
}
$root = (Resolve-Path $SourceRoot).Path
Write-Host "GridCraft source root: $root"

# ---------------------------------------------------------------- icon injection
$iconPath = $IconSource
if (Test-Path $iconPath) {
  $appIconDir = Join-Path $root $IconDir
  if (Test-Path $appIconDir) {
    Write-Host "Injecting brand icon into $appIconDir"

    $icoTargets = Get-ChildItem -Path $appIconDir -Filter *.ico -File -ErrorAction SilentlyContinue
    if ($icoTargets) {
      foreach ($ico in $icoTargets) {
        & (Join-Path $PSScriptRoot '../../.github/scripts/png-to-ico.ps1') `
            -Source $iconPath -Destination $ico.FullName | Out-Null
        Write-Host "  replaced $($ico.Name)"
      }
    } else {
      Write-Host "  no .ico files found in $appIconDir"
    }

    # Window / host icons are read from PNGs at runtime, so the largest PNG and
    # any hicolor theme PNGs must be replaced too.
    $pngTargets = Get-ChildItem -Path $appIconDir -Filter *.png -File -Recurse -ErrorAction SilentlyContinue |
      Sort-Object Length -Descending
    if ($pngTargets) {
      $largest = $pngTargets | Select-Object -First 1
      Copy-Item $iconPath $largest.FullName -Force
      Write-Host "  replaced $($largest.Name) with the brand icon"

      $hicolor = Join-Path $appIconDir 'hicolor'
      if (Test-Path $hicolor) {
        foreach ($png in Get-ChildItem -Path $hicolor -Filter *.png -File -Recurse) {
          $size = if ($png.Directory.Name -match '^(\d+)x\d+$') { [int]$Matches[1] } else { 0 }
          if ($size -gt 0) {
            $bmp = New-Object System.Drawing.Bitmap($size, $size)
            $gfx = [System.Drawing.Graphics]::FromImage($bmp)
            $gfx.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
            $gfx.Clear([System.Drawing.Color]::Transparent)
            $src = [System.Drawing.Image]::FromFile((Resolve-Path $iconPath).Path)
            $gfx.DrawImage($src, 0, 0, $size, $size)
            $gfx.Dispose(); $src.Dispose()
            $bmp.Save($png.FullName, [System.Drawing.Imaging.ImageFormat]::Png)
            $bmp.Dispose()
            Write-Host "  resized $($png.Name) to ${size}x${size}"
          }
        }
      }
    } else {
      Write-Host "  no PNG icons found in $appIconDir"
    }
  } else {
    Write-Host "No $IconDir directory under $root - skipping icon injection."
    Write-Host "Set -IconDir to your fork's icon folder if it differs."
  }
} else {
  Write-Host "No brand icon at $iconPath - keeping the upstream GridCraft artwork."
}

# ------------------------------------------------------------------ text rebrand
if (-not (Test-Path $TargetsFile)) {
  Write-Host "No $TargetsFile - skipping text rebrand (build continues with upstream strings)."
  exit 0
}

$patterns = Get-Content $TargetsFile |
  ForEach-Object { $_.Trim() } |
  Where-Object { $_ -and -not $_.StartsWith('#') }

if (-not $patterns) {
  Write-Host "rebrand-targets.txt lists no files - skipping text rebrand."
  exit 0
}

# Display-only token map. Crate names, extensions, URIs and env vars are
# intentionally absent: renaming those breaks the build or existing documents.
$tokenMap = [ordered]@{
  'GridCraft'  = 'Forma Sheets'
  'GRIDCRAFT'  = 'FORMA SHEETS'
  'gridcraft'  = 'forma-sheets'
}

$changed = 0
foreach ($pattern in $patterns) {
  $files = Get-ChildItem -Path $root -Filter $pattern -File -Recurse -ErrorAction SilentlyContinue
  foreach ($file in $files) {
    $text = [System.IO.File]::ReadAllText($file.FullName)
    $original = $text
    foreach ($token in $tokenMap.Keys) {
      $text = $text.Replace($token, $tokenMap[$token])
    }
    if ($text -ne $original) {
      [System.IO.File]::WriteAllText($file.FullName, $text, (New-Object System.Text.UTF8Encoding($false)))
      Write-Host "  rebranded $($file.FullName.Substring($root.Length + 1))"
      $changed++
    }
  }
}

Write-Host "Text rebrand touched $changed file(s)."
