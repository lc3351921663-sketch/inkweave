/* 墨织 1.29 阅读体验增强（配合 v124 阅读器，不重复其分页实现）
 * 1) 长章滚动虚拟化：段落数很多的章节按块懒渲染，屏外的块回收成等高空占位；
 *    高度来自真实测量而不是估算，所以滚动条长度与 v124 的比例进度都不受影响。
 * 2) 分页页码记忆：v124 的分页默认回第 1 页，这里记住每章读到第几页并恢复。
 * 说明：点按左右翻页、键盘翻页、排版抽屉都是 v124 原生能力，本模块不再重复绑定，
 *       避免一次点按触发多次翻页。
 */
(function () {
  'use strict';
  const PREF_KEY = 'inkweave.prefs.v124';
  const PAGE_KEY = 'inkweave.reader.page.';
  let vio = null;
  let enhanceTimer = null;
  let rememberTimer = null;

  function readPrefs() {
    try { return JSON.parse(localStorage.getItem(PREF_KEY) || '{}') || {}; } catch (e) { return {}; }
  }
  function pageKey(r) { return `${PAGE_KEY}${r.bookId}.${r.index}`; }

  /* ---------------- 长章滚动虚拟化 ---------------- */
  function fill(el) {
    if (!el._nodes || el._filled) return;
    el._nodes.forEach((n) => el.appendChild(n));
    el._filled = true;
    el.style.minHeight = '';
  }

  function drain(el) {
    if (!el._nodes || el._filled === false) return;
    const h = el.offsetHeight;
    if (!h) return; // 尚未布局时不回收，避免占位高度丢失
    el._nodes = Array.from(el.children);
    el._nodes.forEach((n) => n.remove());
    el.style.minHeight = h + 'px'; // 等高空占位，滚动高度与进度比例不变
    el._filled = false;
  }

  function farAway(el, sc) {
    const root = sc.getBoundingClientRect();
    const rect = el.getBoundingClientRect();
    return Math.max(root.top - rect.bottom, rect.top - root.bottom) > 1200;
  }

  function cleanupVirtual() {
    if (vio) { vio.disconnect(); vio = null; }
    document.querySelectorAll('#readerBody .rv-block').forEach((el) => {
      if (el._nodes) el._nodes.forEach((n) => el.appendChild(n));
      el._filled = true;
    });
  }

  function virtualize() {
    cleanupVirtual();
    const body = document.getElementById('readerBody');
    const sc = document.getElementById('readerScroll');
    if (!body || !sc) return;
    const parts = Array.from(body.children).filter((el) => !el.classList.contains('rv-block'));
    if (parts.length < 150) return; // 普通章节保持原样，只有长章才虚拟化
    const blocks = [];
    for (let i = 0; i < parts.length; i += 50) {
      const nodes = parts.slice(i, i + 50);
      const div = document.createElement('div');
      div.className = 'rv-block';
      body.insertBefore(div, nodes[0]);
      nodes.forEach((n) => div.appendChild(n));
      div._nodes = nodes;
      div._filled = true;
      blocks.push(div);
    }
    vio = new IntersectionObserver((entries) => {
      entries.forEach((en) => {
        if (en.isIntersecting) fill(en.target);
        else if (farAway(en.target, sc)) drain(en.target);
      });
    }, { root: sc, rootMargin: '900px 0px' });
    blocks.forEach((b) => vio.observe(b));
    blocks.forEach((b) => { if (farAway(b, sc)) drain(b); });
  }

  /* ---------------- 分页页码记忆 ---------------- */
  function rememberPage() {
    const r = state.reader;
    if (!r || r.kind !== 'book' || readPrefs().mode !== 'page') return;
    const no = document.getElementById('rdPageNo');
    if (!no) return;
    const m = /(\d+)\s*\/\s*(\d+)/.exec(no.textContent || '');
    if (!m) return;
    try {
      localStorage.setItem(pageKey(r), JSON.stringify({ page: Number(m[1]), pages: Number(m[2]) }));
    } catch (e) { /* ignore */ }
  }

  function scheduleRemember() {
    clearTimeout(rememberTimer);
    rememberTimer = setTimeout(rememberPage, 400);
  }

  function restorePage(r) {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(pageKey(r)) || 'null'); } catch (e) { saved = null; }
    if (!saved || !saved.page || saved.page <= 1) { scheduleRemember(); return; }
    setTimeout(() => {
      if (!state.reader || state.reader.bookId !== r.bookId || state.reader.index !== r.index) return;
      const no = document.getElementById('rdPageNo');
      const next = document.getElementById('rdNextPage');
      if (!no || !next) return;
      const m = /(\d+)\s*\/\s*(\d+)/.exec(no.textContent || '');
      if (!m) return;
      const current = Number(m[1]);
      const total = Number(m[2]);
      // 布局变化会让页数改变：页数不同就按相对位置换算，而不是死记旧页码
      let target = saved.page;
      if (saved.pages && saved.pages !== total) {
        target = Math.max(1, Math.round((saved.page / saved.pages) * total));
      }
      target = Math.min(target, total);
      // 通过 v124 自己的翻页按钮前进，页码、进度条、进度上报都走原逻辑
      for (let i = current; i < target && i < 400; i += 1) next.click();
      scheduleRemember();
    }, 700);
  }

  function enhance() {
    const r = state.reader;
    if (!r || r.kind !== 'book') return;
    if (r.keyword) return; // 搜索跳转不虚拟化，保证命中段落立即可见
    if (readPrefs().mode === 'page') restorePage(r);
    else virtualize();
  }

  const baseRender = window.renderReader;
  window.renderReader = function () {
    cleanupVirtual();
    if (typeof baseRender === 'function') baseRender();
    clearTimeout(enhanceTimer);
    enhanceTimer = setTimeout(enhance, 90);
  };

  /* ---------------- 事件：翻页后记下页码 ---------------- */
  function bind() {
    ['rdNextPage', 'rdPrevPage', 'readerNext', 'readerPrev'].forEach((id) => {
      document.getElementById(id)?.addEventListener('click', scheduleRemember);
    });
    // v124 的阅读区点按翻页也走这里，只记录、不翻页
    document.getElementById('readerScroll')?.addEventListener('click', scheduleRemember);
    document.addEventListener('keydown', (e) => {
      if (!state.reader) return;
      if (['ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', ' '].includes(e.key)) scheduleRemember();
    }, true);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();
})();
