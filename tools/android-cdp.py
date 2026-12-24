# -*- coding: utf-8 -*-
"""通过 Chrome DevTools Protocol 操作模拟器里的 WebView（仅调试包可用）。

用法示例：
  python tools/android-cdp.py eval "document.title"
  python tools/android-cdp.py click "#quickRefBtn"
  python tools/android-cdp.py shot out.png
"""

import base64
import json
import sys
import time
import urllib.request

import websocket


def page_ws(port=9222):
    data = json.load(urllib.request.urlopen("http://127.0.0.1:%d/json" % port, timeout=10))
    for item in data:
        if item.get("type") == "page" and "127.0.0.1" in item.get("url", ""):
            return item["webSocketDebuggerUrl"], item
    raise SystemExit("没有找到 WebView 页面")


class CDP:
    def __init__(self, port=9222):
        url, info = page_ws(port)
        self.info = info
        self.ws = websocket.create_connection(url, timeout=30, suppress_origin=True)
        self.seq = 0

    def call(self, method, **params):
        self.seq += 1
        self.ws.send(json.dumps({"id": self.seq, "method": method, "params": params}))
        while True:
            msg = json.loads(self.ws.recv())
            if msg.get("id") == self.seq:
                if "error" in msg:
                    raise RuntimeError(msg["error"])
                return msg.get("result", {})

    def eval(self, expression):
        res = self.call("Runtime.evaluate", expression=expression,
                        returnByValue=True, awaitPromise=True)
        if res.get("exceptionDetails"):
            return {"exception": str(res["exceptionDetails"])}
        return res.get("result", {}).get("value")

    def shot(self, path):
        res = self.call("Page.captureScreenshot", format="png")
        with open(path, "wb") as f:
            f.write(base64.b64decode(res["data"]))
        return path


def main(argv):
    if len(argv) < 2:
        raise SystemExit(__doc__)
    cdp = CDP()
    cmd = argv[1]
    if cmd == "eval":
        print(json.dumps(cdp.eval(argv[2]), ensure_ascii=False, indent=2))
    elif cmd == "click":
        sel = json.dumps(argv[2])
        print(json.dumps(cdp.eval(
            "(function(){var el=document.querySelector(%s);if(!el)return 'missing';"
            "el.click();return 'clicked:'+el.tagName+'#'+el.id;})()" % sel), ensure_ascii=False))
    elif cmd == "shot":
        print(cdp.shot(argv[2]))
    elif cmd == "info":
        print(json.dumps(cdp.info, ensure_ascii=False, indent=2))
    else:
        raise SystemExit(__doc__)


if __name__ == "__main__":
    main(sys.argv)
