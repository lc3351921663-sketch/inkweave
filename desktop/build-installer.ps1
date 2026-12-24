param(
    [switch]$SkipExe
)

# 本文件与 installer\Setup.cs 必须保存为 UTF-8 with BOM：
# Windows PowerShell 5.1 读无 BOM 的 .ps1 / csc 读无 BOM 的 .cs 都按系统 ANSI 解码，
# 中文会变成乱码（安装包名会变成「澧ㄧ粐 InkWeave Setup …」）。这里先自检。
if ($PSVersionTable.PSVersion.Major -ge 6) {
    $selfHead = Get-Content $PSCommandPath -AsByteStream -TotalCount 3
} else {
    $selfHead = Get-Content $PSCommandPath -Encoding Byte -TotalCount 3
}
if (-not ($selfHead[0] -eq 0xEF -and $selfHead[1] -eq 0xBB -and $selfHead[2] -eq 0xBF)) {
    throw 'build-installer.ps1 缺少 UTF-8 BOM，中文文件名会乱码；请以 UTF-8 with BOM 重新保存'
}

$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent $PSScriptRoot
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$build = Join-Path $project '.build\installer'
$dist = Join-Path $project 'dist'
$icon = Join-Path $PSScriptRoot 'inkweave.ico'

New-Item -ItemType Directory -Force -Path $build, $dist | Out-Null

$payload = Join-Path $dist 'InkWeave.exe'
if (-not $SkipExe -and -not (Test-Path $payload)) {
    & (Join-Path $PSScriptRoot 'build-exe.ps1')
}
if (-not (Test-Path $payload)) { throw 'missing dist\InkWeave.exe' }

Write-Host 'compiling uninstaller...'
$uninstall = Join-Path $build 'Uninstall.exe'
& $csc /nologo /target:winexe /platform:anycpu /optimize+ /win32icon:$icon /out:$uninstall `
    /r:System.dll /r:System.Windows.Forms.dll /r:System.Drawing.dll `
    (Join-Path $PSScriptRoot 'installer\Uninstall.cs')
if ($LASTEXITCODE -ne 0) { throw 'uninstaller compile failed' }

Write-Host 'compiling setup...'
# 版本号单一来源：desktop\version_info.txt。过去 Setup.cs 里硬编码 1.23.1，
# 导致安装包属性、控制面板 DisplayVersion、安装器副标题全部停在 1.23.1，
# 这里在编译前把版本注入临时副本，避免再次漂移。
$versionFile = Join-Path $PSScriptRoot 'version_info.txt'
$version = ([regex]::Match((Get-Content -LiteralPath $versionFile -Raw -Encoding UTF8),
        "StringStruct\('FileVersion',\s*'([^']+)'\)")).Groups[1].Value
if (-not $version) { throw 'version_info.txt 里找不到 FileVersion' }
$quad = ($version -split '\.')
while ($quad.Count -lt 4) { $quad += '0' }
$quad = ($quad[0..3] -join '.')

$setupSrc = Join-Path $build 'Setup.generated.cs'
$setupText = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'installer\Setup.cs') -Raw -Encoding UTF8
$setupText = $setupText -replace 'AssemblyVersion\("[^"]+"\)', "AssemblyVersion(""$quad"")"
$setupText = $setupText -replace 'AssemblyFileVersion\("[^"]+"\)', "AssemblyFileVersion(""$quad"")"
$setupText = $setupText -replace 'public const string Version = "[^"]+";', "public const string Version = ""$version"";"
[System.IO.File]::WriteAllText($setupSrc, $setupText, (New-Object System.Text.UTF8Encoding($true)))

$setup = Join-Path $dist "墨织 InkWeave Setup $version.exe"
& $csc /nologo /target:winexe /platform:anycpu /optimize+ /win32icon:$icon /out:$setup `
    /r:System.dll /r:System.Core.dll /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:Microsoft.CSharp.dll `
    "/resource:$payload,InkWeave.exe" `
    "/resource:$uninstall,Uninstall.exe" `
    $setupSrc
if ($LASTEXITCODE -ne 0) { throw 'setup compile failed' }

$size = [math]::Round((Get-Item $setup).Length / 1MB, 1)
Write-Host "built installer: $setup ($size MB)  [DisplayVersion $version]"


