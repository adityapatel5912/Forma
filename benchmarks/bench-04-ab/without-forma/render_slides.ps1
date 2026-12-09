param(
    [string]$Pptx = "D:\Aditya\Hackathon Projects\Forma\benchmarks\bench-04-ab\without-forma\deck.pptx",
    [string]$OutDir = "D:\Aditya\Hackathon Projects\Forma\benchmarks\bench-04-ab\without-forma\render"
)

$ErrorActionPreference = "Stop"
New-Item -ItemType Directory -Force $OutDir | Out-Null
$ppt = New-Object -ComObject PowerPoint.Application
try {
    $pres = $ppt.Presentations.Open($Pptx, $true, $false, $false)
    try {
        for ($i = 1; $i -le $pres.Slides.Count; $i++) {
            $slide = $pres.Slides.Item($i)
            $png = Join-Path $OutDir ("slide{0:D2}.png" -f $i)
            $slide.Export($png, "PNG", 1600, 900) | Out-Null
            $anim = $slide.TimeLine.MainSequence.Count
            $trans = $slide.SlideShowTransition.EntryEffect
            Write-Output ("slide {0}: animations={1} transition={2}" -f $i, $anim, $trans)
        }
    } finally {
        $pres.Close()
    }
} finally {
    $ppt.Quit()
    [System.Runtime.InteropServices.Marshal]::ReleaseComObject($ppt) | Out-Null
}
