/* 墨织 InkWeave · v1.27.0 触屏层脚本
   模块：目录抽屉 / 阅读器滑动+点区翻页 / 双指调字号 / 软键盘让位 /
        选区浮条兜底 / 语音按钮前置 / 安卓返回键优先级 / 热区自检 /
        长按选词（拖动扩选 + 再点扩选 + 浮条调字号）。
   全部幂等、失败降级，不改动既有业务逻辑。 */
(function () {
  'use strict';

  var VERSION = '1.27.0';
  var narrow = function () { return window.innerWidth <= 900; };
  var coarse = function () {
    return window.matchMedia('(hover: none)').matches ||
           window.matchMedia('(pointer: coarse)').matches;
  };

  var dbg = { down: 0, move: 0, up: 0, short: 0, blocked: 0, noScroll: 0, fire: 0,
              taps: 0, pinch: 0, longpress: 0, drag: 0, extend: 0, fontBtn: 0,
              lpDown: 0, lpSkipNoBody: 0, lpSkipBlocked: 0, lpFail: 0, last: '' };
  var swipeCount = 0;
  var suppressUntil = 0;
  var afterLongPress = 0;

  /* 阅读字号：点隐藏的 A− / A+ 按钮，保证与桌面按钮、分页重排共用同一条链路 */
  function bumpFont(dir) {
    var btn = document.querySelector('[data-reader-font="' + (dir > 0 ? 1 : -1) + '"]');
    if (!btn) return false;
    btn.click();
    return true;
  }

  /* ---------------- 1. 目录抽屉 ---------------- */
  function openLeft() {
    document.body.classList.add('left-open');
    var t = document.getElementById('leftToggle');
    if (t) t.setAttribute('aria-expanded', 'true');
  }
  function closeLeft() {
    document.body.classList.remove('left-open');
    var t = document.getElementById('leftToggle');
    if (t) t.setAttribute('aria-expanded', 'false');
  }
  function leftOpen() { return document.body.classList.contains('left-open'); }

  function setupLeftDrawer() {
    var left = document.querySelector('.left');
    var toggle = document.getElementById('leftToggle');
    if (!left || !toggle) return;

    var scrim = document.getElementById('leftScrim');
    if (!scrim) {
      scrim = document.createElement('div');
      scrim.id = 'leftScrim';
      document.body.appendChild(scrim);
    }

    window.inkweaveOpenLeft = openLeft;
    window.inkweaveCloseLeft = closeLeft;

    toggle.addEventListener('click', function (ev) {
      ev.preventDefault();
      if (leftOpen()) closeLeft(); else openLeft();
    });
    scrim.addEventListener('click', closeLeft);
    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape') closeLeft();
    });
    /* 触屏点完章节自动收起 */
    left.addEventListener('click', function (ev) {
      if (!narrow()) return;
      var item = ev.target.closest('.chapter-item, .lib-card, .left .nav-btn, .left button');
      if (!item) return;
      if (ev.target.closest('.ci-actions')) return;   /* 上移/下移/删除不收起 */
      setTimeout(closeLeft, 90);
    }, true);
    window.addEventListener('resize', function () { if (!narrow()) closeLeft(); });
  }

  /* ---------------- 2. 阅读器翻页 ----------------
     分页模式（#rdPager 可见）走翻页按钮；滚动模式走章节前后跳转。 */
  function readerTurn(dir) {
    if (!document.body.classList.contains('reader-open')) return false;
    var pager = document.getElementById('rdPager');
    var pagerOn = !!(pager && !pager.classList.contains('hidden') && pager.offsetParent !== null);
    if (pagerOn) {
      var pbtn = document.getElementById(dir > 0 ? 'rdNextPage' : 'rdPrevPage');
      if (pbtn && !pbtn.disabled) { pbtn.click(); return true; }
    }
    if (typeof window.readerGo === 'function') {
      try { window.readerGo(dir); return true; } catch (e) {}
    }
    var fb = document.getElementById(dir > 0 ? 'readerNext' : 'readerPrev');
    if (fb && !fb.disabled) { fb.click(); return true; }
    return false;
  }

  var BLOCK = 'a,button,input,textarea,select,mark,.tts-bar,#rdSel,.rd-drawer,.reader-top,' +
              '.reader-foot,.reader-tools,.left,.right,.modal,.rd-pager';

  /* ---------------- 3. 滑动翻页 + 双指调字号 + 点区翻页 ---------------- */
  function setupReaderSwipe() {
    var start = null;
    var active = {};          /* pointerId -> {x, y} */
    var pinchBase = null;     /* 双指起始平均 Y */
    var lastPinchAt = 0;

    function activeCount() { return Object.keys(active).length; }

    document.addEventListener('pointerdown', function (ev) {
      dbg.down++;
      if (ev.pointerType === 'mouse') { start = null; return; }
      active[ev.pointerId] = { x: ev.clientX, y: ev.clientY };
      if (activeCount() === 2) {
        var ys = Object.keys(active).map(function (k) { return active[k].y; });
        pinchBase = (ys[0] + ys[1]) / 2;
        start = null;   /* 双指期间不做翻页 */
        return;
      }
      if (activeCount() > 2) { pinchBase = null; start = null; return; }
      if (leftOpen()) { start = null; return; }
      var scroller = ev.target.closest && ev.target.closest('#readerScroll, .reader-scroll');
      if (!scroller) { start = null; dbg.noScroll++; return; }
      if (ev.target.closest(BLOCK)) { start = null; dbg.blocked++; return; }
      start = { x: ev.clientX, y: ev.clientY, t: Date.now(), id: ev.pointerId };
    }, true);

    document.addEventListener('pointermove', function (ev) {
      if (active[ev.pointerId]) { active[ev.pointerId].x = ev.clientX; active[ev.pointerId].y = ev.clientY; }
      /* 双指上下滑：调阅读字号 */
      if (pinchBase !== null && activeCount() === 2) {
        var ys = Object.keys(active).map(function (k) { return active[k].y; });
        var avg = (ys[0] + ys[1]) / 2;
        var dy = avg - pinchBase;
        if (Math.abs(dy) >= 45 && Date.now() - lastPinchAt > 200) {
          lastPinchAt = Date.now();
          dbg.pinch++;
          bumpFont(dy < 0 ? 1 : -1);   /* 双指上滑放大，下滑缩小 */
          pinchBase = avg;
        }
        return;
      }
      if (!start || ev.pointerId !== start.id) return;
      dbg.move++;
    }, true);

    document.addEventListener('pointerup', function (ev) {
      dbg.up++;
      delete active[ev.pointerId];
      if (activeCount() < 2) pinchBase = null;
      if (!start || ev.pointerId !== start.id) { start = null; return; }
      var dx = ev.clientX - start.x;
      var dy = ev.clientY - start.y;
      var dt = Date.now() - start.t;
      start = null;
      dbg.last = 'dx=' + Math.round(dx) + ' dy=' + Math.round(dy) + ' dt=' + dt;
      if (dt > 6000) { dbg.short++; return; }
      if (Math.abs(dx) < 56 || Math.abs(dx) < Math.abs(dy) * 1.35) { dbg.short++; return; }

      var dir = dx < 0 ? 1 : -1;
      var page = document.querySelector('#readerScroll .reader-page');
      if (page) {
        page.style.setProperty('--rd-dx', (dx < 0 ? '-18px' : '18px'));
        page.classList.remove('rd-turn');
        void page.offsetWidth;
        page.classList.add('rd-turn');
      }
      if (readerTurn(dir)) {
        swipeCount++;
        dbg.fire++;
        suppressUntil = Date.now() + 540;
      }
    }, true);

    document.addEventListener('pointercancel', function (ev) {
      delete active[ev.pointerId];
      if (activeCount() < 2) pinchBase = null;
      start = null;
    }, true);

    /* 滑动后抑制阅读区的一次原生 click，防止「滑一页跳两页」 */
    document.addEventListener('click', function (ev) {
      if (!ev.isTrusted) return;
      if (!suppressUntil || Date.now() > suppressUntil) return;
      if (!(ev.target.closest && ev.target.closest('#readerScroll, .reader-scroll, #readerNext, #readerPrev, #rdNextPage, #rdPrevPage'))) return;
      ev.preventDefault();
      ev.stopPropagation();
      suppressUntil = 0;
    }, true);

    /* 点区翻页：左 28% 上一章/上一页，右 28% 下一章/下一页，中间不动 */
    document.addEventListener('click', function (ev) {
      if (!document.body.classList.contains('reader-open')) return;
      if (!narrow()) return;
      if (Date.now() < suppressUntil) return;
      if (ev.target.closest(BLOCK)) return;
      var sc = ev.target.closest && ev.target.closest('#readerScroll, .reader-scroll');
      if (!sc) return;
      var sel = window.getSelection && window.getSelection();
      if (sel && String(sel).length > 0) return;
      var r = sc.getBoundingClientRect();
      if (!r.width) return;
      var x = ev.clientX - r.left;
      if (x < r.width * 0.28) { dbg.taps++; readerTurn(-1); }
      else if (x > r.width * 0.72) { dbg.taps++; readerTurn(1); }
    }, false);
  }

  /* ---------------- 4. 软键盘让位 ---------------- */
  function setupKeyboard() {
    var vv = window.visualViewport;
    var editing = function () {
      var a = document.activeElement;
      if (!a) return false;
      return a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.isContentEditable;
    };
    function apply(kb) {
      kb = Math.max(0, Math.min(520, Math.round(kb)));
      document.documentElement.style.setProperty('--kb', kb + 'px');
      document.body.classList.toggle('kb-open', kb > 120);
    }
    function sync() {
      if (!editing()) { apply(0); return; }        /* 没有输入焦点就别乱抬底部条 */
      var kb = 0;
      if (vv) kb = window.innerHeight - vv.height - vv.offsetTop;
      else {
        var top = document.documentElement.clientHeight;
        kb = (window.outerHeight || window.innerHeight) - top;
      }
      /* interactive-widget=resizes-content 时 innerHeight 已缩，kb 会算成 0，正常 */
      apply(kb > 0 ? kb : 0);
    }
    if (vv) {
      vv.addEventListener('resize', sync);
      vv.addEventListener('scroll', sync);
    }
    window.addEventListener('resize', sync);
    window.addEventListener('orientationchange', function () { setTimeout(sync, 350); });
    document.addEventListener('focusin', function (ev) {
      var t = ev.target;
      if (!t) return;
      if (!(t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      setTimeout(sync, 60);
      setTimeout(sync, 300);
      if (!narrow()) return;
      setTimeout(function () {
        try { t.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (e) {}
      }, 320);
    });
    document.addEventListener('focusout', function () {
      setTimeout(sync, 140);
      setTimeout(sync, 420);
    });
    sync();
  }

  /* ---------------- 5. 选区浮条点击兜底 ---------------- */
  function setupSelBar() {
    var bar = document.getElementById('rdSel');
    if (!bar) return;
    var pending = null, trusted = false;
    bar.addEventListener('click', function (ev) { if (ev.isTrusted) trusted = true; }, true);
    bar.addEventListener('pointerup', function (ev) {
      var btn = ev.target.closest && ev.target.closest('button');
      if (!btn) return;
      pending = btn;
      trusted = false;
      setTimeout(function () {
        if (!pending) return;
        if (!trusted) { try { pending.click(); } catch (e) {} }
        pending = null;
      }, 170);
    }, true);
  }

  /* ---------------- 6. 语音按钮前置（窄屏）---------------- */
  function pinVoiceButtons() {
    if (!narrow()) return;
    var title = document.getElementById('chapterTitle');
    if (!title || !title.parentNode) return;
    ['voiceReadBtn', 'voiceDictBtn'].forEach(function (id) {
      var btn = document.getElementById(id);
      if (!btn || btn.dataset.pinned === '1') return;
      btn.dataset.pinned = '1';
      title.parentNode.insertBefore(btn, title.nextSibling);
    });
  }

  /* ---------------- 7. 安卓返回键：抽屉优先 ---------------- */
  function setupBackKey() {
    var prev = window.inkweaveBack;
    window.inkweaveBack = function () {
      if (leftOpen()) { closeLeft(); return true; }
      if (prev) {
        try { return prev.apply(this, arguments); } catch (e) { return false; }
      }
      return false;
    };
  }

  /* ---------------- 9. 长按选词 / 扩选 / 浮条调字号 ----------------
     参考 foliate-js（johnfactotum/foliate-js）的 smart-selection：
     初始长按用 caretRangeFromPoint 命中字符，再用 Intl.Segmenter 把范围归一到
     「词」边界（中文走 ICU 分词），命不中词就退到「句」。
     Chromium 对脚本创建的 selection 不画原生把手，所以扩选不用拖把手，改成两条
     手指路径：① 长按不放、上下移动继续改边界；② 松手后再点别处按句扩选。 */
  var longPressApi = null;

  function setupLongPress() {
    if (!coarse()) return;
    var LONG = 430, TOL = 12;
    var press = null;      /* {x, y, id, timer, fired} */
    var ctx = null;        /* {root, map, anchorNode, anchorOffset, start, end} */
    var dragging = false;
    var segCache = {};

    function seg(locale, gran) {
      var key = locale + '|' + gran;
      if (Object.prototype.hasOwnProperty.call(segCache, key)) return segCache[key];
      var s = null;
      try {
        if (typeof Intl !== 'undefined' && Intl.Segmenter) {
          s = new Intl.Segmenter(locale || 'zh-Hans', { granularity: gran });
        }
      } catch (e) { s = null; }
      segCache[key] = s;
      return s;
    }

    function bodyEl() { return document.getElementById('readerBody'); }
    function readerOpen() { return document.body.classList.contains('reader-open'); }

    function caretAt(x, y) {
      try {
        var r = null;
        if (document.caretRangeFromPoint) r = document.caretRangeFromPoint(x, y);
        if (!r && document.caretPositionFromPoint) {
          var p = document.caretPositionFromPoint(x, y);
          if (p && p.offsetNode) return { node: p.offsetNode, offset: p.offset };
        }
        if (r && r.startContainer) {
          if (r.startContainer.nodeType === 3) return { node: r.startContainer, offset: r.startOffset };
          /* 命中的是元素（段首缩进、行末留白）：找它里面最近的文本节点 */
          var host = r.startContainer;
          var walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT, null);
          var first = walker.nextNode();
          if (first) return { node: first, offset: 0 };
        }
      } catch (e) {}
      return null;
    }

    function blockRoot(node, body) {
      var el = node && node.nodeType === 3 ? node.parentElement : node;
      if (!el || !body.contains(el)) return null;
      var block = el.closest('p,li,blockquote,dd,dt,h1,h2,h3,h4,h5,h6,figcaption');
      if (block && body.contains(block)) return block;
      return body.contains(el) ? el : null;
    }

    /* 把块内所有文本节点拉直成一条字符串，记下每段起点，便于句子级切分再映射回 DOM */
    function textMap(root) {
      var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
      var positions = [], text = '', n;
      while ((n = walker.nextNode())) {
        if (!n.data) continue;
        positions.push({ node: n, start: text.length });
        text += n.data;
      }
      return { text: text, positions: positions };
    }

    function indexOf(map, node, offset) {
      for (var i = 0; i < map.positions.length; i++) {
        if (map.positions[i].node === node) {
          return map.positions[i].start + Math.max(0, Math.min(offset, node.data.length));
        }
      }
      return -1;
    }

    function pick(map, off, endMode) {
      var list = map.positions, i, p;
      for (i = 0; i < list.length; i++) {
        p = list[i];
        if (off > p.start && off < p.start + p.node.data.length) return p;
      }
      for (i = 0; i < list.length; i++) {
        p = list[i];
        if (endMode && off === p.start + p.node.data.length) return p;
        if (!endMode && off === p.start) return p;
      }
      return endMode ? (list[list.length - 1] || null) : (list[0] || null);
    }

    function trimRange(text, start, end) {
      while (start < end && /\s/.test(text[start])) start++;
      while (end > start && /\s/.test(text[end - 1])) end--;
      return start < end ? [start, end] : null;
    }

    function sentenceBounds(map, idx) {
      var text = map.text, s = seg('zh-Hans', 'sentence');
      if (s) {
        try {
          if (typeof s.segment(text).containing === 'function') {
            var one = s.segment(text).containing(idx);
            if (one) return trimRange(text, one.index, one.index + one.segment.length);
          }
        } catch (e) {}
        try {
          var iter = s.segment(text)[Symbol.iterator](), step;
          while (!(step = iter.next()).done) {
            var v = step.value;
            if (v.index <= idx && idx < v.index + v.segment.length) {
              return trimRange(text, v.index, v.index + v.segment.length);
            }
          }
        } catch (e2) {}
      }
      var start = 0, end = text.length, i, stops = '。！？!?…\n';
      for (i = Math.min(idx, text.length - 1); i >= 0; i--) {
        if (stops.indexOf(text[i]) >= 0) { start = i + 1; break; }
      }
      for (i = idx; i < text.length; i++) {
        if (stops.indexOf(text[i]) >= 0) { end = i + 1; break; }
      }
      return trimRange(text, start, end);
    }

    function wordBounds(map, idx) {
      var text = map.text, s = seg('zh-Hans', 'word');
      if (s) {
        try {
          var iter = s.segment(text)[Symbol.iterator](), step;
          while (!(step = iter.next()).done) {
            var v = step.value;
            if (v.index <= idx && idx < v.index + v.segment.length) {
              if (v.isWordLike === false) return null;   /* 标点：交给句子兜底 */
              return trimRange(text, v.index, v.index + v.segment.length);
            }
          }
        } catch (e) {}
      }
      /* 没有 Segmenter：中文取单字（不给整句当一个词），拉丁字母取连续词元 */
      var ch = text[idx] || '';
      if (!ch) return null;
      if (/[A-Za-z0-9_'’-]/.test(ch)) {
        var a = idx, b = idx + 1;
        while (a > 0 && /[A-Za-z0-9_'’-]/.test(text[a - 1])) a--;
        while (b < text.length && /[A-Za-z0-9_'’-]/.test(text[b])) b++;
        return [a, b];
      }
      return [idx, idx + 1];
    }

    function applyRange(start, end) {
      if (!ctx) return false;
      if (!(start >= 0 && end > start && end <= ctx.map.text.length)) return false;
      var a = pick(ctx.map, start, false), b = pick(ctx.map, end, true);
      if (!a || !b) return false;
      var sel = window.getSelection && window.getSelection();
      if (!sel) return false;
      try {
        var r = document.createRange();
        r.setStart(a.node, start - a.start);
        r.setEnd(b.node, end - b.start);
        sel.removeAllRanges();
        sel.addRange(r);
      } catch (e) { return false; }
      ctx.start = start;
      ctx.end = end;
      return true;
    }

    /* 浮条位置自己算：v124 按选区整体包围盒放，多行选区时浮条会压在文字上。
       这里改成「放在第一行上方，放不下就放到末行下方」。 */
    function placeBar() {
      var bar = document.getElementById('rdSel');
      var sel = window.getSelection && window.getSelection();
      if (!bar || !sel || !sel.rangeCount) return;
      var rects = sel.getRangeAt(0).getClientRects();
      if (!rects.length) return;
      var first = rects[0], last = rects[rects.length - 1];
      var w = bar.offsetWidth || 300, h = bar.offsetHeight || 44;
      var left = Math.min(window.innerWidth - w - 12, Math.max(12, first.left + first.width / 2 - w / 2));
      var top;
      if (first.top - h - 10 > 64) top = first.top - h - 10;
      else top = Math.min(window.innerHeight - h - 12, last.bottom + 10);
      bar.style.left = Math.round(left) + 'px';
      bar.style.top = Math.round(top) + 'px';
    }

    /* 让 v124 已有的浮条逻辑自己算 rd.selText（复制/摘录要用），位置由 placeBar 接管。
       正文重绘/滚动会触发 selectionchange 把浮条藏起来，所以按 0/90/200/340ms
       补几次，一旦亮起来就停。 */
    function showBar() {
      var body = bodyEl();
      if (!body) return;
      [0, 90, 200, 340].forEach(function (delay) {
        setTimeout(function () {
          if (!ctx) return;
          var b = document.getElementById('rdSel');
          if (b && !b.classList.contains('hidden')) { placeBar(); return; }
          try { body.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })); } catch (e) {}
          try { body.dispatchEvent(new Event('touchend', { bubbles: true })); } catch (e2) {}
          placeBar();
        }, delay);
      });
    }

    function clearSel() {
      ctx = null;
      dragging = false;
      var sel = window.getSelection && window.getSelection();
      if (sel && sel.rangeCount) { try { sel.removeAllRanges(); } catch (e) {} }
      var bar = document.getElementById('rdSel');
      if (bar) bar.classList.add('hidden');
    }

    function alive() {
      if (!ctx || !ctx.map.positions.length) return false;
      return document.contains(ctx.map.positions[0].node);
    }

    /* 改字号会重排正文（整块重绘），旧节点可能已经不在文档里：按选中的文字重新定位 */
    function reselect(memo) {
      if (!memo || !memo.text) return false;
      var body = bodyEl();
      if (!body) return false;
      var blocks = body.querySelectorAll('p,li,blockquote,dd,dt,h1,h2,h3,h4,h5,h6');
      for (var i = 0; i < blocks.length; i++) {
        var map = textMap(blocks[i]);
        var at = map.text.indexOf(memo.text);
        if (at < 0) continue;
        var p = pick(map, at, false);
        if (!p) continue;
        ctx = {
          root: blocks[i], map: map,
          anchorNode: p.node, anchorOffset: at - p.start,
          start: at, end: at + memo.text.length
        };
        if (applyRange(at, at + memo.text.length)) return true;
        ctx = null;
      }
      return false;
    }

    function longPressAt(x, y) {
      if (!readerOpen()) return false;
      var body = bodyEl();
      if (!body) return false;
      var caret = caretAt(x, y);
      if (!caret || !caret.node || caret.node.nodeType !== 3) return false;
      var root = blockRoot(caret.node, body);
      if (!root) return false;
      var map = textMap(root);
      var idx = indexOf(map, caret.node, caret.offset);
      if (idx < 0) return false;
      var b = wordBounds(map, idx) || sentenceBounds(map, idx);
      if (!b) return false;
      ctx = { root: root, map: map, anchorNode: caret.node, anchorOffset: caret.offset, start: b[0], end: b[1] };
      if (!applyRange(b[0], b[1])) { ctx = null; return false; }
      dbg.longpress++;
      afterLongPress = Date.now();
      suppressUntil = Date.now() + 1200;
      try { if (navigator.vibrate) navigator.vibrate(8); } catch (e) {}
      setTimeout(showBar, 30);
      return true;
    }

    /* 浮条加 A− / A+：手机上选完词顺手改字号，不用退出去翻设置 */
    function ensureFontButtons() {
      var bar = document.getElementById('rdSel');
      if (!bar || bar.dataset.fontBtns === '1') return;
      bar.dataset.fontBtns = '1';
      var minus = document.createElement('button');
      minus.dataset.sel = 'fontMinus';
      minus.textContent = 'A−';
      minus.title = '缩小阅读字号';
      minus.setAttribute('aria-label', '缩小阅读字号');
      var plus = document.createElement('button');
      plus.dataset.sel = 'fontPlus';
      plus.textContent = 'A+';
      plus.title = '放大阅读字号';
      plus.setAttribute('aria-label', '放大阅读字号');
      bar.insertBefore(minus, bar.firstChild);
      bar.appendChild(plus);
      bar.addEventListener('click', function (ev) {
        var btn = ev.target.closest && ev.target.closest('[data-sel]');
        if (!btn) return;
        var act = btn.dataset.sel;
        if (act !== 'fontMinus' && act !== 'fontPlus') return;
        dbg.fontBtn++;
        ev.preventDefault();
        ev.stopPropagation();
        var memo = ctx ? { text: ctx.map.text.slice(ctx.start, ctx.end) } : null;
        bumpFont(act === 'fontPlus' ? 1 : -1);
        afterLongPress = Date.now();
        if (!memo) return;
        setTimeout(function () {
          if (reselect(memo)) setTimeout(showBar, 40);
          else clearSel();
        }, 160);
      }, true);
    }

    document.addEventListener('pointerdown', function (ev) {
      if (ev.pointerType === 'mouse') return;
      if (ev.isPrimary === false) return;
      if (!readerOpen()) return;
      if (!ev.target.closest || !ev.target.closest('#readerBody')) { dbg.lpSkipNoBody++; return; }
      if (ev.target.closest(BLOCK)) { dbg.lpSkipBlocked++; return; }
      dbg.lpDown++;
      press = { x: ev.clientX, y: ev.clientY, id: ev.pointerId, fired: false, t: Date.now(), timer: 0 };
      press.timer = setTimeout(function () {
        if (!press) return;
        if (!readerOpen()) return;
        /* 长按一旦成立就不许这次手势再翻页，哪怕选区没建起来 */
        press.fired = true;
        afterLongPress = Date.now();
        suppressUntil = Date.now() + 1200;
        if (longPressAt(press.x, press.y)) dragging = true;
        else dbg.lpFail++;
      }, LONG);
    }, true);

    document.addEventListener('pointermove', function (ev) {
      if (!press || ev.pointerId !== press.id) return;
      if (!press.fired) {
        if (Math.abs(ev.clientX - press.x) > TOL || Math.abs(ev.clientY - press.y) > TOL) {
          clearTimeout(press.timer);
          press = null;      /* 判定为滚动/滑动，交回原有手势 */
        }
        return;
      }
      if (!dragging || !ctx) return;
      var c = caretAt(ev.clientX, ev.clientY);
      if (!c || !c.node || c.node.nodeType !== 3 || !ctx.root.contains(c.node)) return;
      var idx = indexOf(ctx.map, c.node, c.offset);
      var anchor = indexOf(ctx.map, ctx.anchorNode, ctx.anchorOffset);
      if (idx < 0 || anchor < 0) return;
      var start = Math.min(anchor, idx), end = Math.max(anchor, idx);
      if (end - start < 1) end = Math.min(ctx.map.text.length, start + 1);
      if (start === ctx.start && end === ctx.end) return;
      if (applyRange(start, end)) {
        dbg.drag++;
        suppressUntil = Date.now() + 1200;
      }
    }, true);

    document.addEventListener('pointerup', function (ev) {
      if (!press || ev.pointerId !== press.id) return;
      clearTimeout(press.timer);
      var fired = press.fired;
      press = null;
      dragging = false;
      if (!fired) return;
      afterLongPress = Date.now();
      suppressUntil = Date.now() + 900;
      setTimeout(showBar, 40);
    }, true);

    document.addEventListener('pointercancel', function () {
      if (!press) return;
      clearTimeout(press.timer);
      var held = Date.now() - press.t;
      var x = press.x, y = press.y, fired = press.fired;
      press = null;
      dragging = false;
      if (fired) return;
      /* Chrome 有时把「按住不动」判成滚动手势直接发 pointercancel；
         按住够久就补一次长按，顺便吃掉后面的 click，别让它翻页 */
      if (held >= 320 && readerOpen()) {
        afterLongPress = Date.now();
        suppressUntil = Date.now() + 1200;
        if (longPressAt(x, y)) dbg.longpressOkAfterCancel = (dbg.longpressOkAfterCancel || 0) + 1;
        else dbg.lpFail++;
      }
    }, true);

    /* 长按默认会弹系统「复制/分享」菜单，盖住自家浮条 */
    document.addEventListener('contextmenu', function (ev) {
      if (!readerOpen()) return;
      if (ev.target.closest && ev.target.closest('#readerBody')) ev.preventDefault();
    }, true);

    /* 有选区时点击：点正文＝按句扩选，点浮条＝交给按钮，点其它＝取消 */
    document.addEventListener('click', function (ev) {
      if (!ctx) return;
      if (!alive()) { clearSel(); return; }
      var bar = document.getElementById('rdSel');
      if (bar && bar.contains(ev.target)) return;
      if (Date.now() - afterLongPress < 700) {
        ev.preventDefault();
        ev.stopPropagation();
        return;
      }
      var body = bodyEl();
      if (body && ev.target.closest && ev.target.closest('#readerBody') && !ev.target.closest(BLOCK)) {
        var c = caretAt(ev.clientX, ev.clientY);
        if (!c || !c.node || c.node.nodeType !== 3 || !ctx.root.contains(c.node)) { clearSel(); return; }
        var idx = indexOf(ctx.map, c.node, c.offset);
        var anchor = indexOf(ctx.map, ctx.anchorNode, ctx.anchorOffset);
        if (idx < 0 || anchor < 0) { clearSel(); return; }
        var sb = sentenceBounds(ctx.map, idx) || [idx, Math.min(ctx.map.text.length, idx + 1)];
        var start = Math.min(anchor, sb[0]), end = Math.max(anchor, sb[1]);
        if (applyRange(start, end)) {
          dbg.extend++;
          afterLongPress = Date.now();
          suppressUntil = Date.now() + 900;
          setTimeout(showBar, 30);
        }
        ev.preventDefault();
        ev.stopPropagation();
        return;
      }
      clearSel();
    }, true);

    longPressApi = {
      press: longPressAt,
      clear: clearSel,
      info: function () {
        if (!ctx) return null;
        return {
          text: ctx.map.text.slice(ctx.start, ctx.end),
          start: ctx.start,
          end: ctx.end,
          chars: ctx.end - ctx.start
        };
      },
      fontButtons: ensureFontButtons
    };
    ensureFontButtons();
  }

  /* ---------------- 8. 热区自检 ---------------- */
  function audit() {
    var small = [];
    var nodes = document.querySelectorAll('button, .tab, .nav-btn, .icon-btn, .mini-btn, .ghost-btn, a[href]');
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      var r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      var cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || cs.display === 'none') continue;
      if (r.width < 40 || r.height < 40) {
        small.push({
          sel: (el.id ? '#' + el.id : el.className ? '.' + String(el.className).split(' ')[0] : el.tagName),
          w: Math.round(r.width), h: Math.round(r.height)
        });
      }
    }
    return small;
  }

  /* ---------------- 启动 ---------------- */
  function boot() {
    if (coarse()) document.body.classList.add('touch-ui');
    setupLeftDrawer();
    setupReaderSwipe();
    setupKeyboard();
    setupSelBar();
    setupLongPress();
    pinVoiceButtons();
    setupBackKey();
    setTimeout(pinVoiceButtons, 1200);
    setTimeout(pinVoiceButtons, 3200);
    window.addEventListener('resize', function () { pinVoiceButtons(); });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }

  window.inkweave126 = {
    version: VERSION,
    openLeft: openLeft,
    closeLeft: closeLeft,
    leftOpen: leftOpen,
    turnPage: readerTurn,
    swipes: function () { return swipeCount; },
    dbg: dbg,
    audit: audit,
    coarse: coarse,
    narrow: narrow,
    longPress: function () { return longPressApi; },
    selInfo: function () { return longPressApi ? longPressApi.info() : null; },
    clearSel: function () { if (longPressApi) longPressApi.clear(); },
    pressAt: function (x, y) { return longPressApi ? longPressApi.press(x, y) : false; }
  };
})();