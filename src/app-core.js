/* ============================================================
 * 打字背单词 · 核心：数据模型 / 练习引擎 / 发音
 * 源码分两块：app-core.js（这里）与 app-ui.js（词库、导入导出、事件），
 * 由 tools/build.py 合并进同一个函数作用域后生成单文件 index.html。
 * ============================================================ */

/* ---------- 工具函数 ---------- */
const $ = (sel, root) => (root || document).querySelector(sel);
const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad2 = (n) => String(n).padStart(2, '0');
const todayStr = () => { const d = new Date(); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); };
const uid = (p) => (p || 'u') + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const fmtTime = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return Math.floor(s / 60) + ':' + pad2(s % 60); };
const setText = (sel, t) => { const el = $(sel); if (el) el.textContent = t; };
const shuffle = (arr) => {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
  }
  return arr;
};

let toastTimer = 0;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

/* ---------- 常量 ---------- */
const MODES = [
  { id: 'dictation', name: '中译英默写', short: '默写', desc: '看释义敲英文，背单词主力' },
  { id: 'listen', name: '听音拼写', short: '听写', desc: '听发音敲单词' },
  { id: 'copy', name: '英文跟打', short: '跟打', desc: '照着敲，练手速，不计记忆' },
];
const ORDERS = [
  { id: 'seq', name: '跳过已掌握' },
  { id: 'all', name: '全部重练' },
  { id: 'random', name: '随机' },
  { id: 'weak', name: '只练未掌握' },
];
const COUNTS = [{ id: 20, name: '20 词' }, { id: 50, name: '50 词' }, { id: 100, name: '100 词' }, { id: 0, name: '全部' }];
const VOICES = [
  { id: 'online-us', name: '在线真人 · 美音' },
  { id: 'online-uk', name: '在线真人 · 英音' },
  { id: 'tts', name: '浏览器朗读（离线）' },
  { id: 'off', name: '关闭' },
];
const MASTER_STREAK = 2; // 连续答对多少次算掌握
const PACES = [
  { id: 'learn', name: '学习', desc: '答对后停下，按 Enter 继续' },
  { id: 'speed', name: '速度', desc: '答对直接跳下一词' },
];

/* ---------- 按键统计（只统计英文跟打） ---------- */
const KEY_MIN_SAMPLES = 30; // 错键率/耗时视角达标样本门槛
const KEY_MS_MIN = 30;      // 有效相邻击键间隔下限（ms）
const KEY_MS_MAX = 1500;    // 有效相邻击键间隔上限（ms）
const KEY_ROWS = [
  ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
  ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'],
  ['z', 'x', 'c', 'v', 'b', 'n', 'm'],
];
const HEATMAP_STYLES = ['topo', 'halftone', 'flipdot', 'louver', 'sand', 'weave', 'grille'];
const HEATMAP_METRICS = ['freq', 'rate', 'ms'];

function isValidKey(k) {
  return k === 'space' || /^[a-z]$/.test(k);
}
function normKey(ch) {
  if (ch == null) return '';
  const c = String(ch).toLowerCase();
  if (c >= 'a' && c <= 'z') return c;
  if (c === ' ') return 'space';
  return '';
}
function normalizeConf(raw, selfKey) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  Object.keys(raw).forEach((ck) => {
    if (!isValidKey(ck) || ck === selfKey) return;
    const c = Math.max(0, Math.floor(Number(raw[ck]) || 0));
    if (c > 0) out[ck] = c;
  });
  return out;
}
function normalizeKeys(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  Object.keys(raw).forEach((k) => {
    if (!isValidKey(k)) return;
    const v = raw[k];
    if (!v || typeof v !== 'object') return;
    const n = Math.max(0, Math.floor(Number(v.n) || 0));
    const bad = Math.max(0, Math.floor(Number(v.bad) || 0));
    const miss = Math.max(0, Math.floor(Number(v.miss) || 0));
    const msRaw = Math.max(0, Math.round(Number(v.ms) || 0));
    const msNRaw = Math.max(0, Math.floor(Number(v.msN) || 0));
    const hasMs = msRaw > 0 && msNRaw > 0;
    const conf = normalizeConf(v.conf, k);
    const hasConf = Object.keys(conf).length > 0;
    if (n || bad || miss || hasMs || hasConf) {
      const rec = { n: n, bad: bad, miss: miss, ms: hasMs ? msRaw : 0, msN: hasMs ? msNRaw : 0 };
      if (hasConf) rec.conf = conf;
      out[k] = rec;
    }
  });
  return out;
}
function keyRec(k) {
  const ks = state.keys || (state.keys = {});
  return ks[k] || (ks[k] = { n: 0, bad: 0, miss: 0, ms: 0, msN: 0 });
}
function recordKey(targetCh, typedCh, hit, dt) {
  const tk = normKey(targetCh);
  const ck = normKey(typedCh);
  if (ck) {
    const r = keyRec(ck);
    r.n++;
    if (!hit) r.bad++;
    if (hit && dt >= KEY_MS_MIN && dt <= KEY_MS_MAX) {
      r.ms = (r.ms || 0) + dt;
      r.msN = (r.msN || 0) + 1;
    }
    if (session) {
      session.keyN[ck] = (session.keyN[ck] || 0) + 1;
      if (!hit) session.keyBad[ck] = (session.keyBad[ck] || 0) + 1;
    }
  }
  if (!hit && tk && tk !== ck) {
    const tr = keyRec(tk);
    tr.miss++;
    if (ck) {
      const conf = tr.conf || (tr.conf = {});
      conf[ck] = (conf[ck] || 0) + 1;
    }
  }
  return ck;
}
function keyTotals() {
  const ks = state.keys || {};
  let n = 0, bad = 0, miss = 0, counted = 0;
  let ms = 0, msN = 0, msCounted = 0;
  Object.keys(ks).forEach((k) => {
    const r = ks[k];
    n += r.n; bad += r.bad; miss += r.miss;
    if (r.n >= KEY_MIN_SAMPLES) counted++;
    if (r.msN > 0) { ms += r.ms; msN += r.msN; }
    if (r.msN >= KEY_MIN_SAMPLES) msCounted++;
  });
  return {
    n: n,
    bad: bad,
    miss: miss,
    counted: counted,
    rate: n ? (bad / n) * 100 : null,
    ms: ms,
    msN: msN,
    msCounted: msCounted,
    avgMs: msN ? ms / msN : null,
  };
}
function topConfusions(r, limit) {
  if (!r || !r.conf) return [];
  return Object.keys(r.conf)
    .filter((k) => r.conf[k] > 0)
    .sort((a, b) => r.conf[b] - r.conf[a] || a.localeCompare(b))
    .slice(0, limit || 3)
    .map((k) => ({ k: k, n: r.conf[k] }));
}
function autoPlayOnAppear(mode) {
  if (mode === 'listen') return true;
  if (mode === 'copy') return state.settings.pace === 'learn';
  return false;
}

/* ---------- 状态（localStorage） ---------- */
const BASE = JSON.parse($('#base-data').textContent);
const LS_KEY = 'dazi-vocab-state-v1';
const ZERO = { c: 0, w: 0, s: 0, t: 0 };
const DEFAULT_SETTINGS = {
  bookId: BASE.books[0].id,
  chapterId: BASE.books[0].chapters[0].id,
  mode: 'dictation',
  pace: 'learn',
  order: 'seq',
  count: 20,
  voice: 'online-us',
  showLen: true,
  theme: 'auto',
  heatmapOn: true,
  heatmapStyle: 'flipdot',
  heatmapAlt: false,
  heatmapMetric: 'freq',
  heatmapSound: false,
};

function normalizeState(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);
  const out = {
    v: 1,
    books: Array.isArray(s.books) ? s.books.filter((b) => b && b.id && b.name) : [],
    chapters: Array.isArray(s.chapters) ? s.chapters.filter((c) => c && c.id && c.bookId && c.name) : [],
    added: isObj(s.added) ? s.added : {},
    overrides: isObj(s.overrides) ? s.overrides : {},
    progress: isObj(s.progress) ? s.progress : {},
    keys: normalizeKeys(s.keys),
    daily: isObj(s.daily) ? s.daily : {},
    settings: Object.assign({}, DEFAULT_SETTINGS, isObj(s.settings) ? s.settings : {}),
  };
  out.settings.heatmapOn = out.settings.heatmapOn !== false;
  if (HEATMAP_STYLES.indexOf(out.settings.heatmapStyle) < 0) out.settings.heatmapStyle = 'flipdot';
  out.settings.heatmapAlt = !!out.settings.heatmapAlt;
  if (HEATMAP_METRICS.indexOf(out.settings.heatmapMetric) < 0) out.settings.heatmapMetric = 'freq';
  out.settings.heatmapSound = !!out.settings.heatmapSound;
  Object.keys(out.added).forEach((k) => { if (!Array.isArray(out.added[k])) delete out.added[k]; });
  return out;
}
function loadState() {
  let raw = null;
  try { raw = JSON.parse(localStorage.getItem(LS_KEY) || 'null'); } catch (e) { raw = null; }
  return normalizeState(raw);
}
let state = loadState();
function save() {
  try { localStorage.setItem(LS_KEY, JSON.stringify(state)); } catch (e) { toast('本地存储写入失败，可能空间已满'); }
}

/* ---------- 词库模型：基础数据 + 你的增删改 ---------- */
let model = { books: [], chapters: new Map(), words: new Map() };

function mkWord(id, raw, pos, meaning, example, chapterKey, isBase) {
  const variants = String(raw || '').split('/').map((x) => x.trim()).filter(Boolean);
  const w = variants[0] || '';
  return {
    k: isBase ? 'b' + id : String(id),
    w: w,
    v: variants.length ? variants : [w],
    pos: pos || '',
    meaning: meaning || '',
    example: example || '',
    ck: chapterKey,
    base: !!isBase,
  };
}
function addedGroups(key) {
  const arr = state.added[key];
  if (!arr || !arr.length) return [];
  const ws = arr.map((t) => mkWord(t[0], t[1], t[2], t[3], t[4], key, false)).filter((w) => w.w);
  return ws.length ? [ws] : [];
}
function rebuild() {
  const books = [];
  BASE.books.forEach((b) => {
    const chapters = b.chapters.map((c) => {
      const key = b.id + '/' + c.id;
      const groups = [];
      c.groups.forEach((g) => {
        const ws = [];
        g.forEach((t) => {
          const k = 'b' + t[0];
          const ov = state.overrides[k];
          if (ov && ov.d) return;
          ws.push(ov ? mkWord(t[0], ov.w, ov.p, ov.m, ov.e, key, true) : mkWord(t[0], t[1], t[2], t[3], t[4], key, true));
        });
        if (ws.length) groups.push(ws);
      });
      groups.push.apply(groups, addedGroups(key));
      return { id: c.id, key: key, name: c.name, base: true, groups: groups };
    });
    books.push({ id: b.id, name: b.name, base: true, chapters: chapters });
  });
  state.books.forEach((b) => books.push({ id: b.id, name: b.name, base: false, chapters: [] }));
  const bookMap = new Map(books.map((b) => [b.id, b]));
  state.chapters.forEach((c) => {
    const b = bookMap.get(c.bookId);
    if (!b) return;
    const key = c.bookId + '/' + c.id;
    b.chapters.push({ id: c.id, key: key, name: c.name, base: false, groups: addedGroups(key) });
  });
  const chapterMap = new Map();
  const wordMap = new Map();
  books.forEach((b) => b.chapters.forEach((c) => {
    chapterMap.set(c.key, c);
    c.groups.forEach((g) => g.forEach((w) => wordMap.set(w.k, w)));
  }));
  model = { books: books, chapters: chapterMap, words: wordMap };
  const s = state.settings;
  if (!chapterMap.has(s.bookId + '/' + s.chapterId)) {
    const b = books[0];
    const c = b && b.chapters[0];
    s.bookId = b ? b.id : '';
    s.chapterId = c ? c.id : '';
  }
}

/* ---------- 学习记录 ---------- */
const P = (k) => state.progress[k] || ZERO;
const isMastered = (k) => P(k).s >= MASTER_STREAK;
const isWrong = (k) => { const p = P(k); return p.w > 0 && p.s < MASTER_STREAK; };
function chapterWords(c) { const out = []; if (c) c.groups.forEach((g) => g.forEach((w) => out.push(w))); return out; }
function chapterStat(c) {
  let mastered = 0, wrong = 0;
  const ws = chapterWords(c);
  ws.forEach((w) => { if (isMastered(w.k)) mastered++; else if (isWrong(w.k)) wrong++; });
  return { total: ws.length, mastered: mastered, wrong: wrong };
}
function allWords() { const out = []; model.books.forEach((b) => b.chapters.forEach((c) => out.push.apply(out, chapterWords(c)))); return out; }
function wrongWords() { return allWords().filter((w) => isWrong(w.k)).sort((a, b) => P(b.k).t - P(a.k).t); }

/* ---------- 主题 ---------- */
function applyTheme() {
  const pref = state.settings.theme;
  const dark = pref === 'dark' || (pref === 'auto' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
}

/* ---------- 发音：在线真人为主，浏览器朗读兜底 ---------- */
let audioEl = null;
function speak(word) {
  if (!('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(word);
    u.lang = state.settings.voice === 'online-uk' ? 'en-GB' : 'en-US';
    u.rate = 0.92;
    window.speechSynthesis.speak(u);
  } catch (err) { /* 忽略 */ }
}
function playAudio(w) {
  if (!w || !w.w) return;
  const v = state.settings.voice;
  if (v === 'off') return;
  if (v === 'tts') { speak(w.w); return; }
  try {
    if (!audioEl) audioEl = new Audio();
    audioEl.pause();
    audioEl.onerror = () => speak(w.w);
    audioEl.src = 'https://dict.youdao.com/dictvoice?audio=' + encodeURIComponent(w.w) + '&type=' + (v === 'online-uk' ? 1 : 2);
    const p = audioEl.play();
    if (p && p.catch) p.catch(() => speak(w.w));
  } catch (err) { speak(w.w); }
}

/* ---------- 练习会话 ---------- */
let session = null;
let lastReplayLog = [];
let clockId = 0;
const ghost = $('#ghost');
function getReplayLog() {
  if (session && session.replayLog && session.replayLog.length) return session.replayLog;
  return lastReplayLog;
}

function pickWords(scope) {
  if (scope.type === 'words') return scope.words.slice();
  let ws;
  if (scope.type === 'wrong') ws = wrongWords();
  else ws = chapterWords(model.chapters.get(scope.key));
  if (!ws.length) return [];
  const order = scope.order || state.settings.order;
  let list;
  if (scope.type === 'wrong') list = ws.slice();
  else if (order === 'all') list = ws.slice();
  else if (order === 'random') list = shuffle(ws.slice());
  else if (order === 'weak') list = shuffle(ws.filter((w) => !isMastered(w.k)));
  else list = ws.filter((w) => !isMastered(w.k));
  if (!list.length) {
    list = order === 'random' || order === 'weak' ? shuffle(ws.slice()) : ws.slice();
    scope.note = '这一章已全部掌握，本轮改为全部重练';
  }
  const n = scope.count != null ? scope.count : state.settings.count;
  if (n > 0 && list.length > n) list = list.slice(0, n);
  return list;
}

function startSession(scope) {
  if (session) clearTimeout(session.timer);
  delete scope.note;
  const words = pickWords(scope);
  if (!words.length) {
    toast(scope.type === 'wrong' ? '错词本是空的' : '这里没有可练的词');
    return false;
  }
  if (scope.type === 'chapter') { state.settings.bookId = scope.bookId; state.settings.chapterId = scope.chapterId; }
  session = {
    scope: scope,
    words: words,
    i: 0,
    mode: scope.mode || state.settings.mode,
    results: [],
    cur: null,
    typed: '',
    state: 'typing',
    hinted: false,
    lastResult: '',
    wordStartAt: 0,
    lastKeyAt: 0,
    activeMs: 0,
    keysOk: 0,
    keysBad: 0,
    keyN: {},
    keyBad: {},
    replayLog: [],
    chars: 0,
    hints: 0,
    newlyMastered: 0,
    timer: 0,
  };
  $('#idle').classList.add('hidden');
  $('#summary').classList.add('hidden');
  $('#stageBody').classList.remove('hidden');
  $('#keys').classList.remove('hidden');
  save();
  renderSetup();
  beginWord();
  clearInterval(clockId);
  clockId = setInterval(updateHeadValues, 500);
  window.scrollTo(0, 0);
  ghost.focus({ preventScroll: true });
  if (scope.note) toast(scope.note);
  return true;
}

function beginWord() {
  const s = session;
  s.cur = s.words[s.i];
  s.typed = '';
  s.hinted = false;
  s.state = 'typing';
  s.wordStartAt = 0;
  s.lastKeyAt = 0;
  ghost.value = '';
  renderStage();
  if (autoPlayOnAppear(s.mode)) playAudio(s.cur);
}

function elapsedMs() {
  const s = session;
  return s.activeMs + (s.state === 'typing' && s.wordStartAt ? Date.now() - s.wordStartAt : 0);
}
function bestVariant(typed) {
  const w = session.cur;
  const t = typed.toLowerCase();
  let best = w.v[0], bestScore = -1;
  w.v.forEach((v) => {
    const s = v.toLowerCase();
    let i = 0;
    while (i < t.length && i < s.length && t[i] === s[i]) i++;
    if (i > bestScore) { bestScore = i; best = v; }
  });
  return best;
}
const matches = (v) => session.cur.v.some((x) => x.toLowerCase() === v.toLowerCase());
function markStart() { if (!session.wordStartAt) session.wordStartAt = Date.now(); }

/* ---------- 渲染练习区 ---------- */
function syncPracticeChrome() {
  const shell = $('#practiceShell');
  if (shell) shell.classList.toggle('is-typing', !!session && session.state === 'typing');
  syncPracticeHeatDock();
}

function renderStage() {
  const s = session;
  if (!s) return;
  $('#stage').setAttribute('data-mode', s.mode);
  renderHead();
  renderPrompt();
  renderSlots();
  renderFeedback();
  $('#keys').innerHTML =
    '<span><kbd>Tab</kbd> 提示一个字母</span><span><kbd>Enter</kbd> 提交 / 继续</span>' +
    '<span><kbd>Esc</kbd> 不会，看答案</span><span><kbd>Alt</kbd>+<kbd>S</kbd> 重播发音</span>' +
    '<span><kbd>Alt</kbd>+<kbd>H</kbd> 开关热力图</span>';
  syncPracticeChrome();
}

function renderHead() {
  $('#stageHead').innerHTML =
    '<div class="stat"><b id="hProg">0 / 0</b><span>进度</span></div>' +
    '<div class="stat"><b id="hAcc">100%</b><span>键位准确率</span></div>' +
    '<div class="stat"><b id="hWpm">0</b><span>WPM</span></div>' +
    '<div class="stat"><b id="hTime">0:00</b><span>用时</span></div>' +
    '<div class="stage-actions"><button type="button" class="btn sm" id="btnAgain">重新开始</button>' +
    '<button type="button" class="btn sm" id="btnQuit">结束</button></div>';
  updateHeadValues();
}
function updateHeadValues() {
  const s = session;
  if (!s) return;
  const total = s.keysOk + s.keysBad;
  const acc = total ? Math.round((s.keysOk / total) * 100) : 100;
  const ms = elapsedMs();
  const chars = s.chars + (s.state === 'typing' ? s.typed.length : 0);
  const wpm = ms > 1500 ? Math.round((chars / 5) / (ms / 60000)) : 0;
  setText('#hProg', Math.min(s.i + 1, s.words.length) + ' / ' + s.words.length);
  setText('#hAcc', acc + '%');
  setText('#hWpm', String(wpm));
  setText('#hTime', fmtTime(ms));
}

const meaningHtml = (w, big) =>
  '<div class="meaning' + (big ? ' big' : '') + '">' + (w.pos ? '<i>' + esc(w.pos) + '</i>' : '') + esc(w.meaning || '（无释义）') + '</div>';
const exampleHtml = (w) => (w.example ? '<div class="example">' + esc(w.example) + '</div>' : '');
const reEsc = (s) => s.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&');
function blankExample(w) {
  let s = w.example;
  w.v.forEach((v) => {
    if (!v) return;
    s = s.replace(new RegExp(reEsc(v), 'gi'), '\u0001');
  });
  return esc(s).replace(/\u0001/g, '<span class="blank">_____</span>');
}

function renderPrompt() {
  const s = session;
  const w = s.cur;
  const revealed = s.state !== 'typing';
  const speakerSm = '<button type="button" class="speaker sm" id="btnSpeak" title="播放发音（不算提示）">🔊</button>';
  let html = '';
  if (s.mode === 'copy') {
    html = speakerSm + meaningHtml(w, false) + exampleHtml(w);
  } else if (s.mode === 'dictation') {
    html = speakerSm + meaningHtml(w, true) + (revealed ? exampleHtml(w) : (w.example ? '<div class="example">' + blankExample(w) + '</div>' : ''));
  } else {
    html = '<button type="button" class="speaker" id="btnSpeak" title="重播发音">🔊</button>';
    html += revealed ? meaningHtml(w, false) + exampleHtml(w) : '<div class="listen-tip">听发音拼写 · Alt+S 或 Ctrl+空格 重播</div>';
  }
  $('#prompt').innerHTML = html;
}

function renderSlots() {
  const s = session;
  const mode = s.mode;
  const target = bestVariant(s.typed);
  const n = Math.max(target.length, s.typed.length);
  const showLen = mode === 'copy' || state.settings.showLen;
  let html = '';
  for (let i = 0; i < n; i++) {
    const t = target[i];
    const c = s.typed[i];
    let cls, ch;
    if (s.state === 'wait') {
      if (t == null) continue;
      cls = 'answer'; ch = t;
    } else if (c == null) {
      cls = 'todo';
      ch = mode === 'copy' ? t : (showLen ? (t === ' ' ? ' ' : '_') : (t === ' ' ? ' ' : ''));
    } else if (t != null && c.toLowerCase() === t.toLowerCase()) {
      cls = 'ok'; ch = mode === 'copy' ? t : c;
    } else {
      cls = 'bad'; ch = mode === 'copy' ? (t == null ? c : t) : c;
    }
    html += '<span class="ch ' + cls + (ch === ' ' ? ' sp' : '') + '">' + (ch === ' ' ? '&nbsp;' : esc(ch)) + '</span>';
    if (s.state === 'typing' && i === s.typed.length - 1) html += '<span class="caret"></span>';
  }
  if (s.state === 'typing' && s.typed.length === 0) html = '<span class="caret"></span>' + html;
  $('#slots').innerHTML = html;
}

function renderFeedback() {
  const s = session;
  const el = $('#feedback');
  if (s.state === 'wait') {
    const isHint = s.lastResult === 'hint';
    el.className = isHint ? 'feedback warn' : 'feedback bad';
    const msg = s.lastResult === 'skip'
      ? '不会，已加入错词本'
      : isHint
        ? '用了提示，记为待复习'
        : '拼错了，已加入错词本';
    el.innerHTML = msg + '<span class="ans">' + esc(s.cur.v.join(' / ')) + '</span>按 Enter 继续';
  } else if (s.state === 'reveal') {
    el.className = 'feedback ok';
    el.textContent = (s.hinted ? '用了提示，记为待复习' : '正确') + (state.settings.pace === 'learn' ? ' · 按 Enter 继续' : '');
  } else {
    el.className = 'feedback';
    el.textContent = '';
  }
}

function renderIdle() {
  $('#stageBody').classList.add('hidden');
  $('#summary').classList.add('hidden');
  $('#keys').classList.add('hidden');
  $('#stageHead').innerHTML = '';
  $('#idle').classList.remove('hidden');
  const c = model.chapters.get(state.settings.bookId + '/' + state.settings.chapterId);
  const st = c ? chapterStat(c) : null;
  $('#idle').innerHTML =
    '<div class="big">⌨️</div>' +
    '<h2>' + (c ? esc(c.name) : '还没有可练的章节') + '</h2>' +
    '<p>' + (st ? '共 ' + st.total + ' 词，已掌握 ' + st.mastered + '，待复习 ' + st.wrong : '先去「词库」添加或导入单词') + '</p>' +
    '<button type="button" class="btn primary" id="btnStartBig">开始练习</button>';
  syncPracticeChrome();
}

function renderSummary() {
  const s = session;
  const total = s.results.length;
  const ok = s.results.filter((r) => r.result === 'ok').length;
  const bad = s.results.filter((r) => r.result !== 'ok');
  const acc = total ? Math.round((ok / total) * 100) : 0;
  const wpm = s.activeMs > 1500 ? Math.round((s.chars / 5) / (s.activeMs / 60000)) : 0;
  const badWords = bad.map((r) => model.words.get(r.k)).filter(Boolean);
  let html = '<h2>本轮完成</h2><div class="grid">' +
    '<div class="cell"><b>' + total + '</b><span>练习词数</span></div>' +
    '<div class="cell"><b>' + acc + '%</b><span>一次答对</span></div>' +
    '<div class="cell"><b>' + wpm + '</b><span>WPM</span></div>' +
    '<div class="cell"><b>' + fmtTime(s.activeMs) + '</b><span>用时</span></div></div>';
  if (s.newlyMastered) html += '<div class="wrong-list">新增掌握 ' + s.newlyMastered + ' 词</div>';
  if (badWords.length) {
    html += '<div class="wrong-list">待复习：' + badWords.slice(0, 12).map((w) => esc(w.w)).join('、') +
      (badWords.length > 12 ? ' 等 ' + badWords.length + ' 词' : '') + '</div>';
  }
  const topBad = Object.keys(s.keyBad || {})
    .sort((a, b) => s.keyBad[b] - s.keyBad[a] || (s.keyN[b] || 0) - (s.keyN[a] || 0))
    .slice(0, 3);
  if (topBad.length) {
    html += '<div class="wrong-list">本轮错键：' +
      topBad.map((k) => (k === 'space' ? '空格' : k) + ' ' + s.keyBad[k] + ' 次').join('、') + '</div>';
  }
  html += '<div class="acts">' +
    (badWords.length ? '<button type="button" class="btn primary" id="btnSumWrong">练这 ' + badWords.length + ' 个错词</button>' : '') +
    '<button type="button" class="btn' + (badWords.length ? '' : ' primary') + '" id="btnSumAgain">再来一轮</button>' +
    '<button type="button" class="btn" id="btnSumIdle">换个设置</button></div>';
  $('#stageBody').classList.add('hidden');
  $('#keys').classList.add('hidden');
  $('#summary').classList.remove('hidden');
  $('#summary').innerHTML = html;
  syncPracticeChrome();
}

/* ---------- 判分与推进 ---------- */
function finishWord(result) {
  const s = session;
  const w = s.cur;
  const now = Date.now();
  const spent = s.wordStartAt ? now - s.wordStartAt : 0;
  s.activeMs += spent;
  s.wordStartAt = 0;
  const final = result === 'ok' && s.hinted ? 'hint' : result;
  const day = state.daily[todayStr()] || (state.daily[todayStr()] = { n: 0, ok: 0, ms: 0 });
  day.n++;
  if (s.mode !== 'copy') {
    const rec = Object.assign({}, P(w.k));
    if (final === 'ok') {
      rec.c++; rec.s++;
      day.ok++;
      if (rec.s === MASTER_STREAK) s.newlyMastered++;
    } else {
      rec.w++; rec.s = 0;
    }
    rec.t = now;
    state.progress[w.k] = rec;
  }
  s.results.push({ k: w.k, result: final, ms: spent });
  if (final === 'ok') s.chars += w.w.length;
  s.lastResult = final;
  clearTimeout(s.timer);
  if (final === 'ok') {
    s.state = 'reveal';
    if (state.settings.pace === 'speed') s.timer = setTimeout(nextWord, 120);
  } else {
    s.state = 'wait';
  }
  save();
  renderStage();
  if (s.mode === 'dictation') playAudio(w);
  renderBadge();
}
function nextWord() {
  const s = session;
  clearTimeout(s.timer);
  if (s.i + 1 >= s.words.length) { endSession(); return; }
  s.i++;
  beginWord();
}
function endSession() {
  const s = session;
  clearTimeout(s.timer);
  clearInterval(clockId);
  const day = state.daily[todayStr()] || (state.daily[todayStr()] = { n: 0, ok: 0, ms: 0 });
  day.ms += s.activeMs;
  s.state = 'done';
  save();
  renderHead();
  renderSummary();
  renderBadge();
}
function quitSession() {
  clearInterval(clockId);
  session = null;
  renderIdle();
}
function submit() {
  const s = session;
  if (!s) return;
  if (s.state === 'wait' || s.state === 'reveal') { nextWord(); return; }
  if (s.state !== 'typing') return;
  if (!s.typed) { finishWord('skip'); return; }
  finishWord(matches(s.typed) ? 'ok' : 'wrong');
}
function giveUp() {
  const s = session;
  if (!s) return;
  if (s.state === 'typing') finishWord('skip');
  else if (s.state === 'wait' || s.state === 'reveal') nextWord();
}
function hint() {
  const s = session;
  if (!s || s.state !== 'typing') return;
  const t = s.typed;
  const target = bestVariant(t);
  let i = 0;
  while (i < t.length && i < target.length && t[i].toLowerCase() === target[i].toLowerCase()) i++;
  s.typed = target.slice(0, Math.min(i + 1, target.length));
  ghost.value = s.typed;
  s.hinted = true;
  s.hints++;
  s.lastKeyAt = 0;
  markStart();
  renderSlots();
  updateHeadValues();
  if (matches(s.typed)) finishWord('ok');
}

/* ---------- 输入 ---------- */
let composing = false;
ghost.addEventListener('compositionstart', () => {
  composing = true;
  if (session) session.lastKeyAt = 0;
});
ghost.addEventListener('compositionend', () => {
  composing = false;
  if (session) session.lastKeyAt = 0;
  setTimeout(() => {
    ghost.value = session ? session.typed : '';
    toast('检测到中文输入法，请切到英文');
  }, 0);
});
ghost.addEventListener('input', (e) => {
  const s = session;
  if (!s || s.state === 'done') { ghost.value = ''; return; }
  if (composing || e.isComposing) return;
  if (s.state !== 'typing') { ghost.value = s.typed; return; }
  let v = ghost.value.replace(/[\u00A0\u2000-\u200B\u202F\u205F\u3000]/g, ' ').replace(/\s+/g, ' ');
  const maxLen = Math.max.apply(null, s.cur.v.map((x) => x.length)) + 2;
  if (v.length > maxLen) v = v.slice(0, maxLen);
  if (v !== ghost.value) ghost.value = v;
  const prev = s.typed;
  const now = Date.now();
  if (v.length > prev.length) {
    const singleAppend = v.length === prev.length + 1 && v.slice(0, prev.length) === prev;
    const target = bestVariant(prev);
    let bad = false;
    for (let j = prev.length; j < v.length; j++) {
      const t = target[j];
      const hit = t != null && v[j].toLowerCase() === t.toLowerCase();
      if (hit) s.keysOk++;
      else { s.keysBad++; bad = true; }
      const ck = normKey(v[j]);
      if (s.mode === 'copy') {
        let dt = 0;
        if (singleAppend && hit && s.lastKeyAt) {
          const d = now - s.lastKeyAt;
          if (d >= KEY_MS_MIN && d <= KEY_MS_MAX) dt = d;
        }
        recordKey(t, v[j], hit, dt);
        if (ck) {
          s.replayLog.push({ k: ck, hit: !!hit, t: now });
          lastReplayLog = s.replayLog;
        }
        s.lastKeyAt = (singleAppend && hit && ck) ? now : 0;
      }
      if (ck && state.settings.heatmapOn) heatmapPulse(ck, hit);
    }
    markStart();
    if (bad) {
      const el = $('#slots');
      el.classList.remove('shake');
      void el.offsetWidth;
      el.classList.add('shake');
    }
  } else if (s.mode === 'copy') {
    s.lastKeyAt = 0;
  }
  s.typed = v;
  renderSlots();
  updateHeadValues();
  if (matches(v)) finishWord('ok');
});
ghost.addEventListener('focus', () => $('#focusTip').classList.add('hidden'));
ghost.addEventListener('blur', () => {
  if (session) session.lastKeyAt = 0;
  if (session && session.state !== 'done') $('#focusTip').classList.remove('hidden');
});
