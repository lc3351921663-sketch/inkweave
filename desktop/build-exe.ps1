param(
    [switch]$SkipVenv,
    [switch]$Clean
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$venv = Join-Path $root '.build\venv'
$python = Join-Path $venv 'Scripts\python.exe'
$dist = Join-Path $root 'dist'
$work = Join-Path $root '.build\pyinstaller'

if (-not $SkipVenv) {
    if (-not (Test-Path $python)) {
        Write-Host 'creating build venv...'
        python -m venv $venv
    }
    Write-Host 'installing pyinstaller...'
    & $python -m pip install --disable-pip-version-check --quiet --upgrade pip pyinstaller
}

if ($Clean) {
    Remove-Item $dist -Recurse -Force -ErrorAction SilentlyContinue
    Remove-Item $work -Recurse -Force -ErrorAction SilentlyContinue
}

Write-Host 'building InkWeave.exe...'
& $python -m PyInstaller `
    --noconfirm `
    --clean `
    --onefile `
    --windowed `
    --name InkWeave `
    --icon (Join-Path $PSScriptRoot 'inkweave.ico') `
    --version-file (Join-Path $PSScriptRoot 'version_info.txt') `
    --add-data ((Join-Path $root 'web') + ';web') `
    --add-data ((Join-Path $root 'assets') + ';assets') `
    --distpath $dist `
    --workpath $work `
    --specpath (Join-Path $root '.build') `
    (Join-Path $root 'inkweave_app.py')

$exe = Join-Path $dist 'InkWeave.exe'
if (-not (Test-Path $exe)) { throw 'build failed: InkWeave.exe not found' }
$size = [math]::Round((Get-Item $exe).Length / 1MB, 1)
Write-Host "built: $exe ($size MB)"
