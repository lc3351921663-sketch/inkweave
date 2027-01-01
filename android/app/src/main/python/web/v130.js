/* 墨织 InkWeave v1.30
   ① 改名入口：作品设置、章节 ✎、书库目录 ✎
   ② 一键整理排版（段首空两格 / 空行归一 / 去首尾空白，标题行不缩进）
   ③ 素材台「读书」：边写边读，记住每本读到哪里
   ④ 界面主题：夜色 / 墨蓝 / 夜森林 / 宣纸 / 护眼绿 / 护眼黄 / 月白
   ⑤ 写作指南（见 guide-v130.js）
   依赖 app.js 暴露的经典脚本全局：state / api / esc / fmt / toast / showModal / renderLeft / renderProjectSelect */
(function () {
  'use strict';

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const msg = (e) => (e && e.message) || String(e);
  const store = {
    get(key, fallback) {
      try {
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : fallback;
      } catch (e) { return fallback; }
    },
    set(key, value) {
      try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* ignore */ }
    },
  };

  /* ==================== ① 改名 ==================== */

  function openProjectSettings() {
    const p = state.bundle?.project;
    if (!p) return toast('先打开一个作品', true);
    const body = `<div class="v130-form">
      <label>作品名<input id="psTitle" maxlength="120" value="${esc(p.title || '')}"></label>
      <label>类型<input id="psGenre" maxlength="40" placeholder="如：都市异能 / 高武 / 网游" value="${esc(p.genre || '')}"></label>
      <label>一句话简介<input id="psLogline" maxlength="200" placeholder="主角是谁、要做什么、最怕什么" value="${esc(p.logline || '')}"></label>
      <div class="v130-row">
        <label>目标字数<input id="psTarget" type="number" min="0" step="1000" value="${Number(p.targetWords) || 0}"></label>
        <label>每日目标（字）<input id="psDaily" type="number" min="0" step="100" value="${Number(p.dailyGoal) || 0}"></label>
      </div>
      <p class="v130-hint">改名后会同步到左上角的作品切换器、导出文件名和备份。</p>
    </div>`;
    showModal({
      title: '作品设置',
      body,
      onMount(root, close) {
        const input = $('#psTitle', root);
        input.focus();
        input.select();
        $('[data-submit]', root).addEventListener('click', async (ev) => {
          const btn = ev.currentTarget;
          const title = input.value.trim();
          if (!title) return toast('作品名不能为空', true);
          btn.disabled = true;
          try {
            await api('/api/projects/' + encodeURIComponent(p.id), {
              method: 'PATCH',
              body: JSON.stringify({
                title,
                genre: $('#psGenre', root).value.trim(),
                logline: $('#psLogline', root).value.trim(),
                targetWords: Math.max(0, Number($('#psTarget', root).value) || 0),
                dailyGoal: Math.max(0, Number($('#psDaily', root).value) || 0),
              }),
            });
            p.title = title;
            p.genre = $('#psGenre', root).value.trim();
            p.logline = $('#psLogline', root).value.trim();
            p.targetWords = Math.max(0, Number($('#psTarget', root).value) || 0);
            p.dailyGoal = Math.max(0, Number($('#psDaily', root).value) || 0);
            const listed = (state.projects || []).find((x) => x.id === p.id);
            if (listed) listed.title = title;
            if (typeof renderProjectSelect === 'function') renderProjectSelect();
            if (typeof renderLeftStats === 'function') renderLeftStats();
            toast('已保存作品信息');
            close();
          } catch (e) {
            btn.disabled = false;
            toast('保存失败：' + msg(e), true);
          }
        });
      },
    });
  }

  async function renameChapterInline(id) {
    const ch = (state.bundle?.chapters || []).find((c) => c.id === id);
    if (!ch) return;
    const isCurrent = state.currentChapterId === id;
    showModal({
      title: '改章节名',
      body: `<div class="v130-form"><label>章节名<input id="rcTitle" maxlength="120" value="${esc(ch.title || '')}"></label>
        <p class="v130-hint">只改标题，正文不动。也可以直接点编辑区顶部的标题框修改。</p></div>`,
      onMount(root, close) {
        const input = $('#rcTitle', root);
        input.focus();
        input.select();
        const submit = async (ev) => {
          const title = input.value.trim();
          if (!title) return toast('章节名不能为空', true);
          if (ev?.currentTarget) ev.currentTarget.disabled = true;
          try {
            // 标题框里可能还有未保存的改动：先把编辑器里的标题同步过来，避免被旧标题覆盖
            const res = await fetch('/api/items/chapters/' + encodeURIComponent(id), {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ title, baseRev: Number(ch.rev || 0) }),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
              if (res.status === 409 && isCurrent && typeof saveChapter === 'function') {
                toast('这一章有未保存的修改，已先保存正文再改名');
                state.dirty = true;
                await saveChapter();
                const again = await fetch('/api/items/chapters/' + encodeURIComponent(id), {
                  method: 'PATCH',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ title, baseRev: Number(ch.rev || 0) }),
                });
                const data2 = await again.json().catch(() => ({}));
                if (!again.ok) throw new Error(data2.error || '改名失败');
                Object.assign(ch, data2.item || {});
              } else {
                throw new Error(data.error || '改名失败');
              }
            } else {
              Object.assign(ch, data.item || {});
            }
            if (isCurrent && els.chapterTitle && !els.chapterTitle.matches(':focus')) els.chapterTitle.value = title;
            if (typeof renderLeft === 'function') renderLeft();
            if (typeof refreshChapterListItem === 'function') refreshChapterListItem(ch);
            toast('已改章节名');
            close();
          } catch (e) {
            toast('改名失败：' + msg(e), true);
          }
        };
        $('[data-submit]', root).addEventListener('click', submit);
        input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(e); } });
      },
    });
  }

  // 阅读器目录：每行右侧加一个 ✎，改名只记录覆盖项，不碰原书正文
  function decorateReaderToc() {
    const body = document.getElementById('rdTocBody');
    if (!body || !window.inkweave124) return;
    $$('.rd-ch', body).forEach((row) => {
      if ($('.rd-ch-rename', row)) return;
      const btn = document.createElement('button');
      btn.className = 'mini-btn rd-ch-rename';
      btn.title = '改章节名';
      btn.textContent = '✎';
      btn.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        const rd = window.inkweave124.rd;
        const bookId = rd?.bookId || state.reader?.bookId;
        const idx = Number(row.dataset.rdCh);
        const item = (rd?.toc || []).find((c) => Number(c.index) === idx) || (rd?.toc || [])[idx];
        showModal({
          title: '改章节名',
          body: `<div class="v130-form"><label>章节名<input id="rbTitle" maxlength="120" value="${esc(item?.title || '')}"></label>
            <p class="v130-hint">只改目录里显示的名字，原书正文不变；改名会同步到检索和素材台。</p></div>`,
          onMount(root, close) {
            const input = $('#rbTitle', root);
            input.focus();
            input.select();
            $('[data-submit]', root).addEventListener('click', async (e) => {
              const title = input.value.trim();
              if (!title) return toast('章节名不能为空', true);
              e.currentTarget.disabled = true;
              try {
                await api(`/api/books/${encodeURIComponent(bookId)}/chapters/${idx}`, { method: 'PATCH', body: JSON.stringify({ title }) });
                if (item) item.title = title;
                const span = $('span', row);
                if (span) span.textContent = title;
                if (state.reader && state.reader.kind === 'book' && state.reader.index === idx) state.reader.title = title;
                state.qrBooksLoaded = false;
                toast('已改章节名');
                close();
              } catch (err) {
                e.currentTarget.disabled = false;
                toast('改名失败：' + msg(err), true);
              }
            });
          },
        });
      });
      row.appendChild(btn);
    });
  }

  /* ==================== ② 一键整理排版 ==================== */

  const HEADING_RE = /^(\s*)(第[零一二三四五六七八九十百千两\d]+[章节回卷集部篇话][^\n]{0,30}|Chapter\s+\d+[^\n]{0,40}|卷[零一二三四五六七八九十百千两\d]+[^\n]{0,20}|(序章|序言|楔子|引子|尾声|终章|后记|番外[一二三四五六七八九十\d]*|正文)[^\n]{0,8})\s*$/i;
  const isBlank = (s) => !/[^\s\u3000]/.test(s);
  const stripLine = (s) => s.replace(/^[\s\u3000]+/, '').replace(/[\s\u3000]+$/, '');

  function formatManuscript(text, opts) {
    const o = Object.assign({ indent: 'two', blank: 'one', trim: true, headingNoIndent: true }, opts || {});
    const src = String(text || '').replace(/\r\n?/g, '\n');
    const rawLines = src.split('\n');
    const stats = { paragraphs: 0, indented: 0, removedBlank: 0, trimmed: 0, headings: 0 };
    const lines = rawLines.map((line) => {
      if (isBlank(line)) return '';
      const t = o.trim ? stripLine(line) : line;
      if (t !== line) stats.trimmed += 1;
      return t;
    });
    // 切成「段落块 / 空行块」
    const blocks = [];
    let buf = [];
    let blankRun = 0;
    const flushText = () => {
      if (buf.length) { blocks.push({ type: 'text', lines: buf }); buf = []; }
    };
    const flushBlank = () => {
      if (blankRun) { blocks.push({ type: 'blank', count: blankRun }); blankRun = 0; }
    };
    lines.forEach((line) => {
      if (line === '') { flushText(); blankRun += 1; return; }
      flushBlank();
      // 标题行自成一段：即使下一行正文没空行，也不会被并进标题
      if (o.headingNoIndent && HEADING_RE.test(line)) {
        flushText();
        blocks.push({ type: 'text', lines: [line], heading: true });
        return;
      }
      buf.push(line);
    });
    flushText();
    flushBlank();
    // 去掉开头和结尾的空行块
    while (blocks.length && blocks[0].type === 'blank') { stats.removedBlank += blocks.shift().count; }
    while (blocks.length && blocks[blocks.length - 1].type === 'blank') { stats.removedBlank += blocks.pop().count; }

    const out = [];
    blocks.forEach((b, i) => {
      if (b.type === 'blank') {
        if (o.blank === 'none') { stats.removedBlank += b.count; return; }
        const n = o.blank === 'one' ? 1 : b.count;
        if (o.blank === 'one' && b.count > 1) stats.removedBlank += b.count - 1;
        out.push(...new Array(n).fill(''));
        return;
      }
      stats.paragraphs += 1;
      const single = b.lines.length === 1 ? b.lines[0] : '';
      const isHeading = o.headingNoIndent && (b.heading || (single && HEADING_RE.test(single)));
      if (isHeading) stats.headings += 1;
      if (o.indent === 'two' && !isHeading) {
        b.lines[0] = '\u3000\u3000' + b.lines[0].replace(/^[\u3000\s]+/, '');
        stats.indented += 1;
      }
      out.push(...b.lines);
    });
    return { text: out.join('\n'), stats };
  }

  function previewHtml(text, limit) {
    const paras = String(text || '').split(/\n{2,}/).slice(0, limit || 6);
    return paras.map((p) => {
      const lines = p.split('\n').map((l) => {
        const m = l.match(/^(\u3000+)(.*)$/);
        if (m) return `<span class="v130-indent">${esc(m[1])}</span>${esc(m[2])}`;
        return esc(l);
      }).join('<br>');
      return `<div class="v130-para">${lines || '&nbsp;'}</div>`;
    }).join('');
  }

  function openFormatDialog() {
    const ed = els.editor;
    if (!ed || !state.bundle) return;
    const selStart = ed.selectionStart;
    const selEnd = ed.selectionEnd;
    const hasSelection = selEnd > selStart && /\S/.test(ed.value.slice(selStart, selEnd));
    const snapshot = ed.value;
    const start = hasSelection ? snapshot.lastIndexOf('\n', selStart - 1) + 1 : 0;
    const end = hasSelection ? (snapshot.indexOf('\n', selEnd) < 0 ? snapshot.length : snapshot.indexOf('\n', selEnd)) : snapshot.length;
    const scopeText = snapshot.slice(start, end);

    const body = `<div class="v130-format">
      <div class="v130-format-opts">
        <label>段首缩进
          <select id="fmIndent"><option value="two">空两格（全角）</option><option value="none">不缩进</option></select>
        </label>
        <label>段落之间
          <select id="fmBlank"><option value="one">空一行</option><option value="none">不空行</option><option value="keep">保持原样</option></select>
        </label>
        <label class="v130-check"><input type="checkbox" id="fmTrim" checked>去掉每行首尾的空格</label>
        <label class="v130-check"><input type="checkbox" id="fmHeading" checked>「第 X 章」这类标题行不缩进</label>
        <label class="v130-check"><input type="checkbox" id="fmScope" ${hasSelection ? 'checked' : 'disabled'}>只整理选中的 ${hasSelection ? fmt(countWords(scopeText)) + ' 字' : '（先在正文里选中一段）'}</label>
      </div>
      <div class="v130-format-preview">
        <div class="v130-preview-head">整理后预览 <small id="fmStats"></small></div>
        <div id="fmPreview" class="v130-pre"></div>
      </div>
      <p class="v130-hint">应用前会先存一个版本，不满意可以到「历史」里恢复。</p>
    </div>`;
    showModal({
      title: '一键整理排版',
      body,
      actionsHtml: '<button class="primary-btn" data-submit>应用到正文</button>',
      cancelLabel: '取消',
      onMount(root, close) {
        const opts = () => ({
          indent: $('#fmIndent', root).value,
          blank: $('#fmBlank', root).value,
          trim: $('#fmTrim', root).checked,
          headingNoIndent: $('#fmHeading', root).checked,
        });
        const run = () => formatManuscript(scopeText, opts());
        const refresh = () => {
          const r = run();
          $('#fmPreview', root).innerHTML = previewHtml(r.text, 7);
          const s = r.stats;
          $('#fmStats', root).textContent = `${s.paragraphs} 段 · 缩进 ${s.indented} · 标题 ${s.headings} · 去空行 ${s.removedBlank} · 去空白 ${s.trimmed}`;
        };
        ['fmIndent', 'fmBlank', 'fmTrim', 'fmHeading'].forEach((id) => $('#' + id, root).addEventListener('change', refresh));
        refresh();
        $('[data-submit]', root).addEventListener('click', async (e) => {
          const btn = e.currentTarget;
          btn.disabled = true;
          try {
            try { await api('/api/snapshots', { method: 'POST', body: '{}' }); } catch (err) { /* 快照失败不阻塞整理 */ }
            const r = formatManuscript(ed.value.slice(start, end), opts());
            const value = ed.value.slice(0, start) + r.text + ed.value.slice(end);
            ed.value = value;
            ed.focus();
            const pos = Math.min(value.length, start + r.text.length);
            ed.setSelectionRange(pos, pos);
            if (typeof markDirty === 'function') markDirty();
            const ch = currentChapter();
            if (ch) { ch.content = value; if (typeof refreshChapterListItem === 'function') refreshChapterListItem(ch); }
            toast(`已整理 ${r.stats.paragraphs} 段`);
            close();
          } catch (err) {
            btn.disabled = false;
            toast('整理失败：' + msg(err), true);
          }
        });
      },
    });
  }

  /* ==================== ③ 素材台「读书」 ==================== */

  const READ_KEY = 'inkweave.read.v130';
  const readPosKey = (bookId) => 'inkweave.read.pos.' + bookId;
  const rs = { bookId: '', index: 0, ratio: 0, chapters: [], total: 0, loading: false, seq: 0, syncTimer: 0, title: '' };

  function readBookList() {
    const books = state.qrBooks || [];
    const q = (state.qrQuery || '').trim().toLowerCase();
    return books.filter((b) => !q || (b.title || '').toLowerCase().includes(q));
  }

  async function renderQrRead() {
    if (!state.qrOpen || state.qrTab !== 'read') return;
    document.body.classList.add('qr-reading');
    $$('#qrTabs .chip').forEach((chip) => chip.classList.toggle('active', chip.dataset.qr === 'read'));
    if (els.qrSearch) els.qrSearch.placeholder = QR_PLACEHOLDER.read;
    els.qrMain?.classList.remove('detail-open');
    try { await loadQrBooks(); } catch (e) { /* 书籍列表读不到时下面会提示 */ }
    if (!state.qrOpen || state.qrTab !== 'read') return;
    const books = readBookList();
    const last = store.get(READ_KEY, {}) || {};
    if (!rs.bookId) {
      const remembered = books.find((b) => b.id === last.bookId) ? last.bookId : (books[0] || {}).id || '';
      rs.bookId = remembered;
    }
    if (!books.some((b) => b.id === rs.bookId)) rs.bookId = (books[0] || {}).id || '';

    els.qrCount.innerHTML = books.length
      ? `${books.length} 本 · 点书名开始读 · 位置会自动记住`
      : '素材台里还没有书，先到「书籍」里导入 txt。';
    // 搜索时自动展开书单，清空后收起
    document.body.classList.toggle('qr-show-list', !!(state.qrQuery || '').trim());
    els.qrList.innerHTML = books.map((b) => {
      const pos = store.get(readPosKey(b.id), null);
      const pct = pos && b.chapters ? Math.min(100, Math.round((pos.index + (pos.ratio || 0)) / Math.max(1, b.chapters) * 100)) : 0;
      return `<div class="qr-item qr-read-item ${b.id === rs.bookId ? 'active' : ''}" data-read-book="${esc(b.id)}">
        <div class="qr-item-title">《${esc(b.title)}》</div>
        <div class="qr-item-meta">${esc(b.author || '佚名')} · ${b.chapters} 章${pos ? ` · 已读 ${pct}%` : ' · 未开始'}</div>
      </div>`;
    }).join('') || '<div class="qr-empty">没有匹配的书。</div>';

    if (!rs.bookId) {
      els.qrDetail.innerHTML = '<div class="qr-placeholder">左边选一本书，右边就能直接读。<br>写作台和读书页各占一半，点正文中间可以唤出章节栏。</div>';
      return;
    }
    const pos = store.get(readPosKey(rs.bookId), null) || { index: 0, ratio: 0 };
    await openReadChapter(rs.bookId, pos.index, pos.ratio);
  }

  async function openReadChapter(bookId, index, ratio) {
    if (!bookId) return;
    const seq = ++rs.seq;
    const book = (state.qrBooks || []).find((b) => b.id === bookId);
    if (rs.bookId !== bookId) {
      rs.bookId = bookId;
      rs.chapters = [];
    }
    if (!rs.chapters.length || rs.chaptersBookId !== bookId) {
      try {
        const res = await api(`/api/books/${encodeURIComponent(bookId)}/chapters`);
        rs.chapters = res.chapters || [];
        rs.chaptersBookId = bookId;
      } catch (e) { /* 用总章数兜底 */ }
    }
    rs.total = rs.chapters.length || (book?.chapters || 1);
    index = Math.max(0, Math.min(rs.total - 1, Number(index) || 0));
    rs.loading = true;
    els.qrDetail.innerHTML = '<div class="qr-placeholder">翻开中…</div>';
    let chapter;
    try {
      chapter = await api(`/api/books/${encodeURIComponent(bookId)}/chapter?index=${index}`);
    } catch (e) {
      if (seq !== rs.seq) return;
      els.qrDetail.innerHTML = `<div class="qr-placeholder">读取失败：${esc(msg(e))}</div>`;
      return;
    }
    if (seq !== rs.seq || !state.qrOpen || state.qrTab !== 'read' || rs.bookId !== bookId) return;
    rs.loading = false;
    rs.index = index;
    rs.title = chapter.title || (rs.chapters[index] || {}).title || '';
    const title = book?.title || chapter.book?.title || '';
    const rows = String(chapter.text || '').split(/\n+/).map((s) => s.trim()).filter(Boolean);
    const body = rows.length ? rows.map((r) => `<p>${esc(r)}</p>`).join('') : '<p class="no-indent">（这一章没有正文）</p>';
    const prevDis = index <= 0 ? 'disabled' : '';
    const nextDis = index >= rs.total - 1 ? 'disabled' : '';
    els.qrDetail.innerHTML = `
      <div class="qr-reader" data-ratio="${Number(ratio) || 0}">
        <div class="qr-reader-bar">
          <button class="mini-btn" data-read-prev ${prevDis} title="上一章">‹ 上一章</button>
          <button class="mini-btn" data-read-list title="显示或隐藏书单">书单</button>
          <div class="qr-reader-title"><strong>《${esc(title)}》</strong><span>${esc(rs.title)} · ${index + 1} / ${rs.total}</span></div>
          <button class="mini-btn" data-read-next ${nextDis} title="下一章">下一章 ›</button>
        </div>
        <div class="qr-reader-body" tabindex="-1">${body}</div>
        <button class="qr-tap qr-tap-l" data-read-prev ${prevDis} aria-label="上一章" tabindex="-1"></button>
        <button class="qr-tap qr-tap-r" data-read-next ${nextDis} aria-label="下一章" tabindex="-1"></button>
        <button class="qr-tap qr-tap-c" data-read-toggle aria-label="显示或隐藏章节栏" tabindex="-1"></button>
      </div>`;
    $$('.qr-item[data-read-book]', els.qrList).forEach((el) => el.classList.toggle('active', el.dataset.readBook === bookId));

    const scroller = $('.qr-reader-body', els.qrDetail);
    const savePos = () => {
      const max = Math.max(1, scroller.scrollHeight - scroller.clientHeight);
      rs.ratio = Math.min(1, Math.max(0, scroller.scrollTop / max));
      store.set(readPosKey(bookId), { index: rs.index, ratio: rs.ratio, t: Date.now() });
      store.set(READ_KEY, { bookId, index: rs.index, ratio: rs.ratio });
      clearTimeout(rs.syncTimer);
      rs.syncTimer = setTimeout(() => {
        api(`/api/books/${encodeURIComponent(bookId)}/progress`, { method: 'POST', body: JSON.stringify({ index: rs.index, ratio: rs.ratio }) })
          .then(() => { const b = (state.qrBooks || []).find((x) => x.id === bookId); if (b) b.progress = (rs.index + rs.ratio) / Math.max(1, rs.total); })
          .catch(() => {});
      }, 1500);
    };
    scroller.addEventListener('scroll', () => { if (!scroller.dataset.restoring) savePos(); }, { passive: true });
    scroller.dataset.restoring = '1';
    requestAnimationFrame(() => {
      const max = scroller.scrollHeight - scroller.clientHeight;
      scroller.scrollTop = Math.round(max * (Number(ratio) || 0));
      delete scroller.dataset.restoring;
    });
    savePos();
  }

  function onReadClick(e) {
    const bookEl = e.target.closest('[data-read-book]');
    if (bookEl) {
      const id = bookEl.dataset.readBook;
      const pos = store.get(readPosKey(id), null) || { index: 0, ratio: 0 };
      return openReadChapter(id, pos.index, pos.ratio);
    }
    const tap = e.target.closest('[data-read-toggle]');
    if (tap) { els.qrDetail.classList.toggle('qr-chrome-hidden'); return; }
    const listBtn = e.target.closest('[data-read-list]');
    if (listBtn) { document.body.classList.toggle('qr-show-list'); return; }
    const prev = e.target.closest('[data-read-prev]');
    if (prev && !prev.disabled) return openReadChapter(rs.bookId, rs.index - 1, 0);
    const next = e.target.closest('[data-read-next]');
    if (next && !next.disabled) return openReadChapter(rs.bookId, rs.index + 1, 0);
    return undefined;
  }

  /* ==================== ④ 界面主题 ==================== */

  const THEMES = [
    { id: 'night', name: '夜色', sub: '默认 · 金色微光', bg: '#0c0e10', accent: '#d4a94f' },
    { id: 'ink', name: '墨蓝', sub: '深夜 · 蓝紫星云', bg: '#0b1020', accent: '#6fa8d6' },
    { id: 'forest', name: '夜森林', sub: '幽绿 · 萤火', bg: '#0f1412', accent: '#7fb59a' },
    { id: 'paper', name: '宣纸', sub: '白天 · 暖米纸', bg: '#f4ecd8', accent: '#9a6b1f' },
    { id: 'green', name: '护眼绿', sub: '白天 · 淡青绿', bg: '#e3edcd', accent: '#5d7a3a' },
    { id: 'yellow', name: '护眼黄', sub: '白天 · 鹅黄', bg: '#faf9de', accent: '#9a6f1f' },
    { id: 'moon', name: '月白', sub: '白天 · 冷白', bg: '#eef2f1', accent: '#35706a' },
  ];
  const THEME_KEY = 'inkweave.theme.v130';

  function applyTheme(id) {
    const theme = THEMES.some((t) => t.id === id) ? id : 'night';
    document.body.dataset.theme = theme;
    store.set(THEME_KEY, theme);
    const dot = $('.theme-dot');
    if (dot) dot.style.background = (THEMES.find((t) => t.id === theme) || {}).bg || '';
    $$('#themeBtn').forEach((b) => { b.title = '界面主题：当前 ' + (THEMES.find((t) => t.id === theme) || {}).name; });
  }

  function openThemePicker() {
    const current = document.body.dataset.theme || 'night';
    const body = `<div class="v130-themes">${THEMES.map((t) => `
      <button class="v130-theme ${t.id === current ? 'active' : ''}" data-theme-pick="${t.id}">
        <span class="v130-theme-swatch" style="background:${t.bg}"><i style="background:${t.accent}"></i></span>
        <strong>${t.name}</strong><small>${t.sub}</small>
      </button>`).join('')}</div>
      <p class="v130-hint">夜间三款保留幻夜底纹；白天四款换护眼纸色，阅读器里的纸色可在排版里单独选。</p>`;
    showModal({
      title: '界面主题',
      body,
      actionsHtml: '',
      cancelLabel: '完成',
      onMount(root) {
        $$('[data-theme-pick]', root).forEach((btn) => btn.addEventListener('click', () => {
          applyTheme(btn.dataset.themePick);
          $$('[data-theme-pick]', root).forEach((b) => b.classList.toggle('active', b === btn));
        }));
      },
    });
  }

  /* ==================== 绑定 ==================== */

  function bind() {
    document.getElementById('projectEditBtn')?.addEventListener('click', openProjectSettings);
    document.getElementById('formatBtn')?.addEventListener('click', openFormatDialog);
    document.getElementById('themeBtn')?.addEventListener('click', openThemePicker);
    els.qrDetail?.addEventListener('click', onReadClick);
    els.qrSearch?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && state.qrTab === 'read') {
        const hit = (state.qrBooks || []).find((b) => (b.title || '').toLowerCase().includes((els.qrSearch.value || '').trim().toLowerCase()));
        if (hit) openReadChapter(hit.id, store.get(readPosKey(hit.id), {}).index || 0, 0);
      }
    });
    // 阅读器目录每次重绘后补 ✎
    const toc = document.getElementById('rdTocBody');
    if (toc) {
      const mo = new MutationObserver(() => decorateReaderToc());
      mo.observe(toc, { childList: true });
    }
    window.renameChapterInline = renameChapterInline;
    window.renderQrRead = renderQrRead;
    applyTheme(store.get(THEME_KEY, 'night'));
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();
})();
