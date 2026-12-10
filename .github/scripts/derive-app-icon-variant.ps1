<#
.SYNOPSIS
  Derives one Forma app icon from another by remapping only the accent-colour layer.

.DESCRIPTION
  The Forma brand icons share one geometry (Warm Alabaster field + Ink glyph) and
  differ only in their accent colour:

    sheets -> Emerald  #16A34A
    slides -> Coral    #E84D37

  This script remaps the green-dominant accent layer of a source icon to a target
  accent colour while leaving the background, the ink glyph and every
  anti-aliased edge untouched. It is a colour derivation, not new artwork -- the
  result is still a drop-in slot that can be replaced by hand-authored art.

.EXAMPLE
  pwsh .github/scripts/derive-app-icon-variant.ps1 `
      -Source assets/brand/sheets/icon.png `
      -Destination assets/brand/slides/icon.png `
      -Accent '#E84D37'
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][string]$Source,
  [Parameter(Mandatory = $true)][string]$Destination,
  [Parameter(Mandatory = $true)][string]$Accent,
  # Reference accent of the source artwork (used to normalise the mask).
  [string]$SourceAccent = '#16A34A'
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

function ConvertFrom-Hex([string]$hex) {
  $h = $hex.TrimStart('#')
  [pscustomobject]@{
    R = [Convert]::ToInt32($h.Substring(0, 2), 16)
    G = [Convert]::ToInt32($h.Substring(2, 2), 16)
    B = [Convert]::ToInt32($h.Substring(4, 2), 16)
  }
}

function Get-Hsl($r, $g, $b) {
  $rf = $r / 255.0; $gf = $g / 255.0; $bf = $b / 255.0
  $max = [Math]::Max($rf, [Math]::Max($gf, $bf))
  $min = [Math]::Min($rf, [Math]::Min($gf, $bf))
  $l = ($max + $min) / 2.0
  $d = $max - $min
  $s = 0.0; $h = 0.0
  if ($d -gt 0) {
    $s = if ($l -gt 0.5) { $d / (2.0 - $max - $min) } else { $d / ($max + $min) }
    if ($max -eq $rf) { $h = (($gf - $bf) / $d) % 6.0 }
    elseif ($max -eq $gf) { $h = (($bf - $rf) / $d) + 2.0 }
    else { $h = (($rf - $gf) / $d) + 4.0 }
    $h *= 60.0
    if ($h -lt 0) { $h += 360.0 }
  }
  [pscustomobject]@{ H = $h; S = $s; L = $l }
}

function ConvertTo-Rgb($h, $s, $l) {
  $c = (1.0 - [Math]::Abs(2.0 * $l - 1.0)) * $s
  $hp = $h / 60.0
  $x = $c * (1.0 - [Math]::Abs(($hp % 2.0) - 1.0))
  $r1 = 0.0; $g1 = 0.0; $b1 = 0.0
  if ($hp -lt 1) { $r1 = $c; $g1 = $x }
  elseif ($hp -lt 2) { $r1 = $x; $g1 = $c }
  elseif ($hp -lt 3) { $g1 = $c; $b1 = $x }
  elseif ($hp -lt 4) { $g1 = $x; $b1 = $c }
  elseif ($hp -lt 5) { $r1 = $x; $b1 = $c }
  else { $r1 = $c; $b1 = $x }
  $m = $l - $c / 2.0
  [pscustomobject]@{
    R = [Math]::Round(($r1 + $m) * 255)
    G = [Math]::Round(($g1 + $m) * 255)
    B = [Math]::Round(($b1 + $m) * 255)
  }
}

$src = ConvertFrom-Hex $SourceAccent
$dst = ConvertFrom-Hex $Accent
$srcHsl = Get-Hsl $src.R $src.G $src.B
$dstHsl = Get-Hsl $dst.R $dst.G $dst.B

# The green "excess" that a fully saturated source accent pixel exhibits.
$srcExcess = [double]($src.G - [Math]::Max($src.R, $src.B))
if ($srcExcess -le 0) { throw "SourceAccent $SourceAccent is not green-dominant." }

$hueDelta = $dstHsl.H - $srcHsl.H
$satScale = if ($srcHsl.S -gt 0) { $dstHsl.S / $srcHsl.S } else { 1.0 }
$lumScale = if ($srcHsl.L -gt 0) { $dstHsl.L / $srcHsl.L } else { 1.0 }

Write-Host ("Source accent {0} (h={1:N1} s={2:N3} l={3:N3}) -> {4} (h={5:N1} s={6:N3} l={7:N3})" -f `
    $SourceAccent, $srcHsl.H, $srcHsl.S, $srcHsl.L, $Accent, $dstHsl.H, $dstHsl.S, $dstHsl.L)
Write-Host ("Hue delta {0:N1} deg, saturation x{1:N3}, lightness x{2:N3}" -f $hueDelta, $satScale, $lumScale)

$img = New-Object System.Drawing.Bitmap((Resolve-Path $Source).Path)
$w = $img.Width; $h = $img.Height
$rect = New-Object System.Drawing.Rectangle(0, 0, $w, $h)
$data = $img.LockBits($rect, [System.Drawing.Imaging.ImageLockMode]::ReadWrite, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$stride = $data.Stride
$bytes = New-Object byte[] ($stride * $h)
[System.Runtime.InteropServices.Marshal]::Copy($data.Scan0, $bytes, 0, $bytes.Length)

$recoloured = 0
for ($y = 0; $y -lt $h; $y++) {
  $row = $y * $stride
  for ($x = 0; $x -lt $w; $x++) {
    $i = $row + ($x * 4)
    $b = $bytes[$i]; $g = $bytes[$i + 1]; $r = $bytes[$i + 2]
    $excess = $g - [Math]::Max($r, $b)
    if ($excess -le 0) { continue }

    $t = [Math]::Min(1.0, $excess / $srcExcess)
    $hsl = Get-Hsl $r $g $b
    $nh = $hsl.H + $hueDelta
    if ($nh -lt 0) { $nh += 360.0 }
    if ($nh -ge 360.0) { $nh -= 360.0 }
    $ns = [Math]::Min(1.0, $hsl.S * $satScale)
    $nl = [Math]::Min(1.0, $hsl.L * $lumScale)
    $rgb = ConvertTo-Rgb $nh $ns $nl

    $bytes[$i]     = [byte]([Math]::Round($b + (($rgb.B - $b) * $t)))
    $bytes[$i + 1] = [byte]([Math]::Round($g + (($rgb.G - $g) * $t)))
    $bytes[$i + 2] = [byte]([Math]::Round($r + (($rgb.R - $r) * $t)))
    $recoloured++
  }
}

[System.Runtime.InteropServices.Marshal]::Copy($bytes, 0, $data.Scan0, $bytes.Length)
$img.UnlockBits($data)

$destDir = Split-Path -Parent $Destination
if ($destDir -and -not (Test-Path $destDir)) { New-Item -ItemType Directory -Force -Path $destDir | Out-Null }
$img.Save((Join-Path (Get-Location) $Destination), [System.Drawing.Imaging.ImageFormat]::Png)
Write-Host ("Wrote {0} ({1}x{2}); remapped {3} accent pixels." -f $Destination, $w, $h, $recoloured)
$img.Dispose()
