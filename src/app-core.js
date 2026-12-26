/* ============================================================
 * wordclack（打字背单词）· 核心：数据模型 / 练习引擎 / 发音
 * 由 tools/build.py 与 app-skins.js / app-heatmap.js / app-ui.js /
 * app-import.js / app-events.js 合并进同一作用域生成单文件 index.html。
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
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

/* ---------- 常量 ---------- */
const MODES = [
  { id: 'dictation', name: '中译英默写', short: '默写', code: 'DICT', desc: '看释义敲英文，背单词主力' },
  { id: 'listen', name: '听音拼写', short: '听写', code: 'LIST', desc: '听发音敲单词' },
  { id: 'copy', name: '英文跟打', short: '跟打', code: 'COPY', desc: '照着敲，练手速，不计记忆' },
];
const ORDERS = [
  { id: 'seq', name: '跳过已掌握' },
  { id: 'due', name: '到期复习优先' },
  { id: 'all', name: '全部重练' },
  { id: 'random', name: '随机' },
  { id: 'weak', name: '只练未掌握' },
  { id: 'mastered', name: '已掌握优先' },
];
const COUNTS = [{ id: 20, name: '20 词' }, { id: 50, name: '50 词' }, { id: 100, name: '100 词' }, { id: 0, name: '全部' }];
const VOICES = [
  { id: 'online-us', name: '牛津极速 · 美音' },
  { id: 'online-uk', name: '牛津极速 · 英音' },
  { id: 'youdao-us', name: '有道真人 · 美音' },
  { id: 'youdao-uk', name: '有道真人 · 英音' },
  { id: 'tts',       name: '本地合成 · 美音' },
  { id: 'tts-uk',    name: '本地合成 · 英音' },
  { id: 'off',       name: '关闭' },
];
const VOICE_RATES = [
  { id: 0.9,  name: '0.9x 慢速' },
  { id: 1.0,  name: '1.0x 原速' },
  { id: 1.15, name: '1.15x 轻快' },
  { id: 1.25, name: '1.25x 畅快' },
  { id: 1.4,  name: '1.4x 极速' },
  { id: 1.6,  name: '1.6x 狂飙' },
];
const MASTER_STREAK = 2; // 连续答对多少次算掌握
const GROUP_SIZE = 20; // 速度模式每多少词停下来给一次小结
const PACES = [
  { id: 'learn', name: '学习', desc: '答对后停下，按 Enter 继续' },
  { id: 'speed', name: '速度', desc: '答对直接跳下一词' },
];
const BLIND_OPTIONS = [
  { id: 0, name: '关闭（一直显示）' },
  { id: 1000, name: '看 1 秒' },
  { id: 1500, name: '看 1.5 秒' },
  { id: 2500, name: '看 2.5 秒' },
  { id: 4000, name: '看 4 秒' },
];
const SELF_RATINGS = [
  { q: 1, name: '完全不会' },
  { q: 2, name: '很生疏' },
  { q: 3, name: '有点印象' },
  { q: 4, name: '记住了' },
];
const SKINS = [
  { id: 'solari',   code: '06', name: 'Solari 机场翻页牌', short: 'Solari',   desc: '机械翻页字母卡 · 航班出发状态条', swatch: ['#15181d', '#f5c400'] },
  { id: 'playdate', code: '07', name: 'Playdate 反射液晶', short: 'Playdate', desc: '信号黄掌机壳 · 1-bit 反射液晶',   swatch: ['#ffc500', '#c6ceba'] },
  { id: 'kyoto',    code: '08', name: '京都留白辞典',     short: '京都',     desc: '和纸留白 · 左侧竖排释义 · 朱红热印', swatch: ['#f5f1e7', '#c73623'] },
  { id: 'nomos',    code: '10', name: 'Nomos 格拉苏蒂',   short: 'Nomos',    desc: '骨白珐琅 · 烤蓝钢针双表盘 · 标本签', swatch: ['#f8f6f0', '#1749c4'] },
  { id: 'leica',    code: '11', name: 'Leica 暗房取景器', short: 'Leica',    desc: '35mm 齿孔 · 亮线取景框 · 暗房红灯', swatch: ['#131416', '#d61f26'] },
  { id: 'nagra',    code: '12', name: 'Nagra 开盘磁带机', short: 'Nagra',    desc: '拉丝香槟铝 · 双盘惯性带盘 · VU 指针', swatch: ['#ded9cd', '#d96b27'] },
  { id: 'swiss',    code: '15', name: 'Swiss 构成海报',   short: 'Swiss',    desc: '出血大编号 · 粗黑网格 · 换词重组', swatch: ['#f4f2ec', '#e1251b'] },
];
const SKIN_IDS = SKINS.map((x) => x.id);

/* ---------- 按键统计（只统计英文跟打，无手指推断层） ---------- */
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
const ZERO = { c: 0, w: 0, s: 0, t: 0, corrected: 0, q: 0, qt: 0 };
const DEFAULT_SETTINGS = {
  bookId: BASE.books[0].id,
  chapterId: BASE.books[0].chapters[0].id,
  mode: 'dictation',
  pace: 'learn',
  order: 'seq',
  count: 20,
  guided: true,
  retest: true,
  voice: 'online-us',
  voiceRate: 1.0,
  showLen: true,
  showIpa: true,
  showEtym: true,
  copyBlindMs: 1500,
  skin: 'solari',
  heatmapOn: true,
  heatmapStyle: 'flipdot',
  heatmapAlt: false,
  heatmapMetric: 'freq',
  heatmapSound: false,
  leicaSafelight: false,
};

function normalizeState(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);
  const rawSet = isObj(s.settings) ? s.settings : {};
  const out = {
    v: 1,
    books: Array.isArray(s.books) ? s.books.filter((b) => b && b.id && b.name) : [],
    chapters: Array.isArray(s.chapters) ? s.chapters.filter((c) => c && c.id && c.bookId && c.name) : [],
    added: isObj(s.added) ? s.added : {},
    overrides: isObj(s.overrides) ? s.overrides : {},
    progress: isObj(s.progress) ? s.progress : {},
    keys: normalizeKeys(s.keys),
    daily: isObj(s.daily) ? s.daily : {},
    settings: Object.assign({}, DEFAULT_SETTINGS, rawSet),
  };
  if (MODES.every((m) => m.id !== out.settings.mode)) out.settings.mode = 'dictation';
  if (PACES.every((p) => p.id !== out.settings.pace)) out.settings.pace = 'learn';
  if (ORDERS.every((o) => o.id !== out.settings.order)) out.settings.order = 'seq';
  if (VOICES.every((v) => v.id !== out.settings.voice)) out.settings.voice = 'online-us';
  const vr = Number(out.settings.voiceRate);
  out.settings.voiceRate = isFinite(vr) && vr >= 0.7 && vr <= 2.0 ? Math.round(vr * 100) / 100 : 1.0;
  const cnt = Number(out.settings.count);
  out.settings.count = isNaN(cnt) || cnt < 0 ? 20 : cnt;
  out.settings.showLen = out.settings.showLen !== false;
  out.settings.guided = out.settings.guided !== false;
  out.settings.retest = out.settings.retest !== false;
  out.settings.showIpa = out.settings.showIpa !== false;
  out.settings.showEtym = out.settings.showEtym !== false;
  if (SKIN_IDS.indexOf(out.settings.skin) < 0) out.settings.skin = 'solari';
  out.settings.heatmapOn = out.settings.heatmapOn !== false;
  if (HEATMAP_STYLES.indexOf(out.settings.heatmapStyle) < 0) out.settings.heatmapStyle = 'flipdot';
  out.settings.heatmapAlt = !!out.settings.heatmapAlt;
  if (HEATMAP_METRICS.indexOf(out.settings.heatmapMetric) < 0) out.settings.heatmapMetric = 'freq';
  out.settings.heatmapSound = !!out.settings.heatmapSound;
  out.settings.leicaSafelight = !!out.settings.leicaSafelight;
  delete out.settings.theme;
  Object.keys(out.added).forEach((k) => { if (!Array.isArray(out.added[k])) delete out.added[k]; });
  // 老数据的进度记录没有新字段（corrected / 自评 q、qt），统一补默认值并把数字洗干净
  const num = (v) => { const n = Number(v); return isFinite(n) && n >= 0 ? Math.floor(n) : 0; };
  Object.keys(out.progress).forEach((k) => {
    const p = out.progress[k];
    if (!isObj(p)) { delete out.progress[k]; return; }
    p.c = num(p.c); p.w = num(p.w); p.s = num(p.s); p.t = num(p.t);
    p.corrected = num(p.corrected);
    p.q = Math.min(4, num(p.q)); // 自评 1–4，0 = 没评过
    p.qt = num(p.qt);
    srsNormalizeProgress(p);
  });
  const blind = Number(out.settings.copyBlindMs);
  out.settings.copyBlindMs = isFinite(blind) && blind >= 0
    ? Math.min(10000, Math.round(blind))
    : DEFAULT_SETTINGS.copyBlindMs;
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

function mkWord(id, raw, pos, meaning, example, chapterKey, isBase, ipa, etym) {
  const variants = String(raw || '').split('/').map((x) => x.trim()).filter(Boolean);
  const w = variants[0] || '';
  return {
    k: isBase ? 'b' + id : String(id),
    w: w,
    v: variants.length ? variants : [w],
    pos: pos || '',
    meaning: meaning || '',
    example: example || '',
    ipa: ipa || '',
    etym: etym || '',
    ck: chapterKey,
    base: !!isBase,
  };
}
function addedGroups(key) {
  const arr = state.added[key];
  if (!arr || !arr.length) return [];
  const ws = arr.map((t) => mkWord(t[0], t[1], t[2], t[3], t[4], key, false, t[5], t[6])).filter((w) => w.w);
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
          ws.push(ov
            ? mkWord(t[0], ov.w, ov.p, ov.m, ov.e, key, true, ov.ipa != null ? ov.ipa : t[5], ov.etym != null ? ov.etym : t[6])
            : mkWord(t[0], t[1], t[2], t[3], t[4], key, true, t[5], t[6]));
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
    const b = books.find((x) => x.id === s.bookId) || books[0];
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

/* ---------- 词汇量口径 ----------
 * 唯一词按词条原样去重（英美拼写变体算一条），和 tools/check_words.mjs 的口径一致；
 * 重合 = 这个词也出现在别的词表里。 */
function vocabStats() {
  const perBook = new Map();
  const seenIn = new Map();
  model.books.forEach((b) => {
    const set = new Set();
    b.chapters.forEach((c) => c.groups.forEach((g) => g.forEach((w) => { set.add(w.v.join('/').toLowerCase()); })));
    perBook.set(b.id, set);
    set.forEach((k) => seenIn.set(k, (seenIn.get(k) || 0) + 1));
  });
  const out = { books: new Map(), total: seenIn.size };
  perBook.forEach((set, id) => {
    let overlap = 0;
    set.forEach((k) => { if (seenIn.get(k) > 1) overlap++; });
    out.books.set(id, { uniq: set.size, overlap: overlap });
  });
  return out;
}
function wrongWords() { return allWords().filter((w) => isWrong(w.k)).sort((a, b) => P(b.k).t - P(a.k).t); }

/* ---------- 发音：牛津零静音原声优先 + 有道回退 + 预加载缓冲池（零 CORS 兼容 file://）+ 本地语音预热 ---------- */
let audioEl = null;
let audioPlaySeq = 0;
let audioStallTimer = 0;
const AUDIO_POOL_MAX = 64;
const AUDIO_LOOKAHEAD = 8;
const AUDIO_OXFORD_STALL_MS = 550;
const AUDIO_STALL_MS = 650;
const OXFORD_PRELOAD_TIMEOUT_MS = 1800;
const audioPool = new Map();
let oxfordSuccessCount = 0;
let oxfordConsecFail = 0;
let oxfordBroken = false;
let ttsVoicesCache = [];
let ttsWarmed = false;

function isOnlineVoice(v) {
  return v === 'online-us' || v === 'online-uk' || v === 'youdao-us' || v === 'youdao-uk';
}
function isUkVoice(v) {
  return v === 'online-uk' || v === 'youdao-uk' || v === 'tts-uk';
}
function getVoiceRate() {
  const r = Number(state && state.settings ? state.settings.voiceRate : 1.0);
  return isFinite(r) && r >= 0.7 && r <= 2.0 ? r : 1.0;
}
function isOxfordAudioUrl(url) {
  return !!url && url.indexOf('ssl.gstatic.com') >= 0;
}

function refreshTtsVoices() {
  if (!('speechSynthesis' in window) || !window.speechSynthesis.getVoices) return;
  try {
    const list = window.speechSynthesis.getVoices();
    if (list && list.length) ttsVoicesCache = list;
  } catch (e) { /* 忽略 */ }
}
function warmUpTts() {
  if (ttsWarmed || !('speechSynthesis' in window)) return;
  ttsWarmed = true;
  refreshTtsVoices();
  try {
    if (!window.speechSynthesis.speaking && !window.speechSynthesis.pending) {
      const u = new SpeechSynthesisUtterance('');
      u.volume = 0;
      window.speechSynthesis.speak(u);
    }
  } catch (e) { /* 忽略 */ }
}
if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
  refreshTtsVoices();
  try { window.speechSynthesis.addEventListener('voiceschanged', refreshTtsVoices); } catch (e) { /* 忽略 */ }
  try {
    window.addEventListener('pointerdown', warmUpTts, { once: true, capture: true, passive: true });
    window.addEventListener('keydown', warmUpTts, { once: true, capture: true, passive: true });
  } catch (e) { /* 忽略 */ }
}

function pickBestTtsVoice(lang) {
  if (!ttsVoicesCache.length) refreshTtsVoices();
  if (!ttsVoicesCache.length) return null;
  const want = lang.toLowerCase();
  const preferred = want === 'en-gb'
    ? ['daniel', 'serena', 'martha', 'arthur', 'google uk english', 'libby', 'sonia']
    : ['samantha', 'ava', 'allison', 'alex', 'aaron', 'google us english', 'aria'];
  const sameLang = ttsVoicesCache.filter((v) => v.lang && v.lang.toLowerCase().replace('_', '-') === want);
  for (let i = 0; i < preferred.length; i++) {
    const hit = sameLang.find((v) => v.name && v.name.toLowerCase().indexOf(preferred[i]) >= 0);
    if (hit) return hit;
  }
  return sameLang[0] || ttsVoicesCache.find((v) => v.lang && v.lang.toLowerCase().indexOf('en') === 0) || null;
}

function audioCandidatesFor(text, voicePref, opts) {
  const v = voicePref || (state && state.settings ? state.settings.voice : 'online-us');
  if (!isOnlineVoice(v)) return [];
  const clean = String(text || '').trim();
  if (!clean) return [];
  const uk = isUkVoice(v);
  const youdaoUrl = 'https://dict.youdao.com/dictvoice?audio=' + encodeURIComponent(clean) + '&type=' + (uk ? 1 : 2);
  if (v === 'youdao-us' || v === 'youdao-uk' || (opts && opts.preferYoudao)) {
    return [youdaoUrl];
  }
  if (!oxfordBroken && /^[a-zA-Z]+$/.test(clean)) {
    const oxfordUrl = 'https://ssl.gstatic.com/dictionary/static/sounds/20200429/' +
      clean.toLowerCase() + '--_' + (uk ? 'gb' : 'us') + '_1.mp3';
    return [oxfordUrl, youdaoUrl];
  }
  return [youdaoUrl];
}

function clearEntryPreloadTimer(entry) {
  if (entry && entry.preloadTimer) {
    clearTimeout(entry.preloadTimer);
    entry.preloadTimer = 0;
  }
}

function noteOxfordFailure(isTimeout) {
  if (oxfordSuccessCount > 0) return;
  oxfordConsecFail += isTimeout ? 2 : 1;
  if (oxfordConsecFail >= 3) oxfordBroken = true;
}

function startEntryCandidate(entry, idx, shouldPlay) {
  clearEntryPreloadTimer(entry);
  entry.idx = idx;
  entry.ready = false;
  entry.failed = false;
  const url = entry.urls[idx];
  entry.el.src = url;
  if (isOxfordAudioUrl(url) && idx + 1 < entry.urls.length) {
    entry.preloadTimer = setTimeout(() => {
      entry.preloadTimer = 0;
      if (!entry.ready && entry.idx === idx) {
        noteOxfordFailure(true);
        advanceAudioEntry(entry, entry.playingSeq === audioPlaySeq);
      }
    }, OXFORD_PRELOAD_TIMEOUT_MS);
  }
  if (shouldPlay) {
    try {
      const myIdx = idx;
      entry.el.playbackRate = getVoiceRate();
      if ('preservesPitch' in entry.el) entry.el.preservesPitch = true;
      const p = entry.el.play();
      if (p && p.catch) {
        p.catch((err) => {
          if (entry.playingSeq !== audioPlaySeq || entry.idx !== myIdx) return;
          if (err && (err.name === 'NotAllowedError' || err.name === 'AbortError')) return;
          advanceAudioEntry(entry, true);
        });
      }
    } catch (e) {
      advanceAudioEntry(entry, true);
    }
  }
}

function advanceAudioEntry(entry, triggerPlay) {
  if (!entry) return false;
  clearEntryPreloadTimer(entry);
  if (isOxfordAudioUrl(entry.urls[entry.idx])) noteOxfordFailure(false);
  if (entry.idx + 1 < entry.urls.length) {
    startEntryCandidate(entry, entry.idx + 1, triggerPlay);
    return true;
  }
  entry.failed = true;
  if (triggerPlay && typeof entry.onExhausted === 'function') {
    entry.onExhausted();
  }
  return false;
}

function preloadAudioWord(text, voicePref, opts) {
  const v = voicePref || (state && state.settings ? state.settings.voice : 'online-us');
  const clean = String(text || '').trim();
  const urls = audioCandidatesFor(clean, v, opts);
  if (!urls.length) return null;
  const key = (opts && opts.preferYoudao ? 'yd|' : '') + v + '|' + clean.toLowerCase();
  const existing = audioPool.get(key);
  if (existing) {
    // 刷新 LRU 位置；若此前所有候选均失败，则重新从可用候选尝试一次
    audioPool.delete(key);
    audioPool.set(key, existing);
    if (existing.failed) {
      existing.urls = urls;
      startEntryCandidate(existing, 0, false);
    } else if (oxfordBroken && isOxfordAudioUrl(existing.urls[existing.idx]) && existing.idx + 1 < existing.urls.length) {
      startEntryCandidate(existing, existing.idx + 1, false);
    }
    return existing;
  }
  if (audioPool.size >= AUDIO_POOL_MAX) {
    for (const [oldKey, oldEntry] of audioPool.entries()) {
      if (oldEntry.el !== audioEl) {
        clearEntryPreloadTimer(oldEntry);
        try { oldEntry.el.pause(); oldEntry.el.removeAttribute('src'); oldEntry.el.load(); } catch (e) { /* 忽略 */ }
        audioPool.delete(oldKey);
        break;
      }
    }
  }
  try {
    const el = new Audio();
    el.preload = 'auto';
    const entry = {
      key: key,
      el: el,
      urls: urls,
      idx: 0,
      ready: false,
      failed: false,
      preloadTimer: 0,
      playingSeq: 0,
      onExhausted: null,
    };
    const markReady = () => {
      clearEntryPreloadTimer(entry);
      entry.ready = true;
      entry.failed = false;
      if (isOxfordAudioUrl(entry.urls[entry.idx])) {
        oxfordSuccessCount++;
        oxfordConsecFail = 0;
      }
    };
    el.addEventListener('canplaythrough', markReady);
    el.addEventListener('canplay', markReady);
    el.addEventListener('error', () => {
      if (!el.getAttribute('src') || entry.failed) return;
      advanceAudioEntry(entry, entry.playingSeq === audioPlaySeq);
    });
    audioPool.set(key, entry);
    startEntryCandidate(entry, 0, false);
    return entry;
  } catch (e) {
    return null;
  }
}

function preloadUpcomingAudio(lookahead) {
  const s = session;
  if (!s || !s.words || !s.words.length) return;
  const v = state.settings.voice;
  if (!isOnlineVoice(v)) return;
  const n = lookahead != null ? lookahead : AUDIO_LOOKAHEAD;
  const end = Math.min(s.words.length, s.i + n + 1);
  for (let idx = s.i; idx < end; idx++) {
    const item = s.words[idx];
    if (item && item.w) preloadAudioWord(item.w, v);
  }
}

function speak(word) {
  if (!('speechSynthesis' in window)) return;
  try {
    if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
      window.speechSynthesis.cancel();
    }
    const u = new SpeechSynthesisUtterance(word);
    const lang = isUkVoice(state.settings.voice) ? 'en-GB' : 'en-US';
    u.lang = lang;
    u.rate = getVoiceRate();
    const voice = pickBestTtsVoice(lang);
    if (voice) u.voice = voice;
    window.speechSynthesis.speak(u);
  } catch (err) { /* 忽略 */ }
}

function playAudio(w) {
  if (!w || !w.w) return;
  const v = state.settings.voice;
  if (v === 'off') return;
  audioPlaySeq++;
  const seq = audioPlaySeq;
  clearTimeout(audioStallTimer);
  audioStallTimer = 0;
  if (audioEl) {
    try { audioEl.pause(); audioEl.currentTime = 0; } catch (e) { /* 忽略 */ }
  }
  if ('speechSynthesis' in window && (window.speechSynthesis.speaking || window.speechSynthesis.pending)) {
    try { window.speechSynthesis.cancel(); } catch (e) { /* 忽略 */ }
  }
  if (v === 'tts' || v === 'tts-uk') { speak(w.w); return; }
  const entry = preloadAudioWord(w.w, v);
  if (!entry) { speak(w.w); return; }
  try {
    const el = entry.el;
    audioEl = el;
    entry.playingSeq = seq;
    el.playbackRate = getVoiceRate();
    if ('preservesPitch' in el) el.preservesPitch = true;
    try { el.currentTime = 0; } catch (e) { /* 尚未加载元数据 */ }
    let settled = false;
    const clearStall = () => {
      settled = true;
      if (seq === audioPlaySeq) { clearTimeout(audioStallTimer); audioStallTimer = 0; }
    };
    const fallback = () => {
      if (settled || seq !== audioPlaySeq) return;
      clearStall();
      try { el.pause(); } catch (e) { /* 忽略 */ }
      speak(w.w);
    };
    entry.onExhausted = fallback;
    el.onerror = null;
    el.onplaying = clearStall;
    el.onended = clearStall;
    const startIdx = entry.idx;
    // 若尚未缓冲就绪且卡顿：若还在牛津候选则先速切有道，否则切本地 TTS 兜底
    if (!entry.ready && el.readyState < 3) {
      const onOxfordWithBackup = isOxfordAudioUrl(entry.urls[entry.idx]) && entry.idx + 1 < entry.urls.length;
      audioStallTimer = setTimeout(() => {
        if (settled || seq !== audioPlaySeq || el.readyState >= 3) return;
        if (onOxfordWithBackup && entry.idx + 1 < entry.urls.length) {
          noteOxfordFailure(true);
          advanceAudioEntry(entry, true);
          audioStallTimer = setTimeout(() => {
            if (!settled && seq === audioPlaySeq && el.readyState < 3) fallback();
          }, AUDIO_STALL_MS);
        } else {
          fallback();
        }
      }, onOxfordWithBackup ? AUDIO_OXFORD_STALL_MS : AUDIO_STALL_MS);
    }
    const p = el.play();
    if (p && p.catch) {
      p.catch((err) => {
        if (settled || seq !== audioPlaySeq || entry.idx !== startIdx) return;
        if (err && (err.name === 'NotAllowedError' || err.name === 'AbortError')) {
          clearStall();
          return;
        }
        advanceAudioEntry(entry, true);
      });
    }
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

function masteredFirst(ws) {
  const yes = [], no = [];
  ws.forEach((w) => (isMastered(w.k) ? yes : no).push(w));
  return yes.concat(no);
}
function pickWords(scope) {
  if (scope.type === 'words') return scope.words.slice();
  if (scope.type === 'due') {
    let list = dueWords();
    const n = scope.count != null ? scope.count : state.settings.count;
    if (n > 0 && list.length > n) list = list.slice(0, n);
    return list;
  }
  if (scope.type === 'weak-keys') {
    const n = scope.count != null ? scope.count : state.settings.count;
    return pickWeakKeyWords({ targetKeys: scope.targetKeys, count: n > 0 ? n : 20 });
  }
  let ws;
  if (scope.type === 'wrong') ws = wrongWords();
  else ws = chapterWords(model.chapters.get(scope.key));
  if (!ws.length) return [];
  let order = scope.order || state.settings.order;
  // 速度模式练的是手熟：默认的「跳过已掌握」在这里改成「已掌握优先」
  if (state.settings.pace === 'speed' && order === 'seq') order = 'mastered';
  let list;
  if (scope.type === 'wrong') list = ws.slice();
  else if (order === 'due') list = orderDueFirst(ws);
  else if (order === 'all') list = ws.slice();
  else if (order === 'random') list = shuffle(ws.slice());
  else if (order === 'weak') list = shuffle(ws.filter((w) => !isMastered(w.k)));
  else if (order === 'mastered') list = masteredFirst(ws);
  else list = ws.filter((w) => !isMastered(w.k));
  if (!list.length) {
    if (order === 'due') {
      list = ws.slice().sort((a, b) => (P(a.k).due || Infinity) - (P(b.k).due || Infinity));
      scope.note = '这一章暂无到期词且已全部掌握，本轮改为按复习时间重练';
    } else {
      list = order === 'random' || order === 'weak' ? shuffle(ws.slice()) : ws.slice();
      scope.note = '这一章已全部掌握，本轮改为全部重练';
    }
  }
  const n = scope.count != null ? scope.count : state.settings.count;
  if (n > 0 && list.length > n) list = list.slice(0, n);
  return list;
}

/* 跟打「先看后默」：学习节奏下单词先显示一段时间再遮住；0 = 关闭（一直显示） */
function blindMs() {
  if (state.settings.pace !== 'learn') return 0;
  const ms = Number(state.settings.copyBlindMs);
  return isFinite(ms) && ms > 0 ? ms : 0;
}
function clearBlind(s) {
  if (!s) return;
  clearTimeout(s.blindTimer);
  s.blindTimer = 0;
  s.blindUntil = 0;
  s.blindOn = false;
}
function isBlinded(s) {
  return s.mode === 'copy' && s.state === 'typing' && !!s.blindOn &&
    (s.typed.length > 0 || Date.now() >= s.blindUntil);
}
function newGroup() {
  return { n: 0, ok: 0, ms: 0, chars: 0, bestWpm: 0 };
}

function startSession(scope, opts) {
  const options = opts || {};
  if (session) { clearTimeout(session.timer); clearBlind(session); }
  delete scope.note;
  const words = pickWords(scope);
  if (!words.length) {
    const emptyMsg = scope.type === 'wrong'
      ? '错词本是空的'
      : scope.type === 'due'
        ? '当前没有到期的复习词'
        : scope.type === 'weak-keys'
          ? '词库中没有匹配目标键位的单词'
          : '这里没有可练的词';
    if (!options.silentAuto) toast(emptyMsg);
    if (options.silentAuto) { session = null; renderIdle(); }
    return false;
  }
  if (scope.type === 'chapter') { state.settings.bookId = scope.bookId; state.settings.chapterId = scope.chapterId; }
  session = {
    scope: scope,
    words: words,
    i: 0,
    mode: scope.mode || state.settings.mode,
    results: [],
    lesson: null,
    retests: [],
    retest: null,
    cur: null,
    typed: '',
    state: 'typing',
    hasTyped: false,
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
    blindUntil: 0,
    blindOn: false,
    blindTimer: 0,
    combo: 0,
    bestCombo: 0,
    bestWpm: 0,
    groupNo: 1,
    group: newGroup(),
    redoing: false,
    redoFrom: '',
    redoTyped: '',
    redoDone: false,
    srsPrev: null,
  };
  $('#idle').classList.add('hidden');
  $('#summary').classList.add('hidden');
  $('#stageBody').classList.remove('hidden');
  $('#keys').classList.remove('hidden');
  save();
  renderSetup();
  beginWord(!!options.silentAuto);
  clearInterval(clockId);
  clockId = setInterval(updateHeadValues, 500);
  if (!options.silentAuto) window.scrollTo(0, 0);
  if (ui.tab === 'practice') ghost.focus({ preventScroll: true });
  if (scope.note && !options.silentAuto) toast(scope.note);
  return true;
}

function startBlind(s) {
  clearBlind(s);
  const ms = s.mode === 'copy' ? blindMs() : 0;
  if (!ms) return;
  s.blindOn = true;
  s.blindUntil = Date.now() + ms;
  s.blindTimer = setTimeout(() => {
    if (session !== s || s.state !== 'typing') return;
    renderSlots();
    renderFeedback();
  }, ms + 30);
}

function beginWord(silentAudio) {
  const s = session;
  s.cur = s.retest ? s.words[s.retest.index] : s.words[s.i];
  s.lesson = needsLesson(s) ? {
    step: 1, exercise: null, recorded: false, elapsed: 0, letters: 0, silent: silentAudio,
  } : null;
  if (s.lesson || s.retest) s.hasTyped = false;
  s.typed = '';
  s.hinted = false;
  s.state = 'typing';
  s.wordStartAt = 0;
  s.lastKeyAt = 0;
  // 重打标记与 SRS 快照在每个词开始时清零
  s.redoing = false;
  s.redoFrom = '';
  s.redoTyped = '';
  s.redoDone = false;
  s.srsPrev = null;
  startBlind(s);
  ghost.value = '';
  if (!silentAudio && (s.lesson || autoPlayOnAppear(s.mode))) playAudio(s.cur);
  skinOnWordChange(s);
  renderStage();
  preloadUpcomingAudio();
}

function elapsedMs() {
  const s = session;
  const prior = s.lesson && !s.lesson.recorded ? s.lesson.elapsed : 0;
  return s.activeMs + prior + (s.state === 'typing' && s.wordStartAt ? Date.now() - s.wordStartAt : 0);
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
function markStart() {
  if (!session) return;
  if (!session.wordStartAt && countsTyping(session)) session.wordStartAt = Date.now();
  if (!session.hasTyped) {
    session.hasTyped = true;
    syncPracticeChrome();
  }
}

/* ---------- 渲染练习区 ---------- */
function syncPracticeChrome() {
  const shell = $('#practiceShell');
  const activelyTyping = !!session && session.state === 'typing' && !!session.hasTyped;
  if (shell) shell.classList.toggle('is-typing', activelyTyping);
  syncPracticeHeatDock();
}

function renderStage() {
  const s = session;
  if (!s) return;
  $('#stage').setAttribute('data-mode', s.mode);
  $('#stage').setAttribute('data-state', s.state);
  $('#stage').dataset.step = s.retest ? 'retest' : s.lesson ? String(s.lesson.step) : '';
  skinRenderStageChrome(s);
  renderHead();
  renderPrompt();
  renderSlots();
  renderFeedback();
  const rateKeys = s.retest || s.mode === 'copy' ? '' : '<span><kbd>1</kbd>–<kbd>4</kbd> 自评</span>';
  const textKeys = '<span><kbd>空格</kbd> 重播</span><span><kbd>R</kbd> 重打</span>';
  const skinKeys = '<span><kbd>Alt</kbd>+<kbd>H</kbd> 热力</span><span><kbd>Alt</kbd>+<kbd>T</kbd> 换肤</span>';
  $('#keys').innerHTML = isWarmup(s)
    ? (isStudyPreview(s) ? '<span><kbd>Enter</kbd> 开始跟打</span><span><kbd>空格</kbd> 重播</span>' :
      '<span><kbd>Tab</kbd> 补一个字母</span><span><kbd>Esc</kbd> 重新看词</span>') +
      '<span><kbd>→</kbd> 直接默写</span><span><kbd>Alt</kbd>+<kbd>S</kbd> 发音</span>' + skinKeys
    : isChoice(s) ? '<span><kbd>1</kbd>–<kbd>3</kbd> 选择释义</span><span><kbd>Esc</kbd> 看答案</span>' + skinKeys
    : s.state === 'rewrite'
    ? '<span><kbd>Tab</kbd> 填字母</span><span>照着答案打对才能继续</span>' +
      '<span><kbd>Alt</kbd>+<kbd>S</kbd> 发音</span>' + rateKeys + skinKeys
    : '<span><kbd>Tab</kbd> 提示</span><span><kbd>Enter</kbd> 提交/继续</span>' +
      '<span><kbd>Esc</kbd> 看答案</span><span><kbd>Alt</kbd>+<kbd>S</kbd> 发音</span>' +
      (canBindTextKeys(s) ? textKeys + rateKeys : '') + skinKeys;
  syncPracticeChrome();
}

function renderHead() {
  const s = session;
  const study = s.state !== 'done' && s.state !== 'group' ? studyHeadHtml(s) : '';
  $('#stageHead').innerHTML =
    '<div class="stat"><b id="hProg">0 / 0</b><span>进度</span></div>' +
    (study || ('<div class="stat"><b id="hAcc">100%</b><span>准确率</span></div>' +
    '<div class="stat"><b id="hWpm">0</b><span>WPM</span></div>' +
    '<div class="stat"><b id="hTime">0:00</b><span>用时</span></div>' +
    '<div class="stat"><b id="hCombo">0</b><span>连击</span></div>')) +
    (s.retests.length && s.state !== 'done' ? '<span class="study-pending">待复测 ' + s.retests.length + '</span>' : '') +
    '<div class="stage-actions"><button type="button" class="btn sm" id="btnAgain">重新开始</button>' +
    '<button type="button" class="btn sm" id="btnQuit">结束本轮</button></div>';
  updateHeadValues();
}
function updateHeadValues() {
  const s = session;
  if (!s) return;
  const total = s.keysOk + s.keysBad;
  const acc = total ? Math.round((s.keysOk / total) * 100) : 100;
  const ms = elapsedMs();
  const prior = s.lesson && !s.lesson.recorded ? s.lesson.letters : 0;
  const chars = s.chars + prior + (s.state === 'typing' && s.wordStartAt ? s.typed.length : 0);
  const wpm = ms > 1500 ? Math.round((chars / 5) / (ms / 60000)) : 0;
  if (wpm > s.bestWpm) s.bestWpm = wpm;
  const position = s.state === 'done' ? s.results.length : Math.min(s.i + 1, s.words.length);
  const progTxt = position + ' / ' + s.words.length;
  setText('#hProg', progTxt);
  setText('#hAcc', acc + '%');
  setText('#hWpm', String(wpm));
  setText('#hTime', fmtTime(ms));
  setText('#hCombo', String(s.combo));
  setText('#cProg', progTxt);
  setText('#cAcc', acc + '%');
  setText('#cWpm', String(wpm));
  skinUpdateTelemetry({
    i: s.i,
    total: s.words.length,
    doneCount: s.results.length,
    acc: acc,
    wpm: wpm,
    ms: ms,
    state: s.state,
    hasTyped: s.hasTyped,
  });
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

function promptMetaHtml(s) {
  const w = s.cur;
  if (!w) return '';
  const revealed = s.state !== 'typing' || (s.lesson && s.lesson.step <= 2);
  const isCopy = s.mode === 'copy';
  const copyBlindActive = isCopy && s.state === 'typing' && !!s.blindOn;
  const hasIpa = !!state.settings.showIpa && !!w.ipa;
  const hasEtym = !!state.settings.showEtym && !!w.etym;
  if (!hasIpa && !hasEtym) return '';
  const showIpa = hasIpa && (isCopy || revealed);
  const showEtym = hasEtym && (isCopy ? !copyBlindActive : revealed);
  if (!showIpa && !showEtym) {
    return s.mode === 'listen'
      ? ''
      : '<div class="prompt-meta is-placeholder" aria-hidden="true">&nbsp;</div>';
  }
  return '<div class="prompt-meta">' +
    (showIpa ? '<span class="prompt-ipa">' + esc(w.ipa) + '</span>' : '') +
    (showEtym ? '<span class="prompt-etym"><i>词根</i>' + esc(w.etym) + '</span>' : '') +
    '</div>';
}

function renderPrompt() {
  const s = session;
  const w = s.cur;
  const revealed = s.state !== 'typing';
  const speakerSm = '<button type="button" class="speaker sm" id="btnSpeak" title="播放发音（不算提示）">🔊</button>';
  const meta = promptMetaHtml(s);
  let html = '';
  if (s.lesson && !revealed && !s.redoing) {
    html = studyPrompt(s, speakerSm, meta);
  } else if (s.retest && !revealed && s.mode === 'dictation') {
    html = speakerSm + meaningHtml(w, true);
  } else if (s.mode === 'copy') {
    html = speakerSm + meaningHtml(w, false) + meta + exampleHtml(w);
  } else if (s.mode === 'dictation') {
    html = speakerSm + meaningHtml(w, true) + meta + (revealed ? exampleHtml(w) : (w.example ? '<div class="example">' + blankExample(w) + '</div>' : ''));
  } else {
    html = '<button type="button" class="speaker" id="btnSpeak" title="重播发音">🔊</button>';
    html += '<div class="prompt-reveal">' +
      (revealed
        ? meaningHtml(w, false) + meta + exampleHtml(w)
        : '<div class="listen-tip">听发音拼写 · Alt+S 或 Ctrl+空格 重播</div>') +
      '</div>';
  }
  $('#prompt').innerHTML = html;
}

function renderSlots() {
  const s = session;
  const mode = s.mode;
  const target = bestVariant(s.typed);
  // 遮住时只画已经敲出来的字母，不泄露词长
  const n = isBlinded(s) ? s.typed.length : Math.max(target.length, s.typed.length);
  const guidedCopy = !!s.lesson && s.lesson.step <= 2;
  const showWord = guidedCopy || isChoice(s);
  const showLen = mode === 'copy' || showWord || state.settings.showLen;
  const items = [];
  for (let i = 0; i < n; i++) {
    const t = target[i];
    const c = s.typed[i];
    let cls, ch;
    if (s.state === 'wait') {
      if (t == null) continue;
      cls = 'answer'; ch = t;
    } else if (s.state === 'rewrite') {
      if (t == null) continue;
      if (c == null) { cls = 'answer'; ch = t; }
      else if (c.toLowerCase() === t.toLowerCase()) { cls = 'ok'; ch = t; }
      else { cls = 'bad'; ch = c; }
    } else if (c == null && showWord) {
      cls = 'given'; ch = t;
    } else if (c == null) {
      cls = 'todo';
      // 不显示长度时未填的格子一律留空：不下划线、不占宽度，空格也不画
      ch = mode === 'copy' ? t : (showLen ? (t === ' ' ? ' ' : '_') : '');
    } else if (t != null && c.toLowerCase() === t.toLowerCase()) {
      cls = 'ok'; ch = mode === 'copy' ? t : c;
    } else {
      cls = 'bad'; ch = mode === 'copy' ? (t == null ? c : t) : c;
    }
    items.push({ idx: i, cls: cls, ch: ch, isSp: ch === ' ' });
  }
  const el = $('#slots');
  el.setAttribute('data-len-hint', showLen ? '1' : '0');
  const effLen = Math.max(items.length, target.length);
  el.style.setProperty('--word-len', String(effLen));
  const tier = effLen >= 19 ? 'xlong' : effLen >= 14 ? 'long' : effLen >= 10 ? 'med' : 'normal';
  el.setAttribute('data-len-tier', tier);
  el.setAttribute('data-has-space', target.indexOf(' ') >= 0 ? '1' : '0');

  const customHtml = skinRenderSlotsHtml(items, s);
  if (customHtml != null) {
    el.innerHTML = customHtml;
    return;
  }

  let html = '';
  const activeInput = (s.state === 'typing' || s.state === 'rewrite') && !isStudyPreview(s) && !isChoice(s);
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    html += '<span class="ch ' + it.cls + (it.isSp ? ' sp' : '') + '">' + (it.isSp ? '&nbsp;' : esc(it.ch)) + '</span>';
    if (activeInput && it.idx === s.typed.length - 1) html += '<span class="caret"></span>';
  }
  if (activeInput && s.typed.length === 0) html = '<span class="caret"></span>' + html;
  el.innerHTML = html;
}

function renderFeedback() {
  const s = session;
  const el = $('#feedback');
  const isHint = s.lastResult === 'hint';
  const missText = s.retest ? '复测未通过，保留在错词本'
    : s.lesson && s.lesson.step === 5 && s.lastResult === 'wrong' ? '应用答错了，已加入错词本'
    : s.lastResult === 'skip'
    ? '不会，已加入错词本'
    : isHint
      ? '用了提示，记为待复习'
      : '拼错了，已加入错词本';
  if (s.state === 'wait') {
    el.className = isHint ? 'feedback warn' : 'feedback bad';
    el.innerHTML = missText + '<span class="ans">' + esc(s.cur.v.join(' / ')) + '</span>' +
      (s.redoDone ? '已重打一遍，按 Enter 继续' : '按 Enter 继续');
  } else if (s.state === 'rewrite') {
    el.className = isHint ? 'feedback warn' : 'feedback bad';
    const follow = s.lesson && s.lesson.step === 4 ? '重写后进入应用' : '照着再打一遍';
    const later = !s.retest && s.retests.length && s.retests[s.retests.length - 1].index === s.i;
    el.innerHTML = missText + '<span class="ans">' + esc(s.cur.v.join(' / ')) + '</span>' +
      follow + (later ? ' · 本轮稍后复测' : '');
  } else if (s.state === 'reveal') {
    el.className = 'feedback ok';
    const last = s.results && s.results[s.results.length - 1];
    const message = s.retest ? '复测通过 · 保留首次记录' :
      s.lesson && last && last.result !== 'ok' ? '应用正确 · 保留默写记录' : '正确';
    el.textContent = (s.redoDone ? '重打完成' : message) + (state.settings.pace === 'learn' || s.retest ? ' · 按 Enter 继续' : '');
  } else if (s.redoing) {
    el.className = 'feedback';
    el.textContent = '不看答案，再打一遍 · Esc 回到刚才';
  } else if (s.lesson || s.retest) {
    el.className = 'feedback study-tip';
    el.innerHTML = studyTip(s);
  } else if (s.mode === 'copy' && s.blindOn && s.typed === '') {
    el.className = 'feedback';
    el.textContent = Date.now() < s.blindUntil ? '先记住它，马上就会消失' : '凭记忆敲，敲错会重新显示';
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
    (st && st.total ? '<button type="button" class="btn primary" id="btnStartBig">开始练习</button>' : '');
  skinRenderStageChrome(null);
  syncPracticeChrome();
}

function renderGroup() {
  const s = session;
  const g = s.group;
  const acc = g.n ? Math.round((g.ok / g.n) * 100) : 0;
  $('#stageBody').classList.add('hidden');
  $('#keys').classList.add('hidden');
  $('#summary').classList.remove('hidden');
  $('#summary').innerHTML =
    '<h2>第 ' + s.groupNo + ' 组完成</h2><div class="grid">' +
    '<div class="cell"><b>' + g.n + '</b><span>本组词数</span></div>' +
    '<div class="cell"><b>' + acc + '%</b><span>一次答对</span></div>' +
    '<div class="cell"><b>' + g.bestWpm + '</b><span>最高 WPM</span></div>' +
    '<div class="cell"><b>' + fmtTime(g.ms) + '</b><span>用时</span></div></div>' +
    '<div class="acts"><button type="button" class="btn primary" id="btnGroupGo">继续（Enter）</button>' +
    '<button type="button" class="btn" id="btnGroupQuit">结束本轮</button></div>';
  skinRenderStageChrome(s);
  syncPracticeChrome();
}

function wordsForAnotherTry(s) {
  return s.results.filter((r) => r.result !== 'ok' && r.retest !== 'ok')
    .map((r) => model.words.get(r.k)).filter(Boolean);
}
function summaryWordList(label, words) {
  if (!words.length) return '';
  return '<div class="wrong-list">' + label + ' · ' + words.slice(0, 12).map((w) => esc(w.w)).join('、') +
    (words.length > 12 ? ' 等 ' + words.length + ' 词' : '') + '</div>';
}
function renderSummary() {
  const s = session;
  const total = s.results.length;
  const ok = s.results.filter((r) => r.result === 'ok').length;
  const acc = total ? Math.round((ok / total) * 100) : 0;
  const wpm = s.activeMs > 1500 ? Math.round((s.chars / 5) / (s.activeMs / 60000)) : 0;
  const badWords = wordsForAnotherTry(s);
  let html = '<h2>本轮完成</h2><div class="grid">' +
    '<div class="cell"><b>' + total + '</b><span>练习词数</span></div>' +
    '<div class="cell"><b>' + acc + '%</b><span>一次答对</span></div>' +
    '<div class="cell"><b>' + wpm + '</b><span>WPM</span></div>' +
    '<div class="cell"><b>' + fmtTime(s.activeMs) + '</b><span>用时</span></div></div>';
  if (s.bestCombo > 1 || s.bestWpm > 0) {
    html += '<div class="wrong-list">最高连击 ' + s.bestCombo + ' · 最高 WPM ' + s.bestWpm + '</div>';
  }
  if (s.newlyMastered) html += '<div class="wrong-list">新增掌握 ' + s.newlyMastered + ' 词</div>';
  const retests = s.results.filter((r) => r.retest);
  if (retests.length) {
    const passed = retests.filter((r) => r.retest === 'ok');
    const left = retests.filter((r) => r.retest === 'pending').length;
    html += '<div class="wrong-list study-report">错词复测 · 独立答对 ' + passed.length +
      ' 词 · 仍需练习 ' + (retests.length - passed.length - left) + ' 词' +
      (left ? ' · 未复测 ' + left + ' 词' : '') + '</div>';
    html += summaryWordList('复测通过，按原计划复习', passed.map((r) => model.words.get(r.k)).filter(Boolean));
  }
  html += summaryWordList('待巩固', badWords);
  const topBad = Object.keys(s.keyBad || {})
    .sort((a, b) => s.keyBad[b] - s.keyBad[a] || (s.keyN[b] || 0) - (s.keyN[a] || 0))
    .slice(0, 3);
  const topBadAlpha = Object.keys(s.keyBad || {})
    .filter((k) => /^[a-z]$/.test(k) && s.keyBad[k] > 0)
    .sort((a, b) => s.keyBad[b] - s.keyBad[a] || (s.keyN[b] || 0) - (s.keyN[a] || 0))
    .slice(0, 5);
  if (topBad.length) {
    html += '<div class="wrong-list">本轮错键：' +
      topBad.map((k) => (k === 'space' ? '空格' : k) + ' ' + s.keyBad[k] + ' 次').join('、') + '</div>';
  }
  html += '<div class="acts">' +
    (badWords.length ? '<button type="button" class="btn primary" id="btnSumWrong">练这 ' + badWords.length + ' 个错词</button>' : '') +
    (topBadAlpha.length ? '<button type="button" class="btn" id="btnSumWeakKeys" data-keys="' + esc(topBadAlpha.join(',')) + '">🎯 针对本轮错键特训</button>' : '') +
    '<button type="button" class="btn' + (badWords.length ? '' : ' primary') + '" id="btnSumAgain">再来一轮</button>' +
    '<button type="button" class="btn" id="btnSumIdle">换个设置</button></div>';
  $('#stageBody').classList.add('hidden');
  $('#keys').classList.add('hidden');
  $('#summary').classList.remove('hidden');
  $('#summary').innerHTML = html;
  skinRenderStageChrome(s);
  syncPracticeChrome();
}

/* ---------- 判分与推进 ---------- */
function finishWord(result) {
  const s = session;
  const w = s.cur;
  clearBlind(s);
  const final = result === 'ok' && s.hinted && !isWarmup(s) ? 'hint' : result;
  if (s.retest) { showExtraResult(s, final); return; }
  if (handleStudyAnswer(s, final)) return;
  const now = Date.now();
  const spent = (s.wordStartAt ? now - s.wordStartAt : 0) + (s.lesson ? s.lesson.elapsed : 0);
  s.activeMs += spent;
  s.wordStartAt = 0;
  // 口径：用了提示即使拼对也只记「待复习」，并且和答错一样要照着答案重写一遍
  const day = state.daily[todayStr()] || (state.daily[todayStr()] = { n: 0, ok: 0, ms: 0 });
  day.n++;
  if (s.mode !== 'copy') {
    s.srsPrev = { k: w.k, snap: srsSnapshot(state.progress[w.k]), at: now };
    const rec = Object.assign({}, P(w.k));
    if (final === 'ok') {
      rec.c++; rec.s++;
      day.ok++;
      if (rec.s === MASTER_STREAK) s.newlyMastered++;
    } else {
      rec.w++; rec.s = 0;
    }
    srsApplyToRecord(rec, s.srsPrev.snap, final === 'ok' ? 3 : 1, now);
    rec.t = now;
    state.progress[w.k] = rec;
  }
  const entry = { k: w.k, result: final, ms: spent };
  s.results.push(entry);
  scheduleRetest(s, entry);
  const written = s.lesson ? s.lesson.letters + (s.lesson.exercise && s.lesson.exercise.cloze ? s.typed.length : 0) : w.w.length;
  if (final === 'ok') s.chars += written;
  s.lastResult = final;
  // 连击：只有不靠提示一次答对才算
  if (final === 'ok') { s.combo++; if (s.combo > s.bestCombo) s.bestCombo = s.combo; }
  else s.combo = 0;
  // 按组统计，用来做速度模式的每组小结
  const g = s.group;
  g.n++;
  if (final === 'ok') { g.ok++; g.chars += written; }
  g.ms += spent;
  const gwpm = g.ms > 1500 ? Math.round((g.chars / 5) / (g.ms / 60000)) : 0;
  if (gwpm > g.bestWpm) g.bestWpm = gwpm;
  clearTimeout(s.timer);
  if (final === 'ok') {
    s.state = 'reveal';
    if (state.settings.pace === 'speed') {
      // 速度模式：答对不停顿，直接进下一词；每满一组停下来给个小结
      save();
      renderBadge();
      if (s.mode === 'dictation') playAudio(w);
      advance();
      return;
    }
  } else if (s.mode === 'copy') {
    s.state = 'wait'; // 跟打不记记忆，答错不强制重写
  } else {
    // 答错 / 不会 / 用了提示：显示答案，要求照着打对一遍才进下一词
    s.state = 'rewrite';
    s.typed = '';
    ghost.value = '';
  }
  save();
  renderStage();
  if (s.mode === 'dictation') playAudio(w);
  renderBadge();
}
/* 纠正重写完成：打对了才进下一词。这次错误照旧记在错词本里，不抵消，
 * 只在进度里留一个「当场纠正」计数，方便以后统计错误有没有被当场纠正。 */
function completeRewrite() {
  const s = session;
  if (!s || s.state !== 'rewrite') return;
  const w = s.cur;
  const last = s.results[s.results.length - 1];
  if (!s.retest && last && last.k === w.k && !last.corrected) {
    const rec = state.progress[w.k];
    if (rec) rec.corrected = (rec.corrected || 0) + 1;
    last.corrected = true;
    save();
  }
  if (s.lesson && s.lesson.step === 4) { enterStudyStep(5); return; }
  advance();
}
function shakeSlots() {
  const el = $('#slots');
  el.classList.remove('shake');
  void el.offsetWidth;
  el.classList.add('shake');
}

/* ---------- 停顿窗口：答完或答错后停下来等你的那段时间 ---------- */
function inPause(s) {
  return !!s && (s.state === 'wait' || s.state === 'reveal' || s.state === 'rewrite');
}
function canBindTextKeys(s) {
  return !!s && (s.state === 'wait' || s.state === 'reveal');
}
function redoWord() {
  const s = session;
  if (!canBindTextKeys(s)) return;
  clearTimeout(s.timer);
  s.redoing = true;
  s.redoFrom = s.state;
  s.redoTyped = s.typed;
  s.redoDone = false;
  s.state = 'typing';
  s.typed = '';
  s.wordStartAt = 0;
  s.lastKeyAt = 0;
  startBlind(s);
  ghost.value = '';
  renderStage();
  ghost.focus({ preventScroll: true });
  toast('不看答案，再打一遍');
}
function finishRedo() {
  const s = session;
  if (!s || !s.redoing) return;
  s.redoing = false;
  s.redoDone = true;
  s.wordStartAt = 0;
  s.lastKeyAt = 0;
  clearBlind(s);
  if (state.settings.pace === 'speed') {
    save();
    advance();
    return;
  }
  s.state = s.redoFrom || 'reveal';
  ghost.value = s.typed;
  renderStage();
}
function cancelRedo() {
  const s = session;
  if (!s || !s.redoing) return;
  s.redoing = false;
  s.lastKeyAt = 0;
  clearBlind(s);
  s.state = s.redoFrom || 'reveal';
  s.typed = s.redoTyped;
  ghost.value = s.typed;
  renderStage();
  toast('已回到刚才');
}
function rateWord(q) {
  const s = session;
  if (!inPause(s)) return;
  if (s.retest) { toast('本轮复测保留首次评分'); return; }
  if (s.mode === 'copy') { toast('跟打不记记忆，不用自评'); return; }
  const item = SELF_RATINGS.find((x) => x.q === q);
  if (!item) return;
  const w = s.cur;
  const now = Date.now();
  const rec = state.progress[w.k] || (state.progress[w.k] = Object.assign({}, ZERO));
  if (!s.srsPrev || s.srsPrev.k !== w.k) {
    s.srsPrev = { k: w.k, snap: srsSnapshot(rec), at: now };
  }
  const next = srsApplyToRecord(rec, s.srsPrev.snap, q, now);
  rec.q = q;
  rec.qt = now;
  save();
  if (typeof renderDueBtn === 'function') renderDueBtn();
  toast('自评：' + item.name + ' · ' + srsFormatNext(next));
}
function continueGroup() {
  const s = session;
  if (!s || s.state !== 'group') return;
  s.group = newGroup();
  s.groupNo++;
  $('#summary').classList.add('hidden');
  $('#stageBody').classList.remove('hidden');
  $('#keys').classList.remove('hidden');
  nextWord();
  ghost.focus({ preventScroll: true });
}
function advance() {
  const s = session;
  if (!s) return;
  if (state.settings.pace === 'speed' && s.group.n >= GROUP_SIZE && s.i + 1 < s.words.length) {
    s.state = 'group';
    renderHead();
    renderGroup();
    return;
  }
  nextWord();
}
function nextWord() {
  const s = session;
  clearTimeout(s.timer);
  clearBlind(s);
  if (beginDueRetest(s)) return;
  if (s.i + 1 >= s.words.length) { endSession(); return; }
  s.i++;
  beginWord(false);
}
function endSession() {
  const s = session;
  if (!s || s.state === 'done') return;
  clearTimeout(s.timer);
  clearBlind(s);
  clearInterval(clockId);
  const day = state.daily[todayStr()] || (state.daily[todayStr()] = { n: 0, ok: 0, ms: 0 });
  day.ms += s.activeMs;
  s.state = 'done';
  $('#stage').dataset.state = 'done';
  $('#stage').dataset.step = '';
  save();
  renderHead();
  renderSummary();
  renderBadge();
}
function quitSession() {
  clearInterval(clockId);
  clearBlind(session);
  session = null;
  renderIdle();
}
function submit() {
  const s = session;
  if (!s) return;
  if (s.state === 'group') { continueGroup(); return; }
  if (isStudyPreview(s)) { enterStudyStep(2); return; }
  if (isChoice(s)) { toast('按数字键或点击选项'); return; }
  if (s.redoing) {
    if (matches(s.typed)) finishRedo();
    else { shakeSlots(); toast('还没打对：接着打，或按 Esc 回到刚才'); }
    return;
  }
  if (s.state === 'rewrite') {
    if (matches(s.typed)) completeRewrite();
    else { shakeSlots(); toast('照着答案打完整，才能进下一词'); }
    return;
  }
  if (s.state === 'wait' || s.state === 'reveal') { advance(); return; }
  if (s.state !== 'typing') return;
  if ((s.lesson || s.retest) && !s.typed) { toast('开始拼写，或按 Esc 查看答案'); return; }
  if (!s.typed) { finishWord('skip'); return; }
  finishWord(matches(s.typed) ? 'ok' : 'wrong');
}
function giveUp() {
  const s = session;
  if (!s) return;
  if (s.redoing) { cancelRedo(); return; }
  if (isWarmup(s)) {
    if (!isStudyPreview(s)) enterStudyStep(1);
    return;
  }
  if (s.state === 'typing') finishWord('skip');
  else if (s.state === 'wait' || s.state === 'reveal') advance();
  else if (s.state === 'rewrite') { shakeSlots(); toast('照着答案打一遍才能继续'); }
}
function hint() {
  const s = session;
  if (!s || (s.state !== 'typing' && s.state !== 'rewrite')) return;
  if (isStudyPreview(s) || isChoice(s)) return;
  const t = s.typed;
  const target = bestVariant(t);
  let i = 0;
  while (i < t.length && i < target.length && t[i].toLowerCase() === target[i].toLowerCase()) i++;
  s.typed = target.slice(0, Math.min(i + 1, target.length));
  ghost.value = s.typed;
  if (s.redoing) {
    renderSlots();
    if (matches(s.typed)) finishRedo();
    return;
  }
  if (s.state === 'rewrite') {
    renderSlots();
    if (matches(s.typed)) completeRewrite();
    return;
  }
  if (!isWarmup(s)) { s.hinted = true; s.hints++; }
  s.lastKeyAt = 0;
  markStart();
  skinOnKeystroke(normKey(s.typed[s.typed.length - 1] || ''), true, false);
  renderSlots();
  updateHeadValues();
  if (matches(s.typed)) finishWord('ok');
}

/* ---------- 输入 ---------- */
let composing = false;
let shortcutGuard = null;
function suppressShortcutKey(key) {
  if (!key || key.length !== 1) return;
  shortcutGuard = { key: key.toLowerCase(), until: Date.now() + 250 };
}
function clearShortcutGuard(key) {
  if (!shortcutGuard) return;
  if (!key || String(key).toLowerCase() === shortcutGuard.key) shortcutGuard = null;
}
ghost.addEventListener('beforeinput', (e) => {
  if (!shortcutGuard) return;
  if (Date.now() > shortcutGuard.until) { shortcutGuard = null; return; }
  if (e.data && e.data.toLowerCase() === shortcutGuard.key) {
    e.preventDefault();
  }
});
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
  if (s.state !== 'typing' && s.state !== 'rewrite') { ghost.value = s.typed; return; }
  if (isChoice(s)) { ghost.value = ''; return; }
  let v = ghost.value.replace(/[\u00A0\u2000-\u200B\u202F\u205F\u3000]/g, ' ').replace(/\s+/g, ' ');
  if (shortcutGuard) {
    if (Date.now() > shortcutGuard.until) {
      shortcutGuard = null;
    } else if (v.length === s.typed.length + 1 && v.slice(0, s.typed.length) === s.typed &&
               v.slice(-1).toLowerCase() === shortcutGuard.key) {
      ghost.value = s.typed;
      shortcutGuard = null;
      return;
    }
  }
  // 先过滤快捷键补发的字符，避免重播空格把认识词卡切到跟打。
  if (isStudyPreview(s) && v) enterStudyStep(2);
  const maxLen = Math.max.apply(null, s.cur.v.map((x) => x.length)) + 2;
  if (v.length > maxLen) v = v.slice(0, maxLen);
  if (v !== ghost.value) ghost.value = v;
  if (s.state === 'rewrite') {
    // 纠正重写：不记击键统计，也不影响本词已经落库的判分
    s.typed = v;
    renderSlots();
    if (matches(v)) completeRewrite();
    return;
  }
  if (s.redoing) {
    // 重打：不记击键统计，也不判分；跟打模式下敲错照样把单词显示出来
    const before = s.typed;
    s.typed = v;
    if (v.length > before.length) {
      const target = bestVariant(before);
      let bad = false;
      for (let j = before.length; j < v.length; j++) {
        const t = target[j];
        if (t == null || v[j].toLowerCase() !== t.toLowerCase()) bad = true;
      }
      if (bad) { const wasBlind = s.blindOn; s.blindOn = false; shakeSlots(); if (wasBlind) renderPrompt(); }
    }
    renderSlots();
    renderFeedback();
    if (matches(v)) finishRedo();
    return;
  }
  const prev = s.typed;
  const now = Date.now();
  if (v.length > prev.length) {
    const singleAppend = v.length === prev.length + 1 && v.slice(0, prev.length) === prev;
    const target = bestVariant(prev);
    let bad = false;
    let lastCk = '';
    for (let j = prev.length; j < v.length; j++) {
      const t = target[j];
      const hit = t != null && v[j].toLowerCase() === t.toLowerCase();
      if (!hit) bad = true;
      if (countsTyping(s)) {
        if (hit) s.keysOk++;
        else s.keysBad++;
      }
      const ck = normKey(v[j]);
      if (ck) lastCk = ck;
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
    skinOnKeystroke(lastCk, !bad, false);
    if (bad) {
      const wasBlind = s.blindOn;
      s.blindOn = false; // 敲错就把单词重新显示出来（跟打不记记忆，不算提示）
      shakeSlots();
      if (wasBlind) renderPrompt();
    }
  } else {
    if (s.mode === 'copy') s.lastKeyAt = 0;
    if (v.length < prev.length) skinOnKeystroke('', true, true);
  }
  s.typed = v;
  renderSlots();
  renderFeedback();
  updateHeadValues();
  if (matches(v)) finishWord('ok');
});
ghost.addEventListener('focus', () => $('#focusTip').classList.add('hidden'));
ghost.addEventListener('blur', () => {
  if (session) session.lastKeyAt = 0;
  if (session && session.state !== 'done' && session.state !== 'group' && !modalOpen() && !ui.drawerOpen) $('#focusTip').classList.remove('hidden');
});
