# -*- coding: utf-8 -*-
<#
  墨织 InkWeave · Android 独立离线版一键打包
  产物：dist\墨织 InkWeave <版本> Android.apk（已对齐、已用固定证书签名）

  依赖（只需一次）：
    - JDK 17
    - Android SDK：platform-tools / platforms;android-34 / build-tools;34.0.0
    - Gradle 8.7
    - 构建机 Python 3.13（Chaquopy 构建时使用）

  用法：
    pwsh -NoProfile -ExecutionPolicy Bypass -File .\android\build-apk.ps1
  可选参数：
    -JdkHome   "C:\Program Files\Microsoft\jdk-17.0.21.103-hotspot"
    -SdkHome   "<repo>\.build\android\sdk"
    -GradleExe "<repo>\.build\android\gradle-8.7\bin\gradle.bat"
    -BuildPython "<python.exe>"
#>
param(
    [string]$JdkHome = "C:\Program Files\Microsoft\jdk-17.0.21.103-hotspot",
    [string]$SdkHome = "",
    [string]$GradleExe = "",
    [string]$BuildPython = ""
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
if (-not $SdkHome) { $SdkHome = Join-Path $root '.build\android\sdk' }
if (-not $GradleExe) { $GradleExe = Join-Path $root '.build\android\gradle-8.7\bin\gradle.bat' }

if (-not $BuildPython) {
    $candidates = @(
        (Join-Path $env:LOCALAPPDATA 'Programs\Python\Python313\python.exe'),
        (Join-Path $env:LOCALAPPDATA 'Programs\Python\Python314\python.exe')
    )
    $BuildPython = $candidates | Where-Object { Test-Path $_ } | Select-Object -First 1
    if (-not $BuildPython) { throw '找不到构建机 Python，请用 -BuildPython 指定 python.exe' }
}

foreach ($p in @($JdkHome, $SdkHome, $GradleExe, $BuildPython)) {
    if (-not (Test-Path $p)) { throw "缺少构建依赖：$p" }
}

$version = (Select-String -Path (Join-Path $root 'server.py') -Pattern 'APP_VERSION\s*=\s*"([^"]+)"').Matches[0].Groups[1].Value
if (-not $version) { throw '无法从 server.py 读取 APP_VERSION' }

Write-Host "== 1/5 同步 web 资源 =="
& (Join-Path $PSScriptRoot 'prepare-web.ps1')

Write-Host "== 2/5 Gradle 构建 =="
$env:JAVA_HOME = $JdkHome
$env:ANDROID_HOME = $SdkHome
$env:ANDROID_SDK_ROOT = $SdkHome
# 某些宿主 Python 会把 pyc 缓存指到不可写目录，构建前清掉以免 Chaquopy 失败
Remove-Item Env:PYTHONPYCACHEPREFIX -ErrorAction SilentlyContinue
Remove-Item Env:PYTHONDONTWRITEBYTECODE -ErrorAction SilentlyContinue
# 把 -BuildPython 真正传给 Gradle（项目属性），不再依赖 build.gradle 里写死的路径
$env:ORG_GRADLE_PROJECT_buildPython = $BuildPython
$gradleArgs = @('-p', (Join-Path $PSScriptRoot '.'), 'assembleRelease', '--no-daemon', '--console=plain')
& $GradleExe @gradleArgs
if ($LASTEXITCODE -ne 0) { throw "Gradle 构建失败（exit=$LASTEXITCODE）" }

Write-Host "== 3/5 生成/检查签名证书 =="
$keyDir = Join-Path $root '.build\android\keys'
$ks = Join-Path $keyDir 'inkweave-release.jks'
New-Item -ItemType Directory -Force -Path $keyDir | Out-Null
if (-not (Test-Path $ks)) {
    & (Join-Path $JdkHome 'bin\keytool.exe') -genkeypair -keystore $ks -alias inkweave `
        -keyalg RSA -keysize 2048 -validity 10950 `
        -storepass inkweave2026 -keypass inkweave2026 `
        -dname "CN=InkWeave, OU=InkWeave, O=InkWeave, L=Dongying, ST=Shandong, C=CN" | Out-Null
    Write-Host "已生成新证书：$ks（升级必须复用同一证书，请备份）"
}

Write-Host "== 4/5 对齐 + 签名 =="
$buildTools = Join-Path $SdkHome 'build-tools\34.0.0'
$unsigned = Join-Path $PSScriptRoot 'app\build\outputs\apk\release\app-release-unsigned.apk'
$aligned = Join-Path $root '.build\android\inkweave-aligned.apk'
$outDir = Join-Path $root 'dist'
New-Item -ItemType Directory -Force -Path $outDir | Out-Null
$out = Join-Path $outDir ("墨织 InkWeave {0} Android.apk" -f $version)

& (Join-Path $buildTools 'zipalign.exe') -f -p 4 $unsigned $aligned
if ($LASTEXITCODE -ne 0) { throw 'zipalign 失败' }

& (Join-Path $buildTools 'apksigner.bat') sign --ks $ks --ks-key-alias inkweave `
    --ks-pass pass:inkweave2026 --key-pass pass:inkweave2026 `
    --min-sdk-version 24 --out $out $aligned
if ($LASTEXITCODE -ne 0) { throw 'apksigner 签名失败' }

Write-Host "== 5/5 校验 =="
& (Join-Path $buildTools 'apksigner.bat') verify --print-certs $out
if ($LASTEXITCODE -ne 0) { throw '签名校验失败' }

$item = Get-Item $out
$hash = (Get-FileHash $out -Algorithm SHA256).Hash.ToLower()
$shaFile = Join-Path $outDir '墨织 InkWeave Android.sha256'
"$hash  $($item.Name)" | Set-Content -Path $shaFile -Encoding UTF8
Write-Host ("完成：{0}（{1:N0} 字节）" -f $item.FullName, $item.Length)
Write-Host "SHA-256：$hash"
