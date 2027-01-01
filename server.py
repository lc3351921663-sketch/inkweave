#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
墨织 InkWeave · 本地长篇小说创作中枢
零依赖后端：Python 标准库即可运行。
- REST API（项目 / 章节 / 人物 / 世界观 / 大纲 / 伏笔）
- OpenAI 兼容 Chat Completions 流式代理（SSE）
- 上下文编排：常驻设定 + 关键词触发设定 + 人物卡 + 章节摘要 + 正文尾部，按字符预算分配
- 未配置 API Key 时自动进入演示模式，仍可完整体验写作流程
"""

import json
import os
import re
import sys
import time
import uuid
import base64
import gzip
import io
import math
import random
import socket
import subprocess
import tempfile
import sqlite3
import threading
import webbrowser
import zipfile
import hashlib
import hmac
import xml.etree.ElementTree as ET
from xml.sax.saxutils import escape as xml_escape
import urllib.request
import urllib.error
from collections import Counter
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from urllib.parse import urlparse, parse_qs, unquote, quote

# 每个请求线程记录自己正在服务的项目，供底层模型调用落用量账本（不跨线程串项目）
USAGE_CTX = threading.local()

def _resource_dir():
    """PyInstaller onefile 会把资源解压到 sys._MEIPASS；源码运行时用脚本目录。"""
    if getattr(sys, "frozen", False) and hasattr(sys, "_MEIPASS"):
        return sys._MEIPASS
    return os.path.dirname(os.path.abspath(__file__))


def _data_dir():
    custom = os.environ.get("INKWEAVE_DATA")
    if custom:
        return custom
    if getattr(sys, "frozen", False):
        base = os.environ.get("APPDATA") or os.path.expanduser("~")
        return os.path.join(base, "InkWeave", "data")
    return os.path.join(BASE_DIR, "data")


BASE_DIR = _resource_dir()
WEB_DIR = os.environ.get("INKWEAVE_WEB") or os.path.join(BASE_DIR, "web")
DATA_DIR = _data_dir()
DB_PATH = os.path.join(DATA_DIR, "db.json")
BOOK_DIR = os.path.join(DATA_DIR, "books")

APP_VERSION = "1.30.0"
COLLECTIONS = ("chapters", "characters", "lore", "outline", "foreshadows", "versions", "volumes", "materials", "prompts", "skills", "timeline", "citations", "inbox")
VERSION_LIMIT = 20
BRANCH_LIMIT = 30
SNAPSHOT_DIR = os.path.join(DATA_DIR, "snapshots")
TRASH_DAYS = 30
SNAPSHOT_KEEP = 10
LAN_CODE_PATH = os.path.join(DATA_DIR, "lan_code.txt")
LAN_STATE = {"server": None, "thread": None, "port": 0, "expires": 0, "timer": None, "fails": {}, "code": ""}
LAN_LOCK = threading.Lock()
LAN_TTL = 600
LAN_MAX_FAILS = 5
LAN_LOCKOUT = 60
DEFAULT_CONFIG = {
    "baseUrl": "https://api.deepseek.com/v1",
    "apiKey": "",
    "model": "deepseek-chat",
    "temperature": 0.85,
    "maxTokens": 2048,
    "contextChars": 16000,
    "targetChars": 1200,
    "semanticSearch": False,
    "semanticTopK": 3,
    "embeddingUrl": "",
    "embeddingModel": "",
    "embeddingApiKey": "",
    "hybridSearch": False,
    "priceIn": 0.0,
    "priceOut": 0.0,
}

BUILTIN_PROMPTS = [
    {
        "id": "builtin-continue-clean", "title": "续写 · 去 AI 腔", "category": "续写", "mode": "continue",
        "description": "直接承接动作/对话，避免总结腔、排比和替读者下结论。",
        "content": "承接【当前正文】最后一句，续写约 {{target}} 字。用具体动作、声音和反应推进；不要解释情绪，不要用总结句收尾，不要重复已有信息。结尾留下一个具体问题或未完成的动作。作者补充：{{instruction}}",
    },
    {
        "id": "builtin-continue-hook", "title": "续写 · 章末钩子", "category": "续写", "mode": "continue",
        "description": "先把本章推向一个具体悬念，不要用空泛预告。",
        "content": "承接【当前正文】续写约 {{target}} 字，把本章推向一个具体的新问题：可以是反常细节、人物反常反应或未完成的动作。不要写“故事才刚刚开始”这类预告句，不要总结。作者补充：{{instruction}}",
    },
    {
        "id": "builtin-chapter-scene", "title": "按纲成章 · 场景推进", "category": "成章", "mode": "chapter",
        "description": "按章纲写完整一章，用场景而非梗概推进。",
        "content": "依据【本章章纲】写完整一章，约 {{target}} 字。拆成 2-4 个具体场景，每个场景包含一个人物目标、一次阻力或转折和可感知的动作；章末落在问题上。不要写成梗概，不要另起标题。作者补充：{{instruction}}",
    },
    {
        "id": "builtin-polish-subtext", "title": "润色 · 去解释腔", "category": "润色", "mode": "polish",
        "description": "删掉替读者解释情绪与动机的句子，换成可观察的动作。",
        "content": "润色【需要处理的文字】：删去解释情绪、动机和结论的句子，用一个动作、停顿或对话替代；保留原意、人物口吻、信息量和事实，不要增加新设定。只输出润色后的文字。作者补充：{{instruction}}",
    },
    {
        "id": "builtin-polish-dialogue", "title": "润色 · 对话交锋", "category": "润色", "mode": "polish",
        "description": "让对话有潜台词和来回，不做问答式信息传递。",
        "content": "润色【需要处理的文字】中的对话：让每一句回应对方的潜台词或抢走主动权；保留原有事实、人物关系和说话习惯；必要时补极短的动作/停顿。只输出正文。作者补充：{{instruction}}",
    },
    {
        "id": "builtin-expand-sense", "title": "扩写 · 感官细节", "category": "扩写", "mode": "expand",
        "description": "补足一个可被看见/听见/闻到的现场，不添加事实设定。",
        "content": "扩写【需要处理的文字】约 2 倍：优先补一个具体感官细节、一个动作和一个人物反应；不新增事实性设定，不改变情节走向，不用形容词堆砌。只输出扩写后的文字。作者补充：{{instruction}}",
    },
    {
        "id": "builtin-outline-conflict", "title": "章纲 · 冲突升级", "category": "大纲", "mode": "outline",
        "description": "每章都必须有人物目标受阻或代价升级。",
        "content": "为接下来 5-8 章设计章纲，每章一行：标题｜谁想要什么｜什么阻力/代价｜章末问题。冲突要逐步升级，不要原地打转。作者补充：{{instruction}}",
    },
    {
        "id": "builtin-character-contradiction", "title": "人物 · 出场即矛盾", "category": "人物", "mode": "character",
        "description": "用目标、秘密与一个具体矛盾点立住角色。",
        "content": "设计一个有欲望、有缺陷、有秘密的配角：姓名、身份、外貌、说话方式、目标、秘密、与主角的关系、一个让人记住的矛盾点、可回收伏笔。避免用形容词堆砌。作者补充：{{instruction}}",
    },
    {
        "id": "builtin-foreshadow-plant", "title": "伏笔 · 埋设与误导", "category": "伏笔", "mode": "foreshadow",
        "description": "让伏笔第一次出现时像闲笔，并设计一个可误读的方向。",
        "content": "基于已有章节与未回收伏笔，提出 3 个可立刻埋设的新伏笔：埋设方式（像一个日常细节）、预期回收点、可能的误导方向。不要用旁白提示读者“这很重要”。作者补充：{{instruction}}",
    },
    {
        "id": "builtin-consistency-evidence", "title": "一致性 · 带证据审稿", "category": "审稿", "mode": "consistency",
        "description": "每条问题都给出原文依据和最小修法，避免空泛评价。",
        "content": "检查【前情摘要】与【当前正文】的一致性，逐条列出问题，格式为“类别｜问题｜原文依据｜最小修法”。类别限定为人物、时间线、设定、伏笔。没有证据的不要硬凑；只报告，不改正文。作者补充：{{instruction}}",
    },
    {
        "id": "builtin-summary-facts", "title": "摘要 · 事实清单", "category": "摘要", "mode": "summary",
        "description": "摘要只记录事件、状态变化与新伏笔，不抒情。",
        "content": "用 150 字以内概括【当前正文】：必须包含关键事件、人物状态变化、新出现或回收的伏笔；写成可核对的事实清单，不要评价，不要抒情。只输出摘要正文。作者补充：{{instruction}}",
    },
    {
        "id": "builtin-title-platform", "title": "标题 · 平台风格", "category": "起名", "mode": "title",
        "description": "给 8 个平台向标题，突出冲突、身份反差或悬念。",
        "content": "为本章拟 8 个标题：3 个直给冲突、3 个身份/反差、2 个悬念；每个不超过 14 个字，不剧透章末，不要用书名号。只输出标题列表。作者补充：{{instruction}}",
    },
]

BUILTIN_SKILLS = [
    {
        "id": "builtin-polish-pass", "title": "章节精修三连", "category": "精修",
        "description": "去解释腔 → 一致性审稿 → 对话交锋；每步带本地检查，作者确认后再用最终稿。",
        "steps": [
            {"label": "去解释腔", "mode": "polish", "templateId": "builtin-polish-subtext",
             "instruction": "处理当前章节，重点删去解释情绪与动机的句子。上一轮结果供参考：{{prev}}",
             "targetChars": 1200, "check": "deslop", "maxScore": 55, "strict": False},
            {"label": "一致性审稿", "mode": "consistency", "templateId": "builtin-consistency-evidence",
             "instruction": "检查当前章节与前情、事实账本的一致性，列出带依据的问题。上一轮修改：{{prev}}",
             "targetChars": 1200, "check": "audit", "minScore": 55, "strict": False},
            {"label": "对话交锋", "mode": "polish", "templateId": "builtin-polish-dialogue",
             "instruction": "在保留审稿结论的前提下强化对话交锋。上一轮审稿：{{prev}}",
             "targetChars": 1200, "check": "audit", "minScore": 55, "strict": False},
        ],
    },
    {
        "id": "builtin-opening-pass", "title": "黄金三章打磨", "category": "开篇",
        "description": "章纲升级 → 按纲成章 → 一致性审稿 → 去解释腔；适合新书前 3 章。",
        "steps": [
            {"label": "章纲升级", "mode": "outline", "templateId": "builtin-outline-conflict",
             "instruction": "围绕前三章设计或升级章纲，明确每章目标、阻力、代价与章末问题。上一轮：{{prev}}",
             "targetChars": 900, "check": "audit", "minScore": 50, "strict": False},
            {"label": "按纲成章", "mode": "chapter", "templateId": "builtin-chapter-scene",
             "instruction": "按上一轮章纲写第一章正文。上一轮：{{prev}}",
             "targetChars": 1500, "check": "audit", "minScore": 55, "strict": False},
            {"label": "一致性审稿", "mode": "consistency", "templateId": "builtin-consistency-evidence",
             "instruction": "检查上一轮正文与账本/设定的一致性。上一轮：{{prev}}",
             "targetChars": 1200, "check": "audit", "minScore": 55, "strict": False},
            {"label": "去解释腔", "mode": "polish", "templateId": "builtin-polish-subtext",
             "instruction": "润色上一轮正文，删解释腔，保留事实。上一轮：{{prev}}",
             "targetChars": 1500, "check": "deslop", "maxScore": 50, "strict": False},
        ],
    },
    {
        "id": "builtin-plan-pass", "title": "开书策划四步", "category": "策划",
        "description": "章纲 → 人物 → 伏笔 → 检查；不改正文，只产出可用的策划文本。",
        "steps": [
            {"label": "章纲", "mode": "outline", "templateId": "builtin-outline-conflict",
             "instruction": "为本书前五章设计章纲，冲突逐步升级。上一轮：{{prev}}",
             "targetChars": 900, "check": "audit", "minScore": 50, "strict": False},
            {"label": "人物", "mode": "character", "templateId": "builtin-character-contradiction",
             "instruction": "根据上一轮章纲设计一个有矛盾点的主角或对手。上一轮：{{prev}}",
             "targetChars": 700, "check": "audit", "minScore": 50, "strict": False},
            {"label": "伏笔", "mode": "foreshadow", "templateId": "builtin-foreshadow-plant",
             "instruction": "根据前两轮大纲与人物，提出 3 个可埋设伏笔。上一轮：{{prev}}",
             "targetChars": 600, "check": "audit", "minScore": 50, "strict": False},
            {"label": "一致性检查", "mode": "consistency", "templateId": "builtin-consistency-evidence",
             "instruction": "对照已有设定检查前三步策划是否矛盾。上一轮：{{prev}}",
             "targetChars": 800, "check": "audit", "minScore": 50, "strict": False},
        ],
    },
    {
        "id": "builtin-agent-collab", "title": "多 Agent 协作（可选）", "category": "协作",
        "description": "策划 Agent → 写手 Agent → 审稿 Agent → 修订 Agent，顺序交接；用 {{prev}} 传递上一角色产物。",
        "steps": [
            {"label": "策划 Agent", "agent": "策划", "mode": "outline", "templateId": "builtin-outline-conflict",
             "instruction": "为接下来五章设计章纲，标出每章目标、阻力、代价与章末问题。上一轮：{{prev}}",
             "targetChars": 900, "check": "audit", "minScore": 50, "strict": False},
            {"label": "写手 Agent", "agent": "写手", "mode": "chapter", "templateId": "builtin-chapter-scene",
             "instruction": "按上一轮章纲写第一章正文，用场景推进。上一轮：{{prev}}",
             "targetChars": 1500, "check": "audit", "minScore": 55, "strict": False},
            {"label": "审稿 Agent", "agent": "审稿", "mode": "consistency", "templateId": "builtin-consistency-evidence",
             "instruction": "检查上一轮正文与设定/账本的一致性，列出带依据的问题。上一轮：{{prev}}",
             "targetChars": 1100, "check": "audit", "minScore": 55, "strict": False},
            {"label": "修订 Agent", "agent": "修订", "mode": "polish", "templateId": "builtin-polish-subtext",
             "instruction": "按上一轮审稿意见修订正文，去掉解释腔，保留事实。上一轮审稿：{{prev}}",
             "targetChars": 1500, "check": "deslop", "maxScore": 55, "strict": False},
        ],
    },
]

ROUTE_DEFAULTS = {
    "draft": {"label": "正文创作"},
    "plan": {"label": "章纲策划"},
    "check": {"label": "摘要检查"},
    "state": {"label": "状态结算"},
}

TASK_MODES = {
    "draft": {"continue", "chapter", "polish", "rewrite", "expand"},
    "plan": {"outline", "character", "foreshadow", "title"},
    "check": {"summary", "volume", "consistency"},
    "state": {"state"},
}


def task_for_mode(mode):
    for task, modes in TASK_MODES.items():
        if mode in modes:
            return task
    return "draft"


def effective_route(task):
    saved = (DB.get("config", {}).get("routes") or {}).get(task) or {}
    temperature = saved.get("temperature")
    if temperature is None or temperature == "":
        temperature = None
    else:
        try:
            temperature = float(temperature)
        except (TypeError, ValueError):
            temperature = None
    return {
        "model": (saved.get("model") or "").strip(),
        "temperature": temperature,
    }


def effective_routes():
    return {task: effective_route(task) for task in ROUTE_DEFAULTS}

DB_LOCK = threading.Lock()
DB = {}
LIBRARY = {"version": 0, "sources": [], "items": []}
EMBEDDING_CACHE = {}


def load_library():
    """加载内置写作资料库（只读，随安装包分发）。"""
    global LIBRARY
    path = os.path.join(BASE_DIR, "assets", "library.json")
    try:
        with open(path, "r", encoding="utf-8") as handle:
            data = json.load(handle)
        if isinstance(data.get("items"), list):
            LIBRARY = data
            print("[library] %d items" % len(data["items"]))
    except Exception as exc:
        print("[warn] 资料库读取失败：%s" % exc)


BOOK_CACHE = {}
# 书籍阅读时单章字数上限：超过就按段落边界再切开，避免一次渲染几十万字卡住页面。
BOOK_CHAPTER_MAX_CHARS = 60000


def safe_book_id(book_id):
    """书籍 ID 只允许字母数字下划线和短横线，避免备份包里的 ../ 逃出数据目录。"""
    return re.sub(r"[^\w\-]+", "", str(book_id or ""))[:80]


COVER_DIR = os.path.join(DATA_DIR, "covers")
REPLACE_BACKUP_DIR = os.path.join(DATA_DIR, "replace-backups")


def remove_cover_file(book_id):
    if not os.path.isdir(COVER_DIR):
        return
    prefix = safe_book_id(book_id) + "."
    for name in os.listdir(COVER_DIR):
        if name.startswith(prefix):
            try:
                os.remove(os.path.join(COVER_DIR, name))
            except OSError:
                pass


def save_cover_image(book_id, data_url):
    """封面以文件形式存到数据目录，避免把 base64 大图塞进 db.json。"""
    m = re.match(r"^data:image/(png|jpeg|jpg|webp);base64,(.+)$", data_url, re.S)
    if not m:
        raise ValueError("封面只支持 PNG / JPG / WebP 图片")
    try:
        raw = base64.b64decode(m.group(2))
    except Exception:
        raise ValueError("封面图片数据无法解析")
    if len(raw) > 4 * 1024 * 1024:
        raise ValueError("封面图片超过 4MB，请换一张小一点的")
    if len(raw) < 32:
        raise ValueError("封面图片内容不完整")
    os.makedirs(COVER_DIR, exist_ok=True)
    remove_cover_file(book_id)
    ext = "jpg" if m.group(1) in ("jpeg", "jpg") else m.group(1)
    filename = "%s.%s" % (safe_book_id(book_id), ext)
    with open(os.path.join(COVER_DIR, filename), "wb") as handle:
        handle.write(raw)
    return filename


def book_file(book_id):
    return os.path.join(BOOK_DIR, "%s.txt" % safe_book_id(book_id))


def book_meta(book_id):
    return next((b for b in DB.get("books", []) if b.get("id") == book_id), None)


def parse_book_identity(filename, fallback_title=""):
    """从「《书名》（精校版）作者：某某.txt」里拆出书名与作者。"""
    raw = (filename or "").replace("\\", "/").split("/")[-1]
    stem = re.sub(r"\.(txt|md)$", "", raw, flags=re.I).strip()
    title = fallback_title.strip()
    author = ""
    m = re.search(r"[《<]([^》>]+)[》>]", stem)
    if m:
        title = title or m.group(1).strip()
    m = re.search(r"作者\s*[:：]\s*([^（(【\[]+)", stem)
    if m:
        author = re.sub(r"[\s._-]+$", "", m.group(1)).strip()
    if not title:
        title = re.sub(r"[（(].*?[）)]", "", stem)
        title = re.sub(r"作者\s*[:：].*$", "", title).strip() or stem or "未命名书籍"
    return title[:120], author[:60]


def read_book_text(book_id):
    """读取书籍正文；按 mtime 缓存，避免每次搜索都读盘。"""
    meta = book_meta(book_id)
    if not meta:
        raise ValueError("书籍不存在")
    path = book_file(book_id)
    if not os.path.exists(path):
        raise ValueError("书籍文件已丢失，请重新导入")
    mtime = os.path.getmtime(path)
    cached = BOOK_CACHE.get(book_id)
    if cached and cached.get("mtime") == mtime:
        return cached
    with open(path, "r", encoding="utf-8") as handle:
        text = handle.read()
    BOOK_CACHE[book_id] = {"mtime": mtime, "text": text, "chapters": None}
    return BOOK_CACHE[book_id]


def split_oversize_reading_chapters(pairs, max_chars=BOOK_CHAPTER_MAX_CHARS):
    """只用于书籍阅读/搜索：把识别不出来章节、或本身就超长的章按段落边界再切开。

    不改变磁盘上的书籍原文，也不影响「导入旧稿到项目」的章节结构；
    目的是避免单章几十万字让阅读器一次渲染卡死，同时让搜索能定位到更细的片段。
    """
    out = []
    for title, body in pairs:
        if len(body) <= max_chars:
            out.append((title, body))
            continue
        # 优先在空行处断开，退而求其次在单换行处断开，最后硬切。
        parts = []
        remaining = body
        while len(remaining) > max_chars:
            window = remaining[:max_chars]
            cut = window.rfind("\n\n")
            if cut < max_chars * 0.5:
                cut = window.rfind("\n")
            if cut < max_chars * 0.5:
                cut = max_chars
            parts.append(remaining[:cut].strip())
            remaining = remaining[cut:].strip()
        if remaining:
            parts.append(remaining)
        total = len(parts)
        for i, part in enumerate(parts):
            if not part:
                continue
            name = title if total == 1 else "%s（%d/%d）" % (title, i + 1, total)
            out.append((name[:80], part))
    return out


def book_chapters(book_id):
    """按章节标题切分并记录每章在全文中的起点，供搜索定位。"""
    cached = read_book_text(book_id)
    if cached.get("chapters") is not None:
        return apply_chapter_title_overrides(book_id, cached["chapters"])
    text = cached["text"]
    chapters = []
    cursor = 0
    for title, body in split_oversize_reading_chapters(split_manuscript(text)):
        start = text.find(body, cursor)
        if start < 0:
            start = text.find(body)
        if start < 0:
            start = cursor
        chapters.append({
            "index": len(chapters),
            "title": title,
            "body": body,
            "start": start,
            "chars": len(body),
            "words": count_words(body),
            "low": None,  # 搜索时惰性缓存的小写副本，避免每次检索都重新 lower 整本书
        })
        cursor = start + len(body)
    cached["chapters"] = chapters
    apply_chapter_title_overrides(book_id, chapters)
    return chapters


def apply_chapter_title_overrides(book_id, chapters):
    """书库里手动改过的章节名优先于按正文切分出的标题。"""
    try:
        meta = book_meta(book_id) or {}
    except Exception:
        return chapters
    overrides = meta.get("chapterTitles") if isinstance(meta.get("chapterTitles"), dict) else None
    if not overrides:
        return chapters
    for ch in chapters:
        custom = overrides.get(str(ch.get("index")))
        if custom:
            ch["title"] = str(custom)[:120]
            ch["customTitle"] = True
    return chapters


# ---------- 书库全文索引（SQLite FTS5 trigram） ----------
# trigram 对 >=3 字符的 LIKE 走索引，更短的词退化为表内扫描；
# 命中处数在 SQL 里按 lower/replace 精确计算，不再只是「已扫描部分」的计数。
INDEX_DB_PATH = os.path.join(DATA_DIR, "book-index.db")
INDEX_STATE = {"building": False, "done": 0, "total": 0, "error": "", "available": False}
INDEX_WRITE_LOCK = threading.Lock()


def index_connect():
    conn = sqlite3.connect(INDEX_DB_PATH, timeout=60)
    conn.execute(
        "CREATE VIRTUAL TABLE IF NOT EXISTS book_fts USING fts5("
        "book_id UNINDEXED, chapter_index UNINDEXED, title, body, tokenize='trigram')")
    conn.execute("CREATE TABLE IF NOT EXISTS index_meta(key TEXT PRIMARY KEY, value TEXT)")
    return conn


def index_signature(meta):
    return "%s|%s|%s|%s" % (
        meta.get("updatedAt"), meta.get("chapters"), meta.get("words"), meta.get("title"))


def reindex_book(book_id, conn=None):
    """重建单本书的索引；导入、续传、重分章、改名后调用，保持索引与书库一致。"""
    with INDEX_WRITE_LOCK:
        own = conn is None
        if own:
            conn = index_connect()
        try:
            meta = book_meta(book_id)
            conn.execute("DELETE FROM book_fts WHERE book_id=?", (book_id,))
            if meta:
                try:
                    chapters = book_chapters(book_id)
                except ValueError:
                    chapters = []
                conn.executemany(
                    "INSERT INTO book_fts(book_id,chapter_index,title,body) VALUES(?,?,?,?)",
                    [(book_id, c["index"], c["title"], c["body"]) for c in chapters])
                conn.execute("INSERT OR REPLACE INTO index_meta(key,value) VALUES(?,?)",
                             ("sig:" + book_id, index_signature(meta)))
            else:
                conn.execute("DELETE FROM index_meta WHERE key=?", ("sig:" + book_id,))
            conn.commit()
        finally:
            if own:
                conn.close()


def ensure_book_index(force=False):
    """后台建/补索引，不阻塞启动与阅读；重复调用不会并发建两遍。"""
    if INDEX_STATE["building"]:
        return

    def worker():
        conn = None
        try:
            conn = index_connect()
            INDEX_STATE["available"] = True
            books = list(DB.get("books", []))
            INDEX_STATE["total"] = len(books)
            INDEX_STATE["done"] = 0
            for meta in books:
                key = "sig:" + meta["id"]
                row = conn.execute("SELECT value FROM index_meta WHERE key=?", (key,)).fetchone()
                if force or not row or row[0] != index_signature(meta):
                    try:
                        reindex_book(meta["id"], conn)
                    except Exception as exc:  # 单本失败不影响其他书
                        INDEX_STATE["error"] = str(exc)[:200]
                INDEX_STATE["done"] += 1
            ids = {b["id"] for b in books}
            for (bid,) in conn.execute("SELECT DISTINCT book_id FROM book_fts").fetchall():
                if bid not in ids:
                    conn.execute("DELETE FROM book_fts WHERE book_id=?", (bid,))
                    conn.execute("DELETE FROM index_meta WHERE key=?", ("sig:" + bid,))
            conn.commit()
        except Exception as exc:
            INDEX_STATE["error"] = str(exc)[:200]
            INDEX_STATE["available"] = False
        finally:
            if conn is not None:
                conn.close()
            INDEX_STATE["building"] = False

    INDEX_STATE["building"] = True
    INDEX_STATE["error"] = ""
    threading.Thread(target=worker, daemon=True).start()


def index_status():
    return {
        "available": INDEX_STATE["available"],
        "building": INDEX_STATE["building"],
        "done": INDEX_STATE["done"],
        "total": INDEX_STATE["total"],
        "error": INDEX_STATE["error"],
        "indexedBooks": len(DB.get("books", [])) if INDEX_STATE["available"] else 0,
        "sizeBytes": os.path.getsize(INDEX_DB_PATH) if os.path.exists(INDEX_DB_PATH) else 0,
    }


def _like_pattern(keyword):
    escaped = keyword.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return "%" + escaped + "%"


def fts_search_books(keyword, books, limit=200):
    """走索引检索；只对「索引已是最新」的书使用，其余书由调用方回退扫描。"""
    fresh = {}
    conn = sqlite3.connect(INDEX_DB_PATH, timeout=60)
    try:
        for meta in books:
            row = conn.execute("SELECT value FROM index_meta WHERE key=?",
                               ("sig:" + meta["id"],)).fetchone()
            if row and row[0] == index_signature(meta):
                fresh[meta["id"]] = meta
        if not fresh:
            return {"hits": [], "total": 0, "books": {}, "used": []}
        marks = ",".join("?" * len(fresh))
        ids = list(fresh)
        like = _like_pattern(keyword)
        where = "body LIKE ? ESCAPE '\\' AND book_id IN (%s)" % marks
        count_expr = "(length(lower(body)) - length(replace(lower(body), lower(?), ''))) / ?"
        # 命中处数、每本计数都在 SQL 里聚合，Python 只取需要展示片段的章节
        summary = conn.execute(
            "SELECT book_id, sum(%s) FROM book_fts WHERE %s GROUP BY book_id" % (count_expr, where),
            [keyword, max(1, len(keyword)), like] + ids).fetchall()
        per_book = {bid: int(n or 0) for bid, n in summary}
        total = sum(per_book.values())
        rows = conn.execute(
            "SELECT book_id, chapter_index, title FROM book_fts WHERE " + where +
            " ORDER BY book_id, chapter_index LIMIT ?", [like] + ids + [limit]).fetchall()
        hits = []
        low = keyword.lower()
        for book_id, chapter_index, title in rows:
            if len(hits) >= limit:
                break
            row = conn.execute(
                "SELECT body FROM book_fts WHERE book_id=? AND chapter_index=?",
                (book_id, chapter_index)).fetchone()
            if not row:
                continue
            body = row[0]
            haystack = body.lower()
            meta = fresh[book_id]
            pos = 0
            per_chapter = 0
            while len(hits) < limit and per_chapter < 8:
                found = haystack.find(low, pos)
                if found < 0:
                    break
                left = max(0, found - 90)
                right = min(len(body), found + len(keyword) + 110)
                hits.append({
                    "bookId": book_id,
                    "bookTitle": meta.get("title") or "",
                    "author": meta.get("author") or "",
                    "chapterIndex": chapter_index,
                    "chapterTitle": title,
                    "offset": found,
                    "context": body[left:right].replace("\n", " "),
                    "hitStart": found - left,
                    "hitLen": len(keyword),
                })
                per_chapter += 1
                pos = found + max(1, len(keyword))
        return {"hits": hits, "total": total, "books": per_book, "used": list(fresh)}
    finally:
        conn.close()


def search_in_book(book_id, keyword, limit=120):
    """在一本书里找关键词，返回带上下文的命中片段。"""
    meta = book_meta(book_id)
    needle = (keyword or "").strip()
    hits = []
    total = 0
    if not meta or not needle:
        return {"book": meta, "hits": hits, "total": 0}
    low = needle.lower()
    for chapter in book_chapters(book_id):
        body = chapter["body"]
        if chapter.get("low") is None:
            chapter["low"] = body.lower()
        haystack = chapter["low"]
        pos = 0
        per_chapter = 0
        while True:
            found = haystack.find(low, pos)
            if found < 0:
                break
            total += 1
            if len(hits) < limit and per_chapter < 8:
                left = max(0, found - 90)
                right = min(len(body), found + len(needle) + 110)
                context = body[left:right].replace("\n", " ")
                hits.append({
                    "bookId": book_id,
                    "bookTitle": meta.get("title") or "",
                    "author": meta.get("author") or "",
                    "chapterIndex": chapter["index"],
                    "chapterTitle": chapter["title"],
                    "offset": found,
                    "context": context,
                    "hitStart": found - left,
                    "hitLen": len(needle),
                })
                per_chapter += 1
            pos = found + max(1, len(needle))
    return {"book": meta, "hits": hits, "total": total}


def ensure_builtin_prompts():
    by_id = {p.get("id"): p for p in DB.get("prompts", [])}
    for spec in BUILTIN_PROMPTS:
        existing = by_id.get(spec["id"])
        if existing is None:
            DB.setdefault("prompts", []).append({
                **spec, "projectId": "", "builtin": True,
                "createdAt": now_iso(), "updatedAt": now_iso(),
            })
        else:
            existing.update({
                "title": spec["title"], "category": spec["category"], "mode": spec["mode"],
                "description": spec["description"], "content": spec["content"],
                "builtin": True, "projectId": "",
            })


def ensure_builtin_skills():
    by_id = {s.get("id"): s for s in DB.get("skills", [])}
    for spec in BUILTIN_SKILLS:
        existing = by_id.get(spec["id"])
        if existing is None:
            DB.setdefault("skills", []).append({
                **spec, "projectId": "", "builtin": True,
                "createdAt": now_iso(), "updatedAt": now_iso(),
            })
        else:
            existing.update({
                "title": spec["title"], "category": spec["category"],
                "description": spec["description"], "steps": spec["steps"],
                "builtin": True, "projectId": "",
            })


# --------------------------------------------------------------------------
# 存储
# --------------------------------------------------------------------------
def now_iso():
    return time.strftime("%Y-%m-%dT%H:%M:%S")


def now_iso_ms():
    stamp = time.time()
    return time.strftime("%Y-%m-%dT%H:%M:%S", time.localtime(stamp)) + ".%03d" % int((stamp % 1) * 1000)


def new_id(prefix=""):
    return (prefix + uuid.uuid4().hex[:10]) if prefix else uuid.uuid4().hex[:10]


def empty_db():
    return {
        "version": 1,
        "projects": [],
        "chapters": [],
        "characters": [],
        "lore": [],
        "outline": [],
        "foreshadows": [],
        "timeline": [],
        "prompts": [],
        "skills": [],
        "books": [],
        "bookmarks": [],
        "trash": [],
        "config": dict(DEFAULT_CONFIG),
    }


def recover_db_from_backups():
    """db.json 损坏时，从目录里的历史备份找回最近可用的一份，而不是直接变成空库。"""
    try:
        candidates = [os.path.join(DATA_DIR, name) for name in os.listdir(DATA_DIR)
                      if name.startswith("db.bak") and name.endswith(".json")]
    except OSError:
        return None
    for path in sorted(candidates, key=lambda p: os.path.getmtime(p), reverse=True):
        try:
            with open(path, "r", encoding="utf-8") as handle:
                data = json.load(handle)
            if isinstance(data, dict) and isinstance(data.get("projects"), list):
                print("[warn] 已从备份恢复数据库：%s" % os.path.basename(path))
                return data
        except Exception:
            continue
    return None


def load_db():
    global DB
    os.makedirs(DATA_DIR, exist_ok=True)
    if os.path.exists(DB_PATH):
        try:
            with open(DB_PATH, "r", encoding="utf-8") as f:
                DB = json.load(f)
        except Exception as exc:  # 损坏时备份并重建，避免软件打不开
            backup = DB_PATH + ".broken-%d" % int(time.time())
            try:
                os.replace(DB_PATH, backup)
            except OSError:
                pass
            print("[warn] 数据库读取失败（%s），已备份到 %s" % (exc, backup))
            DB = recover_db_from_backups() or empty_db()
    else:
        DB = empty_db()
    for key, value in DEFAULT_CONFIG.items():
        DB.setdefault("config", {}).setdefault(key, value)
    DB["config"].setdefault("routes", {})
    for coll in COLLECTIONS:
        DB.setdefault(coll, [])
    DB.setdefault("projects", [])
    DB.setdefault("books", [])
    DB.setdefault("bookmarks", [])
    DB.setdefault("trash", [])
    if not DB["projects"]:
        seed_demo()
    for project in DB["projects"]:
        ensure_project_fields(project)
    ensure_builtin_prompts()
    ensure_builtin_skills()
    for chapter in DB["chapters"]:
        try:
            chapter["rev"] = int(chapter.get("rev") or 0)
        except (TypeError, ValueError):
            chapter["rev"] = 0
        chapter.setdefault("branches", [])
    load_library()
    purge_trash()
    save_db()
    ensure_daily_snapshot()


def save_db():
    os.makedirs(DATA_DIR, exist_ok=True)
    tmp = DB_PATH + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(DB, f, ensure_ascii=False, indent=1)
    os.replace(tmp, DB_PATH)


def touch_project(pid):
    for p in DB["projects"]:
        if p["id"] == pid:
            p["updatedAt"] = now_iso()
            return


def find_project(pid):
    for p in DB["projects"]:
        if p["id"] == pid:
            return p
    return None


# ---------------- v1.23 资产安全：快照 / 备份 / 回收站 ----------------

def _safe_name(name):
    return re.sub(r"[^\w.\-]+", "_", str(name or ""))[:80]


def snapshot_now(reason="manual"):
    """把当前数据库压成一份快照；书籍正文不重复存，备份包才含书。"""
    os.makedirs(SNAPSHOT_DIR, exist_ok=True)
    stamp = time.strftime("%Y%m%d-%H%M%S")
    name = "db-%s-%s.json.gz" % (stamp, _safe_name(reason) or "manual")
    path = os.path.join(SNAPSHOT_DIR, name)
    serial = 2
    while os.path.exists(path):
        name = "db-%s-%s-%d.json.gz" % (stamp, _safe_name(reason) or "manual", serial)
        path = os.path.join(SNAPSHOT_DIR, name)
        serial += 1
    raw = json.dumps(DB, ensure_ascii=False).encode("utf-8")
    with gzip.open(path, "wb") as handle:
        handle.write(raw)
    snaps = sorted([n for n in os.listdir(SNAPSHOT_DIR) if n.startswith("db-") and n.endswith(".json.gz")])
    for old in snaps[:-SNAPSHOT_KEEP]:
        try:
            os.remove(os.path.join(SNAPSHOT_DIR, old))
        except OSError:
            pass
    return {"name": name, "size": os.path.getsize(path), "at": now_iso(), "reason": reason}


def ensure_daily_snapshot():
    today = time.strftime("%Y%m%d")
    try:
        names = [n for n in os.listdir(SNAPSHOT_DIR) if n.startswith("db-%s" % today)]
    except OSError:
        names = []
    if not names:
        try:
            snapshot_now("daily")
        except Exception as exc:
            print("[warn] 每日快照失败：%s" % exc)


def list_snapshots():
    out = []
    try:
        names = os.listdir(SNAPSHOT_DIR)
    except OSError:
        return out
    for name in names:
        if not (name.startswith("db-") and name.endswith(".json.gz")):
            continue
        path = os.path.join(SNAPSHOT_DIR, name)
        try:
            out.append({"name": name, "size": os.path.getsize(path),
                        "mtime": time.strftime("%Y-%m-%d %H:%M", time.localtime(os.path.getmtime(path)))})
        except OSError:
            continue
    return sorted(out, key=lambda x: x["name"], reverse=True)


def restore_snapshot(name):
    global DB
    if not re.match(r"^db-[\w.\-]+\.json\.gz$", name or ""):
        raise ValueError("快照名不合法")
    path = os.path.join(SNAPSHOT_DIR, name)
    if not os.path.exists(path):
        raise ValueError("快照不存在")
    with gzip.open(path, "rb") as handle:
        data = json.loads(handle.read().decode("utf-8"))
    if not isinstance(data, dict) or not isinstance(data.get("projects"), list):
        raise ValueError("快照内容不完整")
    snapshot_now("before-restore-snapshot")
    with DB_LOCK:
        DB = data
        normalize_db()
        save_db()
    return {"projects": len(DB.get("projects") or []), "chapters": len(DB.get("chapters") or [])}


def normalize_db():
    """恢复备份后补齐集合与老字段，避免旧包打不开。"""
    for key, value in DEFAULT_CONFIG.items():
        DB.setdefault("config", {}).setdefault(key, value)
    DB["config"].setdefault("routes", {})
    for coll in COLLECTIONS:
        DB.setdefault(coll, [])
    DB.setdefault("projects", [])
    DB.setdefault("books", [])
    DB.setdefault("trash", [])
    for project in DB["projects"]:
        ensure_project_fields(project)
    for chapter in DB["chapters"]:
        try:
            chapter["rev"] = int(chapter.get("rev") or 0)
        except (TypeError, ValueError):
            chapter["rev"] = 0
        chapter.setdefault("branches", [])


def purge_trash():
    cut = time.time() - TRASH_DAYS * 86400
    keep = []
    for entry in DB.get("trash") or []:
        try:
            deleted = time.mktime(time.strptime(entry.get("deletedAt", ""), "%Y-%m-%dT%H:%M:%S"))
        except Exception:
            deleted = time.time()
        if deleted >= cut:
            keep.append(entry)
    DB["trash"] = keep


def build_backup_zip():
    payload = json.loads(json.dumps(DB))
    cfg = payload.get("config") or {}
    # 备份包可能经局域网传输，绝不带走密钥
    cfg["apiKey"] = ""
    cfg["embeddingApiKey"] = ""
    payload["config"] = cfg
    manifest = {
        "app": "inkweave", "version": APP_VERSION, "createdAt": now_iso(),
        "projects": len(payload.get("projects") or []),
        "chapters": len(payload.get("chapters") or []),
        "books": len(payload.get("books") or []),
    }
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("manifest.json", json.dumps(manifest, ensure_ascii=False, indent=1))
        data = json.dumps(payload, ensure_ascii=False, indent=1).encode("utf-8")
        archive.writestr("db.json", data)
        for book in payload.get("books") or []:
            bid = safe_book_id(book.get("id"))
            path = book_file(bid)
            if os.path.exists(path):
                archive.write(path, "books/%s.txt" % bid)
    return buffer.getvalue()


def restore_backup_zip(raw):
    global DB
    try:
        archive = zipfile.ZipFile(io.BytesIO(raw))
    except zipfile.BadZipFile:
        raise ValueError("不是有效的 .inkweave 备份包")
    names = set(archive.namelist())
    if "db.json" not in names or "manifest.json" not in names:
        raise ValueError("备份包缺少 db.json 或 manifest.json")
    try:
        manifest = json.loads(archive.read("manifest.json").decode("utf-8"))
    except Exception:
        raise ValueError("备份包 manifest 损坏")
    if manifest.get("app") != "inkweave":
        raise ValueError("这不是墨织的备份包")
    try:
        data = json.loads(archive.read("db.json").decode("utf-8"))
    except Exception:
        raise ValueError("备份包数据库损坏")
    if not isinstance(data, dict) or not isinstance(data.get("projects"), list):
        raise ValueError("备份包缺少项目数据")
    if len(raw) > 512 * 1024 * 1024:
        raise ValueError("备份包超过 512MB")

    snapshot_now("before-restore-backup")
    with DB_LOCK:
        DB = data
        normalize_db()
        ensure_builtin_prompts()
        ensure_builtin_skills()
        os.makedirs(BOOK_DIR, exist_ok=True)
        restored_books = 0
        for book in DB.get("books") or []:
            bid = safe_book_id(book.get("id"))
            member = "books/%s.txt" % bid
            if bid and member in names:
                target = book_file(bid)
                tmp = target + ".tmp"
                with open(tmp, "wb") as handle:
                    handle.write(archive.read(member))
                os.replace(tmp, target)
                restored_books += 1
        save_db()
    BOOK_CACHE.clear()
    return {"projects": len(DB.get("projects") or []), "chapters": len(DB.get("chapters") or []),
            "books": restored_books, "version": manifest.get("version", "")}


def trash_project(pid):
    project = find_project(pid)
    if not project:
        return None
    payload = {"project": project, "data": {}}
    for coll in COLLECTIONS:
        payload["data"][coll] = [x for x in DB.get(coll) or [] if x.get("projectId") == pid]
    entry = {"id": new_id("trash_"), "deletedAt": now_iso(), "projectId": pid,
             "title": project.get("title") or "未命名", "payload": payload}
    DB["trash"].append(entry)
    DB["projects"] = [p for p in DB["projects"] if p["id"] != pid]
    for coll in COLLECTIONS:
        DB[coll] = [x for x in DB.get(coll) or [] if x.get("projectId") != pid]
    purge_trash()
    save_db()
    return entry


def restore_trash(entry_id):
    entry = next((x for x in DB.get("trash") or [] if x.get("id") == entry_id), None)
    if not entry:
        raise ValueError("回收站里没有这个项目")
    payload = entry.get("payload") or {}
    project = payload.get("project") or {}
    if find_project(project.get("id")):
        raise ValueError("同名项目仍在，先改名或删除当前项目")
    DB["projects"].append(project)
    for coll, rows in (payload.get("data") or {}).items():
        if coll in COLLECTIONS:
            DB[coll].extend(rows)
    DB["trash"] = [x for x in DB["trash"] if x.get("id") != entry_id]
    ensure_project_fields(project)
    save_db()
    return project


# ---------------- v1.23 全局替换 / 改名联动 ----------------

REPLACE_FIELDS = {
    "chapters": ("title", "content", "outline", "summary"),
    "characters": ("name", "role", "identity", "speech", "appearance", "personality", "goal", "secret",
                    "relationships", "arc", "age"),
    "lore": ("title", "content", "group"),
    "materials": ("title", "content", "source"),
    "timeline": ("title", "summary", "storyTime"),
    "foreshadows": ("title", "setup", "payoff"),
    "outline": ("title", "content", "note"),
    "volumes": ("volume", "summary"),
}
REPLACE_LIST_FIELDS = {"lore": ("keywords", "secondaryKeys"), "materials": ("tags",), "timeline": ("characters",)}


def _replace_value(value, query, replacement, use_regex, case_sensitive):
    if not isinstance(value, str) or not value:
        return value, 0
    if use_regex:
        flags = 0 if case_sensitive else re.IGNORECASE
        pattern = re.compile(query, flags)
        return pattern.subn(replacement, value)
    if case_sensitive:
        count = value.count(query)
        return value.replace(query, replacement), count
    pattern = re.compile(re.escape(query), re.IGNORECASE)
    return pattern.subn(replacement, value)


def project_replace(pid, body, apply=False):
    project = find_project(pid)
    if not project:
        raise ValueError("项目不存在")
    query = str(body.get("query") or "")
    replacement = str(body.get("replacement") or "")
    if not query:
        raise ValueError("请输入要查找的内容")
    use_regex = bool(body.get("regex"))
    case_sensitive = bool(body.get("caseSensitive"))
    scope = body.get("scope") or "all"
    if use_regex:
        try:
            re.compile(query)
        except re.error as exc:
            raise ValueError("正则不合法：%s" % exc)
    if apply:
        snapshot_now("before-replace")
    hits, total = [], 0
    backup_rows = []  # 本次替换的原始值，用于「只撤销这一次」而不是整库回滚
    for coll, fields in REPLACE_FIELDS.items():
        if scope != "all" and scope != coll:
            continue
        for item in [x for x in DB.get(coll) or [] if x.get("projectId") == pid]:
            for field in fields:
                value = item.get(field)
                if not isinstance(value, str) or not value:
                    continue
                new_value, count = _replace_value(value, query, replacement, use_regex, case_sensitive)
                if not count:
                    continue
                total += count
                if len(hits) < 200:
                    idx = value.lower().find(query.lower()) if not use_regex else 0
                    idx = max(0, idx)
                    hits.append({
                        "collection": coll, "id": item.get("id"), "title": item.get("title") or item.get("name") or "未命名",
                        "field": field, "count": count,
                        "before": value[max(0, idx - 30): idx + len(query) + 40],
                        "after": new_value[max(0, idx - 30): idx + len(replacement) + 40],
                    })
                if apply:
                    backup_rows.append({"collection": coll, "id": item.get("id"),
                                        "field": field, "value": value})
                    item[field] = new_value
            for field in REPLACE_LIST_FIELDS.get(coll, ()):
                rows = item.get(field)
                if not isinstance(rows, list):
                    continue
                changed = 0
                new_rows = []
                for row in rows:
                    new_row, count = _replace_value(str(row), query, replacement, use_regex, case_sensitive)
                    changed += count
                    new_rows.append(new_row)
                if changed:
                    total += changed
                    if len(hits) < 200:
                        hits.append({"collection": coll, "id": item.get("id"),
                                     "title": item.get("title") or "未命名", "field": field,
                                     "count": changed, "before": "、".join(rows[:6]),
                                     "after": "、".join(new_rows[:6])})
                    if apply:
                        backup_rows.append({"collection": coll, "id": item.get("id"),
                                            "field": field, "value": rows})
                        item[field] = new_rows
    op_id = ""
    if apply and total:
        op_id = "rp_" + uuid.uuid4().hex[:12]
        os.makedirs(REPLACE_BACKUP_DIR, exist_ok=True)
        with open(os.path.join(REPLACE_BACKUP_DIR, op_id + ".json"), "w", encoding="utf-8") as handle:
            json.dump({"opId": op_id, "projectId": pid, "createdAt": now_iso(),
                       "query": query, "replacement": replacement, "rows": backup_rows},
                      handle, ensure_ascii=False)
        for item in DB.get("chapters") or []:
            if item.get("projectId") == pid:
                item["rev"] = int(item.get("rev") or 0) + 1
        touch_project(pid)
        save_db()
    return {"query": query, "replacement": replacement, "total": total, "hits": hits,
            "applied": bool(apply and total), "opId": op_id}


# ---------------- v1.23 冲突体检 ----------------

DEATH_RE = re.compile(r"死亡|身亡|已死|死去|殁|断气|咽气|阵亡|尸首|尸体")


def project_conflicts(pid):
    project = find_project(pid)
    if not project:
        raise ValueError("项目不存在")
    chapters = sorted([c for c in DB["chapters"] if c.get("projectId") == pid], key=lambda c: c.get("order", 0))
    characters = [c for c in DB["characters"] if c.get("projectId") == pid]
    name_by_id = {c["id"]: c.get("name") or "" for c in characters}
    items = []
    death_at = {}
    for ch in chapters:
        for st in ch.get("states") or []:
            cid = st.get("characterId")
            cond = str(st.get("condition") or "")
            if cid and cid not in death_at and DEATH_RE.search(cond):
                death_at[cid] = ch
    for cid, death_ch in death_at.items():
        name = name_by_id.get(cid) or ""
        if not name:
            continue
        for ch in chapters:
            if ch.get("order", 0) <= death_ch.get("order", 0):
                continue
            text = ch.get("content") or ""
            if name in text:
                items.append({"level": "warn", "type": "character-death",
                              "title": "%s 在「%s」已死亡，仍在「%s」出场" % (name, death_ch.get("title"), ch.get("title")),
                              "detail": "若非回忆/转述，请补充设定或改稿。",
                              "chapterId": ch.get("id"), "characterId": cid})
                break
    max_order = max([c.get("order", 0) for c in chapters] or [0])
    for f in DB["foreshadows"]:
        if f.get("projectId") != pid or f.get("status") == "paid":
            continue
        setup = next((c for c in chapters if c.get("id") == f.get("setupChapterId")), None)
        if setup and max_order - setup.get("order", 0) >= 15:
            items.append({"level": "info", "type": "foreshadow",
                          "title": "伏笔「%s」已埋 %d 章未回收" % (f.get("title") or "未命名", max_order - setup.get("order", 0)),
                          "detail": "可在伏笔台账里安排回收章。", "chapterId": setup.get("id"), "characterId": ""})
    no_line = [c for c in chapters if not (c.get("line") or "").strip()]
    if chapters and len(no_line) == len(chapters):
        items.append({"level": "info", "type": "structure", "title": "还没有标记故事线",
                      "detail": "给章节加上「故事线 / 视角」后，可以按线筛选并查看泳道。",
                      "chapterId": "", "characterId": ""})
    return {"items": items[:80], "summary": {"warnings": len([i for i in items if i["level"] == "warn"]),
                                             "infos": len([i for i in items if i["level"] == "info"]),
                                             "chapters": len(chapters)}}


# ---------------- v1.23 局域网互传 ----------------

def lan_code(rotate=False):
    os.makedirs(DATA_DIR, exist_ok=True)
    if not rotate:
        try:
            with open(LAN_CODE_PATH, "r", encoding="utf-8") as handle:
                code = handle.read().strip()
                if re.match(r"^\d{6}$", code):
                    return code
        except OSError:
            pass
    code = "%06d" % random.randint(0, 999999)
    with open(LAN_CODE_PATH, "w", encoding="utf-8") as handle:
        handle.write(code)
    return code


def lan_addresses():
    addrs = []
    try:
        hostname = socket.gethostname()
        for info in socket.getaddrinfo(hostname, None, socket.AF_INET):
            ip = info[4][0]
            if ip and not ip.startswith("127.") and ip not in addrs:
                addrs.append(ip)
    except OSError:
        pass
    return addrs


class LanBackupHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        pass

    def do_GET(self):
        parsed = urlparse(self.path)
        if parsed.path == "/ping":
            body = json.dumps({"ok": True, "app": "inkweave", "version": APP_VERSION}).encode("utf-8")
            return self._send(body, "application/json")
        if parsed.path == "/backup":
            code = (parse_qs(parsed.query).get("code") or [""])[0]
            now = time.time()
            if now > LAN_STATE.get("expires", 0):
                return self._send(b'{"error":"lan session expired"}', "application/json", 403)
            ip = self.client_address[0]
            with LAN_LOCK:
                fails = LAN_STATE["fails"].setdefault(ip, {"count": 0, "until": 0})
                if fails["until"] > now:
                    return self._send(b'{"error":"too many attempts, wait 60s"}', "application/json", 403)
                expected = lan_code()
                if not hmac.compare_digest(str(code), expected):
                    fails["count"] += 1
                    if fails["count"] >= LAN_MAX_FAILS:
                        fails["count"] = 0
                        fails["until"] = now + LAN_LOCKOUT
                    return self._send(b'{"error":"pair code wrong"}', "application/json", 403)
                fails["count"] = 0
                fails["until"] = 0
            try:
                body = build_backup_zip()
            except Exception as exc:
                return self._send(json.dumps({"error": str(exc)}, ensure_ascii=False).encode("utf-8"),
                                  "application/json", 500)
            return self._send(body, "application/zip")
        return self._send(b"not found", "text/plain", 404)

    def _send(self, body, ctype, status=200):
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def _lan_expire():
    try:
        lan_stop()
    except Exception:
        pass


def lan_start():
    with LAN_LOCK:
        now = time.time()
        if LAN_STATE["server"] and now > LAN_STATE.get("expires", 0):
            try:
                LAN_STATE["server"].shutdown()
                LAN_STATE["server"].server_close()
            except Exception:
                pass
            if LAN_STATE.get("timer"):
                try:
                    LAN_STATE["timer"].cancel()
                except Exception:
                    pass
            LAN_STATE.update({"server": None, "thread": None, "port": 0, "expires": 0, "timer": None})
        if LAN_STATE["server"]:
            port = LAN_STATE["port"]
            remaining = max(0, int(LAN_STATE.get("expires", 0) - now))
        else:
            code = lan_code(rotate=True)
            server = ThreadingHTTPServer(("0.0.0.0", 0), LanBackupHandler)
            server.daemon_threads = True
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            timer = threading.Timer(LAN_TTL, _lan_expire)
            timer.daemon = True
            timer.start()
            LAN_STATE.update({"server": server, "thread": thread, "port": server.server_address[1],
                              "expires": now + LAN_TTL, "timer": timer, "fails": {}, "code": code})
            port = server.server_address[1]
            remaining = LAN_TTL
    addrs = lan_addresses()
    return {"port": port, "code": LAN_STATE.get("code") or lan_code(), "addresses": addrs,
            "urls": ["http://%s:%d" % (ip, port) for ip in addrs],
            "expiresIn": remaining}


def lan_stop():
    with LAN_LOCK:
        timer = LAN_STATE.get("timer")
        if timer:
            try:
                timer.cancel()
            except Exception:
                pass
        server = LAN_STATE.get("server")
        if server:
            try:
                server.shutdown()
                server.server_close()
            except Exception:
                pass
        LAN_STATE.update({"server": None, "thread": None, "port": 0, "expires": 0, "timer": None, "fails": {}, "code": ""})
    return {"ok": True}


def lan_pull(url, code):
    base = str(url or "").strip().rstrip("/")
    if base and not base.startswith("http://"):
        base = "http://" + base
    if not re.match(r"^http://[\w.\-:]+$", base):
        raise ValueError("对方地址格式应为 192.168.1.5:8790")
    if not re.match(r"^\d{6}$", str(code or "")):
        raise ValueError("配对码是 6 位数字")
    req = urllib.request.Request(base + "/backup?code=" + quote(str(code)))
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            raw = resp.read(512 * 1024 * 1024 + 1)
    except urllib.error.HTTPError as exc:
        if exc.code == 403:
            raise ValueError("配对码不对，或对方已停止互传")
        raise ValueError("对方返回错误：HTTP %s" % exc.code)
    except Exception as exc:
        raise ValueError("连不上对方：%s" % exc)
    return restore_backup_zip(raw)


def empty_usage():
    return {
        "prompt": 0, "completion": 0, "calls": 0,
        "demoCalls": 0, "demoChars": 0,
        "days": {}, "recent": [],
    }


def ensure_project_fields(project):
    """给老项目补齐 v1.19 新增字段；只增不改，保证已有书稿可继续打开。"""
    project.setdefault("styleBible", {
        "samples": "", "metrics": {}, "rules": [], "analysis": "",
        "voice": "", "banned": [], "analyzedAt": "", "model": "",
    })
    project.setdefault("deconstruction", {})
    project.setdefault("market", {
        "platform": "", "genre": "", "topic": "", "notes": "",
        "entriesText": "", "entries": [], "report": {}, "modelReport": {},
        "updatedAt": "",
    })
    project.setdefault("skillRuns", [])
    project.setdefault("targetWords", 0)
    project.setdefault("dailyGoal", 0)
    project.setdefault("sprints", [])
    usage = project.setdefault("usage", empty_usage())
    for key, value in empty_usage().items():
        usage.setdefault(key, value)
    return project


def count_words(text):
    return len(re.sub(r"\s", "", text or ""))


# 章节标题识别：覆盖网文常见写法。参考开源阅读器（legado 目录规则、txt-novel-reading）
# 的章名形式，除「第 N 章」外，还识别【000】编号标题、序章/楔子/番外/尾声、卷 N 等。
CHAPTER_HEADING_RE = re.compile(
    r"^\s*("
    r"第[零〇一二三四五六七八九十百千万两\d]+[章节回卷部篇集话幕折][^\n]{0,40}"
    r"|[【\[]\s*(第\s*[零〇一二三四五六七八九十百千万两\d]+\s*[章节回卷部篇集话]|[零〇一二三四五六七八九十百千万两\d]{1,5})\s*[】\]][^\n]{0,40}"
    r"|(序章|序言|序曲|楔子|引子|引言|终章|终卷|后记|尾声|番外|间幕|幕间)([：:、.\s（(【\[][^\n]{0,38})?"
    r"|卷\s*[零〇一二三四五六七八九十百千万两\d]+([：:、.\s][^\n]{0,38})?"
    r"|Chapter\s+\d+[^\n]{0,40}"
    r"|#{1,3}\s+[^\n]{1,60}"
    r")\s*$",
    re.IGNORECASE,
)


def extract_docx_text(payload):
    """从 .docx（OOXML）里提取纯文本；只用标准库，不引入新依赖。

    段落按 <w:p> 分行，<w:tab> 转制表符，<w:br>/<w:cr> 转换行；
    按标签本地名匹配，兼容 transitional 与 strict 两套命名空间。
    """
    try:
        with zipfile.ZipFile(io.BytesIO(payload)) as archive:
            if "word/document.xml" not in archive.namelist():
                raise ValueError("这不是有效的 Word 文档：缺少 word/document.xml")
            xml_bytes = archive.read("word/document.xml")
    except ValueError:
        raise
    except zipfile.BadZipFile:
        raise ValueError("不是有效的 .docx 文件；若文档设了打开密码，请先取消密码再导入，或另存为 .docx / txt")
    except Exception as exc:
        raise ValueError("Word 文档读取失败：%s" % exc)

    try:
        root = ET.fromstring(xml_bytes)
    except ET.ParseError as exc:
        raise ValueError("Word 文档结构解析失败：%s" % exc)

    chunks = []

    def walk(node):
        tag = node.tag
        if not isinstance(tag, str):
            return
        local = tag.rsplit("}", 1)[-1]
        if local == "tbl":
            return  # 表格多是设定表/资料表，粘进正文会污染原稿
        if local == "p":
            chunks.append("\n")
        elif local == "t":
            chunks.append(node.text or "")
        elif local == "tab":
            chunks.append("\t")
        elif local in ("br", "cr"):
            chunks.append("\n")
        for child in node:
            walk(child)

    walk(root)

    text = "".join(chunks).replace("\u00a0", " ").replace("\r\n", "\n")
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def split_manuscript(text, pattern=None):
    """把整本旧稿切成章节；返回 [(title, content), ...]。"""
    text = (text or "").replace("\r\n", "\n").replace("\r", "\n")
    custom = None
    if pattern:
        try:
            custom = re.compile(pattern)
        except re.error as exc:
            raise ValueError("正则无效：%s" % exc)

    def is_heading(line):
        stripped = line.strip()
        if not stripped or len(stripped) > 80:
            return False
        if custom is not None:
            return bool(custom.match(stripped))
        return bool(CHAPTER_HEADING_RE.match(stripped))

    def clean_title(line):
        title = line.strip()
        title = re.sub(r"^#{1,3}\s*", "", title)
        return title[:80]

    chapters = []
    current_title = None
    buffer = []

    def flush(title):
        body = "\n".join(buffer).strip()
        if body:
            chapters.append((title or "导入内容", body))

    for line in text.split("\n"):
        if is_heading(line):
            if current_title is not None:
                flush(current_title)
            elif buffer and "\n".join(buffer).strip():
                chapters.append(("序章", "\n".join(buffer).strip()))
            current_title = clean_title(line)
            buffer = []
        else:
            buffer.append(line)
    if current_title is not None:
        flush(current_title)
    elif buffer and "\n".join(buffer).strip():
        chapters.append(("导入内容", "\n".join(buffer).strip()))

    # 去掉过短的碎片章（只有标题、空正文）
    return [(title, body) for title, body in chapters if body.strip()]


def extract_summary(content, limit=180):
    """本地摘录式摘要，不调用模型。"""
    text = re.sub(r"\s+", " ", content or "").strip()
    if not text:
        return ""
    if len(text) <= limit + 40:
        return text
    return text[:limit] + "……" + text[-60:]


def collect_character_states(chapters, current_order):
    """从当前章向前收集每个角色最近一次状态。"""
    states = {}
    for c in sorted(chapters, key=lambda x: x.get("order", 0), reverse=True):
        if c.get("order", 0) > current_order:
            continue
        for st in c.get("states") or []:
            cid = st.get("characterId")
            if cid and cid not in states:
                states[cid] = st
    return states


def demo_state_suggestions(chapter, characters, state_map):
    """无 API Key 时的演示结算：按出场片段占位。"""
    content = chapter.get("content") or ""
    suggestions = []
    for character in characters[:8]:
        name = (character.get("name") or "").strip()
        if not name or name not in content:
            continue
        previous = state_map.get(character["id"], {})
        sentences = [s.strip() for s in re.split(r"(?<=[。！？!?；;])", content) if name in s]
        snippet = sentences[-1][:80] if sentences else ""
        knowledge = (previous.get("knowledge") or "").strip()
        if snippet:
            knowledge = (knowledge + "；" if knowledge else "") + "本章：" + snippet
        suggestions.append({
            "characterId": character["id"],
            "name": name,
            "location": previous.get("location", ""),
            "condition": previous.get("condition", ""),
            "knowledge": knowledge[:300],
            "goal": previous.get("goal", ""),
            "note": "演示模式：按出场片段占位，请核对",
        })
    return suggestions


def parse_state_json(text):
    """容忍 markdown 代码块与前后缀，解析模型返回的状态数组。"""
    text = (text or "").strip()
    if "```" in text:
        text = re.sub(r"```[a-zA-Z]*", "", text).replace("```", "").strip()
    start = text.find("[")
    end = text.rfind("]")
    if start >= 0 and end > start:
        text = text[start:end + 1]
    data = json.loads(text)
    if isinstance(data, dict):
        data = data.get("characters") or data.get("states") or []
    return data if isinstance(data, list) else []


def run_chapter_gate(chapter):
    """本地门禁：按章合同检查必须项、禁止项、视角与字数。"""
    contract = chapter.get("contract") or {}
    content = chapter.get("content") or ""
    compact = re.sub(r"\s+", "", content)
    results = []

    for raw in contract.get("must") or []:
        text = str(raw).strip()
        if not text:
            continue
        chinese = "".join(re.findall(r"[\u4e00-\u9fff]+", text))
        chunks = [chinese[i:i + 2] for i in range(max(0, len(chinese) - 1))]
        hit = next((chunk for chunk in chunks if chunk in compact), "")
        results.append({
            "type": "must", "label": text,
            "status": "pass" if hit else "warn",
            "note": ("已检出片段：" + hit) if hit else "未自动检出，请人工确认",
        })

    for raw in contract.get("avoid") or []:
        text = str(raw).strip()
        if not text:
            continue
        hit = text in content or text in compact
        results.append({
            "type": "avoid", "label": text,
            "status": "fail" if hit else "pass",
            "note": "正文出现了禁止内容" if hit else "未出现",
        })

    pov = str(contract.get("pov") or "").strip()
    if pov:
        hit = pov in content
        results.append({
            "type": "pov", "label": "视角：" + pov,
            "status": "pass" if hit else "warn",
            "note": "正文提到该角色" if hit else "正文未出现视角人物名，请确认",
        })

    ending = str(contract.get("ending") or "").strip()
    if ending:
        results.append({
            "type": "ending", "label": "章末目标：" + ending,
            "status": "warn", "note": "需要人工确认是否达成",
        })

    words = count_words(content)
    if words < 300:
        results.append({
            "type": "length", "label": "本章字数",
            "status": "warn", "note": "仅 %d 字，可能未展开" % words,
        })

    summary = {
        "pass": len([r for r in results if r["status"] == "pass"]),
        "warn": len([r for r in results if r["status"] == "warn"]),
        "fail": len([r for r in results if r["status"] == "fail"]),
    }
    return {
        "passed": summary["fail"] == 0,
        "checkedAt": now_iso(),
        "results": results,
        "summary": summary,
    }


DESLOP_PATTERNS = [
    {
        "id": "not-but", "label": "不是……而是……对举", "category": "句式",
        "severity": "review", "weight": 6,
        "regex": re.compile(r"(?:不是|并非)[^，。！？\n]{1,36}[，,]\s*(?:而)?是[^，。！？\n]{1,44}"),
        "advice": "改成直接陈述，用一个具体动作或结果替代对举判断，避免替读者下结论。",
    },
    {
        "id": "not-only", "label": "不仅……而且……递进", "category": "句式",
        "severity": "advisory", "weight": 3,
        "regex": re.compile(r"不仅[^，。！？\n]{1,30}[，,]\s*(?:而且|更|还)[^，。！？\n]{1,36}"),
        "advice": "把递进句拆成两个可观察的事实；如果第二句没有新信息，直接删掉。",
    },
    {
        "id": "negation-parade", "label": "连续否定排比", "category": "句式",
        "severity": "review", "weight": 5,
        "regex": re.compile(r"(?:没有|不|未)[^，。！？\n]{1,10}[，,]\s*(?:没有|不|未)[^，。！？\n]{1,10}[，,]\s*(?:没有|不|未)"),
        "advice": "保留最有信息量的一项，其余改为具体动作或直接陈述。",
    },
    {
        "id": "summary-tone", "label": "总结腔/解释腔", "category": "总结",
        "severity": "advisory", "weight": 3,
        "regex": re.compile(r"这说明|这表明|这意味着|由此可见|不难看出|可以看出|换句话说|总而言之|综上所述|值得注意的是|更重要的是|与此同时|不仅如此"),
        "advice": "删掉解释句，让前文的事实自己成立；作者不必替读者总结。",
    },
    {
        "id": "emotion-cliche", "label": "套路化情绪描写", "category": "情绪",
        "severity": "review", "weight": 5,
        "regex": re.compile(r"眼中闪过[^，。！？\n]{0,12}|嘴角(?:勾起|扬起|浮现)[^，。！？\n]{0,12}|心头(?:一震|一颤)|心中一(?:震|动)|一股[^，。！？\n]{0,10}涌上心头|空气(?:仿佛|似乎)?凝固|时间(?:仿佛|似乎)?静止|(?:全世界|整个世界)都(?:安静|静止)"),
        "advice": "改成一个能被看见的动作、停顿或对话，不要直接播报情绪。",
    },
    {
        "id": "ending-cliche", "label": "章末预告/总结腔", "category": "结尾",
        "severity": "review", "weight": 6,
        "regex": re.compile(r"而这一切(?:才|还)?(?:刚刚)?开始|没有人知道|殊不知|(?:他|她)不知道的是|命运的齿轮|真正的故事|故事才刚刚开始|噩梦才刚刚开始"),
        "advice": "把预告改成眼前的具体动作或一句未回答的问题；让读者自己产生下一章的期待。",
    },
    {
        "id": "tell-not-show", "label": "抽象讲述/无源转述", "category": "叙述",
        "severity": "advisory", "weight": 3,
        "regex": re.compile(r"仿佛在诉说着|仿佛在告诉|像是在诉说|无声地诉说着|见证(?:着|了)[^，。！？\n]{0,16}|承载(?:着|了)[^，。！？\n]{0,16}的(?:重量|意义|历史)"),
        "advice": "把“见证/诉说/承载”换成具体的人、物或动作。",
    },
    {
        "id": "simile-density", "label": "比喻/揣测词密度高", "category": "密度",
        "severity": "advisory", "weight": 2, "min_count": 4,
        "regex": re.compile(r"仿佛|似乎|宛如|犹如|好似"),
        "advice": "同一段里保留最有用的一个比喻，其余改成直接的动作或声音。",
    },
    {
        "id": "adverb-density", "label": "高频修饰词密度高", "category": "密度",
        "severity": "advisory", "weight": 2, "min_count": 4,
        "regex": re.compile(r"缓缓|微微|轻轻|淡淡|渐渐|默默"),
        "advice": "删掉一半修饰词，让动词承担画面；保留能改变动作性质的那一个。",
    },
    {
        "id": "abstract-density", "label": "AI 高频抽象词偏多", "category": "用词",
        "severity": "advisory", "weight": 2, "min_count": 3,
        "regex": re.compile(r"深邃|复杂|微妙|交织|缠绕|诠释|见证|诉说|承载|勾勒|描绘|镌刻|烙印|涟漪|序幕|篇章|洪流|枷锁|彼岸|宿命|无垠|绵长|晦涩|斑驳"),
        "advice": "换成具体名词或动作；一段里保留一个抽象词足够。",
    },
    {
        "id": "dash-density", "label": "破折号偏多", "category": "标点",
        "severity": "advisory", "weight": 2, "min_count": 3,
        "regex": re.compile(r"——"),
        "advice": "用句号、逗号或动作停顿替代破折号；连续破折号会让节奏像演讲稿。",
    },
    {
        "id": "ellipsis-density", "label": "省略号偏多", "category": "标点",
        "severity": "advisory", "weight": 2, "min_count": 5,
        "regex": re.compile(r"……|\.\.\."),
        "advice": "把停顿写进动作或对话节奏，避免用省略号代替沉默。",
    },
]


def split_paragraphs(text):
    return [p.strip() for p in re.split(r"\n\s*\n|\n", text or "") if p.strip()]


def scan_ai_tone(text):
    """本地、确定性的 AI 腔扫描；不调用模型，结果可解释。"""
    text = text or ""
    hits = []
    for pattern in DESLOP_PATTERNS:
        matches = list(pattern["regex"].finditer(text))
        if not matches:
            continue
        minimum = int(pattern.get("min_count") or 1)
        if len(matches) < minimum:
            continue
        selected = matches if pattern.get("min_count") else matches[:6]
        for match in selected:
            start, end = match.start(), match.end()
            line = text.count("\n", 0, start) + 1
            snippet = text[max(0, start - 28):min(len(text), end + 28)].replace("\n", " ")
            hits.append({
                "id": pattern["id"],
                "label": pattern["label"],
                "category": pattern["category"],
                "severity": pattern["severity"],
                "weight": pattern["weight"],
                "advice": pattern["advice"],
                "line": line,
                "start": start,
                "end": end,
                "text": match.group(0) if pattern.get("min_count") else (match.group(0) + (" ×%d" % len(matches) if pattern.get("min_count") else "")),
                "snippet": snippet.strip(),
                "count": 1 if not pattern.get("min_count") else len(matches),
            })
            if pattern.get("min_count"):
                break

    # 同一位置只保留权重最高的一条，避免对举句被重复报告。
    deduped = {}
    for hit in hits:
        key = (hit["start"], hit["end"])
        if key not in deduped or hit["weight"] > deduped[key]["weight"]:
            deduped[key] = hit
    hits = sorted(deduped.values(), key=lambda h: (h["start"], -h["weight"]))
    categories = Counter(h["category"] for h in hits)
    chars = len(text)
    weighted = sum(h["weight"] * h["count"] for h in hits)
    score = min(100, round(weighted * 1000 / max(300, chars) * 1.5)) if hits else 0
    if hits:
        score = min(100, score + min(20, len(hits) * 2))
    grade = "高风险" if score >= 65 else "偏重" if score >= 40 else "轻度" if score >= 20 else "清爽"
    return {
        "score": score,
        "grade": grade,
        "summary": ("检测到 %d 处可疑表达，主要类型：%s。先处理复核级，再按需采用建议。"
                    % (len(hits), "、".join("%s %d" % item for item in categories.most_common(4))))
                   if hits else "未检测到明显 AI 腔模式。",
        "hits": hits[:80],
        "categories": dict(categories),
        "metrics": {
            "chars": chars,
            "paragraphs": len(split_paragraphs(text)),
            "dialoguePairs": min(text.count("「"), text.count("」")) + min(text.count("“"), text.count("”")),
            "emDashes": text.count("——"),
            "ellipses": text.count("……") + text.count("..."),
        },
    }


def demo_deslop_rewrite(text):
    """演示模式下的保守改写：只替换明显模板词，不假装做事实级重写。"""
    out = text or ""
    pairs = [
        ("嘴角勾起一抹冷笑", "冷笑了一下"),
        ("嘴角勾起一抹", "笑了一下"),
        ("眼中闪过一丝", "瞥了一眼"),
        ("眼中闪过", "看了一眼"),
        ("空气仿佛凝固", "屋里安静下来"),
        ("时间仿佛静止", "谁都没有动"),
        ("命运的齿轮开始转动", "事情开始发生变化"),
        ("命运的齿轮", "事情"),
        ("仿佛在诉说着", "像是在说"),
        ("似乎在诉说着", "像是在说"),
        ("殊不知", "却不知道"),
        ("缓缓", ""),
        ("微微", ""),
        ("仿佛", "像是"),
        ("似乎", ""),
        ("宛如", "像"),
        ("犹如", "像"),
        ("更重要的是", ""),
        ("值得注意的是", ""),
        ("与此同时", ""),
        ("总而言之", ""),
        ("综上所述", ""),
        ("换句话说", ""),
    ]
    for old, new in pairs:
        out = out.replace(old, new)
    out = re.sub(r"(?:不是|并非)([^，。！？\n]{1,20})[，,]\s*而是([^，。！？\n]{1,30})", r"\2", out)
    out = re.sub(r"[ \t]+", " ", out)
    out = re.sub(r"[，,]\s*[，,]", "，", out)
    out = re.sub(r"。\s*。", "。", out)
    return out.strip()


def demo_deslop_suggestions(text):
    suggestions = []
    for index, paragraph in enumerate(split_paragraphs(text)):
        scan = scan_ai_tone(paragraph)
        if not scan["hits"]:
            continue
        rewrite = demo_deslop_rewrite(paragraph)
        if not rewrite or rewrite == paragraph:
            continue
        labels = [h["label"] for h in scan["hits"][:3]]
        suggestions.append({
            "index": index,
            "original": paragraph,
            "rewrite": rewrite,
            "reason": "演示改写：清理 " + "、".join(labels),
            "score": scan["score"],
        })
        if len(suggestions) >= 8:
            break
    return suggestions


def parse_deslop_result(raw, paragraphs):
    """解析模型返回的段落级改写建议；只接受带 index 的 JSON。"""
    text = (raw or "").strip()
    text = re.sub(r"^```(?:json)?\s*", "", text, flags=re.I)
    text = re.sub(r"\s*```$", "", text)
    candidates = [text]
    for left, right in (("{", "}"), ("[", "]")):
        start, end = text.find(left), text.rfind(right)
        if start >= 0 and end > start:
            candidates.append(text[start:end + 1])
    data = None
    for candidate in candidates:
        try:
            data = json.loads(candidate)
            break
        except Exception:
            continue
    if isinstance(data, dict):
        data = data.get("suggestions") or data.get("items") or []
    if not isinstance(data, list):
        return []
    out = []
    seen = set()
    for item in data:
        if not isinstance(item, dict):
            continue
        try:
            index = int(item.get("index"))
        except (TypeError, ValueError):
            continue
        if index < 0 or index >= len(paragraphs) or index in seen:
            continue
        rewrite = str(item.get("rewrite") or "").strip()
        if not rewrite or rewrite == paragraphs[index]:
            continue
        seen.add(index)
        out.append({
            "index": index,
            "original": paragraphs[index],
            "rewrite": rewrite,
            "reason": str(item.get("reason") or "模型建议：调整句式与节奏").strip(),
        })
        if len(out) >= 8:
            break
    return out


COMMIT_VERBS = ("知道", "发现", "看见", "听到", "得知", "明白", "来到", "进入", "离开", "拿到", "成为", "拥有", "站在", "坐在", "回到", "是", "在", "有")


def demo_commit_extract(text, characters):
    """演示模式：从人物姓名 + 常见动词抽候选事实，宁可少抽，等待作者确认。"""
    names = sorted({str(c.get("name") or "").strip() for c in characters if str(c.get("name") or "").strip()},
                   key=len, reverse=True)
    sentences = [s.strip() for s in re.split(r"(?<=[。！？!?])|\n+", text or "") if s.strip()]
    facts, reader, truth = [], [], []
    for sentence in sentences[:80]:
        hit_name = next((name for name in names if name in sentence), None)
        if not hit_name:
            continue
        if any(word in sentence for word in ("其实", "原来", "真相", "秘密", "不知道", "隐瞒")):
            truth.append(sentence)
        if any(word in sentence for word in ("知道", "发现", "看见", "听到", "得知", "明白")):
            reader.append(sentence)
        for verb in COMMIT_VERBS:
            pos = sentence.find(verb)
            if pos < 0:
                continue
            obj = sentence[pos + len(verb):].strip(" 。！？!?，,；;")
            if not obj:
                continue
            facts.append({
                "subject": hit_name,
                "predicate": verb,
                "object": obj[:80],
                "quote": sentence,
            })
            break
    def unique(items, limit):
        out, seen = [], set()
        for item in items:
            key = json.dumps(item, ensure_ascii=False, sort_keys=True)
            if key not in seen:
                seen.add(key)
                out.append(item)
        return out[:limit]
    return {
        "facts": unique(facts, 8),
        "readerKnown": unique(reader, 5),
        "authorTruth": unique(truth, 4),
    }


def parse_commit_result(raw, text):
    """解析章节事实提取结果；每条事实保留原文 quote，便于作者核对。"""
    cleaned = (raw or "").strip()
    cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned, flags=re.I)
    cleaned = re.sub(r"\s*```$", "", cleaned)
    candidates = [cleaned]
    start, end = cleaned.find("{"), cleaned.rfind("}")
    if start >= 0 and end > start:
        candidates.append(cleaned[start:end + 1])
    data = None
    for candidate in candidates:
        try:
            data = json.loads(candidate)
            break
        except Exception:
            continue
    if not isinstance(data, dict):
        return {"facts": [], "readerKnown": [], "authorTruth": []}
    compact = re.sub(r"\s+", "", text or "")
    facts = []
    for item in data.get("facts") or []:
        if not isinstance(item, dict):
            continue
        subject = str(item.get("subject") or "").strip()[:80]
        predicate = str(item.get("predicate") or "").strip()[:80]
        obj = str(item.get("object") or "").strip()[:160]
        quote = str(item.get("quote") or "").strip()[:500]
        if not subject or not predicate:
            continue
        verified = bool(quote) and (quote in (text or "") or re.sub(r"\s+", "", quote) in compact)
        facts.append({
            "subject": subject, "predicate": predicate, "object": obj,
            "quote": quote, "verified": verified,
        })
        if len(facts) >= 12:
            break
    def strings(key, limit=20):
        values = []
        for item in data.get(key) or []:
            if isinstance(item, str) and item.strip():
                values.append(item.strip()[:500])
            elif isinstance(item, dict):
                value = item.get("text") or item.get("value") or ""
                if str(value).strip():
                    values.append(str(value).strip()[:500])
        return values[:limit]
    return {"facts": facts, "readerKnown": strings("readerKnown"), "authorTruth": strings("authorTruth")}


def collect_ledger(project_id, before_order, include_author=False):
    """汇总当前章之前已提交的事实、读者已知与作者真相。"""
    facts, reader_known, author_truth = [], [], []
    chapters = sorted(
        [c for c in DB["chapters"] if c.get("projectId") == project_id],
        key=lambda c: c.get("order", 0))
    for chapter in chapters:
        if chapter.get("order", 0) >= before_order:
            continue
        ledger = chapter.get("ledger") or {}
        title = chapter.get("title") or "未命名章节"
        for fact in ledger.get("facts") or []:
            facts.append({
                "chapter": title,
                "chapterId": chapter.get("id"),
                "subject": fact.get("subject", ""),
                "predicate": fact.get("predicate", ""),
                "object": fact.get("object", ""),
                "quote": fact.get("quote", ""),
                "verified": fact.get("verified", True),
            })
        for item in ledger.get("readerKnown") or []:
            reader_known.append({"chapter": title, "chapterId": chapter.get("id"), "text": item})
        if include_author:
            for item in ledger.get("authorTruth") or []:
                author_truth.append({"chapter": title, "chapterId": chapter.get("id"), "text": item})
    return facts, reader_known, author_truth


def audit_grade(score):
    return "优秀" if score >= 85 else "良好" if score >= 70 else "待改" if score >= 50 else "高风险"


def audit_dimension(dim_id, label, score, weight, evidence, advice):
    score = max(0, min(100, round(score)))
    return {
        "id": dim_id,
        "label": label,
        "score": score,
        "weight": weight,
        "status": "good" if score >= 80 else "warn" if score >= 55 else "bad",
        "evidence": evidence,
        "advice": advice,
    }


def audit_chapter_local(chapter, project=None):
    """本地启发式多维审稿：不调用模型，给出可解释的分项分数。"""
    text = chapter.get("content") or ""
    words = count_words(text)
    paragraphs = split_paragraphs(text)
    project = project or find_project(chapter.get("projectId")) or {}
    target = int((DB.get("config") or {}).get("targetChars") or 1200)
    order = chapter.get("order", 0)
    dims = []

    gate = run_chapter_gate(chapter)
    fails = [r for r in gate["results"] if r["status"] == "fail"]
    warns = [r for r in gate["results"] if r["status"] == "warn"]
    contract_score = max(0, 100 - 35 * len(fails) - 12 * len(warns))
    dims.append(audit_dimension("contract", "章节合同", contract_score, 1.0,
                                "合同检查：%d 通过 / %d 待确认 / %d 未通过" % (
                                    gate["summary"]["pass"], gate["summary"]["warn"], gate["summary"]["fail"]),
                                "先处理禁止项和章末目标，再回头润色。"))

    active_fores = [f for f in DB["foreshadows"]
                    if f.get("projectId") == chapter.get("projectId") and f.get("status") != "paid"]
    chapter_map = {c["id"]: c.get("order", 0) for c in DB["chapters"]
                   if c.get("projectId") == chapter.get("projectId")}
    overdue = []
    for item in active_fores:
        payoff_id = item.get("payoffChapterId")
        if payoff_id and chapter_map.get(payoff_id, 999) < order:
            overdue.append(item.get("title") or "未命名伏笔")
    fores_score = max(0, 100 - 25 * len(overdue)) if active_fores else 85
    dims.append(audit_dimension("foreshadow", "伏笔回收", fores_score, 0.8,
                                ("已逾期：%s" % "、".join(overdue[:4])) if overdue else "活跃伏笔 %d 条，未见逾期" % len(active_fores),
                                "逾期伏笔尽快安排回收或明确延期，不要让读者等到忘记。"))

    ledger = chapter.get("ledger") or {}
    if ledger.get("committedAt"):
        ledger_score = 100
        ledger_evidence = "已提交 %d 条事实 / %d 条读者已知" % (
            len(ledger.get("facts") or []), len(ledger.get("readerKnown") or []))
    else:
        ledger_score = 55
        ledger_evidence = "本章尚未提交事实账本"
    dims.append(audit_dimension("ledger", "事实账本", ledger_score, 1.0, ledger_evidence,
                                "写完本章后到「连续性」提交事实，后续章节才不会吃书。"))

    ratio = words / max(1, target)
    quote_pairs = min(text.count("「"), text.count("」")) + min(text.count("“"), text.count("”"))
    dialogue_ratio = quote_pairs / max(1, len(paragraphs))
    pacing_score = 100 - abs(1.0 - ratio) * 35
    if dialogue_ratio < 0.05 or dialogue_ratio > 0.8:
        pacing_score -= 12
    if len(paragraphs) < 3:
        pacing_score -= 8
    dims.append(audit_dimension("pacing", "节奏/篇幅", pacing_score, 0.8,
                                "字数 %d / 目标 %d；段落 %d；对话对 %d" % (words, target, len(paragraphs), quote_pairs),
                                "对照目标字数调整详略；对话过少可把信息改成交锋，过多则补动作与场景。"))

    tail = text[-180:]
    hook_score = 55
    hook_note = "章末缺少可感知的悬念句"
    if re.search(r"[？?！!]", tail):
        hook_score, hook_note = 95, "章末有问句/感叹式钩子"
    elif "……" in tail or "..." in tail:
        hook_score, hook_note = 80, "章末有省略号停顿"
    elif quote_pairs and re.search(r"[」”\"]\s*$", text.rstrip()):
        hook_score, hook_note = 82, "章末以对话收束"
    if any(word in tail for word in ("却", "但是", "突然", "没想到", "竟是", "原来")):
        hook_score = max(hook_score, 88)
        hook_note += "，有转折词"
    dims.append(audit_dimension("hook", "章末钩子", hook_score, 1.0, hook_note,
                                "把结尾落在新问题、反常细节或未完成的动作上，不要总结本章。"))

    opening = text[:180]
    conflict_words = ["突然", "却", "但是", "没想到", "死", "血", "失踪", "秘密", "危机", "逃", "杀", "敲门", "醒来", "反常", "不对劲"]
    conflicts = sum(1 for word in conflict_words if word in opening)
    opening_score = 62 + min(30, conflicts * 12)
    if quote_pairs and opening.count("「") + opening.count("“") > 0:
        opening_score += 6
    if len(paragraphs) and len(re.split(r"[。！？!?]", opening)[0]) > 80:
        opening_score -= 10
    opening_score = max(0, min(100, opening_score))
    dims.append(audit_dimension("opening", "开篇抓力", opening_score, 0.9,
                                "开头 180 字冲突词 %d 个；%s" % (conflicts, opening[:60].replace("\n", " ")),
                                "第一段尽量给异常、动作或对话，少用背景说明。"))

    ai_scan = scan_ai_tone(text)
    ai_score = max(0, 100 - int(ai_scan.get("score") or 0))
    dims.append(audit_dimension("ai-tone", "AI 味", ai_score, 1.0,
                                "命中 %d 处，风险分 %s" % (len(ai_scan.get("hits") or []), ai_scan.get("score", 0)),
                                "进入「质检」看命中并生成段落级改写；不要只看分数。"))

    retention_score = round(hook_score * 0.5 + opening_score * 0.3 + min(100, 55 + conflicts * 15) * 0.2)
    dims.append(audit_dimension("retention", "追读力（启发式）", retention_score, 0.8,
                                "由开篇抓力、章末钩子与冲突词估算，不是模型评分",
                                "把“下一章为什么值得看”写成一个具体问题或未兑现的承诺。"))

    pov = str((chapter.get("contract") or {}).get("pov") or "").strip()
    if pov:
        pov_score = 95 if pov in text else 55
        pov_note = "视角人物 %s %s出现" % (pov, "" if pov in text else "未")
    else:
        pov_score, pov_note = 78, "未设置合同视角人物"
    dims.append(audit_dimension("pov", "视角/人物在场", pov_score, 0.7, pov_note,
                                "在合同里写清视角人物；正文保持同一限知视角。"))

    if 0 < order <= 3:
        golden_score = round(opening_score * 0.4 + hook_score * 0.3 + min(100, 55 + conflicts * 15) * 0.3)
        dims.append(audit_dimension("golden", "黄金三章", golden_score, 1.0,
                                    "前三章开篇抓力 %d / 章末钩子 %d / 冲突词 %d" % (opening_score, hook_score, conflicts),
                                    "前三章优先检查：异常开场、主角目标、第一处兑现和章末问题。"))

    total_weight = sum(d["weight"] for d in dims) or 1
    overall = round(sum(d["score"] * d["weight"] for d in dims) / total_weight)
    bad = [d["label"] for d in dims if d["status"] == "bad"]
    warn = [d["label"] for d in dims if d["status"] == "warn"]
    return {
        "score": overall,
        "grade": audit_grade(overall),
        "summary": "待改项：%s；需关注：%s" % ("、".join(bad) or "无", "、".join(warn) or "无"),
        "dimensions": dims,
        "goldenThree": 0 < order <= 3,
        "generatedAt": now_iso(),
    }


def parse_audit_issues(raw):
    text = (raw or "").strip()
    text = re.sub(r"^```(?:json)?\s*", "", text, flags=re.I)
    text = re.sub(r"\s*```$", "", text)
    start, end = text.find("{"), text.rfind("}")
    candidates = [text]
    if start >= 0 and end > start:
        candidates.append(text[start:end + 1])
    data = None
    for candidate in candidates:
        try:
            data = json.loads(candidate)
            break
        except Exception:
            continue
    if isinstance(data, dict):
        data = data.get("issues") or data.get("problems") or []
    if not isinstance(data, list):
        return []
    issues = []
    for item in data[:12]:
        if not isinstance(item, dict):
            continue
        problem = str(item.get("problem") or item.get("issue") or "").strip()
        if not problem:
            continue
        issues.append({
            "dimension": str(item.get("dimension") or "综合").strip()[:40],
            "severity": str(item.get("severity") or "medium").strip()[:20],
            "problem": problem[:400],
            "evidence": str(item.get("evidence") or "").strip()[:300],
            "suggestion": str(item.get("suggestion") or "").strip()[:400],
        })
    return issues


STYLE_STOP_GRAMS = {"我们", "你们", "他们", "她们", "这个", "那个", "一个", "没有", "不是", "什么", "自己", "就是", "还是", "然后", "因为", "所以", "但是", "可以", "已经", "只是", "如果", "这样", "那么", "起来", "出来", "下去", "过来"}


def analyze_style_text(text):
    """从作者样本提取可解释的节奏/用词指标；不判断作品好坏。"""
    text = text or ""
    paragraphs = split_paragraphs(text)
    sentences = [s.strip() for s in re.split(r"(?<=[。！？!?])|\n+", text) if s.strip()]
    lengths = [count_words(s) for s in sentences] or [0]
    quoted = re.findall(r"「[^」]{0,300}」|“[^”]{0,300}”|\"[^\"]{0,300}\"", text)
    tokens = [t for t in tokenize_zh(text) if t not in STYLE_STOP_GRAMS and len(t) >= 2]
    common = Counter(tokens).most_common(10)
    chars = max(1, len(text))
    metrics = {
        "chars": len(text),
        "paragraphs": len(paragraphs),
        "sentences": len(sentences),
        "avgSentence": round(sum(lengths) / max(1, len(lengths)), 1),
        "maxSentence": max(lengths) if lengths else 0,
        "dialogueCharsRatio": round(sum(len(x) for x in quoted) / chars, 2),
        "dialogueParagraphRatio": round(len([p for p in paragraphs if ("「" in p or "“" in p or '"' in p)]) / max(1, len(paragraphs)), 2),
        "questionMarks": text.count("？") + text.count("?"),
        "exclamationMarks": text.count("！") + text.count("!"),
        "emDashes": text.count("——"),
        "ellipses": text.count("……") + text.count("..."),
        "topTerms": ["%s×%d" % (term, count) for term, count in common],
    }
    rules = []
    if metrics["avgSentence"] <= 14:
        rules.append("句长偏短：保持快节奏，但适当用一两个长句拉开呼吸。")
    elif metrics["avgSentence"] >= 30:
        rules.append("句长偏长：检查长句是否承载了太多动作，必要时拆句。")
    else:
        rules.append("句长居中：长短句交替，关键处用短句落点。")
    if metrics["dialogueCharsRatio"] >= 0.35:
        rules.append("对话占比高：让人物交锋推进信息，但每段对话后补动作/反应。")
    elif metrics["dialogueCharsRatio"] <= 0.08:
        rules.append("对话占比低：叙述偏重，检查是否缺人物声音与现场反应。")
    if metrics["emDashes"] + metrics["ellipses"] >= 3:
        rules.append("破折号/省略号偏多：用动作停顿替代，避免把标点当节奏拐杖。")
    if metrics["topTerms"]:
        rules.append("高频词：" + "、".join(metrics["topTerms"][:6]) + "；检查是否是无意重复。")
    analysis = "样本 %d 字，平均句长 %.1f 字，对话字符占比 %.0f%%。%s" % (
        len(text), metrics["avgSentence"], metrics["dialogueCharsRatio"] * 100, " ".join(rules[:3]))
    return {"metrics": metrics, "rules": rules[:8], "analysis": analysis}


def parse_style_result(raw):
    cleaned = (raw or "").strip()
    cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned, flags=re.I)
    cleaned = re.sub(r"\s*```$", "", cleaned)
    start, end = cleaned.find("{"), cleaned.rfind("}")
    data = None
    for candidate in [cleaned] + ([cleaned[start:end + 1]] if start >= 0 and end > start else []):
        try:
            data = json.loads(candidate)
            break
        except Exception:
            continue
    if not isinstance(data, dict):
        return {"rules": [], "voice": "", "banned": []}
    rules = [str(x).strip() for x in (data.get("rules") or []) if str(x).strip()][:12]
    banned = [str(x).strip() for x in (data.get("banned") or []) if str(x).strip()][:20]
    return {"rules": rules, "voice": str(data.get("voice") or "").strip()[:600], "banned": banned}


def split_tags(text):
    return [x.strip() for x in re.split(r"[,，、/／;；]+", text or "") if x.strip()]


def parse_market_entries(text, default_platform=""):
    entries = []
    for line in (text or "").splitlines():
        line = line.strip()
        if not line:
            continue
        parts = [p.strip() for p in re.split(r"[｜|]", line)]
        title = parts[0][:120]
        if not title:
            continue
        platform = (parts[1] if len(parts) > 1 and parts[1] else default_platform)[:60]
        tags = split_tags(parts[2] if len(parts) > 2 else "")
        hook = (parts[3] if len(parts) > 3 else "")[:240]
        entries.append({"title": title, "platform": platform, "tags": tags[:12], "hook": hook})
        if len(entries) >= 300:
            break
    return entries


def build_market_report(entries):
    tags = Counter()
    platforms = Counter()
    for entry in entries:
        tags.update(entry.get("tags") or [])
        if entry.get("platform"):
            platforms[entry["platform"]] += 1
    top_tags = [{"tag": tag, "count": count} for tag, count in tags.most_common(12)]
    summary = "样本 %d 条；常见标签：%s" % (
        len(entries), "、".join("%s×%d" % (x["tag"], x["count"]) for x in top_tags[:6]) or "无")
    return {
        "entryCount": len(entries),
        "topTags": top_tags,
        "tagCounts": dict(tags),
        "platformCounts": dict(platforms),
        "summary": summary,
    }


def deconstruct_project(project):
    chapters = sorted(
        [c for c in DB["chapters"] if c.get("projectId") == project["id"]],
        key=lambda c: c.get("order", 0))
    texts = [c.get("content") or "" for c in chapters]
    all_text = "\n\n".join(texts)
    style = analyze_style_text(all_text)
    rows = []
    hooks = 0
    for chapter in chapters:
        content = chapter.get("content") or ""
        tail = content[-140:].rstrip()
        ending = tail[-24:]
        hook_type = "无"
        if re.search(r"[？?]$", ending):
            hook_type = "问句"
        elif re.search(r"[！!]$", ending):
            hook_type = "感叹"
        elif "……" in ending or "..." in ending:
            hook_type = "省略停顿"
        elif ending.endswith(("」", "”", "\"")):
            hook_type = "对话收束"
        elif any(word in tail for word in ("却", "但是", "突然", "没想到", "竟是", "原来")):
            hook_type = "转折"
        if hook_type != "无":
            hooks += 1
        opening = content[:150].replace("\n", " ")
        conflict_words = ["突然", "却", "但是", "没想到", "死", "血", "失踪", "秘密", "危机", "逃", "杀", "敲门", "醒来"]
        rows.append({
            "chapterId": chapter.get("id"),
            "title": chapter.get("title") or "未命名章节",
            "order": chapter.get("order", 0),
            "words": count_words(content),
            "hookType": hook_type,
            "dialoguePairs": min(content.count("「"), content.count("」")) + min(content.count("“"), content.count("”")),
            "opening": opening,
            "conflictWords": sum(1 for w in conflict_words if w in opening),
            "ending": tail,
        })
    total_words = sum(r["words"] for r in rows)
    avg_words = round(total_words / max(1, len(rows)))
    hook_rate = round(hooks / max(1, len(rows)), 2)
    patterns = [
        {"type": "pacing", "label": "章节长度", "value": "章均 %d 字" % avg_words,
         "note": "长短章差异大时，检查关键章是否被稀释。" if rows and max(r["words"] for r in rows) > avg_words * 2 else "章节长度分布较稳定。"},
        {"type": "hook", "label": "章末钩子率", "value": "%d/%d" % (hooks, len(rows)),
         "note": "低于 50% 时，考虑每章结尾留一个具体问题或未完成动作。" if rows and hook_rate < 0.5 else "大部分章节有可识别的章末钩子。"},
        {"type": "dialogue", "label": "对话字符占比", "value": "%.0f%%" % (style["metrics"]["dialogueCharsRatio"] * 100),
         "note": "对话太少可把设定改成交锋；太多则补动作与现场。"},
        {"type": "terms", "label": "高频词", "value": "、".join(style["metrics"]["topTerms"][:6]) or "无",
         "note": "高频词可能是风格，也可能是无意重复，需结合上下文判断。"},
    ]
    if rows:
        patterns.append({"type": "opening", "label": "抽样开篇冲突词", "value": "%d 个" % sum(r["conflictWords"] for r in rows[:3]),
                         "note": "前三章开篇冲突词越多，通常进入越快；也要避免为冲突而冲突。"})
    model_report = {}
    if style["metrics"]["chars"] == 0:
        summary = "作品还没有正文，先写/导入章节再拆书。"
    else:
        summary = "共 %d 章、%d 字；平均句长 %.1f，章末有钩子 %d 章，常见标签/词：%s" % (
            len(rows), total_words, style["metrics"]["avgSentence"], hooks,
            "、".join(style["metrics"]["topTerms"][:6]) or "无")
    return {
        "generatedAt": now_iso(),
        "metrics": {
            "chapters": len(rows),
            "words": total_words,
            "avgChapterWords": avg_words,
            "hookRate": hook_rate,
            "style": style["metrics"],
        },
        "summary": summary,
        "chapters": rows[:200],
        "patterns": patterns,
        "modelReport": model_report,
    }


def parse_market_model(raw):
    cleaned = (raw or "").strip()
    cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned, flags=re.I)
    cleaned = re.sub(r"\s*```$", "", cleaned)
    start, end = cleaned.find("{"), cleaned.rfind("}")
    data = None
    for candidate in [cleaned] + ([cleaned[start:end + 1]] if start >= 0 and end > start else []):
        try:
            data = json.loads(candidate)
            break
        except Exception:
            continue
    if not isinstance(data, dict):
        return {}
    def str_list(key):
        return [str(x).strip() for x in (data.get(key) or []) if str(x).strip()][:12]
    return {
        "summary": str(data.get("summary") or "").strip()[:800],
        "opportunities": str_list("opportunities"),
        "risks": str_list("risks"),
        "recommendedHooks": str_list("recommendedHooks"),
        "tags": str_list("tags"),
    }

def _export_paragraphs(content):
    return [p.strip() for p in re.split(r"\n\s*\n|\n", content or "") if p.strip()]


def _epub_chapter_xhtml(title, chapter):
    body = ["<h1>%s</h1>" % xml_escape(title)]
    for paragraph in _export_paragraphs(chapter.get("content")):
        body.append("<p>%s</p>" % xml_escape(paragraph))
    return ('<?xml version="1.0" encoding="utf-8"?>'
            '<!DOCTYPE html>'
            '<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="zh-CN" lang="zh-CN">'
            '<head><meta charset="utf-8"/><title>%s</title>'
            '<link rel="stylesheet" type="text/css" href="../styles.css"/></head>'
            '<body>%s</body></html>' % (xml_escape(title), "".join(body)))


def build_bible(project, chapters):
    """设定集（人类可读 Markdown）。参考 inkos / novelWriter 的“设定与正文分离”做法：
    编辑器、合作者拿到这一份就能接手，不必翻整本稿子。"""
    pid = project["id"]
    lines = ["# %s · 设定集" % (project.get("title") or "未命名"), ""]
    if project.get("logline"):
        lines += ["> " + project["logline"], ""]
    meta = []
    if project.get("genre"):
        meta.append("**类型**：" + project["genre"])
    if project.get("targetWords"):
        meta.append("**目标字数**：%s 万" % round(float(project["targetWords"]) / 10000, 1))
    meta.append("**现有章节**：%d 章 / %s 字" % (len(chapters), format(sum(count_words(c.get("content")) for c in chapters), ",")))
    lines += [" · ".join(meta), ""]
    if project.get("styleGuide"):
        lines += ["## 写作总纲", "", project["styleGuide"].strip(), ""]

    style = project.get("styleBible") or {}
    if style.get("voice") or style.get("rules") or style.get("banned"):
        lines += ["## 文风与禁忌", ""]
        if style.get("voice"):
            lines += ["**叙述声音**：" + style["voice"], ""]
        for rule in style.get("rules") or []:
            lines.append("- " + str(rule))
        if style.get("banned"):
            lines.append("- **避免**：" + "、".join(str(x) for x in style["banned"]))
        lines.append("")

    chars = [c for c in DB["characters"] if c.get("projectId") == pid]
    if chars:
        lines += ["## 人物", ""]
        for c in chars:
            lines.append("### %s（%s）" % (c.get("name"), c.get("role") or "角色"))
            lines.append("")
            for label, key in (("身份", "identity"), ("外形", "appearance"), ("性格", "personality"),
                               ("说话方式", "speech"), ("目标", "goal"), ("秘密", "secret"),
                               ("关系", "relationships"), ("弧光", "arc")):
                if (c.get(key) or "").strip():
                    lines.append("- **%s**：%s" % (label, str(c[key]).strip()))
            lines.append("")

    lore = [l for l in DB["lore"] if l.get("projectId") == pid]
    if lore:
        lines += ["## 世界书", ""]
        for entry in sorted(lore, key=lambda x: (x.get("priority", 9), x.get("title") or "")):
            keys = "、".join(entry.get("keywords") or []) or "常驻"
            lines.append("### %s" % entry.get("title"))
            lines.append("")
            lines.append("> 触发：%s%s" % (keys, "（互斥组 %s）" % entry["group"] if entry.get("group") else ""))
            lines.append("")
            lines.append((entry.get("content") or "").strip() or "（空）")
            lines.append("")

    events = sorted([t for t in DB.get("timeline", []) if t.get("projectId") == pid],
                    key=lambda t: (t.get("order", 0) or 0, t.get("createdAt", "")))
    if events:
        lines += ["## 故事时间线", ""]
        for e in events:
            chapter = next((c for c in chapters if c["id"] == e.get("chapterId")), None)
            where = chapter.get("title") if chapter else "未挂章"
            lines.append("- **%s**（%s｜%s）%s" % (
                e.get("title"), e.get("storyTime") or "时间未定", where,
                ("：" + str(e.get("summary") or "").strip()) if e.get("summary") else ""))
        lines.append("")

    fores = [f for f in DB["foreshadows"] if f.get("projectId") == pid]
    if fores:
        lines += ["## 伏笔台账", ""]
        for f in fores:
            status = {"paid": "已回收", "planted": "已埋", "planned": "计划中"}.get(f.get("status"), f.get("status") or "")
            lines.append("- [%s] %s%s" % (status, f.get("title") or f.get("content", "")[:40],
                                          ("：" + str(f.get("note") or "").strip()) if f.get("note") else ""))
        lines.append("")

    outline = [o for o in DB["outline"] if o.get("projectId") == pid]
    if outline:
        lines += ["## 大纲", ""]
        for level, label in (("volume", "卷"), ("arc", "弧"), ("beat", "节拍")):
            rows = sorted([o for o in outline if o.get("level") == level], key=lambda x: x.get("order", 0))
            if not rows:
                continue
            lines.append("### %s" % label)
            lines.append("")
            for o in rows:
                lines.append("- **%s**%s" % (o.get("title"), ("：" + str(o.get("summary") or "").strip()) if o.get("summary") else ""))
            lines.append("")

    lines += ["---", "", "由墨织 InkWeave 导出 · %s" % time.strftime("%Y-%m-%d %H:%M"), ""]
    return "\n".join(lines)


def build_epub(project, chapters):
    title = project.get("title") or "未命名"
    book_id = "urn:uuid:" + str(uuid.uuid4())
    modified = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    manifest = ['<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>',
                '<item id="css" href="styles.css" media-type="text/css"/>']
    spine, nav_items, chapter_files = [], [], []
    for index, chapter in enumerate(chapters, 1):
        item_id = "ch%d" % index
        href = "text/ch%03d.xhtml" % index
        manifest.append('<item id="%s" href="%s" media-type="application/xhtml+xml"/>' % (item_id, href))
        spine.append('<itemref idref="%s"/>' % item_id)
        nav_items.append('<li><a href="%s">%s</a></li>' % (href, xml_escape(chapter.get("title") or "未命名章节")))
        chapter_files.append((href, _epub_chapter_xhtml(chapter.get("title") or "未命名章节", chapter)))
    opf = ('<?xml version="1.0" encoding="utf-8"?>'
           '<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid">'
           '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">'
           '<dc:identifier id="bookid">%s</dc:identifier><dc:title>%s</dc:title>'
           '<dc:language>zh-CN</dc:language><meta property="dcterms:modified">%s</meta>'
           '</metadata><manifest>%s</manifest><spine>%s</spine></package>'
           % (xml_escape(book_id), xml_escape(title), modified, "".join(manifest), "".join(spine)))
    nav = ('<?xml version="1.0" encoding="utf-8"?>'
           '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="zh-CN" lang="zh-CN">'
           '<head><meta charset="utf-8"/><title>目录</title></head><body>'
           '<nav epub:type="toc"><h1>目录</h1><ol>%s</ol></nav></body></html>' % "".join(nav_items))
    css = "body{font-family:serif;line-height:1.8;margin:5%;}h1{font-size:1.4em;margin:1.2em 0;}p{text-indent:2em;margin:.5em 0;}"
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("mimetype", "application/epub+zip", compress_type=zipfile.ZIP_STORED)
        archive.writestr("META-INF/container.xml", '<?xml version="1.0" encoding="UTF-8"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
        archive.writestr("OEBPS/content.opf", opf, compress_type=zipfile.ZIP_DEFLATED)
        archive.writestr("OEBPS/nav.xhtml", nav, compress_type=zipfile.ZIP_DEFLATED)
        archive.writestr("OEBPS/styles.css", css, compress_type=zipfile.ZIP_DEFLATED)
        for href, html in chapter_files:
            archive.writestr("OEBPS/" + href, html, compress_type=zipfile.ZIP_DEFLATED)
    return buffer.getvalue()


def build_docx(project, chapters, template="submission"):
    """投稿级 docx：A4、宋体小四、1.5 倍行距、首行缩进两字符、章前分页。"""
    submission = template != "plain"

    def paragraph(text, style="", keep_indent=True):
        ppr = ['<w:pPr>']
        if style:
            ppr.append('<w:pStyle w:val="%s"/>' % style)
            # Word 对“样式里的 pageBreakBefore”继承不稳定，章标题直接写进段落，
            # 保证每章都从新页开始（否则第二、三章会挤在同一页）。
            if style == "IWHeading1":
                ppr.append('<w:pageBreakBefore/>')
        ppr.append('<w:spacing w:line="360" w:lineRule="auto"/>')
        if submission and not style:
            ppr.append('<w:ind w:firstLine="480" w:firstLineChars="200"/>')
        ppr.append('</w:pPr>')
        return '<w:p>%s<w:r><w:t xml:space="preserve">%s</w:t></w:r></w:p>' % (
            "".join(ppr) if (style or (submission and keep_indent)) else "", xml_escape(text))

    body = []
    if submission:
        body.append(paragraph(project.get("title") or "未命名", "IWTitle"))
        if project.get("logline"):
            body.append(paragraph(project["logline"], "IWSubtitle"))
        meta = "作者：%s" % (project.get("author") or "（请填写）")
        words = sum(count_words(c.get("content")) for c in chapters)
        meta += "　｜　全稿约 %s 字　｜　%d 章" % ("{:,}".format(words), len(chapters))
        body.append(paragraph(meta, "IWMeta"))
    else:
        body.append(paragraph(project.get("title") or "未命名", "IWTitle"))
        if project.get("logline"):
            body.append(paragraph(project["logline"]))
    for chapter in chapters:
        body.append(paragraph(chapter.get("title") or "未命名章节", "IWHeading1"))
        for line in _export_paragraphs(chapter.get("content")):
            body.append(paragraph(line))
    document = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
                '<w:body>%s<w:sectPr><w:pgSz w:w="11906" w:h="16838"/>'
                '<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" '
                'w:header="851" w:footer="992" w:gutter="0"/></w:sectPr></w:body></w:document>'
                % "".join(body))
    styles = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
              '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
              '<w:docDefaults><w:rPrDefault><w:rPr>'
              '<w:rFonts w:ascii="Times New Roman" w:eastAsia="宋体" w:hAnsi="Times New Roman"/>'
              '<w:sz w:val="24"/><w:szCs w:val="24"/><w:lang w:val="en-US" w:eastAsia="zh-CN"/>'
              '</w:rPr></w:rPrDefault><w:pPrDefault><w:pPr>'
              '<w:spacing w:line="360" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>'
              '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/>'
              '<w:pPr><w:spacing w:line="360" w:lineRule="auto"/><w:ind w:firstLine="480" w:firstLineChars="200"/>'
              '<w:jc w:val="both"/></w:pPr><w:rPr><w:sz w:val="24"/></w:rPr></w:style>'
              '<w:style w:type="paragraph" w:styleId="IWTitle"><w:name w:val="IW Title"/><w:basedOn w:val="Normal"/>'
              '<w:pPr><w:spacing w:before="2400" w:after="480" w:line="360" w:lineRule="auto"/>'
              '<w:ind w:firstLine="0" w:firstLineChars="0"/><w:jc w:val="center"/></w:pPr>'
              '<w:rPr><w:rFonts w:eastAsia="黑体"/><w:b/><w:sz w:val="44"/></w:rPr></w:style>'
              '<w:style w:type="paragraph" w:styleId="IWSubtitle"><w:name w:val="IW Subtitle"/><w:basedOn w:val="Normal"/>'
              '<w:pPr><w:spacing w:after="240"/><w:ind w:firstLine="0" w:firstLineChars="0"/><w:jc w:val="center"/></w:pPr>'
              '<w:rPr><w:sz w:val="24"/></w:rPr></w:style>'
              '<w:style w:type="paragraph" w:styleId="IWMeta"><w:name w:val="IW Meta"/><w:basedOn w:val="Normal"/>'
              '<w:pPr><w:ind w:firstLine="0" w:firstLineChars="0"/><w:jc w:val="center"/></w:pPr>'
              '<w:rPr><w:color w:val="444444"/><w:sz w:val="21"/></w:rPr></w:style>'
              '<w:style w:type="paragraph" w:styleId="IWHeading1"><w:name w:val="IW Heading 1"/><w:basedOn w:val="Normal"/>'
              '<w:pPr><w:pageBreakBefore/><w:spacing w:before="240" w:after="360" w:line="360" w:lineRule="auto"/>'
              '<w:ind w:firstLine="0" w:firstLineChars="0"/><w:jc w:val="center"/><w:outlineLvl w:val="0"/></w:pPr>'
              '<w:rPr><w:rFonts w:eastAsia="黑体"/><w:b/><w:sz w:val="32"/></w:rPr></w:style>'
              '</w:styles>')
    now = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    core = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" '
            'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" '
            'xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">'
            '<dc:title>%s</dc:title><dc:creator>%s</dc:creator><cp:lastModifiedBy>InkWeave</cp:lastModifiedBy>'
            '<dcterms:created xsi:type="dcterms:W3CDTF">%s</dcterms:created>'
            '<dcterms:modified xsi:type="dcterms:W3CDTF">%s</dcterms:modified></cp:coreProperties>'
            % (xml_escape(project.get("title") or "未命名"), xml_escape(project.get("author") or "InkWeave"), now, now))
    # 用 Word 原生生成的最小包做骨架：settings / theme / fontTable / docProps 齐全，
    # Word 才会真正载入 styles.xml（只有 document+styles 的极简包会被 Word 静默降级成正文）。
    template_path = os.path.join(BASE_DIR, "assets", "docx-template.zip")
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        if os.path.exists(template_path):
            with zipfile.ZipFile(template_path) as skeleton:
                for name in skeleton.namelist():
                    if name in ("word/document.xml", "word/styles.xml", "docProps/core.xml"):
                        continue
                    archive.writestr(name, skeleton.read(name))
        archive.writestr("word/document.xml", document)
        archive.writestr("word/styles.xml", styles)
        archive.writestr("docProps/core.xml", core)
    return buffer.getvalue()


VALID_SKILL_MODES = {"continue", "chapter", "polish", "rewrite", "expand", "summary", "volume", "outline", "consistency", "character", "foreshadow", "title"}


def normalize_skill_steps(raw):
    steps = []
    if not isinstance(raw, list):
        return steps
    for item in raw[:6]:
        if not isinstance(item, dict):
            continue
        mode = str(item.get("mode") or "continue").strip()
        if mode not in VALID_SKILL_MODES:
            mode = "continue"
        instruction = str(item.get("instruction") or "").strip()[:4000]
        label = str(item.get("label") or instruction[:20] or "步骤").strip()[:60]
        try:
            target = max(100, min(8000, int(item.get("targetChars") or 1200)))
        except (TypeError, ValueError):
            target = 1200
        check = str(item.get("check") or "audit").strip()
        if check not in ("audit", "deslop", "gate", "none"):
            check = "audit"
        try:
            min_score = int(item.get("minScore") or 55)
        except (TypeError, ValueError):
            min_score = 55
        try:
            max_score = int(item.get("maxScore") or 55)
        except (TypeError, ValueError):
            max_score = 55
        steps.append({
            "label": label,
            "agent": str(item.get("agent") or "").strip()[:40],
            "mode": mode,
            "templateId": str(item.get("templateId") or "").strip()[:80],
            "instruction": instruction,
            "targetChars": target,
            "check": check,
            "strict": bool(item.get("strict")),
            "minScore": min_score,
            "maxScore": max_score,
        })
    return steps


def run_skill_check(step, text, chapter):
    check = step.get("check") or "audit"
    if not text.strip():
        return {"type": check, "passed": False, "score": 0, "summary": "步骤没有输出"}
    if check == "none":
        return {"type": "none", "passed": True, "score": None, "summary": "不检查"}
    if check == "deslop":
        scan = scan_ai_tone(text)
        max_score = int(step.get("maxScore") or 55)
        return {"type": "deslop", "passed": scan["score"] <= max_score, "score": scan["score"],
                "summary": "AI 味风险 %d（上限 %d）" % (scan["score"], max_score)}
    if check == "gate":
        gate = run_chapter_gate({**chapter, "content": text})
        return {"type": "gate", "passed": bool(gate["passed"]), "score": None,
                "summary": "合同：%d 通过 / %d 待确认 / %d 未通过" % (
                    gate["summary"]["pass"], gate["summary"]["warn"], gate["summary"]["fail"])}
    audit = audit_chapter_local({**chapter, "content": text}, find_project(chapter.get("projectId")))
    min_score = int(step.get("minScore") or 55)
    return {"type": "audit", "passed": audit["score"] >= min_score, "score": audit["score"],
            "summary": "本地体检 %d（下限 %d）" % (audit["score"], min_score)}


def record_word_snapshot(pid):
    """每次章节内容变化后，记录项目当日总字数，供写作统计使用。"""
    project = find_project(pid)
    if not project:
        return
    total = sum(count_words(c.get("content")) for c in DB["chapters"] if c.get("projectId") == pid)
    today = time.strftime("%Y-%m-%d")
    history = project.setdefault("history", [])
    if history and history[-1].get("date") == today:
        history[-1]["words"] = total
    else:
        history.append({"date": today, "words": total})
    project["history"] = history[-365:]


# --------------------------------------------------------------------------
# 演示数据：一本可以直接玩的样书
# --------------------------------------------------------------------------
SEED_CH1 = """雨是子时落下来的。

沈砚跪在灵前，膝下的青砖沁着凉。父亲的棺木停在堂屋正中，头前七盏长明灯，一盏也不能灭。这是规矩。

他数过很多遍。从左到右，一、二、三、四、五、六。第七盏是空的。

父亲咽气前抓着他的手腕，说了一句没头没尾的话：「别点第七盏。」

那时灯楼刚敲过三更。父亲的手烫得像一块从炉膛里掉出来的炭，说完就松了，眼睛却没有闭上。沈砚替他把眼皮合上，指腹触到一点湿。他没敢细想那是不是泪。

雨声里混进别的动静。极轻，像有人隔着门板，用指甲一下一下地刮。

沈砚没有回头。

守灵的规矩里写着：头七之夜，听见什么都不要应。应了，就是替死人开口。

他低头添了一根灯芯。火苗晃了晃，把他投在墙上的影子拉得很长。

影子旁边，多了一道更长的。

那道影子没有动。沈砚也没有动。堂屋里只剩下雨、火苗，和某种被刻意放轻的呼吸。

「沈家的。」一个声音在门外说，「灯楼的，来查灯籍。」

声音很年轻，是个女子。

沈砚这才回头。门不知何时开了一条缝，缝里站着个披蓑衣的人，斗笠压得很低，只露出半张脸和一段被雨水打湿的下颌。她手里提着一盏小小的白灯笼，灯面上没有字。

「头七未过，查什么灯籍？」沈砚问。

「就是因为没过，才要查。」她把白灯笼往门里递了递。灯光照过门槛，在地上铺开一小片冷白，「你父亲的名字，今夜亥时，在灯册上亮了。」

沈砚的手指停在灯芯上。

灯册上亮名，是死人点灯的意思。

可父亲已经死了。

「谁点的？」他听见自己问。

门外的女子沉默了一息，才说：「不知道。所以我来看看，第七盏灯，是不是空的。」

雨声忽然大了。"""

SEED_SUMMARY = (
    "头七守灵夜，沈砚谨遵父亲遗言，没有点第七盏长明灯。灯楼守灯人苏晚灯冒雨到访，"
    "告知他父亲的名字今夜亥时在灯册上“亮”了——那是死人才会有的征兆。苏晚灯追问第七盏灯是否为空，章末留下悬念。"
)

SEED_CH2_OUTLINE = (
    "沈砚随苏晚灯进入灯楼，借口核对灯籍，想查父亲的名字。他在灯册上发现父亲的名字早已被朱笔勾过，"
    "勾名的日期却是三年前。苏晚灯阻止他继续翻页，只肯透露“灯册不会错，错的是写字的人”。"
    "老周在灯楼外等他，提到二十年前的灰潮也有人这样查过灯籍，那个人后来再没出现过。"
)


def seed_demo():
    pid = new_id("p_")
    now = now_iso()
    cid1, cid2, cid3 = new_id("c_"), new_id("c_"), new_id("c_")
    history = []
    stamp = time.time()
    for offset, total in [(6, 120), (5, 260), (4, 380), (3, 470), (2, 540), (1, 600), (0, 629)]:
        history.append({"date": time.strftime("%Y-%m-%d", time.localtime(stamp - offset * 86400)), "words": total})
    project = {
        "id": pid,
        "title": "长夜燃灯",
        "genre": "东方玄幻 · 悬疑",
        "logline": "边境小城的更夫之子，在替亡父守灵的第七夜，发现每盏长明灯里都封着一个不该死的名字。",
        "styleGuide": (
            "冷峻克制的第三人称限知视角；多用短句与白描，少用形容词堆叠；"
            "恐怖感来自规则与分寸，而不是血浆；每章结尾必须留一个具体、可追问的钩子。"
        ),
        "history": history,
        "createdAt": now,
        "updatedAt": now,
    }
    chapters = [
        {
            "id": cid1, "projectId": pid, "title": "第一章 第七夜", "volume": "卷一 · 灯灭之夜",
            "order": 1, "outline": "头七守灵。沈砚遵守父亲遗言，不点第七盏灯。苏晚灯雨夜到访，告知其父在灯册上“亮名”。",
            "content": SEED_CH1, "summary": SEED_SUMMARY, "status": "done", "updatedAt": now,
        },
        {
            "id": cid2, "projectId": pid, "title": "第二章 灯册", "volume": "卷一 · 灯灭之夜",
            "order": 2, "outline": SEED_CH2_OUTLINE, "content": "", "summary": "", "status": "draft", "updatedAt": now,
        },
        {
            "id": cid3, "projectId": pid, "title": "第三章 巡灯使", "volume": "卷一 · 灯灭之夜",
            "order": 3, "outline": "巡灯使裴无咎登门，温和地询问第七盏灯为何不点，并邀请沈砚入巡灯司“点灯名册”。",
            "content": "", "summary": "", "status": "draft", "updatedAt": now,
        },
    ]
    chars = [
        {
            "id": new_id("h_"), "projectId": pid, "name": "沈砚", "role": "主角", "age": "十九",
            "identity": "更夫之子，替父亲守灵",
            "appearance": "瘦高，眉骨深，右手虎口有一道旧烫伤。",
            "personality": "沉默，记性极好，认死理；怕火，却守着一屋子的灯。",
            "speech": "句子很短，答非所问时更短。极少用感叹词。",
            "goal": "查清父亲真正的死因，以及灯册上那个被提前勾掉的名字。",
            "secret": "他能听见灯芯里的低语，但从未告诉任何人。",
            "relationships": "父亲沈守拙（已故）；苏晚灯（戒备又依赖）；老周（父辈旧识）。",
            "arc": "从“守规矩的人”变成“改规矩的人”。",
            "color": "#c9a227",
        },
        {
            "id": new_id("h_"), "projectId": pid, "name": "苏晚灯", "role": "女主 / 引路人", "age": "二十二",
            "identity": "灯楼守灯人，掌白灯笼",
            "appearance": "素青短打，腕上一道旧疤，常年被袖子遮住。",
            "personality": "冷静，守规矩到近乎冷酷，却会为不相干的人绕远路。",
            "speech": "爱用“规矩”二字，陈述句，从不说“我保证”。",
            "goal": "守住灯楼，也守住自己不肯说出口的那段旧事。",
            "secret": "她的名字也曾出现在灯册上，又被划去。",
            "relationships": "与裴无咎是旧识；对沈砚既监视又心软。",
            "arc": "从“守灯人”到“点灯人”。",
            "color": "#6ea8a0",
        },
        {
            "id": new_id("h_"), "projectId": pid, "name": "老周", "role": "配角", "age": "五十八",
            "identity": "更夫，沈守拙的旧搭档",
            "appearance": "驼背，缺一颗门牙，腰间常年挂着一只旧酒壶。",
            "personality": "市侩，胆小，重情义；嘴上没把门，关键处却守得住。",
            "speech": "絮叨，爱打岔，喜欢用“我跟你说”。",
            "goal": "把二十年前那件事烂在肚子里，平安养老。",
            "secret": "二十年前灰潮那夜，他替沈守拙做过一件亏心事。",
            "relationships": "沈砚的半个长辈；对灯楼又怕又敬。",
            "arc": "从逃避到作证。",
            "color": "#8c7b66",
        },
        {
            "id": new_id("h_"), "projectId": pid, "name": "裴无咎", "role": "反派 / 巡灯使", "age": "三十余",
            "identity": "巡灯司巡灯使，掌点灯名册",
            "appearance": "白衣，眉目温和，笑起来眼尾有细纹，手上不沾灯油。",
            "personality": "有礼，耐心，从不发怒；把人命当成账目上的一个数字。",
            "speech": "措辞讲究，喜欢用反问，句末常带“可好”。",
            "goal": "完成三年一度的点灯名册，把那盏不该亮的灯，重新按灭。",
            "secret": "他并非活人，而是被点名的第一个“守灯者”。",
            "relationships": "与苏晚灯有旧约；视沈砚为新的变量。",
            "arc": "从执灯者到灯中之物。",
            "color": "#9b6a6a",
        },
    ]
    for c in chars:
        c.setdefault("relations", [])
    char_by_name = {c["name"]: c["id"] for c in chars}

    def link(src, dst, kind, strength, note=""):
        src["relations"].append({
            "targetId": char_by_name[dst],
            "type": kind,
            "strength": strength,
            "note": note,
        })

    link(chars[0], "苏晚灯", "盟友", 3, "互相试探的同盟，谁也不肯先交底")
    link(chars[0], "裴无咎", "敌对", 4, "巡灯使盯上了沈家的第七盏灯")
    link(chars[0], "老周", "其他", 2, "父辈旧识，半个长辈")
    link(chars[1], "裴无咎", "敌对", 4, "旧识，也是旧约的另一方")
    link(chars[1], "老周", "其他", 1, "灯楼与更夫之间的传话人")

    lore = [
        {
            "id": new_id("l_"), "projectId": pid, "category": "规则", "title": r"长明灯制", "alwaysOn": True, "priority": 1,
            "keywords": ["长明灯", "点灯", "灯灭", "灯楼"],
            "content": "城中每户门前一盏长明灯，灯灭则人亡。灯楼掌总灯，每夜三更正点灯一次。点灯须以名入册，名在灯在。头七之夜，亡者灯不可灭，亦不可增点第七盏。",
        },
        {
            "id": new_id("l_"), "projectId": pid, "category": "地点", "title": "灯楼", "alwaysOn": False, "priority": 2,
            "keywords": ["灯楼", "九层", "总灯"],
            "content": "城北九层砖塔，一层一盏总灯，九层供的是“无名灯”。守灯人常住三层。楼内不许见明火以外的光，所以夜里上灯楼要提白灯笼。",
        },
        {
            "id": new_id("l_"), "projectId": pid, "category": "物品", "title": "灯册", "alwaysOn": False, "priority": 1,
            "keywords": ["灯册", "灯籍", "朱笔", "勾名", "名册"],
            "content": "灯楼的点灯名册，记全城人名与灯位。朱笔勾名表示“已点”，墨笔划去表示“不再点”。被墨划掉的名字，按理说不会再亮。",
        },
        {
            "id": new_id("l_"), "projectId": pid, "category": "规则", "title": "守灵七日", "alwaysOn": False, "priority": 2,
            "keywords": ["头七", "守灵", "回魂", "规矩"],
            "content": "亡者头七，家中长明灯连点七夜。守灵人不得应门外之声，不得回头，不得数灯超过六盏。应声者替亡者开口，回头者替亡者认路。",
        },
        {
            "id": new_id("l_"), "projectId": pid, "category": "势力", "title": "巡灯司", "alwaysOn": False, "priority": 3,
            "keywords": ["巡灯司", "巡灯使", "州府", "点灯名册"],
            "content": "直属州府的衙门，掌三年一度的“点灯名册”。巡灯使每三年一换，换任时要烧掉上一本名册，只留最后一页。",
        },
        {
            "id": new_id("l_"), "projectId": pid, "category": "历史", "title": "灰潮", "alwaysOn": False, "priority": 3,
            "keywords": ["灰潮", "二十年前", "半城灯灭"],
            "content": "二十年前，灰潮过境，半城灯灭，死者在名册上被整页撕去。官面上的说法是瘟疫。活下来的人，都不愿提那一年冬天。",
        },
    ]
    outline = [
        {"id": new_id("o_"), "projectId": pid, "level": "volume", "parentId": "", "order": 1,
         "title": "卷一 · 灯灭之夜", "summary": "沈砚的父亲在头七前夜暴亡，第七盏灯空着。沈砚追查灯册，第一次触到灯楼的规则，卷末第一次亲手点灯。"},
        {"id": new_id("o_"), "projectId": pid, "level": "arc", "parentId": "", "order": 1,
         "title": "头七七日", "summary": "守灵七日，沈砚在规矩与真相之间反复试探，与苏晚灯建立脆弱的同盟。"},
        {"id": new_id("o_"), "projectId": pid, "level": "beat", "parentId": "", "order": 1,
         "title": "第七夜", "summary": "苏晚灯夜访，告知父亲在灯册上亮名。"},
        {"id": new_id("o_"), "projectId": pid, "level": "beat", "parentId": "", "order": 2,
         "title": "灯册勾名", "summary": "父亲的名字三年前就被朱笔勾过，老周提起二十年前的旧事。"},
        {"id": new_id("o_"), "projectId": pid, "level": "beat", "parentId": "", "order": 3,
         "title": "巡灯使登门", "summary": "裴无咎出现，邀请沈砚入巡灯司，第七盏灯的秘密被摆上台面。"},
    ]
    fores = [
        {"id": new_id("f_"), "projectId": pid, "title": "别点第七盏", "setup": "父亲临终遗言，第七盏灯始终空着。",
         "payoff": "第七盏灯封的是父亲自己的名字，点亮即“替死”。", "status": "planted",
         "setupChapterId": cid1, "payoffChapterId": "",
         "plantedChapter": "第一章 第七夜", "payoffChapter": "卷一末", "notes": "全书最大钩子，回收时要与“灯灭则人亡”规则冲突一次。"},
        {"id": new_id("f_"), "projectId": pid, "title": "苏晚灯腕上的旧疤", "setup": "她从不挽袖，白灯笼只提左手。",
         "payoff": "疤是当年点名时被灯油烫的，她的名字曾被划去。", "status": "planned",
         "setupChapterId": cid2, "payoffChapterId": "",
         "plantedChapter": "第二章 灯册", "payoffChapter": "卷二", "notes": "先让沈砚看见一次，再让苏晚灯主动遮一次。"},
        {"id": new_id("f_"), "projectId": pid, "title": "灯册上被墨涂掉的一行", "setup": "第二章翻册时看见一行被墨涂死的名字，边缘露出一个“沈”字。",
         "payoff": "那是沈守拙三年前替儿子划掉的——沈砚本来该在册上。", "status": "planned",
         "setupChapterId": cid2, "payoffChapterId": "",
         "plantedChapter": "第二章 灯册", "payoffChapter": "卷三", "notes": "与主角“能听见灯语”的能力同源。"},
        {"id": new_id("f_"), "projectId": pid, "title": "老周的旧酒壶", "setup": "酒壶从不离身，壶底刻着巡灯司的记号。",
         "payoff": "二十年前灰潮，老周是巡灯司的杂役，替沈守拙偷过一页名册。", "status": "planned",
         "setupChapterId": cid2, "payoffChapterId": "",
         "plantedChapter": "第二章 灯册", "payoffChapter": "卷二", "notes": "老周的酒壶是物证，不要过早解释。"},
        {"id": new_id("f_"), "projectId": pid, "title": "白灯笼的灯芯", "setup": "苏晚灯的白灯笼灯芯比常灯短一截，她每夜都要换。",
         "payoff": "白灯笼烧的是她自己的灯位，短一截是她在给自己倒计时。", "status": "planted",
         "setupChapterId": cid2, "payoffChapterId": cid3,
         "plantedChapter": "第二章 灯册", "payoffChapter": "第三章 巡灯使", "notes": "第三章就要兑现一次小回收，给读者一个“账是有人记的”信号。"},
    ]
    DB["projects"].append(project)
    DB["chapters"].extend(chapters)
    DB["characters"].extend(chars)
    DB["lore"].extend(lore)
    DB["outline"].extend(outline)
    DB["foreshadows"].extend(fores)


# --------------------------------------------------------------------------
# 上下文编排（这是本软件的核心差异点）
# --------------------------------------------------------------------------
SYSTEM_PROMPT = (
    "你是一位资深中文网络小说作家，正在与作者协作完成一部长篇小说。"
    "你的文字具体、有画面感、节奏明快，避免空泛抒情、排比堆砌和“AI 腔”。"
    "严格遵守已给出的人物设定、世界观规则与既有情节，不擅自改动既定事实，不新增未授权的金手指。"
    "只输出正文或作者要求的格式，不要解释、不要寒暄、不要复述任务。"
)


def mode_instruction(mode, target, has_selection):
    table = {
        "continue": "承接【当前正文】的最后一句，自然续写约 %d 字。不要重复已有内容，不要另起标题，保持视角与语感一致。结尾留一个具体的钩子。" % target,
        "chapter": "根据【本章章纲】写完整的一章，约 %d 字。用场景与对话推进，不要写成梗概；章末落在钩子上。" % target,
        "polish": "润色【需要处理的文字】：保留原意、人物口吻与信息量，收紧冗词，增强画面与节奏。只输出润色后的文字。",
        "rewrite": "改写【需要处理的文字】：换一种叙述策略（如改换视角、调整句序、增加感官细节），保留核心事实与人物关系。只输出改写后的文字。",
        "expand": "扩写【需要处理的文字】：补足动作、环境与心理的细节，使篇幅约为原来的两倍，不添加新的事实性设定。只输出扩写后的文字。",
        "summary": "用 150 字以内概括【当前正文】的关键事件、人物状态变化、新出现或回收的伏笔。只输出摘要正文。",
        "volume": "根据【本卷各章摘要】写一段 200-300 字的卷级回顾：本卷主线推进、关键转折、人物状态变化、已回收与仍悬置的伏笔。只输出回顾正文，不要分点、不要标题。",
        "outline": "为接下来的一卷/若干章设计章纲，输出 5-8 条，每条一行，格式为“标题｜一句话事件｜本章埋设或回收的伏笔”。要推进主线，不要原地打转。",
        "character": "基于现有故事，设计一个有欲望、有缺陷、有秘密的配角。输出字段：姓名、身份、外貌、性格、说话方式、目标、秘密、与主角的关系、可回收的伏笔。",
        "consistency": "检查【前情摘要】与【当前正文】的一致性，逐条列出问题，格式为“类别｜问题｜依据”。类别限定为：人物、时间线、设定、伏笔。没有问题的类别不要硬凑。",
        "foreshadow": "基于已有章节与未回收伏笔，提出 3 个可以立刻埋设的新伏笔，每条包含：埋设方式、预期回收点、可能的误导方向。",
        "title": "为本章拟 5 个标题，风格与已有章节标题一致，每个不超过 12 个字，只输出标题列表。",
    }
    return table.get(mode, table["continue"])


def estimate_chars(messages):
    return sum(len(m.get("content", "")) for m in messages)


SEARCH_TYPES = {
    "chapter": "正文",
    "character": "人物",
    "lore": "设定",
    "foreshadow": "伏笔",
    "material": "素材",
}


def tokenize_zh(text):
    """中文二元组 + 英文/数字词；零依赖，用于本地 BM25。"""
    text = (text or "").lower()
    tokens = []
    for run in re.findall(r"[a-z0-9]+|[\u4e00-\u9fff]+", text):
        if run[0].isascii():
            tokens.append(run)
        elif len(run) == 1:
            tokens.append(run)
        else:
            tokens.extend(run[i:i + 2] for i in range(len(run) - 1))
    return tokens


def make_snippet(text, query_tokens, width=150):
    flat = re.sub(r"\s+", " ", text or "").strip()
    if not flat:
        return ""
    pos = -1
    for token in query_tokens:
        found = flat.find(token)
        if found >= 0:
            pos = found
            break
    if pos < 0:
        return flat[:width] + ("……" if len(flat) > width else "")
    start = max(0, pos - 50)
    end = min(len(flat), start + width)
    return ("……" if start > 0 else "") + flat[start:end] + ("……" if end < len(flat) else "")


def build_search_docs(project_id, type_filter=None, exclude_chapter_id=None, before_order=None):
    docs = []
    chapters = sorted([c for c in DB["chapters"] if c.get("projectId") == project_id],
                      key=lambda c: c.get("order", 0))
    for c in chapters:
        if c.get("id") == exclude_chapter_id:
            continue
        if before_order is not None and c.get("order", 0) >= before_order:
            continue
        text = "\n".join([
            c.get("title") or "", c.get("volume") or "", c.get("outline") or "",
            c.get("summary") or "", c.get("content") or "",
        ]).strip()
        if text:
            docs.append({"type": "chapter", "id": c["id"], "title": c.get("title") or "未命名章节",
                         "chapterId": c["id"], "text": text})

    for c in [x for x in DB["characters"] if x.get("projectId") == project_id]:
        text = " ".join([
            c.get("name") or "", c.get("role") or "", c.get("identity") or "",
            c.get("appearance") or "", c.get("personality") or "", c.get("speech") or "",
            c.get("goal") or "", c.get("secret") or "", c.get("arc") or "",
        ]).strip()
        if text:
            docs.append({"type": "character", "id": c["id"], "title": c.get("name") or "未命名人物",
                         "chapterId": "", "text": text})

    for l in [x for x in DB["lore"] if x.get("projectId") == project_id]:
        text = " ".join([
            l.get("title") or "", l.get("category") or "", l.get("content") or "",
            " ".join(l.get("keywords") or []),
        ]).strip()
        if text:
            docs.append({"type": "lore", "id": l["id"], "title": l.get("title") or "未命名设定",
                         "chapterId": "", "text": text})

    for f in [x for x in DB["foreshadows"] if x.get("projectId") == project_id]:
        text = " ".join([
            f.get("title") or "", f.get("note") or "", f.get("status") or "",
            f.get("setupChapter") or "", f.get("payChapter") or "",
        ]).strip()
        if text:
            docs.append({"type": "foreshadow", "id": f["id"], "title": f.get("title") or "未命名伏笔",
                         "chapterId": f.get("setupChapterId") or "", "text": text})

    for m in [x for x in DB["materials"] if x.get("projectId") == project_id]:
        text = " ".join([
            m.get("title") or "", m.get("content") or "",
            " ".join(m.get("tags") or []), m.get("source") or "",
        ]).strip()
        if text:
            docs.append({"type": "material", "id": m["id"], "title": m.get("title") or "未命名素材",
                         "chapterId": "", "text": text})

    if type_filter:
        docs = [d for d in docs if d["type"] == type_filter]
    return docs


def embedding_config(cfg=None):
    cfg = cfg or (DB.get("config") or {})
    model = str(cfg.get("embeddingModel") or "").strip()
    url = str(cfg.get("embeddingUrl") or "").strip()
    if not url and model:
        base = str(cfg.get("baseUrl") or "").strip().rstrip("/")
        if base.endswith("/chat/completions"):
            base = base[:-len("/chat/completions")]
        if base:
            url = base + "/embeddings"
    key = str(cfg.get("embeddingApiKey") or cfg.get("apiKey") or "").strip()
    return url, model, key


def embed_texts(texts, cfg=None):
    """OpenAI 兼容 /embeddings；结果按 model + 文本哈希缓存在内存。失败由调用方回退。"""
    url, model, key = embedding_config(cfg)
    if not url or not model or not key:
        raise RuntimeError("未配置 embeddingUrl / embeddingModel / embeddingApiKey")
    texts = [str(t or "")[:8000] for t in texts]
    missing = []
    for text in texts:
        cache_key = (model, hashlib.sha256(text.encode("utf-8")).hexdigest())
        if cache_key not in EMBEDDING_CACHE:
            missing.append((cache_key, text))
    if missing:
        unique = list(dict.fromkeys(text for _, text in missing))
        vectors = []
        for start in range(0, len(unique), 32):
            chunk = unique[start:start + 32]
            payload = {"model": model, "input": chunk}
            req = urllib.request.Request(
                url, data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
                headers={"Content-Type": "application/json", "Authorization": "Bearer " + key},
                method="POST")
            with urllib.request.urlopen(req, timeout=45) as resp:
                data = json.loads(resp.read().decode("utf-8", "ignore"))
            rows = sorted(data.get("data") or [], key=lambda x: x.get("index", 0))
            if len(rows) != len(chunk):
                raise RuntimeError("embedding 返回数量不匹配")
            vectors.extend(row.get("embedding") or [] for row in rows)
        vector_map = dict(zip(unique, vectors))
        for cache_key, text in missing:
            EMBEDDING_CACHE[cache_key] = vector_map.get(text) or []
    return [EMBEDDING_CACHE[(model, hashlib.sha256(text.encode("utf-8")).hexdigest())] for text in texts]


def cosine(a, b):
    if not a or not b or len(a) != len(b):
        return 0.0
    dot = sum(x * y for x, y in zip(a, b))
    na = math.sqrt(sum(x * x for x in a))
    nb = math.sqrt(sum(y * y for y in b))
    return dot / (na * nb) if na and nb else 0.0


def search_project(project_id, query, limit=20, type_filter=None, exclude_chapter_id=None, before_order=None, hybrid=False):
    """BM25 检索；hybrid=True 且配置了 embedding 时融合向量相似度，失败回退 BM25。"""
    query_tokens = list(dict.fromkeys(tokenize_zh(query)))
    if not query_tokens:
        return []
    docs = build_search_docs(project_id, type_filter, exclude_chapter_id, before_order)
    if not docs:
        return []

    if hybrid:
        try:
            docs_for_vector = docs[:200]
            vectors = embed_texts([query] + [d["text"] for d in docs_for_vector])
            query_vector = vectors[0]
            lexical = {}
            for item in search_project(project_id, query, limit=50, type_filter=type_filter,
                                       exclude_chapter_id=exclude_chapter_id, before_order=before_order):
                lexical[item["id"]] = item
            max_lex = max([item["score"] for item in lexical.values()] or [0]) or 1
            results = []
            for doc, vector in zip(docs_for_vector, vectors[1:]):
                lex = lexical.get(doc["id"], {}).get("score", 0)
                vec = max(0.0, cosine(query_vector, vector))
                score = (lex / max_lex) * 0.55 + vec * 0.45
                if lex <= 0 and vec < 0.18:
                    continue
                results.append({
                    "type": doc["type"], "typeLabel": SEARCH_TYPES.get(doc["type"], doc["type"]),
                    "id": doc["id"], "title": doc["title"], "chapterId": doc.get("chapterId") or "",
                    "snippet": make_snippet(doc["text"], query_tokens), "score": round(score, 2),
                    "vector": True,
                })
            results.sort(key=lambda x: x["score"], reverse=True)
            return results[:max(1, min(int(limit or 20), 50))]
        except Exception as exc:
            print("[warn] 混合检索失败，回退 BM25：%s" % exc)

    tokenized = [tokenize_zh(d["text"]) for d in docs]
    lengths = [len(tokens) for tokens in tokenized]
    avgdl = max(1.0, sum(lengths) / len(lengths))
    df = Counter()
    for tokens in tokenized:
        df.update(set(tokens))
    total = len(docs)
    idf = {term: math.log(1 + (total - freq + 0.5) / (freq + 0.5)) for term, freq in df.items()}

    k1, b = 1.5, 0.75
    results = []
    for doc, tokens, dl in zip(docs, tokenized, lengths):
        tf = Counter(tokens)
        score = 0.0
        for term in query_tokens:
            freq = tf.get(term, 0)
            if not freq:
                continue
            score += idf.get(term, 0) * (freq * (k1 + 1)) / (
                freq + k1 * (1 - b + b * dl / avgdl))
        if score > 0:
            results.append({
                "type": doc["type"],
                "typeLabel": SEARCH_TYPES.get(doc["type"], doc["type"]),
                "id": doc["id"],
                "title": doc["title"],
                "chapterId": doc.get("chapterId") or "",
                "snippet": make_snippet(doc["text"], query_tokens),
                "score": round(score, 2),
            })

    results.sort(key=lambda x: x["score"], reverse=True)
    return results[:max(1, min(int(limit or 20), 50))]


def get_prompt_template(prompt_id, project_id=None):
    if not prompt_id:
        return None
    for prompt in DB.get("prompts", []):
        if prompt.get("id") != prompt_id:
            continue
        if prompt.get("builtin") or not prompt.get("projectId") or prompt.get("projectId") == project_id:
            return prompt
    return None


def render_prompt_template(template, project, chapter, instruction, selection, target):
    text = str(template.get("content") or "")
    replacements = {
        "{{project}}": str(project.get("title") or ""),
        "{{genre}}": str(project.get("genre") or ""),
        "{{title}}": str((chapter or {}).get("title") or ""),
        "{{chapter}}": str((chapter or {}).get("title") or ""),
        "{{instruction}}": instruction or "",
        "{{selection}}": selection or "",
        "{{target}}": str(target),
    }
    for old, new in replacements.items():
        text = text.replace(old, new)
    return text.strip()


def build_context(project, chapter, mode, instruction, selection, target, prompt_template=None):
    """按优先级装配上下文；超出预算时从低优先级内容尾部截断。"""
    cfg = DB.get("config", {})
    budget = int(cfg.get("contextChars") or 16000)
    pid = project["id"]
    chars = [c for c in DB["characters"] if c["projectId"] == pid]
    lore = [l for l in DB["lore"] if l["projectId"] == pid]
    chapters = sorted([c for c in DB["chapters"] if c["projectId"] == pid], key=lambda c: c.get("order", 0))
    outline = [o for o in DB["outline"] if o["projectId"] == pid]

    # 关键词触发：指令 + 章纲 + 正文尾部 + 选中文字
    probe = " ".join([
        instruction or "",
        (chapter or {}).get("outline", ""),
        ((chapter or {}).get("content", "") or "")[-1500:],
        selection or "",
    ])

    def hit(entry):
        """返回命中原因；空串表示未命中。参考 SillyTavern World Info 的主键/副键/正则/粘性。"""
        if entry.get("alwaysOn"):
            return "常驻"
        keys = [str(k).strip() for k in (entry.get("keywords") or []) if str(k).strip()]
        second = [str(k).strip() for k in (entry.get("secondaryKeys") or []) if str(k).strip()]
        if not keys:
            return ""
        use_regex = bool(entry.get("useRegex"))
        matched = ""
        if use_regex:
            for kw in keys:
                try:
                    if re.search(kw, probe):
                        matched = "正则 %s" % kw
                        break
                except re.error:
                    continue
        else:
            for kw in keys:
                if kw in probe:
                    matched = kw
                    break
        if not matched and int(entry.get("stickyChapters") or 0) > 0:
            # 近似 SillyTavern 的 sticky：前 N 章的正文/章纲命中过，本章继续带上
            window = int(entry.get("stickyChapters") or 0)
            cur_order = (chapter or {}).get("order", 0)
            for prev in chapters:
                if not (cur_order - window <= prev.get("order", 0) < cur_order):
                    continue
                hay = ((prev.get("content") or "")[-4000:] + " " + (prev.get("outline") or ""))
                found = any(re.search(kw, hay) for kw in keys) if use_regex else any(kw in hay for kw in keys)
                if found:
                    matched = "粘性（%s）" % (prev.get("title") or "前章")
                    break
        if not matched:
            return ""
        if second and not all(kw in probe for kw in second):
            return ""
        return matched + (" + 副键" if second else "")

    hit_map = {}
    for entry in lore:
        reason = hit(entry)
        if reason:
            hit_map[entry["id"]] = reason
    candidates = [l for l in lore if l["id"] in hit_map]
    candidates.sort(key=lambda x: (not x.get("alwaysOn"), x.get("priority", 9)))
    # inclusion group：同一组只取优先级最高的那条，避免设定互相打架
    grouped = {}
    triggered = []
    for entry in candidates:
        group = (entry.get("group") or "").strip()
        if group:
            if group in grouped:
                continue
            grouped[group] = True
        triggered.append(entry)
    always_on = [l for l in triggered if l.get("alwaysOn")]
    lore_hits = [{"title": l.get("title"), "reason": hit_map[l["id"]], "group": l.get("group") or ""}
                 for l in triggered[:10]]

    # 人物：主角优先，最多 6 个，压缩成一行
    def role_rank(c):
        r = c.get("role", "")
        return (0 if "主角" in r else 1 if "女主" in r or "男主" in r else 2 if "反派" in r else 3)

    picked_chars = sorted(chars, key=role_rank)[:6]

    def clean(s):
        return (s or "").strip().rstrip("。；;，,、 ")

    char_text = "\n".join(
        "- %s（%s，%s）：%s；说话方式：%s；目标：%s；秘密：%s" % (
            c.get("name"), c.get("role"), c.get("age"), clean(c.get("personality")),
            clean(c.get("speech")), clean(c.get("goal")), clean(c.get("secret")))
        for c in picked_chars
    )

    lore_text = "\n".join(
        "- ［%s］%s：%s" % (l.get("category"), l.get("title"), l.get("content"))
        for l in triggered[:10]
    )

    # 人物状态：从当前章往前找最近一次记录，按角色补齐
    state_map = {}
    current_order = (chapter or {}).get("order", 0)
    for c in sorted(chapters, key=lambda x: x.get("order", 0), reverse=True):
        if c.get("order", 0) > current_order:
            continue
        for st in c.get("states") or []:
            cid = st.get("characterId")
            if cid and cid not in state_map:
                state_map[cid] = st
        if len(state_map) >= len(picked_chars):
            break

    state_lines = []
    for c in picked_chars:
        st = state_map.get(c["id"])
        if not st:
            continue
        parts = []
        for label, key in (("位置", "location"), ("状态", "condition"), ("已知", "knowledge"), ("目标", "goal")):
            value = (st.get(key) or "").strip()
            if value:
                parts.append("%s：%s" % (label, value))
        if parts:
            state_lines.append("- %s：%s" % (c.get("name"), "；".join(parts)))
    state_text = "\n".join(state_lines)

    # 已提交事实账本：只带当前章之前的内容；作者真相只在策划/检查类任务里注入。
    include_author = mode in ("consistency", "outline", "character", "foreshadow")
    ledger_facts, ledger_reader, ledger_author = collect_ledger(pid, current_order, include_author)
    ledger_facts_text = "\n".join(
        "- [%s] %s｜%s｜%s%s" % (
            fact.get("chapter"), fact.get("subject"), fact.get("predicate"), fact.get("object"),
            ("（原文：“%s”）" % fact.get("quote")) if fact.get("quote") else "",
        )
        for fact in ledger_facts[:30]
    )
    ledger_reader_text = "\n".join(
        "- [%s] %s" % (item.get("chapter"), item.get("text"))
        for item in ledger_reader[:20]
    )
    ledger_author_text = "\n".join(
        "- [%s] %s" % (item.get("chapter"), item.get("text"))
        for item in ledger_author[:12]
    ) if include_author else ""

    # 前情：当前章之前的章节摘要；没有摘要就用正文尾部
    prev = [c for c in chapters if c.get("order", 0) < (chapter or {}).get("order", 0)]
    summaries = []
    for c in prev[-6:]:
        if c.get("summary"):
            summaries.append("- %s：%s" % (c.get("title"), c["summary"]))
        elif c.get("content"):
            summaries.append("- %s（节选）：%s" % (c.get("title"), c["content"][-160:]))
    summary_text = "\n".join(summaries) or "（本章为开篇）"
    older = [c for c in prev[:-6] if c.get("summary")]
    older_text = "\n".join(
        "- %s：%s" % (c.get("title"), (c.get("summary") or "")[:140])
        for c in older[-30:]
    )[:1600]

    # 当前正文尾部；摘要与一致性检查需要更完整的上下文
    content = (chapter or {}).get("content", "") or ""
    deep_modes = ("summary", "consistency")
    tail_len = 8000 if mode in deep_modes else 2200
    tail = content[-tail_len:] if content else ""
    if not tail and prev and prev[-1].get("content"):
        tail = prev[-1]["content"][-1200:]

    # 当前章纲 + 所属卷
    outline_text = (chapter or {}).get("outline", "") or "（暂无章纲，请依据前文自然推进）"
    vol = (chapter or {}).get("volume", "")
    beats = "\n".join(
        "- %s%s" % (o.get("title"), ("：" + o.get("summary", "")) if o.get("summary") else "")
        for o in sorted([o for o in outline if o.get("level") == "beat"], key=lambda x: x.get("order", 0))[:8]
    )

    # 故事时间线：只注入「当前章之前已发生」的事件；未挂章的事件按故事时序估算。
    order_by_chapter = {c["id"]: c.get("order", 0) for c in chapters}
    title_by_chapter = {c["id"]: c.get("title", "") for c in chapters}
    timeline_events = sorted(
        [t for t in DB.get("timeline", []) if t.get("projectId") == pid],
        key=lambda t: (t.get("order", 0) or 0, t.get("createdAt", "")),
    )
    timeline_rows = []
    for event in timeline_events:
        event_order = order_by_chapter.get(event.get("chapterId"))
        if event_order is None:
            event_order = int(event.get("order") or 0)
        if event_order > current_order:
            continue
        where = title_by_chapter.get(event.get("chapterId")) or event.get("storyTime") or "未归档"
        summary = clean(event.get("summary"))
        timeline_rows.append("- [%s｜%s] %s%s" % (
            event.get("storyTime") or "—", where, event.get("title"),
            ("：" + summary[:120]) if summary else ""))
    timeline_text = "\n".join(timeline_rows[-16:])
    timeline_count = len(timeline_rows[-16:])

    # 未来走向：只看紧接当前章的 3 章章纲，作为约束而不是待写内容（借鉴 LongWriter 的先规划后写作）
    future_rows = []
    for c in chapters:
        if c.get("order", 0) <= current_order:
            continue
        if not (c.get("outline") or "").strip():
            continue
        future_rows.append("- %s：%s" % (c.get("title"), clean(c.get("outline"))[:180]))
        if len(future_rows) >= 3:
            break
    future_text = "\n".join(future_rows)

    # 章合同：写作前约束，优先级高于普通设定
    contract = (chapter or {}).get("contract") or {}
    contract_lines = []
    must_items = [str(x).strip() for x in (contract.get("must") or []) if str(x).strip()]
    avoid_items = [str(x).strip() for x in (contract.get("avoid") or []) if str(x).strip()]
    if must_items:
        contract_lines.append("必须发生：\n" + "\n".join("- " + x for x in must_items))
    if avoid_items:
        contract_lines.append("不能出现：\n" + "\n".join("- " + x for x in avoid_items))
    if contract.get("pov"):
        contract_lines.append("视角人物：" + str(contract["pov"]).strip())
    if contract.get("ending"):
        contract_lines.append("章末必须达成：" + str(contract["ending"]).strip())
    contract_text = "\n\n".join(contract_lines)

    # 可选：本地 BM25 召回（默认关闭，不联网、不依赖向量库）
    retrieval_text = ""
    retrieval_count = 0
    if cfg.get("semanticSearch"):
        query = " ".join([
            instruction or "",
            (chapter or {}).get("outline") or "",
            ((chapter or {}).get("content") or "")[-600:],
        ]).strip()
        if query:
            hits = search_project(
                pid, query,
                limit=int(cfg.get("semanticTopK") or 3),
                exclude_chapter_id=(chapter or {}).get("id"),
                before_order=current_order,
                hybrid=bool(cfg.get("hybridSearch")),
            )
            retrieval_count = len(hits)
            retrieval_text = "\n".join(
                "- ［%s］%s：%s" % (h["typeLabel"], h["title"], h["snippet"])
                for h in hits
            )

    # 卷：前卷回顾（长期记忆）+ 本卷各章摘要（「总结本卷」模式）
    vol_order = []
    for c in chapters:
        v = (c.get("volume") or "").strip()
        if v and v not in vol_order:
            vol_order.append(v)
    cur_volume = ((chapter or {}).get("volume") or "").strip()
    vol_summaries = {
        v.get("volume"): v.get("summary", "")
        for v in DB.get("volumes", []) if v.get("projectId") == pid
    }
    prev_vol_lines = []
    if cur_volume in vol_order:
        for name in vol_order[:vol_order.index(cur_volume)]:
            if vol_summaries.get(name):
                prev_vol_lines.append("- 《%s》：%s" % (name, vol_summaries[name]))
    prev_vol_text = "\n".join(prev_vol_lines)

    volume_chaps_text = ""
    if mode == "volume":
        same_vol = [c for c in chapters if (c.get("volume") or "").strip() == cur_volume]
        rows = []
        for c in same_vol:
            brief = c.get("summary") or (c.get("content") or "")[-180:]
            rows.append("- %s：%s" % (c.get("title"), brief or "（无摘要，尚未动笔）"))
        volume_chaps_text = "\n".join(rows) or "（本卷暂无章节）"

    style_bible = project.get("styleBible") or {}
    style_parts = []
    if style_bible.get("voice"):
        style_parts.append("声音：" + str(style_bible["voice"]))
    if style_bible.get("rules"):
        style_parts.append("规则：\n" + "\n".join("- " + str(x) for x in style_bible["rules"][:12]))
    if style_bible.get("banned"):
        style_parts.append("避免：" + "、".join(str(x) for x in style_bible["banned"][:16]))
    metrics = style_bible.get("metrics") or {}
    if metrics:
        style_parts.append("样本指标：平均句长 %s 字，对话字符占比 %s，破折号 %s，省略号 %s" % (
            metrics.get("avgSentence", "?"), metrics.get("dialogueCharsRatio", "?"),
            metrics.get("emDashes", "?"), metrics.get("ellipses", "?")))
    if style_bible.get("samples"):
        style_parts.append("样本节选（只参考节奏与用词，不要照抄内容）：\n" + str(style_bible["samples"])[:1000])
    style_bible_text = "\n\n".join(style_parts)

    sections = [
        ("作品", "《%s》｜类型：%s\n一句话故事：%s" % (project.get("title"), project.get("genre"), project.get("logline"))),
        ("风格守则", project.get("styleGuide") or "（未设置）"),
        ("风格圣经（作者样本）", style_bible_text),
        ("世界观 · 常驻", "\n".join("- ［%s］%s：%s" % (l.get("category"), l.get("title"), l.get("content")) for l in always_on) or ""),
        ("人物卡", char_text),
        ("人物状态（最近记录）", state_text),
        ("事实账本（已确认）", ledger_facts_text),
        ("读者已知（已确认）", ledger_reader_text),
        ("作者真相（作者可见，正文不得提前揭示）", ledger_author_text),
        ("相关设定（关键词触发）", lore_text),
        ("故事时间线（已发生）", timeline_text),
        ("前卷回顾", prev_vol_text),
        ("本卷各章摘要", volume_chaps_text),
        ("章纲与所属卷", ("所属卷：%s\n" % vol if vol else "") + "本章章纲：%s" % outline_text + ("\n\n卷内节拍：\n" + beats if beats else "")),
        ("本章合同（必须遵守）", contract_text),
        ("后续走向（只作约束，不要提前写完）", future_text),
        ("前情摘要", summary_text),
        ("更早前情（压缩）", older_text),
        ("语义检索召回（本地词频）", retrieval_text),
        ("当前正文（节选末尾）", tail),
        ("需要处理的文字", selection or ""),
    ]

    body_parts = []
    used = 0
    included = []
    for title, text in sections:
        if not text:
            continue
        seg = "【%s】\n%s" % (title, text)
        if used + len(seg) > budget:
            remain = max(0, budget - used - 20)
            if remain < 120:
                continue
            seg = seg[:remain] + "\n……（已按上下文预算截断）"
        body_parts.append(seg)
        used += len(seg)
        included.append(title)

    task = render_prompt_template(prompt_template, project, chapter, instruction, selection, target) if prompt_template else mode_instruction(mode, target, bool(selection))
    if mode in ("continue", "chapter"):
        task += (
            "\n字数纪律：目标约 %d 字，硬性上限 %d 字；接近上限就收束，"
            "不要用解释、排比或回忆凑字数。"
        ) % (target, max(200, int(target * 1.4)))
    if future_text and mode in ("continue", "chapter", "outline"):
        task += "\n【后续走向】只是路线约束：不要提前写完或解决其中的冲突，只在结尾留下通向它的钩子。"
    user_msg = "\n\n".join(body_parts) + "\n\n【任务】\n" + task
    if instruction and not (prompt_template and "{{instruction}}" in (prompt_template.get("content") or "")):
        user_msg += "\n\n【作者补充要求】\n" + instruction

    messages = [{"role": "system", "content": SYSTEM_PROMPT}, {"role": "user", "content": user_msg}]
    stats = {
        "chars": estimate_chars(messages),
        "budget": budget,
        "included": included,
        "lore": [l.get("title") for l in triggered[:10]],
        "loreHits": lore_hits,
        "characters": [c.get("name") for c in picked_chars],
        "prevChapters": len(summaries),
        "olderSummaries": len(older),
        "states": len(state_lines),
        "timeline": timeline_count,
        "futureOutline": len(future_rows),
        "ledgerFacts": len(ledger_facts),
        "readerKnown": len(ledger_reader),
        "authorTruth": len(ledger_author),
        "contract": bool(contract_text),
        "retrieval": retrieval_count,
        "styleBible": bool(style_bible_text),
        "promptTemplate": (prompt_template or {}).get("title", ""),
    }
    return messages, stats


# --------------------------------------------------------------------------
# 演示模式生成器（无 API Key 时的离线占位写作）
# --------------------------------------------------------------------------
DEMO_PASSAGES = [
    "雨是子时落下来的。{loc}的檐角还挂着上一场的水，一滴一滴，敲在青石板上，像有人在暗处数着时辰。{A}没有撑伞，肩头很快湿了一片。他数着步子从巷口走到门前，一共三十七步。昨夜是三十七步，今夜也是。",
    "{A}推开{loc}的门，门轴发出一声干涩的呻吟。屋里没有点灯，只有供桌上那一豆火苗，把{thing}的影子投在墙上，忽长忽短。他站在门槛外，没有立刻进去。有些地方，跨进去容易，退出来难。",
    "「你来了。」{B}的声音从暗处浮起来，不高，却压过了雨声。{A}循声看去，只看见一角青色的衣摆。{B}没有回头，手里捏着一样东西，指节泛白。",
    "{B}把那东西递过来。是一页纸，边缘焦黑，像是从火里抢出来的。{A}接过来，借着灯光看。纸上的字被水浸过，晕成一团一团的墨，只有最下面一行还认得清。",
    "「这上面的名字，」{A}听见自己的声音有些发紧，「为什么是空的？」{B}沉默了很久，久到灯芯爆了一声轻响，才说：「因为有人把它划掉了。划掉的名字，本来不该再亮。」",
    "{A}把纸折好，收进怀里。他没有问为什么要帮他。在这种地方，问得太清楚，反而走不出去。他只是把灯往{loc}的方向挪了挪，让那点火照不到自己的脸。",
    "巷子深处传来更声。三更了。{A}数着更声，忽然发现今晚的第三下，比往常晚了一息。就这一息的工夫，{loc}里的灯，灭了一盏。",
    "「别回头。」{B}忽然说。{A}的后颈起了一层薄汗。他能感觉到身后有什么东西，正贴着他的影子站着，不高，也不呼吸，只是站着。",
]


def score_candidate(text, chapter, target):
    """本地候选评分：字数、重复、段落、合同、章末钩子、对话。"""
    text = (text or "").strip()
    words = count_words(text)
    reasons = []

    ratio = words / max(int(target or 1200), 1)
    if 0.6 <= ratio <= 1.4:
        length_score = 25
        reasons.append("字数贴合目标")
    elif 0.35 <= ratio < 0.6 or 1.4 < ratio <= 1.8:
        length_score = 15
        reasons.append("字数略偏")
    else:
        length_score = 6
        reasons.append("字数偏离目标")

    compact = re.sub(r"\s+", "", text)
    grams = [compact[i:i + 6] for i in range(max(0, len(compact) - 5))]
    if grams:
        repeated = (len(grams) - len(set(grams))) / len(grams)
        repetition_score = max(0, 20 - round(repeated * 100))
        if repeated > 0.08:
            reasons.append("有重复片段")
    else:
        repetition_score = 0

    paragraphs = [p for p in re.split(r"\n\s*\n|\n", text) if p.strip()]
    paragraph_score = 10 if len(paragraphs) >= 4 else 6 if len(paragraphs) >= 2 else 2

    contract_score = 20
    contract = chapter.get("contract") or {}
    if contract.get("must") or contract.get("avoid"):
        gate = run_chapter_gate({"content": text, "contract": contract})
        fails = [r for r in gate["results"] if r["status"] == "fail"]
        hits = [r for r in gate["results"] if r["type"] == "must" and r["status"] == "pass"]
        if fails:
            contract_score = max(0, 20 - 10 * len(fails))
            reasons.append("违反禁止项：" + fails[0]["label"])
        elif hits:
            reasons.append("命中合同必须项")

    tail = text[-160:]
    if re.search(r"[？?！!…]", tail):
        hook_score = 15
        reasons.append("章末有钩子")
    elif re.search(r"[」”\"]\s*$", text.rstrip()):
        hook_score = 10
    else:
        hook_score = 5

    quote_pairs = min(text.count("「"), text.count("」")) + min(text.count("“"), text.count("”"))
    dialogue_score = 5 if quote_pairs >= 2 else 3 if quote_pairs == 1 else 1
    opening_score = 5 if text[:2] in ("「", "“", "\"", "『") else 0
    score = (length_score + repetition_score + paragraph_score + contract_score
             + hook_score + dialogue_score + opening_score)
    return min(100, score), reasons[:3]


def demo_generate(mode, project, chapter, instruction, selection, target):
    chars = [c for c in DB["characters"] if c["projectId"] == project["id"]]
    locs = [l for l in DB["lore"] if l["projectId"] == project["id"] and l.get("category") == "地点"]
    things = [l for l in DB["lore"] if l["projectId"] == project["id"] and l.get("category") == "物品"]
    chars = sorted(chars, key=lambda c: 0 if "主角" in c.get("role", "") else 1)
    A = chars[0]["name"] if chars else "他"
    B = next((c["name"] for c in chars[1:] if "反派" not in c.get("role", "")), "她")
    loc = locs[0]["title"] if locs else "灯楼"
    thing = things[0]["title"] if things else "灯册"

    def fill(t):
        return t.format(A=A, B=B, loc=loc, thing=thing)

    if mode == "continue" or not mode:
        target = max(300, min(int(target or 800), 4000))
        pool = DEMO_PASSAGES[:]
        random.shuffle(pool)
        out = []
        length = 0
        i = 0
        while length < target and i < 24:
            p = fill(pool[i % len(pool)])
            out.append(p)
            length += len(p)
            i += 1
            if i % len(pool) == 0:
                random.shuffle(pool)
        return "\n\n".join(out)

    if mode == "chapter":
        return demo_generate("continue", project, chapter, instruction, selection, target)

    if mode == "summary":
        content = (chapter or {}).get("content", "") or ""
        if not content:
            return "（本章尚无正文，无法生成摘要。）"
        return "本章围绕“%s”展开。%s……章末以“%s”收束，留下待解的悬念。" % (
            ((chapter or {}).get("outline") or "本章情节")[:40], content[:120].replace("\n", ""), content[-40:].replace("\n", ""))

    if mode == "volume":
        volume = ((chapter or {}).get("volume") or "").strip()
        same_vol = [
            c for c in DB["chapters"]
            if c["projectId"] == project["id"] and (c.get("volume") or "").strip() == volume
        ]
        same_vol.sort(key=lambda c: c.get("order", 0))
        lines = []
        for c in same_vol[:8]:
            brief = c.get("summary") or (c.get("content") or "")[-120:]
            if brief:
                lines.append("%s：%s" % (c.get("title"), brief))
        if not lines:
            return "本卷尚无章节摘要。先为每章生成摘要，再做卷级回顾。"
        return "本卷主线围绕“%s”展开。%s 人物关系在本卷完成第一次重排：主角由被动卷入转为主动追查，同伴的立场仍留着裂缝。卷末需要至少回收一条已埋设的伏笔，否则悬念会被透支；同时为下一卷留下一个更具体的新问题。" % (
            volume or same_vol[0].get("title", "本卷"), " ".join(lines))

    if mode == "outline":
        return "\n".join([
            "第四章 白灯笼｜沈砚随苏晚灯夜上灯楼，在第三层看见一整排没有名字的灯｜回收：苏晚灯腕上的旧疤",
            "第五章 三年前的朱笔｜灯册上父亲的勾名日期对不上，沈砚第一次怀疑父亲的死并非意外｜埋设：老周酒壶底的记号",
            "第六章 无名灯｜第九层的无名灯被人点亮，灯楼戒严，沈砚被留在楼内过夜｜回收：他能听见灯语的能力（只露一角）",
            "第七章 巡灯司来人｜裴无咎带名册登楼，当众点名，苏晚灯替沈砚应了一声｜埋设：应声者替人开口的规矩",
            "第八章 第七盏｜沈砚在梦里点着了第七盏灯，醒来时手上全是灯油｜回收：父亲遗言“别点第七盏”",
        ])

    if mode == "consistency":
        fores = [f for f in DB["foreshadows"] if f["projectId"] == project["id"]]
        pending = [f["title"] for f in fores if f.get("status") != "paid"][:4]
        secrets = [c["name"] for c in chars if c.get("secret")][:3]
        return "\n".join([
            "【一致性检查 · 演示结果（配置 API 后将基于全文真实比对）】",
            "- 伏笔｜以下伏笔尚未安排回收章节：%s｜建议在卷末前至少回收一条。" % ("、".join(pending) or "无"),
            "- 人物｜以下角色的秘密尚未在正文中露出任何线索：%s｜建议各安排一次可被读者误读的细节。" % ("、".join(secrets) or "无"),
            "- 时间线｜“头七”共七日，目前正文只推进到第一夜，注意后续章节的时间标记不要跳空。",
            "- 设定｜“灯灭则人亡”与“第七盏灯空着”存在潜在冲突：空灯是否等于未点？需要一句规则解释。",
        ])

    if mode == "polish":
        base = selection or "（请先在正文中选中要处理的文字）"
        return "【润色建议】\n1. 删去解释情绪的副词，让动作自己说话。\n2. 把长句拆成两到三个短句，在关键处停顿。\n3. 用一个具体的感官细节替换抽象的形容。\n\n【示例】\n%s" % base

    if mode == "rewrite":
        return "【改写示例 · 演示】\n%s\n\n（换用更冷的限知视角，把“他知道”改成可观察的动作与停顿。）" % (selection or "（请先选中文字）")

    if mode == "expand":
        return "【扩写示例 · 演示】\n%s\n\n他停了停，像是在等一个不会来的回答。檐下的水滴落在石阶上，碎成更小的水星，溅到他的鞋面。他没有低头去看。" % (selection or "（请先选中文字）")

    if mode == "character":
        return "\n".join([
            "姓名：阿箬", "身份：灯楼灶下的烧火丫头，十二岁", "外貌：瘦，手指常年沾着灯灰，左耳缺了一小块。",
            "性格：话多，怕黑，却敢在夜里替人送灯。", "说话方式：一口气说三件事，喜欢用“我跟你讲”。",
            "目标：攒钱赎回被典当的姐姐的灯位。", "秘密：她能记住每一盏灯灭掉时的气味。",
            "与主角的关系：沈砚在灯楼唯一不设防的人。", "可回收的伏笔：她记得的那股气味，来自二十年前的灰潮。",
        ])

    if mode == "foreshadow":
        return "\n".join([
            "1. 埋设方式：让苏晚灯在灯楼三层无意间哼一段走调的童谣。预期回收：童谣是点灯时的“名字调”，卷三揭开她曾是被点名的人。误导方向：读者会以为童谣与她死去的家人有关。",
            "2. 埋设方式：老周的酒壶在某章突然不响了（里面没酒）。预期回收：壶里藏的是半页名册，卷二被裴无咎搜走。误导方向：让人以为他只是戒酒。",
            "3. 埋设方式：每章开头出现一次“今日无灯”的告示，字迹逐渐变化。预期回收：字迹变化对应点灯人的更替，卷末指向裴无咎的真实身份。误导方向：以为是城中闹鬼。",
        ])

    if mode == "title":
        return "\n".join(["第七夜", "灯册上的空行", "白灯笼", "三年前的朱笔", "无名灯"])

    return demo_generate("continue", project, chapter, instruction, selection, target)


# --------------------------------------------------------------------------
# 用量账本（借鉴 SillyTavern / text-generation-webui 的 token 统计）
# --------------------------------------------------------------------------
def estimate_tokens(text):
    """中文按字符粗估；模型未返回 usage 时用它兜底，界面会标注「估」。"""
    return max(0, int(round(len(text or "") * 0.7)))


def usage_project_id():
    return getattr(USAGE_CTX, "project_id", None)


def record_usage(model, prompt_tokens, completion_tokens, demo=False, task="", estimated=True):
    pid = usage_project_id()
    if not pid:
        return
    project = find_project(pid)
    if not project:
        return
    with DB_LOCK:
        usage = ensure_project_fields(project).get("usage") or empty_usage()
        prompt_tokens = max(0, int(prompt_tokens or 0))
        completion_tokens = max(0, int(completion_tokens or 0))
        if demo:
            usage["demoCalls"] = int(usage.get("demoCalls") or 0) + 1
            usage["demoChars"] = int(usage.get("demoChars") or 0) + completion_tokens
            return
        usage["prompt"] = int(usage.get("prompt") or 0) + prompt_tokens
        usage["completion"] = int(usage.get("completion") or 0) + completion_tokens
        usage["calls"] = int(usage.get("calls") or 0) + 1
        day = time.strftime("%Y-%m-%d")
        days = usage.setdefault("days", {})
        bucket = days.setdefault(day, {"prompt": 0, "completion": 0, "calls": 0})
        bucket["prompt"] += prompt_tokens
        bucket["completion"] += completion_tokens
        bucket["calls"] += 1
        recent = usage.setdefault("recent", [])
        recent.append({
            "at": now_iso(), "task": task or "", "model": model or "",
            "prompt": prompt_tokens, "completion": completion_tokens,
            "estimated": bool(estimated),
        })
        usage["recent"] = recent[-30:]
        # 只保留最近 120 天，防止账本无限膨胀
        if len(days) > 120:
            for key in sorted(days)[:-120]:
                days.pop(key, None)
        save_db()


def usage_summary(project):
    usage = ensure_project_fields(project).get("usage") or empty_usage()
    cfg = DB["config"]
    price_in = float(cfg.get("priceIn") or 0)
    price_out = float(cfg.get("priceOut") or 0)
    prompt = int(usage.get("prompt") or 0)
    completion = int(usage.get("completion") or 0)
    cost = (prompt * price_in + completion * price_out) / 1_000_000
    return {
        "prompt": prompt, "completion": completion, "total": prompt + completion,
        "calls": int(usage.get("calls") or 0),
        "demoCalls": int(usage.get("demoCalls") or 0),
        "cost": round(cost, 4),
        "priced": bool(price_in or price_out),
        "days": usage.get("days") or {},
        "recent": usage.get("recent") or [],
    }


# --------------------------------------------------------------------------
# LLM 调用
# --------------------------------------------------------------------------
def completions_url(base):
    base = (base or "").strip().rstrip("/")
    if base.endswith("/chat/completions"):
        return base
    if base.endswith("/v1"):
        return base + "/chat/completions"
    return base + "/v1/chat/completions"


STREAM_USAGE_SUPPORT = {"ok": None}  # None=未知，True=支持，False=服务端拒绝 stream_options


def upstream_stream(cfg, messages, on_delta):
    """流式调用；尽量取服务端 usage，取不到就按字符估算并标注。"""
    url = completions_url(cfg.get("baseUrl"))
    base_payload = {
        "model": cfg.get("model") or "deepseek-chat",
        "messages": messages,
        "stream": True,
        "temperature": float(cfg.get("temperature") or 0.85),
        "max_tokens": int(cfg.get("maxTokens") or 2048),
    }

    def run(include_usage):
        payload = dict(base_payload)
        if include_usage:
            payload["stream_options"] = {"include_usage": True}
        req = urllib.request.Request(
            url,
            data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
            headers={
                "Content-Type": "application/json",
                "Authorization": "Bearer " + (cfg.get("apiKey") or ""),
                "Accept": "text/event-stream",
            },
            method="POST",
        )
        usage = None
        pieces = []
        emitted = 0
        with urllib.request.urlopen(req, timeout=300) as resp:
            for raw in resp:
                line = raw.decode("utf-8", "ignore").strip()
                if not line or not line.startswith("data:"):
                    continue
                data = line[5:].strip()
                if data == "[DONE]":
                    break
                try:
                    obj = json.loads(data)
                except json.JSONDecodeError:
                    continue
                if isinstance(obj.get("usage"), dict):
                    usage = obj["usage"]
                choices = obj.get("choices") or []
                if not choices:
                    continue
                delta = choices[0].get("delta") or {}
                piece = delta.get("content")
                if piece:
                    pieces.append(piece)
                    emitted += 1
                    on_delta(piece)
        return usage, "".join(pieces), emitted

    usage = None
    text = ""
    try:
        usage, text, emitted = run(STREAM_USAGE_SUPPORT["ok"] is not False)
        if usage:
            STREAM_USAGE_SUPPORT["ok"] = True
    except urllib.error.HTTPError as exc:
        # 少数兼容层不认识 stream_options，拿了 400 就退回普通流式，只重试一次
        if exc.code == 400 and STREAM_USAGE_SUPPORT["ok"] is not False:
            STREAM_USAGE_SUPPORT["ok"] = False
            usage, text, emitted = run(False)
        else:
            raise
    if usage:
        prompt_tokens = int(usage.get("prompt_tokens") or estimate_tokens("".join(m.get("content", "") for m in messages)))
        completion_tokens = int(usage.get("completion_tokens") or estimate_tokens(text))
        estimated = not (usage.get("prompt_tokens") and usage.get("completion_tokens"))
    else:
        prompt_tokens = estimate_tokens("".join(m.get("content", "") for m in messages))
        completion_tokens = estimate_tokens(text)
        estimated = True
    record_usage(cfg.get("model"), prompt_tokens, completion_tokens,
                 task=cfg.get("_task", ""), estimated=estimated)
    return usage


def upstream_complete(cfg, messages, max_tokens=1200, temperature=0.3):
    """非流式 Chat Completions，用于需要结构化结果的场景。"""
    url = completions_url(cfg.get("baseUrl"))
    payload = {
        "model": cfg.get("model") or "deepseek-chat",
        "messages": messages,
        "stream": False,
        "temperature": temperature,
        "max_tokens": max_tokens,
    }
    req = urllib.request.Request(
        url,
        data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "Authorization": "Bearer " + (cfg.get("apiKey") or ""),
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=180) as resp:
        data = json.loads(resp.read().decode("utf-8", "ignore"))
    choices = data.get("choices") or []
    if not choices:
        raise RuntimeError("模型没有返回内容")
    text = (choices[0].get("message") or {}).get("content") or ""
    usage = data.get("usage") or {}
    prompt_tokens = int(usage.get("prompt_tokens") or estimate_tokens("".join(m.get("content", "") for m in messages)))
    completion_tokens = int(usage.get("completion_tokens") or estimate_tokens(text))
    record_usage(cfg.get("model"), prompt_tokens, completion_tokens,
                 task=cfg.get("_task", ""), estimated=not bool(usage.get("prompt_tokens")))
    return text


def test_connection(cfg):
    key = (cfg.get("apiKey") or "").strip()
    if not key:
        return False, "未配置 API Key，当前为演示模式。"
    base = (cfg.get("baseUrl") or "").strip().rstrip("/")
    try:
        req = urllib.request.Request(
            base + ("/models" if base.endswith("/v1") else "/v1/models"),
            headers={"Authorization": "Bearer " + key},
        )
        with urllib.request.urlopen(req, timeout=15) as resp:
            data = json.loads(resp.read().decode("utf-8", "ignore"))
        models = [m.get("id") for m in (data.get("data") or [])][:8]
        return True, "连接成功。" + ("可用模型：" + "、".join(models) if models else "")
    except Exception as exc:
        return False, "连接失败：%s（部分服务不提供 /models，可直接尝试生成）" % exc


# --------------------------------------------------------------------------
# 语音听写（本机离线）：把 Windows 自带的 System.Speech 中文识别引擎包成会话
# --------------------------------------------------------------------------
SAPI_SCRIPT = r"""
param([int]$SilenceMs = 2200, [int]$MaxSeconds = 300, [string]$WaveFile = "")
$ErrorActionPreference = "Stop"
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false } catch {}
function Emit($obj) { [Console]::Out.WriteLine(($obj | ConvertTo-Json -Compress)); [Console]::Out.Flush() }
try {
    Add-Type -AssemblyName System.Speech
    $culture = New-Object System.Globalization.CultureInfo("zh-CN")
    $rec = New-Object System.Speech.Recognition.SpeechRecognitionEngine $culture
    $rec.LoadGrammar((New-Object System.Speech.Recognition.DictationGrammar))
    if ($WaveFile -ne "") {
        $rec.SetInputToWaveFile($WaveFile)
    } else {
        $rec.SetInputToDefaultAudioDevice()
    }
    $rec.InitialSilenceTimeout = [TimeSpan]::FromSeconds(12)
    $rec.BabbleTimeout = [TimeSpan]::FromSeconds(4)
    $rec.EndSilenceTimeout = [TimeSpan]::FromMilliseconds($SilenceMs)
    $rec.EndSilenceTimeoutAmbiguous = [TimeSpan]::FromMilliseconds($SilenceMs + 600)
    $rec.MaxAlternates = 1
} catch {
    Emit @{ type = "error"; message = ("无法启动识别引擎：" + $_.Exception.Message) }
    exit 2
}
Emit @{ type = "ready" }
$deadline = (Get-Date).AddSeconds($MaxSeconds)
$idle = 0
while ((Get-Date) -lt $deadline) {
    $result = $null
    try { $result = $rec.Recognize([TimeSpan]::FromSeconds(20)) } catch { $result = $null }
    if ($result -ne $null) {
        $idle = 0
        Emit @{ type = "result"; text = $result.Text; confidence = [Math]::Round($result.Confidence, 3) }
    } else {
        $idle++
        Emit @{ type = "silence" }
        if ($idle -ge 2) { break }
    }
}
$rec.Dispose()
Emit @{ type = "closed" }
"""


class DictationSession(object):
    """一次听写会话：拉起 PowerShell 识别进程，逐句把结果攒进队列供前端轮询。"""

    def __init__(self):
        self.proc = None
        self.items = []
        self.seq = 0
        self.state = "idle"
        self.error = ""
        self.started = 0
        self.engine = "sapi"
        self.lock = threading.Lock()
        self.thread = None

    def start(self, silence_ms=2200, wave_file=""):
        if self.proc and self.proc.poll() is None:
            return True
        if os.name != "nt":
            self.error = "当前系统没有内置离线听写引擎"
            self.state = "error"
            return False
        script = os.path.join(tempfile.gettempdir(), "inkweave-dictate.ps1")
        try:
            with open(script, "w", encoding="utf-8-sig") as handle:
                handle.write(SAPI_SCRIPT)
        except OSError as exc:
            self.error = "写入听写脚本失败：%s" % exc
            self.state = "error"
            return False
        flags = 0x08000000 if os.name == "nt" else 0  # CREATE_NO_WINDOW
        try:
            args = ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script,
                    "-SilenceMs", str(int(silence_ms))]
            if wave_file:
                args += ["-WaveFile", wave_file]
            self.proc = subprocess.Popen(
                args,
                stdout=subprocess.PIPE, stderr=subprocess.PIPE, stdin=subprocess.DEVNULL,
                creationflags=flags,
            )
        except Exception as exc:
            self.error = "启动听写进程失败：%s" % exc
            self.state = "error"
            return False
        with self.lock:
            self.items = []
            self.seq = 0
            self.error = ""
            self.state = "starting"
            self.started = time.time()
        self.thread = threading.Thread(target=self._pump, daemon=True)
        self.thread.start()
        return True

    def _pump(self):
        proc = self.proc
        if proc is None or proc.stdout is None:
            return
        for raw in iter(proc.stdout.readline, b""):
            line = raw.decode("utf-8", "replace").strip()
            if not line:
                continue
            try:
                obj = json.loads(line)
            except ValueError:
                continue
            kind = obj.get("type")
            with self.lock:
                if kind == "ready":
                    self.state = "listening"
                elif kind == "result":
                    text = (obj.get("text") or "").strip()
                    if text:
                        self.seq += 1
                        self.items.append({"seq": self.seq, "text": text,
                                           "confidence": obj.get("confidence")})
                        self.state = "listening"
                elif kind == "silence":
                    self.state = "listening"
                elif kind == "error":
                    self.error = obj.get("message") or "听写失败"
                    self.state = "error"
                elif kind == "closed":
                    self.state = "closed"
        try:
            err = proc.stderr.read().decode("utf-8", "replace").strip()
        except Exception:
            err = ""
        code = proc.poll()
        with self.lock:
            if self.state not in ("error", "closed"):
                self.state = "closed" if code in (0, None) else "error"
            if code not in (0, None) and not self.error:
                self.error = (err.splitlines()[-1] if err else "听写进程退出码 %s" % code)

    def poll(self, since=0):
        with self.lock:
            items = [x for x in self.items if x["seq"] > since]
            return {"items": items, "state": self.state, "error": self.error,
                    "engine": self.engine, "seq": self.seq}

    def stop(self):
        proc = self.proc
        self.proc = None
        if proc and proc.poll() is None:
            try:
                proc.terminate()
                proc.wait(timeout=3)
            except Exception:
                try:
                    proc.kill()
                except Exception:
                    pass
        with self.lock:
            if self.state not in ("error",):
                self.state = "idle"
        return True


DICTATION = DictationSession()
_SAPI_CACHE = {"checked": False, "ok": False, "detail": ""}


def sapi_available():
    """探测本机是否有中文（zh-CN）离线识别引擎；结果缓存。"""
    if _SAPI_CACHE["checked"]:
        return _SAPI_CACHE["ok"], _SAPI_CACHE["detail"]
    _SAPI_CACHE["checked"] = True
    if os.name != "nt":
        _SAPI_CACHE["detail"] = "非 Windows 系统"
        return False, _SAPI_CACHE["detail"]
    script = (
        "try{Add-Type -AssemblyName System.Speech;"
        "$c=[System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers();"
        "$n=($c | Where-Object {$_.Culture.Name -eq 'zh-CN'} | Measure-Object).Count;"
        "Write-Output ('zh=' + $n)}catch{Write-Output 'err'}"
    )
    try:
        out = subprocess.run(
            ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", script],
            capture_output=True, timeout=25, creationflags=0x08000000,
        ).stdout.decode("utf-8", "replace").strip()
        ok = "zh=" in out and not out.endswith("zh=0")
        _SAPI_CACHE["ok"] = ok
        _SAPI_CACHE["detail"] = "本机中文听写可用" if ok else "系统未安装中文语音识别（可在 Windows 设置 → 语言 → 中文 → 语音 中添加）"
    except Exception as exc:
        _SAPI_CACHE["ok"] = False
        _SAPI_CACHE["detail"] = "探测失败：%s" % exc
    return _SAPI_CACHE["ok"], _SAPI_CACHE["detail"]


# --------------------------------------------------------------------------
# HTTP
# --------------------------------------------------------------------------
MAX_BODY_BYTES = 96 * 1024 * 1024  # 书籍导入允许 2000 万字（UTF-8 约 60MB），留足余量


class RequestTooLarge(Exception):
    """请求体超过上限，单独给出 413 而不是笼统的服务器错误。"""


STATIC_CACHE = {}  # 静态资源按 mtime+size 缓存，避免每次请求都重新读盘


class Handler(BaseHTTPRequestHandler):
    server_version = "InkWeave/0.1"
    protocol_version = "HTTP/1.1"

    # ---- helpers ----
    def handle(self):
        # 客户端刷新/关闭页面时断开是正常现象，不要把 WinError 10054 打成异常栈。
        try:
            super().handle()
        except (ConnectionResetError, BrokenPipeError):
            pass

    def log_message(self, fmt, *args):
        if os.environ.get("INKWEAVE_VERBOSE"):
            sys.stderr.write("[%s] %s\n" % (time.strftime("%H:%M:%S"), fmt % args))

    def end_headers(self):
        # 统一加上防点击劫持 / 防 MIME 嗅探 / 不泄露来源页
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        BaseHTTPRequestHandler.end_headers(self)

    def _host_is_local(self):
        """只接受 loopback Host，挡住 DNS rebinding。"""
        host = (self.headers.get("Host") or "").strip().lower()
        if not host:
            return True
        if host.startswith("["):
            return host in ("[::1]", "[::1]:%d" % self.server.server_address[1])
        name, _, port = host.partition(":")
        if name not in ("127.0.0.1", "localhost"):
            return False
        return not port or port == str(self.server.server_address[1])

    def _origin_allowed(self):
        """有 Origin 时必须是本机同源，挡住网页跨站写本机数据。"""
        origin = (self.headers.get("Origin") or "").strip()
        if not origin:
            return True
        try:
            ref = urlparse(origin)
            if ref.scheme not in ("http", "https"):
                return False
            if ref.hostname not in ("127.0.0.1", "localhost", "::1"):
                return False
            port = ref.port or (443 if ref.scheme == "https" else 80)
            return port == self.server.server_address[1]
        except Exception:
            return False

    def _guard_request(self):
        if not self._host_is_local():
            self.close_connection = True
            self.send_error_json("非法访问来源", 403)
            return False
        if (self.headers.get("Sec-Fetch-Site") or "").lower() == "cross-site":
            self.close_connection = True
            self.send_error_json("禁止跨站请求", 403)
            return False
        if not self._origin_allowed():
            self.close_connection = True
            self.send_error_json("禁止跨站请求", 403)
            return False
        return True

    def send_json(self, obj, status=200):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def send_error_json(self, message, status=400):
        self.send_json({"error": message}, status)

    def send_bytes(self, body, content_type, filename=None, status=200):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        if filename:
            self.send_header("Content-Disposition",
                             "attachment; filename=\"%s\"; filename*=UTF-8''%s" % (
                                 re.sub(r"[^\w.\-]+", "_", filename), quote(filename)))
        self.end_headers()
        self.wfile.write(body)

    def read_body(self):
        length = int(self.headers.get("Content-Length") or 0)
        if length > MAX_BODY_BYTES:
            raise RequestTooLarge("内容超过 %dMB 上限" % (MAX_BODY_BYTES // 1048576))
        if not length:
            return {}
        raw = self.rfile.read(length)
        try:
            return json.loads(raw.decode("utf-8"))
        except Exception:
            return {}

    def start_stream(self):
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Cache-Control", "no-cache, no-transform")
        self.send_header("Connection", "keep-alive")
        self.send_header("X-Accel-Buffering", "no")
        self.send_header("Transfer-Encoding", "chunked")
        self.end_headers()

    def write_chunk(self, text):
        data = text.encode("utf-8")
        self.wfile.write(("%X\r\n" % len(data)).encode("ascii") + data + b"\r\n")
        self.wfile.flush()

    def end_stream(self):
        try:
            self.wfile.write(b"0\r\n\r\n")
            self.wfile.flush()
        except Exception:
            pass

    def sse(self, obj):
        self.write_chunk("data: " + json.dumps(obj, ensure_ascii=False) + "\n\n")

    # ---- routing ----
    def do_GET(self):
        if not self._guard_request():
            return
        parsed = urlparse(self.path)
        path = unquote(parsed.path)
        try:
            if path == "/api/health":
                return self.send_json({"ok": True, "version": APP_VERSION})
            if path == "/api/projects":
                projects = sorted(DB["projects"], key=lambda p: p.get("updatedAt", ""), reverse=True)
                out = []
                for p in projects:
                    chs = [c for c in DB["chapters"] if c["projectId"] == p["id"]]
                    out.append({**p,
                                "chapterCount": len(chs),
                                "wordCount": sum(count_words(c.get("content")) for c in chs)})
                return self.send_json({"projects": out})
            m = re.match(r"^/api/projects/([\w-]+)$", path)
            if m:
                return self.get_project(m.group(1))
            m = re.match(r"^/api/projects/([\w-]+)/opening$", path)
            if m:
                return self.project_opening(m.group(1))
            m = re.match(r"^/api/projects/([\w-]+)/export$", path)
            if m:
                return self.export_project(m.group(1), parse_qs(parsed.query))
            m = re.match(r"^/api/chapters/([\w-]+)/versions$", path)
            if m:
                return self.list_versions(m.group(1))
            m = re.match(r"^/api/chapters/([\w-]+)/branches$", path)
            if m:
                return self.chapter_branches(m.group(1))
            if path == "/api/ai/config":
                cfg = dict(DB["config"])
                key = cfg.pop("apiKey", "") or ""
                cfg["routes"] = effective_routes()
                cfg["hasKey"] = bool(key)
                cfg["keyHint"] = (key[:4] + "••••" + key[-4:]) if len(key) > 8 else ("已保存" if key else "")
                embed_key = cfg.pop("embeddingApiKey", "") or ""
                cfg["hasEmbeddingKey"] = bool(embed_key)
                cfg["embeddingKeyHint"] = (embed_key[:4] + "••••" + embed_key[-4:]) if len(embed_key) > 8 else ("已保存" if embed_key else "")
                return self.send_json(cfg)
            if path == "/api/usage":
                project = find_project((parse_qs(parsed.query).get("projectId") or [""])[0])
                if not project:
                    return self.send_error_json("项目不存在", 404)
                return self.send_json(usage_summary(project))
            if path == "/api/prompts":
                return self.list_prompts(parse_qs(parsed.query))
            if path == "/api/skills":
                return self.list_skills(parse_qs(parsed.query))
            if path == "/api/library":
                return self.library_list(parse_qs(parsed.query))
            if path == "/api/books":
                return self.books_list()
            if path == "/api/backup":
                stamp = time.strftime("%Y%m%d-%H%M")
                return self.send_bytes(build_backup_zip(), "application/zip",
                                       "inkweave-backup-%s.inkweave" % stamp)
            if path == "/api/snapshots":
                return self.send_json({"snapshots": list_snapshots(), "keep": SNAPSHOT_KEEP})
            if path == "/api/trash":
                purge_trash()
                rows = [{"id": x.get("id"), "title": x.get("title"), "deletedAt": x.get("deletedAt"),
                         "projectId": x.get("projectId")} for x in DB.get("trash") or []]
                return self.send_json({"items": rows, "days": TRASH_DAYS})
            m = re.match(r"^/api/projects/([\w-]+)/conflicts$", path)
            if m:
                return self.send_json(project_conflicts(m.group(1)))
            if path == "/api/books/search":
                return self.books_search(parse_qs(parsed.query))
            if path == "/api/bookmarks":
                return self.bookmarks_list(parse_qs(parsed.query))
            if path == "/api/dictate/status":
                ok, detail = sapi_available()
                return self.send_json({"available": ok, "engine": "sapi" if ok else "",
                                       "detail": detail, "platform": sys.platform})
            if path == "/api/dictate/poll":
                q = parse_qs(parsed.query)
                since = 0
                try:
                    since = int((q.get("since") or ["0"])[0])
                except ValueError:
                    since = 0
                return self.send_json(DICTATION.poll(since))
            if path == "/api/books/index/status":
                return self.send_json(index_status())
            m = re.match(r"^/api/books/([\w-]+)/cover$", path)
            if m:
                return self.book_cover(m.group(1))
            m = re.match(r"^/api/books/([\w-]+)/chapters$", path)
            if m:
                return self.book_chapters_api(m.group(1))
            m = re.match(r"^/api/books/([\w-]+)/chapter$", path)
            if m:
                return self.book_chapter_api(m.group(1), parse_qs(parsed.query))
            m = re.match(r"^/api/books/([\w-]+)$", path)
            if m:
                return self.book_detail(m.group(1))
            if path == "/api/search":
                return self.search(parse_qs(parsed.query))
            return self.serve_static(path)
        except (BrokenPipeError, ConnectionResetError):
            return
        except Exception as exc:
            return self.send_error_json("服务器错误：%s" % exc, 500)

    def do_POST(self):
        if not self._guard_request():
            return
        path = unquote(urlparse(self.path).path)
        if path == "/api/backup/restore":
            length = int(self.headers.get("Content-Length") or 0)
            if not length:
                return self.send_error_json("没有收到备份文件", 400)
            if length > 512 * 1024 * 1024:
                return self.send_error_json("备份包超过 512MB", 413)
            raw = self.rfile.read(length)
            try:
                return self.send_json({"ok": True, **restore_backup_zip(raw)})
            except ValueError as exc:
                return self.send_error_json(str(exc), 400)
        try:
            body = self.read_body()
        except RequestTooLarge as exc:
            return self.send_error_json(str(exc), 413)
        except (BrokenPipeError, ConnectionResetError):
            return
        # 让本轮请求里的模型调用都记到对应作品账上
        usage_pid = body.get("projectId") or ""
        if not usage_pid and body.get("chapterId"):
            chapter = next((c for c in DB["chapters"] if c["id"] == body.get("chapterId")), None)
            if chapter:
                usage_pid = chapter.get("projectId")
        if not usage_pid and body.get("id") and "/api/skills/" in path:
            skill = next((s for s in DB.get("skills", []) if s.get("id") == body.get("id")), None)
            if skill:
                usage_pid = skill.get("projectId")
        USAGE_CTX.project_id = usage_pid or None
        try:
            if path == "/api/projects":
                return self.create_project(body)
            if path == "/api/snapshots":
                return self.send_json({"ok": True, "snapshot": snapshot_now("manual")})
            if path == "/api/snapshots/restore":
                try:
                    return self.send_json({"ok": True, **restore_snapshot(str(body.get("name") or ""))})
                except ValueError as exc:
                    return self.send_error_json(str(exc), 400)
            if path == "/api/trash/empty":
                DB["trash"] = []
                save_db()
                return self.send_json({"ok": True})
            m = re.match(r"^/api/trash/([\w-]+)/restore$", path)
            if m:
                try:
                    project = restore_trash(m.group(1))
                    return self.send_json({"ok": True, "project": project})
                except ValueError as exc:
                    return self.send_error_json(str(exc), 400)
            if path == "/api/lan/start":
                return self.send_json({"ok": True, **lan_start()})
            if path == "/api/lan/stop":
                return self.send_json(lan_stop())
            if path == "/api/lan/pull":
                try:
                    return self.send_json({"ok": True, **lan_pull(body.get("url"), body.get("code"))})
                except ValueError as exc:
                    return self.send_error_json(str(exc), 400)
            m = re.match(r"^/api/projects/([\w-]+)/replace$", path)
            if m:
                try:
                    return self.send_json(project_replace(m.group(1), body, apply=bool(body.get("apply"))))
                except ValueError as exc:
                    return self.send_error_json(str(exc), 400)
            if path == "/api/usage/clear":
                return self.clear_usage(body)
            if path == "/api/prompts":
                return self.create_prompt(body)
            if path == "/api/skills":
                return self.create_skill(body)
            m = re.match(r"^/api/skills/([\w-]+)/run$", path)
            if m:
                return self.run_skill(m.group(1), body)
            if path == "/api/deslop/scan":
                return self.deslop_scan(body)
            m = re.match(r"^/api/chapters/([\w-]+)/deslop/suggest$", path)
            if m:
                return self.deslop_suggest(m.group(1), body)
            m = re.match(r"^/api/chapters/([\w-]+)/commit/extract$", path)
            if m:
                return self.chapter_commit_extract(m.group(1), body)
            m = re.match(r"^/api/chapters/([\w-]+)/commit$", path)
            if m:
                return self.chapter_commit(m.group(1), body)
            m = re.match(r"^/api/chapters/([\w-]+)/audit$", path)
            if m:
                return self.chapter_audit(m.group(1), body)
            m = re.match(r"^/api/chapters/([\w-]+)/revise$", path)
            if m:
                return self.chapter_revise(m.group(1), body)
            m = re.match(r"^/api/projects/([\w-]+)/style/analyze$", path)
            if m:
                return self.style_analyze(m.group(1), body)
            m = re.match(r"^/api/projects/([\w-]+)/deconstruct$", path)
            if m:
                return self.project_deconstruct(m.group(1), body)
            m = re.match(r"^/api/projects/([\w-]+)/market$", path)
            if m:
                return self.project_market(m.group(1), body)
            m = re.match(r"^/api/projects/([\w-]+)/replace/undo$", path)
            if m:
                return self.project_replace_undo(m.group(1), body)
            if path == "/api/books/index/rebuild":
                ensure_book_index(force=True)
                return self.send_json({"ok": True, "index": index_status()})
            if path == "/api/items":
                return self.create_item(body)
            if path == "/api/items/reorder":
                return self.reorder(body)
            if path == "/api/ai/preview":
                return self.ai_preview(body)
            if path == "/api/ai/stream":
                return self.ai_stream(body)
            if path == "/api/ai/candidates":
                return self.ai_candidates(body)
            if path == "/api/ai/test":
                return self.ai_test(body)
            if path == "/api/shutdown":
                if self.headers.get("X-InkWeave-Action") != "quit":
                    return self.send_error_json("禁止的操作", 403)
                self.send_json({"ok": True})
                threading.Timer(1.0, lambda: os._exit(0)).start()
                return
            if path == "/api/library/import":
                return self.import_materials(body)
            if path == "/api/bookmarks":
                return self.bookmarks_create(body)
            if path == "/api/dictate/start":
                try:
                    silence = int(body.get("silenceMs") or 2200)
                except (TypeError, ValueError):
                    silence = 2200
                ok, detail = sapi_available()
                if not ok:
                    return self.send_json({"ok": False, "error": detail, "platform": sys.platform}, 400)
                if not DICTATION.start(silence, str(body.get("waveFile") or "")):
                    return self.send_json({"ok": False, "error": DICTATION.error or "启动失败"}, 500)
                return self.send_json({"ok": True, "engine": "sapi"})
            if path == "/api/dictate/stop":
                DICTATION.stop()
                return self.send_json({"ok": True})
            m = re.match(r"^/api/books/([\w-]+)/progress$", path)
            if m:
                return self.book_progress_save(m.group(1), body)
            if path == "/api/books/import":
                return self.book_import(body)
            if path == "/api/books/append":
                return self.book_append(body)
            m = re.match(r"^/api/books/([\w-]+)/reparse$", path)
            if m:
                return self.book_reparse(m.group(1), body)
            if path == "/api/import/extract":
                return self.import_extract(body)
            if path == "/api/import/preview":
                return self.import_preview(body)
            if path == "/api/import/commit":
                return self.import_commit(body)
            m = re.match(r"^/api/chapters/([\w-]+)/versions$", path)
            if m:
                return self.create_version(m.group(1), body)
            m = re.match(r"^/api/chapters/([\w-]+)/branches$", path)
            if m:
                return self.create_branch(m.group(1), body)
            m = re.match(r"^/api/chapters/([\w-]+)/versions/([\w-]+)/restore$", path)
            if m:
                return self.restore_version(m.group(1), m.group(2))
            m = re.match(r"^/api/chapters/([\w-]+)/branches/([\w-]+)/restore$", path)
            if m:
                return self.restore_branch(m.group(1), m.group(2))
            m = re.match(r"^/api/chapters/([\w-]+)/gate$", path)
            if m:
                return self.chapter_gate(m.group(1))
            m = re.match(r"^/api/chapters/([\w-]+)/states/suggest$", path)
            if m:
                return self.suggest_states(m.group(1))
            return self.send_error_json("未知接口", 404)
        except (BrokenPipeError, ConnectionResetError):
            return
        except Exception as exc:
            return self.send_error_json("服务器错误：%s" % exc, 500)

    def do_PATCH(self):
        if not self._guard_request():
            return
        path = unquote(urlparse(self.path).path)
        try:
            body = self.read_body()
        except RequestTooLarge as exc:
            return self.send_error_json(str(exc), 413)
        except (BrokenPipeError, ConnectionResetError):
            return
        try:
            m = re.match(r"^/api/projects/([\w-]+)$", path)
            if m:
                return self.patch_project(m.group(1), body)
            m = re.match(r"^/api/items/(\w+)/([\w-]+)$", path)
            if m:
                return self.patch_item(m.group(1), m.group(2), body)
            if path == "/api/ai/config":
                return self.patch_config(body)
            m = re.match(r"^/api/chapters/([\w-]+)/branches/([\w-]+)$", path)
            if m:
                return self.patch_branch(m.group(1), m.group(2), body)
            m = re.match(r"^/api/prompts/([\w-]+)$", path)
            if m:
                return self.patch_prompt(m.group(1), body)
            m = re.match(r"^/api/skills/([\w-]+)$", path)
            if m:
                return self.patch_skill(m.group(1), body)
            m = re.match(r"^/api/books/([\w-]+)/chapters/(\d+)$", path)
            if m:
                return self.book_chapter_rename(m.group(1), int(m.group(2)), body)
            m = re.match(r"^/api/books/([\w-]+)$", path)
            if m:
                return self.book_update(m.group(1), body)
            return self.send_error_json("未知接口", 404)
        except Exception as exc:
            return self.send_error_json("服务器错误：%s" % exc, 500)

    def do_DELETE(self):
        if not self._guard_request():
            return
        path = unquote(urlparse(self.path).path)
        try:
            m = re.match(r"^/api/projects/([\w-]+)$", path)
            if m:
                return self.delete_project(m.group(1))
            m = re.match(r"^/api/items/(\w+)/([\w-]+)$", path)
            if m:
                return self.delete_item(m.group(1), m.group(2))
            m = re.match(r"^/api/books/([\w-]+)$", path)
            if m:
                return self.book_delete(m.group(1))
            m = re.match(r"^/api/bookmarks/([\w-]+)$", path)
            if m:
                return self.bookmarks_delete(m.group(1))
            m = re.match(r"^/api/chapters/([\w-]+)/versions/([\w-]+)$", path)
            if m:
                return self.delete_version(m.group(1), m.group(2))
            m = re.match(r"^/api/chapters/([\w-]+)/branches/([\w-]+)$", path)
            if m:
                return self.delete_branch(m.group(1), m.group(2))
            m = re.match(r"^/api/prompts/([\w-]+)$", path)
            if m:
                return self.delete_prompt(m.group(1))
            m = re.match(r"^/api/trash/([\w-]+)$", path)
            if m:
                before = len(DB["trash"])
                DB["trash"] = [x for x in DB["trash"] if x.get("id") != m.group(1)]
                save_db()
                return self.send_json({"ok": True, "removed": before - len(DB["trash"])})
            m = re.match(r"^/api/skills/([\w-]+)$", path)
            if m:
                return self.delete_skill(m.group(1))
            return self.send_error_json("未知接口", 404)
        except Exception as exc:
            return self.send_error_json("服务器错误：%s" % exc, 500)

    # ---- chapter versions ----
    def list_versions(self, chapter_id):
        chapter = next((c for c in DB["chapters"] if c["id"] == chapter_id), None)
        if not chapter:
            return self.send_error_json("章节不存在", 404)
        versions = sorted(
            [v for v in DB["versions"] if v.get("chapterId") == chapter_id],
            key=lambda v: v.get("createdAt", ""), reverse=True)
        return self.send_json({"versions": versions[:30], "limit": VERSION_LIMIT})

    def _snapshot(self, chapter, note):
        version = {
            "id": new_id("v_"),
            "projectId": chapter["projectId"],
            "chapterId": chapter["id"],
            "title": chapter.get("title", ""),
            "content": chapter.get("content", ""),
            "outline": chapter.get("outline", ""),
            "summary": chapter.get("summary", ""),
            "status": chapter.get("status", "draft"),
            "words": count_words(chapter.get("content", "")),
            "note": note or "手动快照",
            "createdAt": now_iso_ms(),
        }
        DB["versions"].append(version)
        siblings = sorted(
            [v for v in DB["versions"] if v.get("chapterId") == chapter["id"]],
            key=lambda v: v.get("createdAt", ""))
        excess = len(siblings) - VERSION_LIMIT
        if excess > 0:
            drop = {v["id"] for v in siblings[:excess]}
            DB["versions"] = [v for v in DB["versions"] if v["id"] not in drop]
        return version

    def create_version(self, chapter_id, body):
        with DB_LOCK:
            chapter = next((c for c in DB["chapters"] if c["id"] == chapter_id), None)
            if not chapter:
                return self.send_error_json("章节不存在", 404)
            version = self._snapshot(chapter, (body.get("note") or "").strip() or "手动快照")
            touch_project(chapter["projectId"])
            save_db()
        self.send_json({"version": version})

    def restore_version(self, chapter_id, version_id):
        with DB_LOCK:
            chapter = next((c for c in DB["chapters"] if c["id"] == chapter_id), None)
            version = next((v for v in DB["versions"]
                            if v["id"] == version_id and v.get("chapterId") == chapter_id), None)
            if not chapter or not version:
                return self.send_error_json("版本不存在", 404)
            # 恢复前先备份当前状态，避免二次误操作
            self._snapshot(chapter, "恢复前自动备份")
            for field in ("title", "content", "outline", "summary", "status"):
                if field in version:
                    chapter[field] = version[field]
            chapter["updatedAt"] = now_iso()
            chapter["rev"] = int(chapter.get("rev") or 0) + 1
            record_word_snapshot(chapter["projectId"])
            touch_project(chapter["projectId"])
            save_db()
        versions = sorted(
            [v for v in DB["versions"] if v.get("chapterId") == chapter_id],
            key=lambda v: v.get("createdAt", ""), reverse=True)
        self.send_json({"chapter": chapter, "versions": versions[:30]})

    def delete_version(self, chapter_id, version_id):
        with DB_LOCK:
            version = next((v for v in DB["versions"]
                            if v["id"] == version_id and v.get("chapterId") == chapter_id), None)
            if not version:
                return self.send_error_json("版本不存在", 404)
            DB["versions"] = [v for v in DB["versions"] if v["id"] != version_id]
            save_db()
        self.send_json({"ok": True})

    # ---- 章节分支：命名剧情线/备选稿，可安全切换 ----
    def chapter_branches(self, chapter_id):
        chapter = next((c for c in DB["chapters"] if c["id"] == chapter_id), None)
        if not chapter:
            return self.send_error_json("章节不存在", 404)
        branches = sorted(chapter.get("branches") or [], key=lambda b: b.get("createdAt", ""), reverse=True)
        return self.send_json({"branches": branches, "limit": BRANCH_LIMIT})

    def create_branch(self, chapter_id, body):
        with DB_LOCK:
            chapter = next((c for c in DB["chapters"] if c["id"] == chapter_id), None)
            if not chapter:
                return self.send_error_json("章节不存在", 404)
            branches = chapter.setdefault("branches", [])
            if len(branches) >= BRANCH_LIMIT:
                return self.send_error_json("分支已达上限 %d 个，请先删除旧分支" % BRANCH_LIMIT, 400)
            name = str(body.get("name") or "").strip()[:80] or "分支 %d" % (len(branches) + 1)
            branch = {
                "id": new_id("b_"), "chapterId": chapter_id, "projectId": chapter["projectId"],
                "name": name, "note": str(body.get("note") or "").strip()[:240],
                "title": chapter.get("title", ""), "content": chapter.get("content", ""),
                "outline": chapter.get("outline", ""), "summary": chapter.get("summary", ""),
                "status": chapter.get("status", "draft"),
                "words": count_words(chapter.get("content", "")),
                "createdAt": now_iso_ms(), "updatedAt": now_iso_ms(),
            }
            branches.append(branch)
            touch_project(chapter["projectId"])
            save_db()
        self.send_json({"branch": branch, "branches": sorted(branches, key=lambda b: b.get("createdAt", ""), reverse=True)})

    def restore_branch(self, chapter_id, branch_id):
        with DB_LOCK:
            chapter = next((c for c in DB["chapters"] if c["id"] == chapter_id), None)
            branch = next((b for b in (chapter or {}).get("branches", []) if b.get("id") == branch_id), None)
            if not chapter or not branch:
                return self.send_error_json("分支不存在", 404)
            self._snapshot(chapter, "切换分支前自动备份")
            for field in ("title", "content", "outline", "summary", "status"):
                if field in branch:
                    chapter[field] = branch[field]
            chapter["updatedAt"] = now_iso()
            chapter["rev"] = int(chapter.get("rev") or 0) + 1
            record_word_snapshot(chapter["projectId"])
            touch_project(chapter["projectId"])
            save_db()
            branches = sorted(chapter.get("branches") or [], key=lambda b: b.get("createdAt", ""), reverse=True)
            versions = sorted(
                [v for v in DB["versions"] if v.get("chapterId") == chapter_id],
                key=lambda v: v.get("createdAt", ""), reverse=True)
        self.send_json({"chapter": chapter, "branches": branches, "versions": versions[:30]})

    def patch_branch(self, chapter_id, branch_id, body):
        with DB_LOCK:
            chapter = next((c for c in DB["chapters"] if c["id"] == chapter_id), None)
            branch = next((b for b in (chapter or {}).get("branches", []) if b.get("id") == branch_id), None)
            if not branch:
                return self.send_error_json("分支不存在", 404)
            if "name" in body:
                branch["name"] = str(body.get("name") or "").strip()[:80] or branch["name"]
            if "note" in body:
                branch["note"] = str(body.get("note") or "").strip()[:240]
            branch["updatedAt"] = now_iso_ms()
            touch_project(chapter["projectId"])
            save_db()
        self.send_json({"branch": branch})

    def delete_branch(self, chapter_id, branch_id):
        with DB_LOCK:
            chapter = next((c for c in DB["chapters"] if c["id"] == chapter_id), None)
            if not chapter:
                return self.send_error_json("章节不存在", 404)
            branches = chapter.get("branches") or []
            if not any(b.get("id") == branch_id for b in branches):
                return self.send_error_json("分支不存在", 404)
            chapter["branches"] = [b for b in branches if b.get("id") != branch_id]
            touch_project(chapter["projectId"])
            save_db()
        self.send_json({"ok": True})

    def chapter_gate(self, chapter_id):
        chapter = next((c for c in DB["chapters"] if c["id"] == chapter_id), None)
        if not chapter:
            return self.send_error_json("章节不存在", 404)
        gate = run_chapter_gate(chapter)
        with DB_LOCK:
            chapter["gate"] = gate
            touch_project(chapter["projectId"])
            save_db()
        self.send_json({"gate": gate})

    # ---- 去 AI 味：本地扫描 + 段落级改写建议 ----
    def deslop_scan(self, body):
        text = body.get("text")
        if not isinstance(text, str) or not text.strip():
            chapter_id = body.get("chapterId")
            chapter = next((c for c in DB["chapters"] if c["id"] == chapter_id), None)
            if not chapter:
                return self.send_error_json("请提供正文或章节", 400)
            text = chapter.get("content") or ""
        if not text.strip():
            return self.send_error_json("正文为空，先写一段再扫描", 400)
        if len(text) > 300_000:
            return self.send_error_json("文本过大（上限 30 万字符）", 400)
        return self.send_json({"scan": scan_ai_tone(text)})

    def deslop_suggest(self, chapter_id, body):
        chapter = next((c for c in DB["chapters"] if c["id"] == chapter_id), None)
        if not chapter:
            return self.send_error_json("章节不存在", 404)
        text = body.get("text")
        if not isinstance(text, str) or not text.strip():
            text = chapter.get("content") or ""
        if not text.strip():
            return self.send_error_json("正文为空，先写一段再改写", 400)
        if len(text) > 60_000:
            return self.send_error_json("单次改写上限 6 万字符；请分章或选中一段处理", 400)
        scan = scan_ai_tone(text)
        cfg = self.resolve_ai_target(body, "check")
        demo = not bool(cfg.get("apiKey"))
        if not scan["hits"]:
            return self.send_json({"scan": scan, "suggestions": [], "demo": demo, "model": "demo" if demo else cfg.get("model")})
        if demo:
            suggestions = demo_deslop_suggestions(text)
        else:
            paragraphs = split_paragraphs(text)
            if not paragraphs:
                return self.send_error_json("正文没有可处理的段落", 400)
            numbered = "\n".join("[%d] %s" % (i, p) for i, p in enumerate(paragraphs))
            hit_labels = "、".join("%s×%d" % (h["label"], h["count"]) for h in scan["hits"][:8])
            messages = [
                {"role": "system", "content": (
                    "你是中文长篇小说的文字编辑。只做去 AI 味的文字改写，不改人物、事实、时间、地点、"
                    "承诺、伏笔、对话信息和情节顺序；不新增设定，不删关键动作。"
                    "只输出严格 JSON，不要 Markdown、不要解释。格式："
                    "{\"suggestions\":[{\"index\":0,\"rewrite\":\"改写后的完整段落\",\"reason\":\"改了什么\"}]}。"
                    "只返回确有必要的段落；没有问题的段落不要返回。"
                )},
                {"role": "user", "content": (
                    "本地扫描命中的问题：%s\n\n请逐段检查下列正文，只改写有明显 AI 腔、总结腔、"
                    "套路化情绪或重复修饰的段落。保留原段落中的事实与人物信息。\n\n%s"
                    % (hit_labels, numbered)
                )},
            ]
            try:
                raw = upstream_complete(cfg, messages, max_tokens=2400, temperature=0.2)
            except Exception as exc:
                return self.send_error_json("改写建议生成失败：%s" % exc, 502)
            suggestions = parse_deslop_result(raw, paragraphs)
            if not suggestions:
                return self.send_error_json("模型没有返回可解析的改写建议，请重试或降低章节长度", 502)
            for item in suggestions:
                item["original"] = paragraphs[item["index"]]
        return self.send_json({
            "scan": scan,
            "suggestions": suggestions,
            "demo": demo,
            "model": "demo" if demo else (cfg.get("model") or "model"),
        })

    # ---- 章节提交、事实账本与双时间线 ----
    def chapter_commit_extract(self, chapter_id, body):
        chapter = next((c for c in DB["chapters"] if c["id"] == chapter_id), None)
        if not chapter:
            return self.send_error_json("章节不存在", 404)
        text = body.get("text")
        if not isinstance(text, str) or not text.strip():
            text = chapter.get("content") or ""
        if not text.strip():
            return self.send_error_json("正文为空，先写一段再提取", 400)
        if len(text) > 60_000:
            return self.send_error_json("单次提取上限 6 万字符", 400)
        chars = [c for c in DB["characters"] if c.get("projectId") == chapter.get("projectId")]
        cfg = self.resolve_ai_target(body, "check")
        demo = not bool(cfg.get("apiKey"))
        if demo:
            result = demo_commit_extract(text, chars)
        else:
            names = "、".join(str(c.get("name") or "") for c in chars if c.get("name"))
            existing = chapter.get("ledger") or {}
            messages = [
                {"role": "system", "content": (
                    "你是长篇小说的连续性编辑。请从本章正文中抽取已发生、可核对的事实，"
                    "不要推测，不要补写正文没有发生的事。每条事实必须给出正文中的连续原文 quote。"
                    "区分：读者已知（正文已经明说，或读者可直接从正文推出的信息）与"
                    "作者真相（作者设定中真实、但正文尚未揭示给读者的信息）。"
                    "只输出严格 JSON：{\"facts\":[{\"subject\":\"\",\"predicate\":\"\",\"object\":\"\",\"quote\":\"\"}],"
                    "\"readerKnown\":[\"\"],\"authorTruth\":[\"\"]}。"
                )},
                {"role": "user", "content": (
                    "本章：%s\n人物：%s\n已有账本：%s\n\n正文：\n%s"
                    % (chapter.get("title") or "", names or "（无）",
                       json.dumps(existing, ensure_ascii=False)[:1500], text)
                )},
            ]
            try:
                raw = upstream_complete(cfg, messages, max_tokens=2200, temperature=0.2)
            except Exception as exc:
                return self.send_error_json("事实提取失败：%s" % exc, 502)
            result = parse_commit_result(raw, text)
            if not result["facts"] and not result["readerKnown"] and not result["authorTruth"]:
                return self.send_error_json("模型没有返回可解析的事实；请重试或手动填写", 502)
        return self.send_json({
            **result,
            "demo": demo,
            "model": "demo" if demo else (cfg.get("model") or "model"),
        })

    def chapter_commit(self, chapter_id, body):
        chapter = next((c for c in DB["chapters"] if c["id"] == chapter_id), None)
        if not chapter:
            return self.send_error_json("章节不存在", 404)
        raw_facts = body.get("facts") or []
        if not isinstance(raw_facts, list):
            return self.send_error_json("facts 必须是数组", 400)
        facts = []
        content = chapter.get("content") or ""
        for item in raw_facts[:50]:
            if not isinstance(item, dict):
                continue
            subject = str(item.get("subject") or "").strip()[:80]
            predicate = str(item.get("predicate") or "").strip()[:80]
            obj = str(item.get("object") or "").strip()[:160]
            quote = str(item.get("quote") or "").strip()[:500]
            if not subject or not predicate:
                continue
            facts.append({
                "id": new_id("fact_"),
                "subject": subject,
                "predicate": predicate,
                "object": obj,
                "quote": quote,
                "verified": bool(quote) and (quote in content or re.sub(r"\s+", "", quote) in re.sub(r"\s+", "", content)),
            })
        def clean_list(value, limit=50):
            if not isinstance(value, list):
                return []
            out = []
            for entry in value[:limit]:
                text = str(entry).strip() if entry is not None else ""
                if text:
                    out.append(text[:500])
            return out
        reader_known = clean_list(body.get("readerKnown"))
        author_truth = clean_list(body.get("authorTruth"))
        with DB_LOCK:
            self._snapshot(chapter, "章节提交前自动备份")
            old_ledger = chapter.get("ledger") or {}
            chapter["ledger"] = {
                "committedAt": now_iso(),
                "version": int(old_ledger.get("version") or 0) + 1,
                "facts": facts,
                "readerKnown": reader_known,
                "authorTruth": author_truth,
            }
            chapter["updatedAt"] = now_iso()
            chapter["rev"] = int(chapter.get("rev") or 0) + 1
            touch_project(chapter["projectId"])
            save_db()
        self.send_json({"chapter": chapter, "ledger": chapter["ledger"]})

    # ---- 多维审稿与自动修订循环 ----
    def chapter_audit(self, chapter_id, body):
        chapter = next((c for c in DB["chapters"] if c["id"] == chapter_id), None)
        if not chapter:
            return self.send_error_json("章节不存在", 404)
        project = find_project(chapter.get("projectId"))
        text = body.get("text")
        local_chapter = chapter
        if isinstance(text, str) and text.strip():
            local_chapter = {**chapter, "content": text}
        audit = audit_chapter_local(local_chapter, project)
        cfg = self.resolve_ai_target(body, "check")
        demo = not bool(cfg.get("apiKey"))
        model_issues = []
        model_error = ""
        if body.get("useModel") and not demo:
            issues = [
                {"dimension": d["label"], "score": d["score"], "evidence": d["evidence"], "advice": d["advice"]}
                for d in audit["dimensions"] if d["status"] != "good"
            ]
            messages = [
                {"role": "system", "content": (
                    "你是长篇小说审稿编辑。只基于给定正文与本地检查结果，找具体、可操作的问题；"
                    "不要编造正文没有的细节，不要提空泛建议。只输出严格 JSON："
                    "{\"issues\":[{\"dimension\":\"\",\"severity\":\"high|medium|low\","
                    "\"problem\":\"\",\"evidence\":\"\",\"suggestion\":\"\"}]}。"
                )},
                {"role": "user", "content": (
                    "章节：%s\n本地检查：%s\n正文：\n%s"
                    % (chapter.get("title") or "", json.dumps(issues, ensure_ascii=False),
                       (local_chapter.get("content") or "")[:20000])
                )},
            ]
            try:
                raw = upstream_complete(cfg, messages, max_tokens=1800, temperature=0.2)
                model_issues = parse_audit_issues(raw)
            except Exception as exc:
                model_error = str(exc)
        return self.send_json({
            "audit": audit,
            "modelIssues": model_issues,
            "modelError": model_error,
            "demo": demo,
            "model": "demo" if demo else (cfg.get("model") or "model"),
        })

    def chapter_revise(self, chapter_id, body):
        chapter = next((c for c in DB["chapters"] if c["id"] == chapter_id), None)
        if not chapter:
            return self.send_error_json("章节不存在", 404)
        project = find_project(chapter.get("projectId"))
        text = body.get("text")
        if not isinstance(text, str) or not text.strip():
            text = chapter.get("content") or ""
        if not text.strip():
            return self.send_error_json("正文为空，先写一段再修订", 400)
        rounds = max(1, min(3, int(body.get("rounds") or 2)))
        cfg = self.resolve_ai_target(body, "draft")
        demo = not bool(cfg.get("apiKey"))
        before = audit_chapter_local({**chapter, "content": text}, project)
        best_text = text
        best_audit = before
        round_log = []
        if demo:
            candidate = demo_deslop_rewrite(text)
            if candidate and candidate != text:
                candidate_audit = audit_chapter_local({**chapter, "content": candidate}, project)
                round_log.append({"round": 1, "score": candidate_audit["score"], "improved": candidate_audit["score"] > before["score"]})
                if candidate_audit["score"] >= before["score"]:
                    best_text, best_audit = candidate, candidate_audit
        else:
            for round_index in range(1, rounds + 1):
                issues = [
                    {"dimension": d["label"], "score": d["score"], "evidence": d["evidence"], "advice": d["advice"]}
                    for d in best_audit["dimensions"] if d["status"] != "good"
                ]
                messages = [
                    {"role": "system", "content": (
                        "你是中文长篇小说修订编辑。只输出修订后的完整正文，不要标题、解释或 Markdown。"
                        "必须保留人物、事实、时间、地点、承诺、伏笔、对话信息和情节顺序；"
                        "只处理给出的审稿问题，不要新增设定，不要删关键动作。"
                    )},
                    {"role": "user", "content": (
                        "章节：%s\n待处理问题：%s\n\n正文：\n%s"
                        % (chapter.get("title") or "", json.dumps(issues, ensure_ascii=False), best_text[:22000])
                    )},
                ]
                try:
                    raw = upstream_complete(cfg, messages, max_tokens=max(1000, min(4096, int(len(best_text) * 1.3))), temperature=0.25)
                except Exception:
                    break
                candidate = (raw or "").strip()
                if not candidate:
                    break
                candidate_audit = audit_chapter_local({**chapter, "content": candidate}, project)
                improved = candidate_audit["score"] > best_audit["score"]
                round_log.append({"round": round_index, "score": candidate_audit["score"], "improved": improved})
                if candidate_audit["score"] > best_audit["score"]:
                    best_text, best_audit = candidate, candidate_audit
                else:
                    break
        return self.send_json({
            "before": before,
            "after": best_audit,
            "text": best_text,
            "rounds": round_log,
            "improved": best_audit["score"] > before["score"],
            "demo": demo,
            "model": "demo" if demo else (cfg.get("model") or "model"),
        })

    def project_opening(self, project_id):
        project = find_project(project_id)
        if not project:
            return self.send_error_json("项目不存在", 404)
        chapters = sorted(
            [c for c in DB["chapters"] if c.get("projectId") == project_id],
            key=lambda c: c.get("order", 0))[:3]
        rows = []
        for chapter in chapters:
            audit = audit_chapter_local(chapter, project)
            rows.append({
                "chapterId": chapter["id"],
                "title": chapter.get("title") or "未命名章节",
                "order": chapter.get("order", 0),
                "score": audit["score"],
                "grade": audit["grade"],
                "summary": audit["summary"],
            })
        return self.send_json({
            "chapters": rows,
            "average": round(sum(r["score"] for r in rows) / len(rows)) if rows else 0,
        })

    def style_analyze(self, project_id, body):
        project = find_project(project_id)
        if not project:
            return self.send_error_json("项目不存在", 404)
        style = project.get("styleBible") or {}
        text = body.get("text")
        if not isinstance(text, str) or not text.strip():
            text = style.get("samples") or ""
        if not text.strip():
            return self.send_error_json("请先粘贴 2-5 段自己的文字作为声音样本", 400)
        if len(text) > 40_000:
            return self.send_error_json("样本过长（上限 4 万字符）", 400)
        local = analyze_style_text(text)
        cfg = self.resolve_ai_target(body, "check")
        demo = not bool(cfg.get("apiKey"))
        rules = list(local["rules"])
        voice = ""
        banned = []
        model_name = "local"
        if body.get("useModel") and not demo:
            messages = [
                {"role": "system", "content": (
                    "你是中文小说文体分析编辑。根据作者样本总结可执行的风格规则；"
                    "不要照抄内容，不要评价好坏，不要编造样本没有的特征。只输出严格 JSON："
                    "{\"voice\":\"叙述视角/语气/距离的概括\",\"rules\":[\"可执行规则\"],\"banned\":[\"应避免的写法\"]}。"
                )},
                {"role": "user", "content": "本地指标：%s\n\n样本：\n%s" % (
                    json.dumps(local["metrics"], ensure_ascii=False), text[:24000])},
            ]
            try:
                raw = upstream_complete(cfg, messages, max_tokens=1200, temperature=0.2)
                parsed = parse_style_result(raw)
                rules = (parsed["rules"] or rules)[:12]
                voice = parsed["voice"]
                banned = parsed["banned"]
                model_name = cfg.get("model") or "model"
            except Exception as exc:
                return self.send_error_json("风格样本分析失败：%s" % exc, 502)
        with DB_LOCK:
            project["styleBible"] = {
                "samples": text[:20000],
                "metrics": local["metrics"],
                "rules": rules,
                "analysis": local["analysis"],
                "voice": voice,
                "banned": banned,
                "analyzedAt": now_iso(),
                "model": model_name,
            }
            touch_project(project_id)
            save_db()
        self.send_json({"styleBible": project["styleBible"], "demo": demo, "model": model_name})

    def project_deconstruct(self, project_id, body):
        project = find_project(project_id)
        if not project:
            return self.send_error_json("项目不存在", 404)
        report = deconstruct_project(project)
        cfg = self.resolve_ai_target(body, "check")
        demo = not bool(cfg.get("apiKey"))
        model_name = "local"
        if body.get("useModel") and not demo:
            messages = [
                {"role": "system", "content": (
                    "你是中文小说拆书编辑。基于统计与样本，分析可复用技法、节奏与风险；"
                    "不要编造样本没有的内容，不要照抄正文。给出具体章节例子；只输出 JSON："
                    "{\"strengths\":[\"\"],\"weaknesses\":[\"\"],\"reusableTechniques\":[\"\"],\"pacing\":\"\"}。"
                )},
                {"role": "user", "content": (
                    "统计：%s\n章节抽样：%s"
                    % (json.dumps(report["metrics"], ensure_ascii=False),
                       json.dumps(report["chapters"][:8], ensure_ascii=False)[:6000])
                )},
            ]
            try:
                raw = upstream_complete(cfg, messages, max_tokens=1600, temperature=0.2)
                report["modelReport"] = {"raw": (raw or "").strip()[:6000]}
                model_name = cfg.get("model") or "model"
            except Exception as exc:
                return self.send_error_json("模型拆书失败：%s" % exc, 502)
        with DB_LOCK:
            report["model"] = model_name
            project["deconstruction"] = report
            touch_project(project_id)
            save_db()
        return self.send_json({"deconstruction": report, "demo": demo, "model": model_name})

    def project_market(self, project_id, body):
        project = find_project(project_id)
        if not project:
            return self.send_error_json("项目不存在", 404)
        old = project.get("market") or {}
        platform = str(body.get("platform") if body.get("platform") is not None else old.get("platform") or "").strip()[:60]
        genre = str(body.get("genre") if body.get("genre") is not None else old.get("genre") or "").strip()[:80]
        topic = str(body.get("topic") if body.get("topic") is not None else old.get("topic") or "").strip()[:200]
        notes = str(body.get("notes") if body.get("notes") is not None else old.get("notes") or "").strip()[:10000]
        entries_text = str(body.get("entriesText") if body.get("entriesText") is not None else old.get("entriesText") or "")[:100000]
        entries = parse_market_entries(entries_text, platform)
        report = build_market_report(entries)
        cfg = self.resolve_ai_target(body, "plan")
        demo = not bool(cfg.get("apiKey"))
        model_name = "local"
        model_report = {}
        if body.get("useModel") and not demo:
            messages = [
                {"role": "system", "content": (
                    "你是网文市场编辑。根据用户提供的榜单摘录与笔记，归纳题材机会、风险、"
                    "可用的钩子与标签；不要编造样本之外的数据。只输出 JSON："
                    "{\"summary\":\"\",\"opportunities\":[\"\"],\"risks\":[\"\"],\"recommendedHooks\":[\"\"],\"tags\":[\"\"]}。"
                )},
                {"role": "user", "content": "平台：%s\n题材：%s\n方向：%s\n笔记：%s\n榜单：%s" % (
                    platform, genre, topic, notes, json.dumps(entries[:80], ensure_ascii=False)[:8000])},
            ]
            try:
                raw = upstream_complete(cfg, messages, max_tokens=1400, temperature=0.3)
                model_report = parse_market_model(raw)
                model_name = cfg.get("model") or "model"
            except Exception as exc:
                return self.send_error_json("市场调研模型失败：%s" % exc, 502)
        with DB_LOCK:
            project["market"] = {
                "platform": platform, "genre": genre, "topic": topic, "notes": notes,
                "entriesText": entries_text, "entries": entries, "report": report,
                "modelReport": model_report, "updatedAt": now_iso(), "model": model_name,
            }
            touch_project(project_id)
            save_db()
        return self.send_json({
            "market": project["market"], "report": report, "modelReport": model_report,
            "demo": demo, "model": model_name,
        })

    def suggest_states(self, chapter_id):
        chapter = next((c for c in DB["chapters"] if c["id"] == chapter_id), None)
        if not chapter:
            return self.send_error_json("章节不存在", 404)
        project = find_project(chapter["projectId"])
        if not project:
            return self.send_error_json("项目不存在", 404)

        characters = [c for c in DB["characters"] if c.get("projectId") == project["id"]]
        if not characters:
            return self.send_error_json("还没有人物卡，先创建人物")
        characters = sorted(characters, key=lambda c: 0 if "主角" in c.get("role", "") else 1)[:8]

        chapters = sorted([c for c in DB["chapters"] if c.get("projectId") == project["id"]],
                          key=lambda c: c.get("order", 0))
        state_map = collect_character_states(chapters, chapter.get("order", 0))
        cfg = self.resolve_ai_target({}, "state")
        demo = not bool(cfg.get("apiKey"))

        if demo:
            suggestions = demo_state_suggestions(chapter, characters, state_map)
            self.send_json({"demo": True, "suggestions": suggestions,
                            "stats": {"characters": len(characters)}})
            return

        char_lines = []
        for c in characters:
            clean = lambda s: (s or "").strip().rstrip("。；;，, ")
            char_lines.append("- %s（%s）：%s；说话方式：%s；目标：%s；秘密：%s" % (
                c.get("name"), c.get("role"), clean(c.get("personality")),
                clean(c.get("speech")), clean(c.get("goal")), clean(c.get("secret"))))
        state_lines = []
        for c in characters:
            st = state_map.get(c["id"])
            if not st:
                continue
            parts = []
            for label, key in (("位置", "location"), ("状态", "condition"),
                               ("已知", "knowledge"), ("目标", "goal")):
                value = (st.get(key) or "").strip()
                if value:
                    parts.append("%s：%s" % (label, value))
            if parts:
                state_lines.append("- %s：%s" % (c.get("name"), "；".join(parts)))

        content = (chapter.get("content") or "")[-7000:]
        prompt = (
            "【作品】《%s》｜%s\n\n【人物卡】\n%s\n\n【已有状态（截至本章）】\n%s\n\n"
            "【本章正文】\n%s\n\n"
            "【任务】为每个在本章出场的角色，结算「本章结束时」的状态。"
            "只写有正文依据的内容，不确定的字段留空字符串；没有出场的角色不要输出。\n"
            "只输出 JSON 数组，不要 markdown、不要解释。格式：\n"
            '[{"name":"角色名","location":"位置","condition":"伤势或状态","knowledge":"已知信息","goal":"当前目标"}]'
        ) % (
            project.get("title"), project.get("genre"),
            "\n".join(char_lines),
            "\n".join(state_lines) or "（无历史状态）",
            content,
        )
        messages = [
            {"role": "system", "content": "你是严谨的小说编辑，只根据正文结算人物状态。只输出 JSON 数组。"},
            {"role": "user", "content": prompt},
        ]
        if not content.strip():
            return self.send_error_json("本章还没有正文，无法结算")

        try:
            text = upstream_complete(cfg, messages, 1200,
                                     temperature=float(cfg.get("temperature") or 0.3))
        except Exception as exc:
            return self.send_error_json("模型调用失败：%s" % exc, 502)
        try:
            rows = parse_state_json(text)
        except Exception:
            return self.send_error_json("模型返回不是合法 JSON，请重试或降低温度", 502)

        suggestions = []
        seen = set()
        for row in rows[:12]:
            if not isinstance(row, dict):
                continue
            name = str(row.get("name") or "").strip()
            character = next((c for c in characters if c.get("name") == name), None)
            if not character or character["id"] in seen:
                continue
            seen.add(character["id"])
            suggestions.append({
                "characterId": character["id"],
                "name": character.get("name"),
                "location": str(row.get("location") or "")[:60],
                "condition": str(row.get("condition") or "")[:120],
                "knowledge": str(row.get("knowledge") or "")[:300],
                "goal": str(row.get("goal") or "")[:200],
                "note": "",
            })
        self.send_json({
            "demo": False,
            "suggestions": suggestions,
            "stats": {"characters": len(characters), "chars": estimate_chars(messages)},
        })

    # ---- projects ----
    def create_project(self, body):
        title = (body.get("title") or "").strip()
        if not title:
            return self.send_error_json("请填写书名")
        pid = new_id("p_")
        now = now_iso()
        project = {
            "id": pid, "title": title,
            "genre": (body.get("genre") or "未分类").strip(),
            "logline": (body.get("logline") or "").strip(),
            "styleGuide": (body.get("styleGuide") or "").strip(),
            "styleBible": {"samples": "", "metrics": {}, "rules": [], "analysis": "",
                           "voice": "", "banned": [], "analyzedAt": "", "model": ""},
            "deconstruction": {},
            "market": {"platform": "", "genre": "", "topic": "", "notes": "",
                       "entriesText": "", "entries": [], "report": {}, "modelReport": {},
                       "updatedAt": ""},
            "skillRuns": [],
            "targetWords": 0, "dailyGoal": 0, "sprints": [],
            "createdAt": now, "updatedAt": now,
        }
        ensure_project_fields(project)
        with DB_LOCK:
            DB["projects"].append(project)
            # 新项目默认给一个第一章，降低冷启动成本
            DB["chapters"].append({
                "id": new_id("c_"), "projectId": pid, "title": "第一章", "volume": "卷一",
                "order": 1, "outline": "", "content": "", "summary": "", "status": "draft", "rev": 0, "updatedAt": now,
                "branches": [],
            })
            save_db()
        self.send_json({"project": project})

    def get_project(self, pid):
        project = find_project(pid)
        if not project:
            return self.send_error_json("项目不存在", 404)
        bundle = self.bundle(pid)
        bundle["project"] = project
        return self.send_json(bundle)

    def bundle(self, pid):
        project = find_project(pid)
        chapters = sorted([c for c in DB["chapters"] if c["projectId"] == pid], key=lambda c: c.get("order", 0))
        data = {
            "chapters": chapters,
            "characters": [c for c in DB["characters"] if c["projectId"] == pid],
            "lore": [l for l in DB["lore"] if l["projectId"] == pid],
            "outline": sorted([o for o in DB["outline"] if o["projectId"] == pid], key=lambda o: o.get("order", 0)),
            "foreshadows": [f for f in DB["foreshadows"] if f["projectId"] == pid],
            "volumes": [v for v in DB["volumes"] if v["projectId"] == pid],
            "materials": [m for m in DB["materials"] if m["projectId"] == pid],
            "timeline": sorted([t for t in DB["timeline"] if t["projectId"] == pid],
                               key=lambda t: (t.get("order", 0) or 0, t.get("createdAt", ""))),
            "citations": [x for x in DB.get("citations") or [] if x.get("projectId") == pid],
            "inbox": sorted([x for x in DB.get("inbox") or [] if x.get("projectId") == pid],
                            key=lambda x: x.get("createdAt", ""), reverse=True),
        }
        data["stats"] = {
            "words": sum(count_words(c.get("content")) for c in chapters),
            "chapters": len(chapters),
            "done": len([c for c in chapters if c.get("status") == "done"]),
            "characters": len(data["characters"]),
            "lore": len(data["lore"]),
            "pendingForeshadows": len([f for f in data["foreshadows"] if f.get("status") != "paid"]),
            "timeline": len(data["timeline"]),
        }
        data["usage"] = usage_summary(project)
        cfg = DB["config"]
        data["demo"] = not bool(cfg.get("apiKey"))
        return data

    def patch_project(self, pid, body):
        with DB_LOCK:
            project = find_project(pid)
            if not project:
                return self.send_error_json("项目不存在", 404)
            for field in ("title", "genre", "logline", "styleGuide"):
                if field in body:
                    project[field] = body[field]
            for field in ("targetWords", "dailyGoal"):
                if field in body:
                    try:
                        project[field] = max(0, int(body[field] or 0))
                    except (TypeError, ValueError):
                        project[field] = 0
            if isinstance(body.get("sprints"), list):
                clean_sprints = []
                for row in body["sprints"][-60:]:
                    if not isinstance(row, dict):
                        continue
                    clean_sprints.append({
                        "date": str(row.get("date") or "")[:10],
                        "minutes": max(0, int(row.get("minutes") or 0)),
                        "words": max(0, int(row.get("words") or 0)),
                        "target": max(0, int(row.get("target") or 0)),
                        "completed": bool(row.get("completed")),
                    })
                project["sprints"] = clean_sprints[-60:]
            if "styleSamples" in body:
                style = project.setdefault("styleBible", {})
                samples = str(body.get("styleSamples") or "")[:20000]
                if samples != style.get("samples", ""):
                    style.update({"samples": samples, "metrics": {}, "rules": [], "analysis": "",
                                  "voice": "", "banned": [], "analyzedAt": "", "model": ""})
            project["updatedAt"] = now_iso()
            save_db()
        self.send_json({"project": project})

    # ---- 提示词工坊 ----
    def list_prompts(self, query):
        project_id = (query.get("projectId") or [""])[0]
        prompts = [
            p for p in DB.get("prompts", [])
            if p.get("builtin") or not p.get("projectId") or (project_id and p.get("projectId") == project_id)
        ]
        prompts.sort(key=lambda p: (not p.get("builtin"), p.get("category") or "", p.get("title") or ""))
        return self.send_json({"prompts": prompts})

    def create_prompt(self, body):
        title = str(body.get("title") or "").strip()
        content = str(body.get("content") or "").strip()
        if not title:
            return self.send_error_json("请填写模板名称", 400)
        if not content:
            return self.send_error_json("请填写模板内容", 400)
        project_id = str(body.get("projectId") or "").strip()
        if project_id and not find_project(project_id):
            return self.send_error_json("项目不存在", 404)
        prompt = {
            "id": new_id("pt_"),
            "projectId": project_id,
            "title": title[:120],
            "category": str(body.get("category") or "自定义").strip()[:40],
            "mode": str(body.get("mode") or "continue").strip()[:30],
            "description": str(body.get("description") or "").strip()[:500],
            "content": content[:20000],
            "builtin": False,
            "createdAt": now_iso(),
            "updatedAt": now_iso(),
        }
        with DB_LOCK:
            DB.setdefault("prompts", []).append(prompt)
            save_db()
        self.send_json({"prompt": prompt})

    def patch_prompt(self, prompt_id, body):
        with DB_LOCK:
            prompt = next((p for p in DB.get("prompts", []) if p.get("id") == prompt_id), None)
            if not prompt:
                return self.send_error_json("模板不存在", 404)
            if prompt.get("builtin"):
                return self.send_error_json("内置模板不能直接修改；请复制为自定义模板", 400)
            if "title" in body:
                prompt["title"] = str(body.get("title") or "").strip()[:120] or prompt["title"]
            if "category" in body:
                prompt["category"] = str(body.get("category") or "自定义").strip()[:40]
            if "mode" in body:
                prompt["mode"] = str(body.get("mode") or "continue").strip()[:30]
            if "description" in body:
                prompt["description"] = str(body.get("description") or "").strip()[:500]
            if "content" in body:
                content = str(body.get("content") or "").strip()
                if content:
                    prompt["content"] = content[:20000]
            prompt["updatedAt"] = now_iso()
            save_db()
        self.send_json({"prompt": prompt})

    def delete_prompt(self, prompt_id):
        with DB_LOCK:
            prompt = next((p for p in DB.get("prompts", []) if p.get("id") == prompt_id), None)
            if not prompt:
                return self.send_error_json("模板不存在", 404)
            if prompt.get("builtin"):
                return self.send_error_json("内置模板不能删除", 400)
            DB["prompts"] = [p for p in DB.get("prompts", []) if p.get("id") != prompt_id]
            save_db()
        self.send_json({"ok": True})

    # ---- Skill 工作流 ----
    def list_skills(self, query):
        project_id = (query.get("projectId") or [""])[0]
        skills = [
            s for s in DB.get("skills", [])
            if s.get("builtin") or not s.get("projectId") or (project_id and s.get("projectId") == project_id)
        ]
        skills.sort(key=lambda s: (not s.get("builtin"), s.get("category") or "", s.get("title") or ""))
        return self.send_json({"skills": skills})

    def create_skill(self, body):
        title = str(body.get("title") or "").strip()
        steps = normalize_skill_steps(body.get("steps"))
        if not title:
            return self.send_error_json("请填写 Skill 名称", 400)
        if not steps:
            return self.send_error_json("至少写一个步骤", 400)
        project_id = str(body.get("projectId") or "").strip()
        if project_id and not find_project(project_id):
            return self.send_error_json("项目不存在", 404)
        skill = {
            "id": new_id("sk_"), "projectId": project_id, "title": title[:120],
            "category": str(body.get("category") or "自定义").strip()[:40],
            "description": str(body.get("description") or "").strip()[:500],
            "steps": steps, "builtin": False, "createdAt": now_iso(), "updatedAt": now_iso(),
        }
        with DB_LOCK:
            DB.setdefault("skills", []).append(skill)
            save_db()
        self.send_json({"skill": skill})

    def patch_skill(self, skill_id, body):
        with DB_LOCK:
            skill = next((s for s in DB.get("skills", []) if s.get("id") == skill_id), None)
            if not skill:
                return self.send_error_json("Skill 不存在", 404)
            if skill.get("builtin"):
                return self.send_error_json("内置 Skill 不能直接修改；请复制为自定义", 400)
            if "title" in body:
                skill["title"] = str(body.get("title") or "").strip()[:120] or skill["title"]
            if "category" in body:
                skill["category"] = str(body.get("category") or "自定义").strip()[:40]
            if "description" in body:
                skill["description"] = str(body.get("description") or "").strip()[:500]
            if "steps" in body:
                steps = normalize_skill_steps(body.get("steps"))
                if not steps:
                    return self.send_error_json("至少写一个步骤", 400)
                skill["steps"] = steps
            skill["updatedAt"] = now_iso()
            save_db()
        self.send_json({"skill": skill})

    def delete_skill(self, skill_id):
        with DB_LOCK:
            skill = next((s for s in DB.get("skills", []) if s.get("id") == skill_id), None)
            if not skill:
                return self.send_error_json("Skill 不存在", 404)
            if skill.get("builtin"):
                return self.send_error_json("内置 Skill 不能删除", 400)
            DB["skills"] = [s for s in DB.get("skills", []) if s.get("id") != skill_id]
            save_db()
        self.send_json({"ok": True})

    def run_skill(self, skill_id, body):
        skill = next((s for s in DB.get("skills", []) if s.get("id") == skill_id), None)
        if not skill:
            return self.send_error_json("Skill 不存在", 404)
        chapter = next((c for c in DB["chapters"] if c["id"] == body.get("chapterId")), None)
        if not chapter:
            return self.send_error_json("请选择章节", 404)
        project = find_project(chapter.get("projectId"))
        if not project:
            return self.send_error_json("项目不存在", 404)
        if skill.get("projectId") and skill.get("projectId") != project["id"]:
            return self.send_error_json("这个 Skill 不属于当前项目", 403)
        steps = (skill.get("steps") or [])[:6]
        if not steps:
            return self.send_error_json("Skill 没有步骤", 400)
        cfg_base = self.resolve_ai_target(body, "draft")
        demo = not bool(cfg_base.get("apiKey"))
        prev = str(body.get("input") or "")
        outputs = []
        started = now_iso()
        strict_stop = False
        for index, step in enumerate(steps, 1):
            mode = step.get("mode") or "continue"
            target = int(step.get("targetChars") or 1200)
            instruction = str(step.get("instruction") or "")
            instruction = instruction.replace("{{prev}}", prev).replace("{{input}}", str(body.get("input") or ""))
            template = get_prompt_template(step.get("templateId"), project["id"])
            selection = chapter.get("content", "") if mode in ("polish", "rewrite", "expand") else ""
            messages, stats = build_context(project, chapter, mode, instruction, selection, target, prompt_template=template)
            cfg = self.resolve_ai_target(body, task_for_mode(mode))
            try:
                if demo:
                    text = demo_generate(mode, project, chapter, instruction, selection, target)
                else:
                    text = upstream_complete(cfg, messages, max_tokens=max(800, min(4096, int(target * 1.4))), temperature=0.55).strip()
            except Exception as exc:
                outputs.append({
                    "index": index, "label": step.get("label") or "步骤", "agent": step.get("agent") or "", "mode": mode,
                    "instruction": instruction, "text": "", "stats": stats,
                    "check": {"type": step.get("check") or "audit", "passed": False, "score": None,
                              "summary": "模型调用失败：%s" % exc},
                })
                strict_stop = True
                break
            check = run_skill_check(step, text, chapter)
            outputs.append({
                "index": index, "label": step.get("label") or "步骤", "agent": step.get("agent") or "", "mode": mode,
                "instruction": instruction, "text": text, "stats": stats, "check": check,
            })
            prev = text
            if step.get("strict") and check and not check.get("passed"):
                strict_stop = True
                break
        run = {
            "id": new_id("run_"), "skillId": skill.get("id"), "skillTitle": skill.get("title"),
            "projectId": project["id"], "chapterId": chapter["id"], "startedAt": started,
            "finishedAt": now_iso(), "outputs": outputs, "finalText": outputs[-1]["text"] if outputs else "",
            "stoppedEarly": strict_stop, "demo": demo, "model": "demo" if demo else (cfg_base.get("model") or "model"),
        }
        with DB_LOCK:
            project["skillRuns"] = ((project.get("skillRuns") or []) + [run])[-10:]
            touch_project(project["id"])
            save_db()
        return self.send_json({"run": run, "demo": demo, "model": run["model"]})

    def delete_project(self, pid):
        with DB_LOCK:
            if not find_project(pid):
                return self.send_error_json("项目不存在", 404)
            entry = trash_project(pid)
        self.send_json({"ok": True, "trashId": (entry or {}).get("id", ""),
                        "message": "已移入回收站，%d 天内可恢复" % TRASH_DAYS})

    # ---- items ----
    def create_item(self, body):
        coll = body.get("collection")
        pid = body.get("projectId")
        if coll not in COLLECTIONS:
            return self.send_error_json("集合不存在")
        if not find_project(pid):
            return self.send_error_json("项目不存在", 404)
        data = body.get("data") or {}
        item = {"id": new_id(coll[0] + "_"), "projectId": pid, "updatedAt": now_iso()}
        item.update(data)
        item.setdefault("createdAt", item["updatedAt"])
        item["projectId"] = pid
        with DB_LOCK:
            if coll == "chapters":
                siblings = [c for c in DB["chapters"] if c["projectId"] == pid]
                item.setdefault("order", (max([c.get("order", 0) for c in siblings]) + 1) if siblings else 1)
                item.setdefault("title", "第%d章" % (len(siblings) + 1))
                item.setdefault("volume", siblings[0].get("volume", "卷一") if siblings else "卷一")
                item.setdefault("content", "")
                item.setdefault("outline", "")
                item.setdefault("summary", "")
                item.setdefault("status", "draft")
                item.setdefault("rev", 0)
                item.setdefault("branches", [])
            elif coll == "outline":
                siblings = [o for o in DB["outline"] if o["projectId"] == pid and o.get("level") == item.get("level")]
                item.setdefault("order", (max([o.get("order", 0) for o in siblings]) + 1) if siblings else 1)
                item.setdefault("level", "beat")
                item.setdefault("parentId", "")
            elif coll == "characters":
                item.setdefault("color", "#c9a227")
            elif coll == "lore":
                item.setdefault("keywords", [])
                item.setdefault("secondaryKeys", [])
                item.setdefault("useRegex", False)
                item.setdefault("stickyChapters", 0)
                item.setdefault("group", "")
                item.setdefault("alwaysOn", False)
                item.setdefault("priority", 3)
            elif coll == "timeline":
                siblings = [t for t in DB["timeline"] if t["projectId"] == pid]
                item.setdefault("order", (max([t.get("order", 0) for t in siblings]) + 1) if siblings else 1)
                item.setdefault("title", "新事件")
                item.setdefault("storyTime", "")
                item.setdefault("kind", "事件")
                item.setdefault("importance", 2)
                item.setdefault("chapterId", "")
                item.setdefault("characters", [])
                item.setdefault("summary", "")
            elif coll == "volumes":
                item.setdefault("volume", "")
                item.setdefault("summary", "")
            elif coll == "materials":
                item.setdefault("title", "")
                item.setdefault("content", "")
                item.setdefault("category", "我的素材")
                item.setdefault("tags", [])
                item.setdefault("source", "手动添加")
            DB[coll].append(item)
            if coll == "chapters":
                record_word_snapshot(pid)
            touch_project(pid)
            save_db()
        self.send_json({"item": item})

    def patch_item(self, coll, item_id, body):
        if coll not in COLLECTIONS:
            return self.send_error_json("集合不存在")
        with DB_LOCK:
            item = next((x for x in DB[coll] if x["id"] == item_id), None)
            if not item:
                return self.send_error_json("条目不存在", 404)
            if coll == "chapters" and not body.get("force") and "baseRev" in body:
                try:
                    base_rev = int(body.get("baseRev"))
                except (TypeError, ValueError):
                    base_rev = None
                if base_rev is not None and base_rev != int(item.get("rev") or 0):
                    return self.send_json({
                        "error": "章节已在其他窗口修改",
                        "conflict": True,
                        "item": item,
                    }, 409)
            for key, value in body.items():
                if key in ("id", "projectId", "baseRev", "force"):
                    continue
                item[key] = value
            item["updatedAt"] = now_iso()
            if coll == "chapters":
                item["rev"] = int(item.get("rev") or 0) + 1
                record_word_snapshot(item["projectId"])
            touch_project(item["projectId"])
            save_db()
        self.send_json({"item": item})

    def delete_item(self, coll, item_id):
        if coll not in COLLECTIONS:
            return self.send_error_json("集合不存在")
        with DB_LOCK:
            item = next((x for x in DB[coll] if x["id"] == item_id), None)
            if not item:
                return self.send_error_json("条目不存在", 404)
            DB[coll] = [x for x in DB[coll] if x["id"] != item_id]
            if coll == "outline":
                DB["outline"] = [x for x in DB["outline"] if x.get("parentId") != item_id]
            if coll == "chapters":
                DB["versions"] = [v for v in DB["versions"] if v.get("chapterId") != item_id]
                # 时间线事件不删，只解除指向，避免作者丢事件记录
                for event in DB.get("timeline", []):
                    if event.get("chapterId") == item_id:
                        event["chapterId"] = ""
                record_word_snapshot(item["projectId"])
            if coll == "characters":
                for other in DB["characters"]:
                    if other.get("relations"):
                        other["relations"] = [r for r in other["relations"] if r.get("targetId") != item_id]
            touch_project(item["projectId"])
            save_db()
        self.send_json({"ok": True})

    def reorder(self, body):
        coll = body.get("collection")
        pid = body.get("projectId")
        ids = body.get("ids") or []
        if coll not in COLLECTIONS:
            return self.send_error_json("集合不存在")
        with DB_LOCK:
            index = {item_id: i for i, item_id in enumerate(ids)}
            for item in DB[coll]:
                if item.get("projectId") == pid and item["id"] in index:
                    item["order"] = index[item["id"]] + 1
            touch_project(pid)
            save_db()
        self.send_json({"ok": True})

    # ---- config ----
    def patch_config(self, body):
        with DB_LOCK:
            cfg = DB["config"]
            for key in ("baseUrl", "model", "temperature", "maxTokens", "contextChars",
                        "targetChars", "apiKey", "semanticSearch", "semanticTopK",
                        "embeddingUrl", "embeddingModel", "embeddingApiKey", "hybridSearch",
                        "priceIn", "priceOut"):
                if key in body and body[key] is not None:
                    if key in ("temperature",):
                        cfg[key] = float(body[key])
                    elif key in ("maxTokens", "contextChars", "targetChars"):
                        cfg[key] = int(body[key])
                    elif key in ("semanticSearch", "hybridSearch"):
                        cfg[key] = bool(body[key])
                    elif key == "semanticTopK":
                        cfg[key] = max(1, min(int(body[key]), 8))
                    elif key in ("priceIn", "priceOut"):
                        cfg[key] = max(0.0, float(body[key]))
                    else:
                        cfg[key] = str(body[key]).strip()
            if isinstance(body.get("routes"), dict):
                routes = {}
                for task in ROUTE_DEFAULTS:
                    raw = body["routes"].get(task) or {}
                    if not isinstance(raw, dict):
                        continue
                    model = str(raw.get("model") or "").strip()
                    temperature = raw.get("temperature")
                    if temperature is None or temperature == "":
                        temperature = None
                    else:
                        try:
                            temperature = max(0.0, min(float(temperature), 2.0))
                        except (TypeError, ValueError):
                            temperature = None
                    routes[task] = {"model": model, "temperature": temperature}
                cfg["routes"] = routes
            save_db()
            out = dict(cfg)
            out["routes"] = effective_routes()
            key = out.pop("apiKey", "") or ""
            out["hasKey"] = bool(key)
            out["keyHint"] = (key[:4] + "••••" + key[-4:]) if len(key) > 8 else ("已保存" if key else "")
            embed_key = out.pop("embeddingApiKey", "") or ""
            out["hasEmbeddingKey"] = bool(embed_key)
            out["embeddingKeyHint"] = (embed_key[:4] + "••••" + embed_key[-4:]) if len(embed_key) > 8 else ("已保存" if embed_key else "")
        self.send_json(out)

    def clear_usage(self, body):
        project = find_project(body.get("projectId"))
        if not project:
            return self.send_error_json("项目不存在", 404)
        with DB_LOCK:
            project["usage"] = empty_usage()
            save_db()
        self.send_json({"ok": True, "usage": usage_summary(project)})

    # ---- AI ----
    def resolve_ai_target(self, body, task="draft"):
        cfg = dict(DB["config"])
        route = effective_route(task)
        if route.get("model"):
            cfg["model"] = route["model"]
        if route.get("temperature") is not None:
            cfg["temperature"] = route["temperature"]
        for key in ("baseUrl", "apiKey", "model"):
            if body.get(key):
                cfg[key] = body[key]
        cfg["_task"] = task
        return cfg

    def ai_preview(self, body):
        project = find_project(body.get("projectId"))
        if not project:
            return self.send_error_json("项目不存在", 404)
        chapter = next((c for c in DB["chapters"] if c["id"] == body.get("chapterId")), None)
        mode = body.get("mode") or "continue"
        target = int(body.get("targetChars") or DB["config"].get("targetChars") or 1200)
        prompt_template = get_prompt_template(body.get("promptTemplateId"), project["id"])
        messages, stats = build_context(
            project, chapter, mode,
            (body.get("instruction") or "").strip(), body.get("selection") or "", target,
            prompt_template=prompt_template)
        task = task_for_mode(mode)
        cfg = self.resolve_ai_target({}, task)
        return self.send_json({
            "messages": messages,
            "stats": stats,
            "demo": not bool(DB["config"].get("apiKey")),
            "task": task,
            "model": cfg.get("model"),
            "route": effective_route(task),
        })

    def ai_stream(self, body):
        project = find_project(body.get("projectId"))
        if not project:
            return self.send_error_json("项目不存在", 404)
        chapter = next((c for c in DB["chapters"] if c["id"] == body.get("chapterId")), None)
        mode = body.get("mode") or "continue"
        instruction = (body.get("instruction") or "").strip()
        selection = body.get("selection") or ""
        target = int(body.get("targetChars") or DB["config"].get("targetChars") or 1200)
        cfg = self.resolve_ai_target(body, task_for_mode(mode))
        prompt_template = get_prompt_template(body.get("promptTemplateId"), project["id"])

        with DB_LOCK:
            messages, stats = build_context(project, chapter, mode, instruction, selection, target, prompt_template=prompt_template)

        self.start_stream()
        demo = not bool(cfg.get("apiKey"))
        try:
            self.sse({"type": "meta", "demo": demo, "stats": stats, "model": cfg.get("model") if not demo else "demo"})
            if demo:
                text = demo_generate(mode, project, chapter, instruction, selection, target)
                # 按自然节奏分块推送，模拟流式
                step = 6
                for i in range(0, len(text), step):
                    self.sse({"type": "delta", "text": text[i:i + step]})
                    time.sleep(0.012)
                record_usage("demo", estimate_tokens("".join(m.get("content", "") for m in messages)),
                             estimate_tokens(text), demo=True, task=task_for_mode(mode))
            else:
                try:
                    upstream_stream(cfg, messages, lambda piece: self.sse({"type": "delta", "text": piece}))
                except urllib.error.HTTPError as exc:
                    detail = ""
                    try:
                        detail = exc.read().decode("utf-8", "ignore")[:400]
                    except Exception:
                        pass
                    self.sse({"type": "error", "message": "接口返回 %s：%s" % (exc.code, detail or exc.reason)})
                except urllib.error.URLError as exc:
                    self.sse({"type": "error", "message": "无法连接模型服务：%s" % exc.reason})
                except Exception as exc:
                    self.sse({"type": "error", "message": "生成中断：%s" % exc})
            summary = usage_summary(project)
            last = summary["recent"][-1] if summary.get("recent") else None
            self.sse({"type": "done", "usage": last})
        except (BrokenPipeError, ConnectionResetError):
            return
        finally:
            self.end_stream()

    def ai_candidates(self, body):
        project = find_project(body.get("projectId"))
        if not project:
            return self.send_error_json("项目不存在", 404)
        chapter = next((c for c in DB["chapters"] if c["id"] == body.get("chapterId")), None)
        if not chapter:
            return self.send_error_json("章节不存在", 404)
        mode = body.get("mode") or "continue"
        instruction = (body.get("instruction") or "").strip()
        selection = body.get("selection") or ""
        target = int(body.get("targetChars") or DB["config"].get("targetChars") or 1200)
        count = max(2, min(int(body.get("count") or 3), 4))
        cfg = self.resolve_ai_target(body, "draft")
        prompt_template = get_prompt_template(body.get("promptTemplateId"), project["id"])

        with DB_LOCK:
            messages, stats = build_context(project, chapter, mode, instruction, selection, target, prompt_template=prompt_template)

        demo = not bool(cfg.get("apiKey"))
        texts = []
        try:
            if demo:
                for index in range(count):
                    text = demo_generate(mode, project, chapter, instruction, selection, target)
                    if index == 1:
                        text = "「你终于来了。」\n\n" + text
                    elif index == 2:
                        text = text.rstrip() + "\n\n门外，灯又灭了一盏。是谁？"
                    texts.append(text)
            else:
                variants = [
                    "以动作或对话直接开场，少写环境铺陈。",
                    "以一个有异样的环境细节开场，再进入人物。",
                    "先给一个反常的细节或悬念，再回到常规叙事。",
                    "换一个更冷的叙述距离，减少解释性心理描写。",
                ]
                base_temp = float(cfg.get("temperature") or 0.85)
                temps = [max(0.3, base_temp - 0.15), base_temp, min(1.2, base_temp + 0.15), base_temp]
                max_tokens = max(800, min(4096, int(target * 1.8)))
                for index in range(count):
                    variant_messages = [dict(m) for m in messages]
                    variant_messages[-1]["content"] += "\n\n【本稿侧重】" + variants[index % len(variants)]
                    text = upstream_complete(cfg, variant_messages, max_tokens=max_tokens,
                                             temperature=temps[index % len(temps)])
                    if not text.strip():
                        raise RuntimeError("模型返回空稿")
                    texts.append(text.strip())
        except Exception as exc:
            return self.send_error_json("三稿生成失败：%s" % exc, 502)

        candidates = []
        for text in texts:
            score, reasons = score_candidate(text, chapter, target)
            candidates.append({"text": text, "score": score, "reasons": reasons})
        candidates.sort(key=lambda c: c["score"], reverse=True)
        self.send_json({
            "demo": demo,
            "candidates": candidates,
            "stats": stats,
            "model": "demo" if demo else (cfg.get("model") or "model"),
        })

    def ai_test(self, body):
        cfg = self.resolve_ai_target(body, "draft")
        ok, message = test_connection(cfg)
        self.send_json({"ok": ok, "message": message})

    # ---- manuscript import ----
    def import_extract(self, body):
        """把上传的 .docx 转成纯文本，交给前端继续走切章预览。"""
        name = (body.get("name") or "").strip()
        data = body.get("data") or ""
        if not data:
            return self.send_error_json("没有收到文件内容")
        if not name.lower().endswith(".docx"):
            return self.send_error_json("目前只支持 .docx；.doc 请先用 Word 另存为 .docx 或 txt")
        try:
            payload = base64.b64decode(data, validate=False)
        except Exception:
            return self.send_error_json("文件内容不是有效的 base64")
        try:
            text = extract_docx_text(payload)
        except ValueError as exc:
            return self.send_error_json(str(exc))
        if not text:
            return self.send_error_json("文档里没有可读取的文字（可能是纯图片或空文档）")
        return self.send_json({"ok": True, "text": text, "chars": len(text)})

    def import_preview(self, body):
        text = body.get("text") or ""
        if not isinstance(text, str) or not text.strip():
            return self.send_error_json("请粘贴或选择旧稿内容")
        if len(text) > 8_000_000:
            return self.send_error_json("文本过大（上限 8MB）")
        pattern = (body.get("pattern") or "").strip() or None
        try:
            chapters = split_manuscript(text, pattern)
        except ValueError as exc:
            return self.send_error_json(str(exc))
        if not chapters:
            return self.send_json({"total": 0, "totalWords": 0, "chapters": [], "truncated": False})
        total_words = sum(count_words(content) for _, content in chapters)
        preview = [
            {"title": title, "words": count_words(content)}
            for title, content in chapters[:300]
        ]
        self.send_json({
            "total": len(chapters),
            "totalWords": total_words,
            "chapters": preview,
            "truncated": len(chapters) > 300,
        })

    def import_commit(self, body):
        text = body.get("text") or ""
        if not isinstance(text, str) or not text.strip():
            return self.send_error_json("请粘贴或选择旧稿内容")
        if len(text) > 8_000_000:
            return self.send_error_json("文本过大（上限 8MB）")
        pattern = (body.get("pattern") or "").strip() or None
        try:
            chapters = split_manuscript(text, pattern)
        except ValueError as exc:
            return self.send_error_json(str(exc))
        if not chapters:
            return self.send_error_json("没有识别到可导入的章节")

        mode = body.get("mode") or "new"
        make_summaries = body.get("makeSummaries")
        if make_summaries is None:
            make_summaries = True
        volume = (body.get("volume") or "导入内容").strip() or "导入内容"
        now = now_iso()

        if mode == "append":
            pid = body.get("projectId")
            if not find_project(pid):
                return self.send_error_json("项目不存在", 404)
            with DB_LOCK:
                existing = [c for c in DB["chapters"] if c.get("projectId") == pid]
                order = (max([c.get("order", 0) for c in existing]) + 1) if existing else 1
        else:
            title = (body.get("title") or chapters[0][0] or "导入作品").strip()[:60]
            pid = new_id("p_")
            with DB_LOCK:
                DB["projects"].append({
                    "id": pid, "title": title, "genre": "导入",
                    "logline": "由旧稿导入，共 %d 章。" % len(chapters),
                    "styleGuide": "", "history": [],
                    "createdAt": now, "updatedAt": now,
                })
                order = 1

        created = []
        with DB_LOCK:
            for index, (title, content) in enumerate(chapters[:1000]):
                item = {
                    "id": new_id("c_"),
                    "projectId": pid,
                    "title": title or ("第%d章" % (order + index)),
                    "volume": volume,
                    "order": order + index,
                    "outline": "",
                    "content": content,
                    "summary": extract_summary(content) if make_summaries else "",
                    "status": "done",
                    "states": [],
                    "rev": 0,
                    "updatedAt": now,
                }
                DB["chapters"].append(item)
                created.append(item)
            record_word_snapshot(pid)
            touch_project(pid)
            save_db()

        self.send_json({
            "projectId": pid,
            "imported": len(created),
            "firstChapterId": created[0]["id"] if created else "",
            "lastChapterId": created[-1]["id"] if created else "",
        })

    # ---- search ----
    def search(self, qs):
        pid = (qs.get("projectId") or [""])[0]
        if not find_project(pid):
            return self.send_error_json("项目不存在", 404)
        query = ((qs.get("q") or [""])[0] or "").strip()[:200]
        if not query:
            return self.send_json({"query": "", "results": [], "total": 0})
        type_filter = ((qs.get("type") or [""])[0] or "").strip() or None
        if type_filter and type_filter not in SEARCH_TYPES:
            type_filter = None
        try:
            limit = int((qs.get("limit") or ["20"])[0])
        except (TypeError, ValueError):
            limit = 20
        hybrid = ((qs.get("hybrid") or ["0"])[0] in ("1", "true", "yes")) or bool(DB["config"].get("hybridSearch"))
        results = search_project(pid, query, limit=limit, type_filter=type_filter, hybrid=hybrid)
        self.send_json({"query": query, "results": results, "total": len(results), "hybrid": hybrid})

    # ---- material library ----
    def library_list(self, query):
        keyword = (query.get("q") or [""])[0].strip()
        category = (query.get("category") or ["全部"])[0].strip() or "全部"
        try:
            limit = int((query.get("limit") or ["120"])[0])
        except ValueError:
            limit = 120
        limit = max(1, min(limit, 1000))

        items = LIBRARY.get("items", [])
        counts = {}
        for item in items:
            name = item.get("category", "其他")
            counts[name] = counts.get(name, 0) + 1

        filtered = items
        if category not in ("全部", "我的素材"):
            filtered = [i for i in filtered if i.get("category") == category]
        if keyword:
            needle = keyword.lower()
            filtered = [
                i for i in filtered
                if needle in str(i.get("title", "")).lower()
                or needle in str(i.get("content", "")).lower()
                or any(needle in str(tag).lower() for tag in i.get("tags", []))
            ]
        self.send_json({
            "total": len(filtered),
            "items": filtered[:limit],
            "categories": counts,
            "libraryTotal": len(items),
            "sources": LIBRARY.get("sources", []),
        })

    # ---- reference books（素材台 · 书籍） ----
    def books_list(self):
        # 桌面 / 安卓任一入口首次打开书库都会补建索引，已建则不会重复触发
        if not INDEX_STATE["available"] and not INDEX_STATE["building"]:
            ensure_book_index()
        books = sorted(DB.get("books", []), key=lambda b: b.get("createdAt", ""), reverse=True)
        out = []
        for book in books:
            progress = book.get("progress") or {}
            out.append({
                "id": book.get("id"),
                "title": book.get("title"),
                "author": book.get("author") or "",
                "filename": book.get("filename") or "",
                "encoding": book.get("encoding") or "",
                "chars": book.get("chars") or 0,
                "words": book.get("words") or 0,
                "chapters": book.get("chapters") or 0,
                "createdAt": book.get("createdAt"),
                "updatedAt": book.get("updatedAt"),
                "color": book.get("color") or "",
                "cover": ("/api/books/%s/cover" % book.get("id")) if book.get("cover") else "",
                "progress": progress or None,
                "percent": round(min(1.0, max(0.0, float(progress.get("percent") or 0))), 4) if progress else 0,
                "bookmarks": len([b for b in DB.get("bookmarks", []) if b.get("bookId") == book.get("id")]),
            })
        self.send_json({"books": out, "total": len(out), "index": index_status()})

    # ---- 阅读进度 / 书签（v1.24） ----
    def book_progress_save(self, book_id, body):
        with DB_LOCK:
            meta = book_meta(book_id)
            if not meta:
                return self.send_error_json("书籍不存在", 404)
            try:
                index = max(0, int(body.get("index") or 0))
            except (TypeError, ValueError):
                index = 0
            try:
                ratio = float(body.get("ratio") or 0)
            except (TypeError, ValueError):
                ratio = 0.0
            total = max(1, int(meta.get("chapters") or 1))
            index = min(index, total - 1)
            ratio = min(1.0, max(0.0, ratio))
            # 全书进度 = 已读完章节 + 本章比例
            overall = min(1.0, (index + ratio) / total)
            meta["progress"] = {
                "index": index,
                "ratio": round(ratio, 4),
                "percent": round(overall, 4),
                "updatedAt": now_iso(),
            }
            save_db()
        self.send_json({"ok": True, "progress": meta["progress"]})

    def bookmarks_list(self, query):
        book_id = (query.get("bookId") or [""])[0]
        rows = [b for b in DB.get("bookmarks", []) if not book_id or b.get("bookId") == book_id]
        rows.sort(key=lambda b: (b.get("bookId"), b.get("index") or 0, b.get("createdAt") or ""))
        self.send_json({"bookmarks": rows, "total": len(rows)})

    def bookmarks_create(self, body):
        book_id = str(body.get("bookId") or "")
        if not book_meta(book_id):
            return self.send_error_json("书籍不存在", 404)
        text = str(body.get("text") or "").strip()[:2000]
        note = str(body.get("note") or "").strip()[:1000]
        if not text and not note:
            return self.send_error_json("书签内容为空", 400)
        try:
            index = max(0, int(body.get("index") or 0))
        except (TypeError, ValueError):
            index = 0
        try:
            ratio = min(1.0, max(0.0, float(body.get("ratio") or 0)))
        except (TypeError, ValueError):
            ratio = 0.0
        item = {
            "id": new_id("bm_"),
            "bookId": book_id,
            "index": index,
            "ratio": round(ratio, 4),
            "chapterTitle": str(body.get("chapterTitle") or "")[:160],
            "text": text,
            "note": note,
            "createdAt": now_iso(),
        }
        with DB_LOCK:
            for existing in DB.get("bookmarks", []):
                if (existing.get("bookId") == book_id and existing.get("index") == index
                        and existing.get("text") == text and text):
                    return self.send_json({"ok": True, "duplicate": True, "bookmark": existing})
            DB.setdefault("bookmarks", []).append(item)
            save_db()
        self.send_json({"ok": True, "duplicate": False, "bookmark": item})

    def bookmarks_delete(self, mark_id):
        with DB_LOCK:
            before = len(DB.get("bookmarks", []))
            DB["bookmarks"] = [b for b in DB.get("bookmarks", []) if b.get("id") != mark_id]
            if len(DB["bookmarks"]) == before:
                return self.send_error_json("书签不存在", 404)
            save_db()
        self.send_json({"ok": True})

    def book_import(self, body):
        text = body.get("text") or ""
        if not isinstance(text, str) or not text.strip():
            return self.send_error_json("没有收到书籍正文")
        if len(text) > 20_000_000:
            return self.send_error_json("书籍过大（上限 2000 万字）")
        filename = str(body.get("filename") or "").strip()[:200]
        title, author = parse_book_identity(filename, str(body.get("title") or ""))
        if body.get("author"):
            author = str(body.get("author")).strip()[:60]
        chapters = split_manuscript(text)
        words = sum(count_words(content) for _, content in chapters)
        with DB_LOCK:
            for existing in DB.get("books", []):
                if existing.get("title") == title and (existing.get("chars") or 0) == len(text):
                    return self.send_json({
                        "ok": True, "duplicate": True, "book": existing,
                        "message": "这本书已经在素材台里了",
                    })
            # 分批导入同一本书（例如每次 500 章）时，标题相同但内容不同：
            # 不再默默生成第二本、第三本，而是交给用户选择「续传到原书」或「另存为新副本」。
            same_title = [b for b in DB.get("books", []) if (b.get("title") or "") == title]
            if same_title and not body.get("allowCopy"):
                return self.send_json({
                    "ok": False, "needChoice": True, "duplicateTitle": True,
                    "title": title,
                    "incoming": {"chapters": len(chapters), "words": words, "chars": len(text)},
                    "existing": [{"id": b.get("id"), "title": b.get("title"),
                                  "chapters": b.get("chapters"), "words": b.get("words"),
                                  "chars": b.get("chars"), "createdAt": b.get("createdAt")}
                                 for b in same_title],
                    "message": "素材台里已有《%s》，可以续传到原书或另存为新副本" % title,
                })
            os.makedirs(BOOK_DIR, exist_ok=True)
            book_id = new_id("b_")
            path = book_file(book_id)
            tmp = path + ".tmp"
            with open(tmp, "w", encoding="utf-8", newline="\n") as handle:
                handle.write(text)
            os.replace(tmp, path)
            item = {
                "id": book_id,
                "title": title,
                "author": author,
                "filename": filename,
                "encoding": str(body.get("encoding") or "")[:40],
                "chars": len(text),
                "words": words,
                "chapters": len(chapters),
                "createdAt": now_iso(),
            }
            DB["books"].append(item)
            save_db()
        ensure_book_index()
        self.send_json({
            "ok": True, "duplicate": False, "book": item,
            "message": "已导入《%s》，识别 %d 章" % (title, len(chapters)),
        })

    def book_append(self, body):
        """把新一批正文续传到已有书籍（分批导入同一本书的场景）。

        合并后按「章节标题 + 正文」去重，重叠的章节只保留一份，
        避免每次导入 500 章就在书架上多出一本同名书。
        """
        book_id = str(body.get("bookId") or "")
        text = body.get("text") or ""
        source_id = str(body.get("sourceBookId") or "")
        remove_source = body.get("removeSource", True) is not False
        if source_id:
            # 合并书架上已有的另一本（分批导入造成的同名副本），不要求用户再找原始 txt
            if source_id == book_id:
                return self.send_error_json("不能把书合并到它自己")
            source_meta = book_meta(source_id)
            if not source_meta:
                return self.send_error_json("要合并的那本书不存在", 404)
            try:
                text = read_book_text(source_id)["text"]
            except ValueError as exc:
                return self.send_error_json(str(exc), 404)
        if not isinstance(text, str) or not text.strip():
            return self.send_error_json("没有收到要追加的正文")
        if len(text) > 20_000_000:
            return self.send_error_json("单批内容过大（上限 2000 万字）")
        with DB_LOCK:
            meta = book_meta(book_id)
            if not meta:
                return self.send_error_json("书籍不存在", 404)
            path = book_file(book_id)
            old = ""
            if os.path.exists(path):
                with open(path, "r", encoding="utf-8") as handle:
                    old = handle.read()
            if text.strip() and text.strip() in old:
                return self.send_json({
                    "ok": True, "appended": False, "added": 0, "skipped": 0,
                    "book": meta, "message": "这部分内容已经在《%s》里，没有重复导入" % meta.get("title"),
                })
            merged = (old.rstrip() + "\n\n" + text.strip()) if old.strip() else text
            pairs = split_manuscript(merged)
            seen = set()
            unique = []
            skipped = 0
            for title, content in pairs:
                key = (title, hashlib.sha1(content.encode("utf-8")).hexdigest())
                if key in seen:
                    skipped += 1
                    continue
                seen.add(key)
                unique.append((title, content))
            if not unique:
                return self.send_error_json("没有可合并的正文内容")
            old_count = int(meta.get("chapters") or 0)
            chunks = []
            for title, content in unique:
                # split_manuscript 的兜底标题不是原文里真实存在的标题行，重建时不要写回文件
                chunks.append(content if title == "导入内容" else title + "\n" + content)
            rebuilt = "\n\n".join(chunks).strip() + "\n"
            os.makedirs(BOOK_DIR, exist_ok=True)
            tmp = path + ".tmp"
            with open(tmp, "w", encoding="utf-8", newline="\n") as handle:
                handle.write(rebuilt)
            os.replace(tmp, path)
            meta["chars"] = len(rebuilt)
            meta["words"] = sum(count_words(content) for _, content in unique)
            meta["chapters"] = len(unique)
            meta["updatedAt"] = now_iso()
            removed_source = False
            if source_id and remove_source:
                # 内容已经并入目标书，删除多余的那本副本，书架只留一本
                src = book_meta(source_id)
                if src:
                    DB["books"] = [b for b in DB.get("books", []) if b.get("id") != source_id]
                    removed_source = True
            save_db()
        BOOK_CACHE.pop(book_id, None)
        if source_id and remove_source:
            BOOK_CACHE.pop(source_id, None)
            try:
                os.remove(book_file(source_id))
            except OSError:
                pass
        added = len(unique) - old_count
        ensure_book_index()
        self.send_json({
            "ok": True, "appended": True, "added": added, "skipped": skipped,
            "book": meta, "removedSource": removed_source,
            "message": "已并入《%s》：现共 %d 章%s%s" % (
                meta.get("title"), len(unique),
                ("，跳过重复 %d 章" % skipped) if skipped else "",
                "，多余副本已移除" if removed_source else ""),
        })

    def book_reparse(self, book_id, body):
        """重新识别章节：修正老书分章失败，或套用自定义分章正则。"""
        meta = book_meta(book_id)
        if not meta:
            return self.send_error_json("书籍不存在", 404)
        pattern = str((body or {}).get("pattern") or "").strip()[:300] or None
        try:
            text = read_book_text(book_id)["text"]
        except ValueError as exc:
            return self.send_error_json(str(exc), 404)
        try:
            pairs = split_manuscript(text, pattern=pattern)
        except ValueError as exc:
            return self.send_error_json(str(exc))
        if not pairs:
            return self.send_error_json("按当前规则没有识别到任何章节，请调整分章正则")
        with DB_LOCK:
            meta = book_meta(book_id)
            if not meta:
                return self.send_error_json("书籍不存在", 404)
            meta["chapters"] = len(pairs)
            meta["words"] = sum(count_words(content) for _, content in pairs)
            meta["updatedAt"] = now_iso()
            save_db()
        cached = BOOK_CACHE.get(book_id)
        if cached is not None:
            cached["chapters"] = None
        ensure_book_index()
        self.send_json({
            "ok": True, "book": meta,
            "message": "已重新识别《%s》：%d 章" % (meta.get("title"), len(pairs)),
        })

    def book_chapter_rename(self, book_id, index, body):
        """改书库里某一章的章节名：只记录覆盖项，不改动原书正文。"""
        with DB_LOCK:
            meta = book_meta(book_id)
            if not meta:
                return self.send_error_json("书籍不存在", 404)
            total = max(1, int(meta.get("chapters") or 1))
            if index < 0 or index >= total:
                return self.send_error_json("章节不存在", 404)
            title = str(body.get("title", "")).strip()
            if not title:
                return self.send_error_json("章节名不能为空")
            overrides = meta.get("chapterTitles")
            if not isinstance(overrides, dict):
                overrides = {}
            overrides[str(index)] = title[:120]
            meta["chapterTitles"] = overrides
            meta["updatedAt"] = now_iso()
            save_db()
        try:
            reindex_book(book_id)
        except Exception:
            pass
        self.send_json({"ok": True, "index": index, "title": title[:120], "message": "已改章节名"})

    def book_update(self, book_id, body):
        """书籍信息编辑：书名、作者、封面底色、自定义封面图。"""
        with DB_LOCK:
            meta = book_meta(book_id)
            if not meta:
                return self.send_error_json("书籍不存在", 404)
            title = str(body.get("title", meta.get("title") or "")).strip()
            if not title:
                return self.send_error_json("书名不能为空")
            meta["title"] = title[:120]
            if "author" in body:
                meta["author"] = str(body.get("author") or "").strip()[:60]
            if "color" in body:
                meta["color"] = str(body.get("color") or "").strip()[:40]
            cover = body.get("cover", None)
            if cover == "":
                meta.pop("cover", None)
                remove_cover_file(book_id)
            elif isinstance(cover, str) and cover.startswith("data:image/"):
                try:
                    meta["cover"] = save_cover_image(book_id, cover)
                except ValueError as exc:
                    return self.send_error_json(str(exc))
            meta["updatedAt"] = now_iso()
            save_db()
        try:
            reindex_book(book_id)
        except Exception:
            pass
        self.send_json({"ok": True, "book": meta, "message": "已保存书籍信息"})

    def book_cover(self, book_id):
        meta = book_meta(book_id)
        if not meta or not meta.get("cover"):
            return self.send_error_json("这本书还没有自定义封面", 404)
        path = os.path.join(COVER_DIR, os.path.basename(meta["cover"]))
        if not os.path.exists(path):
            return self.send_error_json("封面文件已丢失", 404)
        ext = os.path.splitext(path)[1].lower()
        ctype = {".jpg": "image/jpeg", ".jpeg": "image/jpeg",
                 ".png": "image/png", ".webp": "image/webp"}.get(ext, "application/octet-stream")
        with open(path, "rb") as handle:
            data = handle.read()
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "private, max-age=3600")
        self.end_headers()
        self.wfile.write(data)

    def project_replace_undo(self, project_id, body):
        op_id = re.sub(r"[^\w\-]+", "", str(body.get("opId") or ""))
        path = os.path.join(REPLACE_BACKUP_DIR, op_id + ".json")
        if not op_id or not os.path.exists(path):
            return self.send_error_json("这次替换的备份不存在（可能已经撤销过）", 404)
        with open(path, "r", encoding="utf-8") as handle:
            backup = json.load(handle)
        if backup.get("projectId") != project_id:
            return self.send_error_json("备份与当前项目不符", 400)
        restored = 0
        with DB_LOCK:
            for row in backup.get("rows") or []:
                coll = row.get("collection")
                if coll not in DB:
                    continue
                item = next((x for x in DB.get(coll) or []
                             if x.get("id") == row.get("id") and x.get("projectId") == project_id), None)
                if item is None:
                    continue
                item[row.get("field")] = row.get("value")
                restored += 1
            for ch in DB.get("chapters") or []:
                if ch.get("projectId") == project_id:
                    ch["rev"] = int(ch.get("rev") or 0) + 1
            touch_project(project_id)
            save_db()
        try:
            os.remove(path)
        except OSError:
            pass
        self.send_json({"ok": True, "restored": restored,
                        "message": "已撤销那次替换，恢复 %d 处原文" % restored})

    def book_delete(self, book_id):
        with DB_LOCK:
            meta = book_meta(book_id)
            if not meta:
                return self.send_error_json("书籍不存在", 404)
            DB["books"] = [b for b in DB.get("books", []) if b.get("id") != book_id]
            save_db()
        BOOK_CACHE.pop(book_id, None)
        remove_cover_file(book_id)
        try:
            os.remove(book_file(book_id))
        except OSError:
            pass
        ensure_book_index()
        self.send_json({"ok": True})

    def book_detail(self, book_id):
        meta = book_meta(book_id)
        if not meta:
            return self.send_error_json("书籍不存在", 404)
        self.send_json({"book": meta})

    def book_chapters_api(self, book_id):
        meta = book_meta(book_id)
        if not meta:
            return self.send_error_json("书籍不存在", 404)
        try:
            chapters = book_chapters(book_id)
        except ValueError as exc:
            return self.send_error_json(str(exc), 404)
        self.send_json({
            "book": meta,
            "chapters": [
                {"index": c["index"], "title": c["title"], "words": c["words"]}
                for c in chapters
            ],
        })

    def book_chapter_api(self, book_id, query):
        meta = book_meta(book_id)
        if not meta:
            return self.send_error_json("书籍不存在", 404)
        try:
            index = int((query.get("index") or ["0"])[0])
        except (TypeError, ValueError):
            index = 0
        try:
            chapters = book_chapters(book_id)
        except ValueError as exc:
            return self.send_error_json(str(exc), 404)
        if not chapters:
            return self.send_error_json("这本书没有可读取的章节", 404)
        index = max(0, min(index, len(chapters) - 1))
        chapter = chapters[index]
        self.send_json({
            "book": meta,
            "index": index,
            "total": len(chapters),
            "title": chapter["title"],
            "text": chapter["body"][:300000],
            "words": chapter["words"],
        })

    def books_search(self, query):
        keyword = ((query.get("q") or [""])[0] or "").strip()[:80]
        book_id = (query.get("bookId") or [""])[0]
        if not keyword:
            return self.send_json({"query": "", "hits": [], "total": 0, "books": []})
        try:
            limit = int((query.get("limit") or ["200"])[0])
        except (TypeError, ValueError):
            limit = 200
        limit = max(1, min(limit, 400))
        books = [book_meta(book_id)] if book_id else sorted(
            DB.get("books", []), key=lambda b: b.get("createdAt", ""), reverse=True)
        books = [b for b in books if b]
        hits = []
        total = 0
        per_book = {}
        used = set()
        if INDEX_STATE["available"] and os.path.exists(INDEX_DB_PATH):
            try:
                indexed = fts_search_books(keyword, books, limit=limit)
                hits.extend(indexed["hits"])
                total += indexed["total"]
                per_book.update(indexed["books"])
                used = set(indexed["used"])
            except Exception:
                used = set()  # 索引异常时整库回退扫描，保证结果完整
        for book in books:
            if book["id"] in used:
                continue
            try:
                result = search_in_book(book["id"], keyword, limit=max(1, limit - len(hits)))
            except ValueError:
                continue
            total += result["total"]
            per_book[book["id"]] = result["total"]
            hits.extend(result["hits"])
        scanned = [{"id": b["id"], "title": b.get("title"),
                    "total": per_book.get(b["id"], 0), "indexed": b["id"] in used} for b in books]
        self.send_json({
            "query": keyword,
            "hits": hits[:limit],
            "total": total,
            "books": scanned,
            "index": index_status(),
        })

    def import_materials(self, body):
        pid = body.get("projectId")
        if not find_project(pid):
            return self.send_error_json("项目不存在", 404)
        rows = body.get("items") or []
        if not isinstance(rows, list):
            return self.send_error_json("items 必须是数组")
        rows = rows[:500]
        imported = 0
        skipped = 0
        with DB_LOCK:
            existing = {
                (m.get("title", ""), m.get("content", ""))
                for m in DB["materials"] if m.get("projectId") == pid
            }
            for row in rows:
                if not isinstance(row, dict):
                    skipped += 1
                    continue
                title = str(row.get("title") or "").strip()
                content = str(row.get("content") or "").strip()
                if not title and not content:
                    skipped += 1
                    continue
                if (title, content) in existing:
                    skipped += 1
                    continue
                tags = row.get("tags") or []
                if isinstance(tags, str):
                    tags = [t.strip() for t in tags.replace("，", ",").split(",") if t.strip()]
                if not isinstance(tags, list):
                    tags = []
                item = {
                    "id": new_id("m_"),
                    "projectId": pid,
                    "title": title or content[:24],
                    "content": content,
                    "category": str(row.get("category") or "我的素材").strip() or "我的素材",
                    "tags": [str(t)[:24] for t in tags[:8]],
                    "source": str(row.get("source") or "导入"),
                    "createdAt": now_iso(),
                    "updatedAt": now_iso(),
                }
                DB["materials"].append(item)
                existing.add((title, content))
                imported += 1
            touch_project(pid)
            save_db()
        self.send_json({"ok": True, "imported": imported, "skipped": skipped})

    # ---- export ----
    def export_project(self, pid, query):
        project = find_project(pid)
        if not project:
            return self.send_error_json("项目不存在", 404)
        fmt = (query.get("format") or ["md"])[0]
        chapters = sorted([c for c in DB["chapters"] if c["projectId"] == pid], key=lambda c: c.get("order", 0))
        if fmt in ("epub", "docx"):
            template = (query.get("template") or ["submission"])[0]
            body = build_epub(project, chapters) if fmt == "epub" else build_docx(project, chapters, template)
            filename = project.get("title", "novel") + ("-投稿版." if fmt == "docx" and template == "submission" else ".") + fmt
            ctype = "application/epub+zip" if fmt == "epub" else "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            self.send_response(200)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Content-Disposition", "attachment; filename*=UTF-8''%s" % quote(filename))
            self.end_headers()
            self.wfile.write(body)
            return
        if fmt == "bible":
            text = build_bible(project, chapters)
            body = text.encode("utf-8")
            filename = project.get("title", "novel") + "-设定集.md"
            self.send_response(200)
            self.send_header("Content-Type", "text/markdown; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Content-Disposition", "attachment; filename*=UTF-8''%s" % quote(filename))
            self.end_headers()
            self.wfile.write(body)
            return
        lines = []
        if fmt == "txt":
            lines.append(project.get("title", "未命名"))
            if project.get("logline"):
                lines.append(project["logline"])
            lines.append("")
            current_volume = None
            for c in chapters:
                if c.get("volume") and c["volume"] != current_volume:
                    current_volume = c["volume"]
                    lines.append("")
                    lines.append("【%s】" % current_volume)
                    lines.append("")
                lines.append(c.get("title", ""))
                lines.append("")
                lines.append(c.get("content", "").strip())
                lines.append("")
                lines.append("")
            text = "\n".join(lines)
            filename = project.get("title", "novel") + ".txt"
            ctype = "text/plain; charset=utf-8"
        else:
            lines.append("# " + project.get("title", "未命名"))
            lines.append("")
            if project.get("logline"):
                lines.append("> " + project["logline"])
                lines.append("")
            if project.get("genre"):
                lines.append("**类型**：" + project["genre"])
                lines.append("")
            current_volume = None
            for c in chapters:
                if c.get("volume") and c["volume"] != current_volume:
                    current_volume = c["volume"]
                    lines.append("## " + current_volume)
                    lines.append("")
                lines.append("### " + c.get("title", ""))
                lines.append("")
                lines.append(c.get("content", "").strip() or "（本章尚未动笔）")
                lines.append("")
            text = "\n".join(lines)
            filename = project.get("title", "novel") + ".md"
            ctype = "text/markdown; charset=utf-8"
        body = text.encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Content-Disposition", "attachment; filename*=UTF-8''%s" % quote(filename))
        self.end_headers()
        self.wfile.write(body)

    # ---- static ----
    def serve_static(self, path):
        if path in ("/", ""):
            path = "/index.html"
        rel = path.lstrip("/")
        web_root = os.path.realpath(WEB_DIR)
        full = os.path.realpath(os.path.join(web_root, rel))
        try:
            inside = os.path.commonpath([web_root, full]) == web_root
        except ValueError:
            inside = False
        if not inside or not os.path.isfile(full):
            return self.send_error_json("文件不存在", 404)
        ext = os.path.splitext(full)[1].lower()
        ctype = {
            ".html": "text/html; charset=utf-8",
            ".js": "application/javascript; charset=utf-8",
            ".css": "text/css; charset=utf-8",
            ".svg": "image/svg+xml",
            ".png": "image/png",
            ".json": "application/json; charset=utf-8",
            ".webmanifest": "application/manifest+json; charset=utf-8",
            ".woff2": "font/woff2",
            ".ico": "image/x-icon",
        }.get(ext, "application/octet-stream")
        try:
            stat = os.stat(full)
        except OSError:
            return self.send_error_json("文件不存在", 404)
        etag = '"%x-%x"' % (int(stat.st_mtime), stat.st_size)
        if (self.headers.get("If-None-Match") or "").strip() == etag:
            # 内容没变就不重传：大体积 JS/CSS 在二次打开、切换页面时直接命中 304
            self.send_response(304)
            self.send_header("ETag", etag)
            self.send_header("Cache-Control", "no-cache")
            self.end_headers()
            return
        cached = STATIC_CACHE.get(full)
        if not cached or cached["mtime"] != stat.st_mtime or cached["size"] != stat.st_size:
            with open(full, "rb") as f:
                body = f.read()
            cached = {"mtime": stat.st_mtime, "size": stat.st_size, "body": body}
            STATIC_CACHE[full] = cached
        body = cached["body"]
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-cache")
        self.send_header("ETag", etag)
        self.end_headers()
        self.wfile.write(body)


def create_server(port=8765, host="127.0.0.1", tries=30):
    """Create the HTTP server and return (server, actual_port)."""
    last_error = None
    for candidate in range(port, port + tries):
        try:
            server = ThreadingHTTPServer((host, candidate), Handler)
            server.daemon_threads = True
            return server, candidate
        except OSError as exc:
            last_error = exc
    raise last_error or OSError("端口被占用，启动失败。")


# Android / embedded hosts keep a handle so the UI can stop the loop cleanly.
EMBEDDED_SERVER = None
EMBEDDED_THREAD = None


def start_android(port=8765):
    """Entry for the Android WebView host: load data and serve on localhost."""
    global EMBEDDED_SERVER, EMBEDDED_THREAD
    load_db()
    EMBEDDED_SERVER, actual = create_server(port=port, host="127.0.0.1")
    EMBEDDED_THREAD = threading.Thread(target=EMBEDDED_SERVER.serve_forever, daemon=True)
    EMBEDDED_THREAD.start()
    return actual


def stop_android():
    global EMBEDDED_SERVER, EMBEDDED_THREAD
    if EMBEDDED_SERVER:
        try:
            EMBEDDED_SERVER.shutdown()
            EMBEDDED_SERVER.server_close()
        except Exception:
            pass
    EMBEDDED_SERVER = None
    EMBEDDED_THREAD = None


def main():
    try:
        sys.stdout.reconfigure(encoding="utf-8")
        sys.stderr.reconfigure(encoding="utf-8")
    except Exception:
        pass
    port = 8765
    if "--port" in sys.argv:
        try:
            port = int(sys.argv[sys.argv.index("--port") + 1])
        except (ValueError, IndexError):
            pass
    load_db()
    try:
        server, port = create_server(port=port)
    except OSError:
        print("端口被占用，启动失败。")
        return
    url = "http://127.0.0.1:%d" % port
    print("")
    print("  墨织 InkWeave 已启动")
    print("  %s" % url)
    print("  数据目录：%s" % DATA_DIR)
    print("  按 Ctrl+C 停止")
    print("")
    if "--open" in sys.argv:
        threading.Timer(0.8, lambda: webbrowser.open(url)).start()
    ensure_book_index()  # 后台补建书库全文索引，不阻塞启动与阅读
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n已停止。")


if __name__ == "__main__":
    main()

