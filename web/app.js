/* 墨织 InkWeave · 前端 */
'use strict';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));
const countWords = (t) => (t || '').replace(/\s/g, '').length;
const fmt = (n) => Number(n || 0).toLocaleString('zh-CN');
const nowTime = () => new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });

/**
 * 旧稿文本解码：先看 BOM，再按 UTF-8 → GB18030 → Big5 依次严格解码。
 * 国内大量 txt 是 GBK/GB18030，直接 file.text() 会整篇乱码。
 */
function decodeTextFile(buffer, forced) {
  const bytes = new Uint8Array(buffer);
  if (forced && forced !== 'auto') {
    const label = forced;
    try {
      return { text: new TextDecoder(label, { fatal: true }).decode(bytes), encoding: label.toUpperCase() };
    } catch (e) {
      return { text: new TextDecoder(label).decode(bytes), encoding: label.toUpperCase() + '（含替换字符）' };
    }
  }
  const bom = (a, b) => bytes.length >= 2 && bytes[0] === a && bytes[1] === b;
  if (bom(0xFF, 0xFE)) return { text: new TextDecoder('utf-16le').decode(bytes), encoding: 'UTF-16LE' };
  if (bom(0xFE, 0xFF)) return { text: new TextDecoder('utf-16be').decode(bytes), encoding: 'UTF-16BE' };
  const strict = (label) => {
    try { return new TextDecoder(label, { fatal: true }).decode(bytes); } catch (e) { return null; }
  };
  const utf8 = strict('utf-8');
  if (utf8 !== null) return { text: utf8, encoding: 'UTF-8' };
  const gbk = strict('gb18030');
  if (gbk !== null) return { text: gbk, encoding: 'GB18030' };
  const big5 = strict('big5');
  if (big5 !== null) return { text: big5, encoding: 'Big5' };
  return { text: new TextDecoder('utf-8').decode(bytes), encoding: 'UTF-8（含无法识别字符）' };
}

const MODES = [
  { id: 'continue', label: '续写', sel: false },
  { id: 'chapter', label: '按纲成章', sel: false },
  { id: 'polish', label: '润色', sel: true },
  { id: 'rewrite', label: '改写', sel: true },
  { id: 'expand', label: '扩写', sel: true },
  { id: 'summary', label: '写摘要', sel: false },
  { id: 'volume', label: '总结本卷', sel: false },
  { id: 'outline', label: '生成章纲', sel: false },
  { id: 'consistency', label: '一致性检查', sel: false },
  { id: 'character', label: '设计角色', sel: false },
  { id: 'foreshadow', label: '埋伏笔', sel: false },
  { id: 'title', label: '起标题', sel: false },
];

const state = {
  projects: [],  bundle: null,
  projectId: null,
  currentChapterId: null,
  qrChapterLimit: 200,
  tab: 'ai',
  query: '',
  loreFilter: '全部',
  dirty: false,
  saving: false,
  saveQueued: false,
  saveTimer: null,
  editVersion: 0,
  aiMode: 'continue',
  aiText: '',
  streamText: '',
  aiStore: {},
  matCategory: '全部',
  matQuery: '',
  matTimer: null,
  library: null,
  streaming: false,
  controller: null,
  config: {},
  renderedChapterId: null,
  deslop: null,
  deslopBusy: false,
  audit: null,
  revision: null,
  auditOpening: null,
  auditBusy: false,
  promptTemplates: [],
  promptTemplateId: '',
  skills: [],
  timelineView: 'story',
  sprint: null,
  sprintTimer: null,
  focus: false,
  usage: null,
  qrOpen: false,
  qrTab: 'books',
  qrQuery: '',
  qrTimer: null,
  qrItems: [],
  qrActiveKey: '',
  qrDetail: null,
  qrBooks: [],
  qrBookId: '',
  qrBookChapters: [],
  qrBooksLoaded: false,
  zenFont: Number(localStorage.getItem('inkweave.zenFont')) || 19,
  reader: null,
  readerFont: Number(localStorage.getItem('inkweave.readerFont')) || 19,
  readerPaper: localStorage.getItem('inkweave.readerPaper') === '1',
  readerTimer: null,
};

const els = {};

let deferredInstall = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstall = e;
});

function cacheEls() {
  [
    'projectSelect', 'newProjectBtn', 'demoBadge', 'saveState', 'settingsBtn', 'exportBtn',
    'addChapterBtn', 'searchInput', 'chapterList', 'leftStats', 'chapterTitle', 'chapterStatus',
    'versionsBtn', 'candidateNav', 'candidatePos', 'importBtn', 'contractBtn', 'searchBtn',
    'wordCount', 'outlineBox', 'chapterOutline', 'chapterSummary', 'outlineHint', 'editor', 'autosaveInfo', 'cursorPos', 'tabs',
    'aiModes', 'aiInstruction', 'aiTarget', 'aiPreviewBtn', 'aiRun', 'aiStop', 'aiStatus', 'aiMeta', 'aiMulti', 'multiRank',
    'aiOutput', 'aiOutputActions', 'contextPreview', 'contextText', 'characterList', 'loreFilters',
    'loreList', 'foreshadowList', 'foreshadowSummary', 'outlineList', 'pjTitle', 'pjGenre',
    'matSearch', 'matImportBtn', 'matCount', 'matChips', 'matList', 'matFile',
    'pjLogline', 'pjStyle', 'pjSave', 'statsGrid', 'deleteProjectBtn', 'toast', 'rightToggle',
    'deslopScanBtn', 'deslopSuggestBtn', 'deslopApplyBtn', 'deslopScore', 'deslopMetrics',
    'deslopHits', 'deslopSuggestInfo', 'deslopSuggestions',
    'commitBtn', 'ledgerInfo', 'ledgerCurrent', 'ledgerTimeline', 'ledgerOpenBtn',
    'auditLocalBtn', 'auditModelBtn', 'auditOpeningBtn', 'reviseBtn', 'reviseRounds',
    'auditInfo', 'auditResult', 'revisionResult',
    'pjStyleSamples', 'styleUseModel', 'styleAnalyzeBtn', 'styleReport',
    'deconstructBtn', 'deconstructUseModel', 'deconstructResult', 'deconstructInfo',
    'marketPlatform', 'marketGenre', 'marketNotes', 'marketEntries', 'marketUseModel',
    'marketBtn', 'marketInfo', 'marketResult',
    'aiTemplate', 'promptWorkshopBtn', 'aiTemplateInfo',
    'skillWorkshopBtn',
    'focusBtn', 'sprintCard', 'chapterTarget', 'chapterProgress',
    'chapterLine', 'chapterPov', 'lineOptions', 'povOptions', 'lineFilter', 'povFilter', 'citeBtn', 'toolsBtn',
    'timelineList', 'timelineInfo', 'timelineViews',
    'pjTargetWords', 'pjDailyGoal', 'usageCard',
    'quickRefBtn', 'quickRef', 'qrClose', 'qrTabs', 'qrSearch', 'qrCount', 'qrList', 'qrDetail',
    'qrMain', 'bookImportBtn', 'bookFile',
    'zenBar', 'zenTitle', 'zenWords', 'zenExit',
    'reader', 'readerScroll', 'readerBook', 'readerSub', 'readerTitle', 'readerMeta', 'readerBody',
    'readerProgress', 'readerPrev', 'readerNext', 'readerTheme', 'readerClose',
  ].forEach((id) => { els[id] = document.getElementById(id); });
}

/* ---------------- api ---------------- */
async function api(path, opts = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...opts,
  });
  if (!res.ok) {
    let msg = '请求失败';
    try { const j = await res.json(); msg = j.error || msg; } catch (e) { /* ignore */ }
    throw new Error(msg);
  }
  return res.json();
}
const patchItem = (coll, id, data) => api(`/api/items/${coll}/${id}`, { method: 'PATCH', body: JSON.stringify(data) });
const createItem = (coll, data) => api('/api/items', { method: 'POST', body: JSON.stringify({ collection: coll, projectId: state.projectId, data }) });
const deleteItem = (coll, id) => api(`/api/items/${coll}/${id}`, { method: 'DELETE' });

/* ---------------- boot ---------------- */
document.addEventListener('DOMContentLoaded', boot);

async function boot() {
  initAmbient();
  initSplash();
  cacheEls();
  bindStatic();
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }
  try {
    state.config = await api('/api/ai/config');
    els.aiTarget.value = state.config.targetChars || 1200;
    const { projects } = await api('/api/projects');
    state.projects = projects;
    if (!projects.length) {
      renderEmptyWorkspace();
      newProject();
      return;
    }
    const saved = localStorage.getItem('inkweave.project');
    const id = (projects.find((p) => p.id === saved) || projects[0]).id;
    await openProject(id);
  } catch (e) {
    toast('启动失败：' + e.message, true);
  } finally {
    markAppReady();
  }
}

/* ---------------- v1.22 幻夜底纹 · 启动动画 ---------------- */
let splashStartedAt = 0;
let splashClosed = false;
let splashReady = false;

function initSplash() {
  const splash = document.getElementById('splash');
  if (!splash) { markAppReady(); return; }
  splashStartedAt = performance.now();
  const skip = () => closeSplash();
  splash.addEventListener('click', skip);
  document.addEventListener('keydown', (e) => {
    if (!splashClosed && (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      closeSplash();
    }
  });
  setTimeout(() => {
    if (splashClosed || splashReady) return;
    const tip = splash.querySelector('.splash-tip');
    if (tip) tip.innerHTML = '书架有点大，正在整理…<em>点击跳过</em>';
  }, 3200);
  if (new URLSearchParams(location.search).get('splash') !== 'hold') {
    setTimeout(() => closeSplash(), 9000);
  }
}

function markAppReady() {
  splashReady = true;
  if (new URLSearchParams(location.search).get('splash') === 'hold') return;
  const minShow = 2200;
  const wait = Math.max(0, minShow - (performance.now() - splashStartedAt));
  setTimeout(() => closeSplash(), wait);
}

function closeSplash() {
  if (splashClosed) return;
  splashClosed = true;
  document.body.classList.remove('splashing');
  document.body.classList.add('splash-done');
  setTimeout(() => {
    const splash = document.getElementById('splash');
    if (splash) splash.remove();
  }, 1100);
}

function initAmbient() {
  const canvas = document.getElementById('ambientCanvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const TAU = Math.PI * 2;
  let W = 0;
  let H = 0;
  let dpr = 1;
  let raf = null;
  let last = 0;
  let alive = true;

  const threads = [
    { y: .30, amp: .085, f: .52, speed: .045, phase: 0, color: '212,169,79', alpha: .34, w: 1.25 },
    { y: .56, amp: .11, f: .36, speed: .035, phase: 1.7, color: '111,168,160', alpha: .3, w: 1.1 },
    { y: .80, amp: .07, f: .66, speed: .055, phase: 3.1, color: '150,144,215', alpha: .2, w: .9 },
  ];
  const seed = (n) => {
    const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
  };
  const dust = Array.from({ length: 44 }, (_, i) => ({
    x: seed(i + 1),
    y: seed(i + 47),
    r: .5 + seed(i + 91) * 1.7,
    vx: .002 + seed(i + 131) * .006,
    vy: .004 + seed(i + 173) * .012,
    a: .26 + seed(i + 211) * .55,
    tw: .4 + seed(i + 257) * 1.6,
    phase: seed(i + 307) * TAU,
    c: i % 5 === 0 ? '246,223,168' : (i % 3 === 0 ? '155,224,212' : '212,169,79'),
  }));

  function resize() {
    W = window.innerWidth;
    H = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 1.6);
    canvas.width = Math.max(1, Math.round(W * dpr));
    canvas.height = Math.max(1, Math.round(H * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (reduced) draw(0);
  }

  function draw(t) {
    if (!W || !H) return;
    ctx.clearRect(0, 0, W, H);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    threads.forEach((th) => {
      ctx.beginPath();
      for (let x = -24; x <= W + 24; x += 9) {
        const p = x / Math.max(W, 1);
        const wobble = Math.sin(p * TAU * th.f + t * th.speed + th.phase) * th.amp
          + Math.sin(p * TAU * th.f * 2.3 - t * th.speed * .7 + th.phase) * th.amp * .34;
        const y = H * (th.y + wobble);
        if (x <= -24) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = `rgba(${th.color},${th.alpha})`;
      ctx.lineWidth = th.w;
      ctx.shadowBlur = 13;
      ctx.shadowColor = `rgba(${th.color},${th.alpha * .9})`;
      ctx.stroke();

      if (!reduced) {
        ctx.setLineDash([1.2, 26]);
        ctx.lineDashOffset = -t * 9;
        ctx.strokeStyle = `rgba(${th.color},${th.alpha * 1.5})`;
        ctx.lineWidth = Math.max(1, th.w * .8);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    });

    dust.forEach((d) => {
      const x = ((d.x * W + t * d.vx * W) % W + W) % W;
      const y = ((d.y * H - t * d.vy * H) % H + H) % H;
      const tw = .45 + .55 * Math.sin(t * d.tw + d.phase);
      const alpha = Math.max(0, d.a * tw);
      ctx.beginPath();
      ctx.arc(x, y, d.r, 0, TAU);
      ctx.fillStyle = `rgba(${d.c},${alpha})`;
      if (d.r > 1.35) {
        ctx.shadowBlur = 9;
        ctx.shadowColor = `rgba(${d.c},${alpha * .8})`;
      } else {
        ctx.shadowBlur = 0;
      }
      ctx.fill();
    });
    ctx.restore();
  }

  function loop(now) {
    if (!alive) return;
    if (now - last < 33) {
      raf = requestAnimationFrame(loop);
      return;
    }
    last = now;
    draw(now / 1000);
    raf = requestAnimationFrame(loop);
  }

  function start() {
    if (raf) cancelAnimationFrame(raf);
    raf = null;
    last = 0;
    if (reduced) { draw(0); return; }
    raf = requestAnimationFrame(loop);
  }

  let resizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      resize();
      if (reduced) draw(0);
    }, 160);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      alive = false;
      if (raf) cancelAnimationFrame(raf);
      raf = null;
    } else if (!reduced) {
      alive = true;
      start();
    }
  });
  resize();
  start();
}

function renderEmptyWorkspace() {
  $('#editor').placeholder = '还没有作品，先新建一本。';
}

/* ---------------- project ---------------- */
async function openProject(id) {
  if (state.streaming) {
    toast('正在生成，先停止或等待完成再切换作品', true);
    return;
  }
  if (state.saving) {
    toast('正在保存，请稍候再切换作品', true);
    return;
  }
  if (state.dirty) {
    await saveChapter();
    if (state.dirty) {
      toast('保存失败，未切换作品', true);
      return;
    }
  }
  const bundle = await api('/api/projects/' + id);
  state.bundle = bundle;
  state.projectId = id;
  state.currentChapterId = bundle.chapters[0]?.id || null;
  state.renderedChapterId = null;
  state.deslop = null;
  state.audit = null;
  state.revision = null;
  state.auditOpening = null;
  state.aiStore = {};
  state.promptTemplateId = '';
  state.usage = bundle.usage || null;
  stopSprint(false);
  localStorage.setItem('inkweave.project', id);
  await loadPromptTemplates();
  renderAll();
}

function currentChapter() {
  return state.bundle?.chapters.find((c) => c.id === state.currentChapterId) || null;
}

function contractExists(c) {
  const contract = c?.contract || {};
  return !!(
    (contract.must || []).length
    || (contract.avoid || []).length
    || (contract.pov || '').trim()
    || (contract.ending || '').trim()
  );
}

function renderAll() {
  renderProjectSelect();
  renderLeft();
  renderLeftStats();
  renderEditor();
  renderRightPanel();
  if (state.qrOpen) renderQuickRef();
  updateDemoBadge();
}

function renderProjectSelect() {
  if (!state.projects.length) return;
  els.projectSelect.innerHTML = state.projects
    .map((p) => `<option value="${p.id}" ${p.id === state.projectId ? 'selected' : ''}>${esc(p.title)}</option>`)
    .join('');
}

function updateDemoBadge() {
  els.demoBadge.classList.toggle('hidden', !state.bundle?.demo);
}

/* ---------------- left ---------------- */
let dragChapterId = null;

function renderLeft() {
  if (!state.bundle) return;
  const q = state.query.trim().toLowerCase();
  const chapters = state.bundle.chapters;
  const line = state.lineFilter || '';
  const pov = state.povFilter || '';
  const filtered = chapters.filter((c) => {
    if (line && (c.line || '') !== line) return false;
    if (pov && (c.pov || '') !== pov) return false;
    if (!q) return true;
    return (c.title || '').toLowerCase().includes(q) || (c.content || '').toLowerCase().includes(q);
  });
  fillLaneFilter(els.lineFilter, [...new Set(chapters.map((c) => (c.line || '').trim()).filter(Boolean))], '全部故事线', line);
  fillLaneFilter(els.povFilter, [...new Set(chapters.map((c) => (c.pov || '').trim()).filter(Boolean))], '全部视角', pov);

  let html = '';
  let lastVol = null;
  filtered.forEach((ch) => {
    if (ch.volume && ch.volume !== lastVol) {
      html += `<div class="volume-label">${esc(ch.volume)}</div>`;
      lastVol = ch.volume;
    }
    const active = ch.id === state.currentChapterId ? 'active' : '';
    html += `
      <div class="chapter-item ${active}" data-id="${ch.id}" draggable="true" title="拖动可调整章节顺序">
        <div class="ci-title">${esc(ch.title || '未命名')}</div>
        <div class="ci-meta">
          <span class="ci-dot ${esc(ch.status || 'draft')}"></span>
          <span data-wc>${fmt(countWords(ch.content))} 字</span>
          ${ch.line ? `<span class="lane-badge">${esc(ch.line)}</span>` : ''}
          ${ch.pov ? `<span class="lane-badge pov">${esc(ch.pov)}</span>` : ''}
          ${ch.summary ? '<span>· 有摘要</span>' : ''}
          ${contractExists(ch) ? '<span>· 合同</span>' : ''}
        </div>
        <div class="ci-actions">
          <button data-act="rename" title="改章节名">✎</button>
          <button data-act="up" title="上移">↑</button>
          <button data-act="down" title="下移">↓</button>
          <button data-act="del" title="删除">✕</button>
        </div>
      </div>`;
  });
  if (!filtered.length) {
    html = `<div class="empty-state"><strong>没有匹配的章节</strong>换个关键词，或调整故事线 / 视角筛选。</div>`;
  }
  els.chapterList.innerHTML = html;
}

function fillLaneFilter(select, values, label, current) {
  if (!select) return;
  const signature = values.join('\u0001') + '|' + label;
  if (select.dataset.sig !== signature) {
    select.innerHTML = `<option value="">${esc(label)}</option>`
      + values.map((v) => `<option value="${esc(v)}">${esc(v)}</option>`).join('');
    select.dataset.sig = signature;
  }
  select.value = current || '';
}

function fillDatalist(datalist, values) {
  if (!datalist) return;
  const signature = values.join('\u0001');
  if (datalist.dataset.sig === signature) return;
  datalist.innerHTML = values.map((v) => `<option value="${esc(v)}"></option>`).join('');
  datalist.dataset.sig = signature;
}

function totalWords() {
  return (state.bundle?.chapters || []).reduce((s, c) => s + countWords(c.content), 0);
}

function dateKey(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function todayWritten() {
  const history = state.bundle?.project?.history || [];
  if (!history.length) return 0;
  const today = dateKey();
  const last = history[history.length - 1];
  if (last.date !== today) return 0;
  const prev = [...history].reverse().find((h) => h.date !== today);
  return Math.max(0, Number(last.words || 0) - Number(prev?.words || 0));
}

function renderLeftStats() {
  if (!state.bundle) return;
  const chapters = state.bundle.chapters;
  const words = totalWords();
  const done = chapters.filter((c) => c.status === 'done').length;
  const goal = Number(state.bundle.project?.dailyGoal) || 0;
  const today = todayWritten();
  const pct = goal ? Math.min(100, Math.round((today / goal) * 100)) : 0;
  const target = Number(state.bundle.project?.targetWords) || 0;
  const bookPct = target ? Math.min(100, Math.round((words / target) * 100)) : 0;
  els.leftStats.innerHTML = `<span>共 <b>${chapters.length}</b> 章 · <b>${fmt(words)}</b> 字</span><span>完成 <b>${done}</b></span>`
    + (goal ? `<div class="goal-line"><span>今日 ${fmt(today)} / ${fmt(goal)}</span><i><b style="width:${pct}%"></b></i></div>` : '')
    + (target ? `<div class="goal-line"><span>全书 ${bookPct}% · ${fmt(target)}</span><i><b style="width:${bookPct}%"></b></i></div>` : '');
  renderSprint();
}

/* ---------------- 写作冲刺 ---------------- */
function renderSprint() {
  if (!els.sprintCard || !state.bundle) return;
  const s = state.sprint;
  if (!s) {
    els.sprintCard.innerHTML = `
      <div class="sprint-head"><span>写作冲刺</span>
        <select class="sprint-min" aria-label="冲刺时长">
          <option value="15">15 分钟</option>
          <option value="25" selected>25 分钟</option>
          <option value="45">45 分钟</option>
        </select>
        <button class="mini-btn" data-sprint="start">开始</button>
      </div>
      <div class="sprint-note">按当前总字数计增量，结束后自动记账。</div>`;
    return;
  }
  const left = Math.max(0, s.minutes * 60000 - (Date.now() - s.startedAt));
  const mm = String(Math.floor(left / 60000)).padStart(2, '0');
  const ss = String(Math.floor((left % 60000) / 1000)).padStart(2, '0');
  const gained = Math.max(0, totalWords() - s.startWords);
  const pct = s.target ? Math.min(100, Math.round((gained / s.target) * 100)) : 0;
  els.sprintCard.innerHTML = `
    <div class="sprint-head"><span>冲刺中 · ${mm}:${ss}</span>
      <button class="mini-btn" data-sprint="stop">结束</button>
    </div>
    <div class="sprint-bar"><i style="width:${pct}%"></i></div>
    <div class="sprint-note">本次 <b>${fmt(gained)}</b> 字${s.target ? ' / 目标 ' + fmt(s.target) : ''}</div>`;
}

function startSprint(minutes) {
  stopSprint(false);
  const target = Number(state.bundle?.project?.dailyGoal) || Number(state.config?.targetChars) || 800;
  state.sprint = { minutes, startedAt: Date.now(), startWords: totalWords(), target };
  clearInterval(state.sprintTimer);
  state.sprintTimer = setInterval(() => {
    if (!state.sprint) return;
    renderSprint();
    if (Date.now() - state.sprint.startedAt >= state.sprint.minutes * 60000) finishSprint(true);
  }, 1000);
  renderSprint();
  els.editor?.focus();
  toast(`冲刺开始：${minutes} 分钟`);
}

async function finishSprint(completed) {
  const s = state.sprint;
  if (!s) return;
  const gained = Math.max(0, totalWords() - s.startWords);
  const minutes = Math.max(1, Math.round((Date.now() - s.startedAt) / 60000));
  state.sprint = null;
  clearInterval(state.sprintTimer);
  state.sprintTimer = null;
  const history = (state.bundle.project.sprints || []).slice();
  history.push({ date: dateKey(), minutes, words: gained, target: s.target, completed: !!completed });
  try {
    const { project } = await api('/api/projects/' + state.projectId, {
      method: 'PATCH', body: JSON.stringify({ sprints: history }),
    });
    state.bundle.project = project;
  } catch (e) { toast('冲刺记录保存失败：' + e.message, true); }
  renderSprint();
  renderLeftStats();
  toast(`冲刺结束：${minutes} 分钟写了 ${fmt(gained)} 字`, false);
}

function stopSprint(record = true) {
  clearInterval(state.sprintTimer);
  state.sprintTimer = null;
  if (record && state.sprint) finishSprint(false);
  else state.sprint = null;
  renderSprint();
}

/* ---------------- 沉浸写作 ---------------- */
function applyZenFont() {
  document.body.style.setProperty('--zen-font', state.zenFont + 'px');
  try { localStorage.setItem('inkweave.zenFont', String(state.zenFont)); } catch (e) { /* ignore */ }
}

function setZenFont(delta) {
  state.zenFont = Math.max(15, Math.min(30, state.zenFont + delta));
  applyZenFont();
}

function syncZen() {
  if (!els.zenBar) return;
  const ch = currentChapter();
  if (els.zenTitle) els.zenTitle.textContent = ch ? ch.title || '未命名章节' : '未选择章节';
  if (els.zenWords) els.zenWords.textContent = fmt(countWords(els.editor?.value || '')) + ' 字';
}

function toggleFocus(force) {
  const next = typeof force === 'boolean' ? force : !state.focus;
  if (next && state.reader) closeReader();
  state.focus = next;
  document.body.classList.toggle('focus-mode', next);
  els.zenBar?.classList.toggle('hidden', !next);
  if (els.focusBtn) els.focusBtn.textContent = next ? '退出沉浸' : '沉浸写';
  if (next) {
    if (state.qrOpen) quickRefOpen(false);
    applyZenFont();
    syncZen();
    els.editor?.focus();
  }
}

async function selectChapter(id) {
  if (id === state.currentChapterId) return;
  if (state.streaming) {
    toast('正在生成，先停止或等待完成再切章', true);
    return;
  }
  if (state.saving) {
    toast('正在保存，请稍候再切章', true);
    return;
  }
  if (state.dirty) await saveChapter();
  if (state.dirty) {
    toast('保存失败，未切换章节', true);
    return;
  }
  state.currentChapterId = id;
  state.dirty = false;
  state.deslop = null;
  state.audit = null;
  state.revision = null;
  state.auditOpening = null;
  renderLeft();
  renderEditor();
  if (state.tab === 'quality') renderRightPanel();
}

async function addChapter() {
  if (!state.projectId) return;
  if (state.streaming) {
    toast('正在生成，先停止或等待完成再新建章节', true);
    return;
  }
  if (state.saving) {
    toast('正在保存，请稍候再新建章节', true);
    return;
  }
  if (state.dirty) await saveChapter();
  if (state.dirty) {
    toast('保存失败，未新建章节', true);
    return;
  }
  const current = currentChapter();
  const { item } = await createItem('chapters', {
    title: '第' + (state.bundle.chapters.length + 1) + '章',
    volume: current?.volume || '卷一',
  });
  state.bundle.chapters.push(item);
  await selectChapter(item.id);
  renderLeft();
  els.chapterTitle.focus();
  els.chapterTitle.select();
}

async function moveChapter(id, dir) {
  if (state.streaming) {
    toast('正在生成，先停止或等待完成再移动章节', true);
    return;
  }
  if (state.saving) {
    toast('正在保存，请稍候再移动章节', true);
    return;
  }
  if (state.dirty) {
    await saveChapter();
    if (state.dirty) {
      toast('保存失败，未移动章节', true);
      return;
    }
  }
  const list = state.bundle.chapters;
  const i = list.findIndex((c) => c.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return;
  const a = list[i];
  const b = list[j];
  await patchItem('chapters', a.id, { order: b.order });
  await patchItem('chapters', b.id, { order: a.order });
  await reloadBundle();
}

async function reorderChapters(sourceId, targetId) {
  if (state.streaming) {
    toast('正在生成，先停止或等待完成再调整顺序', true);
    return;
  }
  if (state.saving) {
    toast('正在保存，请稍候再调整顺序', true);
    return;
  }
  if (state.dirty) {
    await saveChapter();
    if (state.dirty) {
      toast('保存失败，未调整顺序', true);
      return;
    }
  }
  const chapters = state.bundle.chapters;
  const from = chapters.findIndex((c) => c.id === sourceId);
  const to = chapters.findIndex((c) => c.id === targetId);
  if (from < 0 || to < 0 || from === to) return;
  if (chapters[from].volume !== chapters[to].volume) {
    toast('只能在同一卷内拖动排序', true);
    return;
  }
  const [moved] = chapters.splice(from, 1);
  chapters.splice(to, 0, moved);
  try {
    await api('/api/items/reorder', {
      method: 'POST',
      body: JSON.stringify({
        projectId: state.bundle.project.id,
        collection: 'chapters',
        ids: chapters.map((c) => c.id),
      }),
    });
    await reloadBundle();
    toast('章节顺序已更新');
  } catch (err) {
    toast('排序失败：' + err.message, true);
    await reloadBundle();
  }
}

async function removeChapter(id) {
  if (state.streaming) {
    toast('正在生成，先停止或等待完成再删章', true);
    return;
  }
  if (state.saving) {
    toast('正在保存，请稍候再删章', true);
    return;
  }
  const ch = state.bundle.chapters.find((c) => c.id === id);
  if (!confirm(`删除「${ch?.title || '这一章'}」？正文会一并删除，无法恢复。`)) return;
  await deleteItem('chapters', id);
  await reloadBundle();
  toast('章节已删除');
}

/* ---------------- editor ---------------- */
function renderEditor() {
  const ch = currentChapter();
  if (!ch || state.renderedChapterId !== ch.id) state.deslop = null;
  if (!ch || state.renderedChapterId !== ch.id) { state.audit = null; state.revision = null; }
  const disabled = !ch;
  [els.chapterTitle, els.chapterOutline, els.chapterSummary, els.editor, els.chapterStatus, els.chapterTarget,
    els.chapterLine, els.chapterPov].forEach((el) => { if (el) el.disabled = disabled; });
  if (!ch) {
    els.chapterTitle.value = '';
    els.chapterOutline.value = '';
    els.chapterSummary.value = '';
    els.editor.value = '';
    if (els.chapterTarget) els.chapterTarget.value = '';
    if (els.chapterLine) els.chapterLine.value = '';
    if (els.chapterPov) els.chapterPov.value = '';
    els.wordCount.textContent = '0 字';
    if (els.chapterProgress) els.chapterProgress.textContent = '';
    state.renderedChapterId = null;
    els.contractBtn.classList.remove('has-contract');
    syncCandidateDisplay();
    return;
  }
  els.chapterTitle.value = ch.title || '';
  els.chapterOutline.value = ch.outline || '';
  els.chapterSummary.value = ch.summary || '';
  els.editor.value = ch.content || '';
  els.chapterStatus.value = ch.status || 'draft';
  if (els.chapterTarget) els.chapterTarget.value = ch.targetChars || '';
  if (els.chapterLine) els.chapterLine.value = ch.line || '';
  if (els.chapterPov) els.chapterPov.value = ch.pov || '';
  fillDatalist(els.lineOptions, [...new Set((state.bundle?.chapters || []).map((c) => (c.line || '').trim()).filter(Boolean))]);
  fillDatalist(els.povOptions, [...new Set([...(state.bundle?.characters || []).map((c) => c.name || ''),
    ...(state.bundle?.chapters || []).map((c) => (c.pov || '').trim())].filter(Boolean))]);
  window.inkweaveRefreshCitations?.();
  els.outlineBox.open = false;
  els.outlineHint.textContent = ch.volume ? ' · ' + ch.volume : '';
  updateCounts();
  els.editor.scrollTop = 0;
  state.renderedChapterId = ch.id;
  els.contractBtn.classList.toggle('has-contract', contractExists(ch));
  syncCandidateDisplay();
}

function updateCounts() {
  const words = countWords(els.editor.value);
  els.wordCount.textContent = fmt(words) + ' 字';
  const target = Number(els.chapterTarget?.value) || 0;
  if (els.chapterProgress) {
    if (!target) {
      els.chapterProgress.textContent = '';
    } else {
      const pct = Math.min(100, Math.round((words / target) * 100));
      els.chapterProgress.textContent = `${pct}% · ${words >= target ? '已达标' : '还差 ' + fmt(target - words) + ' 字'}`;
      els.chapterProgress.classList.toggle('done', words >= target);
    }
  }
  if (state.focus) syncZen();
}

async function saveChapterTarget() {
  const ch = currentChapter();
  if (!ch) return;
  const value = Math.max(0, Number(els.chapterTarget.value) || 0);
  if ((ch.targetChars || 0) === value) { updateCounts(); return; }
  try {
    const { item } = await api(`/api/items/chapters/${ch.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ targetChars: value, baseRev: Number(ch.rev || 0) }),
    });
    Object.assign(ch, item);
    updateCounts();
  } catch (e) { toast('目标字数保存失败：' + e.message, true); }
}

function markDirty(immediate = false) {
  state.dirty = true;
  state.editVersion += 1;
  setSaveState('未保存');
  clearTimeout(state.saveTimer);
  if (immediate) saveChapter();
  else state.saveTimer = setTimeout(saveChapter, 900);
}

function setSaveState(text, dirty = false) {
  els.saveState.textContent = text;
  els.saveState.classList.toggle('dirty', dirty);
}

function chapterPayload(ch) {
  return {
    title: els.chapterTitle.value,
    content: els.editor.value,
    outline: els.chapterOutline.value,
    summary: els.chapterSummary.value,
    status: els.chapterStatus.value,
    targetChars: Math.max(0, Number(els.chapterTarget?.value) || 0),
    line: (els.chapterLine?.value || '').trim(),
    pov: (els.chapterPov?.value || '').trim(),
    baseRev: Number(ch.rev || 0),
  };
}

async function sendChapterPatch(ch, payload) {
  const res = await fetch(`/api/items/chapters/${ch.id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  let data = {};
  try { data = await res.json(); } catch (e) { /* ignore */ }
  return { res, data };
}

function refreshChapterListItem(ch) {
  renderLeftStats();
  updateLocalHistory();
  if (state.tab === 'project') renderWritingStats();
  const item = els.chapterList.querySelector(`.chapter-item[data-id="${ch.id}"] [data-wc]`);
  if (item) item.textContent = fmt(countWords(ch.content || '')) + ' 字';
  const ciTitle = els.chapterList.querySelector(`.chapter-item[data-id="${ch.id}"] .ci-title`);
  if (ciTitle) ciTitle.textContent = ch.title || '未命名';
}

function resolveChapterConflict(serverItem) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (value) => {
      if (!settled) { settled = true; resolve(value); }
    };
    showModal({
      title: '保存冲突',
      body: `<div class="form-hint">这一章已在其他窗口被修改（服务器版本 rev ${serverItem.rev ?? '?'}，更新于 ${esc(serverItem.updatedAt || '')}）。</div>
        <div class="form-hint">「载入服务器版本」会丢弃你当前未保存的修改；「保留我的修改」会覆盖服务器版本。</div>`,
      actionsHtml: '<button class="ghost-btn" data-load>载入服务器版本</button><button class="primary-btn" data-overwrite>保留我的修改</button>',
      cancelLabel: '稍后处理',
      onMount(root, close) {
        $('[data-load]', root).addEventListener('click', () => { done('loaded'); close(); });
        $('[data-overwrite]', root).addEventListener('click', () => { done('overwritten'); close(); });
      },
      onClose: () => done('cancel'),
    });
  });
}

async function saveChapter() {
  const ch = currentChapter();
  if (!ch || !state.dirty) return;
  if (state.saving) { state.saveQueued = true; return; }
  state.saving = true;
  const chapterId = ch.id;
  const version = state.editVersion;
  setSaveState('保存中…');
  const payload = chapterPayload(ch);
  try {
    const { res, data } = await sendChapterPatch(ch, payload);
    if (res.status === 409) {
      state.saveQueued = false;
      setSaveState('保存冲突', true);
      const serverItem = data.item || {};
      const choice = await resolveChapterConflict(serverItem);
      if (choice === 'loaded') {
        Object.assign(ch, serverItem);
        state.dirty = false;
        renderEditor();
        refreshChapterListItem(ch);
        setSaveState('已载入服务器版本');
        toast('已载入服务器版本');
      } else if (choice === 'overwritten') {
        const latest = chapterPayload(ch);
        latest.baseRev = Number(serverItem.rev ?? ch.rev ?? 0);
        latest.force = true;
        const forced = await sendChapterPatch(ch, latest);
        if (!forced.res.ok) throw new Error(forced.data.error || '覆盖失败');
        Object.assign(ch, forced.data.item);
        state.dirty = false;
        refreshChapterListItem(ch);
        setSaveState('已保存（覆盖） ' + nowTime());
        toast('已用本地版本覆盖');
      } else {
        state.dirty = true;
        setSaveState('未保存（冲突）', true);
      }
      return;
    }
    if (!res.ok) throw new Error(data.error || '保存失败');
    Object.assign(ch, data.item);
    if (state.currentChapterId === chapterId && state.editVersion === version) {
      state.dirty = false;
      setSaveState('已保存 ' + nowTime());
    } else if (state.currentChapterId === chapterId) {
      // 保存期间又有输入：保留 dirty，finally 里继续保存
      state.dirty = true;
      state.saveQueued = true;
      setSaveState('未保存', true);
    }
    refreshChapterListItem(ch);
  } catch (e) {
    setSaveState('保存失败', true);
    toast('保存失败：' + e.message, true);
  } finally {
    state.saving = false;
    if (state.saveQueued) {
      state.saveQueued = false;
      await saveChapter();
    }
  }
}

function updateCursor() {
  const ta = els.editor;
  const upto = ta.value.slice(0, ta.selectionStart);
  const line = upto.split('\n').length;
  const col = upto.length - upto.lastIndexOf('\n');
  els.cursorPos.textContent = `第 ${line} 行 · 第 ${col} 列`;
}

/* ---------------- right panel ---------------- */
function renderRightPanel() {
  $$('#tabs .tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === state.tab));
  $$('.panel').forEach((p) => p.classList.toggle('active', p.id === 'panel-' + state.tab));
  if (state.tab === 'characters') renderCharacters();
  else if (state.tab === 'quality') renderQuality();
  else if (state.tab === 'audit') renderAudit();
  else if (state.tab === 'continuity') renderLedger();
  else if (state.tab === 'lore') renderLore();
  else if (state.tab === 'materials') {
    renderMaterials();
    if (!state.library) loadLibrary();
  }
  else if (state.tab === 'foreshadows') renderForeshadows();
  else if (state.tab === 'timeline') renderTimeline();
  else if (state.tab === 'outline') renderOutline();
  else if (state.tab === 'project') renderProjectPanel();
  else if (state.tab === 'deconstruct') renderDeconstruct();
}

function switchTab(tab) {
  state.tab = tab;
  renderRightPanel();
  if (tab === 'quality' && !state.deslop && !state.deslopBusy && currentChapter()?.content?.trim()) {
    scanDeslop();
  }
  if (tab === 'audit' && !state.audit && !state.auditBusy && currentChapter()?.content?.trim()) {
    runAudit(false);
  }
}

function emptyCard(title, hint, addLabel, coll) {
  return `<div class="empty-state"><strong>${esc(title)}</strong>${esc(hint)}<br><br><button class="mini-btn" data-add="${coll}">${esc(addLabel)}</button></div>`;
}

const REL_COLORS = {
  '亲属': '#c9a227', '盟友': '#6fa8a0', '敌对': '#c96a6a', '师徒': '#8fa1b5',
  '恋人': '#c98ab0', '上下级': '#9b8f7a', '其他': '#5d636a',
};

function relationEdges() {
  const chars = state.bundle.characters || [];
  const byId = new Map(chars.map((c) => [c.id, c]));
  const map = new Map();
  chars.forEach((c) => {
    (c.relations || []).forEach((r) => {
      const target = byId.get(r.targetId);
      if (!target) return;
      const key = [c.id, target.id].sort().join('|');
      const strength = Number(r.strength) || 3;
      if (!map.has(key)) {
        map.set(key, {
          a: c, b: target, types: new Set([r.type || '其他']),
          strength, notes: r.note ? [r.note] : [],
        });
      } else {
        const e = map.get(key);
        e.types.add(r.type || '其他');
        e.strength = Math.max(e.strength, strength);
        if (r.note) e.notes.push(r.note);
      }
    });
  });
  return [...map.values()];
}

function layoutRelations(nodes, edges, W, H) {
  const n = nodes.length;
  const radius = Math.min(W, H) * 0.3;
  const pts = nodes.map((_, i) => ({
    x: W / 2 + radius * Math.cos((i / n) * Math.PI * 2 - Math.PI / 2),
    y: H / 2 + radius * Math.sin((i / n) * Math.PI * 2 - Math.PI / 2),
  }));
  const index = new Map(nodes.map((node, i) => [node.id, i]));
  const k = Math.sqrt((W * H) / n) * 0.7;
  for (let iter = 0; iter < 140; iter += 1) {
    const disp = pts.map(() => ({ x: 0, y: 0 }));
    for (let i = 0; i < n; i += 1) {
      for (let j = i + 1; j < n; j += 1) {
        const dx = pts[i].x - pts[j].x;
        const dy = pts[i].y - pts[j].y;
        const d = Math.hypot(dx, dy) || 0.01;
        const f = (k * k) / d;
        const ux = dx / d;
        const uy = dy / d;
        disp[i].x += ux * f; disp[i].y += uy * f;
        disp[j].x -= ux * f; disp[j].y -= uy * f;
      }
    }
    edges.forEach((e) => {
      const i = index.get(e.a.id);
      const j = index.get(e.b.id);
      if (i === undefined || j === undefined) return;
      const dx = pts[i].x - pts[j].x;
      const dy = pts[i].y - pts[j].y;
      const d = Math.hypot(dx, dy) || 0.01;
      const f = (d * d) / k;
      const ux = dx / d;
      const uy = dy / d;
      disp[i].x -= ux * f; disp[i].y -= uy * f;
      disp[j].x += ux * f; disp[j].y += uy * f;
    });
    const temp = Math.max(0.5, 14 * (1 - iter / 140));
    for (let i = 0; i < n; i += 1) {
      disp[i].x += (W / 2 - pts[i].x) * 0.03;
      disp[i].y += (H / 2 - pts[i].y) * 0.03;
      const d = Math.hypot(disp[i].x, disp[i].y) || 1;
      const limited = Math.min(d, temp);
      pts[i].x += (disp[i].x / d) * limited;
      pts[i].y += (disp[i].y / d) * limited;
      pts[i].x = Math.max(38, Math.min(W - 38, pts[i].x));
      pts[i].y = Math.max(28, Math.min(H - 44, pts[i].y));
    }
  }
  return pts;
}

function renderRelationsGraph(nodes, edges) {
  const W = 360;
  const H = 300;
  const pts = layoutRelations(nodes, edges, W, H);
  const pos = new Map(nodes.map((c, i) => [c.id, pts[i]]));
  const edgeSvg = edges.map((e) => {
    const p1 = pos.get(e.a.id);
    const p2 = pos.get(e.b.id);
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const len = Math.hypot(dx, dy) || 1;
    const x1 = p1.x + (dx / len) * 21;
    const y1 = p1.y + (dy / len) * 21;
    const x2 = p2.x - (dx / len) * 21;
    const y2 = p2.y - (dy / len) * 21;
    const type = [...e.types][0] || '其他';
    const color = REL_COLORS[type] || REL_COLORS['其他'];
    const label = `${e.a.name} ↔ ${e.b.name}｜${[...e.types].join(' / ')}｜强度 ${e.strength}${e.notes.length ? '｜' + e.notes.join('；') : ''}`;
    return `<g class="rel-edge"><title>${esc(label)}</title>
      <line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}"
        stroke="${color}" stroke-width="${(1 + e.strength * 0.55).toFixed(1)}" opacity="0.5" stroke-linecap="round"/></g>`;
  }).join('');
  const nodeSvg = nodes.map((c) => {
    const p = pos.get(c.id);
    return `<g class="rel-node" data-char-id="${c.id}" transform="translate(${p.x.toFixed(1)},${p.y.toFixed(1)})">
      <circle r="19" fill="${esc(c.color || '#c9a227')}" stroke="rgba(255,255,255,.12)"/>
      <text class="rel-initial" y="4" text-anchor="middle">${esc((c.name || '?').slice(0, 1))}</text>
      <text class="rel-name" y="35" text-anchor="middle">${esc((c.name || '').slice(0, 6))}</text>
    </g>`;
  }).join('');
  return `<div class="rel-graph">
    <div class="rel-graph-head"><strong>人物关系</strong><span>${edges.length} 条连线 · 线宽表示强度</span></div>
    <svg viewBox="0 0 ${W} ${H}" class="rel-svg" role="img" aria-label="人物关系图">${edgeSvg}${nodeSvg}</svg>
  </div>`;
}

function renderCharacters() {
  const list = state.bundle.characters;
  if (!list.length) {
    els.characterList.innerHTML = emptyCard('还没有人物卡', '至少给主角一张卡，AI 才知道谁在说话。', '＋ 新建人物', 'characters');
    return;
  }
  const edges = relationEdges();
  const graph = edges.length
    ? renderRelationsGraph(list, edges)
    : (list.length >= 2
      ? '<div class="rel-graph rel-graph-empty"><strong>还没有关系连线</strong><span>点击任意人物卡，在「人物关系」里添加；连线会实时出现在这里。</span></div>'
      : '');
  const cards = list.map((c) => `
    <div class="card" data-id="${c.id}" data-coll="characters" style="border-left:3px solid ${esc(c.color || '#c9a227')}">
      <div class="card-head">
        <span class="card-name">${esc(c.name || '未命名')}</span>
        <span class="card-role">${esc(c.role || '配角')}</span>
      </div>
      <div class="card-desc">${esc(c.personality || c.identity || '')}</div>
      <div class="card-tags">
        ${c.goal ? `<span class="tag">目标 · ${esc(c.goal).slice(0, 18)}</span>` : ''}
        ${c.secret ? '<span class="tag gold">有秘密</span>' : ''}
        ${c.speech ? `<span class="tag">口吻 · ${esc(c.speech).slice(0, 14)}</span>` : ''}
        ${(c.relations || []).length ? `<span class="tag gold">${(c.relations || []).length} 条关系</span>` : ''}
      </div>
    </div>`).join('');

  const chapter = currentChapter();
  let stateHtml = '';
  if (chapter) {
    const states = chapter.states || [];
    const rows = list.map((c) => {
      const st = states.find((s) => s.characterId === c.id);
      const bits = st
        ? [st.location, st.condition, st.knowledge, st.goal].filter(Boolean).join(' · ')
        : '';
      return `<div class="state-row">
        <span class="state-name">${esc(c.name || '未命名')}</span>
        <span class="state-text" title="${esc(bits || '未记录')}">${bits ? esc(bits) : '未记录'}</span>
        <button class="mini-btn" data-state-edit="${c.id}">${st ? '编辑' : '记录'}</button>
      </div>`;
    }).join('');
    stateHtml = `<div class="state-block">
      <div class="state-head">
        <strong>本章人物状态</strong>
        <div class="state-head-right">
          <span>${esc(chapter.title || '')} · 会进入上下文</span>
          <button class="mini-btn" data-state-suggest>自动结算</button>
        </div>
      </div>
      ${rows}
    </div>`;
  }

  els.characterList.innerHTML = graph + stateHtml + cards;
}

function renderLore() {
  const all = state.bundle.lore;
  const cats = ['全部', ...new Set(all.map((l) => l.category).filter(Boolean))];
  els.loreFilters.innerHTML = cats.map((c) =>
    `<button class="chip ${c === state.loreFilter ? 'active' : ''}" data-cat="${esc(c)}">${esc(c)}</button>`).join('');
  const list = state.loreFilter === '全部' ? all : all.filter((l) => l.category === state.loreFilter);
  if (!list.length) {
    els.loreList.innerHTML = emptyCard('设定库是空的', '规则、地点、物品、势力——被关键词命中的词条才会进入上下文。', '＋ 新建词条', 'lore');
    return;
  }
  els.loreList.innerHTML = list.map((l) => `
    <div class="card" data-id="${l.id}" data-coll="lore">
      <div class="card-head">
        <span class="card-name">${esc(l.title || '未命名词条')}</span>
        <span class="card-role">${esc(l.category || '其他')}</span>
        ${l.alwaysOn ? '<span class="tag gold">常驻</span>' : ''}
      </div>
      <div class="card-desc">${esc(l.content || '')}</div>
      <div class="card-tags">${(l.keywords || []).map((k) => `<span class="tag">${esc(k)}</span>`).join('')}
        ${(l.secondaryKeys || []).length ? `<span class="tag">副键 ${esc(l.secondaryKeys.join('+'))}</span>` : ''}
        ${l.useRegex ? '<span class="tag gold">正则</span>' : ''}
        ${l.stickyChapters ? `<span class="tag">粘性 ${l.stickyChapters} 章</span>` : ''}
        ${l.group ? `<span class="tag">组 ${esc(l.group)}</span>` : ''}
      </div>
    </div>`).join('');
}

const FS_LABEL = { planned: '计划中', planted: '已埋设', paid: '已回收', dropped: '已废弃' };

function chapterTitleById(id) {
  const c = (state.bundle.chapters || []).find((x) => x.id === id);
  return c ? c.title : '';
}

function foreshadowPositions(f) {
  const chapters = state.bundle.chapters || [];
  const byId = new Map(chapters.map((c, i) => [c.id, i]));
  const byTitle = (text) => {
    if (!text) return -1;
    const exact = chapters.findIndex((c) => c.title === text);
    if (exact >= 0) return exact;
    return chapters.findIndex((c) => c.title.includes(text) || text.includes(c.title));
  };
  let s = -1;
  let p = -1;
  if (f.setupChapterId && byId.has(f.setupChapterId)) s = byId.get(f.setupChapterId);
  else s = byTitle(f.plantedChapter);
  if (f.payoffChapterId && byId.has(f.payoffChapterId)) p = byId.get(f.payoffChapterId);
  else p = byTitle(f.payoffChapter);
  return { s, p };
}

function renderForeshadowTimeline(list) {
  const chapters = state.bundle.chapters || [];
  if (chapters.length < 2) return '';
  const n = chapters.length;
  const pos = (i) => (n <= 1 ? 50 : 5 + (i / (n - 1)) * 90);
  const curIdx = chapters.findIndex((c) => c.id === state.currentChapterId);
  const rows = list
    .map((f) => ({ f, ...foreshadowPositions(f) }))
    .filter((r) => r.s >= 0 || r.p >= 0);
  const isOverdue = (r) => r.p >= 0 && r.p <= curIdx && !['paid', 'dropped'].includes(r.f.status);
  const overdue = rows.filter(isOverdue).length;

  let html = `<div class="fs-timeline"><div class="fs-tl-inner" style="min-width:${Math.max(320, 104 + n * 52)}px">`;
  if (overdue) html += `<div class="fs-tl-warn">⚠ ${overdue} 条伏笔已到期未回收</div>`;
  html += `<div class="fs-tl-row fs-tl-axis-row"><div class="fs-tl-label">章节</div><div class="fs-tl-track">`
    + chapters.map((c, i) => `<span class="fs-tl-tick" style="left:${pos(i)}%" title="${esc(c.title)}">${i + 1}</span>`).join('')
    + '</div></div>';

  if (!rows.length) {
    html += '<div class="fs-tl-empty">还没有关联章节的伏笔。编辑伏笔，选择「埋设章」「回收章」，这里就会画出时间线。</div>';
  }
  for (const r of rows) {
    const late = isOverdue(r);
    const left = r.s >= 0 && r.p >= 0 ? Math.min(r.s, r.p) : -1;
    const width = r.s >= 0 && r.p >= 0 ? Math.abs(pos(r.p) - pos(r.s)) : 0;
    const status = r.f.status || 'planned';
    html += `<div class="fs-tl-row ${late ? 'overdue' : ''}" data-fs-id="${r.f.id}">
      <div class="fs-tl-label" title="${esc(r.f.title)}">${esc(r.f.title)}</div>
      <div class="fs-tl-track">
        ${left >= 0 && width > 0.5 ? `<div class="fs-tl-line" style="left:${pos(left)}%;width:${width}%"></div>` : ''}
        ${r.s >= 0 ? `<span class="fs-tl-dot setup ${status}" style="left:${pos(r.s)}%" title="埋设：${esc(chapters[r.s].title)}"></span>` : ''}
        ${r.p >= 0 ? `<span class="fs-tl-dot payoff ${status} ${late ? 'overdue' : ''}" style="left:${pos(r.p)}%" title="回收：${esc(chapters[r.p].title)}"></span>` : ''}
      </div>
    </div>`;
  }
  html += '</div></div>';
  return html;
}

function renderForeshadows() {
  const list = state.bundle.foreshadows;
  const chapters = state.bundle.chapters || [];
  const curIdx = chapters.findIndex((c) => c.id === state.currentChapterId);
  const pending = list.filter((f) => f.status !== 'paid' && f.status !== 'dropped').length;
  const overdue = list.filter((f) => {
    const p = foreshadowPositions(f).p;
    return p >= 0 && p <= curIdx && !['paid', 'dropped'].includes(f.status);
  }).length;
  els.foreshadowSummary.textContent = `${list.length} 条 · ${pending} 条待收`
    + (overdue ? ` · ${overdue} 条逾期` : '');
  if (!list.length) {
    els.foreshadowList.innerHTML = emptyCard('伏笔台账是空的', '埋下的钩子要有人记得收。这里就是那个记账本。', '＋ 记一笔伏笔', 'foreshadows');
    return;
  }
  const cards = list.map((f) => {
    const setupLabel = chapterTitleById(f.setupChapterId) || f.plantedChapter;
    const payoffLabel = chapterTitleById(f.payoffChapterId) || f.payoffChapter;
    return `
    <div class="card" data-id="${f.id}" data-coll="foreshadows">
      <div class="card-head">
        <span class="card-name">${esc(f.title || '未命名伏笔')}</span>
        <span class="fs-status fs-${esc(f.status || 'planned')}">${esc(FS_LABEL[f.status] || '计划中')}</span>
      </div>
      <div class="fs-flow"><span class="arrow">埋</span>${esc(f.setup || '—')}</div>
      <div class="fs-flow"><span class="arrow">收</span>${esc(f.payoff || '—')}</div>
      <div class="card-tags">
        ${setupLabel ? `<span class="tag">${esc(setupLabel)}</span>` : ''}
        ${payoffLabel ? `<span class="tag gold">回收 · ${esc(payoffLabel)}</span>` : ''}
      </div>
    </div>`;
  }).join('');
  els.foreshadowList.innerHTML = renderForeshadowTimeline(list) + cards;
}

const EVENT_KINDS = ['事件', '转折', '伏笔', '日常', '战斗', '感情'];

function sortedTimeline() {
  const list = [...(state.bundle.timeline || [])];
  const chapters = state.bundle.chapters || [];
  const byId = new Map(chapters.map((c) => [c.id, c]));
  if (state.timelineView === 'reading') {
    return list.sort((a, b) => {
      const oa = byId.get(a.chapterId)?.order ?? 99999;
      const ob = byId.get(b.chapterId)?.order ?? 99999;
      return oa - ob || (a.order || 0) - (b.order || 0);
    });
  }
  return list.sort((a, b) => (a.order || 0) - (b.order || 0));
}

function renderTimeline() {
  const all = sortedTimeline();
  const chapters = state.bundle.chapters || [];
  const byId = new Map(chapters.map((c) => [c.id, c]));
  const curOrder = currentChapter()?.order || 0;
  els.timelineInfo.textContent = `${all.length} 个事件 · ${state.timelineView === 'story' ? '按故事时序' : '按阅读顺序'}`;
  $$('#timelineViews .chip').forEach((c) => c.classList.toggle('active', c.dataset.view === state.timelineView));
  if (!all.length) {
    els.timelineList.innerHTML = emptyCard(
      '时间线还是空的',
      '把“故事里第几天发生了什么”记下来。写后续章节时，墨织只会带上已经发生的事件。',
      '＋ 记一个事件', 'timeline');
    return;
  }
  els.timelineList.innerHTML = all.map((e) => {
    const chapter = byId.get(e.chapterId);
    const future = chapter && chapter.order > curOrder;
    const stars = '★'.repeat(Math.max(1, Math.min(3, Number(e.importance) || 2)));
    return `
      <div class="tl-card ${future ? 'future' : ''}" data-id="${e.id}" data-coll="timeline">
        <div class="tl-dot ${esc(e.kind || '事件')}"></div>
        <div class="tl-body">
          <div class="tl-head">
            <span class="tl-time">${esc(e.storyTime || '时间未定')}</span>
            <span class="tl-title">${esc(e.title || '未命名事件')}</span>
            <span class="tl-star" title="重要性">${stars}</span>
          </div>
          ${e.summary ? `<div class="tl-sum">${esc(e.summary)}</div>` : ''}
          <div class="tl-meta">
            <span class="tag">${esc(e.kind || '事件')}</span>
            <span class="tag ${future ? 'warn' : ''}">${chapter ? esc(chapter.title) : '未挂章'}</span>
            ${(e.characters || []).map((n) => `<span class="tag">${esc(n)}</span>`).join('')}
          </div>
        </div>
        ${state.timelineView === 'story' ? `<div class="tl-move">
          <button data-move="up" title="提前">↑</button>
          <button data-move="down" title="推后">↓</button>
        </div>` : ''}
      </div>`;
  }).join('');
}

async function moveTimeline(id, dir) {
  const list = sortedTimeline();
  const index = list.findIndex((e) => e.id === id);
  const swap = dir === 'up' ? index - 1 : index + 1;
  if (index < 0 || swap < 0 || swap >= list.length) return;
  [list[index], list[swap]] = [list[swap], list[index]];
  try {
    await api('/api/items/reorder', {
      method: 'POST',
      body: JSON.stringify({ collection: 'timeline', projectId: state.projectId, ids: list.map((e) => e.id) }),
    });
    await reloadBundle();
    renderTimeline();
  } catch (e) { toast('排序失败：' + e.message, true); }
}

function timelineFields() {
  const chapterOptions = [{ value: '', label: '（未挂章）' }].concat(
    (state.bundle.chapters || []).map((c) => ({ value: c.id, label: `${c.order}. ${c.title}` })));
  return [
    { name: 'title', label: '事件' },
    { name: 'storyTime', label: '故事内时间', placeholder: '如：第三年·春 / 子时三刻' },
    { name: 'kind', label: '类型', type: 'select', options: EVENT_KINDS },
    { name: 'chapterId', label: '对应章节（决定何时进入上下文）', type: 'select', options: chapterOptions },
    { name: 'importance', label: '重要性（1–3）', type: 'number', min: 1, max: 3 },
    { name: 'characters', label: '涉及人物（逗号分隔）' },
    { name: 'summary', label: '发生了什么', type: 'textarea', full: true, rows: 3 },
  ];
}

function editTimeline(event) {
  const values = event
    ? { ...event, characters: (event.characters || []).join('，') }
    : { kind: '事件', importance: 2, chapterId: state.currentChapterId || '' };
  formModal({
    title: event ? '编辑事件 · ' + (event.title || '') : '记一个故事事件',
    fields: timelineFields(),
    values,
    onSubmit: async (data) => {
      if (!data.title) throw new Error('请填写事件名');
      data.characters = String(data.characters || '').split(/[,，、\s]+/).map((s) => s.trim()).filter(Boolean);
      data.importance = Math.max(1, Math.min(3, Number(data.importance) || 2));
      if (event) await patchItem('timeline', event.id, data);
      else await createItem('timeline', data);
      await reloadBundle();
      toast('时间线已更新');
    },
    onDelete: event ? async () => { await deleteItem('timeline', event.id); await reloadBundle(); toast('事件已删除'); } : null,
  });
}

function renderOutline() {
  const list = state.bundle.outline || [];
  const vols = state.bundle.volumes || [];
  const groups = [
    { level: 'volume', label: '卷' },
    { level: 'arc', label: '弧' },
    { level: 'beat', label: '节拍' },
  ];
  let html = groups.map((g) => {
    const items = list.filter((o) => (o.level || 'beat') === g.level);
    if (!items.length) return '';
    return `<div class="outline-group">
      <div class="outline-group-label">${g.label}</div>
      ${items.map((o) => `
        <div class="outline-node ${g.level}" data-id="${o.id}" data-coll="outline">
          <div class="on-title">${esc(o.title || '未命名')}</div>
          ${o.summary ? `<div class="on-sum">${esc(o.summary)}</div>` : ''}
        </div>`).join('')}
    </div>`;
  }).join('');

  if (!html) {
    html = emptyCard('还没有大纲', '卷 → 弧 → 节拍。先写一句“这一卷要发生什么”。', '＋ 新建节点', 'outline');
  }
  if (vols.length) {
    html += `<div class="outline-group">
      <div class="outline-group-label">卷回顾</div>
      ${vols.map((v) => `
        <div class="vol-card" data-vol="${v.id}">
          <div class="vol-name">${esc(v.volume || '未命名卷')}</div>
          <div class="vol-sum">${esc(v.summary || '')}</div>
        </div>`).join('')}
    </div>`;
  }
  els.outlineList.innerHTML = html;
}

function renderProjectPanel() {
  const p = state.bundle.project;
  els.pjTitle.value = p.title || '';
  els.pjGenre.value = p.genre || '';
  els.pjLogline.value = p.logline || '';
  els.pjStyle.value = p.styleGuide || '';
  els.pjStyleSamples.value = p.styleBible?.samples || '';
  if (els.pjTargetWords) els.pjTargetWords.value = p.targetWords || '';
  if (els.pjDailyGoal) els.pjDailyGoal.value = p.dailyGoal || '';
  renderStyleReport(p);
  const s = state.bundle.stats;
  const data = [
    ['总字数', fmt(s.words)], ['章节', s.chapters], ['已完成', s.done],
    ['人物', s.characters], ['设定', s.lore], ['时间线', s.timeline ?? 0], ['待收伏笔', s.pendingForeshadows],
  ];
  els.statsGrid.innerHTML = data.map(([k, v]) => `<div class="stat"><b>${v}</b><span>${k}</span></div>`).join('');
  renderWritingStats();
  renderUsage();
}

function renderUsage() {
  if (!els.usageCard) return;
  const u = state.bundle?.usage || state.usage;
  if (!u) { els.usageCard.innerHTML = ''; return; }
  const today = u.days?.[dateKey()] || { prompt: 0, completion: 0, calls: 0 };
  const todayTokens = (today.prompt || 0) + (today.completion || 0);
  const cost = Number(u.cost || 0);
  els.usageCard.innerHTML = `
    <div class="usage-head"><strong>AI 用量</strong>
      <span class="panel-note">${u.priced ? '按设置单价估算' : '未设单价，只记 token'}</span>
    </div>
    <div class="usage-grid">
      <div class="usage-item"><b>${fmt(u.total || 0)}</b><span>累计 tokens</span></div>
      <div class="usage-item"><b>${fmt(todayTokens)}</b><span>今日 tokens</span></div>
      <div class="usage-item"><b>${fmt(u.calls || 0)}</b><span>调用次数</span></div>
      <div class="usage-item"><b>${u.priced ? '¥' + cost.toFixed(2) : '—'}</b><span>估算花费</span></div>
    </div>
    ${u.demoCalls ? `<div class="usage-note">演示引擎调用 ${u.demoCalls} 次，不计入 token 账本。</div>` : ''}
    <div class="usage-foot">
      <span class="panel-note">${u.recent?.length ? '最近：' + esc(u.recent[u.recent.length - 1].task || '生成') + ' · ' + fmt((u.recent[u.recent.length - 1].prompt || 0) + (u.recent[u.recent.length - 1].completion || 0)) + ' tokens' + (u.recent[u.recent.length - 1].estimated ? '（估）' : '') : '还没有真实模型调用'}</span>
      <button class="ghost-btn small" data-usage-clear>清空账本</button>
    </div>`;
}

async function refreshUsage() {
  try {
    const u = await api('/api/usage?projectId=' + state.projectId);
    state.usage = u;
    if (state.bundle) state.bundle.usage = u;
    if (state.tab === 'project') renderUsage();
  } catch (e) { /* 账本刷新失败不影响写作 */ }
}

function localDateStr() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function updateLocalHistory() {
  const chapters = state.bundle?.chapters || [];
  const total = chapters.reduce((sum, c) => sum + countWords(c.content), 0);
  const project = state.bundle?.project;
  if (!project) return;
  const history = project.history || (project.history = []);
  const today = localDateStr();
  if (history.length && history[history.length - 1].date === today) {
    history[history.length - 1].words = total;
  } else {
    history.push({ date: today, words: total });
    project.history = history.slice(-365);
  }
}

function renderWritingStats() {
  const el = document.getElementById('writingStats');
  if (!el) return;
  const history = (state.bundle.project.history || []).slice(-14);
  if (!history.length) {
    el.innerHTML = '<div class="ws-head"><strong>写作节奏</strong><span>写下第一段后，这里会出现每日字数</span></div>';
    return;
  }
  const deltas = history.map((h, i) => Math.max(0, (h.words || 0) - (i === 0 ? 0 : history[i - 1].words || 0)));
  const max = Math.max(1, ...deltas);
  const today = localDateStr();
  const todayWords = history[history.length - 1].date === today ? deltas[deltas.length - 1] : 0;
  let streak = 0;
  for (let i = deltas.length - 1; i >= 0 && deltas[i] > 0; i -= 1) streak += 1;
  const weekTotal = deltas.slice(-7).reduce((a, b) => a + b, 0);

  const bars = history.map((h, i) => {
    const px = deltas[i] > 0 ? Math.max(4, Math.round((deltas[i] / max) * 62)) : 2;
    return `<div class="ws-col">
      <div class="ws-tip">${esc(h.date)} · +${fmt(deltas[i])} 字</div>
      <div class="ws-bar ${deltas[i] ? '' : 'zero'}" style="height:${px}px"></div>
      <span class="ws-label">${esc(h.date.slice(5))}</span>
    </div>`;
  }).join('');

  el.innerHTML = `
    <div class="ws-head">
      <strong>写作节奏</strong>
      <span>今日 ${fmt(todayWords)} 字 · 连续 ${streak} 天 · 近 7 日 ${fmt(weekTotal)} 字</span>
    </div>
    ${bookProgressHtml()}
    <div class="ws-chart">${bars}</div>`;
}

function bookProgressHtml() {
  const target = Number(state.bundle?.project?.targetWords) || 0;
  if (!target) return '';
  const words = state.bundle.stats?.words || 0;
  const pct = Math.min(100, Math.round((words / target) * 100));
  return `<div class="book-progress"><div class="bp-head"><span>全书进度</span><b>${pct}%</b></div>
    <i><b style="width:${pct}%"></b></i>
    <div class="bp-note">${fmt(words)} / ${fmt(target)} 字 · 还差 ${fmt(Math.max(0, target - words))} 字</div></div>`;
}

/* ---------------- material library ---------------- */
function materialCard(item, mine) {
  const brief = (item.content || '').replace(/\n+/g, ' ').slice(0, 110);
  return `<div class="card mat-card" data-mat-id="${item.id}" data-mat-mine="${mine ? 1 : 0}">
    <div class="card-head">
      <span class="card-name">${esc(item.title || '未命名素材')}</span>
      <span class="card-role">${esc(item.category || '素材')}</span>
    </div>
    <div class="card-desc">${esc(brief)}</div>
    <div class="card-tags">
      ${(item.tags || []).slice(0, 4).map((t) => `<span class="tag">${esc(t)}</span>`).join('')}
    </div>
  </div>`;
}

async function loadLibrary() {
  try {
    const category = state.matCategory === '我的素材' ? '全部' : state.matCategory;
    const params = new URLSearchParams({ q: state.matQuery, category, limit: '1000' });
    state.library = await api('/api/library?' + params.toString());
  } catch (e) {
    toast('资料库加载失败：' + e.message, true);
    state.library = state.library || { items: [], categories: {}, sources: [], libraryTotal: 0 };
  }
  renderMaterials();
}

function renderMaterials() {
  const mineAll = state.bundle?.materials || [];
  const library = state.library;
  if (!library) {
    els.matChips.innerHTML = '';
    els.matList.innerHTML = '<div class="empty-state">正在加载资料库…</div>';
    els.matCount.textContent = '';
    return;
  }

  const categories = library.categories || {};
  const chips = ['全部', ...Object.keys(categories), '我的素材'];
  els.matChips.innerHTML = chips.map((name) => {
    const count = name === '全部'
      ? (library.libraryTotal || 0)
      : (name === '我的素材' ? mineAll.length : (categories[name] || 0));
    return `<button class="chip ${name === state.matCategory ? 'active' : ''}" data-mat-cat="${esc(name)}">${esc(name)} ${count}</button>`;
  }).join('');

  const query = state.matQuery.trim().toLowerCase();
  let items;
  if (state.matCategory === '我的素材') {
    items = mineAll.filter((m) => !query
      || (m.title || '').toLowerCase().includes(query)
      || (m.content || '').toLowerCase().includes(query));
    els.matList.innerHTML = items.length
      ? items.map((m) => materialCard(m, true)).join('')
      : emptyCard('还没有自己的素材', '从内置资料库收藏，或点右上角「＋ 素材」添加。', '＋ 添加素材', 'materials');
  } else {
    items = library.items || [];
    els.matList.innerHTML = items.length
      ? items.map((m) => materialCard(m, false)).join('')
      : '<div class="empty-state"><strong>没有匹配的素材</strong>换个关键词，或切换分类。</div>';
  }

  const libraryTotal = library.libraryTotal || items.length;
  const countText = state.matCategory === '全部' && libraryTotal > items.length
    ? `${items.length} / 共 ${libraryTotal} 条`
    : `${items.length} 条`;
  els.matCount.textContent = countText + (state.matCategory === '我的素材' ? ' · 项目素材' : ' · 内置资料库');
  const sources = (library.sources || []).map((s) => s.name).join(' · ');
  els.matSource.textContent = `内置数据：${sources} · 共 ${library.libraryTotal || 0} 条 · 可导入自己的 JSON`;
}

function insertTextAtCursor(text) {
  const ch = currentChapter();
  if (!ch) { toast('先选一章再插入', true); return false; }
  const area = els.editor;
  const value = String(text ?? '');
  if (!value.trim()) { toast('这条没有可插入的文字', true); return false; }
  area.focus();
  area.setRangeText(value, area.selectionStart, area.selectionEnd, 'end');
  ch.content = area.value;
  updateCounts();
  updateCursor();
  markDirty(true);
  return true;
}

function insertMaterial(item) {
  const content = item.content || '';
  const text = item.title && content.indexOf(item.title) !== 0
    ? item.title + '\n' + content
    : content;
  if (insertTextAtCursor(text)) toast('素材已插入正文');
}

/* ---------------- v1.20 素材台（写作页 / 素材页对开） ---------------- */
const QR_PLACEHOLDER = {
  read: '搜书名或章节名…',
  books: '搜书籍正文关键词：人名、招式、场景…',
  library: '搜索素材库：成语、诗词、描写、人名…',
  mine: '搜索我的素材…',
  lore: '搜索设定词条、关键词…',
  characters: '搜索人物、身份、口吻…',
  timeline: '搜索事件、时间、地点…',
};
const QR_EMPTY = {
  books: '素材台里还没有书。点右上角「导入书籍」，选一个 txt。',
  library: '资料库暂时没有内容。',
  mine: '还没有自己的素材。在「素材」里收藏，或添加一条。',
  lore: '这本书还没有设定词条。到「世界」里添加后，写作时就能在这里翻。',
  characters: '这本书还没有人物卡。到「人物」里建一个。',
  timeline: '还没有时间线事件。到「时间线」里记下“第几天发生了什么”。',
};
const QR_PLACEHOLDER_HTML = '在左侧选一本书，或直接搜关键词。<br>命中处会显示原书上下文，可插入正文、复制或存为素材。';

function quickRefOpen(force) {
  const next = typeof force === 'boolean' ? force : !state.qrOpen;
  state.qrOpen = next;
  state.qrActiveKey = '';
  state.qrDetail = null;
  document.body.classList.toggle('desk-open', next);
  if (!next) document.body.classList.remove('qr-reading', 'qr-show-list');
  els.quickRef?.classList.toggle('hidden', !next);
  if (next) {
    if (state.focus) toggleFocus(false);
    renderQrPlaceholder();
    loadQrBooks().then(renderQuickRef);
    els.qrSearch?.focus();
  }
}

function quickRefLocalItems() {
  const b = state.bundle;
  if (!b) return [];
  const chapterTitle = (id) => b.chapters.find((c) => c.id === id)?.title || '';
  if (state.qrTab === 'mine') {
    return (b.materials || []).map((m) => ({
      key: 'm:' + m.id,
      title: m.title || '未命名素材',
      meta: [m.category, (m.tags || []).join(' / ')].filter(Boolean).join(' · '),
      preview: m.content || '',
      body: m.content || '',
      kind: 'material',
      raw: m,
    }));
  }
  if (state.qrTab === 'lore') {
    return (b.lore || []).map((l) => ({
      key: 'l:' + l.id,
      title: l.title || '未命名词条',
      meta: [l.category, (l.keywords || []).join(' / ')].filter(Boolean).join(' · '),
      preview: l.content || '',
      body: [
        (l.keywords || []).length ? '主键：' + (l.keywords || []).join('、') : '',
        (l.secondaryKeys || []).length ? '副键：' + (l.secondaryKeys || []).join('、') : '',
        l.group ? '互斥组：' + l.group : '',
        l.content || '',
      ].filter(Boolean).join('\n'),
      kind: 'lore',
      raw: l,
    }));
  }
  if (state.qrTab === 'characters') {
    return (b.characters || []).map((c) => ({
      key: 'c:' + c.id,
      title: c.name || '未命名人物',
      meta: [c.role, c.age, c.identity].filter(Boolean).join(' · '),
      preview: [c.personality, c.goal, c.secret].filter(Boolean).join('；'),
      body: [
        c.role ? '定位：' + c.role : '',
        c.identity ? '身份：' + c.identity : '',
        c.appearance ? '外貌：' + c.appearance : '',
        c.personality ? '性格：' + c.personality : '',
        c.speech ? '口吻：' + c.speech : '',
        c.goal ? '目标：' + c.goal : '',
        c.secret ? '秘密：' + c.secret : '',
        c.arc ? '弧光：' + c.arc : '',
      ].filter(Boolean).join('\n'),
      kind: 'character',
      raw: c,
    }));
  }
  return (b.timeline || []).map((t) => ({
    key: 't:' + t.id,
    title: t.title || '未命名事件',
    meta: [t.storyTime, t.kind, t.chapterId ? chapterTitle(t.chapterId) : ''].filter(Boolean).join(' · '),
    preview: t.summary || '',
    body: [
      t.storyTime ? '故事时间：' + t.storyTime : '',
      t.kind ? '类型：' + t.kind : '',
      t.chapterId ? '关联章：' + chapterTitle(t.chapterId) : '',
      t.summary || '',
    ].filter(Boolean).join('\n'),
    kind: 'timeline',
    raw: t,
  }));
}

function qrMatches(item, q) {
  if (!q) return true;
  return [item.title, item.meta, item.preview, item.body].join('\n').toLowerCase().includes(q);
}

/** 把关键词在纯文本里标出来，先转义再加 <mark>，避免 XSS。 */
function qrHighlight(text, keyword) {
  const source = String(text ?? '');
  const needle = String(keyword || '');
  if (!needle) return esc(source);
  const low = source.toLowerCase();
  const target = needle.toLowerCase();
  let out = '';
  let cursor = 0;
  while (cursor <= source.length) {
    const at = low.indexOf(target, cursor);
    if (at < 0) { out += esc(source.slice(cursor)); break; }
    out += esc(source.slice(cursor, at)) + '<mark>' + esc(source.slice(at, at + needle.length)) + '</mark>';
    cursor = at + needle.length;
  }
  return out;
}

function qrCardHtml(item) {
  const preview = item.previewHtml || esc(item.preview || '');
  const foot = item.bookRow
    ? `<div class="qr-book-foot">
        <button class="mini-btn" data-qr-book-start="${esc(item.bookId)}">读第一章</button>
        <button class="mini-btn" data-qr-book-del="${esc(item.bookId)}">移除</button>
      </div>`
    : '';
  return `<div class="qr-card ${item.key === state.qrActiveKey ? 'active' : ''}" data-qr-key="${esc(item.key)}">
    <strong>${esc(item.title)}</strong>
    ${item.meta ? `<small>${esc(item.meta)}</small>` : ''}
    ${preview ? `<p class="${item.kind === 'bookhit' ? 'qr-hit' : ''}">${preview}</p>` : ''}
    ${foot}
  </div>`;
}

async function loadQrBooks(force) {
  if (state.qrBooksLoaded && !force) return state.qrBooks;
  const res = await api('/api/books');
  state.qrBooks = res.books || [];
  state.qrBooksLoaded = true;
  return state.qrBooks;
}

function renderQrPlaceholder() {
  els.qrMain?.classList.remove('detail-open');
  if (els.qrDetail) els.qrDetail.innerHTML = `<div class="qr-placeholder">${QR_PLACEHOLDER_HTML}</div>`;
}

async function loadQrBookChapter(bookId, index) {
  try {
    const res = await api(`/api/books/${encodeURIComponent(bookId)}/chapter?index=${index}`);
    state.qrDetail = {
      key: `bc:${bookId}:${index}`,
      kind: 'bookchapter',
      title: res.title,
      meta: `《${res.book.title}》 · 第 ${res.index + 1} / ${res.total} 章 · ${fmt(res.words)} 字`,
      body: res.text || '',
      raw: { bookId, index: res.index, bookTitle: res.book.title, author: res.book.author || '' },
    };
    state.qrActiveKey = state.qrDetail.key;
    renderQrDetail();
  } catch (e) {
    toast('读取章节失败：' + e.message, true);
  }
}

async function postBookImport(payload) {
  return api('/api/books/import', { method: 'POST', body: JSON.stringify(payload) });
}

async function appendBookPayload(bookId, payload) {
  return api('/api/books/append', {
    method: 'POST',
    body: JSON.stringify({ bookId, text: payload.text }),
  });
}

async function reparseBookPayload(bookId, pattern) {
  return api('/api/books/' + encodeURIComponent(bookId) + '/reparse', {
    method: 'POST',
    body: JSON.stringify(pattern ? { pattern } : {}),
  });
}

function chooseBookDuplicate(res) {
  // 同一本书分批导入：让用户选「续传到原书」还是「另存新副本」，而不是直接多出第 N 本同名书
  const existing = res.existing || [];
  return new Promise((resolve) => {
    let settled = false;
    const done = (value) => { if (!settled) { settled = true; resolve(value); } };
    const rows = existing.map((b) => `
      <button class="ghost-btn" style="display:flex;justify-content:space-between;gap:12px;width:100%;margin-bottom:8px;text-align:left" data-append="${esc(b.id)}">
        <span>续传到《${esc(b.title)}》</span>
        <span style="opacity:.75;white-space:nowrap">${b.chapters || 0} 章 · ${fmt(b.words || 0)} 字</span>
      </button>`).join('');
    showModal({
      title: '书库里已有同名书籍',
      body: `<div class="form-hint">这次导入识别为《${esc(res.title || '')}》，共 ${res.incoming?.chapters || 0} 章 · ${fmt(res.incoming?.words || 0)} 字。</div>
        <div class="form-hint">分批导入同一本书（比如每次 500 章）时，选「续传」会把新内容并入原书，重叠章节自动跳过；选「另存新副本」则会单独再加一本。</div>
        <div style="margin-top:12px">${rows}</div>`,
      actionsHtml: '<button class="ghost-btn" data-copy>另存为新副本</button>',
      cancelLabel: '取消导入',
      onMount(root, close) {
        $$('[data-append]', root).forEach((btn) => btn.addEventListener('click', () => { done('append:' + btn.dataset.append); close(); }));
        $('[data-copy]', root)?.addEventListener('click', () => { done('copy'); close(); });
      },
      onClose: () => done('cancel'),
    });
  });
}

async function importBookPayload(payload) {
  let res = await postBookImport(payload);
  if (res && res.needChoice) {
    const choice = await chooseBookDuplicate(res);
    if (choice === 'cancel') return null;
    if (choice === 'copy') res = await postBookImport({ ...payload, allowCopy: true });
    else if (choice && choice.startsWith('append:')) res = await appendBookPayload(choice.slice(7), payload);
  }
  return res;
}

async function importBookFile(file) {
  if (!file) return;
  const label = els.bookImportBtn?.textContent;
  if (els.bookImportBtn) { els.bookImportBtn.disabled = true; els.bookImportBtn.textContent = '导入中…'; }
  try {
    const buffer = await file.arrayBuffer();
    const decoded = decodeTextFile(buffer, 'auto');
    const res = await importBookPayload({
      filename: file.name,
      text: decoded.text,
      encoding: decoded.encoding,
    });
    if (!res) return;
    state.qrBooksLoaded = false;
    await loadQrBooks(true);
    state.qrBookId = '';
    state.qrDetail = null;
    renderQrPlaceholder();
    await renderQuickRef();
    toast(res.message || `已导入《${res.book?.title || file.name}》`);
  } catch (e) {
    toast('导入书籍失败：' + e.message, true);
  } finally {
    if (els.bookImportBtn) { els.bookImportBtn.disabled = false; els.bookImportBtn.textContent = label || '导入书籍'; }
    if (els.bookFile) els.bookFile.value = '';
  }
}

async function saveQrAsMaterial() {
  const item = state.qrDetail;
  if (!item) return;
  const raw = item.raw || {};
  const bookTitle = raw.bookTitle || '';
  const title = `《${bookTitle}》· ${item.title}`;
  try {
    await api('/api/library/import', {
      method: 'POST',
      body: JSON.stringify({
        projectId: state.projectId,
        items: [{
          title: title.slice(0, 80),
          content: item.body || '',
          category: '书籍摘录',
          tags: [raw.bookTitle || '', raw.chapterTitle || item.title].filter(Boolean),
          source: '素材台',
        }],
      }),
    });
    if (state.projectId) {
      const fresh = await api('/api/projects/' + state.projectId);
      if (state.bundle) state.bundle.materials = fresh.materials || [];
    }
    toast('已存到「我的素材」，切到那个分类就能看到');
    if (state.qrTab === 'mine') renderQuickRef();
  } catch (e) {
    toast('存为素材失败：' + e.message, true);
  }
}

async function renderQuickRef() {
  if (!state.qrOpen || !els.qrList) return;
  $$('#qrTabs .chip').forEach((chip) => {
    chip.classList.toggle('active', chip.dataset.qr === state.qrTab);
  });
  els.qrSearch.placeholder = QR_PLACEHOLDER[state.qrTab] || '搜索…';
  const tab = state.qrTab;
  if (tab === 'read' && typeof window.renderQrRead === 'function') return window.renderQrRead();
  const q = state.qrQuery.trim();
  let items = [];
  let countText = '';
  try {
    if (tab === 'books') {
      await loadQrBooks();
      if (q) {
        const scope = state.qrBookId || '';
        const res = await api('/api/books/search?limit=200&q=' + encodeURIComponent(q)
          + (scope ? '&bookId=' + encodeURIComponent(scope) : ''));
        const scopeBook = state.qrBooks.find((b) => b.id === scope);
        items = (res.hits || []).map((hit) => ({
          key: `bh:${hit.bookId}:${hit.chapterIndex}:${hit.offset}`,
          action: 'book-hit',
          kind: 'bookhit',
          title: hit.chapterTitle,
          meta: `《${hit.bookTitle}》${hit.author ? ' · ' + hit.author : ''} · 第 ${hit.chapterIndex + 1} 章`,
          preview: hit.context,
          previewHtml: qrHighlight(hit.context, q),
          bodyHtml: qrHighlight(hit.context, q),
          body: hit.context,
          query: q,
          raw: hit,
        }));
        countText = `${items.length} 处${res.total > items.length ? ` / 共 ${fmt(res.total)} 处` : ''}`
          + (scopeBook ? ` · 限《${scopeBook.title}》` : ' · 全部书籍');
        if (scopeBook) countText += ' <button class="mini-btn" data-qr-book-all>全部书籍</button>';
      } else if (state.qrBookId) {
        countText = await renderQrBookChapters(state.qrBookId);
        return;
      } else {
        const books = state.qrBooks || [];
        items = books.map((book) => ({
          key: 'b:' + book.id,
          action: 'book-open',
          bookId: book.id,
          bookRow: true,
          title: `《${book.title}》`,
          meta: [book.author, `${book.chapters} 章`, `${fmt(book.words)} 字`, book.encoding].filter(Boolean).join(' · '),
          preview: book.filename ? `原文件：${book.filename}` : '',
        }));
        countText = `${books.length} 本 · 共 ${fmt(books.reduce((sum, b) => sum + (b.words || 0), 0))} 字`;
      }
    } else if (tab === 'library') {
      const res = await api('/api/library?limit=80&q=' + encodeURIComponent(q));
      items = (res.items || []).map((m) => ({
        key: 'lib:' + (m.id || m.title),
        title: m.title || '未命名素材',
        meta: [m.category, m.source].filter(Boolean).join(' · '),
        preview: m.content || '',
        body: m.content || '',
        kind: 'library',
        raw: m,
      }));
      countText = `${items.length} 条${res.total > items.length ? ` / 共 ${fmt(res.total)}` : ''} · 内置资料库`;
    } else {
      items = quickRefLocalItems().filter((i) => qrMatches(i, q.toLowerCase()));
      countText = `${items.length} 条 · ${tab === 'timeline' ? '故事时间线' : '本书'}`;
    }
  } catch (e) {
    els.qrCount.textContent = '读取失败：' + e.message;
    els.qrList.innerHTML = `<div class="qr-empty">${esc(e.message)}</div>`;
    return;
  }
  if (!state.qrOpen || state.qrTab !== tab || state.qrQuery.trim() !== q) return;
  state.qrItems = items;
  els.qrCount.innerHTML = countText;
  els.qrList.innerHTML = items.length
    ? items.map(qrCardHtml).join('')
    : `<div class="qr-empty">${q
      ? '没有找到“' + esc(q) + '”。<br>试试更短的词，或切换到「全部书籍」。'
      : esc(QR_EMPTY[tab] || '这里还没有内容。')}</div>`;
  if (state.qrDetail) renderQrDetail();
}

async function renderQrBookChapters(bookId) {
  const book = state.qrBooks.find((b) => b.id === bookId) || (await api('/api/books/' + encodeURIComponent(bookId))).book;
  const res = await api(`/api/books/${encodeURIComponent(bookId)}/chapters`);
  // 等待期间用户已经切走的话，不要把旧书的章节盖到当前列表上
  if (!state.qrOpen || state.qrBookId !== bookId) return '';
  const all = res.chapters || [];
  state.qrBookChapters = all;
  const limit = state.qrChapterLimit || 200;
  const shown = all.slice(0, limit);
  const items = [{
    key: 'books-back',
    action: 'books-back',
    title: '← 全部书籍',
    meta: `${state.qrBooks.length} 本参考书`,
    preview: '',
  }].concat(shown.map((c) => ({
    key: `bc:${bookId}:${c.index}`,
    action: 'book-chapter',
    bookId,
    chapterIndex: c.index,
    title: `第 ${c.index + 1} 章 · ${c.title}`,
    meta: `${fmt(c.words)} 字`,
    preview: '',
  })));
  if (all.length > shown.length) {
    // 上千章的书不再一次性铺几千个卡片，先看前 200 章，需要时再展开
    items.push({
      key: 'books-more',
      action: 'books-more',
      title: `展开全部 ${all.length} 章（当前显示前 ${shown.length} 章）`,
      meta: '章节较多时点这里',
      preview: '',
    });
  }
  state.qrItems = items;
  els.qrList.innerHTML = items.map(qrCardHtml).join('');
  els.qrCount.innerHTML = `《${esc(book.title)}》 · ${all.length} 章 · ${fmt(book.words)} 字`
    + ' <button class="mini-btn" data-qr-book-all>全部书籍</button>';
  return `《${book.title}》 · ${all.length} 章`;
}

async function openQrCard(key) {
  const item = state.qrItems.find((i) => i.key === key);
  if (!item) return;
  if (item.action === 'books-back' || item.action === 'book-all') {
    state.qrBookId = '';
    state.qrChapterLimit = 200;
    state.qrQuery = '';
    if (els.qrSearch) els.qrSearch.value = '';
    state.qrDetail = null;
    renderQrPlaceholder();
    await renderQuickRef();
    return;
  }
  if (item.action === 'books-more') {
    state.qrChapterLimit = 1000000;
    await renderQuickRef();
    return;
  }
  if (item.action === 'book-open') {
    state.qrBookId = item.bookId;
    state.qrChapterLimit = 200;
    state.qrQuery = '';
    if (els.qrSearch) els.qrSearch.value = '';
    state.qrDetail = null;
    renderQrPlaceholder();
    await renderQuickRef();
    return;
  }
  if (item.action === 'book-chapter') {
    await loadQrBookChapter(item.bookId, item.chapterIndex);
    return;
  }
  openQrDetail(key);
}

function openQrDetail(key) {
  const item = state.qrItems.find((i) => i.key === key);
  if (!item) return;
  state.qrActiveKey = key;
  state.qrDetail = item;
  renderQrDetail();
}

function renderQrDetail() {
  const item = state.qrDetail;
  if (!item) return renderQrPlaceholder();
  els.qrMain?.classList.add('detail-open');
  const canInsert = ['library', 'material', 'lore', 'character', 'timeline', 'bookhit', 'bookchapter'].includes(item.kind);
  const bodyHtml = item.bodyHtml || esc(item.body || '（没有正文）');
  const actions = [];
  actions.push('<button class="ghost-btn small" data-qr-read>沉浸阅读</button>');
  if (item.kind === 'bookhit') {
    actions.push('<button class="ghost-btn small" data-qr-full>看全章</button>');
    actions.push('<button class="primary-btn small" data-qr-insert>插入这段</button>');
    actions.push('<button class="ghost-btn small" data-qr-save-material>存为素材</button>');
  } else if (item.kind === 'bookchapter') {
    actions.push('<button class="primary-btn small" data-qr-insert>插入正文</button>');
    actions.push('<button class="ghost-btn small" data-qr-save-material>存为素材</button>');
  } else if (canInsert) {
    actions.push('<button class="primary-btn small" data-qr-insert>插入正文</button>');
  }
  actions.push('<button class="ghost-btn small" data-qr-copy>复制</button>');
  els.qrDetail.innerHTML = `
    <div class="qr-detail-head">
      <button class="mini-btn" data-qr-back>← 列表</button>
    </div>
    <div class="qr-detail-title">${esc(item.title)}</div>
    ${item.meta ? `<div class="qr-detail-meta">${esc(item.meta)}</div>` : ''}
    <div class="qr-detail-body">${bodyHtml}</div>
    <div class="qr-actions">${actions.join('')}</div>`;
}

function qrInsertText(item) {
  if (item.kind === 'library' || item.kind === 'material') {
    const content = item.raw.content || '';
    return item.title && content.indexOf(item.title) !== 0 ? item.title + '\n' + content : content;
  }
  if (item.kind === 'lore') {
    return `【${item.title}】${item.raw.content || ''}`;
  }
  if (item.kind === 'character') {
    const c = item.raw;
    const bits = [c.role, c.identity, c.speech ? '口吻：' + c.speech : ''].filter(Boolean);
    return `${c.name || item.title}${bits.length ? '（' + bits.join('，') + '）' : ''}`;
  }
  if (item.kind === 'timeline') {
    const t = item.raw;
    return `${t.storyTime ? t.storyTime + ' · ' : ''}${t.title || ''}${t.summary ? '：' + t.summary : ''}`;
  }
  if (item.kind === 'bookhit') return item.body || '';
  if (item.kind === 'bookchapter') return item.body || '';
  return item.body;
}

/* ---------------- 沉浸阅读（书籍 / 素材） ---------------- */
function readerPosKey(reader) {
  return reader && reader.kind === 'book'
    ? `inkweave.reader.pos.${reader.bookId}.${reader.index}`
    : '';
}

function readerParagraphs(text, keyword) {
  const rows = String(text || '').split(/\n+/).map((s) => s.trim()).filter(Boolean);
  if (!rows.length) return '<p class="no-indent">（这一段没有正文）</p>';
  return rows.map((row) => `<p>${qrHighlight(row, keyword)}</p>`).join('');
}

function openReaderItem(item) {
  state.reader = {
    kind: 'item',
    title: item.title || '未命名素材',
    meta: item.meta || '',
    text: item.body || '',
    keyword: '',
  };
  renderReader();
}

async function openReaderBook(bookId, index, keyword) {
  try {
    const res = await api(`/api/books/${encodeURIComponent(bookId)}/chapter?index=${index}`);
    state.reader = {
      kind: 'book',
      bookId,
      bookTitle: res.book.title,
      author: res.book.author || '',
      index: res.index,
      total: res.total,
      title: res.title,
      text: res.text || '',
      keyword: keyword || '',
    };
    renderReader();
  } catch (e) {
    toast('打开阅读失败：' + e.message, true);
  }
}

function openReaderFromDetail() {
  const item = state.qrDetail;
  if (!item) return;
  if ((item.kind === 'bookhit' || item.kind === 'bookchapter') && item.raw) {
    const index = item.kind === 'bookhit' ? item.raw.chapterIndex : item.raw.index;
    openReaderBook(item.raw.bookId, index, item.query || '');
    return;
  }
  openReaderItem(item);
}

function renderReader() {
  const r = state.reader;
  if (!r || !els.reader) return;
  document.body.classList.add('reader-open');
  els.reader.classList.remove('hidden');
  els.reader.classList.toggle('paper', state.readerPaper);
  els.reader.classList.toggle('single', r.kind !== 'book');
  els.readerBook.textContent = r.kind === 'book' ? `《${r.bookTitle}》` : '素材台';
  els.readerSub.textContent = r.kind === 'book'
    ? [r.author, `${r.total} 章`].filter(Boolean).join(' · ')
    : (r.meta || '沉浸阅读');
  els.readerTitle.textContent = r.title;
  els.readerMeta.textContent = r.kind === 'book'
    ? `第 ${r.index + 1} / ${r.total} 章 · ${fmt(countWords(r.text))} 字`
    : (r.meta || '');
  els.readerBody.innerHTML = readerParagraphs(r.text, r.keyword);
  els.readerBody.style.fontSize = state.readerFont + 'px';
  els.readerPrev.disabled = r.kind !== 'book' || r.index <= 0;
  els.readerNext.disabled = r.kind !== 'book' || r.index >= r.total - 1;
  els.readerTheme.textContent = state.readerPaper ? '夜' : '纸';
  els.readerProgress.textContent = '';
  const scroll = els.readerScroll;
  scroll.scrollTop = 0;
  setTimeout(() => {
    if (!state.reader) return;
    if (r.keyword) {
      const hit = scroll.querySelector('mark');
      if (hit) hit.scrollIntoView({ block: 'center' });
    } else {
      const key = readerPosKey(r);
      const ratio = key ? Number(localStorage.getItem(key)) : 0;
      const max = scroll.scrollHeight - scroll.clientHeight;
      if (ratio > 0 && max > 0) scroll.scrollTop = ratio * max;
    }
    updateReaderProgress();
  }, 40);
}

function updateReaderProgress() {
  const r = state.reader;
  if (!r || !els.readerProgress) return;
  if (r.kind !== 'book') {
    els.readerProgress.textContent = `素材 · ${fmt(countWords(r.text))} 字`;
    return;
  }
  const el = els.readerScroll;
  const max = el.scrollHeight - el.clientHeight;
  const pct = max > 0 ? Math.min(100, Math.round((el.scrollTop / max) * 100)) : 100;
  els.readerProgress.textContent = `第 ${r.index + 1} / ${r.total} 章 · 已读 ${pct}%`;
}

function saveReaderPos() {
  const r = state.reader;
  const key = readerPosKey(r);
  if (!key) return;
  const el = els.readerScroll;
  const max = el.scrollHeight - el.clientHeight;
  if (max <= 0) return;
  try { localStorage.setItem(key, String(Math.min(1, el.scrollTop / max))); } catch (e) { /* ignore */ }
}

async function readerGo(delta) {
  const r = state.reader;
  if (!r || r.kind !== 'book') return;
  const next = r.index + delta;
  if (next < 0 || next >= r.total) return;
  saveReaderPos();
  await openReaderBook(r.bookId, next, '');
}

function closeReader() {
  if (!state.reader) return;
  saveReaderPos();
  state.reader = null;
  document.body.classList.remove('reader-open');
  els.reader?.classList.add('hidden');
}

// 安卓返回键 / 桌面 Esc 的统一下沉入口：先关最上层的浮层，再交还给系统
function handleBack() {
  if (state.reader) { closeReader(); return true; }
  if (state.focus) { toggleFocus(false); return true; }
  if (state.qrOpen) { quickRefOpen(false); return true; }
  const modal = document.querySelector('.modal-backdrop');
  if (modal) {
    const closeBtn = modal.querySelector('[data-close]');
    if (closeBtn) closeBtn.click();
    return true;
  }
  return false;
}
window.inkweaveBack = handleBack;

function setReaderFont(delta) {
  state.readerFont = Math.max(16, Math.min(30, state.readerFont + delta));
  try { localStorage.setItem('inkweave.readerFont', String(state.readerFont)); } catch (e) { /* ignore */ }
  if (els.readerBody) els.readerBody.style.fontSize = state.readerFont + 'px';
}

function toggleReaderPaper() {
  state.readerPaper = !state.readerPaper;
  try { localStorage.setItem('inkweave.readerPaper', state.readerPaper ? '1' : '0'); } catch (e) { /* ignore */ }
  els.reader?.classList.toggle('paper', state.readerPaper);
  if (els.readerTheme) els.readerTheme.textContent = state.readerPaper ? '夜' : '纸';
}

function openMaterial(item, mine) {
  const tags = (item.tags || []).map((t) => `<span class="tag">${esc(t)}</span>`).join('');
  const body = `
    <div class="mat-detail-meta">${esc(item.category || '素材')} · ${esc(item.source || '')}</div>
    <div class="mat-detail">${esc(item.content || '')}</div>
    <div class="card-tags" style="margin-top:10px">${tags}</div>`;
  const actions = mine
    ? '<button class="primary-btn small" data-insert>插入正文</button><button class="ghost-btn small" data-copy>复制</button><button class="ghost-btn small" data-edit>编辑</button><button class="danger-btn small" data-del>删除</button>'
    : '<button class="primary-btn small" data-insert>插入正文</button><button class="ghost-btn small" data-copy>复制</button><button class="ghost-btn small" data-mine>存为我的素材</button>';
  showModal({
    title: item.title || '素材',
    body,
    actionsHtml: actions,
    cancelLabel: '关闭',
    onMount(root, close) {
      const copy = async () => {
        try { await navigator.clipboard.writeText(item.content || ''); toast('已复制'); } catch (e) { toast('复制失败', true); }
      };
      $('[data-insert]', root).addEventListener('click', () => { insertMaterial(item); close(); });
      $('[data-copy]', root).addEventListener('click', copy);
      $('[data-mine]', root)?.addEventListener('click', async () => {
        try {
          await createItem('materials', {
            title: item.title, content: item.content, category: item.category,
            tags: item.tags || [], source: '资料库收藏',
          });
          await reloadBundle();
          renderMaterials();
          toast('已存为我的素材');
          close();
        } catch (e) { toast(e.message, true); }
      });
      $('[data-edit]', root)?.addEventListener('click', () => { close(); editMaterial(item); });
      $('[data-del]', root)?.addEventListener('click', async () => {
        if (!confirm('删除这条素材？')) return;
        try {
          await deleteItem('materials', item.id);
          await reloadBundle();
          renderMaterials();
          toast('素材已删除');
          close();
        } catch (e) { toast(e.message, true); }
      });
    },
  });
}

function editMaterial(m) {
  const fields = [
    { name: 'title', label: '标题', full: true },
    { name: 'category', label: '分类', type: 'select', options: ['我的素材', '灵感', '描写', '设定', '其他'] },
    { name: 'tags', label: '标签（逗号分隔）', placeholder: '悬疑, 雨夜, 道具' },
    { name: 'content', label: '内容', type: 'textarea', full: true, rows: 7 },
  ];
  formModal({
    title: m ? '编辑素材 · ' + m.title : '新建素材',
    fields,
    values: m ? { ...m, tags: (m.tags || []).join('，') } : { category: '我的素材' },
    onSubmit: async (data) => {
      if (!data.content.trim()) throw new Error('请填写素材内容');
      data.tags = String(data.tags || '').split(/[,，、\s]+/).map((s) => s.trim()).filter(Boolean);
      data.source = m?.source || '手动添加';
      if (m) await patchItem('materials', m.id, data);
      else await createItem('materials', data);
      await reloadBundle();
      renderMaterials();
      toast('素材已保存');
    },
    onDelete: m ? async () => {
      await deleteItem('materials', m.id);
      await reloadBundle();
      renderMaterials();
      toast('素材已删除');
    } : null,
  });
}

function bytesToBase64(bytes) {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function openImporter() {
  const hasProject = !!state.projectId;
  const body = `
    <div class="form-hint">支持 .txt / .md / .docx（Word）。自动识别「第X章」「Chapter N」「# 标题」；也可以自定义正则。PDF 请先导出为 txt，或直接粘贴全文。导入后可以直接用 AI 续写。</div>
    <input type="file" id="impFile" accept=".txt,.md,.docx,text/plain,text/markdown,application/vnd.openxmlformats-officedocument.wordprocessingml.document" class="field-input">
    <div class="field-row" style="margin-top:6px">
      <div class="field-col">
        <label class="field-label" for="impEncoding">文本编码 <span class="hint">出现乱码时手动切换</span></label>
        <select id="impEncoding" class="field-input">
          <option value="auto">自动识别（推荐）</option>
          <option value="utf-8">UTF-8</option>
          <option value="gb18030">GB18030 / GBK</option>
          <option value="big5">Big5</option>
        </select>
      </div>
    </div>
    <textarea id="impText" class="field-input" rows="6" placeholder="或直接粘贴旧稿全文…" style="margin-top:8px"></textarea>
    <div class="field-row">
      <div class="field-col">
        <label class="field-label">章节切分</label>
        <select id="impMode" class="field-input">
          <option value="auto">自动识别</option>
          <option value="custom">自定义正则</option>
        </select>
      </div>
      <div class="field-col">
        <label class="field-label">正则</label>
        <input id="impPattern" class="field-input" placeholder="^第.{1,6}章" disabled>
      </div>
      <button type="button" id="impPreview" class="ghost-btn small">预览</button>
    </div>
    <div id="impStats" class="form-hint"></div>
    <div id="impList" class="import-list"><div class="import-empty">粘贴内容后点「预览」查看切章结果</div></div>
    <div class="form-grid" style="margin-top:10px">
      <div class="form-field">
        <label>导入到</label>
        <select id="impTarget" class="field-input">
          <option value="new">新建作品</option>
          ${hasProject ? '<option value="append">追加到当前作品</option>' : ''}
        </select>
      </div>
      <div class="form-field">
        <label>新书名</label>
        <input id="impTitle" class="field-input" placeholder="留空则用首章标题">
      </div>
    </div>
    <label class="checkbox-row"><input type="checkbox" id="impSummaries" checked> 生成章节摘要（本地摘录，不调用模型）</label>`;

  showModal({
    title: '导入旧稿',
    body,
    actionsHtml: '<button class="primary-btn" data-import>开始导入</button>',
    onMount(root, close) {
      const fileInput = $('#impFile', root);
      const textArea = $('#impText', root);
      const modeSelect = $('#impMode', root);
      const patternInput = $('#impPattern', root);
      const targetSelect = $('#impTarget', root);
      const titleInput = $('#impTitle', root);
      const summaries = $('#impSummaries', root);
      const stats = $('#impStats', root);
      const list = $('#impList', root);
      const importButton = $('[data-import]', root);
      const encodingSelect = $('#impEncoding', root);
      let rawBuffer = null;
      let rawIsDocx = false;

      const currentPattern = () => (modeSelect.value === 'custom' ? patternInput.value.trim() : '');

      const doPreview = async () => {
        const text = textArea.value.trim();
        if (!text) return toast('先粘贴或选择旧稿', true);
        stats.textContent = '解析中…';
        try {
          const res = await api('/api/import/preview', {
            method: 'POST',
            body: JSON.stringify({ text, pattern: currentPattern() }),
          });
          const rows = (res.chapters || []).map((c) => (
            `<div class="import-row"><span>${esc(c.title)}</span><span>${fmt(c.words)} 字</span></div>`
          )).join('');
          list.innerHTML = rows
            ? rows + (res.total > res.chapters.length
              ? `<div class="import-empty">……另有 ${res.total - res.chapters.length} 章未展示</div>` : '')
            : '<div class="import-empty">没有识别到章节</div>';
          stats.textContent = res.total
            ? `识别到 ${res.total} 章 · ${fmt(res.totalWords)} 字`
            : '没有识别到章节，请检查切分规则';
        } catch (e) {
          stats.textContent = e.message;
        }
      };

      const applyTextFile = () => {
        if (!rawBuffer) return;
        const decoded = decodeTextFile(rawBuffer, encodingSelect.value);
        textArea.value = decoded.text;
        stats.textContent = `已按 ${decoded.encoding} 解码 · ${fmt(countWords(decoded.text))} 字`;
        if (!/^UTF-8/.test(decoded.encoding)) toast(`检测到 ${decoded.encoding}，已解码；若仍不对可手动切换编码`);
        doPreview();
      };

      fileInput.addEventListener('change', async () => {
        const file = fileInput.files[0];
        if (!file) return;
        rawBuffer = null;
        rawIsDocx = false;
        try {
          if (/\.docx$/i.test(file.name)) {
            textArea.value = '正在解析 Word 文档…';
            const buffer = await file.arrayBuffer();
            const res = await api('/api/import/extract', {
              method: 'POST',
              body: JSON.stringify({ name: file.name, data: bytesToBase64(new Uint8Array(buffer)) }),
            });
            textArea.value = res.text;
            rawIsDocx = true;
            encodingSelect.disabled = true;
          } else {
            rawBuffer = await file.arrayBuffer();
            encodingSelect.disabled = false;
            applyTextFile();
          }
          if (!titleInput.value) titleInput.value = file.name.replace(/\.(txt|md|markdown|docx)$/i, '');
          if (rawIsDocx) doPreview();
        } catch (e) {
          textArea.value = '';
          toast('读取文件失败：' + e.message, true);
        }
      });

      textArea.addEventListener('input', () => {
        if (!rawIsDocx) rawBuffer = null;
      });
      encodingSelect.addEventListener('change', applyTextFile);

      modeSelect.addEventListener('change', () => {
        patternInput.disabled = modeSelect.value !== 'custom';
      });
      targetSelect.addEventListener('change', () => {
        titleInput.disabled = targetSelect.value !== 'new';
        if (targetSelect.value !== 'new') titleInput.value = '';
      });
      $('#impPreview', root).addEventListener('click', doPreview);

      importButton.addEventListener('click', async () => {
        const text = textArea.value.trim();
        if (!text) return toast('先粘贴或选择旧稿', true);
        importButton.disabled = true;
        importButton.textContent = '导入中…';
        try {
          const res = await api('/api/import/commit', {
            method: 'POST',
            body: JSON.stringify({
              text,
              pattern: currentPattern(),
              mode: targetSelect.value,
              title: titleInput.value.trim(),
              projectId: state.projectId,
              makeSummaries: summaries.checked,
            }),
          });
          close();
          if (targetSelect.value === 'new') {
            const { projects } = await api('/api/projects');
            state.projects = projects;
            await openProject(res.projectId);
          } else {
            await reloadBundle();
            if (res.firstChapterId) {
              state.currentChapterId = res.firstChapterId;
              renderEditor();
              renderLeft();
            }
          }
          toast(`已导入 ${res.imported} 章`);
        } catch (e) {
          toast('导入失败：' + e.message, true);
          importButton.disabled = false;
          importButton.textContent = '开始导入';
        }
      });
    },
  });
}

/* ---------------- modals ---------------- */
function showModal({ title, body, danger, actionsHtml = '<button class="primary-btn" data-submit>保存</button>', cancelLabel = '取消', onMount, onClose }) {
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.innerHTML = `
    <div class="modal" role="dialog" aria-modal="true">
      <div class="modal-head"><h2>${esc(title)}</h2><button class="modal-close" data-close>×</button></div>
      <div class="modal-body">${body}</div>
      <div class="modal-foot">
        ${danger ? `<button class="danger-btn modal-danger" data-danger>${esc(danger)}</button>` : ''}
        <span class="spacer"></span>
        <button class="ghost-btn" data-close>${esc(cancelLabel)}</button>
        ${actionsHtml || ''}
      </div>
    </div>`;
  document.body.appendChild(backdrop);
  const close = () => {
    if (!backdrop.isConnected) return;
    backdrop.remove();
    document.removeEventListener('keydown', onKey);
    if (onClose) onClose();
  };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop || e.target.hasAttribute('data-close')) close();
  });
  if (onMount) onMount(backdrop, close);
  return { close, root: backdrop };
}

function field(f, values) {
  if (f.type === 'html') return f.html || '';
  const v = values[f.name] ?? f.value ?? '';
  if (f.type === 'checkbox') {
    return `<label class="checkbox-row ${f.full ? 'full' : ''}" style="grid-column:${f.full ? '1 / -1' : 'auto'}">
      <input type="checkbox" name="${f.name}" ${v ? 'checked' : ''}> ${esc(f.label)}</label>`;
  }
  const cls = 'form-field' + (f.full ? ' full' : '');
  let input;
  if (f.type === 'textarea') {
    input = `<textarea name="${f.name}" rows="${f.rows || 3}" placeholder="${esc(f.placeholder || '')}">${esc(v)}</textarea>`;
  } else if (f.type === 'select') {
    input = `<select name="${f.name}">${f.options.map((o) => {
      const val = o.value ?? o;
      const label = o.label ?? o;
      return `<option value="${esc(val)}" ${String(v) === String(val) ? 'selected' : ''}>${esc(label)}</option>`;
    }).join('')}</select>`;
  } else if (f.type === 'color') {
    input = `<input type="color" name="${f.name}" value="${esc(v || '#c9a227')}" style="height:34px;padding:3px">`;
  } else {
    input = `<input type="${f.type || 'text'}" name="${f.name}" value="${esc(v)}" placeholder="${esc(f.placeholder || '')}" ${f.min !== undefined ? `min="${f.min}"` : ''} ${f.max !== undefined ? `max="${f.max}"` : ''}>`;
  }
  return `<div class="${cls}"><label>${esc(f.label)}</label>${input}</div>`;
}

function collect(form) {
  const data = {};
  $$('[name]', form).forEach((el) => {
    if (el.type === 'checkbox') data[el.name] = el.checked;
    else if (el.type === 'number') data[el.name] = Number(el.value);
    else data[el.name] = el.value.trim();
  });
  return data;
}

function formModal({ title, fields, values, onSubmit, onDelete, dangerLabel = '删除', afterMount }) {
  const body = `<form class="form-grid" data-form autocomplete="off">${fields.map((f) => field(f, values || {})).join('')}</form>`;
  return showModal({
    title,
    body,
    danger: onDelete ? dangerLabel : null,
    onMount(root, close) {
      const form = $('[data-form]', root);
      $('[data-submit]', root).addEventListener('click', async () => {
        try { await onSubmit(collect(form), form); close(); } catch (e) { toast(e.message || '保存失败', true); }
      });
      form.addEventListener('submit', (e) => e.preventDefault());
      if (onDelete) {
        $('[data-danger]', root).addEventListener('click', async () => {
          if (!confirm('确认删除？此操作不可撤销。')) return;
          try { await onDelete(); close(); } catch (e) { toast(e.message, true); }
        });
      }
      if (afterMount) afterMount(root, form);
    },
  });
}

/* ---------------- CRUD: characters ---------------- */
const CHAR_FIELDS = [
  { name: 'name', label: '姓名' },
  { name: 'role', label: '角色定位', placeholder: '主角 / 女主 / 反派 / 配角' },
  { name: 'age', label: '年龄' },
  { name: 'identity', label: '身份' },
  { name: 'color', label: '标识色', type: 'color' },
  { name: 'speech', label: '说话方式', placeholder: '句短、少用感叹词…' },
  { name: 'appearance', label: '外貌', type: 'textarea', full: true, rows: 2 },
  { name: 'personality', label: '性格', type: 'textarea', full: true, rows: 2 },
  { name: 'goal', label: '目标', type: 'textarea', full: true, rows: 2 },
  { name: 'secret', label: '秘密', type: 'textarea', full: true, rows: 2 },
  { name: 'relationships', label: '人物关系', type: 'textarea', full: true, rows: 2 },
  { name: 'arc', label: '人物弧光', type: 'textarea', full: true, rows: 2 },
];

const REL_TYPES = ['亲属', '盟友', '敌对', '师徒', '恋人', '上下级', '其他'];

function relationRow(rel, others) {
  const r = rel || {};
  return `<div class="rel-row" data-rel-row>
    <select data-rel-target>${others.map((o) => `<option value="${o.id}" ${o.id === r.targetId ? 'selected' : ''}>${esc(o.name)}</option>`).join('')}</select>
    <select data-rel-type>${REL_TYPES.map((t) => `<option ${t === (r.type || '其他') ? 'selected' : ''}>${t}</option>`).join('')}</select>
    <select data-rel-strength>${[1, 2, 3, 4, 5].map((n) => `<option value="${n}" ${n === (Number(r.strength) || 3) ? 'selected' : ''}>强度 ${n}</option>`).join('')}</select>
    <input data-rel-note value="${esc(r.note || '')}" placeholder="备注">
    <button type="button" class="rel-del" data-rel-del title="删除这条关系">×</button>
  </div>`;
}

function readRelations(form, selfId) {
  const seen = new Set();
  const out = [];
  $$('[data-rel-row]', form).forEach((row) => {
    const targetId = $('[data-rel-target]', row)?.value;
    if (!targetId || targetId === selfId || seen.has(targetId)) return;
    seen.add(targetId);
    out.push({
      targetId,
      type: $('[data-rel-type]', row)?.value || '其他',
      strength: Number($('[data-rel-strength]', row)?.value) || 3,
      note: ($('[data-rel-note]', row)?.value || '').trim(),
    });
  });
  return out;
}

function editCharacter(c) {
  const others = (state.bundle.characters || []).filter((x) => x.id !== c?.id);
  const relRows = (c?.relations || []).map((r) => relationRow(r, others)).join('');
  const relBlock = `
    <div class="form-field full">
      <label>人物关系 <span class="hint">连线会出现在关系图；强度 1–5</span></label>
      <div class="rel-editor">
        <div class="rel-rows" data-rel-rows>${relRows}</div>
        <button type="button" class="mini-btn" data-rel-add ${others.length ? '' : 'disabled'}>＋ 添加关系</button>
        ${others.length ? '' : '<div class="form-hint">先创建至少两个人物，才能建立关系。</div>'}
      </div>
    </div>`;
  formModal({
    title: c ? '编辑人物 · ' + (c.name || '') : '新建人物',
    fields: [...CHAR_FIELDS, { type: 'html', html: relBlock }],
    values: c || {},
    afterMount(root) {
      $('[data-rel-add]', root)?.addEventListener('click', () => {
        $('[data-rel-rows]', root).insertAdjacentHTML('beforeend', relationRow({}, others));
      });
      $('[data-rel-rows]', root)?.addEventListener('click', (e) => {
        const del = e.target.closest('[data-rel-del]');
        if (del) del.closest('[data-rel-row]').remove();
      });
    },
    onSubmit: async (data, form) => {
      if (!data.name) throw new Error('请填写姓名');
      data.relations = readRelations(form, c?.id);
      if (c) await patchItem('characters', c.id, data);
      else await createItem('characters', data);
      await reloadBundle();
      toast('人物已保存');
    },
    onDelete: c ? async () => { await deleteItem('characters', c.id); await reloadBundle(); toast('人物已删除'); } : null,
  });
}

function openStateSuggest() {
  const ch = currentChapter();
  if (!ch) return;
  const body = `
    <div class="form-hint">根据本章正文与已有状态，让模型给出结算建议。采纳前可逐项修改；演示模式会给出占位建议。</div>
    <div id="suggestList" class="suggest-list"><div class="import-empty">正在分析本章…</div></div>`;

  showModal({
    title: '自动结算 · ' + (ch.title || ''),
    body,
    actionsHtml: '<button class="ghost-btn" data-retry>重新结算</button><button class="primary-btn" data-apply>采纳选中</button>',
    cancelLabel: '关闭',
    onMount(root, close) {
      const list = $('#suggestList', root);

      const load = async () => {
        list.innerHTML = '<div class="import-empty">正在分析本章…</div>';
        try {
          const res = await api(`/api/chapters/${ch.id}/states/suggest`, { method: 'POST', body: '{}' });
          const items = res.suggestions || [];
          if (!items.length) {
            list.innerHTML = '<div class="import-empty">没有可结算的角色。先让角色在本章正文中出场，再试一次。</div>';
            return;
          }
          list.innerHTML = (res.demo ? '<div class="form-hint">演示模式：以下为按出场片段生成的占位建议，请核对。</div>' : '')
            + items.map((s) => `<div class="suggest-row" data-cid="${s.characterId}">
                <label class="suggest-check"><input type="checkbox" data-check checked> <strong>${esc(s.name)}</strong></label>
                <div class="suggest-fields">
                  <input data-f="location" value="${esc(s.location || '')}" placeholder="位置">
                  <input data-f="condition" value="${esc(s.condition || '')}" placeholder="状态 / 伤势">
                  <textarea data-f="knowledge" rows="2" placeholder="已知信息">${esc(s.knowledge || '')}</textarea>
                  <textarea data-f="goal" rows="2" placeholder="当前目标">${esc(s.goal || '')}</textarea>
                </div>
              </div>`).join('');
        } catch (e) {
          list.innerHTML = `<div class="import-empty">结算失败：${esc(e.message)}</div>`;
        }
      };

      $('[data-retry]', root).addEventListener('click', load);

      $('[data-apply]', root).addEventListener('click', async () => {
        const rows = $$('.suggest-row', list).filter((row) => $('[data-check]', row).checked);
        if (!rows.length) return toast('至少选中一个角色', true);
        let states = (ch.states || []).slice();
        rows.forEach((row) => {
          const characterId = row.dataset.cid;
          const data = { characterId };
          $$('[data-f]', row).forEach((el) => { data[el.dataset.f] = el.value.trim(); });
          states = states.filter((s) => s.characterId !== characterId);
          states.push(data);
        });
        try {
          await patchItem('chapters', ch.id, { states });
          ch.states = states;
          renderCharacters();
          close();
          toast(`已采纳 ${rows.length} 个角色状态`);
        } catch (e) {
          toast('保存失败：' + e.message, true);
        }
      });

      load();
    },
  });
}

function openStateEditor(characterId) {
  const chapter = currentChapter();
  const character = state.bundle.characters.find((c) => c.id === characterId);
  if (!chapter || !character) return;
  const states = (chapter.states || []).slice();
  const existing = states.find((s) => s.characterId === characterId);
  formModal({
    title: '人物状态 · ' + character.name + ' · ' + (chapter.title || ''),
    fields: [
      { name: 'location', label: '位置', placeholder: '如：灯楼三层' },
      { name: 'condition', label: '状态 / 伤势', placeholder: '如：左肩受伤，三日未眠' },
      { name: 'knowledge', label: '已知信息', type: 'textarea', full: true, rows: 2, placeholder: '本章开始时，他/她已经知道什么？' },
      { name: 'goal', label: '当前目标', type: 'textarea', full: true, rows: 2, placeholder: '这一章他/她想做什么？' },
    ],
    values: existing || {},
    dangerLabel: '清除状态',
    onSubmit: async (data) => {
      const next = states.filter((s) => s.characterId !== characterId);
      next.push({ characterId, ...data });
      await patchItem('chapters', chapter.id, { states: next });
      chapter.states = next;
      renderCharacters();
      toast('人物状态已保存');
    },
    onDelete: existing ? async () => {
      const next = states.filter((s) => s.characterId !== characterId);
      await patchItem('chapters', chapter.id, { states: next });
      chapter.states = next;
      renderCharacters();
      toast('已清除该人物状态');
    } : null,
  });
}

/* ---------------- CRUD: lore ---------------- */
const LORE_FIELDS = [
  { name: 'title', label: '词条名' },
  { name: 'category', label: '分类', type: 'select', options: ['规则', '地点', '物品', '势力', '历史', '体系', '其他'] },
  { name: 'priority', label: '优先级（越小越前）', type: 'number', min: 1, max: 9 },
  { name: 'keywords', label: '主键关键词（任一命中，逗号分隔）', placeholder: '灯册, 灯籍, 勾名' },
  { name: 'secondaryKeys', label: '副键（必须同时命中，可空）', placeholder: '点灯, 名册' },
  { name: 'useRegex', label: '主键按正则解释', type: 'checkbox', full: true },
  { name: 'stickyChapters', label: '粘性章数（前 N 章命中过就继续带上）', type: 'number', min: 0, max: 9 },
  { name: 'group', label: '互斥组（同组只注入优先级最高的一条）', placeholder: '如：灯楼真相' },
  { name: 'alwaysOn', label: '常驻注入（每章都带上）', type: 'checkbox', full: true },
  { name: 'content', label: '内容', type: 'textarea', full: true, rows: 5 },
];

function editLore(l) {
  const values = l
    ? { ...l, keywords: (l.keywords || []).join('，'), secondaryKeys: (l.secondaryKeys || []).join('，') }
    : { priority: 3, category: '规则' };
  formModal({
    title: l ? '编辑词条 · ' + (l.title || '') : '新建设定词条',
    fields: LORE_FIELDS,
    values,
    onSubmit: async (data) => {
      if (!data.title) throw new Error('请填写词条名');
      data.keywords = String(data.keywords || '')
        .split(/[,，、\s]+/).map((s) => s.trim()).filter(Boolean);
      data.secondaryKeys = String(data.secondaryKeys || '')
        .split(/[,，、\s]+/).map((s) => s.trim()).filter(Boolean);
      data.stickyChapters = Math.max(0, Math.min(9, Number(data.stickyChapters) || 0));
      if (l) await patchItem('lore', l.id, data);
      else await createItem('lore', data);
      await reloadBundle();
      toast('设定已保存');
    },
    onDelete: l ? async () => { await deleteItem('lore', l.id); await reloadBundle(); toast('词条已删除'); } : null,
  });
}

/* ---------------- CRUD: foreshadows ---------------- */
function foreshadowFields() {
  const chapterOptions = [{ value: '', label: '（未指定）' }].concat(
    (state.bundle.chapters || []).map((c) => ({ value: c.id, label: c.title })));
  return [
    { name: 'title', label: '伏笔名' },
    { name: 'status', label: '状态', type: 'select', options: [
      { value: 'planned', label: '计划中' }, { value: 'planted', label: '已埋设' },
      { value: 'paid', label: '已回收' }, { value: 'dropped', label: '已废弃' }] },
    { name: 'setupChapterId', label: '埋设章（精确关联）', type: 'select', options: chapterOptions },
    { name: 'payoffChapterId', label: '回收章（精确关联）', type: 'select', options: chapterOptions },
    { name: 'setup', label: '如何埋设', type: 'textarea', full: true, rows: 2 },
    { name: 'payoff', label: '如何回收', type: 'textarea', full: true, rows: 2 },
    { name: 'plantedChapter', label: '埋设位置备注', placeholder: '如：卷一末 / 第三章开头' },
    { name: 'payoffChapter', label: '回收位置备注', placeholder: '如：卷二高潮' },
    { name: 'notes', label: '备注', type: 'textarea', full: true, rows: 2 },
  ];
}

function editForeshadow(f) {
  formModal({
    title: f ? '编辑伏笔 · ' + (f.title || '') : '记一笔伏笔',
    fields: foreshadowFields(),
    values: f || { status: 'planned' },
    onSubmit: async (data) => {
      if (!data.title) throw new Error('请填写伏笔名');
      if (f) await patchItem('foreshadows', f.id, data);
      else await createItem('foreshadows', data);
      await reloadBundle();
      toast('伏笔已保存');
    },
    onDelete: f ? async () => { await deleteItem('foreshadows', f.id); await reloadBundle(); toast('伏笔已删除'); } : null,
  });
}

/* ---------------- CRUD: outline ---------------- */
const OUTLINE_FIELDS = [
  { name: 'title', label: '标题' },
  { name: 'level', label: '层级', type: 'select', options: [
    { value: 'volume', label: '卷' }, { value: 'arc', label: '弧' }, { value: 'beat', label: '节拍' }] },
  { name: 'order', label: '排序', type: 'number', min: 1 },
  { name: 'summary', label: '概要', type: 'textarea', full: true, rows: 4 },
];

function editOutline(o) {
  formModal({
    title: o ? '编辑大纲节点' : '新建大纲节点',
    fields: OUTLINE_FIELDS,
    values: o || { level: 'beat' },
    onSubmit: async (data) => {
      if (!data.title) throw new Error('请填写标题');
      if (o) await patchItem('outline', o.id, data);
      else await createItem('outline', data);
      await reloadBundle();
      toast('大纲已保存');
    },
    onDelete: o ? async () => { await deleteItem('outline', o.id); await reloadBundle(); toast('节点已删除'); } : null,
  });
}

/* ---------------- project settings ---------------- */
function newProject() {
  if (state.streaming) {
    toast('正在生成，先停止或等待完成再新建作品', true);
    return;
  }
  formModal({
    title: '新建作品',
    fields: [
      { name: 'title', label: '书名', full: true },
      { name: 'genre', label: '类型', placeholder: '东方玄幻 · 悬疑' },
      { name: 'logline', label: '一句话故事', full: true, type: 'textarea', rows: 2 },
      { name: 'styleGuide', label: '风格守则（可稍后补）', full: true, type: 'textarea', rows: 4 },
    ],
    onSubmit: async (data) => {
      if (!data.title) throw new Error('请填写书名');
      const { project } = await api('/api/projects', { method: 'POST', body: JSON.stringify(data) });
      const { projects } = await api('/api/projects');
      state.projects = projects;
      await openProject(project.id);
      toast('作品已创建');
    },
  });
}

async function saveProjectInfo() {
  const data = {
    title: els.pjTitle.value.trim(),
    genre: els.pjGenre.value.trim(),
    logline: els.pjLogline.value.trim(),
    styleGuide: els.pjStyle.value.trim(),
    styleSamples: els.pjStyleSamples.value,
    targetWords: Math.max(0, Number(els.pjTargetWords?.value) || 0),
    dailyGoal: Math.max(0, Number(els.pjDailyGoal?.value) || 0),
  };
  if (!data.title) return toast('书名不能为空', true);
  const { project } = await api('/api/projects/' + state.projectId, { method: 'PATCH', body: JSON.stringify(data) });
  state.bundle.project = project;
  renderStyleReport(project);
  renderLeftStats();
  renderWritingStats();
  const p = state.projects.find((x) => x.id === project.id);
  if (p) Object.assign(p, project);
  renderProjectSelect();
  toast('作品信息已保存');
}

function renderStyleReport(project) {
  const sb = (project || {}).styleBible;
  if (!sb || (!sb.analyzedAt && !sb.samples && !(sb.rules || []).length)) {
    els.styleReport.innerHTML = '<span class="style-metrics">还没有分析声音样本。先粘贴你的文字，再点「分析样本」。</span>';
    return;
  }
  const m = sb.metrics || {};
  els.styleReport.innerHTML = `<div class="style-metrics">${fmt(m.chars || 0)} 字 · 平均句长 ${esc(m.avgSentence ?? '?')} · 对话字符占比 ${Math.round((Number(m.dialogueCharsRatio) || 0) * 100)}% · 破折号 ${esc(m.emDashes ?? 0)} · 省略号 ${esc(m.ellipses ?? 0)}</div>
    ${sb.voice ? `<div><strong>声音：</strong>${esc(sb.voice)}</div>` : ''}
    ${(sb.rules || []).length ? `<ul class="style-rules">${sb.rules.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>` : ''}
    ${(sb.banned || []).length ? `<div class="style-metrics">避免：${esc(sb.banned.join('、'))}</div>` : ''}
    <div class="style-metrics">分析：${esc(sb.analysis || '')}${sb.model ? ` · ${esc(sb.model)}` : ''}</div>`;
}

async function analyzeStyle() {
  const text = els.pjStyleSamples.value.trim();
  if (!text) return toast('先粘贴 2–5 段自己的文字', true);
  els.styleAnalyzeBtn.disabled = true;
  try {
    const res = await api(`/api/projects/${state.projectId}/style/analyze`, {
      method: 'POST',
      body: JSON.stringify({ text, useModel: els.styleUseModel.checked }),
    });
    state.bundle.project.styleBible = res.styleBible;
    const p = state.projects.find((x) => x.id === state.projectId);
    if (p) p.styleBible = res.styleBible;
    renderStyleReport(state.bundle.project);
    toast(res.demo ? '本地风格指标已更新（演示模式）' : '风格圣经已更新');
  } catch (e) {
    toast(e.message, true);
  } finally {
    els.styleAnalyzeBtn.disabled = false;
  }
}

async function removeProject() {
  if (state.streaming) {
    toast('正在生成，先停止或等待完成再删除作品', true);
    return;
  }
  if (state.saving) {
    toast('正在保存，请稍候再删除作品', true);
    return;
  }
  const p = state.bundle.project;
  if (!confirm(`删除《${p.title}》？全部章节、人物、设定、伏笔都会消失。`)) return;
  if (!confirm('再确认一次：此操作不可撤销。')) return;
  await api('/api/projects/' + state.projectId, { method: 'DELETE' });
  localStorage.removeItem('inkweave.project');
  location.reload();
}

/* ---------------- settings ---------------- */
function routeRow(task, label, route, globalTemp) {
  const r = route || {};
  const fallback = globalTemp === undefined || globalTemp === null ? '' : String(globalTemp);
  return `<div class="route-row" data-route="${task}">
    <span class="route-label">${label}</span>
    <input class="field-input route-model" placeholder="默认模型" value="${esc(r.model || '')}">
    <input class="field-input route-temp" type="number" min="0" max="2" step="0.05" value="${r.temperature ?? ''}" placeholder="${esc(fallback)}" title="留空使用默认温度 ${esc(fallback)}">
  </div>`;
}

function openSearch() {
  const body = `
    <div class="search-bar">
      <input id="searchQuery" class="field-input" placeholder="搜正文、人物、设定、伏笔、素材…">
      <button class="primary-btn small" data-search>检索</button>
    </div>
    <div class="tool-actions" style="margin:8px 0 2px;display:flex;gap:10px;align-items:center;flex-wrap:wrap">
      <button class="ghost-btn small" data-open-replace>全局替换 / 改名</button>
      <span class="form-hint">检索负责定位；改人名、统一术语走替换，可单次撤销。</span>
    </div>
    <div id="searchMeta" class="form-hint"></div>
    <div id="searchResults" class="search-results"></div>`;

  showModal({
    title: '本地检索',
    body,
    actionsHtml: '',
    cancelLabel: '关闭',
    onMount(root, close) {
      const input = $('#searchQuery', root);
      const meta = $('#searchMeta', root);
      const list = $('#searchResults', root);

      const run = async () => {
        const query = input.value.trim();
        if (!query) return;
        meta.textContent = '检索中…';
        list.innerHTML = '';
        try {
          const params = new URLSearchParams({ projectId: state.projectId, q: query, limit: '20' });
          const res = await api('/api/search?' + params.toString());
          meta.textContent = `${res.total} 条结果 · 本地 BM25（非向量）`;
          if (!res.results.length) {
            list.innerHTML = '<div class="import-empty">没有匹配项。</div>';
            return;
          }
          list.innerHTML = res.results.map((r, i) => `<button class="search-hit" data-hit="${i}">
            <div class="hit-head">
              <span class="hit-type">${esc(r.typeLabel)}</span>
              <span class="hit-title">${esc(r.title)}</span>
              <span class="hit-score">${r.score}</span>
            </div>
            <div class="hit-snippet">${esc(r.snippet)}</div>
          </button>`).join('');

          $$('.search-hit', list).forEach((btn) => {
            btn.addEventListener('click', () => {
              const hit = res.results[Number(btn.dataset.hit)];
              if (!hit) return;
              if (hit.type === 'chapter' && hit.chapterId) {
                close();
                selectChapter(hit.chapterId);
              } else if (hit.type === 'character') {
                const item = state.bundle.characters.find((x) => x.id === hit.id);
                if (item) { close(); editCharacter(item); }
              } else if (hit.type === 'lore') {
                const item = state.bundle.lore.find((x) => x.id === hit.id);
                if (item) { close(); editLore(item); }
              } else if (hit.type === 'foreshadow') {
                const item = state.bundle.foreshadows.find((x) => x.id === hit.id);
                if (item) { close(); editForeshadow(item); }
              } else if (hit.type === 'material') {
                const item = state.bundle.materials.find((x) => x.id === hit.id);
                if (item) { close(); openMaterial(item, true); }
              }
            });
          });
        } catch (e) {
          meta.textContent = '检索失败：' + e.message;
        }
      };

      $('[data-search]', root).addEventListener('click', run);
      $('[data-open-replace]', root)?.addEventListener('click', () => {
        const q = input.value.trim();
        close();
        if (window.inkweaveReplace) window.inkweaveReplace({ query: q });
        else toast('替换面板还没加载好，请从工具箱打开', true);
      });
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); run(); }
      });
      setTimeout(() => input.focus(), 50);
    },
  });
}

function openSettings() {
  const c = state.config;
  const body = `
    <div class="form-hint">
      兼容 OpenAI Chat Completions 协议的服务均可：DeepSeek、Kimi、通义、OpenAI、本地 vLLM / Ollama。<br>
      不填 Key 时自动使用内置演示引擎，所有功能照常可走通。
    </div>
    <div class="form-grid">
      ${field({ name: 'baseUrl', label: 'Base URL', full: true, placeholder: 'https://api.deepseek.com/v1' }, c)}
      ${field({ name: 'apiKey', label: 'API Key', type: 'password', full: true, placeholder: c.hasKey ? '已保存 ' + c.keyHint + '，留空不修改' : 'sk-…' }, {})}
      ${field({ name: 'model', label: '默认模型', placeholder: 'deepseek-chat' }, c)}
      ${field({ name: 'embeddingUrl', label: 'Embedding URL（可选）', full: true, placeholder: 'https://api.openai.com/v1/embeddings' }, c)}
      ${field({ name: 'embeddingModel', label: 'Embedding 模型（可选）', placeholder: 'text-embedding-3-small' }, c)}
      ${field({ name: 'embeddingApiKey', label: 'Embedding API Key（可选，留空沿用 API Key）', type: 'password', placeholder: c.hasEmbeddingKey ? '已保存 ' + c.embeddingKeyHint + '，留空不修改' : '不填则沿用上面的 API Key' }, {})}
      ${field({ name: 'temperature', label: '默认温度', type: 'number', min: 0, max: 2 }, c)}
      ${field({ name: 'contextChars', label: '上下文预算（字）', type: 'number', min: 2000, step: 1000 }, c)}
      ${field({ name: 'targetChars', label: '默认目标字数', type: 'number', min: 200, step: 100 }, c)}
      ${field({ name: 'priceIn', label: '输入价（元/百万 tokens）', type: 'number', min: 0, step: 0.1, placeholder: '0 = 只统计 token' }, c)}
      ${field({ name: 'priceOut', label: '输出价（元/百万 tokens）', type: 'number', min: 0, step: 0.1, placeholder: '0 = 只统计 token' }, c)}
    </div>
    <div class="route-box">
      <div class="route-head">按任务路由</div>
      <div class="form-hint">只覆盖模型与温度，Base URL / Key 共用；模型留空则用默认模型。</div>
      <div class="route-grid">
        ${routeRow('draft', '正文创作', c.routes?.draft, c.temperature)}
        ${routeRow('plan', '章纲策划', c.routes?.plan, c.temperature)}
        ${routeRow('check', '摘要检查', c.routes?.check, c.temperature)}
        ${routeRow('state', '状态结算', c.routes?.state, c.temperature)}
      </div>
    </div>
    <div class="route-box">
      <div class="route-head">本地检索（可选）</div>
      <label class="checkbox-row"><input type="checkbox" id="cfgSemantic" ${c.semanticSearch ? 'checked' : ''}> 启用检索召回（中文二元组 + BM25，不联网）</label>
      <label class="checkbox-row"><input type="checkbox" id="cfgHybrid" ${c.hybridSearch ? 'checked' : ''}> 混合检索（BM25 + 远程 embedding；需要上面的 Embedding 配置）</label>
      <div class="field-row" style="margin-top:6px">
        <div class="field-col">
          <label class="field-label">召回条数</label>
          <input id="cfgTopK" class="field-input" type="number" min="1" max="8" value="${c.semanticTopK || 3}">
        </div>
      </div>
      <div class="form-hint">默认关闭。开启检索后每次生成会检索本书正文、人物、设定、伏笔与素材并加入上下文。混合检索会调用远程 /embeddings；未配置或调用失败时自动回退 BM25。</div>
    </div>
    <div id="testResult" class="form-hint" style="margin-top:10px"></div>
    <div class="desktop-box">
      <div class="desktop-head">桌面应用</div>
      <div class="form-hint">安装后可拥有独立窗口，不显示地址栏与标签页；退出会停止本地服务。</div>
      <div class="desktop-actions">
        <button type="button" class="ghost-btn" data-install>安装为桌面应用</button>
        <button type="button" class="danger-btn" data-quit>退出墨织</button>
      </div>
    </div>`;

  showModal({
    title: '模型与上下文设置',
    body,
    actionsHtml: '<button class="ghost-btn" data-test>测试连接</button><button class="primary-btn" data-submit>保存设置</button>',
    onMount(root, close) {
      const form = $('.form-grid', root);
      $('[data-install]', root).addEventListener('click', installApp);
      $('[data-quit]', root).addEventListener('click', quitApp);
      $('[data-test]', root).addEventListener('click', async () => {
        const btn = $('[data-test]', root);
        const out = $('#testResult', root);
        const data = collect(form);
        btn.disabled = true;
        out.textContent = '正在测试…';
        try {
          const payload = { baseUrl: data.baseUrl, model: data.model };
          if (data.apiKey) payload.apiKey = data.apiKey;
          const res = await api('/api/ai/test', { method: 'POST', body: JSON.stringify(payload) });
          out.textContent = res.message;
          out.style.color = res.ok ? 'var(--ok)' : 'var(--danger)';
        } catch (e) {
          out.textContent = e.message;
          out.style.color = 'var(--danger)';
        } finally { btn.disabled = false; }
      });
      $('[data-submit]', root).addEventListener('click', async () => {
        const data = collect(form);
        const routes = {};
        $$('.route-row', root).forEach((row) => {
          const temperature = $('.route-temp', row).value.trim();
          routes[row.dataset.route] = {
            model: $('.route-model', row).value.trim(),
            temperature: temperature === '' ? null : Number(temperature),
          };
        });
        const payload = {
          baseUrl: data.baseUrl, model: data.model, temperature: data.temperature,
          contextChars: data.contextChars, targetChars: data.targetChars, routes,
          priceIn: Number(data.priceIn) || 0, priceOut: Number(data.priceOut) || 0,
          semanticSearch: $('#cfgSemantic', root).checked,
          semanticTopK: Number($('#cfgTopK', root).value) || 3,
          embeddingUrl: data.embeddingUrl || '',
          embeddingModel: data.embeddingModel || '',
          hybridSearch: $('#cfgHybrid', root).checked,
        };
        if (data.apiKey) payload.apiKey = data.apiKey;
        if (data.embeddingApiKey) payload.embeddingApiKey = data.embeddingApiKey;
        try {
          state.config = await api('/api/ai/config', { method: 'PATCH', body: JSON.stringify(payload) });
          els.aiTarget.value = state.config.targetChars || 1200;
          await reloadBundle();
          updateDemoBadge();
          close();
          toast('设置已保存');
        } catch (e) { toast(e.message, true); }
      });
    },
  });
}

/* ---------------- AI ---------------- */
function renderModes() {
  els.aiModes.innerHTML = MODES.map((m) =>
    `<button class="mode-btn ${m.id === state.aiMode ? 'active' : ''}" data-mode="${m.id}">${m.label}</button>`).join('');
}

function selectionText() {
  const ta = els.editor;
  if (ta.selectionStart === ta.selectionEnd) return '';
  return ta.value.slice(ta.selectionStart, ta.selectionEnd);
}

function aiPayload() {
  const mode = MODES.find((m) => m.id === state.aiMode);
  const selection = mode?.sel ? selectionText() : '';
  return {
    projectId: state.projectId,
    chapterId: state.currentChapterId,
    mode: state.aiMode,
    instruction: els.aiInstruction.value.trim(),
    targetChars: Number(els.aiTarget.value) || 1200,
    promptTemplateId: state.promptTemplateId || '',
    selection,
  };
}

function setStreaming(on) {
  state.streaming = on;
  els.aiRun.disabled = on;
  els.aiMulti.disabled = on;
  els.aiStop.classList.toggle('hidden', !on);
  els.aiOutput.classList.toggle('streaming', on);
}

function candKey() {
  return (state.currentChapterId || 'none') + ':' + state.aiMode;
}

function getCandEntry(create = false) {
  const key = candKey();
  if (!state.aiStore[key] && create) state.aiStore[key] = { list: [], index: 0 };
  return state.aiStore[key] || null;
}

function pushCandidate(text) {
  const entry = getCandEntry(true);
  entry.list.push(text);
  if (entry.list.length > 6) entry.list.shift();
  entry.index = entry.list.length - 1;
  renderCandidateState();
}

function renderCandidateState() {
  const entry = getCandEntry(false);
  const text = entry && entry.list.length ? entry.list[entry.index] : '';
  state.aiText = text;
  els.aiOutput.textContent = text;
  const multi = !!entry && entry.list.length > 1;
  els.candidateNav.classList.toggle('hidden', !multi);
  if (multi) els.candidatePos.textContent = `${entry.index + 1}/${entry.list.length}`;
  els.aiOutputActions.classList.toggle('hidden', !text.trim());
  if (text.trim()) {
    els.aiOutputActions.querySelector('[data-act="save-summary"]')
      .classList.toggle('hidden', state.aiMode !== 'summary');
    els.aiOutputActions.querySelector('[data-act="save-volume"]')
      .classList.toggle('hidden', state.aiMode !== 'volume');
  }
}

function syncCandidateDisplay() {
  if (state.streaming) return;
  const entry = getCandEntry(false);
  if (entry && entry.list.length) {
    renderCandidateState();
    els.aiStatus.textContent = entry.list.length > 1
      ? `候选 ${entry.index + 1} / ${entry.list.length}` : '就绪';
    els.aiStatus.style.color = '';
  } else {
    state.aiText = '';
    els.aiOutput.textContent = '';
    els.aiOutputActions.classList.add('hidden');
    els.candidateNav.classList.add('hidden');
    els.aiStatus.textContent = '就绪';
    els.aiStatus.style.color = '';
  }
}

function stepCandidate(dir) {
  const entry = getCandEntry(false);
  if (!entry || entry.list.length < 2) return;
  entry.index = (entry.index + dir + entry.list.length) % entry.list.length;
  renderCandidateState();
  els.aiStatus.textContent = `候选 ${entry.index + 1} / ${entry.list.length}`;
  els.aiStatus.style.color = '';
}

function hideRankPanel() {
  els.multiRank.classList.add('hidden');
  els.multiRank.innerHTML = '';
  state.multiRank = null;
}

function renderRankPanel(result) {
  if (!result || !result.items.length) return hideRankPanel();
  state.multiRank = result;
  els.multiRank.classList.remove('hidden');
  els.multiRank.innerHTML = `<div class="rank-head">三稿排序 · 最佳 ${result.items[0].score} 分</div>`
    + result.items.map((c, i) => `<div class="rank-row ${i === 0 ? 'best' : ''}">
        <span class="rank-no">${i + 1}</span>
        <span class="rank-score">${c.score}</span>
        <span class="rank-reasons" title="${esc(c.reasons.join(' · '))}">${esc(c.reasons.join(' · '))}</span>
        <button class="ghost-btn" data-rank-view="${i}">查看</button>
      </div>`).join('');
  $$('[data-rank-view]', els.multiRank).forEach((btn) => {
    btn.addEventListener('click', () => showRanked(Number(btn.dataset.rankView)));
  });
}

function showRanked(index) {
  const result = state.multiRank;
  const entry = getCandEntry(false);
  if (!result || !entry || index < 0 || index >= result.items.length) return;
  entry.index = result.base + index;
  renderCandidateState();
  els.aiStatus.textContent = `第 ${index + 1} 名 · ${result.items[index].score} 分`;
  els.aiStatus.style.color = '';
  $$('.rank-row', els.multiRank).forEach((row, i) => row.classList.toggle('best', i === index));
}

async function runMulti() {
  if (state.streaming) return;
  if (!state.currentChapterId) return toast('先建一章再生成', true);
  const mode = MODES.find((m) => m.id === state.aiMode);
  const selection = mode?.sel ? selectionText() : '';
  if (mode?.sel && !selection) {
    return toast('这个模式需要先在正文里选中一段文字', true);
  }

  hideRankPanel();
  els.aiOutput.textContent = '';
  els.aiOutputActions.classList.add('hidden');
  els.candidateNav.classList.add('hidden');
  els.aiMeta.textContent = '';
  els.aiStatus.textContent = '正在生成 3 稿…';
  els.aiStatus.style.color = '';
  state.controller = new AbortController();
  setStreaming(true);

  try {
    const res = await api('/api/ai/candidates', {
      method: 'POST',
      body: JSON.stringify({ ...aiPayload(), count: 3 }),
      signal: state.controller.signal,
    });
    const candidates = res.candidates || [];
    if (!candidates.length) throw new Error('没有生成内容');

    const entry = getCandEntry(true);
    candidates.forEach((c) => entry.list.push(c.text));
    while (entry.list.length > 6) entry.list.shift();
    const base = Math.max(0, entry.list.length - candidates.length);
    entry.index = base;
    renderCandidateState();

    const items = candidates.map((c) => ({ score: c.score, reasons: c.reasons || [] }));
    renderRankPanel({ base, items });
    els.aiStatus.textContent = `三稿 · 最佳 ${items[0].score} 分`;
    els.aiMeta.textContent = res.demo ? '演示引擎 · 本地排序' : `模型 · ${res.model || ''} · 本地排序`;
  } catch (e) {
    if (e.name === 'AbortError') {
      els.aiStatus.textContent = '已停止';
    } else {
      els.aiStatus.textContent = '生成失败';
      els.aiStatus.style.color = 'var(--danger)';
      toast(e.message, true);
    }
  } finally {
    setStreaming(false);
    state.controller = null;
  }
}

async function runAI() {
  if (state.streaming) return;
  if (!state.currentChapterId) return toast('先建一章再生成', true);
  const mode = MODES.find((m) => m.id === state.aiMode);
  const selection = mode?.sel ? selectionText() : '';
  if (mode?.sel && !selection) {
    return toast('这个模式需要先在正文里选中一段文字', true);
  }

  state.streamText = '';
  els.aiOutput.textContent = '';
  els.aiOutputActions.classList.add('hidden');
  els.candidateNav.classList.add('hidden');
  hideRankPanel();
  els.aiMeta.textContent = '';
  els.aiStatus.textContent = '正在装配上下文…';
  els.aiStatus.style.color = '';
  setStreaming(true);
  els.contextPreview.open = false;

  state.controller = new AbortController();
  let errorMessage = '';
  try {
    const res = await fetch('/api/ai/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(aiPayload()),
      signal: state.controller.signal,
    });
    if (!res.ok) {
      let msg = '生成失败';
      try { const j = await res.json(); msg = j.error || msg; } catch (e) { /* ignore */ }
      throw new Error(msg);
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split('\n\n');
      buffer = blocks.pop() || '';
      for (const block of blocks) {
        const line = block.split('\n').find((l) => l.startsWith('data:'));
        if (!line) continue;
        let evt;
        try { evt = JSON.parse(line.slice(5).trim()); } catch (e) { continue; }
        if (evt.type === 'meta') {
          state.demo = evt.demo;
          els.aiStatus.textContent = evt.demo ? '演示引擎生成中…' : '模型生成中…';
          const s = evt.stats || {};
          const bits = [`上下文 ${fmt(s.chars)} / ${fmt(s.budget)} 字`, `词条 ${(s.lore || []).length}`];
          if (s.timeline) bits.push(`时间线 ${s.timeline}`);
          if (s.futureOutline) bits.push(`后续 ${s.futureOutline} 章`);
          els.aiMeta.textContent = bits.join(' · ');
          els.aiMeta.title = (s.loreHits || []).map((h) => `${h.title}（${h.reason}）`).join('\n');
        } else if (evt.type === 'delta') {
          state.streamText += evt.text;
          els.aiOutput.textContent = state.streamText;
          els.aiOutput.scrollTop = els.aiOutput.scrollHeight;
        } else if (evt.type === 'done') {
          if (evt.usage) state.lastUsage = evt.usage;
        } else if (evt.type === 'error') {
          errorMessage = evt.message;
        }
      }
    }
    if (errorMessage) {
      syncCandidateDisplay();
      els.aiStatus.textContent = '生成失败';
      els.aiStatus.style.color = 'var(--danger)';
      toast(errorMessage, true);
    } else if (state.streamText.trim()) {
      pushCandidate(state.streamText);
      const entry = getCandEntry(false);
      els.aiStatus.textContent = entry.list.length > 1
        ? `第 ${entry.index + 1} / ${entry.list.length} 稿 · 完成 ${nowTime()}`
        : '生成完成 ' + nowTime();
      if (state.lastUsage) {
        els.aiMeta.textContent += ` · 本次 ${fmt((state.lastUsage.prompt || 0) + (state.lastUsage.completion || 0))} tokens${state.lastUsage.estimated ? '（估）' : ''}`;
      }
    } else {
      syncCandidateDisplay();
      els.aiStatus.textContent = '没有生成内容';
    }
  } catch (e) {
    if (e.name === 'AbortError') {
      if (state.streamText.trim()) {
        pushCandidate(state.streamText);
        els.aiStatus.textContent = '已停止，这一稿已保留';
      } else {
        syncCandidateDisplay();
        els.aiStatus.textContent = '已停止';
      }
    } else {
      syncCandidateDisplay();
      els.aiStatus.textContent = '生成失败';
      els.aiStatus.style.color = 'var(--danger)';
      toast(e.message, true);
    }
  } finally {
    setStreaming(false);
    state.controller = null;
    state.streamText = '';
    state.lastUsage = null;
    refreshUsage();
    renderLeftStats();
  }
}

function stopAI() {
  if (state.controller) state.controller.abort();
}

async function previewContext() {
  try {
    const data = await api('/api/ai/preview', { method: 'POST', body: JSON.stringify(aiPayload()) });
    const stats = data.stats || {};
    const header = `上下文 ${fmt(stats.chars)} / ${fmt(stats.budget)} 字\n收录：${(stats.included || []).join('、')}\n命中词条：${(stats.lore || []).join('、') || '无'}\n人物：${(stats.characters || []).join('、')}\n\n` + '─'.repeat(30) + '\n\n';
    els.contextText.textContent = header + (data.messages[1]?.content || '');
    els.contextPreview.open = true;
  } catch (e) {
    toast(e.message, true);
  }
}

async function applyAIText(kind) {
  const text = state.aiText.trim();
  if (!text) return;
  const ch = currentChapter();
  if (!ch) return;
  const ta = els.editor;
  if (ta.value.trim()) {
    try {
      await api(`/api/chapters/${ch.id}/versions`, {
        method: 'POST', body: JSON.stringify({ note: 'AI 插入前自动备份' }),
      });
    } catch (e) { /* 备份失败不阻塞插入 */ }
  }
  if (kind === 'insert') {
    ta.setRangeText(text, ta.selectionStart, ta.selectionEnd, 'end');
  } else if (kind === 'append') {
    ta.value = ta.value.replace(/\s+$/, '') + (ta.value.trim() ? '\n\n' : '') + text + '\n';
    ta.selectionStart = ta.selectionEnd = ta.value.length;
  }
  ch.content = ta.value;
  updateCounts();
  updateCursor();
  markDirty(true);
  toast(kind === 'insert' ? '已插入正文（已自动备份）' : '已追加到章末（已自动备份）');
}

async function saveSummary() {
  const ch = currentChapter();
  if (!ch || !state.aiText.trim()) return;
  await patchItem('chapters', ch.id, { summary: state.aiText.trim() });
  ch.summary = state.aiText.trim();
  els.chapterSummary.value = ch.summary;
  renderLeft();
  toast('已存为本章摘要，后续章节会自动带上');
}

async function saveVolumeSummary() {
  const ch = currentChapter();
  const text = state.aiText.trim();
  if (!ch || !text) return;
  const volume = (ch.volume || '').trim();
  if (!volume) return toast('本章还没有卷名，先在大纲里给卷命名', true);
  const existing = (state.bundle.volumes || []).find((v) => v.volume === volume);
  if (existing) await patchItem('volumes', existing.id, { summary: text });
  else await createItem('volumes', { volume, summary: text });
  await reloadBundle();
  toast('已存为卷回顾，后续卷的上下文会自动带上');
}

const VOLUME_FIELDS = [
  { name: 'volume', label: '卷名', full: true },
  { name: 'summary', label: '卷回顾', type: 'textarea', full: true, rows: 7 },
];

function editVolume(v) {
  formModal({
    title: '卷回顾 · ' + (v.volume || ''),
    fields: VOLUME_FIELDS,
    values: v,
    onSubmit: async (data) => {
      if (!data.volume) throw new Error('请填写卷名');
      await patchItem('volumes', v.id, data);
      await reloadBundle();
      toast('卷回顾已保存');
    },
    onDelete: async () => {
      await deleteItem('volumes', v.id);
      await reloadBundle();
      toast('卷回顾已删除');
    },
  });
}

/* ---------------- chapter versions ---------------- */
function fmtVersionTime(iso) {
  if (!iso) return '';
  return iso.slice(5, 16).replace('T', ' ');
}

function gateResultsHtml(gate) {
  if (!gate || !gate.results || !gate.results.length) {
    return '<div class="form-hint">还没有门禁结果。填好合同后点「运行门禁」。</div>';
  }
  const labels = { pass: '通过', warn: '待确认', fail: '未通过' };
  const rows = gate.results.map((r) => `<div class="gate-row">
    <span class="gate-status ${r.status}">${labels[r.status] || r.status}</span>
    <span class="gate-label">${esc(r.label)}</span>
    <span class="gate-note">${esc(r.note)}</span>
  </div>`).join('');
  return `<div class="gate-summary ${gate.passed ? 'ok' : 'fail'}">
    门禁 ${gate.passed ? '通过' : '未通过'} · 通过 ${gate.summary.pass} / 待确认 ${gate.summary.warn} / 未通过 ${gate.summary.fail}
  </div><div class="gate-list">${rows}</div>`;
}

function openContract() {
  const ch = currentChapter();
  if (!ch) return;
  const contract = ch.contract || {};
  const body = `
    <div class="form-hint">合同会写进生成上下文；门禁在本地检查，不调用模型。</div>
    <label class="field-label">必须发生（每行一条）</label>
    <textarea id="ctMust" class="field-input" rows="3" placeholder="例：沈砚进入灯楼三层，看见无名灯">${esc((contract.must || []).join('\n'))}</textarea>
    <label class="field-label">不能出现（每行一条）</label>
    <textarea id="ctAvoid" class="field-input" rows="2" placeholder="例：苏晚灯说出真相">${esc((contract.avoid || []).join('\n'))}</textarea>
    <div class="form-grid">
      <div class="form-field"><label>视角人物</label><input id="ctPov" class="field-input" value="${esc(contract.pov || '')}" placeholder="如：沈砚"></div>
      <div class="form-field"><label>章末必须达成</label><input id="ctEnding" class="field-input" value="${esc(contract.ending || '')}" placeholder="如：拿到灯册"></div>
    </div>
    <div id="gateResults" class="gate-results">${gateResultsHtml(ch.gate)}</div>`;

  showModal({
    title: '章合同 · ' + (ch.title || ''),
    body,
    actionsHtml: '<button class="ghost-btn" data-check>运行门禁</button><button class="primary-btn" data-save>保存合同</button>',
    cancelLabel: '关闭',
    onMount(root) {
      const read = () => ({
        must: $('#ctMust', root).value.split('\n').map((s) => s.trim()).filter(Boolean),
        avoid: $('#ctAvoid', root).value.split('\n').map((s) => s.trim()).filter(Boolean),
        pov: $('#ctPov', root).value.trim(),
        ending: $('#ctEnding', root).value.trim(),
      });
      const save = async () => {
        const data = read();
        await patchItem('chapters', ch.id, { contract: data });
        ch.contract = data;
        els.contractBtn.classList.toggle('has-contract', contractExists(ch));
        renderLeft();
        return data;
      };

      $('[data-save]', root).addEventListener('click', async () => {
        try { await save(); toast('合同已保存'); } catch (e) { toast(e.message, true); }
      });

      $('[data-check]', root).addEventListener('click', async () => {
        try {
          await save();
          const res = await api(`/api/chapters/${ch.id}/gate`, { method: 'POST', body: '{}' });
          ch.gate = res.gate;
          $('#gateResults', root).innerHTML = gateResultsHtml(ch.gate);
          renderLeft();
          toast(ch.gate.passed ? '门禁通过' : '门禁未通过');
        } catch (e) {
          toast('检查失败：' + e.message, true);
        }
      });
    },
  });
}

async function openVersions() {
  if (!state.currentChapterId) return;
  if (state.dirty) await saveChapter();
  const [data, branchData] = await Promise.all([
    api(`/api/chapters/${state.currentChapterId}/versions`),
    api(`/api/chapters/${state.currentChapterId}/branches`),
  ]);
  showVersionModal(data.versions || [], branchData.branches || []);
}

function showVersionModal(versions, branches = []) {
  const ch = currentChapter();
  const rows = versions.map((v) => `
    <div class="version-row">
      <div class="version-main">
        <span class="version-time">${esc(fmtVersionTime(v.createdAt))}</span>
        <span class="version-words">${fmt(v.words)} 字</span>
        <span class="version-note">${esc(v.note || '')}</span>
      </div>
      <div class="version-actions">
        <button class="mini-btn" data-restore="${v.id}">恢复</button>
        <button class="mini-btn" data-del-version="${v.id}">删除</button>
      </div>
    </div>`).join('');
  const body = `
    <div class="version-toolbar">
      <span>分支 ${branches.length} 个 · 命名剧情线/备选稿，可安全切换</span>
      <button class="mini-btn" data-add-branch>＋ 存当前为分支</button>
    </div>
    <div class="version-list branch-list">${branches.map((b) => `
      <div class="version-row branch-row">
        <div class="version-main">
          <span class="version-time">◈ ${esc(b.name || '未命名分支')}</span>
          <span class="version-words">${fmt(b.words)} 字</span>
          <span class="version-note">${esc(b.note || '')}</span>
        </div>
        <div class="version-actions">
          <button class="mini-btn" data-branch-switch="${b.id}">切换</button>
          <button class="mini-btn" data-branch-rename="${b.id}">改名</button>
          <button class="mini-btn" data-branch-del="${b.id}">删除</button>
        </div>
      </div>`).join('') || '<div class="empty-state"><strong>还没有分支</strong>把当前稿存成命名分支，之后可随时切换。</div>'}</div>
    <div class="version-toolbar">
      <span>共 ${versions.length} 个快照 · 每章最多保留 20 个</span>
      <button class="mini-btn" data-snapshot>＋ 存快照</button>
    </div>
    <div class="version-list">${rows || '<div class="empty-state"><strong>还没有快照</strong>存一个快照，或让 AI 插入正文——插入前会自动备份。</div>'}</div>`;

  showModal({
    title: '版本历史 · ' + (ch?.title || ''),
    body,
    actionsHtml: '',
    cancelLabel: '关闭',
    onMount(root, close) {
      $('[data-snapshot]', root).addEventListener('click', async () => {
        try {
          await api(`/api/chapters/${state.currentChapterId}/versions`, {
            method: 'POST', body: JSON.stringify({ note: '手动快照' }),
          });
          close();
          await openVersions();
          toast('已存快照');
        } catch (e) { toast(e.message, true); }
      });
      $('[data-add-branch]', root).addEventListener('click', async () => {
        const name = prompt('分支名称（例如：暴雨线 / 开门版）', '分支 ' + (branches.length + 1));
        if (!name || !name.trim()) return;
        try {
          await api(`/api/chapters/${state.currentChapterId}/branches`, {
            method: 'POST', body: JSON.stringify({ name: name.trim() }),
          });
          close();
          await openVersions();
          toast('已存为分支');
        } catch (e) { toast(e.message, true); }
      });
      root.addEventListener('click', async (e) => {
        const restoreBtn = e.target.closest('[data-restore]');
        const delBtn = e.target.closest('[data-del-version]');
        if (restoreBtn) {
          if (!confirm('恢复到这个版本？当前内容会先自动备份。')) return;
          try {
            const res = await api(`/api/chapters/${state.currentChapterId}/versions/${restoreBtn.dataset.restore}/restore`, {
              method: 'POST', body: '{}',
            });
            const idx = state.bundle.chapters.findIndex((c) => c.id === res.chapter.id);
            if (idx >= 0) state.bundle.chapters[idx] = res.chapter;
            state.dirty = false;
            state.deslop = null;
            state.audit = null;
            state.revision = null;
            state.auditOpening = null;
            renderEditor();
            renderLeft();
            renderLeftStats();
            setSaveState('已恢复 ' + nowTime());
            close();
            toast('已恢复该版本');
          } catch (err) { toast(err.message, true); }
        }
        if (delBtn) {
          if (!confirm('删除这个快照？')) return;
          try {
            await api(`/api/chapters/${state.currentChapterId}/versions/${delBtn.dataset.delVersion}`, { method: 'DELETE' });
            close();
            await openVersions();
          } catch (err) { toast(err.message, true); }
        }
        const branchSwitch = e.target.closest('[data-branch-switch]');
        if (branchSwitch) {
          if (!confirm('切换到该分支？当前正文会先自动备份为版本。')) return;
          try {
            const res = await api(`/api/chapters/${state.currentChapterId}/branches/${branchSwitch.dataset.branchSwitch}/restore`, {
              method: 'POST', body: '{}',
            });
            const idx = state.bundle.chapters.findIndex((c) => c.id === res.chapter.id);
            if (idx >= 0) state.bundle.chapters[idx] = res.chapter;
            state.dirty = false;
            state.deslop = null;
            state.audit = null;
            state.revision = null;
            state.auditOpening = null;
            renderEditor();
            renderLeft();
            renderLeftStats();
            setSaveState('已切换分支 ' + nowTime());
            close();
            toast('已切换到该分支');
          } catch (err) { toast(err.message, true); }
        }
        const branchRename = e.target.closest('[data-branch-rename]');
        if (branchRename) {
          const branch = branches.find((b) => b.id === branchRename.dataset.branchRename);
          const name = prompt('新的分支名称', branch?.name || '');
          if (!name || !name.trim()) return;
          try {
            await api(`/api/chapters/${state.currentChapterId}/branches/${branchRename.dataset.branchRename}`, {
              method: 'PATCH', body: JSON.stringify({ name: name.trim() }),
            });
            close();
            await openVersions();
          } catch (err) { toast(err.message, true); }
        }
        const branchDel = e.target.closest('[data-branch-del]');
        if (branchDel) {
          if (!confirm('删除这个分支？删除后不可恢复（当前正文不受影响）。')) return;
          try {
            await api(`/api/chapters/${state.currentChapterId}/branches/${branchDel.dataset.branchDel}`, { method: 'DELETE' });
            close();
            await openVersions();
          } catch (err) { toast(err.message, true); }
        }
      });
    },
  });
}

async function copyAI() {
  try {
    await navigator.clipboard.writeText(state.aiText);
    toast('已复制');
  } catch (e) {
    toast('复制失败，请手动选择', true);
  }
}

async function installApp() {
  if (window.matchMedia('(display-mode: standalone)').matches) {
    return toast('已经在桌面应用模式运行');
  }
  if (!deferredInstall) {
    return toast('当前浏览器未提供一键安装：用 Edge 菜单 →「应用」→「安装此站点为应用」', true);
  }
  deferredInstall.prompt();
  const choice = await deferredInstall.userChoice.catch(() => null);
  deferredInstall = null;
  if (choice?.outcome === 'accepted') toast('安装已开始，稍后可从桌面或开始菜单启动');
}

async function quitApp() {
  if (!confirm('退出墨织会停止本地服务，请确认修改已保存。')) return;
  try {
    await fetch('/api/shutdown', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-InkWeave-Action': 'quit' },
      body: '{}',
    });
  } catch (e) { /* 服务可能已经退出 */ }
  const overlay = document.createElement('div');
  overlay.className = 'quit-screen';
  overlay.innerHTML = '<div><strong>墨织已退出</strong><span>可以关闭这个窗口了</span></div>';
  document.body.appendChild(overlay);
  setTimeout(() => { try { window.close(); } catch (e) { /* ignore */ } }, 700);
}

/* ---------------- reload ---------------- */
async function reloadBundle() {
  const bundle = await api('/api/projects/' + state.projectId);
  state.bundle = bundle;
  if (!bundle.chapters.some((c) => c.id === state.currentChapterId)) {
    state.currentChapterId = bundle.chapters[0]?.id || null;
    renderEditor();
  }
  renderLeft();
  renderLeftStats();
  renderRightPanel();
  if (state.qrOpen) renderQuickRef();
  updateDemoBadge();
}

/* ---------------- toast ---------------- */
/* ---------------- 去 AI 味 ---------------- */
function diffHtml(a, b) {
  const left = String(a ?? '');
  const right = String(b ?? '');
  if (left === right) return esc(left).replace(/\n/g, '<br>');
  const A = Array.from(left);
  const B = Array.from(right);
  if (A.length > 420 || B.length > 420) {
    return '<span class="diff-more">段落较长，字符级标亮已省略；请展开下方原文/改写对照。</span>';
  }
  const n = A.length;
  const m = B.length;
  const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  let i = 0; let j = 0; let out = '';
  while (i < n && j < m) {
    if (A[i] === B[j]) {
      out += esc(A[i]); i += 1; j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      out += `<del>${esc(A[i])}</del>`; i += 1;
    } else {
      out += `<ins>${esc(B[j])}</ins>`; j += 1;
    }
  }
  while (i < n) { out += `<del>${esc(A[i])}</del>`; i += 1; }
  while (j < m) { out += `<ins>${esc(B[j])}</ins>`; j += 1; }
  return out.replace(/\n/g, '<br>');
}

function renderQuality() {
  const entry = state.deslop;
  if (!entry) {
    els.deslopScore.className = 'quality-score quality-empty';
    els.deslopScore.textContent = '还没有扫描。先写一段，再点「扫描」。';
    els.deslopMetrics.innerHTML = '';
    els.deslopHits.innerHTML = '';
    els.deslopSuggestInfo.textContent = '扫描后可生成段落级改写建议';
    els.deslopSuggestions.innerHTML = '';
    els.deslopApplyBtn.classList.add('hidden');
    return;
  }
  const scan = entry.scan || {};
  const score = Number(scan.score || 0);
  const scoreClass = score >= 65 ? 'quality-bad' : score >= 20 ? 'quality-warn' : 'quality-ok';
  els.deslopScore.className = 'quality-score ' + scoreClass;
  els.deslopScore.innerHTML = `<div class="quality-score-value">${score}<span>/100</span></div>
    <div><strong>${esc(scan.grade || '')}</strong><small>${esc(scan.summary || '')}</small></div>`;
  const metrics = scan.metrics || {};
  els.deslopMetrics.innerHTML = [
    ['字数', metrics.chars], ['段落', metrics.paragraphs], ['对话对', metrics.dialoguePairs],
    ['破折号', metrics.emDashes], ['省略号', metrics.ellipses],
  ].map(([label, value]) => `<span class="tag">${label} · ${fmt(value)}</span>`).join('');
  const hits = scan.hits || [];
  els.deslopHits.innerHTML = hits.length
    ? hits.slice(0, 40).map((hit) => `<div class="quality-hit ${esc(hit.severity)}">
        <div class="quality-hit-head"><span class="tag">${esc(hit.category)}</span>
          <strong>${esc(hit.label)}</strong><span class="quality-hit-line">第 ${hit.line} 行${hit.count > 1 ? ' · ×' + hit.count : ''}</span></div>
        <div class="quality-hit-text">${esc(hit.snippet)}</div>
        <div class="quality-hit-advice">${esc(hit.advice)}</div>
      </div>`).join('')
    : '<div class="quality-empty">没有检测到明显 AI 腔模式。</div>';
  const suggestions = entry.suggestions || [];
  els.deslopSuggestInfo.textContent = suggestions.length
    ? `已生成 ${suggestions.length} 条建议`
    : entry.suggested ? '没有生成改写建议' : '扫描后可生成段落级改写建议';
  if (!suggestions.length) {
    els.deslopSuggestions.innerHTML = entry.suggested
      ? '<div class="quality-empty">没有可改写的段落建议；可以继续人工润色或调整扫描范围。</div>' : '';
    els.deslopApplyBtn.classList.add('hidden');
    return;
  }
  els.deslopSuggestions.innerHTML = `<div class="deslop-sug-head">
      <label><input type="checkbox" id="deslopAll" checked> 全选</label>
      <span class="panel-note">${entry.demo ? '演示改写建议' : '模型改写建议'} · 只替换原文中仍存在的段落</span>
    </div>` + suggestions.map((sug, index) => `<div class="deslop-suggestion" data-sug-card="${index}">
      <div class="deslop-sug-head">
        <label><input type="checkbox" data-deslop-sug="${index}" checked>
          <strong>第 ${sug.index + 1} 段</strong></label>
        <span class="deslop-sug-reason">${esc(sug.reason || '')}</span>
      </div>
      <div class="deslop-diff">${diffHtml(sug.original, sug.rewrite)}</div>
      <details><summary>原文 / 改写对照</summary>
        <div class="deslop-original">${esc(sug.original)}</div>
        <div class="deslop-rewrite">${esc(sug.rewrite)}</div>
      </details>
    </div>`).join('');
  els.deslopApplyBtn.classList.remove('hidden');
}

function setDeslopBusy(busy) {
  state.deslopBusy = busy;
  els.deslopScanBtn.disabled = busy;
  els.deslopSuggestBtn.disabled = busy;
  els.deslopApplyBtn.disabled = busy;
}

async function scanDeslop() {
  if (state.deslopBusy) return;
  const chapter = currentChapter();
  if (!chapter) return toast('先建一章再扫描', true);
  const text = els.editor.value;
  if (!text.trim()) return toast('正文为空，先写一段再扫描', true);
  const chapterId = state.currentChapterId;
  setDeslopBusy(true);
  els.deslopScore.className = 'quality-score quality-empty';
  els.deslopScore.textContent = '正在本地扫描…';
  try {
    const res = await api('/api/deslop/scan', { method: 'POST', body: JSON.stringify({ text }) });
    if (state.currentChapterId !== chapterId) return;
    state.deslop = { scan: res.scan, suggestions: [], suggested: false, demo: false };
    renderQuality();
  } catch (e) {
    toast(e.message, true);
    renderQuality();
  } finally {
    setDeslopBusy(false);
  }
}

async function suggestDeslop() {
  if (state.deslopBusy) return;
  const chapter = currentChapter();
  if (!chapter) return toast('先建一章再生成建议', true);
  const text = els.editor.value;
  if (!text.trim()) return toast('正文为空，先写一段', true);
  const chapterId = state.currentChapterId;
  setDeslopBusy(true);
  els.deslopSuggestInfo.textContent = '正在生成段落改写建议…';
  try {
    const res = await api(`/api/chapters/${chapterId}/deslop/suggest`, {
      method: 'POST', body: JSON.stringify({ text }),
    });
    if (state.currentChapterId !== chapterId) return;
    state.deslop = {
      scan: res.scan, suggestions: res.suggestions || [], suggested: true, demo: !!res.demo,
    };
    renderQuality();
    if (!(res.suggestions || []).length) toast('没有生成可用的改写建议');
  } catch (e) {
    toast(e.message, true);
    if (state.deslop) renderQuality();
  } finally {
    setDeslopBusy(false);
  }
}

async function applyDeslop() {
  if (state.deslopBusy) return;
  const entry = state.deslop;
  const chapter = currentChapter();
  if (!entry || !chapter) return toast('没有可采纳的改写建议', true);
  const boxes = $$('[data-deslop-sug]', els.deslopSuggestions).filter((box) => box.checked);
  if (!boxes.length) return toast('先勾选要采纳的建议', true);
  let text = els.editor.value;
  let applied = 0;
  let missed = 0;
  for (const box of boxes) {
    const sug = (entry.suggestions || [])[Number(box.dataset.deslopSug)];
    if (!sug) continue;
    const pos = text.indexOf(sug.original);
    if (pos < 0) { missed += 1; continue; }
    text = text.slice(0, pos) + sug.rewrite + text.slice(pos + sug.original.length);
    applied += 1;
  }
  if (!applied) return toast('原文已经变化，勾选的段落都找不到了；请重新扫描', true);
  const chapterId = chapter.id;
  setDeslopBusy(true);
  try {
    await api(`/api/chapters/${chapterId}/versions`, {
      method: 'POST', body: JSON.stringify({ note: '去AI味前自动备份' }),
    });
    els.editor.value = text;
    state.dirty = true;
    state.editVersion += 1;
    setSaveState('未保存');
    clearTimeout(state.saveTimer);
    await saveChapter();
    state.deslop = null;
    renderQuality();
    toast(`已采纳 ${applied} 条建议` + (missed ? `，${missed} 条原文已变化未应用` : ''));
  } catch (e) {
    toast('应用失败：' + e.message, true);
    renderQuality();
  } finally {
    setDeslopBusy(false);
  }
}

/* ---------------- 章节提交与事实账本 ---------------- */
function ledgerFactsToLines(facts) {
  return (facts || []).map((f) => [f.subject || '', f.predicate || '', f.object || '', f.quote || ''].join('｜')).join('\n');
}

function parseLedgerFacts(text) {
  const out = [];
  String(text || '').split('\n').forEach((line) => {
    if (!line.trim()) return;
    const parts = line.split(/[｜|]/).map((s) => s.trim());
    if (parts.length < 3) return;
    const [subject, predicate, object] = parts;
    if (!subject || !predicate) return;
    out.push({ subject, predicate, object, quote: parts.slice(3).join('｜') });
  });
  return out;
}

function appendUniqueLines(textarea, lines) {
  const existing = new Set(String(textarea.value || '').split('\n').map((s) => s.trim()).filter(Boolean));
  const additions = (lines || []).map((s) => String(s).trim()).filter((s) => s && !existing.has(s));
  if (!additions.length) return;
  textarea.value = [textarea.value.trim(), ...additions].filter(Boolean).join('\n');
}

function ledgerBlockHtml(title, inner) {
  return `<div class="ledger-block"><h4>${esc(title)}</h4>${inner}</div>`;
}

function renderLedger() {
  const chapters = state.bundle?.chapters || [];
  const committed = chapters.filter((c) => c.ledger && (c.ledger.committedAt || (c.ledger.facts || []).length || (c.ledger.readerKnown || []).length || (c.ledger.authorTruth || []).length));
  const chapter = currentChapter();
  els.ledgerInfo.textContent = committed.length
    ? `已提交 ${committed.length} 章 · 事实会进入后续上下文`
    : '章节提交后，事实会进入后续上下文';
  if (!chapter) {
    els.ledgerCurrent.innerHTML = '<div class="quality-empty">先选一章。</div>';
    els.ledgerTimeline.innerHTML = '';
    return;
  }
  const ledger = chapter.ledger;
  if (!ledger) {
    els.ledgerCurrent.innerHTML = '<div class="quality-empty">本章尚未提交。点「提交 / 编辑」，先从正文提取候选事实，确认后再提交。</div>';
  } else {
    const facts = ledger.facts || [];
    const reader = ledger.readerKnown || [];
    const truth = ledger.authorTruth || [];
    const factHtml = facts.length
      ? facts.map((f) => `<div class="ledger-fact">
          <div class="ledger-fact-head">${esc(f.subject)}｜${esc(f.predicate)}｜${esc(f.object)}${f.verified === false ? '<span class="ledger-flag">未在原文核对</span>' : ''}</div>
          ${f.quote ? `<span class="ledger-quote">原文：“${esc(f.quote)}”</span>` : ''}
        </div>`).join('')
      : '<div class="ledger-text">（无）</div>';
    els.ledgerCurrent.innerHTML = `<div class="quality-empty">提交于 ${esc(ledger.committedAt || '')} · 版本 ${esc(ledger.version || 1)}</div>
      ${ledgerBlockHtml(`事实账本 · ${facts.length}`, factHtml)}
      ${ledgerBlockHtml(`读者已知 · ${reader.length}`, reader.length ? reader.map((x) => `<div class="ledger-text">• ${esc(x)}</div>`).join('') : '<div class="ledger-text">（无）</div>')}
      ${ledgerBlockHtml(`作者真相 · ${truth.length}`, truth.length ? truth.map((x) => `<div class="ledger-text">• ${esc(x)}</div>`).join('') : '<div class="ledger-text">（无）</div>')}`;
  }
  if (!committed.length) {
    els.ledgerTimeline.innerHTML = '';
    return;
  }
  els.ledgerTimeline.innerHTML = '<div class="panel-note">全书已提交时间线</div>' + committed
    .slice()
    .sort((a, b) => (a.order || 0) - (b.order || 0))
    .map((c) => `<details>
      <summary>${esc(c.title || '未命名章节')} · ${esc(c.ledger.committedAt || '')} · ${(c.ledger.facts || []).length} 条事实</summary>
      ${ledgerBlockHtml('事实账本', (c.ledger.facts || []).length ? c.ledger.facts.map((f) => `<div class="ledger-fact"><div class="ledger-fact-head">${esc(f.subject)}｜${esc(f.predicate)}｜${esc(f.object)}</div>${f.quote ? `<span class="ledger-quote">原文：“${esc(f.quote)}”</span>` : ''}</div>`).join('') : '<div class="ledger-text">（无）</div>')}
      ${ledgerBlockHtml('读者已知', (c.ledger.readerKnown || []).length ? c.ledger.readerKnown.map((x) => `<div class="ledger-text">• ${esc(x)}</div>`).join('') : '<div class="ledger-text">（无）</div>')}
      ${ledgerBlockHtml('作者真相', (c.ledger.authorTruth || []).length ? c.ledger.authorTruth.map((x) => `<div class="ledger-text">• ${esc(x)}</div>`).join('') : '<div class="ledger-text">（无）</div>')}
    </details>`).join('');
}

async function openLedgerModal() {
  if (state.streaming) return toast('正在生成，稍后再提交', true);
  const chapter = currentChapter();
  if (!chapter) return toast('先建一章再提交', true);
  if (state.saving) return toast('正在保存，稍后再试', true);
  if (state.dirty) {
    await saveChapter();
    if (state.dirty) return toast('保存失败，未打开章节提交', true);
  }
  const ledger = chapter.ledger || {};
  const body = `<div class="ledger-modal">
    <p>从正文提取候选事实后人工确认。每条事实保留原文引用；提交不会改动正文，提交前会自动存一个章节版本。</p>
    <div class="ledger-extract-row">
      <button class="ghost-btn small" data-extract-ledger>AI 提取候选</button>
      <span class="panel-note" id="ledgerExtractStatus">可以手动填写，也可以先提取再修改</span>
    </div>
    <label>事实账本（每行：主体｜谓语｜对象｜原文）</label>
    <textarea id="ledgerFactsInput" rows="7" placeholder="林远｜站在｜门口｜林远站在门口">${esc(ledgerFactsToLines(ledger.facts))}</textarea>
    <label>读者已知（每行一条，正文已揭示给读者的信息）</label>
    <textarea id="ledgerReaderInput" rows="4" placeholder="林远知道灯楼里的秘密">${esc((ledger.readerKnown || []).join('\n'))}</textarea>
    <label>作者真相（每行一条；不会进入正文续写，只用于策划与一致性检查）</label>
    <textarea id="ledgerTruthInput" rows="4" placeholder="秘密与二十年前的旧案有关">${esc((ledger.authorTruth || []).join('\n'))}</textarea>
    <div class="ledger-hint">作者真相与读者已知分开记录，防止角色未卜先知或提前泄露伏笔。</div>
  </div>`;
  showModal({
    title: `章节提交 · ${chapter.title || '未命名'}`,
    body,
    actionsHtml: '<button class="primary-btn" data-submit>提交本章</button>',
    onMount(root, close) {
      const factsInput = $('#ledgerFactsInput', root);
      const readerInput = $('#ledgerReaderInput', root);
      const truthInput = $('#ledgerTruthInput', root);
      const status = $('#ledgerExtractStatus', root);
      const extractBtn = $('[data-extract-ledger]', root);
      extractBtn.addEventListener('click', async () => {
        extractBtn.disabled = true;
        status.textContent = '正在提取…';
        try {
          const res = await api(`/api/chapters/${chapter.id}/commit/extract`, {
            method: 'POST', body: JSON.stringify({ text: els.editor.value }),
          });
          appendUniqueLines(factsInput, (res.facts || []).map((f) => [f.subject, f.predicate, f.object, f.quote || ''].join('｜')));
          appendUniqueLines(readerInput, res.readerKnown || []);
          appendUniqueLines(truthInput, res.authorTruth || []);
          status.textContent = `${res.demo ? '演示模式' : '模型'}提取完成，请核对原文与事实后再提交`;
        } catch (e) {
          status.textContent = '提取失败';
          toast(e.message, true);
        } finally {
          extractBtn.disabled = false;
        }
      });
      $('[data-submit]', root).addEventListener('click', async () => {
        const facts = parseLedgerFacts(factsInput.value);
        const readerKnown = readerInput.value.split('\n').map((s) => s.trim()).filter(Boolean);
        const authorTruth = truthInput.value.split('\n').map((s) => s.trim()).filter(Boolean);
        if (!facts.length && !readerKnown.length && !authorTruth.length) {
          return toast('至少填写一条事实、读者已知或作者真相', true);
        }
        try {
          await api(`/api/chapters/${chapter.id}/commit`, {
            method: 'POST', body: JSON.stringify({ facts, readerKnown, authorTruth }),
          });
          await reloadBundle();
          close();
          toast('本章已提交，事实已进入后续上下文');
        } catch (e) {
          toast('提交失败：' + e.message, true);
        }
      });
    },
  });
}

/* ---------------- 多维审稿与自动修订 ---------------- */
function setAuditBusy(busy) {
  state.auditBusy = busy;
  ['auditLocalBtn', 'auditModelBtn', 'auditOpeningBtn', 'reviseBtn'].forEach((id) => {
    if (els[id]) els[id].disabled = busy;
  });
}

function renderAudit() {
  const audit = state.audit;
  if (!audit) {
    els.auditResult.innerHTML = '<div class="quality-empty">点「本地体检」或「AI 审稿」检查当前章。审稿不会改动正文。</div>';
  } else {
    const gradeClass = audit.score >= 85 ? 'good' : audit.score >= 55 ? 'warn' : 'bad';
    const dims = (audit.dimensions || []).map((d) => `<div class="audit-dim ${esc(d.status)}">
      <div class="audit-dim-label">${esc(d.label)}</div>
      <div class="audit-bar"><i style="width:${Math.max(0, Math.min(100, Number(d.score) || 0))}%"></i></div>
      <div class="audit-dim-score">${esc(d.score)}</div>
      <div class="audit-dim-detail">${esc(d.evidence)}<br>建议：${esc(d.advice)}</div>
    </div>`).join('');
    const modelIssues = state.auditModelIssues || [];
    const modelHtml = modelIssues.length
      ? `<div class="ledger-block"><h4>AI 审稿补充</h4>${modelIssues.map((issue) => `<div class="audit-model-issue">
          <strong>${esc(issue.dimension)}</strong> · ${esc(issue.problem)}
          ${issue.evidence ? `<div class="ledger-quote">依据：${esc(issue.evidence)}</div>` : ''}
          ${issue.suggestion ? `<div class="ledger-quote">建议：${esc(issue.suggestion)}</div>` : ''}
        </div>`).join('')}</div>` : '';
    els.auditResult.innerHTML = `<div class="audit-score ${gradeClass}">
        <div class="audit-score-value">${esc(audit.score)}<span>/100</span></div>
        <div><strong>${esc(audit.grade)}</strong><small>${esc(audit.summary)}</small></div>
      </div>
      <div class="ledger-block"><h4>分项 </h4>${dims}</div>${modelHtml}`;
  }
  const opening = state.auditOpening;
  if (opening && (opening.chapters || []).length) {
    els.auditResult.innerHTML += `<div class="ledger-block"><h4>黄金三章 · 平均 ${esc(opening.average)} 分</h4>
      ${opening.chapters.map((row) => `<div class="audit-opening-row"><span>${esc(row.order)}. ${esc(row.title)}</span><strong>${esc(row.score)} · ${esc(row.grade)}</strong></div>`).join('')}
    </div>`;
  }
  const revision = state.revision;
  if (revision && revision.text) {
    const rounds = (revision.rounds || []).map((r) => `第 ${r.round} 轮 ${r.score} 分${r.improved ? '（提升）' : '（未提升）'}`).join(' · ');
    els.revisionResult.innerHTML = `<div class="revision-box">
      <strong>自动修订结果 · ${esc(revision.before.score)} → ${esc(revision.after.score)} 分</strong>
      <div class="revision-meta">${esc(rounds || '无额外轮次')}${revision.demo ? ' · 演示模式' : ''}</div>
      <div class="deslop-diff">${diffHtml(els.editor.value, revision.text)}</div>
      <div class="ledger-extract-row"><button class="primary-btn small" data-apply-revision>采纳修订</button>
        <button class="ghost-btn small" data-discard-revision>放弃</button></div>
      <details><summary>查看修订全文</summary><div class="deslop-rewrite">${esc(revision.text)}</div></details>
    </div>`;
  } else {
    els.revisionResult.innerHTML = '';
  }
}

async function runAudit(useModel) {
  if (state.auditBusy) return;
  const chapter = currentChapter();
  if (!chapter) return toast('先选一章再体检', true);
  const text = els.editor.value;
  if (!text.trim()) return toast('正文为空，先写一段', true);
  const chapterId = state.currentChapterId;
  setAuditBusy(true);
  els.auditInfo.textContent = useModel ? '正在生成 AI 审稿…' : '正在本地体检…';
  try {
    const res = await api(`/api/chapters/${chapterId}/audit`, {
      method: 'POST', body: JSON.stringify({ text, useModel: !!useModel }),
    });
    if (state.currentChapterId !== chapterId) return;
    state.audit = res.audit;
    state.auditModelIssues = res.modelIssues || [];
    state.revision = null;
    renderAudit();
    els.auditInfo.textContent = res.demo ? '演示/本地体检' : `本地体检 + ${res.model || '模型'}审稿`;
    if (res.modelError) toast('AI 审稿失败：' + res.modelError, true);
  } catch (e) {
    toast(e.message, true);
    els.auditInfo.textContent = '体检失败';
  } finally {
    setAuditBusy(false);
  }
}

async function runOpeningAudit() {
  if (state.auditBusy) return;
  setAuditBusy(true);
  let applied = false;
  try {
    const res = await api(`/api/projects/${state.projectId}/opening`);
    state.auditOpening = res;
    renderAudit();
    els.auditInfo.textContent = '黄金三章体检完成';
  } catch (e) {
    toast(e.message, true);
  } finally {
    setAuditBusy(false);
  }
}

async function runRevision() {
  if (state.auditBusy) return;
  const chapter = currentChapter();
  if (!chapter) return toast('先选一章再修订', true);
  const text = els.editor.value;
  if (!text.trim()) return toast('正文为空，先写一段', true);
  const chapterId = state.currentChapterId;
  const rounds = Number(els.reviseRounds.value) || 2;
  setAuditBusy(true);
  els.auditInfo.textContent = '正在自动修订…';
  try {
    const res = await api(`/api/chapters/${chapterId}/revise`, {
      method: 'POST', body: JSON.stringify({ text, rounds }),
    });
    if (state.currentChapterId !== chapterId) return;
    state.revision = { ...res, basedOn: text };
    state.audit = res.after;
    state.auditModelIssues = [];
    renderAudit();
    els.auditInfo.textContent = res.improved ? '自动修订完成，可以比较后采纳' : '自动修订未提升分数，建议手动改';
  } catch (e) {
    toast(e.message, true);
    els.auditInfo.textContent = '修订失败';
  } finally {
    setAuditBusy(false);
  }
}

async function applyRevision() {
  const revision = state.revision;
  const chapter = currentChapter();
  if (!revision || !chapter) return toast('没有可采纳的修订', true);
  if (els.editor.value !== revision.basedOn) {
    return toast('正文在修订后已经变化，请重新体检', true);
  }
  setAuditBusy(true);
  try {
    await api(`/api/chapters/${chapter.id}/versions`, {
      method: 'POST', body: JSON.stringify({ note: '自动修订前自动备份' }),
    });
    els.editor.value = revision.text;
    state.dirty = true;
    state.editVersion += 1;
    setSaveState('未保存');
    clearTimeout(state.saveTimer);
    await saveChapter();
    state.revision = null;
    toast('已采纳修订，正在重新体检');
    applied = true;
  } catch (e) {
    toast('采纳失败：' + e.message, true);
  } finally {
    setAuditBusy(false);
  }
  if (applied) await runAudit(false);
}

/* ---------------- 拆书 / 市场调研 ---------------- */
function renderDeconstruct() {
  const project = state.bundle?.project || {};
  const market = project.market || {};
  els.marketPlatform.value = market.platform || '';
  els.marketGenre.value = market.genre || '';
  els.marketNotes.value = market.notes || '';
  els.marketEntries.value = market.entriesText || '';
  const node = project.deconstruction || {};
  if (!node.generatedAt) {
    els.deconstructResult.innerHTML = '<div class="quality-empty">还没有拆书报告。点「拆当前作品」分析现有章节；可用模型做深拆。</div>';
  } else {
    const m = node.metrics || {};
    const style = m.style || {};
    const patterns = (node.patterns || []).map((p) => `<div class="deconstruct-pattern">
      <strong>${esc(p.label)}</strong>：${esc(p.value)}<br><span class="ledger-quote">${esc(p.note)}</span></div>`).join('');
    const chapters = (node.chapters || []).slice(0, 30).map((c) => `<div class="deconstruct-chapter">
      <span>${esc(c.order)}. ${esc(c.title)}</span><span>${esc(c.words)} 字 · 钩子：${esc(c.hookType)}</span></div>`).join('');
    const model = node.modelReport && node.modelReport.raw
      ? `<div class="deconstruct-card"><h4>模型深拆</h4><div class="ledger-text">${esc(node.modelReport.raw)}</div></div>` : '';
    els.deconstructResult.innerHTML = `<div class="deconstruct-card"><h4>拆书概览 · ${esc(node.generatedAt)}</h4>
        <div class="ledger-text">${esc(node.summary || '')}</div>
        <div class="market-tags">${[['章', m.chapters], ['总字数', m.words], ['章均', m.avgChapterWords], ['钩子率', m.hookRate], ['平均句长', style.avgSentence], ['对话占比', style.dialogueCharsRatio]].map(([k, v]) => `<span class="tag">${k} · ${esc(v ?? '?')}</span>`).join('')}</div>
        ${patterns ? `<div class="ledger-block"><h4>结构观察</h4>${patterns}</div>` : ''}
        ${chapters ? `<div class="ledger-block"><h4>章节抽样</h4>${chapters}</div>` : ''}
      </div>${model}`;
  }
  const report = market.report || {};
  const modelReport = market.modelReport || {};
  if (!market.updatedAt) {
    els.marketResult.innerHTML = '<div class="quality-empty">粘贴榜单摘录或调研笔记后，点「保存并分析」。</div>';
    return;
  }
  const tags = (report.topTags || []).map((x) => `<span class="tag">${esc(x.tag)} × ${esc(x.count)}</span>`).join('');
  const modelHtml = modelReport && (modelReport.summary || (modelReport.opportunities || []).length || (modelReport.risks || []).length)
    ? `<div class="market-card"><h4>模型调研 ${esc(market.model || '')}</h4>
        ${modelReport.summary ? `<div class="ledger-text">${esc(modelReport.summary)}</div>` : ''}
        ${(modelReport.opportunities || []).length ? `<div class="ledger-quote">机会：${esc(modelReport.opportunities.join('；'))}</div>` : ''}
        ${(modelReport.risks || []).length ? `<div class="ledger-quote">风险：${esc(modelReport.risks.join('；'))}</div>` : ''}
        ${(modelReport.recommendedHooks || []).length ? `<div class="ledger-quote">钩子：${esc(modelReport.recommendedHooks.join('；'))}</div>` : ''}
        ${(modelReport.tags || []).length ? `<div class="ledger-quote">标签：${esc(modelReport.tags.join('、'))}</div>` : ''}
      </div>` : '';
  els.marketResult.innerHTML = `<div class="market-card"><h4>市场摘录 · ${esc(market.updatedAt)}</h4>
      <div class="ledger-text">${esc(report.summary || '')}</div>
      ${tags ? `<div class="market-tags">${tags}</div>` : ''}
      <div class="market-tags"><span class="tag">样本 ${esc(report.entryCount || 0)} 条</span></div>
    </div>${modelHtml}`;
}

async function runDeconstruct() {
  els.deconstructBtn.disabled = true;
  els.deconstructInfo.textContent = '正在拆书…';
  try {
    const res = await api(`/api/projects/${state.projectId}/deconstruct`, {
      method: 'POST', body: JSON.stringify({ useModel: els.deconstructUseModel.checked }),
    });
    state.bundle.project.deconstruction = res.deconstruction;
    renderDeconstruct();
    els.deconstructInfo.textContent = res.demo ? '本地拆书完成' : `拆书完成 · ${res.model}`;
  } catch (e) {
    toast(e.message, true);
    els.deconstructInfo.textContent = '拆书失败';
  } finally {
    els.deconstructBtn.disabled = false;
  }
}

async function runMarket() {
  els.marketBtn.disabled = true;
  els.marketInfo.textContent = '正在分析…';
  try {
    const res = await api(`/api/projects/${state.projectId}/market`, {
      method: 'POST',
      body: JSON.stringify({
        platform: els.marketPlatform.value.trim(),
        genre: els.marketGenre.value.trim(),
        topic: els.marketGenre.value.trim(),
        notes: els.marketNotes.value,
        entriesText: els.marketEntries.value,
        useModel: els.marketUseModel.checked,
      }),
    });
    state.bundle.project.market = res.market;
    renderDeconstruct();
    els.marketInfo.textContent = res.demo ? '本地摘录分析完成' : `市场调研完成 · ${res.model}`;
  } catch (e) {
    toast(e.message, true);
    els.marketInfo.textContent = '分析失败';
  } finally {
    els.marketBtn.disabled = false;
  }
}

/* ---------------- 提示词工坊 ---------------- */
async function loadPromptTemplates() {
  try {
    const res = await api(`/api/prompts?projectId=${encodeURIComponent(state.projectId || '')}`);
    state.promptTemplates = res.prompts || [];
    if (state.promptTemplateId && !state.promptTemplates.some((p) => p.id === state.promptTemplateId)) {
      state.promptTemplateId = '';
    }
    renderPromptSelect();
  } catch (e) {
    state.promptTemplates = [];
    renderPromptSelect();
  }
}

function renderPromptSelect() {
  if (!els.aiTemplate) return;
  const list = state.promptTemplates || [];
  els.aiTemplate.innerHTML = '<option value="">不使用模板（按写作动作）</option>' + list.map((p) =>
    `<option value="${esc(p.id)}">${p.builtin ? '内置 · ' : ''}${esc(p.title)}</option>`).join('');
  els.aiTemplate.value = state.promptTemplateId || '';
  const selected = list.find((p) => p.id === state.promptTemplateId);
  els.aiTemplateInfo.textContent = selected
    ? `${selected.category || '模板'} · ${selected.description || '使用此模板替换本次任务指令'}`
    : '模板会替换本次任务指令；补充要求仍会追加。';
}

async function openPromptWorkshop() {
  await loadPromptTemplates();
  const list = state.promptTemplates || [];
  const body = `<div class="prompt-workshop">
    <div class="panel-note">内置模板只读，可复制后修改。自定义模板按项目保存；选中后在 AI 面板使用。</div>
    ${list.map((p) => `<div class="prompt-card">
      <div class="prompt-card-head">
        <div><strong>${esc(p.title)}</strong> <span class="tag">${esc(p.category || '自定义')}</span>${p.builtin ? '<span class="tag gold">内置</span>' : ''}</div>
        <span class="panel-note">${esc(p.mode || '')}</span>
      </div>
      <div class="prompt-card-desc">${esc(p.description || '')}</div>
      <div class="prompt-card-content">${esc(p.content || '')}</div>
      <div class="prompt-card-actions">
        <button class="ghost-btn small" data-prompt-use="${esc(p.id)}">用于 AI</button>
        <button class="ghost-btn small" data-prompt-copy="${esc(p.id)}">复制</button>
        ${p.builtin ? '' : `<button class="ghost-btn small" data-prompt-edit="${esc(p.id)}">编辑</button>
        <button class="ghost-btn small" data-prompt-delete="${esc(p.id)}">删除</button>`}
      </div>
    </div>`).join('')}
  </div>`;
  showModal({
    title: '提示词工坊',
    body,
    actionsHtml: '<button class="primary-btn" data-new-prompt>新建模板</button>',
    onMount(root, close) {
      root.addEventListener('click', async (e) => {
        const use = e.target.closest('[data-prompt-use]');
        if (use) {
          const template = list.find((p) => p.id === use.dataset.promptUse);
          if (!template) return;
          state.promptTemplateId = template.id;
          if (template.mode && MODES.some((m) => m.id === template.mode)) {
            state.aiMode = template.mode;
            renderModes();
          }
          close();
          switchTab('ai');
          renderPromptSelect();
          return;
        }
        const newBtn = e.target.closest('[data-new-prompt]');
        if (newBtn) { close(); openPromptForm(null, false); return; }
        const copy = e.target.closest('[data-prompt-copy]');
        if (copy) {
          const template = list.find((p) => p.id === copy.dataset.promptCopy);
          if (template) { close(); openPromptForm(template, true); }
          return;
        }
        const edit = e.target.closest('[data-prompt-edit]');
        if (edit) {
          const template = list.find((p) => p.id === edit.dataset.promptEdit);
          if (template) { close(); openPromptForm(template, false); }
          return;
        }
        const del = e.target.closest('[data-prompt-delete]');
        if (del) {
          if (!confirm('删除这个自定义模板？')) return;
          try {
            await api(`/api/prompts/${del.dataset.promptDelete}`, { method: 'DELETE' });
            await loadPromptTemplates();
            close();
            openPromptWorkshop();
          } catch (err) { toast(err.message, true); }
        }
      });
    },
  });
}

function openPromptForm(template, copy) {
  const values = template
    ? { ...template, title: copy ? template.title + '（副本）' : template.title }
    : { title: '', category: '自定义', mode: 'continue', description: '', content: '' };
  formModal({
    title: copy ? '复制提示词模板' : template ? '编辑提示词模板' : '新建提示词模板',
    fields: [
      { name: 'title', label: '名称', full: true, placeholder: '例如：场景开场 · 感官先行' },
      { name: 'category', label: '分类', placeholder: '续写 / 润色 / 审稿…' },
      { name: 'mode', label: '默认写作动作', type: 'select', options: MODES.map((m) => ({ value: m.id, label: m.label })) },
      { name: 'description', label: '说明', full: true, placeholder: '什么场景用它，解决什么问题' },
      { name: 'content', label: '模板内容', full: true, type: 'textarea', rows: 8, placeholder: '写清楚任务、约束和输出格式' },
      { type: 'html', full: true, html: '<div class="form-hint">可用变量：{{title}} / {{chapter}} / {{project}} / {{genre}} / {{instruction}} / {{selection}} / {{target}}。模板替换本次任务指令，AI 面板的补充要求仍会追加。</div>' },
    ],
    values,
    onSubmit: async (data) => {
      if (!template || copy) {
        await api('/api/prompts', { method: 'POST', body: JSON.stringify({ ...data, projectId: state.projectId }) });
      } else {
        await api(`/api/prompts/${template.id}`, { method: 'PATCH', body: JSON.stringify(data) });
      }
      await loadPromptTemplates();
      toast('模板已保存');
    },
  });
}

/* ---------------- Skill 工作流 ---------------- */
async function loadSkills() {
  const res = await api(`/api/skills?projectId=${encodeURIComponent(state.projectId || '')}`);
  state.skills = res.skills || [];
  return state.skills;
}

function skillStepsToText(steps) {
  return (steps || []).map((s) => `${s.mode || 'continue'}｜${s.instruction || ''}`).join('\n');
}

function parseSkillSteps(text) {
  const out = [];
  String(text || '').split('\n').forEach((line) => {
    if (!line.trim()) return;
    const parts = line.split(/[｜|]/);
    let mode = 'continue';
    let instruction = line.trim();
    if (parts.length > 1) {
      const maybeMode = parts.shift().trim();
      if (MODES.some((m) => m.id === maybeMode)) {
        mode = maybeMode;
        instruction = parts.join('｜').trim();
      }
    }
    if (!instruction) return;
    out.push({
      label: instruction.slice(0, 24), mode, instruction,
      targetChars: 1200, check: 'audit', strict: false,
    });
  });
  return out;
}

async function openSkillWorkshop() {
  await loadSkills();
  const list = state.skills || [];
  const body = `<div class="prompt-workshop">
    <div class="panel-note">Skill = 可复用的多步骤工作流。每步调用一次模型并带本地检查；内置 Skill 只读，可复制修改。</div>
    ${list.map((s) => `<div class="prompt-card">
      <div class="prompt-card-head">
        <div><strong>${esc(s.title)}</strong> <span class="tag">${esc(s.category || '工作流')}</span>${s.builtin ? '<span class="tag gold">内置</span>' : ''}</div>
        <span class="panel-note">${(s.steps || []).length} 步</span>
      </div>
      <div class="prompt-card-desc">${esc(s.description || '')}</div>
      <div class="prompt-card-actions">
        <button class="primary-btn small" data-skill-run="${esc(s.id)}">运行</button>
        <button class="ghost-btn small" data-skill-copy="${esc(s.id)}">复制</button>
        ${s.builtin ? '' : `<button class="ghost-btn small" data-skill-edit="${esc(s.id)}">编辑</button>
        <button class="ghost-btn small" data-skill-delete="${esc(s.id)}">删除</button>`}
      </div>
    </div>`).join('')}
  </div>`;
  showModal({
    title: 'Skill 工作流',
    body,
    actionsHtml: '<button class="primary-btn" data-new-skill>新建 Skill</button>',
    onMount(root, close) {
      root.addEventListener('click', async (e) => {
        const run = e.target.closest('[data-skill-run]');
        if (run) {
          const skill = list.find((s) => s.id === run.dataset.skillRun);
          if (skill) { close(); runSkill(skill); }
          return;
        }
        const newBtn = e.target.closest('[data-new-skill]');
        if (newBtn) { close(); openSkillForm(null, false); return; }
        const copy = e.target.closest('[data-skill-copy]');
        if (copy) {
          const skill = list.find((s) => s.id === copy.dataset.skillCopy);
          if (skill) { close(); openSkillForm(skill, true); }
          return;
        }
        const edit = e.target.closest('[data-skill-edit]');
        if (edit) {
          const skill = list.find((s) => s.id === edit.dataset.skillEdit);
          if (skill) { close(); openSkillForm(skill, false); }
          return;
        }
        const del = e.target.closest('[data-skill-delete]');
        if (del) {
          if (!confirm('删除这个自定义 Skill？')) return;
          try {
            await api(`/api/skills/${del.dataset.skillDelete}`, { method: 'DELETE' });
            await loadSkills();
            close();
            openSkillWorkshop();
          } catch (err) { toast(err.message, true); }
        }
      });
    },
  });
}

function openSkillForm(skill, copy) {
  const values = skill
    ? {
        title: copy ? skill.title + '（副本）' : skill.title,
        category: skill.category || '自定义',
        description: skill.description || '',
        steps: skillStepsToText(skill.steps),
      }
    : { title: '', category: '自定义', description: '', steps: 'outline｜为接下来五章设计章纲。\nchapter｜按章纲写第一章正文。' };
  formModal({
    title: copy ? '复制 Skill' : skill ? '编辑 Skill' : '新建 Skill',
    fields: [
      { name: 'title', label: '名称', full: true },
      { name: 'category', label: '分类' },
      { name: 'description', label: '说明', full: true },
      { name: 'steps', label: '步骤（每行：模式｜指令）', full: true, type: 'textarea', rows: 10, placeholder: 'outline｜设计章纲\nchapter｜按纲成章\nconsistency｜检查一致性' },
      { type: 'html', full: true, html: '<div class="form-hint">模式可用：continue / chapter / polish / rewrite / expand / summary / outline / consistency / character / foreshadow / title。指令里可用 {{prev}} 引用上一轮结果；每步默认用本地体检检查。</div>' },
    ],
    values,
    onSubmit: async (data) => {
      const steps = parseSkillSteps(data.steps);
      if (!steps.length) throw new Error('至少写一个步骤');
      const payload = { title: data.title, category: data.category, description: data.description, steps, projectId: state.projectId };
      if (copy || !skill) {
        await api('/api/skills', { method: 'POST', body: JSON.stringify(payload) });
      } else {
        await api(`/api/skills/${skill.id}`, { method: 'PATCH', body: JSON.stringify(payload) });
      }
      await loadSkills();
      toast('Skill 已保存');
    },
  });
}

function renderSkillRun(run) {
  const outputs = run.outputs || [];
  return `<div class="prompt-workshop">
    <div class="panel-note">${esc(run.skillTitle || 'Skill')} · ${outputs.length} 步 · ${run.demo ? '演示模式' : esc(run.model || '')}${run.stoppedEarly ? ' · 提前停止' : ''}</div>
    ${outputs.map((step) => {
      const check = step.check || {};
      const cls = check.passed ? 'pass' : 'fail';
      return `<div class="skill-run-step">
        <h4>${esc(step.index)}. ${esc(step.label)} ${step.agent ? `<span class="tag gold">${esc(step.agent)}</span>` : ''} <span class="tag">${esc(step.mode)}</span></h4>
        <div class="skill-run-check ${cls}">${esc(check.type || '检查')} · ${check.passed ? '通过' : '未通过'} · ${esc(check.summary || '')}</div>
        <div class="skill-run-text">${esc(step.text || '（无输出）')}</div>
      </div>`;
    }).join('')}
    <div class="prompt-card-actions"><button class="primary-btn small" data-insert-skill>插入最终输出到光标处</button></div>
  </div>`;
}

async function runSkill(skill) {
  if (!currentChapter()) return toast('先选一章再运行 Skill', true);
  const shell = showModal({
    title: `运行 Skill · ${skill.title}`,
    body: '<div class="panel-note" id="skillRunStatus">正在运行，可能需要多次模型调用…</div>',
    actionsHtml: '',
  });
  try {
    const res = await api(`/api/skills/${skill.id}/run`, {
      method: 'POST', body: JSON.stringify({ chapterId: state.currentChapterId }),
    });
    const body = $('.modal-body', shell.root);
    if (!body) return;
    body.innerHTML = renderSkillRun(res.run);
    shell.root.addEventListener('click', (e) => {
      if (!e.target.closest('[data-insert-skill]')) return;
      const text = res.run.finalText || '';
      if (!text) return toast('没有可插入的输出', true);
      const start = els.editor.selectionStart ?? els.editor.value.length;
      const end = els.editor.selectionEnd ?? start;
      els.editor.value = els.editor.value.slice(0, start) + text + els.editor.value.slice(end);
      els.editor.selectionStart = els.editor.selectionEnd = start + text.length;
      els.editor.focus();
      updateCounts();
      markDirty(true);
      toast('已插入 Skill 最终输出');
    });
  } catch (e) {
    const body = $('.modal-body', shell.root);
    if (body) body.innerHTML = `<div class="quality-empty">运行失败：${esc(e.message)}</div>`;
    toast(e.message, true);
  }
}

let toastTimer = null;
function toast(message, isError = false) {
  els.toast.textContent = message;
  els.toast.classList.toggle('error', isError);
  els.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.remove('show'), 2600);
}

/* ---------------- events ---------------- */
function bindStatic() {
  renderModes();

  els.projectSelect.addEventListener('change', async (e) => {
    if (state.streaming) {
      toast('正在生成，先停止或等待完成再切换作品', true);
      e.target.value = state.projectId;
      return;
    }
    if (state.dirty) await saveChapter();
    if (state.dirty) {
      toast('保存失败，未切换作品', true);
      e.target.value = state.projectId;
      return;
    }
    await openProject(e.target.value);
  });
  els.newProjectBtn.addEventListener('click', newProject);
  els.searchBtn.addEventListener('click', openSearch);
  els.importBtn.addEventListener('click', openImporter);
  els.settingsBtn.addEventListener('click', openSettings);
  els.exportBtn.addEventListener('click', () => { location.href = `/api/projects/${state.projectId}/export?format=md`; });
  els.addChapterBtn.addEventListener('click', addChapter);
  els.contractBtn.addEventListener('click', openContract);
  els.styleAnalyzeBtn.addEventListener('click', analyzeStyle);
  els.deconstructBtn.addEventListener('click', runDeconstruct);
  els.marketBtn.addEventListener('click', runMarket);
  els.commitBtn.addEventListener('click', openLedgerModal);
  els.ledgerOpenBtn.addEventListener('click', openLedgerModal);
  els.versionsBtn.addEventListener('click', openVersions);
  els.pjSave.addEventListener('click', saveProjectInfo);
  els.deleteProjectBtn.addEventListener('click', removeProject);

  els.searchInput.addEventListener('input', (e) => {
    state.query = e.target.value;
    renderLeft();
  });

  els.chapterList.addEventListener('click', async (e) => {
    const item = e.target.closest('.chapter-item');
    if (!item) return;
    const id = item.dataset.id;
    const btn = e.target.closest('button');
    if (btn) {
      e.stopPropagation();
      const act = btn.dataset.act;
      if (act === 'rename') return window.renameChapterInline ? window.renameChapterInline(id) : null;
      if (act === 'up') return moveChapter(id, -1);
      if (act === 'down') return moveChapter(id, 1);
      if (act === 'del') return removeChapter(id);
      return;
    }
    await selectChapter(id);
  });

  els.chapterList.addEventListener('dragstart', (e) => {
    const item = e.target.closest('.chapter-item');
    if (!item || state.query.trim()) {
      e.preventDefault();
      return;
    }
    dragChapterId = item.dataset.id;
    item.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move';
    try { e.dataTransfer.setData('text/plain', dragChapterId); } catch (err) { /* ignore */ }
  });

  els.chapterList.addEventListener('dragover', (e) => {
    const item = e.target.closest('.chapter-item');
    if (!dragChapterId || !item || item.dataset.id === dragChapterId) return;
    const from = state.bundle?.chapters.find((c) => c.id === dragChapterId);
    const to = state.bundle?.chapters.find((c) => c.id === item.dataset.id);
    if (!from || !to || from.volume !== to.volume) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    els.chapterList.querySelectorAll('.drag-over').forEach((el) => el.classList.remove('drag-over'));
    item.classList.add('drag-over');
  });

  els.chapterList.addEventListener('dragleave', (e) => {
    const item = e.target.closest('.chapter-item');
    if (item) item.classList.remove('drag-over');
  });

  els.chapterList.addEventListener('drop', async (e) => {
    const item = e.target.closest('.chapter-item');
    if (!item) return;
    e.preventDefault();
    item.classList.remove('drag-over');
    const sourceId = dragChapterId;
    const targetId = item.dataset.id;
    dragChapterId = null;
    if (sourceId && targetId && sourceId !== targetId) await reorderChapters(sourceId, targetId);
  });

  els.chapterList.addEventListener('dragend', () => {
    dragChapterId = null;
    els.chapterList.querySelectorAll('.dragging, .drag-over').forEach((el) => {
      el.classList.remove('dragging', 'drag-over');
    });
  });

  els.chapterTitle.addEventListener('input', () => {
    const ch = currentChapter();
    if (ch) { ch.title = els.chapterTitle.value; markDirty(); }
    if (state.focus) syncZen();
  });
  els.chapterOutline.addEventListener('input', () => {
    const ch = currentChapter();
    if (ch) { ch.outline = els.chapterOutline.value; markDirty(); }
  });
  els.chapterSummary.addEventListener('input', () => {
    const ch = currentChapter();
    if (ch) { ch.summary = els.chapterSummary.value; markDirty(); }
  });
  els.editor.addEventListener('input', () => {
    const ch = currentChapter();
    if (ch) { ch.content = els.editor.value; updateCounts(); markDirty(); }
  });
  els.chapterStatus.addEventListener('change', () => {
    const ch = currentChapter();
    if (ch) { ch.status = els.chapterStatus.value; markDirty(true); renderLeft(); }
  });
  ['keyup', 'click', 'input'].forEach((ev) => els.editor.addEventListener(ev, updateCursor));

  els.tabs.addEventListener('click', (e) => {
    const tab = e.target.closest('.tab');
    if (tab) switchTab(tab.dataset.tab);
  });

  els.aiModes.addEventListener('click', (e) => {
    const btn = e.target.closest('.mode-btn');
    if (!btn) return;
    state.aiMode = btn.dataset.mode;
    renderModes();
    syncCandidateDisplay();
  });

  els.aiTemplate.addEventListener('change', () => {
    state.promptTemplateId = els.aiTemplate.value;
    const template = state.promptTemplates.find((p) => p.id === state.promptTemplateId);
    if (template && template.mode && MODES.some((m) => m.id === template.mode)) {
      state.aiMode = template.mode;
      renderModes();
      syncCandidateDisplay();
    }
    renderPromptSelect();
  });
  els.promptWorkshopBtn.addEventListener('click', openPromptWorkshop);
  els.skillWorkshopBtn.addEventListener('click', openSkillWorkshop);

  els.candidateNav.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (btn) stepCandidate(Number(btn.dataset.cand));
  });

  els.aiRun.addEventListener('click', runAI);
  els.aiMulti.addEventListener('click', runMulti);
  els.deslopScanBtn.addEventListener('click', scanDeslop);
  els.deslopSuggestBtn.addEventListener('click', suggestDeslop);
  els.deslopApplyBtn.addEventListener('click', applyDeslop);
  els.auditLocalBtn.addEventListener('click', () => runAudit(false));
  els.auditModelBtn.addEventListener('click', () => runAudit(true));
  els.auditOpeningBtn.addEventListener('click', runOpeningAudit);
  els.reviseBtn.addEventListener('click', runRevision);
  els.revisionResult.addEventListener('click', (e) => {
    if (e.target.closest('[data-apply-revision]')) return applyRevision();
    if (e.target.closest('[data-discard-revision]')) {
      state.revision = null;
      renderAudit();
    }
  });
  els.deslopSuggestions.addEventListener('change', (e) => {
    if (e.target.id === 'deslopAll') {
      $$('[data-deslop-sug]', els.deslopSuggestions).forEach((box) => { box.checked = e.target.checked; });
    }
  });
  els.aiStop.addEventListener('click', stopAI);
  els.aiPreviewBtn.addEventListener('click', previewContext);

  els.aiOutputActions.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    const act = btn.dataset.act;
    if (act === 'insert' || act === 'append') applyAIText(act);
    else if (act === 'copy') copyAI();
    else if (act === 'clear') { delete state.aiStore[candKey()]; hideRankPanel(); syncCandidateDisplay(); }
    else if (act === 'save-summary') saveSummary();
    else if (act === 'save-volume') saveVolumeSummary();
  });

  $$('[data-add]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const coll = btn.dataset.add;
      if (coll === 'characters') editCharacter(null);
      else if (coll === 'lore') editLore(null);
      else if (coll === 'foreshadows') editForeshadow(null);
      else if (coll === 'outline') editOutline(null);
      else if (coll === 'timeline') editTimeline(null);
      else if (coll === 'materials') editMaterial(null);
    });
  });

  els.matSearch.addEventListener('input', () => {
    state.matQuery = els.matSearch.value;
    clearTimeout(state.matTimer);
    state.matTimer = setTimeout(loadLibrary, 300);
  });

  els.matChips.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-mat-cat]');
    if (!chip) return;
    state.matCategory = chip.dataset.matCat;
    if (state.matCategory === '我的素材') renderMaterials();
    else loadLibrary();
  });

  els.matList.addEventListener('click', (e) => {
    const add = e.target.closest('[data-add]');
    if (add) return editMaterial(null);
    const card = e.target.closest('[data-mat-id]');
    if (!card) return;
    const id = card.dataset.matId;
    const mine = (state.bundle.materials || []).find((m) => m.id === id);
    if (mine) return openMaterial(mine, true);
    const item = (state.library?.items || []).find((m) => m.id === id);
    if (item) openMaterial(item, false);
  });

  els.matImportBtn.addEventListener('click', () => els.matFile.click());
  els.matFile.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      const rows = Array.isArray(data) ? data : (data.items || []);
      if (!Array.isArray(rows) || !rows.length) throw new Error('需要 JSON 数组或 { items: [...] }');
      const res = await api('/api/library/import', {
        method: 'POST',
        body: JSON.stringify({ projectId: state.projectId, items: rows }),
      });
      await reloadBundle();
      state.matCategory = '我的素材';
      renderMaterials();
      toast(`导入 ${res.imported} 条，跳过 ${res.skipped} 条`);
    } catch (err) {
      toast('导入失败：' + err.message, true);
    } finally {
      e.target.value = '';
    }
  });

  els.characterList.addEventListener('click', (e) => {
    const add = e.target.closest('[data-add]');
    if (add) return editCharacter(null);
    const stateBtn = e.target.closest('[data-state-edit]');
    if (stateBtn) {
      openStateEditor(stateBtn.dataset.stateEdit);
      return;
    }
    if (e.target.closest('[data-state-suggest]')) {
      openStateSuggest();
      return;
    }
    const node = e.target.closest('.rel-node');
    if (node) {
      const c = state.bundle.characters.find((x) => x.id === node.dataset.charId);
      if (c) editCharacter(c);
      return;
    }
    const card = e.target.closest('.card');
    if (!card) return;
    const c = state.bundle.characters.find((x) => x.id === card.dataset.id);
    if (c) editCharacter(c);
  });

  els.loreList.addEventListener('click', (e) => {
    const add = e.target.closest('[data-add]');
    if (add) return editLore(null);
    const card = e.target.closest('.card');
    if (!card) return;
    const l = state.bundle.lore.find((x) => x.id === card.dataset.id);
    if (l) editLore(l);
  });

  els.loreFilters.addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    if (!chip) return;
    state.loreFilter = chip.dataset.cat;
    renderLore();
  });

  els.foreshadowList.addEventListener('click', (e) => {
    const add = e.target.closest('[data-add]');
    if (add) return editForeshadow(null);
    const tlRow = e.target.closest('[data-fs-id]');
    if (tlRow) {
      const f = state.bundle.foreshadows.find((x) => x.id === tlRow.dataset.fsId);
      if (f) editForeshadow(f);
      return;
    }
    const card = e.target.closest('.card');
    if (!card) return;
    const f = state.bundle.foreshadows.find((x) => x.id === card.dataset.id);
    if (f) editForeshadow(f);
  });

  els.outlineList.addEventListener('click', (e) => {
    const add = e.target.closest('[data-add]');
    if (add) return editOutline(null);
    const vol = e.target.closest('[data-vol]');
    if (vol) {
      const v = (state.bundle.volumes || []).find((x) => x.id === vol.dataset.vol);
      if (v) editVolume(v);
      return;
    }
    const node = e.target.closest('.outline-node');
    if (!node) return;
    const o = state.bundle.outline.find((x) => x.id === node.dataset.id);
    if (o) editOutline(o);
  });

  $$('[data-export]').forEach((btn) => {
    btn.addEventListener('click', () => { location.href = `/api/projects/${state.projectId}/export?format=${btn.dataset.export}`; });
  });

  els.timelineViews?.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-view]');
    if (!chip) return;
    state.timelineView = chip.dataset.view;
    renderTimeline();
  });

  els.timelineList?.addEventListener('click', (e) => {
    const add = e.target.closest('[data-add]');
    if (add) return editTimeline(null);
    const move = e.target.closest('[data-move]');
    if (move) {
      e.stopPropagation();
      const card = move.closest('[data-id]');
      if (card) moveTimeline(card.dataset.id, move.dataset.move);
      return;
    }
    const card = e.target.closest('[data-id]');
    if (!card) return;
    const event = (state.bundle.timeline || []).find((x) => x.id === card.dataset.id);
    if (event) editTimeline(event);
  });

  els.sprintCard?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-sprint]');
    if (!btn) return;
    if (btn.dataset.sprint === 'start') {
      const minutes = Number($('.sprint-min', els.sprintCard)?.value) || 25;
      startSprint(minutes);
    } else {
      stopSprint(true);
    }
  });

  els.chapterTarget?.addEventListener('change', saveChapterTarget);
  els.chapterTarget?.addEventListener('blur', saveChapterTarget);
  [els.chapterLine, els.chapterPov].forEach((el) => {
    el?.addEventListener('input', () => {
      const ch = currentChapter();
      if (!ch) return;
      if (el === els.chapterLine) ch.line = el.value.trim(); else ch.pov = el.value.trim();
      markDirty();
      renderLeft();
    });
  });
  els.lineFilter?.addEventListener('change', () => {
    state.lineFilter = els.lineFilter.value;
    renderLeft();
  });
  els.povFilter?.addEventListener('change', () => {
    state.povFilter = els.povFilter.value;
    renderLeft();
  });

  els.focusBtn?.addEventListener('click', () => toggleFocus());

  els.quickRefBtn?.addEventListener('click', () => quickRefOpen());
  els.qrClose?.addEventListener('click', () => quickRefOpen(false));
  els.bookImportBtn?.addEventListener('click', () => els.bookFile?.click());
  els.bookFile?.addEventListener('change', () => {
    const file = els.bookFile.files && els.bookFile.files[0];
    if (file) importBookFile(file);
  });
  els.qrTabs?.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-qr]');
    if (!chip) return;
    state.qrTab = chip.dataset.qr;
    state.qrQuery = '';
    if (els.qrSearch) els.qrSearch.value = '';
    state.qrActiveKey = '';
    state.qrDetail = null;
    if (state.qrTab !== 'books' && state.qrTab !== 'read') state.qrBookId = '';
    document.body.classList.toggle('qr-reading', state.qrTab === 'read');
    if (state.qrTab !== 'read') document.body.classList.remove('qr-show-list');
    renderQrPlaceholder();
    renderQuickRef();
  });
  els.qrSearch?.addEventListener('input', () => {
    state.qrQuery = els.qrSearch.value;
    state.qrDetail = null;
    state.qrActiveKey = '';
    renderQrPlaceholder();
    clearTimeout(state.qrTimer);
    state.qrTimer = setTimeout(renderQuickRef, 260);
  });
  els.qrCount?.addEventListener('click', async (e) => {
    if (!e.target.closest('[data-qr-book-all]')) return;
    state.qrBookId = '';
    state.qrQuery = '';
    if (els.qrSearch) els.qrSearch.value = '';
    state.qrDetail = null;
    renderQrPlaceholder();
    await renderQuickRef();
  });
  els.qrList?.addEventListener('click', async (e) => {
    const start = e.target.closest('[data-qr-book-start]');
    if (start) {
      e.stopPropagation();
      openReaderBook(start.dataset.qrBookStart, 0, '');
      return;
    }
    const del = e.target.closest('[data-qr-book-del]');
    if (del) {
      e.stopPropagation();
      const book = state.qrBooks.find((b) => b.id === del.dataset.qrBookDel);
      if (!confirm(`从素材台移除《${book ? book.title : '这本书'}》？原文件不会被删除。`)) return;
      try {
        await api('/api/books/' + encodeURIComponent(del.dataset.qrBookDel), { method: 'DELETE' });
        state.qrBooksLoaded = false;
        if (state.qrBookId === del.dataset.qrBookDel) state.qrBookId = '';
        await loadQrBooks(true);
        state.qrDetail = null;
        renderQrPlaceholder();
        renderQuickRef();
        toast('已移除');
      } catch (err) { toast('移除失败：' + err.message, true); }
      return;
    }
    const card = e.target.closest('[data-qr-key]');
    if (card) openQrCard(card.dataset.qrKey);
  });
  els.qrDetail?.addEventListener('click', async (e) => {
    if (e.target.closest('[data-qr-back]')) {
      state.qrDetail = null;
      state.qrActiveKey = '';
      renderQrPlaceholder();
      els.qrList?.querySelectorAll('.qr-card.active').forEach((el) => el.classList.remove('active'));
      return;
    }
    if (e.target.closest('[data-qr-read]')) {
      openReaderFromDetail();
      return;
    }
    if (e.target.closest('[data-qr-full]')) {
      const raw = state.qrDetail?.raw;
      if (raw) await loadQrBookChapter(raw.bookId, raw.chapterIndex);
      return;
    }
    if (e.target.closest('[data-qr-insert]')) {
      if (state.qrDetail && insertTextAtCursor(qrInsertText(state.qrDetail))) {
        toast('已插入正文，可以接着写');
        window.inkweaveRecordCitation?.(state.qrDetail);
      }
      return;
    }
    if (e.target.closest('[data-qr-save-material]')) {
      await saveQrAsMaterial();
      return;
    }
    if (e.target.closest('[data-qr-copy]')) {
      try {
        await navigator.clipboard.writeText(state.qrDetail?.body || '');
        toast('已复制');
      } catch (err) {
        toast('复制失败', true);
      }
    }
  });
  els.readerClose?.addEventListener('click', closeReader);
  els.readerPrev?.addEventListener('click', () => readerGo(-1));
  els.readerNext?.addEventListener('click', () => readerGo(1));
  els.readerTheme?.addEventListener('click', toggleReaderPaper);
  $$('[data-reader-font]').forEach((btn) => {
    btn.addEventListener('click', () => setReaderFont(Number(btn.dataset.readerFont) || 0));
  });
  els.readerScroll?.addEventListener('scroll', () => {
    clearTimeout(state.readerTimer);
    state.readerTimer = setTimeout(() => {
      updateReaderProgress();
      saveReaderPos();
    }, 120);
  });
  els.zenExit?.addEventListener('click', () => toggleFocus(false));
  $$('[data-zen-font]').forEach((btn) => {
    btn.addEventListener('click', () => setZenFont(Number(btn.dataset.zenFont) || 0));
  });
  applyZenFont();

  els.usageCard?.addEventListener('click', async (e) => {
    if (!e.target.closest('[data-usage-clear]')) return;
    if (!confirm('清空这本作品的 AI 用量账本？只清统计，不影响稿件。')) return;
    try {
      const res = await api('/api/usage/clear', { method: 'POST', body: JSON.stringify({ projectId: state.projectId }) });
      state.usage = res.usage;
      if (state.bundle) state.bundle.usage = res.usage;
      renderUsage();
      toast('用量账本已清空');
    } catch (err) { toast(err.message, true); }
  });

  els.rightToggle?.addEventListener('click', () => {
    $('.right').classList.toggle('open');
  });

  document.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (state.reader) {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeReader();
        return;
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        readerGo(e.key === 'ArrowLeft' ? -1 : 1);
        return;
      }
    }
    if (e.altKey && !mod && e.key.toLowerCase() === 'w') {
      e.preventDefault();
      toggleFocus();
      return;
    }
    if (e.altKey && !mod && e.key.toLowerCase() === 'q') {
      e.preventDefault();
      quickRefOpen();
      return;
    }
    if (e.key === 'Escape' && state.qrOpen && !document.querySelector('.modal-backdrop')) {
      quickRefOpen(false);
      return;
    }
    if (e.key === 'Escape' && state.focus) {
      toggleFocus(false);
      return;
    }
    if (mod && e.key.toLowerCase() === 's') {
      e.preventDefault();
      if (state.dirty) saveChapter();
    } else if (mod && e.key === 'Enter') {
      e.preventDefault();
      runAI();
    }
  });

  window.addEventListener('beforeunload', () => {
    if (state.dirty) saveChapter();
  });
}
