// 真实/Mock 长测：建独立项目，跑 N 章生成 + 摘要 + 状态 + 门禁 + 三稿，最后导出。
// 用法：node tests/longrun.mjs --url http://127.0.0.1:8766 --chapters 20
import { writeFileSync, mkdirSync } from 'node:fs';

const argv = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = argv.indexOf('--' + name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
};
const BASE = arg('url', 'http://127.0.0.1:8765').replace(/\/$/, '');
const CHAPTERS = Math.max(1, Number(arg('chapters', '20')));
const KEEP = argv.includes('--keep');
const REAL = argv.includes('--real');
const TIMEOUT = Number(arg('timeout', '300000'));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(path, options = {}) {
  const res = await fetch(BASE + path, {
    ...options,
    signal: options.signal || AbortSignal.timeout(TIMEOUT),
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* non-json */ }
  if (!res.ok) throw new Error((data && data.error) || `HTTP ${res.status}: ${text.slice(0, 180)}`);
  return data;
}

async function raw(path) {
  const res = await fetch(BASE + path, { signal: AbortSignal.timeout(TIMEOUT) });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 180)}`);
  return text;
}

async function streamCall(payload) {
  const started = performance.now();
  const response = await fetch(BASE + '/api/ai/stream', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(TIMEOUT),
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`HTTP ${response.status}: ${text.slice(0, 180)}`);
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let text = '';
  let meta = null;
  let error = '';
  let firstTokenMs = null;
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
      try { evt = JSON.parse(line.slice(5).trim()); } catch { continue; }
      if (evt.type === 'meta') meta = evt;
      else if (evt.type === 'delta') {
        if (firstTokenMs === null) firstTokenMs = Math.round(performance.now() - started);
        text += evt.text;
      } else if (evt.type === 'error') error = evt.message;
    }
  }
  return {
    text,
    meta,
    error,
    ms: Math.round(performance.now() - started),
    firstTokenMs,
    chars: text.length,
  };
}

function estimateTokens(chars) {
  return Math.round(chars / 1.7);
}

async function main() {
  const health = await api('/api/health');
  const config = await api('/api/ai/config');
  if (REAL && !config.hasKey) {
    throw new Error('真实模式需要先在应用设置里配置 API Key（当前 hasKey=false）');
  }
  console.log(JSON.stringify({
    base: BASE, version: health.version, real: REAL, chapters: CHAPTERS,
    model: config.model, baseUrl: config.baseUrl, demo: !config.hasKey,
  }, null, 2));

  let projectId = '';
  const calls = [];
  const chapterRows = [];
  let exportChars = 0;
  let suggestions = 0;
  let fatal = null;

  const record = (row) => {
    calls.push(row);
    const state = row.error ? 'ERR' : 'OK';
    console.log(`[${calls.length}] ${row.kind} ch${row.chapter || '-'} ${row.ms}ms ${row.chars || 0}字 ${state}${row.error ? ' :: ' + row.error : ''}`);
  };

  try {
    const project = (await api('/api/projects', {
      method: 'POST',
      body: JSON.stringify({
        title: '长测-' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, ''),
        genre: '悬疑',
        logline: '一名守灯人在头七夜发现父亲的名字被从灯册上划掉。',
        styleGuide: '冷峻、克制、以动作与感官推进；每章结尾留下具体钩子。',
      }),
    })).project;
    projectId = project.id;

    const characters = [
      { name: '沈砚', role: '主角', identity: '灯楼守灯人', personality: '克制、执拗', speech: '短句，少解释', goal: '查清父亲之死', secret: '能听见灯语', arc: '从被动守灯到主动破规' },
      { name: '苏晚灯', role: '女主', identity: '引路人', personality: '冷静、嘴硬', speech: '爱用规矩压人', goal: '守住灯楼秩序', secret: '曾是被点名的人', arc: '从守规到破规' },
      { name: '裴无咎', role: '反派', identity: '巡灯使', personality: '温和而危险', speech: '礼貌、滴水不漏', goal: '收回名册', secret: '名字早已被划掉', arc: '从执法者到失控者' },
    ];
    for (const c of characters) {
      await api('/api/items', { method: 'POST', body: JSON.stringify({ collection: 'characters', projectId, data: c }) });
    }
    const lore = [
      { title: '灯楼', category: '地点', content: '九层灯楼，一层一盏总灯，九层供着无名灯。守灯人常住三层。', keywords: ['灯楼', '无名灯'], alwaysOn: true, priority: 1 },
      { title: '灯册', category: '物品', content: '记录全城人名的名册。朱笔勾名表示已点灯，墨笔划名表示不再点灯。', keywords: ['灯册', '名册', '朱笔'], alwaysOn: true, priority: 1 },
      { title: '长明灯制', category: '规则', content: '长明灯灭则人亡；灯楼每夜三更点灯一次；头七之内，亡者名不可灭。', keywords: ['长明灯', '三更', '头七'], alwaysOn: true, priority: 1 },
    ];
    for (const l of lore) {
      await api('/api/items', { method: 'POST', body: JSON.stringify({ collection: 'lore', projectId, data: l }) });
    }
    for (const f of [
      { title: '第七盏空灯', status: 'planted', note: '父亲遗言“别点第七盏”' },
      { title: '苏晚灯腕上的旧疤', status: 'planted', note: '与点名有关' },
    ]) {
      await api('/api/items', { method: 'POST', body: JSON.stringify({ collection: 'foreshadows', projectId, data: f }) });
    }

    const bundle = await api('/api/projects/' + projectId);
    let chapters = bundle.chapters;
    while (chapters.length < CHAPTERS) {
      await api('/api/items', {
        method: 'POST',
        body: JSON.stringify({ collection: 'chapters', projectId, data: { title: `第${chapters.length + 1}章`, volume: '卷一' } }),
      });
      chapters = (await api('/api/projects/' + projectId)).chapters;
    }

    for (let i = 0; i < CHAPTERS; i++) {
      const chapter = chapters[i];
      const title = `第${i + 1}章 长测`;
      const outline = `沈砚推进“名册被划名”主线：第${i + 1}次接近真相，与苏晚灯或裴无咎发生一次立场冲突，章末留下一个具体钩子。`;
      await api(`/api/items/chapters/${chapter.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          title, outline,
          contract: {
            must: ['推进名册主线', '至少一次人物立场冲突'],
            avoid: ['沈砚死亡', '直接揭晓最终真相'],
            pov: '沈砚',
            ending: '留下一个具体钩子',
          },
        }),
      });

      const gen = await streamCall({
        projectId, chapterId: chapter.id, mode: 'chapter', targetChars: 700,
        instruction: '保持冷峻悬疑，不要写成梗概；章末必须留钩子。',
      });
      if (gen.error) throw new Error(gen.error);
      await api(`/api/items/chapters/${chapter.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ content: gen.text, status: 'done' }),
      });
      record({ kind: 'chapter', chapter: i + 1, ms: gen.ms, firstTokenMs: gen.firstTokenMs, chars: gen.chars, context: gen.meta?.stats?.chars || 0, demo: gen.meta?.demo, error: gen.error });

      const sum = await streamCall({
        projectId, chapterId: chapter.id, mode: 'summary', targetChars: 200,
      });
      if (sum.error) throw new Error(sum.error);
      await api(`/api/items/chapters/${chapter.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ summary: sum.text }),
      });
      record({ kind: 'summary', chapter: i + 1, ms: sum.ms, firstTokenMs: sum.firstTokenMs, chars: sum.chars, error: sum.error });

      try {
        const stateStarted = performance.now();
        const state = await api(`/api/chapters/${chapter.id}/states/suggest`, { method: 'POST', body: '{}' });
        const count = (state.suggestions || []).length;
        suggestions += count;
        record({ kind: 'state', chapter: i + 1, ms: Math.round(performance.now() - stateStarted), chars: 0, suggestions: count, demo: state.demo });
      } catch (e) {
        record({ kind: 'state', chapter: i + 1, ms: 0, chars: 0, suggestions: 0, error: e.message });
      }

      try {
        const gate = await api(`/api/chapters/${chapter.id}/gate`, { method: 'POST', body: '{}' });
        record({
          kind: 'gate', chapter: i + 1, ms: 0, chars: 0,
          gatePassed: gate.gate.passed,
          gateFail: gate.gate.summary.fail,
          gateWarn: gate.gate.summary.warn,
          error: gate.gate.passed ? '' : 'gate failed',
        });
      } catch (e) {
        record({ kind: 'gate', chapter: i + 1, ms: 0, chars: 0, error: e.message });
      }
      chapterRows.push({ chapter: i + 1, chars: gen.chars, ms: gen.ms, context: gen.meta?.stats?.chars || 0 });
      await sleep(80);
    }

    for (const index of [...new Set([0, Math.min(9, CHAPTERS - 1)])]) {
      try {
        const started = performance.now();
        const res = await api('/api/ai/candidates', {
          method: 'POST',
          body: JSON.stringify({ projectId, chapterId: chapters[index].id, mode: 'continue', targetChars: 700, count: 3 }),
        });
        record({
          kind: 'candidates', chapter: index + 1,
          ms: Math.round(performance.now() - started),
          chars: (res.candidates || []).reduce((n, c) => n + c.text.length, 0),
          scores: (res.candidates || []).map((c) => c.score),
          demo: res.demo,
        });
      } catch (e) {
        record({ kind: 'candidates', chapter: index + 1, ms: 0, chars: 0, error: e.message });
      }
    }

    const md = await raw(`/api/projects/${projectId}/export?format=md`);
    exportChars = md.length;
    const txt = await raw(`/api/projects/${projectId}/export?format=txt`);
    if (!md.includes('长测') || txt.length < 100) throw new Error('导出内容异常');
  } catch (e) {
    fatal = e.message;
  } finally {
    if (projectId && !KEEP) {
      try { await api(`/api/projects/${projectId}`, { method: 'DELETE' }); } catch { /* ignore */ }
    }
  }

  const errors = calls.filter((c) => c.error && c.kind !== 'gate');
  const latencies = calls.filter((c) => c.ms > 0).map((c) => c.ms);
  const summary = {
    real: REAL,
    chapters: CHAPTERS,
    calls: calls.length,
    errors: errors.length,
    fatal,
    totalChars: calls.reduce((n, c) => n + (c.chars || 0), 0),
    avgLatencyMs: latencies.length ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length) : 0,
    maxLatencyMs: latencies.length ? Math.max(...latencies) : 0,
    suggestions,
    exportChars,
    projectKept: KEEP,
    projectId,
  };
  mkdirSync('.build', { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  writeFileSync(`.build/longrun-${REAL ? 'real' : 'mock'}-${stamp}.json`, JSON.stringify({ summary, calls, chapters: chapterRows }, null, 2));
  console.log('\n=== SUMMARY ===');
  console.log(JSON.stringify(summary, null, 2));
  if (fatal || errors.length) process.exitCode = 1;
}

main().catch((e) => {
  console.error('FATAL:', e.message);
  process.exit(1);
});
