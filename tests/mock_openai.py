#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""本地 OpenAI 兼容 Mock，用于长测协议路径。不联网、不产生费用。"""
import argparse
import json
import time
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler


PASSAGE = """雨是子时落下来的。灯楼的檐角还挂着上一场的水，一滴一滴，敲在青石板上，像有人在暗处数着时辰。沈砚没有撑伞，肩头很快湿了一片。他数着步子从巷口走到门前，一共三十七步。
屋里没有点灯，只有供桌上一豆火苗，把名册的影子投在墙上。苏晚灯站在阴影里，手里捏着一页焦黑的纸，指节泛白。
「你终于来了。」她说，声音不高，却压过了雨声。沈砚没有立刻回答。他看见纸的最下面一行，名字是空的。
「这上面的名字，为什么是空的？」他听见自己的声音有些发紧。苏晚灯沉默了很久，久到灯芯爆了一声轻响。
「因为有人把它划掉了。」她说，「划掉的名字，本来不该再亮。」沈砚把纸折好，收进怀里，没有问为什么要帮他。
巷子深处传来更声。三更了。他数着更声，忽然发现今晚的第三下，比往常晚了一息。
就这一息的工夫，灯楼里的灯，灭了一盏。门外，是谁？"""


def make_content(prompt):
    if "只输出 JSON 数组" in prompt or ("JSON" in prompt and "状态" in prompt):
        return json.dumps([
            {"name": "沈砚", "location": "灯楼三层", "condition": "左肩旧伤",
             "knowledge": "名册上的名字被划掉", "goal": "找到父亲的名字"},
            {"name": "苏晚灯", "location": "灯楼三层", "condition": "手腕旧疤",
             "knowledge": "划名的规则", "goal": "阻止沈砚点第七盏"},
        ], ensure_ascii=False)
    if "用 150 字以内概括" in prompt:
        return "本章围绕灯楼名册展开：沈砚在雨夜进入灯楼，见到苏晚灯与一页焦黑名册，得知被划掉的名字不会再亮；章末灯灭一盏，留下门外来客的悬念。"
    if "检查【前情摘要】" in prompt:
        return "人物｜沈砚左肩旧伤在前文未交代来源｜建议补一句旧伤来历\n时间线｜本章三更与上一章二更之间缺少过渡｜建议补一句等待"
    if "设计章纲" in prompt:
        return "第四章 白灯笼｜沈砚夜上灯楼，看见无名灯｜回收：旧疤\n第五章 朱笔｜名册勾名日期对不上｜埋设：酒壶记号\n第六章 无名灯｜第九层灯亮，灯楼戒严｜回收：灯语能力"
    return PASSAGE


def fake_embedding(text):
    vec = [0.0] * 16
    for ch in str(text or ""):
        if "\u4e00" <= ch <= "\u9fff":
            vec[ord(ch) % 16] += 1.0
    norm = sum(x * x for x in vec) ** 0.5 or 1.0
    return [round(x / norm, 6) for x in vec]


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    delay = 0.0

    def log_message(self, *args):
        pass

    def _json(self, obj, status=200):
        data = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.path.endswith("/models"):
            return self._json({"data": [{"id": "mock-writer"}]})
        return self._json({"error": "not found"}, 404)

    def do_POST(self):
        if self.path.endswith("/embeddings"):
            length = int(self.headers.get("Content-Length") or 0)
            try:
                body = json.loads(self.rfile.read(length).decode("utf-8", "ignore"))
            except Exception:
                return self._json({"error": "bad json"}, 400)
            inputs = body.get("input") or []
            if isinstance(inputs, str):
                inputs = [inputs]
            return self._json({
                "object": "list",
                "model": body.get("model") or "mock-embed",
                "data": [
                    {"object": "embedding", "index": i, "embedding": fake_embedding(text)}
                    for i, text in enumerate(inputs)
                ],
            })
        if not self.path.endswith("/chat/completions"):
            return self._json({"error": "not found"}, 404)
        length = int(self.headers.get("Content-Length") or 0)
        try:
            body = json.loads(self.rfile.read(length).decode("utf-8", "ignore"))
        except Exception:
            return self._json({"error": "bad json"}, 400)
        messages = body.get("messages") or []
        prompt = "\n".join(str(m.get("content") or "") for m in messages)
        content = make_content(prompt)
        if not body.get("stream"):
            if self.delay:
                time.sleep(self.delay)
            return self._json({
                "id": "chatcmpl-mock",
                "object": "chat.completion",
                "model": "mock-writer",
                "choices": [{"index": 0, "message": {"role": "assistant", "content": content}, "finish_reason": "stop"}],
                "usage": {"prompt_tokens": len(prompt), "completion_tokens": len(content), "total_tokens": len(prompt) + len(content)},
            })

        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Connection", "close")
        self.end_headers()
        try:
            for i in range(0, len(content), 12):
                chunk = content[i:i + 12]
                payload = {"id": "chatcmpl-mock", "object": "chat.completion.chunk", "model": "mock-writer",
                           "choices": [{"index": 0, "delta": {"content": chunk}, "finish_reason": None}]}
                self.wfile.write(("data: " + json.dumps(payload, ensure_ascii=False) + "\n\n").encode("utf-8"))
                self.wfile.flush()
                time.sleep(0.002)
            self.wfile.write(b"data: [DONE]\n\n")
            self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError):
            pass


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=9911)
    parser.add_argument("--delay", type=float, default=0.0)
    args = parser.parse_args()
    Handler.delay = args.delay
    server = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    print("mock openai on %d delay=%s" % (args.port, args.delay), flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
