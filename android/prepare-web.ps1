# -*- coding: utf-8 -*-
<#
  把桌面端的 server.py 与 web/ 同步到 Android 工程的 python 资源目录。
  Chaquopy 会把 src/main/python 下的 .py 与数据文件一起打进 APK。
  用法：pwsh -NoProfile -ExecutionPolicy Bypass -File .\android\prepare-web.ps1
#>
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$src = Join-Path $root 'web'
$py = Join-Path $PSScriptRoot 'app\src\main\python'
$dest = Join-Path $py 'web'

if (-not (Test-Path $src)) { throw "找不到 web 目录：$src" }

if (Test-Path $dest) { Remove-Item $dest -Recurse -Force }
New-Item -ItemType Directory -Force -Path $dest | Out-Null
Copy-Item (Join-Path $src '*') $dest -Recurse -Force
Copy-Item (Join-Path $root 'server.py') (Join-Path $py 'server.py') -Force

# server.py 依赖 BASE_DIR/assets/library.json（内置素材库）
$assetsSrc = Join-Path $root 'assets'
$assetsDst = Join-Path $py 'assets'
if (Test-Path $assetsSrc) {
    if (Test-Path $assetsDst) { Remove-Item $assetsDst -Recurse -Force }
    Copy-Item $assetsSrc $assetsDst -Recurse -Force
}

$files = Get-ChildItem $py -Recurse -File
$bytes = ($files | Measure-Object Length -Sum).Sum
Write-Host ("已同步 {0} 个文件，{1:N1} MB -> {2}" -f $files.Count, ($bytes / 1MB), $py)
