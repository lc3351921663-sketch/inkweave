# 下载构建内置素材库所需的原始数据到 .build/data
# 用法：powershell -ExecutionPolicy Bypass -File .\tools\fetch_library_data.ps1
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$dst = Join-Path $root '.build\data'
New-Item -ItemType Directory -Force -Path $dst | Out-Null

$files = @(
    @{ Name = 'tangshi300.json'; Url = 'https://cdn.jsdelivr.net/gh/chinese-poetry/chinese-poetry@master/%E5%85%A8%E5%94%90%E8%AF%97/%E5%94%90%E8%AF%97%E4%B8%89%E7%99%BE%E9%A6%96.json' },
    @{ Name = 'names_ancient.txt'; Url = 'https://cdn.jsdelivr.net/gh/wainshine/Chinese-Names-Corpus@master/Chinese_Names_Corpus/Ancient_Names_Corpus%EF%BC%8825W%EF%BC%89.txt' },
    @{ Name = 'colors.json'; Url = 'https://cdn.jsdelivr.net/gh/ZxBing0066/chinese-colors@master/src/colors.json' },
    @{ Name = 'pca-code.json'; Url = 'https://cdn.jsdelivr.net/gh/modood/Administrative-divisions-of-China@master/dist/pca-code.json' }
)

foreach ($file in $files) {
    $out = Join-Path $dst $file.Name
    Write-Host ("GET " + $file.Name)
    curl.exe -L --fail --max-time 120 -sS -o $out $file.Url
    if (-not (Test-Path $out) -or (Get-Item $out).Length -lt 1000) {
        throw ("下载失败：" + $file.Name)
    }
    Write-Host ("  {0:N0} bytes" -f (Get-Item $out).Length)
}

Write-Host '完成。构造：'
Write-Host '  .build\venv\Scripts\python.exe tools\build_library.py'
Write-Host '（构建诗词繁转简需要 zhconv：pip install zhconv==1.4.1；缺失时保留繁体）'
