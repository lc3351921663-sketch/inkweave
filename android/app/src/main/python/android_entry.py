# -*- coding: utf-8 -*-
"""Android(Chaquopy) 进程内启动入口。

只做三件事：
1. 把应用私有目录指给 server.py（INKWEAVE_DATA）
2. 把随 APK 打包的 web/ 指给 server.py（INKWEAVE_WEB）
3. 在后台线程起 127.0.0.1 上的 HTTP 服务，并把真实端口返回给 Java
"""

import os
import threading

_LOCK = threading.Lock()
_STARTED = False


def start(data_dir, port=8765):
    global _STARTED
    with _LOCK:
        if _STARTED:
            return port
        data_dir = os.path.abspath(data_dir)
        os.makedirs(data_dir, exist_ok=True)
        os.environ["INKWEAVE_DATA"] = data_dir
        here = os.path.dirname(os.path.abspath(__file__))
        web_dir = os.path.join(here, "web")
        if not os.path.isdir(web_dir):
            raise RuntimeError("界面资源缺失：%s" % web_dir)
        os.environ["INKWEAVE_WEB"] = web_dir

        import server

        actual = server.start_android(port=int(port))
        _STARTED = True
        return int(actual)


def stop():
    global _STARTED
    with _LOCK:
        if not _STARTED:
            return False
        try:
            import server

            server.stop_android()
        finally:
            _STARTED = False
        return True
