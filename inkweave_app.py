#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""墨织 InkWeave · 桌面启动入口（PyInstaller onefile）。

职责：
1. 复用已运行的实例（读 %APPDATA%\\InkWeave\\port.txt + /api/health）；
2. 否则在空闲端口启动内置 HTTP 服务（复用 server.py）；
3. 用系统 Edge 打开无边框应用窗口；
4. 进程常驻，直到「设置 → 退出墨织」调用 /api/shutdown。
"""
import json
import os
import socket
import subprocess
import sys
import threading
import time
import traceback
import urllib.request
import webbrowser
from pathlib import Path

APP_NAME = "InkWeave"
DEFAULT_PORT = 8765


def _error_log_targets():
    """启动期失败时可能的落盘位置：先应用目录，再系统临时目录。"""
    targets = []
    try:
        targets.append(Path(APP_HOME) / "launcher.log")
    except NameError:
        pass
    for base in (os.environ.get("TEMP"), os.environ.get("TMP")):
        if base:
            targets.append(Path(base) / "inkweave-launcher-error.log")
    return targets


def write_error_log(message):
    """把启动失败原因写进第一个可写的位置，返回路径；全写不进去则返回 None。"""
    text = time.strftime("%Y-%m-%d %H:%M:%S ") + message.rstrip() + "\n"
    for path in _error_log_targets():
        try:
            path.parent.mkdir(parents=True, exist_ok=True)
            with open(path, "a", encoding="utf-8") as handle:
                handle.write(text)
            return path
        except OSError:
            continue
    return None


def notify_failure(title, message):
    """窗口化构建没有控制台：唯一能被用户看到的反馈是日志 + 弹窗。"""
    path = write_error_log(title + "\n" + message)
    hint = "\n\n详细信息已写入：\n%s" % path if path else "\n\n（日志也无法写入）"
    if "--no-window" in sys.argv or os.environ.get("INKWEAVE_NO_DIALOG") == "1":
        return
    if os.name != "nt":
        return
    try:
        import ctypes

        ctypes.windll.user32.MessageBoxW(
            None,
            "%s%s" % (message.strip(), hint),
            "墨织 InkWeave · 启动失败",
            0x10 | 0x10000,  # MB_ICONERROR | MB_SETFOREGROUND
        )
    except Exception:
        pass


def _writable(path):
    try:
        path.mkdir(parents=True, exist_ok=True)
        probe = path / ".write-test"
        probe.write_text("ok", encoding="utf-8")
        probe.unlink()
        return True
    except OSError:
        return False


def app_home():
    custom = os.environ.get("INKWEAVE_HOME")
    candidates = []
    if custom:
        candidates.append(Path(custom))
    else:
        roaming = os.environ.get("APPDATA")
        local = os.environ.get("LOCALAPPDATA")
        if roaming:
            candidates.append(Path(roaming) / APP_NAME)
        if local:
            candidates.append(Path(local) / APP_NAME)
        candidates.append(Path.home() / ".inkweave")
    for candidate in candidates:
        if _writable(candidate):
            return candidate
    raise RuntimeError("找不到可写的应用数据目录")


try:
    APP_HOME = app_home()
except Exception as exc:  # 没有任何窗口或控制台可用，只能落盘并弹窗
    notify_failure(
        "无法确定可写的数据目录",
        "墨织需要 %%APPDATA%%\\InkWeave 或 %%LOCALAPPDATA%%\\InkWeave 之一可写。\n"
        "原始错误：%s: %s" % (type(exc).__name__, exc),
    )
    raise SystemExit(1)

LOG_PATH = APP_HOME / "launcher.log"
os.environ.setdefault("INKWEAVE_DATA", str(APP_HOME / "data"))

try:
    import server  # noqa: E402  （必须在设置 INKWEAVE_DATA 之后导入）
except Exception:
    notify_failure("加载内置服务失败", traceback.format_exc())
    raise SystemExit(1)


def log(message):
    try:
        with open(LOG_PATH, "a", encoding="utf-8") as handle:
            handle.write(time.strftime("%Y-%m-%d %H:%M:%S ") + message + "\n")
    except OSError:
        pass


def health(port):
    try:
        with urllib.request.urlopen("http://127.0.0.1:%d/api/health" % port, timeout=0.8) as resp:
            return bool(json.loads(resp.read().decode("utf-8")).get("ok"))
    except Exception:
        return False


def port_free(port):
    """Windows 上 SO_REUSEADDR 会允许抢占已占用的端口，所以用独占绑定来探测。"""
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    if os.name == "nt" and hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
    try:
        sock.bind(("127.0.0.1", port))
        return True
    except OSError:
        return False
    finally:
        sock.close()


def bind_server(preferred):
    """绑定 preferred..preferred+59 里第一个真正空闲的端口。"""
    last_error = None
    for candidate in range(preferred, preferred + 60):
        if not port_free(candidate):
            last_error = OSError("端口 %d 已被占用" % candidate)
            continue
        try:
            httpd = server.ThreadingHTTPServer(("127.0.0.1", candidate), server.Handler)
            httpd.daemon_threads = True
            return candidate, httpd
        except OSError as exc:
            last_error = exc
    raise OSError("端口 %d-%d 全部无法绑定：%s" % (preferred, preferred + 59, last_error))


def find_edge():
    program_files = os.environ.get("ProgramFiles", r"C:\Program Files")
    program_files_x86 = os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)")
    local_app_data = os.environ.get("LOCALAPPDATA", "")
    candidates = [
        Path(program_files_x86) / "Microsoft" / "Edge" / "Application" / "msedge.exe",
        Path(program_files) / "Microsoft" / "Edge" / "Application" / "msedge.exe",
        Path(local_app_data) / "Microsoft" / "Edge" / "Application" / "msedge.exe",
    ]
    for candidate in candidates:
        if candidate.is_file():
            return str(candidate)
    return None


def open_window(url):
    edge = find_edge()
    if not edge:
        webbrowser.open(url)
        return
    profile = APP_HOME / "EdgeProfile"
    args = [
        edge,
        "--app=" + url,
        "--user-data-dir=" + str(profile),
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-features=msEdgeFirstRunExperience",
        "--window-size=1560,1000",
    ]
    try:
        subprocess.Popen(args, close_fds=True)
    except OSError:
        webbrowser.open(url)



def ensure_shortcuts():
    """首次启动时创建桌面/开始菜单快捷方式（失败不影响主流程）。"""
    if os.name != "nt" or not getattr(sys, "frozen", False):
        return
    marker = APP_HOME / "shortcuts.flag"
    if marker.exists():
        return
    exe = sys.executable
    workdir = str(Path(exe).parent)

    def ps_quote(value):
        return "'" + value.replace("'", "''") + "'"

    script_text = (
        "$ErrorActionPreference = 'Stop'\n"
        "$exe = " + ps_quote(exe) + "\n"
        "$dir = " + ps_quote(workdir) + "\n"
        "$ws = New-Object -ComObject WScript.Shell\n"
        "$targets = @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs'))\n"
        "foreach ($p in $targets) {\n"
        "  $lnk = Join-Path $p '墨织 InkWeave.lnk'\n"
        "  $s = $ws.CreateShortcut($lnk)\n"
        "  $s.TargetPath = $exe\n"
        "  $s.WorkingDirectory = $dir\n"
        "  $s.IconLocation = $exe + ',0'\n"
        "  $s.Description = '墨织 InkWeave'\n"
        "  $s.Save()\n"
        "}\n"
    )
    script_path = APP_HOME / "make-shortcuts.ps1"
    try:
        script_path.write_text(script_text, encoding="utf-8-sig")
        result = subprocess.run(
            ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(script_path)],
            timeout=15,
            creationflags=0x08000000,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        if result.returncode == 0:
            marker.write_text("ok", encoding="utf-8")
        else:
            log("shortcut helper exit code %s" % result.returncode)
    except Exception as exc:
        log("shortcut creation skipped: %s" % exc)
    finally:
        try:
            script_path.unlink()
        except OSError:
            pass
def run_server(port, no_window):
    server.load_db()
    port, httpd = bind_server(port)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    log("server started on %d" % port)

    deadline = time.time() + 15
    while time.time() < deadline and not health(port):
        time.sleep(0.2)

    if not health(port):
        raise RuntimeError("内置服务在 15 秒内没有就绪（端口 %d）" % port)

    try:
        (APP_HOME / "port.txt").write_text(str(port), encoding="utf-8")
    except OSError as exc:
        log("port.txt write failed: %s" % exc)
    url = "http://127.0.0.1:%d" % port
    print(url)
    if not no_window:
        ensure_shortcuts()
        open_window(url)

    try:
        while True:
            time.sleep(3600)
    except KeyboardInterrupt:
        pass


def run_main():
    no_window = "--no-window" in sys.argv
    preferred = DEFAULT_PORT
    if "--port" in sys.argv:
        try:
            preferred = int(sys.argv[sys.argv.index("--port") + 1])
        except (ValueError, IndexError):
            pass

    log("launcher start preferred=%d" % preferred)

    saved_port = None
    try:
        saved_port = int((APP_HOME / "port.txt").read_text(encoding="utf-8").strip())
    except (OSError, ValueError):
        pass

    if saved_port and health(saved_port):
        log("reuse saved port %d" % saved_port)
        if not no_window:
            open_window("http://127.0.0.1:%d" % saved_port)
        return

    if health(preferred):
        log("reuse preferred port %d" % preferred)
        if not no_window:
            open_window("http://127.0.0.1:%d" % preferred)
        return

    run_server(preferred, no_window)


def main():
    """兜住所有启动期异常：窗口化构建没有控制台，不兜就是静默退出。"""
    try:
        run_main()
    except SystemExit:
        raise
    except BaseException:
        notify_failure("启动过程中出错", traceback.format_exc())
        raise SystemExit(1)


if __name__ == "__main__":
    main()
