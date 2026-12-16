param([switch]$Uninstall)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$vbs = Join-Path $PSScriptRoot 'InkWeave.vbs'
$icon = Join-Path $PSScriptRoot 'inkweave.ico'
$desktop = [Environment]::GetFolderPath('Desktop')
$programs = Join-Path ([Environment]::GetFolderPath('StartMenu')) 'Programs'
$targets = @(
    (Join-Path $desktop '墨织 InkWeave.lnk'),
    (Join-Path $programs '墨织 InkWeave.lnk')
)

if ($Uninstall) {
    foreach ($path in $targets) {
        if (Test-Path $path) { Remove-Item $path -Force; Write-Host "removed: $path" }
    }
    exit 0
}

if (-not (Test-Path $vbs)) { throw "launcher not found: $vbs" }
if (-not (Test-Path $icon)) { throw "icon not found: $icon" }

$shell = New-Object -ComObject WScript.Shell
foreach ($path in $targets) {
    $shortcut = $shell.CreateShortcut($path)
    $shortcut.TargetPath = Join-Path $env:WINDIR 'System32\wscript.exe'
    $shortcut.Arguments = '"' + $vbs + '"'
    $shortcut.WorkingDirectory = $root
    $shortcut.IconLocation = $icon + ',0'
    $shortcut.Description = '墨织 InkWeave · 本地长篇小说创作中枢'
    $shortcut.WindowStyle = 1
    $shortcut.Save()
    Write-Host "created: $path"
}

Write-Host ''
Write-Host '完成：桌面和开始菜单已添加快捷方式。'
Write-Host '双击「墨织 InkWeave」即可用独立窗口打开。'
