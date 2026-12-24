# 墨织 InkWeave · 安卓独立离线版

适用版本：**1.25.0**（与 Windows 版同源，功能一致，数据各自独立）

## 1. 这是什么

一个**完全离线**的安卓应用：界面是墨织的写作台，后端是打包进 APK 的 Python 标准库服务，只监听 `127.0.0.1`。

- 不申请存储权限，不读通讯录、相册、定位；
- 不联网也能写作、导入书籍、检索素材；只有你主动使用 AI 时才会访问你配置的模型接口；
- 项目、章节、书籍、素材全部保存在应用私有目录 `files/data`（卸载即删除，升级保留）；
- **不参与系统云备份**：`allowBackup=false`，稿件与 API Key 不会被系统自动上传云端；
- 支持 **arm64-v8a**（绝大多数平板/手机）与 **x86_64**（模拟器）；Android 7.0 及以上。

## 2. 安装

1. 把 `墨织 InkWeave 1.25.0 Android.apk` 传到平板/手机（数据线、微信文件传输、网盘均可）。
2. 点开 APK，系统提示「未知来源应用」时，允许当前文件管理器/浏览器安装。
3. 安装完成，桌面出现「墨织」图标，点开即用。首次启动约 2–5 秒（解压 Python 运行时）。

> 安装包已用固定证书签名（证书指纹 SHA-256 `0f71e3b1…44f5f32`），可直接覆盖安装后续同签名版本，数据保留。
> 因为不是应用商店分发，部分手机管家会提示「未知开发者」，属于正常现象；介意时可用 `apksigner verify` 核对签名与 SHA-256。

校验：

```
SHA-256  3a8237ae6bdb4fe351f2f12f53bcc84080afff02c36163e5e687137b85ae8e9c
文件大小  19,314,537 字节
```

## 3. 安卓上怎么用

| 场景 | 操作 |
|---|---|
| 边写边翻素材 | 顶栏「素材台」：左写作、右素材，两栏等宽；窄屏自动上下等分 |
| 导入参考书 | 素材台右上「导入书籍」→ 选 `.txt`；自动识别 UTF-8 / GB18030 / GBK / Big5，**不会乱码** |
| 搜原书关键词 | 素材台搜索框输入人名、招式、场景；命中处高亮上下文，可插入正文、存为素材、看全章 |
| 沉浸写作 | 顶栏「沉浸写」：隐藏所有面板，只留正文与右下悬浮条；返回键退出 |
| 沉浸阅读 | 书卡「读第一章」或命中详情「沉浸阅读」：全屏、纸感/夜间、字号调节、按章翻页、记忆进度 |
| 全屏 | 应用默认隐藏状态栏与任务栏，从屏幕边缘轻扫可临时唤出 |
| 退出浮层 | 系统返回键：先关阅读 → 再关沉浸写作 → 再关素材台 → 最后退出应用 |
| 工具箱 | 顶栏「工具」：整库备份/恢复、局域网互传、全局替换、故事线泳道、冲突体检、引用、灵感、朗读、投稿导出、回收站 |
| 朗读 / 听书 | 阅读页顶栏「朗读」= 系统 TTS 逐句念（原生桥 `InkWeaveTts`），逐句高亮；「听书」进入沉浸态；写作页「朗读」是校稿模式 |
| 语音录入 | 写作页「语音」= 系统语音识别（原生桥 `InkWeaveSpeech`），首次使用会请求麦克风权限；边说边出字，一句说完自动落字，可逐句撤销 |
| 手机输入条 | 触屏默认显示：中文标点、上段/下段、撤销/重做；可收起，状态会记住 |

## 4. 数据与备份

- 应用内数据：`/data/data/com.inkweave.app/files/data`（需 root 才能直接访问，普通用户看不到）。
- 单章/全稿导出：顶栏「导出」，通过系统文件选择器保存到「下载」等位置。
- 与 Windows 版**不自动同步**：两边是独立书库。需要搬家时，用「工具 → 备份 / 恢复」导出 `.inkweave`，或两台设备在同一网段用「局域网互传」整库拉取。
- 升级 APK 不会清数据；卸载会删除应用私有数据，卸载前请先导出。

## 5. 已验证（Android 14 平板模拟器，2560×1600）

- 1.25.0（versionCode 12500）构建产物经 `aapt dump badging` 确认 `versionName=1.25.0`、`versionCode=12500`，`native-code` 为 `arm64-v8a`/`x86_64`；权限为 `INTERNET` + `RECORD_AUDIO`；`queries` 内已声明 `android.speech.RecognitionService`、`android.speech.action.RECOGNIZE_SPEECH`、`android.intent.action.TTS_SERVICE`（Android 11+ 可见性要求）；
- 签名证书 SHA-256 `0f71e3b1506e7762af2b8151fb836f4069253efae14ccdca7fc5abfbf44f5f32`，与 1.24.0 同证书，可直接覆盖升级；
- 1.25.0 新增原生桥 `InkWeaveSpeech`（SpeechRecognizer 连续听、partial 回填、静音自动续听）与 `InkWeaveTts`（TextToSpeech 逐句朗读、语速直通、onDone 驱动高亮推进）；Java 编译通过（仅 deprecation 提示）；
- 1.24.0（versionCode 12400）构建产物经 `aapt dump badging` 确认为 `versionName=1.24.0`、`versionCode=12400`，`native-code` 为 `arm64-v8a`/`x86_64`；APK 内 `app.imy` 含 `web/v124.js`、`web/v124.css` 与 `server.pyc`（版本号 1.24.0，含 bookmarks/progress 路由）；
- `aapt dump badging` 确认 `native-code` 为 `arm64-v8a`、`x86_64`；`aapt dump xmltree` 确认 `allowBackup=false`、`fullBackupContent=false`；
- `adb shell bmgr backupnow com.inkweave.app` 返回 **Backup is not allowed**，确认系统云备份不会带走应用数据；
- 主界面三栏、工具箱入口正常；「沉浸写」进入后正文无面板，右下章节/字数/字号/退出工具条在触屏上清晰可见；
- 通过系统文件选择器导入《龙蛇演义》GBK 原文 4,225,780 字节 → 识别 **GB18030**、**515 章 / 2,012,552 字**，2 秒内完成；
- 搜「化劲」→ 200 处（共 203 处），命中上下文、跳章阅读正常；
- 素材台与写作页各 400 px（竖屏 800 px 视口） / 各 522 px（横屏 1280 px 视口），严格等宽；
- 沉浸阅读全文渲染、关键词高亮、翻章、进度记忆正常；
- 沉浸写作隐藏全部面板，返回键退出；
- 横竖屏旋转后 WebView 正确重排，无黑边、无裁切；
- 正式包关闭 WebView 远程调试，调试包才开启。

## 6. 已知限制

- APK 未上架商店，安装时需允许未知来源；
- 不含云同步、账号体系；数据只在本机；
- 安卓端 AI 功能需要自备可访问的模型 API（与 Windows 相同），离线时仍可写作与检索；
- 首次进入全屏时，Android 会弹一次「正在全屏查看」系统提示，点「知道了」即可，之后不再出现。

## 7. 重新构建

```powershell
# 需要 JDK 17、Android SDK 34、Gradle 8.7、Python 3.13
pwsh -File .\android\build-apk.ps1 `
  -BuildPython "<python.exe>"
```

产物：`dist\墨织 InkWeave <版本> Android.apk` + 同名 `.sha256`。

签名证书：`.build\android\keys\inkweave-release.jks`（alias `inkweave`）。
**升级必须复用同一证书**，否则系统会视为不同应用、无法覆盖安装。请备份该文件与密码。
