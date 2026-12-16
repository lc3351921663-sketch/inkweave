# 桌面版（Windows）

## 安装包（推荐）

从 [GitHub Releases](https://github.com/lc3351921663-sketch/inkweave/releases/latest) 下载最新的 `墨织 InkWeave Setup 1.18.0.exe`：

- 按当前用户安装到 `%LOCALAPPDATA%\Programs\InkWeave`，无需管理员权限；
- 安装 `InkWeave.exe` 与 `uninstall.exe`，写入「设置 → 应用」的卸载项；
- 桌面与开始菜单快捷方式由应用**首次启动**时创建；
- 项目数据在 `%APPDATA%\InkWeave`，卸载保留。

卸载：Windows 设置 → 应用 → 墨织 InkWeave，或运行安装目录下的 `uninstall.exe`。

也可以下载 `InkWeave.exe` 免安装运行。

---

## 源码模式（开发用）

墨织不需要 Electron。源码模式的桌面版由三部分组成：

1. **本地服务**：`server.py`，由 `pythonw` 静默启动；
2. **独立窗口**：系统 Edge 的 `--app` 模式，没有地址栏、标签页和书签栏；
3. **PWA 安装**：在应用内「设置 → 安装为桌面应用」，可获得开始菜单/桌面图标与真正的独立应用窗口。

## 第一次使用

双击 `install-desktop.cmd`，会在**桌面**与**开始菜单**创建「墨织 InkWeave」快捷方式（带自定义图标）。

之后双击快捷方式即可：

- 若本地服务没在跑，用 `pythonw` 在后台启动；
- 等服务就绪后，打开无边框应用窗口；
- 如果服务已在运行，直接复用，不会重复启动。

## 退出

窗口右上角关闭只会关掉窗口，本地服务仍在后台。要彻底停止：

- 打开「设置 → 桌面应用 → 退出墨织」，会停止服务并显示退出页；
- 或任务管理器结束 `pythonw.exe`。

## 卸载快捷方式

```powershell
powershell -ExecutionPolicy Bypass -File .\install-shortcut.ps1 -Uninstall
```

不会删除项目与 `data/db.json`。

## 说明

- 应用窗口使用你已安装的 Edge，不额外下载运行时；任务栏图标沿用 Edge 的应用图标，开始菜单快捷方式使用墨织图标。
- 想获得任务栏里的墨织图标，请在应用内使用「安装为桌面应用」：Edge 会把 PWA 装成独立应用，图标与窗口都归墨织。
- 端口固定 `8765`；被占用时 `server.py` 会自动顺延，但桌面启动器按 8765 探测。若你改了端口，请同步修改 `InkWeave.vbs`。
