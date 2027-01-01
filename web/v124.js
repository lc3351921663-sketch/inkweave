/* ============================================================================
   墨织 InkWeave v1.24 「织光」
   - 书库（书架）+ 阅读进度断点续读 + 书签 + 划线摘录
   - 沉浸阅读：目录抽屉 / 排版抽屉 / 左右翻页 / 四套纸色
   - 命令面板 Ctrl+K、快捷键面板
   - 写作：打字机模式、写作热力图、今日目标环
   依赖 app.js / v123.js 暴露的经典脚本全局：state / api / esc / fmt / countWords /
   toast / showModal / currentChapter / openReaderBook / renderReader ...
   所有增强都走「包装既有全局函数」，不改动 app.js 内部实现。
   ========================================================================== */
(function () {
  'use strict';

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const PREF_KEY = 'inkweave.prefs.v124';
  const THEMES = [
    ['ye', '夜', '夜读'],
    ['xuan', '宣纸', '宣纸'],
    ['yue', '月白', '月白'],
    ['zhu', '竹青', '竹青'],
  ];

  function readPrefs() {
    try { return JSON.parse(localStorage.getItem(PREF_KEY) || '{}') || {}; } catch (e) { return {}; }
  }
  const prefs = Object.assign({
    typewriter: false, line: 2.1, spacing: '.02em', face: 'serif', width: 720,
    theme: 'ye', mode: 'scroll', libSort: 'recent',
  }, readPrefs());
  function savePrefs() {
    try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch (e) { /* ignore */ }
  }
  function msg(e) { return (e && e.message) || String(e); }

  const rd = {
    toc: [], tocBookId: '', marks: [], page: 0, pages: 1, selText: '',
    progressTimer: null, keyword: '', lastReport: 0,
    colStep: 0, colGap: 0, remeasureTimer: null,
  };

  /* ======================================================================
     一、阅读器增强
     ====================================================================== */

  function readerEls() {
    return {
      root: $('#reader'), scroll: $('#readerScroll'), body: $('#readerBody'),
      page: $('.reader-page'), line: $('#rdLine'), pager: $('#rdPager'),
      pageNo: $('#rdPageNo'), toc: $('#rdToc'), tocBody: $('#rdTocBody'),
      set: $('#rdSet'), bmList: $('#rdBmList'), bmCount: $('#rdBmCount'),
    };
  }

  function isLightTheme() { return prefs.theme !== 'ye'; }

  function applyReaderStyle() {
    const el = readerEls();
    if (!el.root) return;
    const root = el.root;
    ['ye', 'xuan', 'yue', 'zhu'].forEach((t) => root.classList.toggle('rd-' + t, prefs.theme === t));
    root.classList.toggle('paper', isLightTheme());
    root.classList.toggle('rd-kai', prefs.face === 'kai');
    root.classList.toggle('rd-hei', prefs.face === 'hei');
    state.readerPaper = isLightTheme();
    if (el.body) {
      el.body.style.fontSize = state.readerFont + 'px';
      el.body.style.lineHeight = String(prefs.line);
      el.body.style.letterSpacing = prefs.spacing;
    }
    if (el.page) el.page.style.maxWidth = (prefs.mode === 'page' ? 'none' : prefs.width + 'px');
    const themeBtn = $('#readerTheme');
    if (themeBtn) {
      const hit = THEMES.find((t) => t[0] === prefs.theme) || THEMES[0];
      themeBtn.textContent = hit[1];
      themeBtn.title = '纸色：' + hit[2] + '（点击切换）';
    }
    const fontVal = $('#rdFontVal');
    if (fontVal) fontVal.textContent = String(state.readerFont);
    $$('[data-rd]').forEach((group) => {
      const key = group.dataset.rd;
      $$('button', group).forEach((btn) => {
        const v = btn.dataset.v || btn.dataset.theme || '';
        let on = false;
        if (key === 'font') on = false;
        else if (key === 'line') on = String(prefs.line) === v;
        else if (key === 'spacing') on = prefs.spacing === v;
        else if (key === 'face') on = prefs.face === v;
        else if (key === 'width') on = String(prefs.width) === v;
        else if (key === 'theme') on = prefs.theme === v;
        else if (key === 'mode') on = prefs.mode === v;
        btn.classList.toggle('on', on);
      });
    });
  }

  /* ---------- 目录 ---------- */
  async function loadToc(bookId) {
    try {
      const res = await api(`/api/books/${encodeURIComponent(bookId)}/chapters`);
      rd.toc = res.chapters || [];
      rd.tocBookId = bookId;
    } catch (e) { rd.toc = []; }
  }

  function renderToc(filter) {
    const el = readerEls();
    if (!el.tocBody) return;
    const q = String(filter || '').trim().toLowerCase();
    const rows = rd.toc.filter((c) => !q || (c.title || '').toLowerCase().includes(q));
    const cur = state.reader;
    const head = `<input class="search-input" id="rdTocSearch" placeholder="搜章节名…" value="${esc(filter || '')}" style="width:100%;margin-bottom:8px">`;
    const list = rows.length
      ? rows.map((c) => `<div class="rd-ch ${cur && cur.index === c.index ? 'active' : ''}" data-rd-ch="${c.index}">
          <span>${esc(c.title || '第 ' + (c.index + 1) + ' 章')}</span><small>${fmt(c.words)}</small>
        </div>`).join('')
      : '<div class="rd-empty">没有匹配的章节</div>';
    el.tocBody.innerHTML = head + list;
    const input = $('#rdTocSearch', el.tocBody);
    if (input) {
      input.addEventListener('input', () => {
        const pos = input.selectionStart;
        renderToc(input.value);
        const again = $('#rdTocSearch', el.tocBody);
        if (again) { again.focus(); try { again.setSelectionRange(pos, pos); } catch (e) { /* ignore */ } }
      });
    }
    $$('[data-rd-ch]', el.tocBody).forEach((row) => {
      row.addEventListener('click', () => {
        const idx = Number(row.dataset.rdCh);
        closeDrawers();
        if (state.reader && state.reader.kind === 'book') {
          if (state.reader.index === idx) return;
          openReaderBook(state.reader.bookId, idx, '');
        }
      });
    });
    const active = $('.rd-ch.active', el.tocBody);
    if (active) active.scrollIntoView({ block: 'center' });
  }

  /* ---------- 书签 ---------- */
  async function loadMarks(bookId) {
    try {
      const res = await api('/api/bookmarks?bookId=' + encodeURIComponent(bookId));
      rd.marks = res.bookmarks || [];
    } catch (e) { rd.marks = []; }
    renderMarks();
  }

  function renderMarks() {
    const el = readerEls();
    if (!el.bmList) return;
    if (el.bmCount) el.bmCount.textContent = String(rd.marks.length);
    if (!rd.marks.length) {
      el.bmList.innerHTML = '<div class="rd-empty">还没有书签。<br>选中一段正文，点「存书签」，或按 B。</div>';
      return;
    }
    el.bmList.innerHTML = rd.marks.map((m) => `
      <div class="rd-bm" data-bm="${esc(m.id)}" data-bm-index="${m.index}" data-bm-ratio="${m.ratio || 0}">
        <div class="bm-main">
          <strong>${esc(m.chapterTitle || '第 ' + (m.index + 1) + ' 章')}</strong>
          <small>${esc((m.text || m.note || '').slice(0, 80) || '（无摘录）')}</small>
        </div>
        <span class="bm-x" data-bm-del="${esc(m.id)}" title="删除书签">×</span>
      </div>`).join('');
    $$('[data-bm]', el.bmList).forEach((row) => {
      row.addEventListener('click', (ev) => {
        if (ev.target.closest('[data-bm-del]')) return;
        const idx = Number(row.dataset.bmIndex);
        const ratio = Number(row.dataset.bmRatio) || 0;
        closeDrawers();
        if (state.reader && state.reader.kind === 'book') {
          if (state.reader.index === idx) { jumpToRatio(ratio); return; }
          openReaderBook(state.reader.bookId, idx, '').then(() => jumpToRatio(ratio));
        }
      });
    });
    $$('[data-bm-del]', el.bmList).forEach((btn) => {
      btn.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        try {
          await api('/api/bookmarks/' + encodeURIComponent(btn.dataset.bmDel), { method: 'DELETE' });
          rd.marks = rd.marks.filter((m) => m.id !== btn.dataset.bmDel);
          renderMarks();
          toast('书签已删除');
        } catch (e) { toast('删除失败：' + msg(e), true); }
      });
    });
  }

  function currentRatio() {
    const r = state.reader;
    const el = readerEls();
    if (!r || r.kind !== 'book') return 0;
    if (prefs.mode === 'page') return rd.pages > 1 ? rd.page / (rd.pages - 1) : 1;
    const sc = el.scroll;
    if (!sc) return 0;
    const max = sc.scrollHeight - sc.clientHeight;
    return max > 0 ? Math.min(1, Math.max(0, sc.scrollTop / max)) : 1;
  }

  function jumpToRatio(ratio) {
    const el = readerEls();
    const value = Math.min(1, Math.max(0, Number(ratio) || 0));
    if (prefs.mode === 'page') {
      rd.page = Math.min(rd.pages - 1, Math.round(value * (rd.pages - 1)));
      paintPage();
      return;
    }
    const sc = el.scroll;
    if (!sc) return;
    const max = sc.scrollHeight - sc.clientHeight;
    sc.scrollTop = value * Math.max(0, max);
  }

  async function addBookmark(text) {
    const r = state.reader;
    if (!r || r.kind !== 'book') { toast('只有书籍章节可以加书签'); return; }
    const body = {
      bookId: r.bookId,
      index: r.index,
      ratio: currentRatio(),
      chapterTitle: r.title || '',
      text: String(text || '').slice(0, 600),
      note: '',
    };
    try {
      const res = await api('/api/bookmarks', { method: 'POST', body: JSON.stringify(body) });
      if (!res.duplicate) rd.marks.push(res.bookmark);
      else if (!rd.marks.find((m) => m.id === res.bookmark.id)) rd.marks.push(res.bookmark);
      renderMarks();
      toast(res.duplicate ? '这段已经存过书签了' : '已加书签');
    } catch (e) { toast('加书签失败：' + msg(e), true); }
  }

  /* ---------- 阅读进度上报 ---------- */
  function reportProgress(immediate) {
    const r = state.reader;
    if (!r || r.kind !== 'book') return;
    const run = async () => {
      rd.lastReport = Date.now();
      try {
        await api(`/api/books/${encodeURIComponent(r.bookId)}/progress`, {
          method: 'POST',
          body: JSON.stringify({ index: r.index, ratio: currentRatio() }),
        });
      } catch (e) { /* 进度上报失败不打扰用户 */ }
    };
    clearTimeout(rd.progressTimer);
    if (immediate) run();
    else rd.progressTimer = setTimeout(run, 1200);
  }

  /* ---------- 分页（左右翻页） ---------- */
  function paintPage() {
    const el = readerEls();
    if (!el.page) return;
    const step = rd.colStep || 1;
    el.page.style.transform = `translateX(${-rd.page * step}px)`;
    if (el.pageNo) {
      const r = state.reader;
      el.pageNo.textContent = rd.pages > 1
        ? `${rd.page + 1} / ${rd.pages}`
        : (r && r.kind === 'book' ? `第 ${r.index + 1} 章` : '');
    }
    if (el.pager) {
      el.pager.classList.toggle('hidden', prefs.mode !== 'page');
      const prev = $('#rdPrevPage'), next = $('#rdNextPage');
      if (prev) prev.disabled = rd.page <= 0;
      if (next) next.disabled = rd.page >= rd.pages - 1;
    }
    const line = el.line;
    if (line) {
      let pct;
      const r = state.reader;
      if (prefs.mode === 'page') {
        pct = rd.pages > 1 ? (rd.page / (rd.pages - 1)) * 100 : 100;
      } else {
        const sc = el.scroll;
        const max = sc ? sc.scrollHeight - sc.clientHeight : 0;
        pct = max > 0 && sc ? Math.min(100, (sc.scrollTop / max) * 100) : 100;
      }
      line.style.setProperty('--rd-progress', pct.toFixed(1) + '%');
    }
    updateReaderLabel();
  }

  function updateReaderLabel() {
    const r = state.reader;
    const el = readerEls();
    const out = $('#readerProgress');
    if (!r || !out) return;
    if (r.kind !== 'book') { out.textContent = `素材 · ${fmt(countWords(r.text))} 字`; return; }
    if (prefs.mode === 'page') {
      out.textContent = `第 ${r.index + 1} / ${r.total} 章 · ${rd.page + 1} / ${rd.pages} 页`;
    } else {
      const sc = el.scroll;
      const max = sc ? sc.scrollHeight - sc.clientHeight : 0;
      const pct = max > 0 && sc ? Math.min(100, Math.round((sc.scrollTop / max) * 100)) : 100;
      out.textContent = `第 ${r.index + 1} / ${r.total} 章 · 已读 ${pct}%`;
    }
  }

  function paginate() {
    const el = readerEls();
    if (!el.scroll || !el.page) return;
    const sc = el.scroll;
    const page = el.page;
    if (prefs.mode !== 'page' || !state.reader || state.reader.kind !== 'book') {
      sc.classList.remove('paged');
      sc.style.width = '';
      sc.style.margin = '';
      page.style.transform = '';
      page.style.columnWidth = '';
      page.style.columnGap = '';
      page.style.width = '';
      page.style.height = '';
      page.style.padding = '';
      page.style.margin = '';
      page.style.maxWidth = prefs.width + 'px';
      rd.pages = 1;
      rd.page = 0;
      el.pager?.classList.add('hidden');
      const pno = el.pageNo;
      if (pno) pno.textContent = '';
      return;
    }
    sc.classList.add('paged');
    sc.scrollTop = 0;
    const w = sc.clientWidth || 800;
    const h = sc.clientHeight || 600;
    const colW = Math.max(280, Math.min(760, w - Math.max(56, Math.round(w * 0.12))));
    const gap = Math.max(28, Math.round(colW * 0.08));
    // 视口收成一栏宽：多栏内容只在裁切框里露出一页，否则右边界会露出下一栏的半行
    sc.style.width = colW + 'px';
    sc.style.margin = '0 auto';
    page.style.maxWidth = 'none';
    page.style.width = colW + 'px';
    page.style.margin = '0';
    page.style.height = h + 'px';
    page.style.padding = '52px 6px 26px';
    page.style.columnWidth = colW + 'px';
    page.style.columnGap = gap + 'px';
    page.style.columnFill = 'auto';
    rd.colStep = colW + gap;
    rd.colGap = gap;
    recalcPages();
    // 字体/行高/图片等异步布局会让首帧测量偏小，稳定后再校一次
    requestAnimationFrame(() => recalcPages());
    clearTimeout(rd.remeasureTimer);
    rd.remeasureTimer = setTimeout(() => recalcPages(), 240);
    paintPage();
  }

  /* 只重算页数，不改样式：留白页就是这里少算导致的 */
  function recalcPages() {
    const el = readerEls();
    if (!el.page || !el.scroll) return;
    if (prefs.mode !== 'page') return;
    const step = rd.colStep || 1;
    const total = el.page.scrollWidth || 0;
    const pages = Math.max(1, Math.ceil((total - (rd.colGap || 0) * 0.5) / step));
    rd.pages = pages;
    if (rd.page > pages - 1) rd.page = pages - 1;
    if (rd.page < 0) rd.page = 0;
    paintPage();
  }

  function stepPage(delta) {
    if (prefs.mode !== 'page') {
      const el = readerEls();
      const sc = el.scroll;
      if (!sc) return;
      sc.scrollBy({ top: delta * (sc.clientHeight * 0.86), behavior: 'smooth' });
      return;
    }
    const next = rd.page + delta;
    if (next < 0) { readerGo(-1); return; }
    if (next >= rd.pages) { readerGo(1); return; }
    rd.page = next;
    paintPage();
    reportProgress();
  }

  /* ---------- 抽屉 ---------- */
  function openDrawer(which) {
    closeDrawers();
    const el = readerEls();
    const target = which === 'toc' ? el.toc : el.set;
    if (!target) return;
    target.classList.add('open');
    if (which === 'toc') renderToc('');
    else { renderMarks(); applyReaderStyle(); }
  }
  function closeDrawers() {
    const el = readerEls();
    el.toc?.classList.remove('open');
    el.set?.classList.remove('open');
  }
  function anyDrawerOpen() {
    const el = readerEls();
    return !!(el.toc?.classList.contains('open') || el.set?.classList.contains('open'));
  }

  /* ---------- 包装：渲染与打开 ---------- */
  function afterRender() {
    const el = readerEls();
    if (!el.root) return;
    applyReaderStyle();
    rd.page = 0;
    if (prefs.mode === 'page') {
      requestAnimationFrame(() => paginate());
    } else {
      paginate();
      const r = state.reader;
      if (r && r.kind === 'book' && !rd.keyword) {
        const key = `inkweave.reader.pos.${r.bookId}.${r.index}`;
        let saved = 0;
        try { saved = Number(localStorage.getItem(key)) || 0; } catch (e) { saved = 0; }
        if (saved > 0.01) {
          const sc = el.scroll;
          setTimeout(() => {
            const max = sc.scrollHeight - sc.clientHeight;
            if (max > 0) sc.scrollTop = saved * max;
            paintPage();
          }, 30);
        }
      }
    }
    const markBtn = $('#rdMarkBtn');
    if (markBtn) markBtn.setAttribute('aria-pressed', 'false');
    paintPage();
    renderToc('');
    setTimeout(() => reportProgress(true), 800);
  }

  const baseRenderReader = window.renderReader;
  window.renderReader = function () {
    if (typeof baseRenderReader === 'function') baseRenderReader();
    try { afterRender(); } catch (e) { console.warn('[v124] reader post-render', e); }
  };

  const baseOpenReaderBook = window.openReaderBook;
  window.openReaderBook = async function (bookId, index, keyword) {
    try {
      const res = await api(`/api/books/${encodeURIComponent(bookId)}/chapter?index=${index}`);
      state.reader = {
        kind: 'book', bookId, bookTitle: res.book.title, author: res.book.author || '',
        index: res.index, total: res.total, title: res.title, text: res.text || '',
        keyword: keyword || '',
      };
      rd.keyword = keyword || '';
      if (rd.tocBookId !== bookId) await loadToc(bookId);
      await loadMarks(bookId);
      renderReader();
    } catch (e) {
      toast('打开阅读失败：' + msg(e), true);
    }
  };

  const baseCloseReader = window.closeReader;
  window.closeReader = function () {
    const wasBook = state.reader && state.reader.kind === 'book';
    const bookId = state.reader && state.reader.bookId;
    const r = state.reader;
    if (r && r.kind === 'book') {
      try {
        const key = `inkweave.reader.pos.${r.bookId}.${r.index}`;
        localStorage.setItem(key, String(currentRatio()));
      } catch (e) { /* ignore */ }
      reportProgress(true);
    }
    closeDrawers();
    const el = readerEls();
    if (el.scroll) el.scroll.classList.remove('paged');
    if (typeof baseCloseReader === 'function') baseCloseReader();
    if (wasBook && $('#library') && !$('#library').classList.contains('hidden')) {
      setTimeout(() => { loadLibrary(); }, 300);
    }
    if (bookId) state.qrBooksLoaded = false;
  };

  window.saveReaderPos = function () {
    const r = state.reader;
    if (!r || r.kind !== 'book') return;
    try {
      localStorage.setItem(`inkweave.reader.pos.${r.bookId}.${r.index}`, String(currentRatio()));
    } catch (e) { /* ignore */ }
    reportProgress();
  };

  window.updateReaderProgress = function () { paintPage(); };

  window.setReaderFont = function (delta) {
    state.readerFont = Math.max(16, Math.min(32, state.readerFont + delta));
    try { localStorage.setItem('inkweave.readerFont', String(state.readerFont)); } catch (e) { /* ignore */ }
    applyReaderStyle();
    if (prefs.mode === 'page') setTimeout(paginate, 30);
    paintPage();
  };

  window.toggleReaderPaper = function () {
    const order = THEMES.map((t) => t[0]);
    const at = order.indexOf(prefs.theme);
    prefs.theme = order[(at + 1) % order.length] || 'ye';
    savePrefs();
    applyReaderStyle();
    if (prefs.mode === 'page') setTimeout(paginate, 30);
  };

  /* ---------- 选中文字浮条 ---------- */
  function hideSel() { $('#rdSel')?.classList.add('hidden'); }

  function setupSelection() {
    const body = $('#readerBody');
    if (!body) return;
    const show = () => {
      const sel = window.getSelection();
      const text = sel ? String(sel).trim() : '';
      const box = $('#rdSel');
      if (!box) return;
      /* 单字也要能出浮条：中文一个词常常就是一个字（v1.26.2） */
      if (!text || text.length < 1) { box.classList.add('hidden'); return; }
      const range = sel.getRangeAt(0);
      const rect = range.getBoundingClientRect();
      rd.selText = text.slice(0, 600);
      box.classList.remove('hidden');
      const w = box.offsetWidth || 240;
      const left = Math.min(window.innerWidth - w - 12, Math.max(12, rect.left + rect.width / 2 - w / 2));
      const top = rect.top > 70 ? rect.top - 46 : rect.bottom + 10;
      box.style.left = left + 'px';
      box.style.top = top + 'px';
    };
    body.addEventListener('mouseup', () => setTimeout(show, 10));
    body.addEventListener('touchend', () => setTimeout(show, 60));
    document.addEventListener('selectionchange', () => {
      const sel = window.getSelection();
      if (!sel || !String(sel).trim()) hideSel();
    });
    $('#readerScroll')?.addEventListener('scroll', hideSel, { passive: true });

    $('#rdSel')?.addEventListener('mousedown', (ev) => ev.preventDefault());
    $('#rdSel')?.addEventListener('click', async (ev) => {
      const btn = ev.target.closest('[data-sel]');
      if (!btn) return;
      const act = btn.dataset.sel;
      const text = rd.selText;
      hideSel();
      if (act === 'copy') {
        try { await navigator.clipboard.writeText(text); toast('已复制'); }
        catch (e) { toast('复制失败，请手动选择复制', true); }
        return;
      }
      if (act === 'bookmark') { addBookmark(text); return; }
      if (act === 'note') {
        const r = state.reader;
        const title = r ? `《${r.bookTitle}》· ${r.title}` : '阅读摘录';
        try {
          await api('/api/library/import', {
            method: 'POST',
            body: JSON.stringify({
              projectId: state.projectId,
              items: [{
                title: title.slice(0, 80), content: text, category: '阅读摘录',
                tags: [r ? r.bookTitle : '', r ? r.title : ''].filter(Boolean), source: '沉浸阅读',
              }],
            }),
          });
          if (state.projectId) {
            try {
              const fresh = await api('/api/projects/' + state.projectId);
              if (state.bundle) state.bundle.materials = fresh.materials || [];
            } catch (e) { /* ignore */ }
          }
          toast('已摘录到「我的素材」');
        } catch (e) { toast('摘录失败：' + msg(e), true); }
      }
    });
  }

  /* ---------- 阅读器交互绑定 ---------- */
  function setupReaderUI() {
    $('#rdTocBtn')?.addEventListener('click', () => { if (anyDrawerOpen()) closeDrawers(); else openDrawer('toc'); });
    $('#rdMarkBtn')?.addEventListener('click', () => {
      const sel = window.getSelection();
      const text = sel && String(sel).trim();
      addBookmark(text || '');
    });
    $('#rdSetBtn')?.addEventListener('click', () => { if (anyDrawerOpen()) closeDrawers(); else openDrawer('set'); });
    $$('[data-drawer-close]').forEach((btn) => btn.addEventListener('click', closeDrawers));
    $('#rdPrevPage')?.addEventListener('click', () => stepPage(-1));
    $('#rdNextPage')?.addEventListener('click', () => stepPage(1));
    $('#readerScroll')?.addEventListener('click', (ev) => {
      if (prefs.mode !== 'page') return;
      // 窄屏/触屏由 v126 触屏层统一点区翻页；两层都处理会让一次点按翻两页
      if (window.inkweave126 && window.innerWidth <= 900) return;
      const sel = window.getSelection();
      if (sel && String(sel).trim()) return;
      if (ev.target.closest('a,button,mark')) return;
      const rect = ev.currentTarget.getBoundingClientRect();
      if (ev.clientX - rect.left > rect.width * 0.62) stepPage(1);
      else if (ev.clientX - rect.left < rect.width * 0.38) stepPage(-1);
    });
    let scrollTimer = null;
    $('#readerScroll')?.addEventListener('scroll', () => {
      if (prefs.mode === 'page') return;
      paintPage();
      clearTimeout(scrollTimer);
      scrollTimer = setTimeout(() => { saveReaderPos(); }, 400);
    }, { passive: true });

    $$('[data-rd]').forEach((group) => {
      group.addEventListener('click', (ev) => {
        const btn = ev.target.closest('button');
        if (!btn) return;
        const key = group.dataset.rd;
        const v = btn.dataset.v || btn.dataset.theme;
        if (key === 'font') {
          setReaderFont(Number(v));
        } else if (key === 'line') {
          prefs.line = Number(v); savePrefs(); applyReaderStyle(); if (prefs.mode === 'page') setTimeout(paginate, 30);
        } else if (key === 'spacing') {
          prefs.spacing = v; savePrefs(); applyReaderStyle(); if (prefs.mode === 'page') setTimeout(paginate, 30);
        } else if (key === 'face') {
          prefs.face = v; savePrefs(); applyReaderStyle(); if (prefs.mode === 'page') setTimeout(paginate, 30);
        } else if (key === 'width') {
          prefs.width = Number(v); savePrefs(); applyReaderStyle(); if (prefs.mode === 'page') setTimeout(paginate, 30);
        } else if (key === 'theme') {
          prefs.theme = v; savePrefs(); applyReaderStyle();
        } else if (key === 'mode') {
          // 先按旧模式取阅读进度，再切换：否则滚动→分页会因 rd.pages==1 恒拿到 1，跳到末页
          const ratio = currentRatio();
          prefs.mode = v; savePrefs();
          applyReaderStyle();
          rd.page = 0;
          paginate();
          if (prefs.mode === 'page') {
            requestAnimationFrame(() => {
              recalcPages();
              rd.page = Math.round(ratio * Math.max(0, rd.pages - 1));
              paintPage();
            });
          } else { jumpToRatio(ratio); }
        }
        applyReaderStyle();
      });
    });

    let resizeTimer = null;
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (state.reader && prefs.mode === 'page') {
          const ratio = currentRatio();
          paginate();
          rd.page = Math.round(ratio * (rd.pages - 1));
          paintPage();
        }
      }, 220);
    });
  }

  /* ======================================================================
     二、书库（书架）
     ====================================================================== */

  const lib = { books: [], hits: [], query: '', sort: prefs.libSort || 'recent', loadedAt: 0 };

  function coverGradient(seed) {
    let h = 0;
    for (let i = 0; i < seed.length; i += 1) h = (h * 31 + seed.codePointAt(i)) % 100000;
    const pick = h % 5;
    const palettes = [
      ['#2c3f57', '#16202c'], ['#4a3320', '#241708'], ['#2f4a41', '#152520'],
      ['#3f3358', '#1e1730'], ['#4c2a2a', '#241111'],
    ];
    return palettes[pick];
  }
  function hashHue(seed) {
    let h = 0;
    for (let i = 0; i < seed.length; i += 1) h = (h * 31 + seed.codePointAt(i)) % 360;
    return h;
  }

  function fmtAgo(iso) {
    if (!iso) return '';
    const t = Date.parse(iso);
    if (!t) return '';
    const diff = Date.now() - t;
    if (diff < 60000) return '刚刚';
    if (diff < 3600000) return Math.floor(diff / 60000) + ' 分钟前';
    if (diff < 86400000) return Math.floor(diff / 3600000) + ' 小时前';
    if (diff < 86400000 * 30) return Math.floor(diff / 86400000) + ' 天前';
    return iso.slice(0, 10);
  }

  async function loadLibrary() {
    try {
      const res = await api('/api/books');
      lib.books = res.books || [];
      lib.loadedAt = Date.now();
      if (state.qrBooks) state.qrBooks = lib.books;
      state.qrBooksLoaded = true;
    } catch (e) {
      toast('书库读取失败：' + msg(e), true);
      lib.books = lib.books || [];
    }
    renderLibrary();
  }

  function renderLibrary() {
    const body = $('#libBody');
    if (!body) return;
    const q = lib.query.trim().toLowerCase();
    let books = lib.books.slice();
    if (q) {
      books = books.filter((b) => [b.title, b.author, b.filename]
        .filter(Boolean).join(' ').toLowerCase().includes(q));
    }
    const sort = lib.sort || 'recent';
    books.sort((a, b) => {
      if (sort === 'created') return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
      const pa = a.progress ? Date.parse(a.progress.updatedAt || '') || 0 : 0;
      const pb = b.progress ? Date.parse(b.progress.updatedAt || '') || 0 : 0;
      if (pa !== pb) return pb - pa;
      return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
    });
    $('#libSort').textContent = sort === 'created' ? '最近导入' : '最近阅读';

    const idxNote = lib.index && lib.index.building
      ? ` · 索引中 ${lib.index.done}/${lib.index.total}`
      : (lib.index && lib.index.available ? ' · 全文索引' : '');
    const hitHtml = lib.hits.length ? `
      <div class="lib-section">正文命中 · 共 ${fmt(lib.total || lib.hits.length)} 处${lib.total > lib.hits.length ? `（显示前 ${lib.hits.length} 条）` : ''}${idxNote}</div>
      <div class="lib-grid" style="grid-template-columns:1fr;max-width:900px">
        ${lib.hits.slice(0, 30).map((h, i) => `
          <div class="lib-card" style="padding:10px 12px" data-hit="${i}">
            <div class="lib-meta" style="padding:0">
              <strong>${esc(h.chapterTitle || '')} <span style="color:#6d747b;font-weight:400">·《${esc(h.bookTitle || '')}》第 ${h.chapterIndex + 1} 章</span></strong>
              <small style="white-space:normal;line-height:1.7;display:block;margin-top:5px">${hl(h.context || '', lib.query)}</small>
            </div>
          </div>`).join('')}
      </div>` : '';

    if (!books.length && !lib.hits.length) {
      body.innerHTML = `<div class="lib-empty">
        <strong>书架还空着</strong>
        ${lib.books.length ? '没有匹配的书，换个词试试。' : '导入一本 txt（UTF-8 / GBK / Big5 自动识别），就能像书架一样翻，也能在写作页右边边写边查。'}
        <div style="margin-top:16px"><button class="primary-btn small" data-lib-import>导入第一本书</button></div>
      </div>`;
      $('[data-lib-import]', body)?.addEventListener('click', pickBookFile);
      return;
    }

    body.innerHTML = `
      ${hitHtml}
      <div class="lib-section">书架 · ${books.length} 本 · 共 ${fmt(books.reduce((s, b) => s + (b.words || 0), 0))} 字</div>
      <div class="lib-grid">
        ${books.map((b) => {
          const p = b.progress || null;
          const pct = p ? Math.round((p.percent || 0) * 100) : 0;
          const [c1, c2] = coverGradient(b.title || '书');
          const initial = (b.title || '书').trim().slice(0, 1);
          const coverStyle = b.color ? `background:${esc(b.color)}` : `background:linear-gradient(150deg,${c1},${c2})`;
          return `<div class="lib-card" data-book="${esc(b.id)}">
            <div class="lib-cover" style="${coverStyle}">
              ${b.cover ? `<img class="lib-cover-img" src="${esc(b.cover)}?v=${encodeURIComponent(b.updatedAt || '')}" alt="">` : `<b>${esc(initial)}</b>`}
              <span class="lc-title">${esc(b.title || '未命名')}</span>
              ${p ? `<div class="lib-progress"><i style="width:${Math.max(3, pct)}%"></i></div>` : ''}
            </div>
            <div class="lib-meta">
              <strong>${esc(b.title || '未命名')}</strong>
              <small>${esc(b.author || '佚名')} · ${b.chapters || 0} 章 · ${fmt(b.words)} 字</small>
              ${p ? `<span class="lib-now" title="${p.updatedAt ? '上次阅读：' + fmtAgo(p.updatedAt) : ''}">读到第 ${(p.index || 0) + 1} 章 · ${pct}%</span>` : ''}
              <div class="lib-actions">
                <button class="mini-btn" data-lib-read="${esc(b.id)}">${p ? '继续读' : '开始读'}</button>
                <button class="mini-btn" data-lib-restart="${esc(b.id)}">从头</button>
                <button class="mini-btn" data-lib-append="${esc(b.id)}" title="把下一批章节（例如后 500 章）并入这本书，重复章节自动跳过">续传</button>
                <button class="mini-btn" data-lib-reparse="${esc(b.id)}" title="章节数不对、只有几章时点这里重新识别，也可以自定义分章正则">分章</button>
                <button class="mini-btn" data-lib-info="${esc(b.id)}" title="改书名、作者、封面图或封面底色">改名/信息</button>
                <button class="mini-btn" data-lib-del="${esc(b.id)}">移除</button>
              </div>
            </div>
          </div>`;
        }).join('')}
      </div>`;

    $$('[data-book]', body).forEach((card) => {
      card.addEventListener('click', (ev) => {
        if (ev.target.closest('button')) return;
        const book = lib.books.find((b) => b.id === card.dataset.book);
        if (!book) return;
        openBook(book);
      });
    });
    $$('[data-lib-read]', body).forEach((btn) => btn.addEventListener('click', () => {
      const book = lib.books.find((b) => b.id === btn.dataset.libRead);
      if (book) openBook(book);
    }));
    $$('[data-lib-restart]', body).forEach((btn) => btn.addEventListener('click', () => {
      const book = lib.books.find((b) => b.id === btn.dataset.libRestart);
      if (book) openBook(book, 0, true);
    }));
    $$('[data-lib-append]', body).forEach((btn) => btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const book = lib.books.find((b) => b.id === btn.dataset.libAppend);
      if (book) appendBookFile(book);
    }));
    $$('[data-lib-reparse]', body).forEach((btn) => btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const book = lib.books.find((b) => b.id === btn.dataset.libReparse);
      if (book) reparseBook(book);
    }));
    $$('[data-lib-info]', body).forEach((btn) => btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const book = lib.books.find((b) => b.id === btn.dataset.libInfo);
      if (book) editBookInfo(book);
    }));
    $$('[data-lib-del]', body).forEach((btn) => btn.addEventListener('click', async (ev) => {
      ev.stopPropagation();
      const book = lib.books.find((b) => b.id === btn.dataset.libDel);
      if (!book) return;
      if (!confirm(`把《${book.title}》从书库移除？原始 txt 不会被删除。`)) return;
      try {
        await api('/api/books/' + encodeURIComponent(book.id), { method: 'DELETE' });
        lib.books = lib.books.filter((b) => b.id !== book.id);
        state.qrBooksLoaded = false;
        renderLibrary();
        toast('已移除');
      } catch (e) { toast('移除失败：' + msg(e), true); }
    }));
    $$('[data-hit]', body).forEach((row) => {
      row.addEventListener('click', () => {
        const hit = lib.hits[Number(row.dataset.hit)];
        if (!hit) return;
        closeLibrary();
        openReaderBook(hit.bookId, hit.chapterIndex, lib.query);
      });
    });
  }

  function hl(text, kw) {
    const src = String(text || '');
    const needle = String(kw || '');
    if (!needle) return esc(src);
    const low = src.toLowerCase();
    const target = needle.toLowerCase();
    let out = '';
    let at = 0;
    while (at <= src.length) {
      const i = low.indexOf(target, at);
      if (i < 0) { out += esc(src.slice(at)); break; }
      out += esc(src.slice(at, i)) + '<mark style="background:rgba(216,173,82,.26);color:#f0d79a;border-radius:2px;padding:0 1px">'
        + esc(src.slice(i, i + needle.length)) + '</mark>';
      at = i + needle.length;
    }
    return out;
  }

  function openBook(book, forceIndex, restart) {
    if (!book || !book.id) { toast('没找到这本书，刷新书库再试一次', true); return; }
    if (libraryOpen()) closeLibrary();
    if (cmdk.open) closeCmdk();
    const p = book.progress || null;
    const index = forceIndex != null ? forceIndex : (p ? p.index || 0 : 0);
    openReaderBook(book.id, index, '').then(() => {
      if (!restart && p && p.ratio > 0.01) setTimeout(() => jumpToRatio(p.ratio), 120);
    });
  }

  async function openLibrary() {
    const box = $('#library');
    if (!box) return;
    if (state.focus) toggleFocus(false);
    if (state.reader) closeReader();
    box.classList.remove('hidden');
    document.body.classList.add('library-open');
    await loadLibrary();
    $('#libSearch')?.focus();
  }
  function closeLibrary() {
    $('#library')?.classList.add('hidden');
    document.body.classList.remove('library-open');
    lib.hits = [];
  }
  function libraryOpen() {
    const box = $('#library');
    return box && !box.classList.contains('hidden');
  }

  let libSeq = 0;
  async function libFulltext(q) {
    // 连续输入时旧请求可能后返回，用序号丢弃过期结果，避免命中列表来回跳
    const seq = ++libSeq;
    if (!q) { lib.hits = []; renderLibrary(); return; }
    try {
      const res = await api('/api/books/search?limit=60&q=' + encodeURIComponent(q));
      if (seq !== libSeq || q !== lib.query.trim()) return;
      lib.hits = res.hits || [];
      lib.total = res.total || 0;
      lib.index = res.index || null;
    } catch (e) {
      if (seq !== libSeq) return;
      lib.hits = [];
      lib.total = 0;
    }
    renderLibrary();
  }

  let libTimer = null;
  function setupLibrary() {
    $('#libraryBtn')?.addEventListener('click', () => { if (libraryOpen()) closeLibrary(); else openLibrary(); });
    $('#libClose')?.addEventListener('click', closeLibrary);
    $('#libImportBtn')?.addEventListener('click', pickBookFile);
    $('#libSort')?.addEventListener('click', () => {
      lib.sort = lib.sort === 'created' ? 'recent' : 'created';
      prefs.libSort = lib.sort;
      savePrefs();
      renderLibrary();
    });
    $('#libSearch')?.addEventListener('input', (ev) => {
      lib.query = ev.target.value;
      clearTimeout(libTimer);
      renderLibrary();
      libTimer = setTimeout(() => libFulltext(lib.query.trim()), 420);
    });
    $('#libSearch')?.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') { clearTimeout(libTimer); libFulltext(lib.query.trim()); }
    });
  }

  function pickBookFile() {
    let input = $('#libFile');
    if (!input) {
      input = document.createElement('input');
      input.type = 'file';
      input.accept = '.txt,text/plain';
      input.id = 'libFile';
      input.className = 'hidden';
      document.body.appendChild(input);
      input.addEventListener('change', async () => {
        const file = input.files && input.files[0];
        if (!file) return;
        await importBookFile(file);
        input.value = '';
        state.qrBooksLoaded = false;
        await loadLibrary();
      });
    }
    input.click();
  }

  // 书籍信息编辑：书名、作者、自定义封面图与封面底色
  function editBookInfo(book) {
    const palettes = [
      ['#2c3f57', '#16202c'], ['#4a3320', '#241708'], ['#2f4a41', '#152520'],
      ['#3f3358', '#1e1730'], ['#4c2a2a', '#241111'], ['#203a4c', '#0f1c26'],
    ];
    let color = book.color || '';
    let coverData = null;
    let clearCover = false;
    const [d1, d2] = coverGradient(book.title || '书');
    const initial = (book.title || '书').trim().slice(0, 1);
    showModal({
      title: `书籍信息 ·《${book.title}》`,
      body: `
        <div class="form-grid">
          <div class="field-col"><label class="field-label">书名</label>
            <input id="bkTitle" class="field-input" value="${esc(book.title || '')}" maxlength="120"></div>
          <div class="field-col"><label class="field-label">作者</label>
            <input id="bkAuthor" class="field-input" value="${esc(book.author || '')}" placeholder="佚名" maxlength="60"></div>
        </div>
        <div class="field-label" style="margin:14px 0 8px">封面</div>
        <div style="display:flex;gap:16px;flex-wrap:wrap;align-items:flex-start">
          <div id="bkPreview" class="lib-cover" style="width:104px;height:138px;flex:none;aspect-ratio:auto;background:${color ? esc(color) : `linear-gradient(150deg,${d1},${d2})`}">
            ${book.cover ? `<img class="lib-cover-img" src="${esc(book.cover)}?v=${encodeURIComponent(book.updatedAt || '')}" alt="">` : `<b>${esc(initial)}</b>`}
          </div>
          <div style="flex:1;min-width:220px">
            <input id="bkCoverFile" type="file" accept="image/png,image/jpeg,image/webp" class="field-input">
            <div class="form-hint" style="margin-top:6px">选一张图做封面，会自动缩到宽 240px 再保存；不选就保留字封面。封面只存本机，不上传。</div>
            <button class="ghost-btn small" data-cover-clear style="margin-top:8px">清除自定义封面</button>
            <div class="field-label" style="margin:12px 0 6px">字封面底色</div>
            <div id="bkSwatches" style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
              ${palettes.map((p, i) => `<button class="bk-swatch" data-swatch="${i}" title="选这个底色" style="width:34px;height:34px;border-radius:8px;border:1px solid rgba(255,255,255,.18);background:linear-gradient(150deg,${p[0]},${p[1]});cursor:pointer"></button>`).join('')}
              <button class="ghost-btn small" data-swatch-auto>自动</button>
            </div>
          </div>
        </div>
        <div id="bkMsg" class="form-hint" style="margin-top:10px"></div>`,
      actionsHtml: '<button class="primary-btn" data-save>保存</button>',
      cancelLabel: '取消',
      onMount(root, close) {
        const preview = $('#bkPreview', root);
        const note = $('#bkMsg', root);
        const renderPreview = () => {
          preview.style.background = color || `linear-gradient(150deg,${d1},${d2})`;
          preview.innerHTML = coverData ? `<img class="lib-cover-img" src="${coverData}" alt="">`
            : ((clearCover || !book.cover)
              ? `<b>${esc(($('#bkTitle', root).value || '书').trim().slice(0, 1))}</b>`
              : `<img class="lib-cover-img" src="${esc(book.cover)}?v=${encodeURIComponent(book.updatedAt || '')}" alt="">`);
        };
        $('#bkTitle', root).addEventListener('input', renderPreview);
        $$('[data-swatch]', root).forEach((btn) => btn.addEventListener('click', () => {
          const p = palettes[Number(btn.dataset.swatch)];
          color = `linear-gradient(150deg,${p[0]},${p[1]})`;
          renderPreview();
        }));
        $('[data-swatch-auto]', root)?.addEventListener('click', () => { color = ''; renderPreview(); });
        $('[data-cover-clear]', root)?.addEventListener('click', () => {
          coverData = null;
          clearCover = true;
          renderPreview();
          note.textContent = '已标记清除封面，保存后生效。';
        });
        $('#bkCoverFile', root).addEventListener('change', async (ev) => {
          const file = ev.target.files && ev.target.files[0];
          if (!file) return;
          try {
            coverData = await shrinkImage(file, 240);
            clearCover = false;
            renderPreview();
            note.textContent = `已选择封面（约 ${Math.round(coverData.length / 1024)} KB），保存后生效。`;
          } catch (err) { note.textContent = '封面读取失败：' + msg(err); }
        });
        $('[data-save]', root).addEventListener('click', async () => {
          const payload = {
            title: $('#bkTitle', root).value.trim(),
            author: $('#bkAuthor', root).value.trim(),
            color,
          };
          if (!payload.title) { note.textContent = '书名不能为空'; return; }
          if (coverData) payload.cover = coverData;
          else if (clearCover) payload.cover = '';
          note.textContent = '保存中…';
          try {
            await api('/api/books/' + encodeURIComponent(book.id), { method: 'PATCH', body: JSON.stringify(payload) });
            state.qrBooksLoaded = false;
            close();
            await loadLibrary();
            toast('已保存书籍信息');
          } catch (e) { note.textContent = '保存失败：' + msg(e); }
        });
      },
    });
  }

  // 把图片缩到指定宽度再转 jpeg，避免把几 MB 原图塞进请求
  function shrinkImage(file, width) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('读取文件失败'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('不是有效的图片'));
        img.onload = () => {
          const scale = Math.min(1, width / img.width);
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL('image/jpeg', 0.85));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  // 分批导入同一本书：在书架卡片上直接「续传」下一批章节
  function appendBookFile(book) {
    // 书架上已经有同名副本时，可以直接两本合并，不必再去找原始 txt
    const siblings = lib.books.filter((b) => b.id !== book.id && (b.title || '') === (book.title || ''));
    if (!siblings.length) { pickAppendFile(book); return; }
    showModal({
      title: `续传到《${book.title}》`,
      body: `<div class="form-hint">这本书目前 <b>${book.chapters || 0} 章</b>。可以把书架上同名的另一本并进来（内容合并、重复章节自动跳过、多余副本移除），也可以从电脑选新的 txt 接着传。</div>
        <div style="margin-top:12px">${siblings.map((b) => `
          <button class="ghost-btn" style="display:flex;justify-content:space-between;gap:12px;width:100%;margin-bottom:8px;text-align:left" data-merge="${esc(b.id)}">
            <span>合并书架上的《${esc(b.title)}》</span>
            <span style="opacity:.75;white-space:nowrap">${b.chapters || 0} 章 · ${fmt(b.words || 0)} 字</span>
          </button>`).join('')}</div>`,
      actionsHtml: '<button class="primary-btn" data-pick>从电脑选 txt 续传</button>',
      cancelLabel: '取消',
      onMount(root, close) {
        $$('[data-merge]', root).forEach((btn) => btn.addEventListener('click', async () => {
          btn.disabled = true;
          btn.textContent = '合并中…';
          try {
            const res = await api('/api/books/append', {
              method: 'POST',
              body: JSON.stringify({ bookId: book.id, sourceBookId: btn.dataset.merge }),
            });
            state.qrBooksLoaded = false;
            close();
            await loadLibrary();
            toast(res.message || '已合并');
          } catch (e) {
            btn.disabled = false;
            btn.textContent = '重试合并';
            toast('合并失败：' + msg(e), true);
          }
        }));
        $('[data-pick]', root)?.addEventListener('click', () => { close(); pickAppendFile(book); });
      },
    });
  }

  function pickAppendFile(book) {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.txt,text/plain';
    input.addEventListener('change', async () => {
      const file = input.files && input.files[0];
      input.remove();
      if (!file) return;
      try {
        const buffer = await file.arrayBuffer();
        const decoded = decodeTextFile(buffer, 'auto');
        toast(`正在并入《${book.title}》…`);
        const res = await appendBookPayload(book.id, { text: decoded.text });
        state.qrBooksLoaded = false;
        await loadLibrary();
        toast(res.message || '已合并');
      } catch (e) { toast('续传失败：' + msg(e), true); }
    });
    document.body.appendChild(input);
    input.click();
  }

  // 章节数不对（比如整本书只识别出几章）时重新分章，可自定义正则
  function reparseBook(book) {
    showModal({
      title: `重新识别章节 ·《${book.title}》`,
      body: `<div class="form-hint">当前记录为 <b>${book.chapters || 0} 章</b> · ${fmt(book.words || 0)} 字。</div>
        <div class="form-hint">内置规则已支持「第 N 章 / 第 N 节 /【000】编号 / 序章 / 楔子 / 番外 / 尾声 / Chapter N」。如果这本书的章节标题比较特殊，可以在下面填一条自己的正则，匹配整行标题。</div>
        <input class="text-input" data-pattern style="width:100%;margin-top:10px" placeholder="自定义分章正则（留空用内置规则），例如：^\\s*【\\d+】.*$" />`,
      actionsHtml: '<button class="primary-btn" data-reparse>重新识别</button>',
      cancelLabel: '取消',
      onMount(root, close) {
        $('[data-reparse]', root)?.addEventListener('click', async () => {
          const btn = $('[data-reparse]', root);
          const pattern = ($('[data-pattern]', root)?.value || '').trim();
          btn.disabled = true;
          btn.textContent = '识别中…';
          try {
            const res = await reparseBookPayload(book.id, pattern);
            state.qrBooksLoaded = false;
            close();
            await loadLibrary();
            toast(res.message || '已重新识别');
          } catch (e) {
            btn.disabled = false;
            btn.textContent = '重新识别';
            toast('重新识别失败：' + msg(e), true);
          }
        });
      },
    });
  }

  /* ======================================================================
     三、命令面板
     ====================================================================== */

  const cmdk = { rows: [], index: 0, open: false };

  function cmdEntries(q) {
    const query = q.trim().toLowerCase();
    const out = [];
    const push = (row) => out.push(row);

    const commands = [
      ['沉浸写作', '写作', () => toggleFocus(true), 'quill', '只留正文，Alt+W'],
      ['退出沉浸写作', '写作', () => toggleFocus(false), 'quill', 'Esc'],
      ['书库 / 书架', '阅读', () => openLibrary(), 'book', 'Alt+L'],
      ['素材台（边写边翻）', '写作', () => quickRefOpen(true), 'columns', 'Alt+Q'],
      ['本地检索', '工具', () => openSearch(), 'search', ''],
      ['工具箱', '工具', () => $('#toolsBtn')?.click(), 'tool', 'Alt+T'],
      ['导入旧稿', '工具', () => $('#importBtn')?.click(), 'import', 'UTF-8/GBK 自动识别'],
      ['设置（模型与上下文）', '工具', () => $('#settingsBtn')?.click(), 'gear', ''],
      ['导出全稿', '工具', () => $('#exportBtn')?.click(), 'export', ''],
      ['新建章节', '写作', () => addChapter(), 'plus', ''],
      ['保存当前章', '写作', () => saveChapter(), 'check', 'Ctrl+S'],
      ['切换打字机模式', '写作', () => toggleTypewriter(), 'type', '光标所在行居中'],
      ['写作热力图 / 目标', '写作', () => switchTab('project'), 'flame', '作品面板'],
      ['新建作品', '写作', () => newProject(), 'plus', ''],
      ['刷新书库', '阅读', () => loadLibrary(), 'book', ''],
      ['快捷键一览', '帮助', () => openKeys(), 'cmd', '?'],
    ].map(([label, kind, run, icon, hint]) => ({ label, kind, run, icon, hint, type: 'cmd' }));

    commands.forEach(push);

    (state.bundle?.chapters || []).forEach((c) => push({
      label: c.title || '未命名章节', kind: '章节', type: 'chapter', id: c.id,
      hint: `${fmt(countWords(c.content))} 字`, icon: 'file',
      run: () => { switchTab(state.tab); selectChapter(c.id); },
    }));
    lib.books.forEach((b) => push({
      label: '《' + (b.title || '') + '》', kind: '书籍', type: 'book', icon: 'book',
      hint: `${b.chapters || 0} 章 · ${fmt(b.words)} 字`, run: () => { closeCmdk(); openBook(b); },
    }));
    (state.bundle?.characters || []).forEach((c) => push({
      label: c.name || '未命名人物', kind: '人物', type: 'char', icon: 'user',
      hint: [c.role, c.identity].filter(Boolean).join(' · '),
      run: () => { closeCmdk(); switchTab('characters'); },
    }));
    (state.bundle?.lore || []).forEach((l) => push({
      label: l.title || '未命名词条', kind: '设定', type: 'lore', icon: 'globe',
      hint: (l.keywords || []).join(' / '),
      run: () => { closeCmdk(); switchTab('lore'); },
    }));

    // 搜的是正文里的词，命令/章节/书名都命不中时，直接落到素材台的全文检索
    const raw = q.trim();
    if (raw.length >= 1) {
      push({
        label: `在素材台全文检索「${raw}」`, kind: '全文', type: 'fulltext', icon: 'search',
        hint: '全部导入书籍 · 命中处可插入正文',
        run: () => {
          closeCmdk();
          quickRefOpen(true);
          state.qrTab = 'books';
          state.qrBookId = '';
          state.qrQuery = raw;
          const inp = document.getElementById('qrSearch');
          if (inp) inp.value = raw;
          renderQuickRef();
        },
      });
    }

    if (!query) return out.slice(0, 40);
    return out.filter((row) => (row.label + ' ' + row.kind + ' ' + (row.hint || '')).toLowerCase().includes(query)).slice(0, 40);
  }

  function renderCmdk() {
    const list = $('#cmdkList');
    if (!list) return;
    if (!cmdk.rows.length) {
      list.innerHTML = '<div class="qr-empty">没有匹配项。<br>试试「书库」「沉浸」「第 3 章」或人物名。</div>';
      return;
    }
    list.innerHTML = cmdk.rows.map((row, i) => `
      <div class="cmdk-row ${i === cmdk.index ? 'active' : ''}" data-cmdk-row="${i}">
        <svg class="ico"><use href="#i-${row.icon || 'arrow'}"/></svg>
        <div class="ck-main"><strong>${esc(row.label)}</strong>${row.hint ? `<small>${esc(row.hint)}</small>` : ''}</div>
        <span class="ck-kind">${esc(row.kind)}</span>
      </div>`).join('');
    $$('[data-cmdk-row]', list).forEach((el) => {
      el.addEventListener('mouseenter', () => {
        const i = Number(el.dataset.cmdkRow);
        if (i === cmdk.index) return;
        cmdk.index = i;
        $$('.cmdk-row', list).forEach((r, j) => r.classList.toggle('active', j === i));
      });
      el.addEventListener('click', () => runCmdk(Number(el.dataset.cmdkRow)));
    });
    const active = $('.cmdk-row.active', list);
    if (active) active.scrollIntoView({ block: 'nearest' });
  }

  function runCmdk(i) {
    const row = cmdk.rows[i];
    if (!row) return;
    if (row.type !== 'cmd') closeCmdk();
    try { row.run(); } catch (e) { toast('执行失败：' + msg(e), true); }
    if (row.type === 'cmd') closeCmdk();
  }

  function openCmdk() {
    const box = $('#cmdk');
    if (!box) return;
    if (!lib.books.length) loadLibrary();
    box.classList.remove('hidden');
    cmdk.open = true;
    cmdk.index = 0;
    cmdk.rows = cmdEntries('');
    const input = $('#cmdkInput');
    if (input) { input.value = ''; input.focus(); }
    renderCmdk();
  }
  function closeCmdk() {
    $('#cmdk')?.classList.add('hidden');
    cmdk.open = false;
  }

  function setupCmdk() {
    $('#cmdkBtn')?.addEventListener('click', openCmdk);
    $('#cmdk')?.addEventListener('click', (ev) => {
      if (ev.target.closest('[data-cmdk-close]')) closeCmdk();
    });
    const input = $('#cmdkInput');
    if (!input) return;
    input.addEventListener('input', () => {
      cmdk.rows = cmdEntries(input.value);
      cmdk.index = 0;
      renderCmdk();
    });
    input.addEventListener('keydown', (ev) => {
      if (ev.key === 'ArrowDown') {
        ev.preventDefault();
        cmdk.index = Math.min(cmdk.rows.length - 1, cmdk.index + 1);
        renderCmdk();
      } else if (ev.key === 'ArrowUp') {
        ev.preventDefault();
        cmdk.index = Math.max(0, cmdk.index - 1);
        renderCmdk();
      } else if (ev.key === 'Enter') {
        ev.preventDefault();
        runCmdk(cmdk.index);
      } else if (ev.key === 'Escape') {
        ev.preventDefault();
        closeCmdk();
      }
    });
  }

  /* ======================================================================
     四、写作：打字机 / 热力图 / 目标环
     ====================================================================== */

  let mirror = null;
  function caretLineTop(textarea) {
    if (!mirror) {
      mirror = document.createElement('div');
      mirror.setAttribute('aria-hidden', 'true');
      mirror.style.cssText = 'position:absolute;top:-99999px;left:-99999px;visibility:hidden;white-space:pre-wrap;word-break:break-word;overflow-wrap:break-word';
      document.body.appendChild(mirror);
    }
    const cs = getComputedStyle(textarea);
    mirror.style.width = textarea.clientWidth + 'px';
    mirror.style.font = cs.font;
    mirror.style.fontSize = cs.fontSize;
    mirror.style.fontFamily = cs.fontFamily;
    mirror.style.lineHeight = cs.lineHeight;
    mirror.style.letterSpacing = cs.letterSpacing;
    mirror.style.padding = '0';
    mirror.style.boxSizing = 'content-box';
    const caret = textarea.selectionStart || 0;
    mirror.textContent = textarea.value.slice(0, caret);
    const marker = document.createElement('span');
    marker.textContent = '\u200b';
    mirror.appendChild(marker);
    return marker.offsetTop;
  }

  function alignCaret() {
    const ed = $('#editor');
    if (!ed || !prefs.typewriter) return;
    if (document.activeElement !== ed) return;
    try {
      const top = caretLineTop(ed);
      const lineH = parseFloat(getComputedStyle(ed).lineHeight) || 30;
      const padTop = parseFloat(getComputedStyle(ed).paddingTop) || 0;
      const target = padTop + top - ed.clientHeight / 2 + lineH / 2;
      ed.scrollTop = Math.max(0, target);
    } catch (e) { /* ignore */ }
  }

  function applyTypewriter() {
    document.body.classList.toggle('typewriter', !!prefs.typewriter);
    const btn = $('#typewriterBtn');
    if (btn) {
      btn.classList.toggle('on', !!prefs.typewriter);
      btn.setAttribute('aria-pressed', prefs.typewriter ? 'true' : 'false');
      btn.title = prefs.typewriter ? '打字机模式：开（光标所在行居中）' : '打字机模式：关';
    }
    if (prefs.typewriter) setTimeout(alignCaret, 30);
  }

  function toggleTypewriter() {
    prefs.typewriter = !prefs.typewriter;
    savePrefs();
    applyTypewriter();
    toast(prefs.typewriter ? '打字机模式已开：当前行始终居中' : '打字机模式已关');
  }

  function setupTypewriter() {
    const bar = $('.editor-toolbar');
    if (bar && !$('#typewriterBtn')) {
      const btn = document.createElement('button');
      btn.id = 'typewriterBtn';
      btn.className = 'mini-btn';
      btn.innerHTML = '⌶ 打字机';
      btn.title = '打字机模式：光标所在行居中';
      const anchor = $('#wordCount');
      if (anchor && anchor.parentNode === bar) bar.insertBefore(btn, anchor);
      else bar.appendChild(btn);
      btn.addEventListener('click', toggleTypewriter);
    }
    const zen = $('#zenBar');
    if (zen && !$('#zenTypeBtn')) {
      const btn = document.createElement('button');
      btn.id = 'zenTypeBtn';
      btn.className = 'mini-btn';
      btn.textContent = '居中';
      btn.title = '打字机模式';
      const exit = $('#zenExit');
      if (exit && exit.parentNode === zen) zen.insertBefore(btn, exit);
      else zen.appendChild(btn);
      btn.addEventListener('click', toggleTypewriter);
    }
    const ed = $('#editor');
    if (ed) {
      ['keyup', 'click', 'input'].forEach((evt) => ed.addEventListener(evt, () => {
        if (!prefs.typewriter) return;
        requestAnimationFrame(alignCaret);
      }));
      ed.addEventListener('scroll', () => { if (prefs.typewriter) {/* keep user scroll */} }, { passive: true });
    }
    const zenBtn = $('#zenTypeBtn');
    if (zenBtn) zenBtn.classList.toggle('on', !!prefs.typewriter);
    applyTypewriter();
  }

  /* 今日目标环 */
  function goalRingHtml() {
    const project = state.bundle?.project;
    if (!project) return '';
    const goal = Number(project.dailyGoal) || 0;
    if (!goal) return '';
    const today = todayWritten();
    const pct = Math.min(1, today / goal);
    const r = 20;
    const c = 2 * Math.PI * r;
    const done = pct >= 1;
    return `<div class="goal-card">
      <svg viewBox="0 0 48 48" aria-hidden="true">
        <circle class="gc-track" cx="24" cy="24" r="${r}" stroke-width="4" fill="none"/>
        <circle class="gc-bar" cx="24" cy="24" r="${r}" stroke-width="4" fill="none"
          stroke-linecap="round" stroke-dasharray="${c.toFixed(2)}"
          stroke-dashoffset="${(c * (1 - pct)).toFixed(2)}"/>
      </svg>
      <div class="gc-txt">
        <strong>${done ? '今日目标达成' : '今日还差 ' + fmt(Math.max(0, goal - today)) + ' 字'}</strong>
        <span>${fmt(today)} / ${fmt(goal)} 字${done ? ' · 收工也别忘了保存' : ''}</span>
      </div>
      <span class="gc-num">${Math.round(pct * 100)}%</span>
    </div>`;
  }

  const baseRenderLeftStats = window.renderLeftStats;
  window.renderLeftStats = function () {
    if (typeof baseRenderLeftStats === 'function') baseRenderLeftStats();
    const el = $('#leftStats');
    if (!el || !state.bundle) return;
    const ring = goalRingHtml();
    if (ring) el.insertAdjacentHTML('afterbegin', ring);
  };

  /* 写作热力图 */
  function heatmapHtml() {
    const history = state.bundle?.project?.history || [];
    if (!history.length) return '';
    // 只有一条快照时算不出「今天写了多少」，先给一句提示，别让面板空着
    if (history.length < 2) {
      return `<div class="heatmap hm-idle">
        <div class="heatmap-head"><strong>写作热力图</strong><span>已记录 ${history.length} 天</span></div>
        <div class="hm-hint">再写两天，这里就会亮起每天的产出格子。</div>
      </div>`;
    }
    const map = {};
    history.forEach((h, i) => {
      const prev = i === 0 ? 0 : Number(history[i - 1].words || 0);
      const delta = Math.max(0, Number(h.words || 0) - prev);
      if (h.date) map[h.date] = delta;
    });
    const days = 182; // 26 周，够看出节奏，也不会太宽
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    // 对齐到本周周日
    const start = new Date(today);
    start.setDate(start.getDate() - (days - 1) - start.getDay());
    const weeks = [];
    const cursor = new Date(start);
    let max = 1;
    Object.values(map).forEach((v) => { if (v > max) max = v; });
    let total = 0;
    let streak = 0;
    let runStreak = true;
    while (cursor <= today) {
      const week = [];
      for (let d = 0; d < 7; d += 1) {
        const key = dateKey(cursor);
        const value = map[key] || 0;
        if (cursor <= today) {
          total += value;
          if (runStreak && value > 0) streak += 1;
          else if (cursor.getTime() !== today.getTime()) runStreak = false;
        }
        const lv = value <= 0 ? 0 : value >= max * 0.66 ? 4 : value >= max * 0.33 ? 3 : value >= max * 0.12 ? 2 : 1;
        week.push(`<div class="hm-cell ${lv ? 'l' + lv : ''}" title="${key}${value ? ' · +' + fmt(value) + ' 字' : ' · 没写'}"></div>`);
        cursor.setDate(cursor.getDate() + 1);
      }
      weeks.push(`<div class="hm-week">${week.join('')}</div>`);
    }
    return `<div class="heatmap">
      <div class="heatmap-head"><strong>写作热力图</strong><span>近 26 周 ${fmt(total)} 字 · 连续 ${streak} 天</span></div>
      <div class="hm-grid">${weeks.join('')}</div>
      <div class="hm-legend">少 <i></i><i class="l1"></i><i class="l2"></i><i class="l3"></i><i class="l4"></i> 多</div>
    </div>`;
  }

  const baseRenderWritingStats = window.renderWritingStats;
  window.renderWritingStats = function () {
    if (typeof baseRenderWritingStats === 'function') baseRenderWritingStats();
    const el = $('#writingStats');
    if (!el) return;
    const html = heatmapHtml();
    if (html) el.insertAdjacentHTML('afterbegin', html);
  };

  /* ======================================================================
     五、快捷键
     ====================================================================== */

  function openKeys() {
    const rows = [
      ['全局', [
        ['命令面板', 'Ctrl K'],
        ['书库 / 书架', 'Alt L'],
        ['素材台对开', 'Alt Q'],
        ['沉浸写作', 'Alt W'],
        ['工具箱', 'Alt T'],
        ['本地检索', 'Alt F'],
        ['灵感收件箱', 'Ctrl Alt I'],
        ['朗读本章', 'Alt S'],
        ['保存', 'Ctrl S'],
        ['关闭浮层', 'Esc'],
      ]],
      ['阅读', [
        ['上一章 / 下一章', '← → / [ ]'],
        ['翻页', '空格 / PageDown'],
        ['目录', 'M'],
        ['加书签', 'B'],
        ['切换纸色', 'T'],
        ['退出阅读', 'Esc'],
      ]],
      ['写作', [
        ['让墨织续写', 'Ctrl ↵'],
        ['打字机模式', 'Ctrl Shift T'],
        ['下一章', 'Alt ↓'],
        ['上一章', 'Alt ↑'],
      ]],
    ];
    const body = `<div class="keys-grid">${rows.map(([title, list]) => `
      <div class="keys-title">${title}</div>
      ${list.map(([label, key]) => `<div class="keys-row"><span>${label}</span><kbd>${key}</kbd></div>`).join('')}
    `).join('')}</div>`;
    showModal({ title: '快捷键', body, actionsHtml: '', cancelLabel: '知道了' });
  }

  function setupKeys() {
    document.addEventListener('keydown', (ev) => {
      const tag = (ev.target && ev.target.tagName) || '';
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(tag) || (ev.target && ev.target.isContentEditable);
      const meta = ev.ctrlKey || ev.metaKey;
      const modalOpen = !!document.querySelector('.modal-backdrop');

      if (modalOpen && ev.key !== 'Escape') return;
      if (cmdk.open && ev.key === 'Escape') { ev.preventDefault(); closeCmdk(); return; }

      if (meta && !ev.shiftKey && (ev.key === 'k' || ev.key === 'K' || ev.key === 'p' || ev.key === 'P')) {
        ev.preventDefault();
        if (cmdk.open) closeCmdk(); else openCmdk();
        return;
      }
      if (meta && ev.shiftKey && (ev.key === 't' || ev.key === 'T')) {
        ev.preventDefault();
        toggleTypewriter();
        return;
      }
      if (ev.altKey && !meta && (ev.key === 'l' || ev.key === 'L')) {
        ev.preventDefault();
        if (libraryOpen()) closeLibrary(); else openLibrary();
        return;
      }
      if (!typing && !meta && !ev.altKey && !state.reader && !libraryOpen() && ev.key === '?') {
        ev.preventDefault();
        openKeys();
        return;
      }

      // 阅读器内
      if (!state.reader) return;
      if (ev.key === 'Escape' && anyDrawerOpen()) {
        ev.preventDefault();
        ev.stopPropagation();
        closeDrawers();
        return;
      }
      if (typing) return;
      if (meta || ev.altKey) return;
      const k = ev.key;
      if (k === 'ArrowRight' || k === ']' || k === 'PageDown' || k === ' ') {
        ev.preventDefault();
        ev.stopPropagation();
        if (k === ']') readerGo(1);
        else stepPage(1);
      } else if (k === 'ArrowLeft' || k === '[' || k === 'PageUp') {
        ev.preventDefault();
        ev.stopPropagation();
        if (k === '[') readerGo(-1);
        else stepPage(-1);
      } else if (k === 'm' || k === 'M') {
        ev.preventDefault();
        ev.stopPropagation();
        if (anyDrawerOpen()) closeDrawers(); else openDrawer('toc');
      } else if (k === 'b' || k === 'B') {
        ev.preventDefault();
        ev.stopPropagation();
        const sel = window.getSelection();
        addBookmark(sel && String(sel).trim() ? String(sel).trim() : '');
      } else if (k === 't' || k === 'T') {
        ev.preventDefault();
        ev.stopPropagation();
        toggleReaderPaper();
      }
    }, true);
  }

  /* ======================================================================
     六、返回键 / 启动
     ====================================================================== */

  const baseBack = window.handleBack;
  window.handleBack = function () {
    if (cmdk.open) { closeCmdk(); return true; }
    if (libraryOpen()) { closeLibrary(); return true; }
    if (state.reader && anyDrawerOpen()) { closeDrawers(); return true; }
    return typeof baseBack === 'function' ? baseBack() : false;
  };
  window.inkweaveBack = window.handleBack;

  function start() {
    setupLibrary();
    setupCmdk();
    setupReaderUI();
    setupSelection();
    setupTypewriter();
    setupKeys();
    const baseRenderAll = window.renderAll;
    window.renderAll = function () {
      if (typeof baseRenderAll === 'function') baseRenderAll();
      try {
        applyTypewriter();
        if (state.bundle) {
          const project = state.bundle.project;
          if (project && project.dailyGoal && typeof renderLeftStats === 'function') {
            // renderLeftStats 已包装，这里只在需要时补一次
          }
        }
      } catch (e) { /* ignore */ }
    };
    // 首次进入：把既有按钮的 title 补上快捷键提示
    const qb = $('#quickRefBtn');
    if (qb) qb.title = '素材台：写作页与素材页等大对开（Alt+Q）';
    if (state.reader) applyReaderStyle();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(start, 60));
  } else {
    setTimeout(start, 60);
  }
  window.addEventListener('load', () => {
    applyTypewriter();
  });

  // 暴露给控制台排查
  window.inkweave124 = {
    prefs, savePrefs, openLibrary, closeLibrary, openCmdk, openKeys,
    openBook, loadLibrary, paginate, rd,
  };

  /* 截图/验收用的直达入口：?ui=library | reader&book=<id>&idx=<n> | cmdk | keys
     只在带参数时生效，平时不会触发 */
  (function autoUi() {
    const qs = new URLSearchParams(location.search);
    const ui = qs.get('ui');
    if (!ui) return;
    if (qs.get('mode') === 'page' || qs.get('mode') === 'scroll') prefs.mode = qs.get('mode');
    if (qs.get('theme')) prefs.theme = qs.get('theme');
    setTimeout(() => {
      try {
        if (ui === 'library') openLibrary();
        else if (ui === 'cmdk') openCmdk();
        else if (ui === 'keys') openKeys();
        else if (ui === 'zen') toggleFocus(true);
        else if (ui === 'tab') switchTab(qs.get('t') || 'project');
        else if (ui === 'desk') quickRefOpen(true);
        else if (ui === 'reader') {
          const id = qs.get('book');
          if (id) openReaderBook(id, Number(qs.get('idx') || 0), qs.get('q') || '');
        } else if (ui === 'set') {
          const id = qs.get('book');
          if (id) {
            openReaderBook(id, Number(qs.get('idx') || 0), '').then(() => {
              openDrawer(qs.get('drawer') === 'toc' ? 'toc' : 'set');
            });
          }
        }
      } catch (e) { console.warn('[v124] autoUi', e); }
    }, 3400);
  })();
})();