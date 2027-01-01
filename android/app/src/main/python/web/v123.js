/* 墨织 InkWeave v1.23 · 工具箱
   依赖 app.js 暴露的经典脚本全局：state / api / showModal / toast / createItem / deleteItem / currentChapter */
(function () {
  'use strict';

  const TOOL_ITEMS = [
    ['backup', '备份 / 恢复', '整库打包 .inkweave，含书稿与素材'],
    ['lan', '局域网互传', '电脑 ↔ 平板，6 位配对码，不经过云端'],
    ['replace', '全局替换 / 改名', '正文、章纲、人物、设定一起改'],
    ['lanes', '故事线 / POV', '多线泳道与视角筛选'],
    ['conflicts', '冲突体检', '死亡角色复出、伏笔逾期'],
    ['citations', '本章引用', '从书籍插入的原文，可回链'],
    ['inbox', '灵感收件箱', '随手记一句，稍后转素材'],
    ['tts', '朗读校稿', '用系统语音读本章，听出别扭句'],
    ['export', '投稿导出', '宋体小四、1.5 倍行距 docx'],
    ['trash', '回收站', '删掉的作品 30 天内可恢复'],
    ['touch', '手机输入条', '标点、上下段、撤销重做'],
    ['guide', '写作指南', '以《龙蛇演义》前十章为例，走一遍所有功能'],
  ];

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.from((root || document).querySelectorAll(sel)); }
  function msg(e) { return (e && e.message) || String(e); }

  function openTools() {
    const body = `<div class="tools-grid">${TOOL_ITEMS.map(([key, label, desc]) => `
      <button class="tool-card" data-tool="${key}">
        <strong>${label}</strong><small>${desc}</small>
      </button>`).join('')}</div>
      <div class="tool-note">快捷键：Alt+T 打开工具 · Ctrl+Alt+I 收灵感 · Alt+S 朗读本章</div>`;
    showModal({
      title: '工具箱',
      body,
      actionsHtml: '',
      cancelLabel: '关闭',
      onMount(root, close) {
        $all('[data-tool]', root).forEach((btn) => btn.addEventListener('click', () => {
          close();
          const run = {
            backup: openBackup, lan: openLan, replace: openReplace, lanes: openLanes,
            conflicts: openConflicts, citations: openCitations, inbox: openInbox,
            tts: openTts, export: openExport, trash: openTrash, touch: () => toggleTouchBar(true),
            guide: () => window.openWritingGuide && window.openWritingGuide(),
          }[btn.dataset.tool];
          if (run) run();
        }));
      },
    });
  }

  /* ---------------- 备份 / 恢复 / 快照 ---------------- */
  async function openBackup() {
    let snaps = [];
    try { snaps = (await api('/api/snapshots')).snapshots || []; } catch (e) { /* ignore */ }
    const rows = snaps.length ? snaps.map((s) => `
      <div class="snap-row" data-name="${esc(s.name)}">
        <span class="snap-time">${esc(s.mtime)}</span>
        <span class="snap-size">${(s.size / 1024).toFixed(0)} KB</span>
        <button class="mini-btn" data-snap-restore>恢复</button>
      </div>`).join('') : '<div class="import-empty">还没有快照。每天首次启动会自动存一份。</div>';
    const body = `
      <div class="tool-section">
        <h3>整库备份</h3>
        <p class="tool-hint">打包全部作品、书籍正文、素材与快照索引。换电脑、换平板时整库搬走。</p>
        <div class="tool-actions">
          <button class="primary-btn small" data-backup-down>下载 .inkweave</button>
          <button class="ghost-btn small" data-backup-pick>从备份恢复…</button>
          <input type="file" class="hidden" data-backup-file accept=".inkweave,.zip,application/zip">
        </div>
        <p class="tool-warn">恢复会覆盖当前整库；覆盖前会自动存一份快照。</p>
      </div>
      <div class="tool-section">
        <h3>本机快照 · 保留最近 10 份</h3>
        <div class="snap-list">${rows}</div>
      </div>`;
    showModal({
      title: '备份与恢复',
      body,
      actionsHtml: '',
      cancelLabel: '关闭',
      onMount(root, close) {
        $('[data-backup-down]', root).addEventListener('click', () => { location.href = '/api/backup'; });
        const file = $('[data-backup-file]', root);
        $('[data-backup-pick]', root).addEventListener('click', () => file.click());
        file.addEventListener('change', async () => {
          const f = file.files && file.files[0];
          if (!f) return;
          if (!confirm(`用「${f.name}」覆盖当前整库？当前数据会先自动快照。`)) return;
          try {
            const res = await fetch('/api/backup/restore', { method: 'POST', body: f });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || '恢复失败');
            toast(`已恢复 ${data.projects} 个项目 / ${data.books} 本书`);
            close();
            location.reload();
          } catch (e) { toast('恢复失败：' + msg(e), true); }
        });
        $all('[data-snap-restore]', root).forEach((btn) => btn.addEventListener('click', async () => {
          const name = btn.closest('[data-name]').dataset.name;
          if (!confirm('恢复这份快照？当前数据会先自动快照。')) return;
          try {
            await api('/api/snapshots/restore', { method: 'POST', body: JSON.stringify({ name }) });
            toast('快照已恢复');
            close();
            location.reload();
          } catch (e) { toast('恢复失败：' + msg(e), true); }
        }));
      },
    });
  }

  /* ---------------- 局域网互传 ---------------- */
  async function openLan() {
    const body = `
      <div class="tool-section">
        <h3>① 在这台设备上开启</h3>
        <p class="tool-hint">只开一个只读的备份端口，10 分钟后自动关闭。对方需要配对码。</p>
        <div class="lan-box" data-lan-info>未开启</div>
        <div class="tool-actions">
          <button class="primary-btn small" data-lan-start>开启互传</button>
          <button class="ghost-btn small" data-lan-stop>停止</button>
        </div>
      </div>
      <div class="tool-section">
        <h3>② 从另一台设备拉取</h3>
        <p class="tool-hint">在另一台设备上先点「开启互传」，把地址和配对码填到这里。</p>
        <div class="form-grid">
          <div class="form-field"><label>对方地址</label><input data-pull-url placeholder="192.168.1.5:8790"></div>
          <div class="form-field"><label>6 位配对码</label><input data-pull-code inputmode="numeric" maxlength="6" placeholder="123456"></div>
        </div>
        <button class="primary-btn small" data-pull-go>拉取并覆盖本机</button>
        <p class="tool-warn">拉取会覆盖本机整库；覆盖前自动快照。两台设备要在同一个 Wi-Fi。</p>
      </div>`;
    showModal({
      title: '局域网互传',
      body,
      actionsHtml: '',
      cancelLabel: '关闭',
      onMount(root) {
        const info = $('[data-lan-info]', root);
        $('[data-lan-start]', root).addEventListener('click', async () => {
          try {
            const res = await api('/api/lan/start', { method: 'POST', body: '{}' });
            const mins = Math.max(0, Math.round((Number(res.expiresIn) || 0) / 60));
            info.innerHTML = `<div class="lan-code">配对码 <b>${esc(res.code)}</b></div>
              <div class="lan-urls">${(res.urls || []).map((u) => `<code>${esc(u.replace('http://', ''))}</code>`).join('')}</div>
              <small>${mins > 0 ? `还剩约 ${mins} 分钟有效，只读` : '连接已到期，请重新开启'}</small>`;
            $('[data-pull-url]', root).value = (res.urls && res.urls[0] || '').replace('http://', '');
          } catch (e) { toast('开启失败：' + msg(e), true); }
        });
        $('[data-lan-stop]', root).addEventListener('click', async () => {
          try { await api('/api/lan/stop', { method: 'POST', body: '{}' }); info.textContent = '已停止'; }
          catch (e) { toast('停止失败：' + msg(e), true); }
        });
        $('[data-pull-go]', root).addEventListener('click', async () => {
          const url = $('[data-pull-url]', root).value.trim();
          const code = $('[data-pull-code]', root).value.trim();
          if (!url || !/^\d{6}$/.test(code)) return toast('填好对方地址和 6 位配对码', true);
          if (!confirm('拉取会覆盖本机整库，继续？')) return;
          try {
            const res = await api('/api/lan/pull', { method: 'POST', body: JSON.stringify({ url, code }) });
            toast(`已拉取 ${res.projects} 个项目 / ${res.books} 本书`);
            setTimeout(() => location.reload(), 600);
          } catch (e) { toast('拉取失败：' + msg(e), true); }
        });
      },
    });
  }

  /* ---------------- 全局替换 ---------------- */
  async function openReplace(prefill) {
    const body = `
      <div class="tool-hint">用于人物改名、统一术语、替换错别字。会同时改正文、章纲、摘要、人物卡、设定、素材、时间线与伏笔。</div>
      <div class="form-grid">
        <div class="form-field"><label>查找</label><input data-rep-query placeholder="旧名字 / 旧术语" value="${esc((prefill && prefill.query) || '')}"></div>
        <div class="form-field"><label>替换为</label><input data-rep-with placeholder="新名字 / 新术语"></div>
        <div class="form-field"><label>范围</label><select data-rep-scope>
          <option value="all">全部</option><option value="chapters">仅章节</option><option value="characters">仅人物</option>
          <option value="lore">仅设定</option><option value="materials">仅素材</option>
        </select></div>
        <div class="form-field"><label>选项</label>
          <label class="checkbox-row"><input type="checkbox" data-rep-regex> 正则</label>
          <label class="checkbox-row"><input type="checkbox" data-rep-case> 区分大小写</label>
        </div>
      </div>
      <div class="tool-actions"><button class="ghost-btn small" data-rep-preview>预览影响</button></div>
      <div class="rep-result" data-rep-result></div>`;
    showModal({
      title: '全局查找替换 / 人物改名',
      body,
      actionsHtml: '<button class="primary-btn" data-rep-apply disabled>应用替换</button>',
      cancelLabel: '关闭',
      onMount(root) {
        let last = null;
        const collectBody = (apply) => ({
          query: $('[data-rep-query]', root).value,
          replacement: $('[data-rep-with]', root).value,
          scope: $('[data-rep-scope]', root).value,
          regex: $('[data-rep-regex]', root).checked,
          caseSensitive: $('[data-rep-case]', root).checked,
          apply,
        });
        $('[data-rep-preview]', root).addEventListener('click', async () => {
          const out = $('[data-rep-result]', root);
          out.innerHTML = '<div class="import-empty">正在统计…</div>';
          try {
            last = await api(`/api/projects/${state.projectId}/replace`, { method: 'POST', body: JSON.stringify(collectBody(false)) });
            if (!last.total) { out.innerHTML = '<div class="import-empty">没有找到匹配内容。</div>'; return; }
            out.innerHTML = `<div class="rep-sum">共 ${last.total} 处，涉及 ${new Set(last.hits.map((h) => h.id)).size} 条记录</div>`
              + last.hits.slice(0, 40).map((h) => `<div class="rep-hit"><b>${esc(h.title)}</b> · ${esc(h.field)} · ${h.count} 处
                <div class="rep-diff"><span>${esc(h.before)}</span><i>→</i><span>${esc(h.after)}</span></div></div>`).join('');
            $('[data-rep-apply]', root).disabled = false;
          } catch (e) { out.innerHTML = `<div class="import-empty">${esc(msg(e))}</div>`; }
        });
        $('[data-rep-apply]', root).addEventListener('click', async () => {
          if (!last || !last.total) return toast('先预览一下', true);
          if (!confirm(`确认替换 ${last.total} 处？替换前会自动快照。`)) return;
          try {
            const res = await api(`/api/projects/${state.projectId}/replace`, { method: 'POST', body: JSON.stringify(collectBody(true)) });
            toast(`已替换 ${res.total} 处`);
            await reloadProject();
            if (res.opId) {
              // 只撤销这一次替换，不必整库回滚到快照
              const bar = document.createElement('div');
              bar.className = 'rep-sum';
              bar.innerHTML = `已替换 ${res.total} 处。<button class="ghost-btn small" data-rep-undo>撤销这次替换</button>`;
              const out = $('[data-rep-result]', root);
              out.prepend(bar);
              bar.querySelector('[data-rep-undo]').addEventListener('click', async (ev) => {
                ev.target.disabled = true;
                try {
                  const undo = await api(`/api/projects/${state.projectId}/replace/undo`, {
                    method: 'POST', body: JSON.stringify({ opId: res.opId }),
                  });
                  toast(undo.message || '已撤销那次替换');
                  bar.textContent = '已撤销那次替换，原文已恢复。';
                  await reloadProject();
                } catch (e) {
                  ev.target.disabled = false;
                  toast('撤销失败：' + msg(e), true);
                }
              });
            }
          } catch (e) { toast('替换失败：' + msg(e), true); }
        });
        // 从检索面板带关键词进来时直接统计影响范围
        if (prefill && prefill.query) $('[data-rep-preview]', root).click();
      },
    });
  }

  window.inkweaveReplace = openReplace;

  /* ---------------- 故事线 / POV ---------------- */
  function openLanes() {
    const chapters = (state.bundle && state.bundle.chapters) || [];
    const lines = [];
    chapters.forEach((c) => { const k = (c.line || '未分线').trim(); if (!lines.includes(k)) lines.push(k); });
    const cols = lines.map((line) => {
      const rows = chapters.filter((c) => (c.line || '未分线').trim() === line);
      return `<div class="lane-col"><div class="lane-head">${esc(line)} <small>${rows.length} 章</small></div>
        ${rows.map((c) => `<button class="lane-card" data-jump="${c.id}">
          <span>${esc(c.title || '未命名')}</span><small>${c.pov ? '视角 · ' + esc(c.pov) : '未标视角'} · ${c.status || 'draft'}</small>
        </button>`).join('')}</div>`;
    }).join('');
    const povs = {};
    chapters.forEach((c) => { const k = (c.pov || '未标').trim(); povs[k] = (povs[k] || 0) + 1; });
    const body = `<div class="tool-hint">在章节的「章纲与摘要」里填故事线与视角，这里会自动分泳道。点卡片跳章。</div>
      <div class="lane-board">${cols || '<div class="import-empty">还没有章节。</div>'}</div>
      <div class="tool-section"><h3>视角分布</h3><div class="chips">${Object.entries(povs).map(([k, n]) =>
        `<span class="chip">${esc(k)} · ${n} 章</span>`).join('')}</div></div>`;
    showModal({
      title: '故事线泳道',
      body,
      actionsHtml: '',
      cancelLabel: '关闭',
      onMount(root, close) {
        $all('[data-jump]', root).forEach((b) => b.addEventListener('click', () => {
          close();
          if (typeof window.inkweaveJumpChapter === 'function') window.inkweaveJumpChapter(b.dataset.jump);
          else document.dispatchEvent(new CustomEvent('inkweave:jump-chapter', { detail: b.dataset.jump }));
        }));
      },
    });
  }

  /* ---------------- 冲突体检 ---------------- */
  async function openConflicts() {
    let res;
    try { res = await api(`/api/projects/${state.projectId}/conflicts`); } catch (e) { return toast('体检失败：' + msg(e), true); }
    const items = res.items || [];
    const body = `<div class="conflict-sum">${res.summary.warnings} 个警告 · ${res.summary.infos} 条提示 · 共 ${res.summary.chapters} 章</div>
      ${items.length ? items.map((it) => `<div class="conflict-row ${it.level}" ${it.chapterId ? `data-ch="${it.chapterId}"` : ''}>
        <span class="conflict-dot"></span><div><strong>${esc(it.title)}</strong><small>${esc(it.detail)}</small></div>
        ${it.chapterId ? '<button class="mini-btn">跳章</button>' : ''}
      </div>`).join('') : '<div class="import-empty">没有发现明显冲突。伏笔逾期与角色死亡复出会在这里提示。</div>'}
      <div class="tool-hint">体检是本地启发式：从人物状态里的「死亡 / 身亡」与后续正文是否出现该名字推断，不会上传任何内容。</div>`;
    showModal({
      title: '设定冲突体检',
      body,
      actionsHtml: '<button class="ghost-btn" data-recheck>重新体检</button>',
      cancelLabel: '关闭',
      onMount(root, close) {
        $('[data-recheck]', root).addEventListener('click', () => { close(); openConflicts(); });
        $all('[data-ch]', root).forEach((r) => r.addEventListener('click', () => {
          close();
          if (typeof window.inkweaveJumpChapter === 'function') window.inkweaveJumpChapter(r.dataset.ch);
        }));
      },
    });
  }

  /* ---------------- 本章引用 ---------------- */
  function currentCitations() {
    const ch = currentChapter();
    const rows = (state.bundle && state.bundle.citations) || [];
    return ch ? rows.filter((c) => c.chapterId === ch.id) : [];
  }

  function refreshCiteBtn() {
    const btn = document.getElementById('citeBtn');
    if (!btn) return;
    const n = currentCitations().length;
    btn.textContent = '引用 ' + n;
    btn.classList.toggle('has-cites', n > 0);
  }
  window.inkweaveRefreshCitations = refreshCiteBtn;

  async function recordCitation(detail) {
    const ch = currentChapter();
    if (!ch || !detail) return;
    const raw = detail.raw || {};
    if (detail.kind !== 'bookhit' && detail.kind !== 'bookchapter' && detail.kind !== 'book') return;
    const index = detail.kind === 'bookhit' ? raw.chapterIndex : (raw.index ?? detail.index);
    if (!raw.bookId && !detail.bookId) return;
    const data = {
      chapterId: ch.id,
      bookId: raw.bookId || detail.bookId,
      bookTitle: raw.bookTitle || detail.bookTitle || '',
      chapterIndex: Number(index) || 0,
      chapterTitle: detail.kind === 'bookhit' ? (raw.chapterTitle || detail.title || '') : (detail.title || ''),
      quote: String(detail.body || detail.text || '').replace(/\s+/g, ' ').slice(0, 300),
      keyword: detail.query || '',
    };
    try {
      const { item } = await createItem('citations', data);
      if (state.bundle) state.bundle.citations = [...(state.bundle.citations || []), item];
      refreshCiteBtn();
      toast('已记下引用，可在「引用」里回原书');
    } catch (e) { /* 引用记录失败不打断写作 */ }
  }
  window.inkweaveRecordCitation = recordCitation;

  function openCitations() {
    const rows = currentCitations();
    const body = `<div class="tool-hint">从书籍插入正文时自动记账。点「回原书」跳到原章节，方便核对上下文。</div>
      ${rows.length ? rows.map((c) => `<div class="cite-row" data-id="${c.id}">
        <div class="cite-head"><b>《${esc(c.bookTitle || '未知书')}》</b><span>第 ${(c.chapterIndex || 0) + 1} 章 · ${esc(c.chapterTitle || '')}</span></div>
        <div class="cite-quote">${esc(c.quote || '')}</div>
        <div class="cite-actions"><button class="mini-btn" data-cite-open>回原书</button>
          <button class="mini-btn" data-cite-del>删除记录</button></div>
      </div>`).join('') : '<div class="import-empty">本章还没有引用。打开素材台，把书里的段落插入正文时会自动记录。</div>'}`;
    showModal({
      title: '本章引用 · ' + ((currentChapter() && currentChapter().title) || ''),
      body,
      actionsHtml: '',
      cancelLabel: '关闭',
      onMount(root, close) {
        $all('[data-cite-open]', root).forEach((b) => b.addEventListener('click', () => {
          const c = rows.find((x) => x.id === b.closest('[data-id]').dataset.id);
          if (!c) return;
          close();
          if (typeof openReaderBook === 'function') openReaderBook(c.bookId, c.chapterIndex || 0, c.keyword || '');
          else toast('原书接口不可用', true);
        }));
        $all('[data-cite-del]', root).forEach((b) => b.addEventListener('click', async () => {
          const row = b.closest('[data-id]');
          try {
            await deleteItem('citations', row.dataset.id);
            state.bundle.citations = (state.bundle.citations || []).filter((x) => x.id !== row.dataset.id);
            row.remove();
            refreshCiteBtn();
            toast('已删除引用记录');
          } catch (e) { toast('删除失败：' + msg(e), true); }
        }));
      },
    });
  }

  /* ---------------- 灵感收件箱 ---------------- */
  async function openInbox() {
    const rows = (state.bundle && state.bundle.inbox) || [];
    const body = `<div class="inbox-capture">
        <textarea data-inbox-text rows="3" placeholder="一句灵感、一个画面、一句对白……先扔进来，不打断写作。"></textarea>
        <button class="primary-btn small" data-inbox-add>收进灵感箱</button>
      </div>
      <div class="inbox-list">${rows.length ? rows.map((r) => `<div class="inbox-row" data-id="${r.id}">
        <div class="inbox-text">${esc(r.text || '')}</div>
        <div class="inbox-meta">${esc(r.createdAt || '')}</div>
        <div class="inbox-actions">
          <button class="mini-btn" data-inbox-mat>转素材</button>
          <button class="mini-btn" data-inbox-outline>转章纲</button>
          <button class="mini-btn" data-inbox-del>删除</button>
        </div></div>`).join('') : '<div class="import-empty">还没有灵感。Ctrl+Alt+I 随时记。</div>'}</div>`;
    showModal({
      title: '灵感收件箱',
      body,
      actionsHtml: '',
      cancelLabel: '关闭',
      onMount(root) {
        const add = async () => {
          const text = $('[data-inbox-text]', root).value.trim();
          if (!text) return;
          try {
            const { item } = await createItem('inbox', { text });
            state.bundle.inbox = [item, ...(state.bundle.inbox || [])];
            toast('已收进灵感箱');
            $('[data-inbox-text]', root).value = '';
            const list = $('.inbox-list', root);
            if (list) list.insertAdjacentHTML('afterbegin', `<div class="inbox-row" data-id="${item.id}">
              <div class="inbox-text">${esc(item.text)}</div><div class="inbox-meta">${esc(item.createdAt || '')}</div>
              <div class="inbox-actions"><button class="mini-btn" data-inbox-mat>转素材</button>
              <button class="mini-btn" data-inbox-outline>转章纲</button>
              <button class="mini-btn" data-inbox-del>删除</button></div></div>`);
          } catch (e) { toast('保存失败：' + msg(e), true); }
        };
        $('[data-inbox-add]', root).addEventListener('click', add);
        $('[data-inbox-text]', root).addEventListener('keydown', (e) => {
          if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); add(); }
        });
        root.addEventListener('click', async (e) => {
          const row = e.target.closest('[data-id]');
          if (!row) return;
          const rec = (state.bundle.inbox || []).find((x) => x.id === row.dataset.id);
          if (!rec) return;
          if (e.target.closest('[data-inbox-del]')) {
            try {
              await deleteItem('inbox', rec.id);
              state.bundle.inbox = state.bundle.inbox.filter((x) => x.id !== rec.id);
              row.remove();
            } catch (err) { toast('删除失败：' + msg(err), true); }
          } else if (e.target.closest('[data-inbox-mat]')) {
            try {
              const title = rec.text.split(/[。！？\n]/)[0].slice(0, 24) || '灵感';
              await createItem('materials', { title, content: rec.text, category: '灵感', source: '灵感收件箱', tags: [] });
              toast('已转成素材，在「素材」里可见');
            } catch (err) { toast('转换失败：' + msg(err), true); }
          } else if (e.target.closest('[data-inbox-outline]')) {
            try {
              const title = rec.text.split(/[。！？\n]/)[0].slice(0, 24) || '灵感节拍';
              await createItem('outline', { title, summary: rec.text, level: 'beat', order: 999 });
              toast('已转成大纲节拍');
            } catch (err) { toast('转换失败：' + msg(err), true); }
          }
        });
      },
    });
  }

  function quickInbox() {
    showModal({
      title: '快速收灵感',
      body: '<div class="tool-hint">不打断当前写作。Ctrl+Enter 保存。</div><textarea class="field-input" data-quick-inbox rows="4" placeholder="先记下来，稍后整理…"></textarea>',
      actionsHtml: '<button class="primary-btn" data-quick-save>收进灵感箱</button>',
      cancelLabel: '关闭',
      onMount(root, close) {
        const ta = $('[data-quick-inbox]', root);
        ta.focus();
        const save = async () => {
          const text = ta.value.trim();
          if (!text) return close();
          try {
            const { item } = await createItem('inbox', { text });
            state.bundle.inbox = [item, ...(state.bundle.inbox || [])];
            toast('已收进灵感箱');
            close();
          } catch (e) { toast('保存失败：' + msg(e), true); }
        };
        $('[data-quick-save]', root).addEventListener('click', save);
        ta.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); save(); } });
      },
    });
  }

  /* ---------------- 朗读校稿 ---------------- */
  let ttsState = { text: '', rate: 1, paused: false };

  function ttsBar() {
    let bar = document.getElementById('ttsBar');
    if (bar) return bar;
    bar = document.createElement('div');
    bar.id = 'ttsBar';
    bar.className = 'tts-bar hidden';
    bar.innerHTML = `<span class="tts-label">朗读</span>
      <button class="mini-btn" data-tts-pause>暂停</button>
      <button class="mini-btn" data-tts-stop>停止</button>
      <button class="mini-btn" data-tts-slow>A−</button>
      <span class="tts-rate">1.0×</span>
      <button class="mini-btn" data-tts-fast>A+</button>`;
    document.body.appendChild(bar);
    bar.addEventListener('click', (e) => {
      if (e.target.closest('[data-tts-stop]')) stopTts();
      else if (e.target.closest('[data-tts-pause]')) toggleTtsPause(e.target.closest('[data-tts-pause]'));
      else if (e.target.closest('[data-tts-slow]')) changeRate(-0.1);
      else if (e.target.closest('[data-tts-fast]')) changeRate(0.1);
    });
    return bar;
  }

  function speakText(text, title) {
    if (!('speechSynthesis' in window)) { toast('这台设备的 WebView 不支持系统朗读，可导出 docx 用别的工具听', true); return; }
    stopTts();
    ttsState.text = text;
    ttsState.title = title || '';
    const bar = ttsBar();
    bar.classList.remove('hidden');
    $('.tts-label', bar).textContent = '朗读 · ' + (title || '选中文本').slice(0, 18);
    speakChunks();
  }

  function speakChunks() {
    const synth = window.speechSynthesis;
    const text = ttsState.text;
    if (!text) return;
    synth.cancel();
    const chunks = text.match(/[\s\S]{1,600}/g) || [text];
    chunks.forEach((chunk) => {
      const u = new SpeechSynthesisUtterance(chunk);
      u.lang = 'zh-CN';
      u.rate = ttsState.rate;
      u.pitch = 1;
      u.onend = () => {
        if (synth.speaking || synth.pending) return;
        ttsBar().classList.add('hidden');
      };
      synth.speak(u);
    });
    ttsState.paused = false;
  }

  function stopTts() {
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    const bar = document.getElementById('ttsBar');
    if (bar) bar.classList.add('hidden');
    ttsState.paused = false;
  }

  function toggleTtsPause(btn) {
    const synth = window.speechSynthesis;
    if (!synth) return;
    if (synth.paused) { synth.resume(); btn.textContent = '暂停'; }
    else { synth.pause(); btn.textContent = '继续'; }
  }

  function changeRate(delta) {
    ttsState.rate = Math.min(2, Math.max(0.5, Math.round((ttsState.rate + delta) * 10) / 10));
    const bar = document.getElementById('ttsBar');
    if (bar) $('.tts-rate', bar).textContent = ttsState.rate.toFixed(1) + '×';
    if (window.speechSynthesis && window.speechSynthesis.speaking) speakChunks();
  }

  function openTts() {
    const ch = currentChapter();
    const editor = document.getElementById('editor');
    const sel = editor ? editor.value.slice(editor.selectionStart, editor.selectionEnd).trim() : '';
    const body = `<div class="tool-hint">用系统语音读出来，耳朵最容易抓到重复、别扭和错别字。安卓 WebView 若不支持会提示。</div>
      <div class="tool-actions">
        <button class="primary-btn small" data-tts-chapter ${ch ? '' : 'disabled'}>朗读本章</button>
        <button class="ghost-btn small" data-tts-sel ${sel ? '' : 'disabled'}>朗读选中${sel ? '（' + sel.length + ' 字）' : ''}</button>
      </div>
      <div class="tts-preview">${esc((sel || (ch && ch.content) || '').slice(0, 260)) || '（没有可读文本）'}</div>`;
    showModal({
      title: '朗读校稿',
      body,
      actionsHtml: '',
      cancelLabel: '关闭',
      onMount(root, close) {
        $('[data-tts-chapter]', root).addEventListener('click', () => {
          if (!ch) return;
          close();
          speakText(ch.content || '', ch.title);
        });
        $('[data-tts-sel]', root).addEventListener('click', () => {
          if (!sel) return;
          close();
          speakText(sel, (ch && ch.title) || '选中文本');
        });
      },
    });
  }

  /* ---------------- 投稿导出 ---------------- */
  function downloadExport(fmt, template) {
    const q = `format=${fmt}` + (template ? `&template=${template}` : '');
    location.href = `/api/projects/${state.projectId}/export?${q}`;
  }

  function openExport() {
    const chs = (state.bundle && state.bundle.chapters) || [];
    const words = chs.reduce((s, c) => s + String(c.content || '').replace(/\s/g, '').length, 0);
    const body = `<div class="export-cards">
      <button class="export-card primary" data-fmt="docx" data-tpl="submission">
        <strong>投稿版 DOCX</strong><small>A4 · 宋体小四 · 1.5 倍行距 · 首行缩进 · 章前分页 · 封面页</small></button>
      <button class="export-card" data-fmt="epub">
        <strong>EPUB 电子书</strong><small>手机 / 阅读器直接看，带目录</small></button>
      <button class="export-card" data-fmt="docx" data-tpl="plain">
        <strong>朴素 DOCX</strong><small>不排投稿格式，方便自己改</small></button>
      <button class="export-card" data-fmt="md">
        <strong>Markdown</strong><small>全稿 + 设定 + 大纲，备份友好</small></button>
      <button class="export-card" data-fmt="txt">
        <strong>TXT</strong><small>纯文本，任何地方都能开</small></button>
      <button class="export-card" data-fmt="bible">
        <strong>设定集</strong><small>人物 / 世界 / 伏笔台账</small></button>
    </div>
    <div class="tool-hint">当前 ${chs.length} 章 · 约 ${words.toLocaleString()} 字。导出前建议先存一次快照。</div>`;
    showModal({
      title: '导出全稿',
      body,
      actionsHtml: '',
      cancelLabel: '关闭',
      onMount(root, close) {
        $all('[data-fmt]', root).forEach((b) => b.addEventListener('click', () => {
          close();
          downloadExport(b.dataset.fmt, b.dataset.tpl || '');
        }));
      },
    });
  }

  /* ---------------- 回收站 ---------------- */
  async function openTrash() {
    let data;
    try { data = await api('/api/trash'); } catch (e) { return toast('读取回收站失败：' + msg(e), true); }
    const rows = data.items || [];
    const body = `<div class="tool-hint">删除作品会先进回收站，${data.days} 天内可恢复；超期自动清理。书籍正文不随项目删除。</div>
      ${rows.length ? rows.map((r) => `<div class="trash-row" data-id="${r.id}">
        <div><strong>${esc(r.title || '未命名')}</strong><small>删除于 ${esc(r.deletedAt || '')}</small></div>
        <div class="trash-actions"><button class="mini-btn" data-trash-restore>恢复</button>
        <button class="mini-btn danger" data-trash-purge>彻底删除</button></div></div>`).join('')
        : '<div class="import-empty">回收站是空的。</div>'}`;
    showModal({
      title: '项目回收站',
      body,
      actionsHtml: '',
      cancelLabel: '关闭',
      onMount(root, close) {
        $all('[data-trash-restore]', root).forEach((b) => b.addEventListener('click', async () => {
          const id = b.closest('[data-id]').dataset.id;
          try {
            await api(`/api/trash/${id}/restore`, { method: 'POST', body: '{}' });
            toast('项目已恢复');
            close();
            location.reload();
          } catch (e) { toast('恢复失败：' + msg(e), true); }
        }));
        $all('[data-trash-purge]', root).forEach((b) => b.addEventListener('click', async () => {
          const id = b.closest('[data-id]').dataset.id;
          if (!confirm('彻底删除后无法恢复，确定？')) return;
          try {
            await api(`/api/trash/${id}`, { method: 'DELETE' });
            b.closest('[data-id]').remove();
            toast('已彻底删除');
          } catch (e) { toast('删除失败：' + msg(e), true); }
        }));
      },
    });
  }

  /* ---------------- 安卓 / 触屏输入条 ---------------- */
  const TOUCH_KEYS = ['“', '”', '『', '』', '——', '……', '、', '？', '！', '：'];

  function ensureTouchBar() {
    let bar = document.getElementById('touchBar');
    if (bar) return bar;
    bar = document.createElement('div');
    bar.id = 'touchBar';
    bar.className = 'touch-bar hidden';
    bar.innerHTML = `<div class="touch-keys">${TOUCH_KEYS.map((k) => `<button data-ins="${k}">${k}</button>`).join('')}</div>
      <div class="touch-nav">
        <button data-touch="prev">上段</button><button data-touch="next">下段</button>
        <button data-touch="undo">撤销</button><button data-touch="redo">重做</button>
        <button data-touch="close">收起</button>
      </div>`;
    document.body.appendChild(bar);
    bar.addEventListener('click', (e) => {
      const editor = document.getElementById('editor');
      if (!editor) return;
      const ins = e.target.closest('[data-ins]');
      if (ins) { insertAtCursor(editor, ins.dataset.ins); return; }
      const nav = e.target.closest('[data-touch]');
      if (!nav) return;
      const act = nav.dataset.touch;
      if (act === 'close') { bar.classList.add('hidden'); localStorage.setItem('inkweaveTouchBar', 'off'); return; }
      if (act === 'undo') { editor.focus(); document.execCommand('undo'); return; }
      if (act === 'redo') { editor.focus(); document.execCommand('redo'); return; }
      if (act === 'prev' || act === 'next') moveParagraph(editor, act === 'prev' ? -1 : 1);
    });
    return bar;
  }

  function insertAtCursor(editor, text) {
    editor.focus();
    const start = editor.selectionStart;
    const end = editor.selectionEnd;
    editor.setRangeText(text, start, end, 'end');
    editor.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function moveParagraph(editor, dir) {
    const text = editor.value;
    const pos = editor.selectionStart;
    if (dir < 0) {
      const before = text.lastIndexOf('\n\n', Math.max(0, pos - 2));
      const p = before < 0 ? 0 : before + 2;
      editor.setSelectionRange(p, p);
    } else {
      let after = text.indexOf('\n\n', pos);
      if (after < 0) after = text.length; else after += 2;
      editor.setSelectionRange(after, after);
    }
    editor.focus();
  }

  function toggleTouchBar(force) {
    const bar = ensureTouchBar();
    const on = typeof force === 'boolean' ? force : bar.classList.contains('hidden');
    bar.classList.toggle('hidden', !on);
    localStorage.setItem('inkweaveTouchBar', on ? 'on' : 'off');
    if (on) toast('输入条已打开：点「收起」可关闭');
  }

  function initTouchBar() {
    const isTouch = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) || navigator.maxTouchPoints > 0;
    if (!isTouch) return;
    const pref = localStorage.getItem('inkweaveTouchBar');
    if (pref === 'off') return;
    ensureTouchBar();
    const editor = document.getElementById('editor');
    if (!editor) return;
    editor.addEventListener('focus', () => {
      if (localStorage.getItem('inkweaveTouchBar') === 'off') return;
      ensureTouchBar().classList.remove('hidden');
    });
  }

  /* ---------------- 刷新项目 ---------------- */
  async function reloadProject() {
    try {
      const bundle = await api('/api/projects/' + state.projectId);
      state.bundle = bundle;
      if (typeof renderAll === 'function') renderAll();
      if (typeof renderEditor === 'function') renderEditor();
      refreshCiteBtn();
    } catch (e) { toast('刷新失败：' + msg(e), true); }
  }

  /* ---------------- 初始化 ---------------- */
  function bind() {
    window.inkweaveJumpChapter = (id) => {
      if (!id) return;
      if (typeof selectChapter === 'function') selectChapter(id);
    };
    const tools = document.getElementById('toolsBtn');
    if (tools) tools.addEventListener('click', openTools);
    const cite = document.getElementById('citeBtn');
    if (cite) cite.addEventListener('click', openCitations);

    // 接管顶栏「导出」与作品页导出：先给格式选择，不直接下载
    document.addEventListener('click', (e) => {
      const exportBtn = e.target.closest('#exportBtn');
      if (exportBtn) {
        e.preventDefault();
        e.stopImmediatePropagation();
        openExport();
      }
    }, true);

    document.addEventListener('keydown', (e) => {
      if (e.altKey && !e.ctrlKey && !e.metaKey && (e.key === 't' || e.key === 'T')) {
        e.preventDefault(); openTools();
      } else if (e.altKey && !e.ctrlKey && !e.metaKey && (e.key === 's' || e.key === 'S')) {
        e.preventDefault(); openTts();
      } else if (e.ctrlKey && e.altKey && (e.key === 'i' || e.key === 'I')) {
        e.preventDefault(); quickInbox();
      }
    });

    window.addEventListener('beforeunload', stopTts);
  }

  function start() {
    const wait = setInterval(() => {
      let ready = false;
      try { ready = typeof state !== 'undefined' && !!state.bundle; } catch (e) { ready = false; }
      if (!ready) return;
      clearInterval(wait);
      bind();
      initTouchBar();
      refreshCiteBtn();
    }, 400);
    setTimeout(() => clearInterval(wait), 20000);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
