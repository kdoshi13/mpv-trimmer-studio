<#
.SYNOPSIS
  Automates mpv + trimmer.lua configuration on Windows (Normal AppData or Portable folder).
.DESCRIPTION
  Place in the extracted mpv-trimmer-portable folder (or repo root / portable_config) and run:
    powershell -ExecutionPolicy Bypass -File .\setup-trimmer.ps1
  Or non-interactive:
    .\setup-trimmer.ps1 -Mode portable -PortableDir "C:\Tools\mpv-portable" -RegisterAssociations
    .\setup-trimmer.ps1 -Mode normal -InstallDeps
#>
param(
    [ValidateSet('ask', 'normal', 'portable')]
    [string]$Mode = 'ask',
    [string]$PortableDir = '',
    [string]$LuaPath = '',
    [switch]$InstallDeps,
    [switch]$RegisterAssociations
)

$ErrorActionPreference = 'Stop'

function Resolve-SourceFile {
    param([string[]]$Candidates)
    foreach ($c in $Candidates) {
        if ($c -and (Test-Path -LiteralPath $c -PathType Leaf)) {
            return (Resolve-Path -LiteralPath $c).Path
        }
    }
    return $null
}

function Backup-And-Copy {
    param(
        [string]$Source,
        [string]$Destination
    )
    $destDir = Split-Path -Parent $Destination
    if (-not (Test-Path -LiteralPath $destDir)) {
        New-Item -ItemType Directory -Path $destDir -Force | Out-Null
    }
    if (Test-Path -LiteralPath $Destination) {
        $srcHash = (Get-FileHash -LiteralPath $Source -Algorithm SHA256).Hash
        $dstHash = (Get-FileHash -LiteralPath $Destination -Algorithm SHA256).Hash
        if ($srcHash -ne $dstHash) {
            $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
            $bak = "$Destination.bak-$stamp"
            Copy-Item -LiteralPath $Destination -Destination $bak -Force
            Write-Host "  [backup] Existing file saved to $bak" -ForegroundColor DarkGray
        }
    }
    Copy-Item -LiteralPath $Source -Destination $Destination -Force
    Write-Host "  [ok] $Destination" -ForegroundColor Green
}

$scriptDir = $PSScriptRoot
if (-not $scriptDir) { $scriptDir = (Get-Location).Path }
$parentDir = Split-Path -Parent $scriptDir
$roots = @($scriptDir, $parentDir) | Select-Object -Unique

$srcLua = $null
if ($LuaPath -and (Test-Path -LiteralPath $LuaPath -PathType Leaf)) {
    $srcLua = (Resolve-Path -LiteralPath $LuaPath).Path
} else {
    $luaCandidates = @()
    foreach ($r in $roots) {
        $luaCandidates += (Join-Path $r 'trimmer.lua')
        $luaCandidates += (Join-Path $r 'portable_config\scripts\trimmer.lua')
        $luaCandidates += (Join-Path $r 'scripts\trimmer.lua')
    }
    $srcLua = Resolve-SourceFile $luaCandidates
}

if (-not $srcLua) {
    Write-Error "Could not find trimmer.lua next to this script. Place setup-trimmer.ps1 in your extracted release folder or repository, or pass -LuaPath <path\to\trimmer.lua>."
}

$confCandidates = @()
$mpvCandidates = @()
$inputCandidates = @()
$batCandidates = @()
foreach ($r in $roots) {
    $confCandidates  += (Join-Path $r 'portable_config\script-opts\trimmer.conf'), (Join-Path $r 'script-opts\trimmer.conf'), (Join-Path $r 'trimmer.conf')
    $mpvCandidates   += (Join-Path $r 'portable_config\mpv.conf'), (Join-Path $r 'mpv.conf')
    $inputCandidates += (Join-Path $r 'portable_config\input.conf'), (Join-Path $r 'input.conf')
    $batCandidates   += (Join-Path $r 'register-portable-mpv.bat'), (Join-Path $r 'portable_config\register-portable-mpv.bat')
}

$srcTrimmerConf = Resolve-SourceFile $confCandidates
$srcMpvConf     = Resolve-SourceFile $mpvCandidates
$srcInputConf   = Resolve-SourceFile $inputCandidates
$srcBat         = Resolve-SourceFile $batCandidates

Write-Host ""
Write-Host "=== mpv Trimmer Windows Setup ===" -ForegroundColor Cyan

if ($Mode -eq 'ask') {
    Write-Host "Select installation type:"
    Write-Host "  [1] Portable (portable_config\ next to mpv.exe, ffmpeg.exe, ffprobe.exe, ffplay.exe)"
    Write-Host "  [2] Normal   (%APPDATA%\mpv\ system user config)"
    $choice = Read-Host "Enter 1 or 2 [default: 1]"
    if ($choice -eq '2') { $Mode = 'normal' } else { $Mode = 'portable' }
}

if ($Mode -eq 'normal') {
    $configRoot = Join-Path $env:APPDATA 'mpv'
    Write-Host "`nInstalling Normal config to: $configRoot" -ForegroundColor Yellow

    Backup-And-Copy $srcLua (Join-Path $configRoot 'scripts\trimmer.lua')
    if ($srcTrimmerConf) { Backup-And-Copy $srcTrimmerConf (Join-Path $configRoot 'script-opts\trimmer.conf') }
    if ($srcMpvConf)     { Backup-And-Copy $srcMpvConf     (Join-Path $configRoot 'mpv.conf') }
    if ($srcInputConf)   { Backup-And-Copy $srcInputConf   (Join-Path $configRoot 'input.conf') }

    $missingTools = @()
    foreach ($bin in @('mpv', 'ffmpeg', 'ffprobe', 'ffplay')) {
        if (-not (Get-Command $bin -ErrorAction SilentlyContinue)) {
            $missingTools += $bin
        }
    }

    if ($missingTools.Count -gt 0) {
        Write-Host "`nMissing from PATH: $($missingTools -join ', ')" -ForegroundColor Yellow
        $shouldInstall = $InstallDeps.IsPresent
        if (-not $shouldInstall) {
            $ans = Read-Host "Install mpv and FFmpeg via WinGet now? (y/N)"
            $shouldInstall = ($ans -match '^[yY]')
        }
        if ($shouldInstall -and (Get-Command 'winget' -ErrorAction SilentlyContinue)) {
            if ($missingTools -contains 'mpv') {
                winget install -e --id shinchiro.mpv --accept-package-agreements --accept-source-agreements
            }
            if (($missingTools -contains 'ffmpeg') -or ($missingTools -contains 'ffprobe') -or ($missingTools -contains 'ffplay')) {
                winget install -e --id Gyan.FFmpeg --accept-package-agreements --accept-source-agreements
            }
        } else {
            Write-Host "Install manually or add mpv/ffmpeg to PATH, then open any video and press 'Ctrl+t'." -ForegroundColor DarkGray
        }
    } else {
        Write-Host "`nAll binaries detected on PATH (mpv, ffmpeg, ffprobe, ffplay)." -ForegroundColor Green
    }
}
else {
    if (-not $PortableDir) {
        $defaultDir = if (Test-Path (Join-Path $parentDir 'mpv.exe')) { $parentDir } elseif (Test-Path (Join-Path $scriptDir 'mpv.exe')) { $scriptDir } else { (Get-Location).Path }
        $entered = Read-Host "Enter portable folder containing mpv.exe [default: $defaultDir]"
        $PortableDir = if ([string]::IsNullOrWhiteSpace($entered)) { $defaultDir } else { $entered.Trim('"') }
    }

    $portableConfig = Join-Path $PortableDir 'portable_config'
    Write-Host "`nInstalling Portable config to: $portableConfig" -ForegroundColor Yellow

    Backup-And-Copy $srcLua (Join-Path $portableConfig 'scripts\trimmer.lua')
    if ($srcTrimmerConf) { Backup-And-Copy $srcTrimmerConf (Join-Path $portableConfig 'script-opts\trimmer.conf') }
    if ($srcMpvConf)     { Backup-And-Copy $srcMpvConf     (Join-Path $portableConfig 'mpv.conf') }
    if ($srcInputConf)   { Backup-And-Copy $srcInputConf   (Join-Path $portableConfig 'input.conf') }
    if ($srcBat)         { Backup-And-Copy $srcBat         (Join-Path $PortableDir 'register-portable-mpv.bat') }

    Write-Host "`nChecking portable binaries in ${PortableDir}:" -ForegroundColor Cyan
    foreach ($exe in @('mpv.exe', 'ffmpeg.exe', 'ffprobe.exe', 'ffplay.exe')) {
        $exePath = Join-Path $PortableDir $exe
        if (Test-Path -LiteralPath $exePath) {
            Write-Host "  [found]   $exe" -ForegroundColor Green
        } else {
            Write-Host "  [missing] $exe (place next to mpv.exe)" -ForegroundColor Yellow
        }
    }

    $batDest = Join-Path $PortableDir 'register-portable-mpv.bat'
    if (Test-Path -LiteralPath $batDest) {
        $doReg = $RegisterAssociations.IsPresent
        if (-not $doReg -and (Test-Path (Join-Path $PortableDir 'mpv.exe'))) {
            $ans = Read-Host "`nRegister portable mpv.exe for Explorer double-click video files? (y/N)"
            $doReg = ($ans -match '^[yY]')
        }
        if ($doReg) {
            Start-Process -FilePath 'cmd.exe' -ArgumentList '/c', "`"$batDest`"" -Wait
        }
    }
}

Write-Host "`nDone! Open any video in mpv and press 'Ctrl+t' to toggle the trimmer ('h' for Help, 'f' for fullscreen)." -ForegroundColor Cyan
