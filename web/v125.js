/* ==========================================================================
   墨织 InkWeave · v1.25「听澜」
   朗读（自然拟人音色 · 逐句跟读）与语音录入（听写）。
   不改 app.js，只在其上做增强；所有状态落在 localStorage。
   ========================================================================== */
(function () {
  'use strict';

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  var PREFS_KEY = 'inkweave.voice';

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function toast(msg, isError) {
    if (typeof window.toast === 'function') { try { window.toast(msg, !!isError); return; } catch (e) { /* fallthrough */ } }
    var el = $('#toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.toggle('error', !!isError);
    el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { el.classList.remove('show'); }, 2600);
  }
  function clamp(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }

  /* ------------------------------------------------------------------ 偏好 */
  var prefs = { voiceName: '', rate: 1.0, timer: 0, autoPunct: true, mode: 'scroll' };
  try {
    var saved = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}');
    if (saved && typeof saved === 'object') {
      if (saved.voiceName) prefs.voiceName = String(saved.voiceName);
      if (saved.rate) prefs.rate = clamp(Number(saved.rate) || 1, 0.6, 1.8);
      if (saved.timer != null) prefs.timer = Number(saved.timer) || 0;
      if (saved.autoPunct === false) prefs.autoPunct = false;
    }
  } catch (e) { /* ignore */ }
  function savePrefs() {
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch (e) { /* ignore */ }
  }

  /* ------------------------------------------------------------------ 音色 */
  /* 浏览器把音色名本地化了（「Microsoft 晓晓 Online (Natural)」），
     所以英文 id 与中文名两套都要能匹配。 */
  var VOICE_TABLE = [
    { id: 'Xiaoxiao', cn: '晓晓', tone: '温柔女声' },
    { id: 'Xiaoyi', cn: '晓伊', tone: '清亮女声' },
    { id: 'Yunxi', cn: '云希', tone: '少年男声' },
    { id: 'Yunjian', cn: '云健', tone: '热血男声' },
    { id: 'Yunyang', cn: '云扬', tone: '沉稳男声' },
    { id: 'Yunxia', cn: '云夏', tone: '叙述男声' },
    { id: 'Xiaobei', cn: '晓北', tone: '爽利女声' },
    { id: 'Xiaoni', cn: '晓妮', tone: '方言女声' },
    { id: 'HiuGaai', cn: '曉佳', tone: '粤语女声' },
    { id: 'HiuMaan', cn: '曉曼', tone: '粤语女声' },
    { id: 'WanLung', cn: '雲龍', tone: '粤语男声' },
    { id: 'HsiaoChen', cn: '曉臻', tone: '台湾女声' },
    { id: 'YunJhe', cn: '雲哲', tone: '台湾男声' },
    { id: 'HsiaoYu', cn: '曉雨', tone: '台湾女声' },
    { id: 'Huihui', cn: '慧慧', tone: '系统女声' },
    { id: 'Kangkang', cn: '康康', tone: '系统男声' },
    { id: 'Yaoyao', cn: '瑶瑶', tone: '系统女声' }
  ];
  function voiceInfo(v) {
    var name = String((v && v.name) || '');
    for (var i = 0; i < VOICE_TABLE.length; i++) {
      var t = VOICE_TABLE[i];
      if (name.indexOf(t.id) >= 0 || name.indexOf(t.cn) >= 0) return t;
    }
    return null;
  }
  function isNatural(v) { return /Natural|Online|自然|在线/i.test(v.name || ''); }
  function isMainland(v) { return String(v.lang || '').toLowerCase() === 'zh-cn'; }
  function voiceMeta(v) {
    var info = voiceInfo(v);
    if (info) return { nick: info.cn, tone: info.tone };
    var raw = String(v.name || '').replace(/^Microsoft\s*/i, '').split('-')[0].trim();
    return { nick: raw || '音色', tone: isNatural(v) ? '自然音色' : '系统音色' };
  }
  function zhVoices() {
    var all = [];
    try { all = window.speechSynthesis ? speechSynthesis.getVoices() : []; } catch (e) { all = []; }
    return all.filter(function (v) {
      var lang = String(v.lang || '').toLowerCase();
      return lang.indexOf('zh') === 0 || lang.indexOf('cmn') === 0 || lang.indexOf('yue') === 0;
    }).sort(function (a, b) {
      var an = isNatural(a) ? 0 : 1, bn = isNatural(b) ? 0 : 1;
      if (an !== bn) return an - bn;
      var am = isMainland(a) ? 0 : 1, bm = isMainland(b) ? 0 : 1;
      if (am !== bm) return am - bm;
      return String(a.name).localeCompare(String(b.name));
    });
  }
  function pickVoice() {
    var list = zhVoices();
    if (!list.length) return null;
    if (prefs.voiceName) {
      var hit = list.filter(function (v) { return v.name === prefs.voiceName; })[0];
      if (hit) return hit;
    }
    var order = ['Xiaoxiao', 'Yunxi', 'Yunjian', 'Yunyang', 'Xiaoyi'];
    for (var i = 0; i < order.length; i++) {
      var found = list.filter(function (v) {
        var info = voiceInfo(v);
        return info && info.id === order[i];
      })[0];
      if (found) return found;
    }
    var naturalMain = list.filter(function (v) { return isNatural(v) && isMainland(v); })[0];
    if (naturalMain) return naturalMain;
    return list[0];
  }

  /* -------------------------------------------------------------- 断句工具 */
  function splitSentences(text) {
    var out = [];
    String(text == null ? '' : text).replace(/\r/g, '').split(/\n+/).forEach(function (line) {
      var t = line.trim();
      if (!t) return;
      var parts = t.match(/[^。！？…；!?;]+[。！？…；!?;]*/g) || [t];
      parts.forEach(function (piece) {
        var s = piece.trim();
        if (!s) return;
        while (s.length > 170) {
          var cut = Math.max(s.lastIndexOf('，', 170), s.lastIndexOf('、', 170), s.lastIndexOf(',', 170));
          if (cut < 60) cut = 170;
          out.push(s.slice(0, cut + 1));
          s = s.slice(cut + 1);
        }
        if (s) out.push(s);
      });
    });
    return out;
  }

  /* ------------------------------------------------------------ 朗读引擎 */
  var TTS = {
    on: false, paused: false, mode: '', segs: [], idx: 0, voice: null,
    rate: prefs.rate, utts: [], errs: 0, timer: null, timerEnd: 0,
    restore: null, bar: null, engine: 'web', stopping: false
  };

  function ttsSupported() {
    if (window.InkWeaveTts) return true;
    return !!window.speechSynthesis && typeof SpeechSynthesisUtterance === 'function';
  }

  /* 安卓 WebView 里 speechSynthesis 常常是空壳：有桥就用系统 TTS */
  function ttsEngine() {
    if (window.InkWeaveTts) {
      try { if (typeof window.InkWeaveTts.init === 'function') window.InkWeaveTts.init(); } catch (e) { /* ignore */ }
      return 'native';
    }
    return 'web';
  }

  function buildBar() {
    if (TTS.bar) return TTS.bar;
    var el = document.createElement('div');
    el.id = 'ttsBar';
    el.innerHTML =
      '<div class="tts-karaoke">' +
        '<span class="tts-mode" id="ttsModeTag">阅读</span>' +
        '<span class="tts-now-label" id="ttsNow"></span>' +
      '</div>' +
      '<div class="tts-row">' +
        '<button class="tts-btn" id="ttsPrev" title="上一句（←）">‹</button>' +
        '<button class="tts-btn main" id="ttsPlay">暂停</button>' +
        '<button class="tts-btn" id="ttsNext" title="下一句（→）">›</button>' +
        '<span class="tts-count" id="ttsCount">0 / 0</span>' +
        '<span class="tts-spacer"></span>' +
        '<select class="tts-pick" id="ttsVoice" title="音色"></select>' +
        '<span class="tts-rate"><span>语速</span><input type="range" id="ttsRate" min="0.6" max="1.8" step="0.05"><b id="ttsRateVal">1.0×</b></span>' +
        '<select class="tts-timer" id="ttsTimer" title="定时关闭">' +
          '<option value="0">不定时</option><option value="5">5 分钟</option>' +
          '<option value="15">15 分钟</option><option value="30">30 分钟</option><option value="60">60 分钟</option>' +
        '</select>' +
        '<button class="tts-btn" id="ttsZen" title="听书模式">听书</button>' +
        '<button class="tts-btn" id="ttsStop" title="停止朗读（Esc）">停止</button>' +
      '</div>';
    document.body.appendChild(el);
    TTS.bar = el;

    $('#ttsPlay', el).addEventListener('click', togglePause);
    $('#ttsPrev', el).addEventListener('click', function () { jump(TTS.idx - 1); });
    $('#ttsNext', el).addEventListener('click', function () { jump(TTS.idx + 1); });
    $('#ttsStop', el).addEventListener('click', function () { stopTts(true); });
    $('#ttsZen', el).addEventListener('click', toggleListenMode);
    $('#ttsVoice', el).addEventListener('change', function (ev) {
      prefs.voiceName = ev.target.value;
      savePrefs();
      TTS.voice = pickVoice();
      if (TTS.on) enqueue(TTS.idx);
    });
    var rate = $('#ttsRate', el);
    rate.value = String(prefs.rate);
    $('#ttsRateVal', el).textContent = prefs.rate.toFixed(2).replace(/0$/, '') + '×';
    rate.addEventListener('input', function (ev) {
      prefs.rate = clamp(Number(ev.target.value) || 1, 0.6, 1.8);
      $('#ttsRateVal', el).textContent = prefs.rate.toFixed(2).replace(/0$/, '') + '×';
      savePrefs();
      if (TTS.on) enqueue(TTS.idx);
    });
    var timer = $('#ttsTimer', el);
    timer.value = String(prefs.timer || 0);
    timer.addEventListener('change', function (ev) {
      prefs.timer = Number(ev.target.value) || 0;
      savePrefs();
      armTimer();
    });
    refreshVoiceSelect();
    return el;
  }

  function refreshVoiceSelect() {
    var sel = $('#ttsVoice');
    if (!sel) return;
    if (window.InkWeaveTts) {
      sel.innerHTML = '<option value="">手机内置语音</option>';
      sel.disabled = true;
      return;
    }
    sel.disabled = false;
    var list = zhVoices();
    if (!list.length) {
      sel.innerHTML = '<option value="">暂无中文音色</option>';
      return;
    }
    var current = TTS.voice && TTS.voice.name;
    sel.innerHTML = list.map(function (v) {
      var m = voiceMeta(v);
      var tag = isNatural(v) ? '拟人' : '系统';
      return '<option value="' + esc(v.name) + '"' + (v.name === current ? ' selected' : '') + '>' +
        esc(m.nick + ' · ' + m.tone + '（' + tag + '）') + '</option>';
    }).join('');
    if (!current) sel.value = list[0].name;
  }

  function showBar(mode) {
    var bar = buildBar();
    $('#ttsModeTag', bar).textContent = mode === 'reader' ? '阅读' : '校稿';
    bar.classList.add('show');
    document.body.classList.add('tts-on');
    updateBar();
  }
  function hideBar() {
    if (TTS.bar) TTS.bar.classList.remove('show');
    document.body.classList.remove('tts-on');
  }

  function updateBar() {
    if (!TTS.bar) return;
    var seg = TTS.segs[TTS.idx];
    var now = $('#ttsNow');
    if (now) now.textContent = seg ? seg.text : '';
    var cnt = $('#ttsCount');
    if (cnt) cnt.textContent = (TTS.segs.length ? (TTS.idx + 1) : 0) + ' / ' + TTS.segs.length;
    var play = $('#ttsPlay');
    if (play) play.textContent = TTS.paused ? '继续' : (TTS.on ? '暂停' : '播放');
    var zen = $('#ttsZen');
    if (zen) zen.classList.toggle('on', document.body.classList.contains('rd-listen'));
  }

  function markNow(idx) {
    var prev = document.querySelector('.tts-s.tts-now');
    if (prev) prev.classList.remove('tts-now');
    var seg = TTS.segs[idx];
    if (!seg || !seg.el) return;
    seg.el.classList.add('tts-now');
    try {
      seg.el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    } catch (e) { /* ignore */ }
  }

  function prepareReaderSegments() {
    var body = $('#readerBody');
    if (!body) return [];
    var segs = [];
    var hasMark = !!body.querySelector('mark');
    if (!hasMark) {
      TTS.restore = body.innerHTML;
      $$(':scope > p', body).forEach(function (p) {
        var sentences = splitSentences(p.textContent || '');
        if (!sentences.length) return;
        p.innerHTML = sentences.map(function (s) {
          return '<span class="tts-s" data-si="' + segs.length + '">' + esc(s) + '</span>';
        }).join('');
        $$('.tts-s', p).forEach(function (span, i) {
          segs.push({ text: sentences[i], el: span, para: p });
        });
      });
    } else {
      TTS.restore = null;
      $$(':scope > p', body).forEach(function (p) {
        splitSentences(p.textContent || '').forEach(function (s) {
          segs.push({ text: s, el: p, para: p });
        });
      });
    }
    return segs;
  }

  function restoreReader() {
    var body = $('#readerBody');
    if (body && TTS.restore != null) {
      body.innerHTML = TTS.restore;
    }
    TTS.restore = null;
    var now = document.querySelector('.tts-s.tts-now');
    if (now) now.classList.remove('tts-now');
  }

  function enqueue(from) {
    if (!ttsSupported()) { toast('这个浏览器不支持朗读', true); return; }
    from = clamp(from, 0, Math.max(0, TTS.segs.length - 1));
    TTS.utts = [];
    TTS.errs = 0;
    TTS.paused = false;
    TTS.engine = ttsEngine();
    if (TTS.engine === 'native') { speakNative(from); return; }
    try { speechSynthesis.cancel(); } catch (e) { /* ignore */ }
    if (!TTS.voice) TTS.voice = pickVoice();
    if (TTS.voice) {
      var sel = $('#ttsVoice');
      if (sel && sel.value !== TTS.voice.name) sel.value = TTS.voice.name;
    }
    for (var k = from; k < TTS.segs.length; k++) {
      (function (index) {
        var seg = TTS.segs[index];
        var u = new SpeechSynthesisUtterance(seg.text);
        u.lang = 'zh-CN';
        if (TTS.voice) u.voice = TTS.voice;
        u.rate = TTS.rate;
        u.pitch = 1;
        u.volume = 1;
        u.onstart = function () {
          TTS.idx = index;
          markNow(index);
          updateBar();
        };
        u.onend = function () {
          if (!TTS.on) return;
          TTS.idx = Math.min(index + 1, TTS.segs.length - 1);
          updateBar();
          if (index === TTS.segs.length - 1) finishTts();
        };
        u.onerror = function (ev) {
          var err = (ev && ev.error) || '';
          if (err === 'canceled' || err === 'interrupted') return;
          TTS.errs += 1;
          if (TTS.errs >= 4) {
            stopTts(true);
            toast('朗读中断：' + (err || '未知错误'), true);
          }
        };
        TTS.utts.push(u);
        speechSynthesis.speak(u);
      })(k);
    }
    TTS.on = true;
    TTS.idx = from;
    armTimer();
    updateBar();
  }

  function speakNative(from) {
    if (!window.InkWeaveTts) return;
    if (!TTS.segs.length) return;
    TTS.on = true;
    TTS.engine = 'native';
    TTS.stopping = false;
    TTS.idx = clamp(from, 0, TTS.segs.length - 1);
    markNow(TTS.idx);
    updateBar();
    armTimer();
    try {
      window.InkWeaveTts.speak(TTS.segs[TTS.idx].text, TTS.rate);
    } catch (e) {
      TTS.on = false;
      toast('朗读失败：' + e.message, true);
      hideBar();
    }
  }

  function jump(index) {
    if (!TTS.on) return;
    index = clamp(index, 0, TTS.segs.length - 1);
    TTS.idx = index;
    enqueue(index);
  }

  function togglePause() {
    if (!TTS.on) {
      if (TTS.mode === 'reader') startReaderTts(TTS.idx || 0);
      else startEditorTts(TTS.idx || 0);
      return;
    }
    if (TTS.engine === 'native' && window.InkWeaveTts) {
      if (TTS.paused) {
        TTS.paused = false;
        TTS.stopping = false;
        speakNative(TTS.idx);
      } else {
        TTS.stopping = true;
        TTS.paused = true;
        try { window.InkWeaveTts.stop(); } catch (e) { /* ignore */ }
      }
      updateBar();
      return;
    }
    if (TTS.paused) {
      try { speechSynthesis.resume(); } catch (e) { /* ignore */ }
      TTS.paused = false;
    } else {
      try { speechSynthesis.pause(); } catch (e) { /* ignore */ }
      TTS.paused = true;
    }
    updateBar();
  }

  function finishTts() {
    if (TTS.timer) { clearTimeout(TTS.timer); TTS.timer = null; }
    TTS.on = false;
    TTS.paused = false;
    TTS.stopping = true;
    document.body.classList.remove('rd-listen');
    restoreReader();
    hideBar();
  }

  function stopTts(notify) {
    TTS.on = false;
    TTS.paused = false;
    TTS.stopping = true;
    if (TTS.timer) { clearTimeout(TTS.timer); TTS.timer = null; }
    try { speechSynthesis.cancel(); } catch (e) { /* ignore */ }
    if (window.InkWeaveTts) { try { window.InkWeaveTts.stop(); } catch (e) { /* ignore */ } }
    document.body.classList.remove('rd-listen');
    restoreReader();
    hideBar();
    if (notify) toast('已停止朗读');
  }

  function armTimer() {
    if (TTS.timer) { clearTimeout(TTS.timer); TTS.timer = null; }
    if (!prefs.timer || !TTS.on) return;
    TTS.timerEnd = Date.now() + prefs.timer * 60000;
    TTS.timer = setTimeout(function () {
      stopTts(false);
      toast('定时结束，已停止朗读');
    }, prefs.timer * 60000);
  }

  function toggleListenMode() {
    var on = document.body.classList.toggle('rd-listen');
    updateBar();
    if (on) toast('听书模式：只留文字与朗读');
  }

  function startReaderTts(from) {
    if (!ttsSupported()) { toast('这个浏览器不支持朗读', true); return; }
    if (TTS.on) stopTts(false);
    TTS.mode = 'reader';
    TTS.segs = prepareReaderSegments();
    if (!TTS.segs.length) { toast('这一章没有可朗读的正文'); return; }
    TTS.voice = pickVoice();
    showBar('reader');
    var start = typeof from === 'number' ? from : firstVisibleSegment();
    enqueue(start);
    if (window.InkWeaveTts) {
      toast('开始朗读 · 手机内置语音（想更拟人可以装个好的语音引擎）');
    } else if (TTS.voice && isNatural(TTS.voice)) {
      /* 自然音色会先缓冲一两秒，这里给出提示而不是白屏等待 */
      toast('开始朗读 · ' + voiceMeta(TTS.voice).nick);
    } else if (TTS.voice) {
      toast('开始朗读 · ' + voiceMeta(TTS.voice).nick + '（系统音色，安装 Edge 在线自然音色更拟人）');
    }
  }

  function firstVisibleSegment() {
    var scroll = $('#readerScroll');
    if (!scroll) return 0;
    var top = scroll.getBoundingClientRect().top;
    for (var i = 0; i < TTS.segs.length; i++) {
      var el = TTS.segs[i].el;
      if (!el) continue;
      var rect = el.getBoundingClientRect();
      if (rect.bottom > top + 10 && rect.top < window.innerHeight) return i;
    }
    return 0;
  }

  function startEditorTts(from) {
    if (!ttsSupported()) { toast('这个浏览器不支持朗读', true); return; }
    var ed = $('#editor');
    if (!ed) return;
    if (TTS.on) stopTts(false);
    var text = ed.value || '';
    if (!text.trim()) { toast('正文还是空的，先写两句'); return; }
    TTS.mode = 'editor';
    TTS.segs = splitSentences(text).map(function (s) { return { text: s, el: null }; });
    TTS.voice = pickVoice();
    showBar('editor');
    enqueue(typeof from === 'number' ? from : 0);
  }

  /* --------------------------------------------------------- 按钮与人机接口 */
  function micIcon() { return '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-mic"/></svg>'; }
  function speakerIcon() { return '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-speaker"/></svg>'; }

  function ensureVoiceButtons() {
    var bar = $('.editor-toolbar');
    if (bar && !$('#voiceReadBtn')) {
      var read = document.createElement('button');
      read.id = 'voiceReadBtn';
      read.className = 'mini-btn voice-btn';
      read.innerHTML = speakerIcon() + ' 朗读';
      read.title = '朗读当前章节（Alt+R）';
      read.addEventListener('click', function () { startEditorTts(0); });
      var dict = document.createElement('button');
      dict.id = 'voiceDictBtn';
      dict.className = 'mini-btn voice-btn';
      dict.innerHTML = micIcon() + ' 语音';
      dict.title = '语音录入：边说边写（Alt+D）';
      dict.addEventListener('click', toggleDictation);
      var anchor = $('#wordCount');
      if (anchor && anchor.parentNode === bar) {
        bar.insertBefore(read, anchor);
        bar.insertBefore(dict, anchor);
      } else {
        bar.appendChild(read);
        bar.appendChild(dict);
      }
    }
    var zen = $('#zenBar');
    if (zen && !$('#zenReadBtn')) {
      var zr = document.createElement('button');
      zr.id = 'zenReadBtn';
      zr.className = 'mini-btn';
      zr.innerHTML = speakerIcon() + ' 朗读';
      zr.title = '朗读当前章节';
      zr.addEventListener('click', function () { startEditorTts(0); });
      var zd = document.createElement('button');
      zd.id = 'zenDictBtn';
      zd.className = 'mini-btn';
      zd.innerHTML = micIcon() + ' 语音';
      zd.title = '语音录入';
      zd.addEventListener('click', toggleDictation);
      var exit = $('#zenExit');
      if (exit && exit.parentNode === zen) { zen.insertBefore(zr, exit); zen.insertBefore(zd, exit); }
      else { zen.appendChild(zr); zen.appendChild(zd); }
    }
    var tools = $('.reader-tools');
    if (tools && !$('#rdTtsBtn')) {
      var rd = document.createElement('button');
      rd.id = 'rdTtsBtn';
      rd.className = 'mini-btn rd-btn';
      rd.innerHTML = speakerIcon() + '朗读';
      rd.title = '朗读这一章（R）';
      rd.addEventListener('click', function () {
        if (TTS.on) { stopTts(true); return; }
        startReaderTts();
      });
      var toc = $('#rdTocBtn');
      if (toc && toc.parentNode === tools) tools.insertBefore(rd, toc);
      else tools.insertBefore(rd, tools.firstChild);
    }
  }

  /* --------------------------------------------------------------- 听写 */
  var DICT = {
    on: false, engine: '', since: 0, pollTimer: null, rec: null,
    count: 0, lastSpans: [], hud: null, wireCount: 0
  };

  function buildHud() {
    if (DICT.hud) return DICT.hud;
    var el = document.createElement('div');
    el.id = 'dictHud';
    el.innerHTML =
      '<div class="dict-head">' +
        '<div class="dict-mic" id="dictMic">' + micIcon() + '</div>' +
        '<div class="dict-title">语音录入<small id="dictEngine">正在准备麦克风…</small></div>' +
        '<button class="tts-btn" id="dictClose" title="关闭">×</button>' +
      '</div>' +
      '<div class="dict-live" id="dictLive"></div>' +
      '<div class="dict-foot">' +
        '<label class="dict-chk"><input type="checkbox" id="dictPunct"' + (prefs.autoPunct ? ' checked' : '') + '>每句自动加句号</label>' +
        '<span class="tts-spacer"></span>' +
        '<span class="tts-count" id="dictCount">0 句 · 0 字</span>' +
        '<button class="tts-btn" id="dictUndo" title="撤销最后一句">撤销</button>' +
        '<button class="tts-btn main" id="dictStop">结束听写</button>' +
      '</div>';
    document.body.appendChild(el);
    DICT.hud = el;
    $('#dictClose', el).addEventListener('click', function () { stopDictation(true); });
    $('#dictStop', el).addEventListener('click', function () { stopDictation(true); });
    $('#dictUndo', el).addEventListener('click', undoLast);
    $('#dictPunct', el).addEventListener('change', function (ev) {
      prefs.autoPunct = !!ev.target.checked;
      savePrefs();
    });
    return el;
  }

  function setEngineLabel(text) {
    var el = $('#dictEngine');
    if (el) el.textContent = text;
  }

  function showHud() {
    var hud = buildHud();
    hud.classList.add('show');
    $('#dictMic', hud).classList.add('live');
    var btn = $('#voiceDictBtn');
    if (btn) btn.classList.add('rec');
  }
  function hideHud() {
    if (DICT.hud) DICT.hud.classList.remove('show');
    var mic = $('#dictMic');
    if (mic) mic.classList.remove('live');
    var btn = $('#voiceDictBtn');
    if (btn) btn.classList.remove('rec');
  }

  function renderDictLive(interim) {
    var live = $('#dictLive');
    if (!live) return;
    var tail = DICT.lastSpans.slice(-6).map(function (x) { return esc(x); }).join('');
    live.innerHTML = tail + (interim ? '<span class="dict-interim">' + esc(interim) + '</span>' : '');
    live.scrollTop = live.scrollHeight;
    var cnt = $('#dictCount');
    if (cnt) {
      var chars = DICT.lastSpans.join('').length;
      cnt.textContent = DICT.count + ' 句 · ' + chars + ' 字';
    }
  }

  function insertAtCursor(text) {
    var ed = $('#editor');
    if (!ed) return null;
    var start = typeof ed.selectionStart === 'number' ? ed.selectionStart : ed.value.length;
    var end = typeof ed.selectionEnd === 'number' ? ed.selectionEnd : start;
    var before = ed.value.slice(0, start);
    var after = ed.value.slice(end);
    var payload = text;
    if (before && !/\n$/.test(before) && !/[\s\n]$/.test(before)) {
      var last = before.slice(-1);
      if (!/[。！？…，、；：,.!?;:”」』）)]/.test(last)) payload = ' ' + text;
    }
    ed.value = before + payload + after;
    var pos = start + payload.length;
    try { ed.selectionStart = ed.selectionEnd = pos; } catch (e) { /* ignore */ }
    ed.dispatchEvent(new Event('input', { bubbles: true }));
    ed.focus();
    return { start: start, end: start + payload.length };
  }

  function commitSpeech(raw) {
    var text = String(raw || '').replace(/\s+/g, ' ').trim();
    if (!text) return;
    if (prefs.autoPunct && !/[。！？…，、；：,.!?;:”」』）)]$/.test(text)) text += '。';
    var span = insertAtCursor(text);
    if (span) DICT.lastSpans.push(text);
    if (DICT.lastSpans.length > 30) DICT.lastSpans.shift();
    DICT.count += 1;
    DICT.wireCount += text.length;
    renderDictLive('');
  }

  function undoLast() {
    var ed = $('#editor');
    var last = DICT.lastSpans[DICT.lastSpans.length - 1];
    if (!ed || !last) { toast('没有可撤销的句子'); return; }
    var idx = ed.value.lastIndexOf(last);
    if (idx < 0) { DICT.lastSpans.pop(); toast('这一句已经不在正文里了'); return; }
    ed.value = ed.value.slice(0, idx) + ed.value.slice(idx + last.length);
    ed.selectionStart = ed.selectionEnd = idx;
    ed.dispatchEvent(new Event('input', { bubbles: true }));
    DICT.lastSpans.pop();
    DICT.count = Math.max(0, DICT.count - 1);
    DICT.wireCount = Math.max(0, DICT.wireCount - last.length);
    renderDictLive('');
    toast('已撤销上一句');
  }

  function dictationFailed(message) {
    setEngineLabel(message || '听写不可用');
    var live = $('#dictLive');
    if (live) live.innerHTML = '<span class="dict-err">' + esc(message || '听写不可用') + '</span>';
    var mic = $('#dictMic');
    if (mic) mic.classList.remove('live');
  }

  function toggleDictation() {
    if (DICT.on) { stopDictation(true); return; }
    startDictation();
  }

  async function startDictation() {
    var ed = $('#editor');
    if (ed) ed.focus();
    showHud();
    DICT.count = 0;
    DICT.lastSpans = [];
    DICT.wireCount = 0;
    renderDictLive('');

    if (window.InkWeaveSpeech && typeof window.InkWeaveSpeech.startListening === 'function') {
      try {
        DICT.on = true;
        DICT.engine = 'android';
        setEngineLabel('系统语音识别 · 说完自动回填');
        window.InkWeaveSpeech.startListening();
        return;
      } catch (e) { /* 继续尝试其他引擎 */ }
    }

    var status = null;
    try {
      status = await fetch('/api/dictate/status', { cache: 'no-store' }).then(function (r) { return r.json(); });
    } catch (e) { status = null; }

    if (status && status.available) {
      try {
        var resp = await fetch('/api/dictate/start', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ silenceMs: 2200 })
        });
        var data = await resp.json();
        if (!resp.ok || !data.ok) throw new Error(data.error || '启动失败');
        DICT.on = true;
        DICT.engine = 'sapi';
        DICT.since = 0;
        setEngineLabel('正在打开麦克风…');
        pollDictation();
        return;
      } catch (err) {
        dictationFailed('本机听写启动失败：' + err.message);
        DICT.on = false;
        return;
      }
    }

    var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (SR) {
      try {
        startWebRecognition(SR);
        return;
      } catch (e) {
        dictationFailed('浏览器听写启动失败：' + e.message);
        return;
      }
    }
    dictationFailed((status && status.detail) || '这台设备没有可用的语音识别。可以按 Win+H 用 Windows 自带听写，或装一个语音输入法。');
  }

  async function pollDictation() {
    if (!DICT.on || DICT.engine !== 'sapi') return;
    try {
      var data = await fetch('/api/dictate/poll?since=' + DICT.since, { cache: 'no-store' }).then(function (r) { return r.json(); });
      (data.items || []).forEach(function (item) {
        DICT.since = Math.max(DICT.since, item.seq);
        commitSpeech(item.text);
      });
      if (data.state === 'error') {
        dictationFailed(data.error || '听写出错');
        DICT.on = false;
        return;
      }
      if (data.state === 'closed') {
        DICT.on = false;
        clearTimeout(DICT.pollTimer);
        DICT.pollTimer = null;
        hideHud();
        toast('听写结束，共录入 ' + DICT.count + ' 句');
        return;
      }
      if (data.state === 'starting') setEngineLabel('正在打开麦克风…');
      else if (data.state === 'listening') {
        setEngineLabel('本机离线听写 · 正在听，说完一句停一下，文字会自己进正文');
        var mic = $('#dictMic');
        if (mic && !mic.classList.contains('live')) mic.classList.add('live');
      }
    } catch (e) { /* 网络抖动，下一轮重试 */ }
    if (DICT.on) DICT.pollTimer = setTimeout(pollDictation, 650);
  }

  function startWebRecognition(SR) {
    var rec = new SR();
    rec.lang = 'zh-CN';
    rec.continuous = true;
    rec.interimResults = true;
    DICT.rec = rec;
    DICT.on = true;
    DICT.engine = 'web';
    setEngineLabel('浏览器听写 · 边说边出字');
    rec.onresult = function (ev) {
      var interim = '';
      for (var i = ev.resultIndex; i < ev.results.length; i++) {
        var res = ev.results[i];
        if (res.isFinal) commitSpeech(res[0].transcript);
        else interim += res[0].transcript;
      }
      renderDictLive(interim);
    };
    rec.onerror = function (ev) {
      var err = ev.error || '';
      if (err === 'no-speech' || err === 'aborted') return;
      var map = {
        'not-allowed': '麦克风没有授权：点地址栏左侧的锁，允许使用麦克风',
        'service-not-allowed': '这个浏览器禁用了语音识别服务（Edge 常见），可以改用 Win+H 听写',
        'network': '语音识别需要联网，目前连不上服务',
        'audio-capture': '没有找到麦克风'
      };
      dictationFailed(map[err] || ('听写出错：' + err));
      DICT.on = false;
    };
    rec.onend = function () {
      if (DICT.on && DICT.engine === 'web') {
        try { rec.start(); } catch (e) { DICT.on = false; hideHud(); }
      }
    };
    rec.start();
  }

  async function stopDictation(notify) {
    var engine = DICT.engine;
    DICT.on = false;
    if (DICT.pollTimer) { clearTimeout(DICT.pollTimer); DICT.pollTimer = null; }
    if (engine === 'sapi') {
      try {
        await fetch('/api/dictate/stop', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
        var data = await fetch('/api/dictate/poll?since=' + DICT.since, { cache: 'no-store' }).then(function (r) { return r.json(); });
        (data.items || []).forEach(function (item) {
          DICT.since = Math.max(DICT.since, item.seq);
          commitSpeech(item.text);
        });
      } catch (e) { /* ignore */ }
    } else if (engine === 'web' && DICT.rec) {
      try { DICT.rec.onend = null; DICT.rec.stop(); } catch (e) { /* ignore */ }
      DICT.rec = null;
    } else if (engine === 'android' && window.InkWeaveSpeech && window.InkWeaveSpeech.stopListening) {
      try { window.InkWeaveSpeech.stopListening(); } catch (e) { /* ignore */ }
    }
    hideHud();
    if (notify) {
      toast(DICT.count ? ('听写结束，录入 ' + DICT.count + ' 句') : '听写已结束');
    }
  }

  /* 安卓原生桥回调 */
  window.inkweaveSpeechResult = function (text) {
    if (!DICT.on) { DICT.on = true; DICT.engine = 'android'; showHud(); }
    commitSpeech(text);
  };
  window.inkweaveSpeechInterim = function (text) {
      if (!DICT.on) { DICT.on = true; DICT.engine = 'android'; showHud(); }
      renderDictLive(text || '');
    };
    window.inkweaveSpeechError = function (message) {
    dictationFailed(message || '系统语音识别失败');
    DICT.on = false;
    setTimeout(hideHud, 2400);
  };
  window.inkweaveSpeechEnd = function () {
    if (DICT.engine === 'android') {
      DICT.on = false;
      hideHud();
    }
  };

  /* 安卓原生 TTS 回调：一段读完自动接下一段 */
  window.inkweaveTtsStart = function () { /* 播报条在 speak 时已推进 */ };
  window.inkweaveTtsDone = function () {
    if (!TTS.on || TTS.engine !== 'native' || TTS.stopping) return;
    if (TTS.idx >= TTS.segs.length - 1) { finishTts(); return; }
    TTS.idx += 1;
    updateBar();
    markNow(TTS.idx);
    try { window.InkWeaveTts.speak(TTS.segs[TTS.idx].text, TTS.rate); } catch (e) { /* ignore */ }
  };
  window.inkweaveTtsError = function (message) {
    stopTts(false);
    toast(message || '朗读失败', true);
  };

  /* -------------------------------------------------------------- 键盘 */
  function isTyping(el) {
    if (!el) return false;
    var tag = (el.tagName || '').toLowerCase();
    return tag === 'input' || tag === 'textarea' || el.isContentEditable;
  }

  function bindKeys() {
    document.addEventListener('keydown', function (ev) {
      var mod = ev.ctrlKey || ev.metaKey;
      if (mod || !ev.altKey) return;
      var k = String(ev.key || '').toLowerCase();
      if (k === 'r') {
        ev.preventDefault();
        if (TTS.on) { stopTts(true); return; }
        if (window.state && state.reader) startReaderTts();
        else startEditorTts(0);
        return;
      }
      if (k === 'd') {
        ev.preventDefault();
        toggleDictation();
      }
    }, true);

    document.addEventListener('keydown', function (ev) {
      if (ev.key !== 'Escape') return;
      if (document.body.classList.contains('rd-listen')) {
        document.body.classList.remove('rd-listen');
        updateBar();
        return;
      }
      if (DICT.on) { stopDictation(true); return; }
      if (TTS.on) { stopTts(true); }
    }, true);

    /* 播报条里的方向键切换上一句/下一句 */
    document.addEventListener('keydown', function (ev) {
      if (!TTS.on) return;
      if (isTyping(document.activeElement)) return;
      if (ev.key === 'ArrowLeft') { ev.preventDefault(); jump(TTS.idx - 1); }
      if (ev.key === 'ArrowRight') { ev.preventDefault(); jump(TTS.idx + 1); }
      if (ev.key === ' ') { ev.preventDefault(); togglePause(); }
    });
  }

  /* ------------------------------------------------------------ 与主流程挂钩 */
  function hookReader() {
    var render = window.renderReader;
    if (typeof render === 'function') {
      window.renderReader = function () {
        if (TTS.on && TTS.mode === 'reader') stopTts(false);
        return render.apply(this, arguments);
      };
    }
    var close = window.closeReader;
    if (typeof close === 'function') {
      window.closeReader = function () {
        if (TTS.on) stopTts(false);
        return close.apply(this, arguments);
      };
    }
    var back = window.handleBack;
    if (typeof back === 'function') {
      window.inkweaveBack = function () {
        if (DICT.on) { stopDictation(true); return true; }
        if (document.body.classList.contains('rd-listen')) {
          document.body.classList.remove('rd-listen');
          return true;
        }
        if (TTS.on) { stopTts(true); return true; }
        return back.apply(this, arguments);
      };
    }
  }

  function boot() {
    ensureVoiceButtons();
    bindKeys();
    hookReader();
    if (window.speechSynthesis) {
      speechSynthesis.addEventListener('voiceschanged', function () {
        refreshVoiceSelect();
        if (TTS.on && !TTS.voice) { TTS.voice = pickVoice(); }
      });
      setTimeout(refreshVoiceSelect, 600);
    }
    var mo = new MutationObserver(function () { ensureVoiceButtons(); });
    mo.observe(document.body, { childList: true, subtree: true });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  /* 调试与外部调用 */
  window.inkweave125 = {
    prefs: prefs, savePrefs: savePrefs, tts: TTS, dict: DICT,
    startReaderTts: startReaderTts, startEditorTts: startEditorTts,
    stopTts: stopTts, toggleDictation: toggleDictation, stopDictation: stopDictation,
    voices: zhVoices, pickVoice: pickVoice, splitSentences: splitSentences,
    refreshVoiceSelect: refreshVoiceSelect,
    commitSpeech: commitSpeech, insertAtCursor: insertAtCursor,
    startDictation: startDictation, undoSpeech: undoLast
  };
})();