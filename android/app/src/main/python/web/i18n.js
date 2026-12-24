/* 墨织 InkWeave · 界面语言引擎（v1.27）
   设计要点：
   1) 词典按「中文原文 → 英文」精确匹配，另加正则规则处理带数字的拼接串（第 3 / 852 章、1,234 字）。
   2) 只翻界面文案：正文、书名、章节名、素材内容所在容器列入 SKIP，永不改写。
   3) 记住每个节点/属性的原始中文，切回中文时按原文复原，不依赖刷新。
   4) MutationObserver 兜住 JS 动态渲染，切换语言无需重载页面。 */
(function () {
  'use strict';

  var STORE_KEY = 'inkweave.lang';
  var DICT = window.IW_DICT || {};
  var RULES = window.IW_RULES || [];
  var TITLE = {
    zh: '墨织 InkWeave · 长篇小说创作中枢',
    en: 'InkWeave · A writing hub for long-form fiction'
  };

  /* 这些容器里的文字属于「内容」而不是「界面」 */
  var SKIP_SEL = [
    '.reader-body', '.chap-title', '.chapter-title', '#bookList', '#bookRows', '#bookGrid',
    '[data-i18n-skip]', 'textarea', 'input', 'script', 'style', 'svg',
    'code', 'pre', '[contenteditable="true"]', '[contenteditable=""]'
  ].join(',');

  var ATTRS = ['title', 'placeholder', 'aria-label', 'data-tip'];

  var lang = 'zh';
  try {
    var saved = localStorage.getItem(STORE_KEY);
    if (saved === 'en' || saved === 'zh') lang = saved;
  } catch (e) {}

  /* 以标点结尾的词条可以做前缀匹配，例如「保存失败：」+ 具体报错 */
  var softKeys = Object.keys(DICT).filter(function (k) {
    return k.length >= 2 && /[：:·…，,、）)]$/.test(k);
  }).sort(function (a, b) { return b.length - a.length; });

  /* 以「· 」开头的装饰性词条，可能在句子中间 */
  var midKeys = Object.keys(DICT).filter(function (k) {
    return k.length >= 3 && k.charAt(0) === '·';
  }).sort(function (a, b) { return b.length - a.length; });

  /* 句内单位补译：整句没命中词典时，把「2,680 字」「已读 0%」这类片段换掉 */
  var INLINE = [
    [/(\d[\d,]*)\s*字/g, '$1 chars'],
    [/已读\s*(\d+)%/g, 'read $1%'],
    [/(\d+)\s*分钟前/g, '$1 min ago'],
    [/(\d+)\s*小时前/g, '$1 h ago'],
    [/(\d+)\s*天前/g, '$1 d ago']
  ];

  function inlinePass(s) {
    var out = s;
    for (var i = 0; i < INLINE.length; i++) out = out.replace(INLINE[i][0], INLINE[i][1]);
    return out;
  }

  function translate(s) {
    if (!s) return s;
    if (Object.prototype.hasOwnProperty.call(DICT, s)) return DICT[s];
    for (var i = 0; i < RULES.length; i++) {
      var m = s.match(RULES[i][0]);
      if (m) {
        var rep = RULES[i][1];
        if (typeof rep === 'function') return rep(m);
        return inlinePass(rep.replace(/\$(\d+)/g, function (_, d) {
          return m[Number(d)] == null ? '' : m[Number(d)];
        }));
      }
    }
    for (var j = 0; j < softKeys.length; j++) {
      var k = softKeys[j];
      if (s.indexOf(k) === 0) return inlinePass(DICT[k] + s.slice(k.length));
    }
    for (var q = 0; q < midKeys.length; q++) {
      var mk = midKeys[q];
      if (s.indexOf(mk) > 0) return inlinePass(s.replace(mk, DICT[mk]));
    }
    return inlinePass(s);
  }

  var srcText = new WeakMap();
  var outText = new WeakMap();
  var srcAttr = new WeakMap();
  var outAttr = new WeakMap();

  function applyTextNode(node) {
    var raw = node.nodeValue;
    if (raw == null) return;
    var prev = outText.get(node);
    if (prev === undefined || prev !== raw) srcText.set(node, raw);
    var base = srcText.get(node);
    if (!base || !/[\u4e00-\u9fff]/.test(base)) return;
    var m = /^(\s*)([\s\S]*?)(\s*)$/.exec(base);
    if (!m) return;
    var body = m[2];
    if (!body) return;
    var tr = lang === 'en' ? translate(body) : body;
    var next = m[1] + tr + m[3];
    if (next !== raw) {
      outText.set(node, next);
      node.nodeValue = next;
    }
  }

  function applyAttrs(el) {
    if (!el || el.nodeType !== 1) return;
    if (el.closest && el.closest('.reader-body,[data-i18n-skip]')) return;
    for (var i = 0; i < ATTRS.length; i++) {
      var a = ATTRS[i];
      var cur = el.getAttribute && el.getAttribute(a);
      if (cur == null) continue;
      var outMap = outAttr.get(el);
      if (!outMap) { outMap = {}; outAttr.set(el, outMap); }
      var srcMap = srcAttr.get(el);
      if (!srcMap) { srcMap = {}; srcAttr.set(el, srcMap); }
      if (outMap[a] === undefined || outMap[a] !== cur) srcMap[a] = cur;
      var base = srcMap[a];
      if (!base || !/[\u4e00-\u9fff]/.test(base)) continue;
      var tr = lang === 'en' ? translate(base) : base;
      if (tr !== cur) {
        outMap[a] = tr;
        el.setAttribute(a, tr);
      }
    }
  }

  function applyAll(root) {
    if (!root) return;
    if (root.nodeType === 3) { applyTextNode(root); return; }
    if (root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) return;

    if (root.nodeType === 1) applyAttrs(root);
    var scope = root.nodeType === 1 ? root : document.body;
    if (!scope) return;
    var attrEls = scope.querySelectorAll('[title],[placeholder],[aria-label],[data-tip]');
    for (var i = 0; i < attrEls.length; i++) applyAttrs(attrEls[i]);

    var walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT, {
      acceptNode: function (n) {
        var p = n.parentElement;
        if (!p) return NodeFilter.FILTER_REJECT;
        if (p.closest(SKIP_SEL)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    var n;
    while ((n = walker.nextNode())) applyTextNode(n);
  }

  function syncButton() {
    var btn = document.getElementById('langBtn');
    if (!btn) return;
    var label = btn.querySelector('.nb-label') || btn;
    label.textContent = lang === 'en' ? '中' : 'EN';
    btn.title = lang === 'en' ? '切换到中文 / Switch to Chinese' : 'Switch to English / 切换到英文';
    btn.setAttribute('aria-pressed', lang === 'en' ? 'true' : 'false');
  }

  function setLang(next) {
    lang = next === 'en' ? 'en' : 'zh';
    try { localStorage.setItem(STORE_KEY, lang); } catch (e) {}
    document.documentElement.lang = lang === 'en' ? 'en' : 'zh-CN';
    document.documentElement.setAttribute('data-lang', lang);
    try { document.title = TITLE[lang]; } catch (e) {}
    applyAll(document.body);
    syncButton();
    document.dispatchEvent(new CustomEvent('iw:lang', { detail: { lang: lang } }));
    return lang;
  }

  var mo = new MutationObserver(function (muts) {
    if (lang !== 'en') return;
    for (var i = 0; i < muts.length; i++) {
      var mu = muts[i];
      if (mu.type === 'childList') {
        for (var j = 0; j < mu.addedNodes.length; j++) applyAll(mu.addedNodes[j]);
      } else if (mu.type === 'characterData') {
        applyTextNode(mu.target);
      } else if (mu.type === 'attributes') {
        applyAttrs(mu.target);
      }
    }
  });

  function boot() {
    document.documentElement.setAttribute('data-lang', lang);
    document.documentElement.lang = lang === 'en' ? 'en' : 'zh-CN';
    try { document.title = TITLE[lang]; } catch (e) {}
    applyAll(document.body);
    var btn = document.getElementById('langBtn');
    if (btn) {
      btn.addEventListener('click', function (ev) {
        ev.preventDefault();
        setLang(lang === 'en' ? 'zh' : 'en');
      });
    }
    syncButton();
    mo.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ATTRS
    });
    /* 首屏异步渲染（书库卡片、章节列表）完成后补一轮 */
    setTimeout(function () { applyAll(document.body); syncButton(); }, 320);
  }

  /* 设置弹窗里插一行语言开关：手机上顶栏要横滑才看得到按钮，这里是稳妥入口 */
  function paintLangRow(row) {
    var label = row.querySelector('.iw-lang-label');
    if (label) label.textContent = lang === 'en' ? 'Language' : '界面语言';
    var btns = row.querySelectorAll('[data-iwlang]');
    for (var i = 0; i < btns.length; i++) {
      btns[i].classList.toggle('active', btns[i].getAttribute('data-iwlang') === lang);
    }
  }

  function injectSettingsLang() {
    var bodies = document.querySelectorAll('.modal .modal-body');
    for (var i = 0; i < bodies.length; i++) {
      var b = bodies[i];
      if (b.getAttribute('data-lang-row') === '1') continue;
      var txt = b.textContent || '';
      var modal = b.closest ? b.closest('.modal') : null;
      var head = modal && modal.querySelector('h2') ? modal.querySelector('h2').textContent : '';
      var isSettings = (head.indexOf('模型与上下文') >= 0) || (head.indexOf('Model & context') >= 0) ||
        txt.indexOf('兼容 OpenAI') >= 0 || txt.indexOf('Chat Completions') >= 0;
      if (!isSettings) continue;
      b.setAttribute('data-lang-row', '1');
      var row = document.createElement('div');
      row.className = 'iw-lang-row';
      row.innerHTML = '<span class="iw-lang-label">界面语言</span>' +
        '<button type="button" class="ghost-btn small" data-iwlang="zh">中文</button>' +
        '<button type="button" class="ghost-btn small" data-iwlang="en">English</button>';
      b.insertBefore(row, b.firstChild);
      row.addEventListener('click', function (ev) {
        var btn = ev.target.closest ? ev.target.closest('[data-iwlang]') : null;
        if (!btn) return;
        setLang(btn.getAttribute('data-iwlang'));
        paintLangRow(row);
      });
      paintLangRow(row);
    }
  }

  document.addEventListener('click', function (ev) {
    if (ev.target.closest && ev.target.closest('#settingsBtn')) {
      setTimeout(injectSettingsLang, 200);
    }
  }, true);

  window.setInkLang = setLang;
  window.getInkLang = function () { return lang; };
  window.iwT = translate;
  window.inkweaveI18n = { t: translate, apply: applyAll, setLang: setLang, getLang: function () { return lang; }, dictSize: Object.keys(DICT).length };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})();