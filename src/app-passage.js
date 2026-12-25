/* ============================================================
 * wordclack · 独立模块：整句 / 段落跟打与逐句听写 (app-passage.js)
 *
 * 对外契约：
 *   - renderPassageView(containerEl)  在指定容器渲染完整「段落练习」视图
 *   - startPassage(text, opts)        直接传入文本（或句子数组）与选项启动练习
 *   - window.WC_PASSAGE               模块命名空间（含 cleanup / getState）
 *
 * 隔离约束：
 *   - 配色与字体完全继承 CSS 变量（--bg/--panel/--text/--muted/--brand/--ok/--bad/--line/--mono）
 *   - 独立 localStorage 键：wordclack-passage-v1
 *   - 绝不写入 state.progress 与错词本
 *   - 段落跟打模式的击键调用全局 recordKey（记入 state.keys，含空格键）并同步触发热力波纹
 * ============================================================ */

const PSG_LS_KEY = 'wordclack-passage-v1';
const PSG_STYLE_ID = 'wc-passage-style';
const PSG_SAMPLE_TEXT =
  'Language grows alive when words move from isolated cards into real sentences. ' +
  'Steady rhythm matters more than raw speed, because relaxed fingers find the right keys naturally. ' +
  'Even the space bar carries a beat that connects one thought to the next.';

const PSG_ABBREV_RE = /(?:^|[\s"'(\[])(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|vs|etc|e\.g|i\.e|Fig|No|Vol|Dept|Inc|Ltd|Co|Jan|Feb|Mar|Apr|Aug|Sep|Sept|Oct|Nov|Dec|U\.S|U\.K|a\.m|p\.m)\.$/i;
const PSG_CJK_RE = /[\u3000-\u303F\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF]/;

function psgEsc(s) {
  if (typeof esc === 'function') return esc(s);
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

function psgToast(msg) {
  if (typeof toast === 'function') { toast(msg); return; }
  const el = document.getElementById('toast');
  if (el) { el.textContent = msg; el.classList.add('show'); }
}

function psgFmtTime(ms) {
  if (typeof fmtTime === 'function') return fmtTime(ms);
  const s = Math.max(0, Math.round(ms / 1000));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}

function psgNormKey(ch) {
  if (typeof normKey === 'function') return normKey(ch);
  if (ch == null) return '';
  const c = String(ch).toLowerCase();
  if (c >= 'a' && c <= 'z') return c;
  if (c === ' ') return 'space';
  return '';
}

/* ---------- 独立持久化 ---------- */
function psgLoadPrefs() {
  const def = {
    lastCustomText: '',
    mode: 'typing',       // 'typing' | 'dictation'
    viewWindow: 'window3', // 'window3' | 'full'
    source: 'custom',     // 'custom' | 'chapter'
    count: 5,             // 5 | 10 | 15
    order: 'seq',         // 'seq' | 'random'
    showHints: true,
    rate: 1.0,
    chapterKey: '',
  };
  try {
    const raw = JSON.parse(localStorage.getItem(PSG_LS_KEY) || 'null');
    if (raw && typeof raw === 'object') return Object.assign(def, raw);
  } catch (e) { /* 忽略 */ }
  return def;
}

function psgSavePrefs(prefs) {
  try {
    localStorage.setItem(PSG_LS_KEY, JSON.stringify(prefs));
  } catch (e) { /* 忽略 */ }
}

/* ---------- 文本规范化与智能切句 ---------- */
function psgNormalizeRaw(raw) {
  let s = String(raw == null ? '' : raw);
  s = s.replace(/[\uFEFF\u200B-\u200D\u00AD]/g, '');
  s = s.replace(/\r\n?/g, '\n');
  // 全角字母数字与常见全角标点转 ASCII
  s = s.replace(/[\uFF01-\uFF5E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0));
  // 弯引号 / 撇号 / 破折号 / 省略号 / 中文标点规范化
  s = s.replace(/[\u2018\u2019\u201A\u201B\u2032]/g, "'");
  s = s.replace(/[\u201C\u201D\u201E\u201F\u2033]/g, '"');
  s = s.replace(/\u2026/g, '...');
  s = s.replace(/\s*[\u2014\u2015]\s*/g, ' - ');
  s = s.replace(/[\u2013\u2212]/g, '-');
  s = s.replace(/\u3002/g, '. ');
  s = s.replace(/\uFF0C|\u3001/g, ', ');
  s = s.replace(/\uFF1F/g, '? ');
  s = s.replace(/\uFF01/g, '! ');
  s = s.replace(/\uFF1B/g, '; ');
  s = s.replace(/\uFF1A/g, ': ');
  s = s.replace(/\u300C|\u300D|\u300E|\u300F/g, '"');
  // 非断行空格/制表符等统一为空格
  s = s.replace(/[\u00A0\u2000-\u200A\u202F\u205F\u3000\t]+/g, ' ');
  return s;
}

function psgCleanInlineLine(s) {
  return s
    .replace(/\n+/g, ' ')
    .replace(/ {2,}/g, ' ')
    .replace(/ +([.,!?;:])/g, '$1')
    .replace(/([([{]) +/g, '$1')
    .replace(/ +([)\]}])/g, '$1')
    .trim();
}

function psgSplitParagraph(para) {
  const clean = psgCleanInlineLine(para);
  if (!clean) return [];
  const out = [];
  let start = 0;
  let i = 0;
  const n = clean.length;
  while (i < n) {
    const ch = clean[i];
    if (ch === '.' || ch === '!' || ch === '?') {
      let end = i;
      while (end + 1 < n && (clean[end + 1] === '.' || clean[end + 1] === '!' || clean[end + 1] === '?')) {
        end++;
      }
      const punctRun = clean.slice(i, end + 1);
      // 跳过紧随其后的闭合引号/括号
      let closeEnd = end;
      while (closeEnd + 1 < n && (clean[closeEnd + 1] === '"' || clean[closeEnd + 1] === "'" || clean[closeEnd + 1] === ')' || clean[closeEnd + 1] === ']')) {
        closeEnd++;
      }
      const atEnd = closeEnd + 1 >= n;
      const nextCh = atEnd ? '' : clean[closeEnd + 1];
      const nextAfterSpace = (!atEnd && nextCh === ' ' && closeEnd + 2 < n) ? clean[closeEnd + 2] : '';

      let shouldSplit = atEnd || nextCh === ' ';
      if (shouldSplit && punctRun === '.') {
        // 小数点（如 3.14）或无空格域名/缩写不切句
        if (i > 0 && /\d/.test(clean[i - 1]) && !atEnd && /\d/.test(nextCh)) {
          shouldSplit = false;
        }
        // 常见英文缩写（Dr. / Mr. / U.S. / e.g. 等）不切句
        const prefix = clean.slice(start, end + 1);
        if (PSG_ABBREV_RE.test(prefix)) {
          shouldSplit = false;
        }
      }
      // 句中省略号后接小写字母不切句
      if (shouldSplit && punctRun.length >= 2 && punctRun[0] === '.' && nextAfterSpace && nextAfterSpace >= 'a' && nextAfterSpace <= 'z') {
        shouldSplit = false;
      }

      if (shouldSplit) {
        const piece = clean.slice(start, closeEnd + 1).trim();
        if (piece) out.push(piece);
        i = closeEnd + 1;
        while (i < n && clean[i] === ' ') i++;
        start = i;
        continue;
      }
      i = closeEnd + 1;
      continue;
    }
    i++;
  }
  if (start < n) {
    const rest = clean.slice(start).trim();
    if (rest) out.push(rest);
  }
  return out;
}

function psgSplitSentences(raw) {
  const norm = psgNormalizeRaw(raw);
  const paragraphs = norm.split(/\n\s*\n+/);
  const out = [];
  paragraphs.forEach((p) => {
    psgSplitParagraph(p).forEach((s) => {
      if (s && /[A-Za-z0-9]/.test(s)) out.push(s);
    });
  });
  return out;
}

/* ---------- 章节例句清洗与抽取 ---------- */
function psgCleanChapterExample(rawEx) {
  if (!rawEx) return null;
  let s = String(rawEx).trim();
  if (!s) return null;
  // 先去掉括号里的中文注释，如 Hohhot(呼和浩特)
  s = s.replace(/[（(][^()（）]*[\u4E00-\u9FFF][^()（）]*[）)]/g, '');
  // 若末尾带有中文翻译，切分英文与中文译文（保留译文作提示）
  let trans = '';
  const cjkIdx = s.search(/[\u4E00-\u9FFF]/);
  if (cjkIdx >= 0) {
    trans = s.slice(cjkIdx).trim();
    s = s.slice(0, cjkIdx).trim();
    s = s.replace(/[-—–:;,.\/\s]+$/, (m) => (m.indexOf('.') >= 0 ? '.' : ''));
  }
  // 全角标点与弯引号规范化
  s = psgCleanInlineLine(psgNormalizeRaw(s));
  // 若仍残留不可直接英文敲击的非 ASCII 字符则跳过
  if (!s || s.length < 8 || !/[A-Za-z]{2,}/.test(s) || /[^\x20-\x7E]/.test(s)) return null;
  // 补齐末尾句号，便于连贯成段
  if (!/[.!?]["')\]]*$/.test(s)) s += '.';
  return { text: s, trans: trans };
}

function psgCurrentChapterKey() {
  if (typeof state !== 'undefined' && state && state.settings && state.settings.bookId && state.settings.chapterId) {
    return state.settings.bookId + '/' + state.settings.chapterId;
  }
  if (typeof model !== 'undefined' && model && model.chapters && model.chapters.size) {
    return model.chapters.keys().next().value || '';
  }
  return '';
}

function psgGetChapterItems(chapterKey) {
  if (typeof model === 'undefined' || !model || !model.chapters) return { chapter: null, items: [] };
  const chap = model.chapters.get(chapterKey) || model.chapters.get(psgCurrentChapterKey());
  if (!chap) return { chapter: null, items: [] };
  const words = typeof chapterWords === 'function' ? chapterWords(chap) : [];
  const items = [];
  const seen = new Set();
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (!w || !w.example) continue;
    const cleaned = psgCleanChapterExample(w.example);
    if (!cleaned) continue;
    const sig = cleaned.text.toLowerCase();
    if (seen.has(sig)) continue;
    seen.add(sig);
    items.push({
      text: cleaned.text,
      word: w.w || '',
      pos: w.pos || '',
      meaning: w.meaning || '',
      trans: cleaned.trans || '',
      chapterName: chap.name || '',
    });
  }
  return { chapter: chap, items: items };
}

function psgPickChapterSentences(chapterKey, count, order) {
  const res = psgGetChapterItems(chapterKey);
  if (!res.items.length) return { chapter: res.chapter, sentences: [], totalAvail: 0 };
  const pool = res.items.slice();
  if (order === 'random') {
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = pool[i]; pool[i] = pool[j]; pool[j] = t;
    }
  }
  const n = Math.max(1, Math.min(Number(count) || 5, pool.length));
  return { chapter: res.chapter, sentences: pool.slice(0, n), totalAvail: res.items.length };
}

/* ---------- 逐词差异算法（LCS） ---------- */
function psgWordCore(tok) {
  return String(tok || '')
    .toLowerCase()
    .replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '');
}

function psgTokenizeWords(s) {
  return psgCleanInlineLine(psgNormalizeRaw(s)).split(' ').filter(Boolean);
}

function psgDiffWords(targetText, typedText) {
  const ref = psgTokenizeWords(targetText);
  const hyp = psgTokenizeWords(typedText);
  const m = ref.length;
  const n = hyp.length;
  const refNorm = ref.map(psgWordCore);
  const hypNorm = hyp.map(psgWordCore);

  // 动态规划表 dp[(m+1) x (n+1)]
  const dp = new Array(m + 1);
  for (let i = 0; i <= m; i++) dp[i] = new Int32Array(n + 1);
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (refNorm[i] && refNorm[i] === hypNorm[j]) dp[i][j] = dp[i + 1][j + 1] + 1;
      else dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
    }
  }

  // 回溯出原始 ops，再把相邻的 miss + extra 合并成 sub（拼写差异）
  const rawOps = [];
  let i = 0, j = 0;
  while (i < m && j < n) {
    if (refNorm[i] && refNorm[i] === hypNorm[j]) {
      rawOps.push({ type: 'ok', ref: ref[i], hyp: hyp[j] });
      i++; j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      rawOps.push({ type: 'miss', ref: ref[i] });
      i++;
    } else {
      rawOps.push({ type: 'extra', hyp: hyp[j] });
      j++;
    }
  }
  while (i < m) { rawOps.push({ type: 'miss', ref: ref[i++] }); }
  while (j < n) { rawOps.push({ type: 'extra', hyp: hyp[j++] }); }

  // 将连续非 ok 区块内的 miss 与 extra 配对为 sub，提升可读性
  const ops = [];
  let p = 0;
  while (p < rawOps.length) {
    if (rawOps[p].type === 'ok') {
      ops.push(rawOps[p++]);
      continue;
    }
    const misses = [];
    const extras = [];
    while (p < rawOps.length && rawOps[p].type !== 'ok') {
      if (rawOps[p].type === 'miss') misses.push(rawOps[p].ref);
      else extras.push(rawOps[p].hyp);
      p++;
    }
    const pairCount = Math.min(misses.length, extras.length);
    for (let k = 0; k < pairCount; k++) {
      ops.push({ type: 'sub', ref: misses[k], hyp: extras[k] });
    }
    for (let k = pairCount; k < misses.length; k++) {
      ops.push({ type: 'miss', ref: misses[k] });
    }
    for (let k = pairCount; k < extras.length; k++) {
      ops.push({ type: 'extra', hyp: extras[k] });
    }
  }

  const matched = ops.filter((o) => o.type === 'ok').length;
  const denom = Math.max(m, n, 1);
  const acc = Math.round((matched / denom) * 100);
  const perfect = matched === m && n === m;
  return { ops: ops, matched: matched, totalRef: m, totalHyp: n, acc: acc, perfect: perfect };
}

/* ---------- 整句朗读（复用预加载缓冲池 + speechSynthesis 兜底） ---------- */
let psgAudioEl = null;
let psgSpeakToken = 0;
let psgStallTimer = 0;

function psgPreloadAhead(run, startIdx) {
  if (!run || !run.sentences || !run.sentences.length) return;
  if (typeof preloadAudioWord !== 'function') return;
  const voicePref = (typeof state !== 'undefined' && state && state.settings && state.settings.voice) || 'online-us';
  const isOnline = typeof isOnlineVoice === 'function' ? isOnlineVoice(voicePref) : (voicePref === 'online-us' || voicePref === 'online-uk');
  if (!isOnline) return;
  const from = Math.max(0, startIdx || 0);
  const end = Math.min(run.sentences.length, from + 3);
  for (let i = from; i < end; i++) {
    const s = run.sentences[i];
    const clean = s && s.text ? String(s.text).trim() : '';
    if (clean && clean.length <= 180) preloadAudioWord(clean, voicePref, { preferYoudao: true });
  }
}

function psgStopSpeech() {
  psgSpeakToken++;
  clearTimeout(psgStallTimer);
  psgStallTimer = 0;
  try {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window &&
        (window.speechSynthesis.speaking || window.speechSynthesis.pending)) {
      window.speechSynthesis.cancel();
    }
  } catch (e) { /* 忽略 */ }
  try {
    if (psgAudioEl) {
      psgAudioEl.pause();
      try { psgAudioEl.currentTime = 0; } catch (e) { /* 忽略 */ }
    }
  } catch (e) { /* 忽略 */ }
  try {
    if (typeof audioEl !== 'undefined' && audioEl && typeof audioEl.pause === 'function') {
      audioEl.pause();
    }
  } catch (e) { /* 忽略 */ }
}

function psgSpeakTTS(text, voicePref, rate, onEnd) {
  if (!('speechSynthesis' in window)) {
    if (onEnd) onEnd();
    return false;
  }
  const token = psgSpeakToken;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    const uk = typeof isUkVoice === 'function' ? isUkVoice(voicePref) : (voicePref === 'online-uk' || voicePref === 'youdao-uk' || voicePref === 'tts-uk');
    u.lang = uk ? 'en-GB' : 'en-US';
    u.rate = Math.max(0.65, Math.min(1.6, Number(rate) || 1.0));
    const pick = typeof pickBestTtsVoice === 'function' ? pickBestTtsVoice(u.lang) : null;
    if (pick) {
      u.voice = pick;
    } else {
      const voices = window.speechSynthesis.getVoices ? window.speechSynthesis.getVoices() : [];
      if (voices && voices.length) {
        const want = u.lang.toLowerCase();
        const hit = voices.find((v) => v.lang && v.lang.toLowerCase() === want) ||
          voices.find((v) => v.lang && v.lang.toLowerCase().indexOf('en') === 0);
        if (hit) u.voice = hit;
      }
    }
    u.onend = () => { if (token === psgSpeakToken && onEnd) onEnd(); };
    u.onerror = () => { if (token === psgSpeakToken && onEnd) onEnd(); };
    window.speechSynthesis.speak(u);
    return true;
  } catch (e) {
    if (onEnd) onEnd();
    return false;
  }
}

function psgSpeakSentence(text, rate, onEnd) {
  const clean = String(text || '').trim();
  if (!clean) return;
  psgStopSpeech();
  const token = psgSpeakToken;
  const voicePref = (typeof state !== 'undefined' && state && state.settings && state.settings.voice) || 'online-us';
  const r = Math.max(0.7, Math.min(1.6, Number(rate) || 1.0));
  const isOnline = typeof isOnlineVoice === 'function' ? isOnlineVoice(voicePref) : (voicePref === 'online-us' || voicePref === 'online-uk');
  const uk = typeof isUkVoice === 'function' ? isUkVoice(voicePref) : (voicePref === 'online-uk' || voicePref === 'youdao-uk');
  const useOnline = isOnline && clean.length <= 180;
  if (useOnline) {
    try {
      const entry = typeof preloadAudioWord === 'function' ? preloadAudioWord(clean, voicePref, { preferYoudao: true }) : null;
      const el = entry ? entry.el : (psgAudioEl || (psgAudioEl = new Audio()));
      if (!entry) {
        el.src = 'https://dict.youdao.com/dictvoice?audio=' + encodeURIComponent(clean) + '&type=' + (uk ? 1 : 2);
      }
      psgAudioEl = el;
      if (typeof audioEl !== 'undefined') audioEl = el;
      el.pause();
      try { el.currentTime = 0; } catch (e) { /* 尚未加载元数据 */ }
      el.playbackRate = r;
      let settled = false;
      const clearStall = () => {
        settled = true;
        if (token === psgSpeakToken) { clearTimeout(psgStallTimer); psgStallTimer = 0; }
      };
      const fallback = () => {
        if (settled || token !== psgSpeakToken) return;
        clearStall();
        try { el.pause(); } catch (e) { /* 忽略 */ }
        psgSpeakTTS(clean, voicePref, r, onEnd);
      };
      el.onplaying = clearStall;
      el.onerror = fallback;
      el.onended = () => {
        clearStall();
        if (token === psgSpeakToken && onEnd) onEnd();
      };
      if ((!entry || !entry.ready) && el.readyState < 3) {
        psgStallTimer = setTimeout(() => {
          if (!settled && token === psgSpeakToken && el.readyState < 3) fallback();
        }, 900);
      }
      const p = el.play();
      if (p && p.catch) p.catch(fallback);
      return;
    } catch (e) { /* 回退到 TTS */ }
  }

  psgSpeakTTS(clean, voicePref, r, onEnd);
}

/* ---------- 热力联动与按键记账（绝不写 state.progress） ---------- */
let psgSaveTimer = 0;
let psgKeysDirty = false;

function psgFlushKeySave() {
  clearTimeout(psgSaveTimer);
  psgSaveTimer = 0;
  if (!psgKeysDirty) return;
  psgKeysDirty = false;
  if (typeof save === 'function') {
    try { save(); } catch (e) { /* 忽略 */ }
  }
}

function psgScheduleKeySave() {
  psgKeysDirty = true;
  if (psgSaveTimer) return;
  psgSaveTimer = setTimeout(psgFlushKeySave, 900);
}

function psgRecordTypingKey(targetCh, typedCh, hit, dt) {
  // 1) 写入全局按键统计 state.keys（含空格键）
  if (typeof recordKey === 'function') {
    try {
      recordKey(targetCh, typedCh, hit, dt);
      psgScheduleKeySave();
    } catch (e) { /* 忽略 */ }
  }
  // 2) 同步触发实时热力波纹（兼容 WC_HEAT / Heatmap / heatmapPulse）
  const ck = psgNormKey(typedCh);
  if (!ck) return;
  try {
    if (window.WC_HEAT && typeof window.WC_HEAT.pulse === 'function') {
      window.WC_HEAT.pulse(ck, !!hit);
    } else if (typeof Heatmap !== 'undefined' && Heatmap && typeof Heatmap.pulse === 'function') {
      Heatmap.pulse(ck, !!hit);
    } else if (typeof heatmapPulse === 'function') {
      heatmapPulse(ck, !!hit);
    }
  } catch (e) { /* 忽略 */ }
}

/* ---------- 自包含样式注入（全量继承 CSS 变量） ---------- */
function psgEnsureStyle() {
  if (document.getElementById(PSG_STYLE_ID)) return;
  const st = document.createElement('style');
  st.id = PSG_STYLE_ID;
  st.textContent = `
.psg-wrap { max-width: 940px; margin: 0 auto; display: grid; gap: 16px; }
.psg-card {
  background: var(--panel);
  border: 1px solid var(--line);
  border-radius: var(--radius, 16px);
  box-shadow: var(--shadow, none);
  padding: 20px 22px;
}
.psg-top-bar {
  display: flex; align-items: center; justify-content: space-between;
  gap: 12px; flex-wrap: wrap;
}
.psg-title-group { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; }
.psg-title-group h2 { font-size: 18px; margin: 0; color: var(--text); }
.psg-sub { font-size: 13px; color: var(--muted); }
.psg-seg {
  display: inline-flex; gap: 4px; padding: 3px;
  background: var(--panel-2, var(--bg));
  border: 1px solid var(--line);
  border-radius: var(--radius-sm, 10px);
}
.psg-seg button {
  border: 0; background: transparent; color: var(--muted);
  padding: 6px 12px; border-radius: calc(var(--radius-sm, 10px) - 2px);
  font-size: 13px; font-weight: 600; transition: background .15s, color .15s;
}
.psg-seg button:hover { color: var(--text); }
.psg-seg button.on {
  background: var(--brand); color: var(--brand-ink, #fff);
}
.psg-btn {
  border: 1px solid var(--line); background: var(--panel); color: var(--text);
  padding: 7px 14px; border-radius: var(--radius-sm, 10px);
  font-size: 13px; font-weight: 600; display: inline-flex; align-items: center; gap: 6px;
}
.psg-btn:hover { border-color: var(--brand); color: var(--brand); }
.psg-btn.primary { background: var(--brand); border-color: var(--brand); color: var(--brand-ink, #fff); }
.psg-btn.primary:hover { filter: brightness(1.06); color: var(--brand-ink, #fff); }
.psg-btn.sm { padding: 5px 10px; font-size: 12.5px; }
.psg-btn:disabled { opacity: .48; cursor: not-allowed; }

.psg-setup-grid { display: grid; gap: 16px; }
.psg-source-tabs { display: flex; gap: 8px; flex-wrap: wrap; }
.psg-source-tab {
  flex: 1; min-width: 210px; text-align: left; padding: 12px 14px;
  border: 1px solid var(--line); background: var(--panel-2, var(--bg));
  border-radius: var(--radius-sm, 12px);
}
.psg-source-tab b { display: block; font-size: 14px; color: var(--text); margin-bottom: 2px; }
.psg-source-tab small { display: block; font-size: 12px; color: var(--muted); }
.psg-source-tab:hover { border-color: var(--brand); }
.psg-source-tab.on {
  border-color: var(--brand);
  background: var(--brand-soft, color-mix(in srgb, var(--brand) 12%, transparent));
}
.psg-source-tab.on b { color: var(--brand); }

.psg-field { display: grid; gap: 6px; }
.psg-field-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.psg-field-label { font-size: 12.5px; font-weight: 600; color: var(--muted); }
.psg-textarea {
  width: 100%; min-height: 150px; padding: 12px 14px;
  border-radius: var(--radius-sm, 10px);
  border: 1px solid var(--line); background: var(--panel-2, var(--bg));
  color: var(--text); font-family: var(--mono); font-size: 14px; line-height: 1.65;
  resize: vertical; outline: none;
}
.psg-textarea:focus {
  border-color: var(--brand);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--brand) 18%, transparent);
}
.psg-meta-row {
  display: flex; align-items: center; justify-content: space-between;
  gap: 10px; flex-wrap: wrap; font-size: 12.5px; color: var(--muted);
}
.psg-link-btn {
  border: 0; background: none; color: var(--brand); padding: 2px 4px;
  font-size: 12.5px; font-weight: 600;
}
.psg-link-btn:hover { text-decoration: underline; }

.psg-chap-controls {
  display: grid; grid-template-columns: 1fr auto auto; gap: 12px; align-items: end;
}
.psg-select {
  width: 100%; padding: 8px 10px; border-radius: var(--radius-sm, 10px);
  border: 1px solid var(--line); background: var(--panel-2, var(--bg)); color: var(--text);
  outline: none;
}
.psg-select:focus { border-color: var(--brand); }
.psg-preview-list {
  display: grid; gap: 6px; max-height: 196px; overflow: auto;
  padding: 10px 12px; border-radius: var(--radius-sm, 10px);
  border: 1px solid var(--line); background: var(--panel-2, var(--bg));
  font-size: 13px;
}
.psg-preview-item {
  display: flex; gap: 8px; align-items: baseline; line-height: 1.5;
  padding-bottom: 6px; border-bottom: 1px solid var(--line-2, var(--line));
}
.psg-preview-item:last-child { border-bottom: 0; padding-bottom: 0; }
.psg-preview-idx { font-family: var(--mono); font-size: 11.5px; color: var(--muted); min-width: 1.8em; }
.psg-preview-en { font-family: var(--mono); color: var(--text); flex: 1; }
.psg-preview-tag {
  font-size: 11.5px; color: var(--muted); white-space: nowrap;
  padding: 1px 7px; border-radius: 999px; border: 1px solid var(--line);
}
.psg-setup-foot {
  display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;
  padding-top: 4px;
}
.psg-check {
  display: inline-flex; align-items: center; gap: 7px;
  font-size: 13px; color: var(--muted); cursor: pointer;
}

/* ---------- 练习主舞台 ---------- */
.psg-stage { position: relative; display: grid; gap: 16px; }
.psg-progress-track {
  height: 4px; border-radius: 999px;
  background: var(--line-2, var(--line)); overflow: hidden;
}
.psg-progress-fill {
  height: 100%; width: 0%; background: var(--brand);
  transition: width 160ms ease-out;
}
.psg-hud {
  display: flex; align-items: center; gap: 18px; flex-wrap: wrap;
}
.psg-stat b {
  display: block; font-size: 20px; font-variant-numeric: tabular-nums;
  line-height: 1.2; color: var(--text);
}
.psg-stat span { font-size: 11.5px; color: var(--muted); }
.psg-hud-acts { margin-left: auto; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }

/* 段落跟打区 */
.psg-typing-box {
  position: relative;
  border: 1px solid var(--line);
  border-radius: var(--radius-sm, 12px);
  background: var(--panel-2, var(--bg));
  padding: 20px 22px;
  cursor: text;
}
.psg-typing-box:focus-within { border-color: var(--brand); }
.psg-viewport {
  position: relative;
  overflow: hidden;
}
.psg-viewport.window3 {
  height: calc(3 * 1.9em + 6px);
  mask-image: linear-gradient(to bottom, rgba(0,0,0,.78) 0%, #000 18%, #000 84%, rgba(0,0,0,.62) 100%);
  -webkit-mask-image: linear-gradient(to bottom, rgba(0,0,0,.78) 0%, #000 18%, #000 84%, rgba(0,0,0,.62) 100%);
}
.psg-viewport.full {
  max-height: 46vh;
  overflow-y: auto;
}
.psg-flow {
  position: relative;
  font-family: var(--mono);
  font-size: clamp(19px, 2.3vw, 24px);
  line-height: 1.9;
  letter-spacing: 0.015em;
  word-break: normal;
  overflow-wrap: break-word;
  transition: transform 180ms cubic-bezier(.22, 1, .36, 1);
  will-change: transform;
  user-select: none;
}
.psg-word { display: inline-block; white-space: pre; }
.psg-ch {
  position: relative;
  display: inline;
  color: color-mix(in srgb, var(--text) 46%, var(--panel-2, var(--bg)));
  border-radius: 3px;
}
.psg-ch.ok { color: var(--ok); }
.psg-ch.bad {
  color: var(--bad);
  background: var(--bad-soft, color-mix(in srgb, var(--bad) 16%, transparent));
}
.psg-ch.sp.bad {
  box-shadow: inset 0 -2px 0 var(--bad);
}
.psg-ch.cur::before {
  content: "";
  position: absolute; left: -1px; top: 0.14em; bottom: 0.14em; width: 2.5px;
  background: var(--brand); border-radius: 2px;
  animation: psg-blink 1s steps(2, start) infinite;
}
.psg-end-caret {
  display: inline-block; width: 2.5px; height: 1.15em; vertical-align: -0.18em;
  background: var(--brand); border-radius: 2px;
  animation: psg-blink 1s steps(2, start) infinite;
}
@keyframes psg-blink { to { visibility: hidden; } }

.psg-ghost {
  position: absolute; left: 0; top: 0; width: 1px; height: 1px;
  opacity: 0; border: 0; padding: 0; margin: 0; pointer-events: none;
}
.psg-focus-tip {
  position: absolute; left: 50%; bottom: 10px; transform: translateX(-50%);
  font-size: 12px; padding: 4px 12px; border-radius: 999px;
  background: var(--warn-soft, color-mix(in srgb, var(--brand) 14%, var(--panel)));
  color: var(--warn, var(--brand));
  border: 1px solid color-mix(in srgb, var(--warn, var(--brand)) 35%, transparent);
  pointer-events: none;
}
.psg-sent-bar {
  display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
  padding: 10px 14px;
  border-radius: var(--radius-sm, 10px);
  border: 1px solid var(--line-2, var(--line));
  background: var(--panel-2, var(--bg));
  font-size: 13px;
}
.psg-sent-badge {
  font-family: var(--mono); font-size: 12px; font-weight: 700;
  color: var(--brand);
  background: var(--brand-soft, color-mix(in srgb, var(--brand) 14%, transparent));
  padding: 2px 8px; border-radius: 999px;
}
.psg-sent-hint { color: var(--muted); flex: 1; min-width: 180px; }
.psg-sent-hint b { color: var(--text); font-family: var(--mono); margin-right: 4px; }
.psg-sent-hint i { font-style: italic; margin-right: 6px; }
.psg-sent-pills { display: flex; gap: 5px; flex-wrap: wrap; }
.psg-sent-pill {
  border: 1px solid var(--line); background: var(--panel); color: var(--muted);
  border-radius: 999px; padding: 2px 9px; font-size: 12px; font-family: var(--mono);
}
.psg-sent-pill:hover { border-color: var(--brand); color: var(--brand); }
.psg-sent-pill.cur {
  border-color: var(--brand);
  background: var(--brand-soft, color-mix(in srgb, var(--brand) 14%, transparent));
  color: var(--brand); font-weight: 700;
}
.psg-sent-pill.done { border-color: color-mix(in srgb, var(--ok) 45%, var(--line)); color: var(--ok); }
.psg-typing-warn {
  font-size: 13px; font-weight: 600; color: var(--bad); text-align: center; min-height: 20px;
}

/* 逐句听写区 */
.psg-dict-center {
  display: grid; gap: 16px; justify-items: center; text-align: center;
  padding: 10px 0 4px;
}
.psg-dict-speaker {
  width: 78px; height: 78px; border-radius: 50%;
  border: 1px solid var(--line); background: var(--panel-2, var(--bg));
  font-size: 30px; display: grid; place-items: center;
  transition: transform .15s, border-color .15s;
}
.psg-dict-speaker:hover { border-color: var(--brand); transform: scale(1.04); }
.psg-dict-speaker.speaking {
  border-color: var(--brand);
  box-shadow: 0 0 0 6px color-mix(in srgb, var(--brand) 18%, transparent);
}
.psg-dict-meta {
  display: flex; align-items: center; gap: 10px; flex-wrap: wrap; justify-content: center;
  font-size: 13px; color: var(--muted);
}
.psg-rate-group { display: inline-flex; gap: 4px; }
.psg-rate-btn {
  border: 1px solid var(--line); background: var(--panel); color: var(--muted);
  border-radius: 999px; padding: 2px 8px; font-size: 11.5px; font-family: var(--mono);
}
.psg-rate-btn.on { border-color: var(--brand); color: var(--brand); background: var(--brand-soft, color-mix(in srgb, var(--brand) 14%, transparent)); }
.psg-dict-hint-box {
  width: 100%; max-width: 720px;
  padding: 8px 14px; border-radius: var(--radius-sm, 10px);
  border: 1px dashed var(--line); background: var(--panel-2, var(--bg));
  font-size: 13px; color: var(--muted);
}
.psg-dict-input {
  width: 100%; max-width: 760px; min-height: 88px;
  padding: 14px 16px; border-radius: var(--radius-sm, 12px);
  border: 1.5px solid var(--line); background: var(--panel-2, var(--bg));
  color: var(--text); font-family: var(--mono); font-size: clamp(17px, 2.2vw, 21px);
  line-height: 1.6; resize: vertical; outline: none;
}
.psg-dict-input:focus {
  border-color: var(--brand);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--brand) 18%, transparent);
}
.psg-dict-input:disabled { opacity: .8; }
.psg-dict-actions {
  display: flex; gap: 10px; flex-wrap: wrap; justify-content: center;
}
.psg-diff-card {
  width: 100%; max-width: 760px; text-align: left;
  border: 1px solid var(--line); border-radius: var(--radius-sm, 12px);
  background: var(--panel-2, var(--bg)); padding: 16px 18px;
  display: grid; gap: 12px;
}
.psg-diff-head {
  display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;
}
.psg-verdict {
  font-size: 14px; font-weight: 700; padding: 3px 10px; border-radius: 999px;
}
.psg-verdict.ok { color: var(--ok); background: color-mix(in srgb, var(--ok) 14%, transparent); }
.psg-verdict.warn { color: var(--warn, var(--brand)); background: var(--warn-soft, color-mix(in srgb, var(--brand) 14%, transparent)); }
.psg-verdict.bad { color: var(--bad); background: var(--bad-soft, color-mix(in srgb, var(--bad) 14%, transparent)); }
.psg-diff-tokens {
  display: flex; flex-wrap: wrap; gap: 6px 8px;
  font-family: var(--mono); font-size: 17px; line-height: 1.65;
}
.psg-tok { padding: 1px 6px; border-radius: 6px; display: inline-flex; align-items: center; gap: 5px; }
.psg-tok.ok { color: var(--ok); }
.psg-tok.miss {
  color: var(--warn, var(--brand));
  background: var(--warn-soft, color-mix(in srgb, var(--brand) 13%, transparent));
  border: 1px dashed color-mix(in srgb, var(--warn, var(--brand)) 55%, transparent);
}
.psg-tok.extra {
  color: var(--bad);
  background: var(--bad-soft, color-mix(in srgb, var(--bad) 14%, transparent));
  text-decoration: line-through;
}
.psg-tok.sub {
  background: var(--bad-soft, color-mix(in srgb, var(--bad) 12%, transparent));
  border: 1px solid color-mix(in srgb, var(--bad) 35%, transparent);
}
.psg-tok.sub del { color: var(--bad); text-decoration: line-through; }
.psg-tok.sub ins { color: var(--ok); text-decoration: none; font-weight: 700; }
.psg-diff-ref {
  padding-top: 10px; border-top: 1px solid var(--line-2, var(--line));
  font-size: 13.5px; color: var(--muted); display: grid; gap: 4px;
}
.psg-diff-ref .en { font-family: var(--mono); color: var(--text); font-size: 14.5px; }
.psg-diff-legend {
  display: flex; gap: 12px; flex-wrap: wrap; font-size: 11.5px; color: var(--muted);
}

/* 快捷键提示条 */
.psg-keys {
  padding-top: 12px; border-top: 1px solid var(--line-2, var(--line));
  color: var(--muted); font-size: 12px;
  display: flex; gap: 16px; flex-wrap: wrap; justify-content: center;
}
.psg-keys kbd {
  font-family: var(--mono); font-size: 11px; padding: 1px 6px; border-radius: 6px;
  border: 1px solid var(--line); background: var(--panel-2, var(--bg)); color: var(--text);
}

/* 小结页 */
.psg-summary { display: grid; gap: 18px; text-align: center; padding: 8px 4px; }
.psg-summary h2 { font-size: 22px; margin: 0; }
.psg-sum-grid {
  display: grid; grid-template-columns: repeat(4, minmax(100px, 1fr)); gap: 12px;
  max-width: 660px; width: 100%; margin: 0 auto;
}
.psg-sum-cell {
  background: var(--panel-2, var(--bg));
  border: 1px solid var(--line);
  border-radius: var(--radius-sm, 12px);
  padding: 14px 10px;
}
.psg-sum-cell b { display: block; font-size: 23px; font-variant-numeric: tabular-nums; color: var(--text); }
.psg-sum-cell span { font-size: 12px; color: var(--muted); }
.psg-sum-note { font-size: 13px; color: var(--muted); max-width: 640px; margin: 0 auto; }
.psg-sum-review {
  text-align: left; max-width: 760px; width: 100%; margin: 0 auto;
  display: grid; gap: 8px; max-height: 300px; overflow: auto;
}
.psg-sum-row {
  border: 1px solid var(--line); border-radius: var(--radius-sm, 10px);
  background: var(--panel-2, var(--bg)); padding: 10px 12px;
  display: grid; gap: 6px;
}
.psg-sum-row-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 12.5px; }
.psg-sum-acts { display: flex; gap: 10px; flex-wrap: wrap; justify-content: center; }

@media (max-width: 760px) {
  .psg-chap-controls { grid-template-columns: 1fr; }
  .psg-sum-grid { grid-template-columns: repeat(2, 1fr); }
  .psg-card { padding: 16px; }
}
`;
  document.head.appendChild(st);
}

/* ---------- 模块运行态 ---------- */
const psg = {
  host: null,
  prefs: psgLoadPrefs(),
  phase: 'setup', // 'setup' | 'active' | 'summary'
  run: null,      // 当前练习会话
  tickId: 0,
  composing: false,
  preComposeVal: '',
  charEls: [],
  lastSyncedChapKey: '',
  keyBound: false,
  resizeBound: false,
  observer: null,
};

function psgIsVisible() {
  if (!psg.host || !psg.host.isConnected) return false;
  return psg.host.getClientRects().length > 0;
}

function psgStopTimers() {
  if (psg.tickId) {
    clearInterval(psg.tickId);
    psg.tickId = 0;
  }
}

function cleanupPassage() {
  psgStopTimers();
  psgStopSpeech();
  psgFlushKeySave();
  // 暂停正在计时的段落练习，但不销毁数据以便切回后可继续
  if (psg.run && psg.phase === 'active' && psg.run.startedAt) {
    psg.run.accumMs += Math.max(0, Date.now() - psg.run.startedAt);
    psg.run.startedAt = 0;
  }
  const activeEl = document.activeElement;
  if (psg.host && activeEl && psg.host.contains(activeEl) && typeof activeEl.blur === 'function') {
    activeEl.blur();
  }
}

function psgElapsedMs(run) {
  if (!run) return 0;
  return run.accumMs + (run.startedAt ? Math.max(0, Date.now() - run.startedAt) : 0);
}

/* ---------- 创建并启动练习会话 ---------- */
function psgNormalizeSentenceList(input) {
  if (Array.isArray(input)) {
    const list = [];
    input.forEach((item) => {
      if (typeof item === 'string') {
        psgSplitSentences(item).forEach((s) => list.push({ text: s, word: '', pos: '', meaning: '', trans: '' }));
      } else if (item && typeof item === 'object' && item.text) {
        const clean = psgCleanInlineLine(psgNormalizeRaw(item.text));
        if (clean) {
          list.push({
            text: clean,
            word: item.word || '',
            pos: item.pos || '',
            meaning: item.meaning || '',
            trans: item.trans || '',
            chapterName: item.chapterName || '',
          });
        }
      }
    });
    return list;
  }
  return psgSplitSentences(String(input || '')).map((s) => ({
    text: s, word: '', pos: '', meaning: '', trans: '',
  }));
}

function psgBuildTypingLayout(sentences) {
  const ranges = [];
  let fullText = '';
  for (let i = 0; i < sentences.length; i++) {
    if (i > 0) fullText += ' ';
    const start = fullText.length;
    fullText += sentences[i].text;
    const end = fullText.length;
    ranges.push({ idx: i, start: start, end: end });
  }
  return { fullText: fullText, ranges: ranges };
}

function psgSentenceIndexAt(run, pos) {
  const ranges = run.ranges;
  if (!ranges || !ranges.length) return 0;
  for (let i = 0; i < ranges.length; i++) {
    if (pos <= ranges[i].end) return i;
  }
  return ranges.length - 1;
}

function startPassage(text, opts) {
  const o = opts && typeof opts === 'object' ? opts : {};
  psgEnsureStyle();

  if (o.containerEl) {
    psg.host = o.containerEl;
  } else if (!psg.host) {
    const fallback = document.getElementById('passageBody');
    if (fallback) psg.host = fallback;
  }
  psgBindGlobalListeners();

  let mode = o.mode || psg.prefs.mode || 'typing';
  if (mode === 'copy') mode = 'typing';
  if (mode === 'listen') mode = 'dictation';
  if (mode !== 'typing' && mode !== 'dictation') mode = 'typing';

  const sentences = psgNormalizeSentenceList(text);
  if (!sentences.length) {
    psgToast('没有可练习的英文句子，请粘贴英文短文或切换章节');
    return false;
  }

  const source = o.source || (typeof text === 'string' ? 'custom' : 'chapter');
  if (source === 'custom' && typeof text === 'string' && o.saveCustom !== false) {
    psg.prefs.lastCustomText = text;
  }
  psg.prefs.mode = mode;
  psg.prefs.source = source;
  if (o.viewWindow === 'window3' || o.viewWindow === 'full') {
    psg.prefs.viewWindow = o.viewWindow;
  }
  psgSavePrefs(psg.prefs);

  psgStopTimers();
  psgStopSpeech();
  psgFlushKeySave();

  const layout = psgBuildTypingLayout(sentences);
  psg.run = {
    mode: mode,
    source: source,
    title: o.title || (source === 'chapter' && sentences[0].chapterName ? sentences[0].chapterName + ' · 例句成段' : '自定义英文短文'),
    sentences: sentences,
    fullText: layout.fullText,
    ranges: layout.ranges,
    // 段落跟打状态
    typed: '',
    keysOk: 0,
    keysBad: 0,
    spaceKeys: 0,
    keyN: {},
    keyBad: {},
    lastHitAt: 0,
    endWarn: '',
    // 逐句听写状态
    sentIdx: 0,
    dictState: 'typing', // 'typing' | 'checked'
    dictTyped: '',
    dictDiff: null,
    dictHints: 0,
    dictSentHints: 0,
    dictResults: [],
    // 公共计时
    startedAt: 0,
    accumMs: 0,
    activeSentIdx: 0,
  };
  psg.phase = 'active';
  psg.composing = false;
  psg.preComposeVal = '';

  if (psg.host) {
    psgRender();
    psgStartTick();
    if (mode === 'dictation') {
      psgPreloadAhead(psg.run, 0);
      if (o.autoSpeak !== false) {
        setTimeout(() => {
          if (psg.run && psg.phase === 'active' && psg.run.mode === 'dictation' && psgIsVisible()) {
            psgSpeakCurrentDictation();
          }
        }, 120);
      }
    }
  }
  return true;
}

function psgStartTick() {
  psgStopTimers();
  psg.tickId = setInterval(() => {
    if (!psg.run || psg.phase !== 'active' || !psgIsVisible()) return;
    psgUpdateHud();
  }, 300);
}

/* ---------- 视图渲染入口 ---------- */
function renderPassageView(containerEl) {
  psgEnsureStyle();
  if (containerEl) psg.host = containerEl;
  psgBindGlobalListeners();
  if (!psg.host) return;
  const activeChapKey = psgCurrentChapterKey();
  if (activeChapKey && activeChapKey !== psg.lastSyncedChapKey) {
    psg.prefs.chapterKey = activeChapKey;
    psg.lastSyncedChapKey = activeChapKey;
  } else if (!psg.prefs.chapterKey) {
    psg.prefs.chapterKey = activeChapKey;
  }
  psgRender();
  if (psg.phase === 'active' && psg.run) {
    psgStartTick();
  }
}

function psgRender() {
  if (!psg.host) return;
  if (psg.phase === 'active' && psg.run) {
    if (psg.run.mode === 'typing') psgRenderTypingStage();
    else psgRenderDictationStage();
  } else if (psg.phase === 'summary' && psg.run) {
    psgRenderSummary();
  } else {
    psgRenderSetup();
  }
}

/* ---------- 1) 准备页：两种来源 + 模式选择 ---------- */
function psgRenderSetup() {
  const p = psg.prefs;
  const curChapKey = (typeof model !== 'undefined' && model && model.chapters && model.chapters.has(p.chapterKey))
    ? p.chapterKey
    : psgCurrentChapterKey();
  p.chapterKey = curChapKey;

  const customDraft = p.lastCustomText || '';
  const customSents = psgSplitSentences(customDraft);
  const customWords = customSents.reduce((acc, s) => acc + psgTokenizeWords(s).length, 0);

  // 组装章节下拉选项
  let chapOptions = '';
  if (typeof model !== 'undefined' && model && Array.isArray(model.books)) {
    model.books.forEach((b) => {
      chapOptions += '<optgroup label="' + psgEsc(b.name) + '">';
      (b.chapters || []).forEach((c) => {
        const sel = c.key === curChapKey ? ' selected' : '';
        chapOptions += '<option value="' + psgEsc(c.key) + '"' + sel + '>' + psgEsc(c.name) + '</option>';
      });
      chapOptions += '</optgroup>';
    });
  }

  const chapPreview = psgPickChapterSentences(curChapKey, p.count, 'seq');

  let html = '<div class="psg-wrap"><div class="psg-card psg-setup-grid">';
  html += '<div class="psg-top-bar">' +
    '<div class="psg-title-group"><h2>段落练习</h2><span class="psg-sub">整句跟打与听写 · 不影响单词进度与错词本</span></div>' +
    '<div class="psg-seg" id="psgModeSeg">' +
    '<button type="button" data-mode="typing"' + (p.mode === 'typing' ? ' class="on"' : '') + '>⌨️ 段落跟打</button>' +
    '<button type="button" data-mode="dictation"' + (p.mode === 'dictation' ? ' class="on"' : '') + '>🎧 逐句听写</button>' +
    '</div></div>';

  html += '<div class="psg-source-tabs" id="psgSourceTabs">' +
    '<button type="button" class="psg-source-tab' + (p.source === 'custom' ? ' on' : '') + '" data-source="custom">' +
    '<b>粘贴自定义英文短文</b><small>自动规范化弯引号、多余空格与换行，按句号/问号/感叹号智能切句</small></button>' +
    '<button type="button" class="psg-source-tab' + (p.source === 'chapter' ? ' on' : '') + '" data-source="chapter">' +
    '<b>一键串联当前章节例句</b><small>从词库章节抽取含例句词条，生成 5 / 10 / 15 句连贯段落并附释义提示</small></button>' +
    '</div>';

  if (p.source === 'custom') {
    html += '<div class="psg-field">' +
      '<div class="psg-field-head">' +
      '<span class="psg-field-label">英文短文内容（自动记住最近一次练习文本）</span>' +
      '<span><button type="button" class="psg-link-btn" id="psgFillSample">填入示例短文</button>' +
      (customDraft ? ' · <button type="button" class="psg-link-btn" id="psgClearCustom">清空</button>' : '') +
      '</span></div>' +
      '<textarea class="psg-textarea" id="psgCustomInput" placeholder="粘贴任意英文文章、演讲稿或段落（支持弯引号、换行和多余空格，系统会自动规范化并切句）...">' +
      psgEsc(customDraft) + '</textarea>' +
      '<div class="psg-meta-row"><span id="psgCustomMeta">' +
      (customSents.length ? '已识别 ' + customSents.length + ' 句 · 约 ' + customWords + ' 词' : '粘贴英文段落即可开始练习') +
      '</span><span>模式：' + (p.mode === 'typing' ? '段落跟打（击键含空格计入按键热力）' : '逐句听写（Alt+S 重播 · Tab 提示当前词）') + '</span></div>' +
      '</div>';
  } else {
    html += '<div class="psg-chap-controls">' +
      '<label class="psg-field"><span class="psg-field-label">词库章节</span>' +
      '<select class="psg-select" id="psgChapSelect">' + (chapOptions || '<option value="">暂无可用章节</option>') + '</select></label>' +
      '<div class="psg-field"><span class="psg-field-label">句数</span><div class="psg-seg" id="psgCountSeg">' +
      [5, 10, 15].map((n) => '<button type="button" data-count="' + n + '"' + (Number(p.count) === n ? ' class="on"' : '') + '>' + n + ' 句</button>').join('') +
      '</div></div>' +
      '<div class="psg-field"><span class="psg-field-label">抽取方式</span><div class="psg-seg" id="psgOrderSeg">' +
      '<button type="button" data-order="seq"' + (p.order !== 'random' ? ' class="on"' : '') + '>顺序</button>' +
      '<button type="button" data-order="random"' + (p.order === 'random' ? ' class="on"' : '') + '>随机</button>' +
      '</div></div>' +
      '</div>';

    if (chapPreview.sentences.length) {
      html += '<div class="psg-field">' +
        '<div class="psg-field-head"><span class="psg-field-label">章节例句预览（本章共 ' + chapPreview.totalAvail + ' 条可用例句，将串联前 ' + chapPreview.sentences.length + ' 句）</span></div>' +
        '<div class="psg-preview-list">' +
        chapPreview.sentences.slice(0, 6).map((item, idx) =>
          '<div class="psg-preview-item"><span class="psg-preview-idx">' + (idx + 1) + '.</span>' +
          '<span class="psg-preview-en">' + psgEsc(item.text) + '</span>' +
          (item.word ? '<span class="psg-preview-tag">' + psgEsc(item.word) + '</span>' : '') +
          '</div>'
        ).join('') +
        (chapPreview.sentences.length > 6 ? '<div class="psg-sub">… 其余 ' + (chapPreview.sentences.length - 6) + ' 句将在开始后连续呈现</div>' : '') +
        '</div></div>';
    } else {
      html += '<div class="psg-sub">当前章节暂无可用的英文例句，请切换其他章节或粘贴自定义英文短文。</div>';
    }
  }

  html += '<div class="psg-setup-foot">' +
    '<label class="psg-check"><input type="checkbox" id="psgHintCheck"' + (p.showHints ? ' checked' : '') + '> 显示中文释义 / 出处词提示（听写模式下不泄露英文）</label>' +
    '<button type="button" class="psg-btn primary" id="psgStartBtn">' +
    (p.source === 'chapter' ? '一键串联例句并开始' : (p.mode === 'typing' ? '开始段落跟打' : '开始逐句听写')) +
    '</button></div>';

  html += '</div></div>';
  psg.host.innerHTML = html;
  psgBindSetupEvents();
}

function psgBindSetupEvents() {
  const root = psg.host;
  const modeSeg = root.querySelector('#psgModeSeg');
  if (modeSeg) {
    modeSeg.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-mode]');
      if (!b) return;
      psg.prefs.mode = b.getAttribute('data-mode');
      psgSavePrefs(psg.prefs);
      psgRenderSetup();
    });
  }
  const srcTabs = root.querySelector('#psgSourceTabs');
  if (srcTabs) {
    srcTabs.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-source]');
      if (!b) return;
      psg.prefs.source = b.getAttribute('data-source');
      psgSavePrefs(psg.prefs);
      psgRenderSetup();
    });
  }
  const customInput = root.querySelector('#psgCustomInput');
  if (customInput) {
    customInput.addEventListener('input', () => {
      const val = customInput.value;
      psg.prefs.lastCustomText = val;
      psgSavePrefs(psg.prefs);
      const sents = psgSplitSentences(val);
      const words = sents.reduce((acc, s) => acc + psgTokenizeWords(s).length, 0);
      const meta = root.querySelector('#psgCustomMeta');
      if (meta) {
        meta.textContent = sents.length ? '已识别 ' + sents.length + ' 句 · 约 ' + words + ' 词' : '粘贴英文段落即可开始练习';
      }
    });
  }
  const fillBtn = root.querySelector('#psgFillSample');
  if (fillBtn) {
    fillBtn.addEventListener('click', () => {
      psg.prefs.lastCustomText = PSG_SAMPLE_TEXT;
      psgSavePrefs(psg.prefs);
      psgRenderSetup();
    });
  }
  const clearBtn = root.querySelector('#psgClearCustom');
  if (clearBtn) {
    clearBtn.addEventListener('click', () => {
      psg.prefs.lastCustomText = '';
      psgSavePrefs(psg.prefs);
      psgRenderSetup();
    });
  }
  const chapSel = root.querySelector('#psgChapSelect');
  if (chapSel) {
    chapSel.addEventListener('change', () => {
      psg.prefs.chapterKey = chapSel.value;
      psgSavePrefs(psg.prefs);
      psgRenderSetup();
    });
  }
  const cntSeg = root.querySelector('#psgCountSeg');
  if (cntSeg) {
    cntSeg.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-count]');
      if (!b) return;
      psg.prefs.count = Number(b.getAttribute('data-count')) || 5;
      psgSavePrefs(psg.prefs);
      psgRenderSetup();
    });
  }
  const ordSeg = root.querySelector('#psgOrderSeg');
  if (ordSeg) {
    ordSeg.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-order]');
      if (!b) return;
      psg.prefs.order = b.getAttribute('data-order') === 'random' ? 'random' : 'seq';
      psgSavePrefs(psg.prefs);
      psgRenderSetup();
    });
  }
  const hintChk = root.querySelector('#psgHintCheck');
  if (hintChk) {
    hintChk.addEventListener('change', () => {
      psg.prefs.showHints = !!hintChk.checked;
      psgSavePrefs(psg.prefs);
    });
  }
  const startBtn = root.querySelector('#psgStartBtn');
  if (startBtn) {
    startBtn.addEventListener('click', () => {
      if (psg.prefs.source === 'custom') {
        const txt = (root.querySelector('#psgCustomInput') ? root.querySelector('#psgCustomInput').value : psg.prefs.lastCustomText) || '';
        startPassage(txt, { mode: psg.prefs.mode, source: 'custom', saveCustom: true });
      } else {
        const picked = psgPickChapterSentences(psg.prefs.chapterKey, psg.prefs.count, psg.prefs.order);
        if (!picked.sentences.length) {
          psgToast('当前章节没有可用英文例句，请切换章节或粘贴短文');
          return;
        }
        if (picked.sentences.length < psg.prefs.count) {
          psgToast('本章仅有 ' + picked.sentences.length + ' 条可用例句，已全部载入');
        }
        startPassage(picked.sentences, {
          mode: psg.prefs.mode,
          source: 'chapter',
          title: (picked.chapter ? picked.chapter.name : '当前章节') + ' · 例句成段',
        });
      }
    });
  }
}

/* ---------- 2) 段落跟打视图 ---------- */
function psgBuildTypingSpansHtml(fullText) {
  // 按单词分组包装，避免英文单词在行尾被腰斩，同时每字符保留精确索引
  let html = '';
  let i = 0;
  const n = fullText.length;
  while (i < n) {
    if (fullText[i] === ' ') {
      html += '<span class="psg-ch sp" data-i="' + i + '"> </span>';
      i++;
    } else {
      html += '<span class="psg-word">';
      while (i < n && fullText[i] !== ' ') {
        html += '<span class="psg-ch" data-i="' + i + '">' + psgEsc(fullText[i]) + '</span>';
        i++;
      }
      html += '</span>';
    }
  }
  html += '<span class="psg-end-caret hidden" id="psgEndCaret"></span>';
  return html;
}

function psgRenderTypingStage() {
  const run = psg.run;
  const viewMode = psg.prefs.viewWindow === 'full' ? 'full' : 'window3';

  let html = '<div class="psg-wrap"><div class="psg-card psg-stage">';
  html += '<div class="psg-progress-track"><div class="psg-progress-fill" id="psgProgFill"></div></div>';

  html += '<div class="psg-hud">' +
    '<div class="psg-stat"><b id="psgHudProg">0 / ' + run.fullText.length + '</b><span>字符进度</span></div>' +
    '<div class="psg-stat"><b id="psgHudWpm">0</b><span>实时 WPM</span></div>' +
    '<div class="psg-stat"><b id="psgHudAcc">100%</b><span>键位准确率</span></div>' +
    '<div class="psg-stat"><b id="psgHudTime">0:00</b><span>用时</span></div>' +
    '<div class="psg-hud-acts">' +
    '<div class="psg-seg" id="psgViewSeg">' +
    '<button type="button" data-vw="window3"' + (viewMode === 'window3' ? ' class="on"' : '') + '>3 行视窗</button>' +
    '<button type="button" data-vw="full"' + (viewMode === 'full' ? ' class="on"' : '') + '>全文</button>' +
    '</div>' +
    '<button type="button" class="psg-btn sm" id="psgSpeakCurBtn" title="朗读当前句 (Alt+S)">🔊 朗读本句</button>' +
    '<button type="button" class="psg-btn sm" id="psgRestartBtn">重打</button>' +
    '<button type="button" class="psg-btn sm" id="psgBackSetupBtn">换文本</button>' +
    '<button type="button" class="psg-btn sm" id="psgFinishBtn">结束</button>' +
    '</div></div>';

  html += '<div class="psg-typing-box" id="psgTypingBox">' +
    '<div class="psg-viewport ' + viewMode + '" id="psgViewport">' +
    '<div class="psg-flow" id="psgFlow">' + psgBuildTypingSpansHtml(run.fullText) + '</div>' +
    '</div>' +
    '<input type="text" class="psg-ghost" id="psgGhost" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="段落跟打输入框">' +
    '<div class="psg-focus-tip hidden" id="psgFocusTip">点击文本区继续跟打</div>' +
    '</div>';

  html += '<div class="psg-typing-warn" id="psgTypingWarn">' + psgEsc(run.endWarn || '') + '</div>';

  html += '<div class="psg-sent-bar" id="psgSentBar"></div>';

  html += '<div class="psg-keys">' +
    '<span><kbd>Backspace</kbd> 退格修正</span>' +
    '<span><kbd>Alt</kbd>+<kbd>S</kbd> 朗读当前句</span>' +
    '<span><kbd>Esc</kbd> 结束并查看小结</span>' +
    '<span>提示：点击下方句号胶囊可朗读任意单句</span>' +
    '</div>';

  html += '</div></div>';
  psg.host.innerHTML = html;

  // 缓存每个字符节点，实现 O(1) 实时标色与光标推进
  const flow = psg.host.querySelector('#psgFlow');
  psg.charEls = Array.from(flow.querySelectorAll('.psg-ch'));
  psgSyncTypingChars(0, run.fullText.length);
  psgRenderTypingSentBar();
  psgUpdateHud();
  psgBindTypingEvents();

  const ghostEl = psg.host.querySelector('#psgGhost');
  if (ghostEl) {
    ghostEl.value = run.typed;
    setTimeout(() => {
      if (psgIsVisible() && psg.phase === 'active') {
        ghostEl.focus({ preventScroll: true });
        psgScrollTypingViewport();
      }
    }, 20);
  }
}

function psgSyncTypingChars(fromIdx, toIdx) {
  const run = psg.run;
  if (!run || !psg.charEls.length) return;
  const full = run.fullText;
  const typed = run.typed;
  const start = Math.max(0, fromIdx);
  const end = Math.min(full.length, toIdx);
  const curPos = typed.length;

  for (let i = start; i < end; i++) {
    const el = psg.charEls[i];
    if (!el) continue;
    const targetCh = full[i];
    const isSpace = targetCh === ' ';
    let cls = 'psg-ch' + (isSpace ? ' sp' : '');
    if (i < curPos) {
      cls += typed[i] === targetCh ? ' ok' : ' bad';
    }
    if (i === curPos) cls += ' cur';
    el.className = cls;
  }
  // 确保新光标位也标上 .cur
  if (curPos < full.length && psg.charEls[curPos]) {
    const targetCh = full[curPos];
    psg.charEls[curPos].className = 'psg-ch' + (targetCh === ' ' ? ' sp' : '') + ' cur';
  }
  const endCaret = psg.host && psg.host.querySelector('#psgEndCaret');
  if (endCaret) endCaret.classList.toggle('hidden', curPos < full.length);

  psgScrollTypingViewport();
}

function psgScrollTypingViewport() {
  const run = psg.run;
  if (!run || !psg.host) return;
  const vp = psg.host.querySelector('#psgViewport');
  const flow = psg.host.querySelector('#psgFlow');
  if (!vp || !flow) return;

  const idx = Math.min(run.typed.length, Math.max(0, psg.charEls.length - 1));
  const activeEl = psg.charEls[idx];
  if (!activeEl) return;

  if (psg.prefs.viewWindow === 'full') {
    flow.style.transform = '';
    const elTop = activeEl.offsetTop;
    const elBottom = elTop + activeEl.offsetHeight;
    if (elTop < vp.scrollTop + 16) {
      vp.scrollTop = Math.max(0, elTop - 24);
    } else if (elBottom > vp.scrollTop + vp.clientHeight - 16) {
      vp.scrollTop = elBottom - vp.clientHeight + 28;
    }
    return;
  }

  // 3 行视窗：平滑将当前行保持在中行，保留 1 行上下文与 1 行前瞻
  const cs = window.getComputedStyle(flow);
  const lineH = parseFloat(cs.lineHeight) || 40;
  const activeTop = activeEl.offsetTop;
  const maxShift = Math.max(0, flow.scrollHeight - vp.clientHeight);
  const targetShift = Math.max(0, Math.min(maxShift, activeTop - lineH));
  flow.style.transform = 'translateY(' + (-Math.round(targetShift)) + 'px)';
}

function psgRenderTypingSentBar() {
  const run = psg.run;
  if (!run || !psg.host) return;
  const bar = psg.host.querySelector('#psgSentBar');
  if (!bar) return;
  const si = psgSentenceIndexAt(run, run.typed.length);
  run.activeSentIdx = si;
  const curSent = run.sentences[si] || run.sentences[0];

  let hintHtml = '';
  if (psg.prefs.showHints && (curSent.word || curSent.meaning || curSent.trans)) {
    hintHtml = '<span class="psg-sent-hint">';
    if (curSent.word) hintHtml += '<b>' + psgEsc(curSent.word) + '</b>';
    if (curSent.pos) hintHtml += '<i>' + psgEsc(curSent.pos) + '</i>';
    if (curSent.meaning) hintHtml += psgEsc(curSent.meaning);
    if (curSent.trans) hintHtml += (curSent.meaning ? ' · ' : '') + psgEsc(curSent.trans);
    hintHtml += '</span>';
  } else {
    hintHtml = '<span class="psg-sent-hint">' + psgEsc(run.title) + '</span>';
  }

  let pills = '<div class="psg-sent-pills">';
  run.sentences.forEach((s, idx) => {
    const r = run.ranges[idx];
    const done = run.typed.length >= r.end;
    const cls = 'psg-sent-pill' + (idx === si ? ' cur' : (done ? ' done' : ''));
    pills += '<button type="button" class="' + cls + '" data-speak-idx="' + idx + '" title="点击朗读第 ' + (idx + 1) + ' 句">🔊 ' + (idx + 1) + '</button>';
  });
  pills += '</div>';

  bar.innerHTML = '<span class="psg-sent-badge">第 ' + (si + 1) + ' / ' + run.sentences.length + ' 句</span>' + hintHtml + pills;
}

function psgBindTypingEvents() {
  const root = psg.host;
  const box = root.querySelector('#psgTypingBox');
  const ghostEl = root.querySelector('#psgGhost');
  const focusTip = root.querySelector('#psgFocusTip');

  const focusGhost = () => {
    if (!ghostEl) return;
    ghostEl.focus({ preventScroll: true });
    try {
      const len = ghostEl.value.length;
      ghostEl.setSelectionRange(len, len);
    } catch (e) { /* 忽略 */ }
  };

  if (box) {
    box.addEventListener('click', () => focusGhost());
  }

  if (ghostEl) {
    ghostEl.addEventListener('focus', () => {
      if (focusTip) focusTip.classList.add('hidden');
    });
    ghostEl.addEventListener('blur', () => {
      if (focusTip && psg.phase === 'active' && psg.run && psg.run.mode === 'typing') {
        focusTip.classList.remove('hidden');
      }
    });
    ghostEl.addEventListener('keydown', (e) => {
      // 禁用隐藏输入框内光标移动与全选，确保始终在末尾连续跟打/退格
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown' ||
          e.key === 'Home' || e.key === 'End' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a')) {
        e.preventDefault();
      }
    });
    ghostEl.addEventListener('paste', (e) => {
      e.preventDefault();
      psgToast('跟打模式下请直接敲击输入');
    });
    ghostEl.addEventListener('compositionstart', () => {
      psg.composing = true;
      psg.preComposeVal = psg.run ? psg.run.typed : '';
    });
    ghostEl.addEventListener('compositionend', () => {
      psg.composing = false;
      const keep = psg.run ? psg.run.typed : '';
      ghostEl.value = keep;
      setTimeout(() => {
        if (psg.run && ghostEl.isConnected) {
          ghostEl.value = psg.run.typed;
          focusGhost();
        }
        psgToast('检测到中文输入法，请切到英文');
      }, 0);
    });
    ghostEl.addEventListener('input', (e) => {
      const run = psg.run;
      if (!run || psg.phase !== 'active' || run.mode !== 'typing') { ghostEl.value = ''; return; }
      if (psg.composing || e.isComposing) return;

      let v = ghostEl.value.replace(/[\u00A0\u2000-\u200B\u202F\u205F\u3000]/g, ' ');
      // 若绕过 composition 事件进入中文字符，直接回退并提示
      if (PSG_CJK_RE.test(v)) {
        ghostEl.value = run.typed;
        psgToast('检测到中文输入法，请切到英文');
        return;
      }

      const maxLen = run.fullText.length;
      if (v.length > maxLen) v = v.slice(0, maxLen);
      if (v !== ghostEl.value) ghostEl.value = v;

      const prev = run.typed;
      const prevSentIdx = run.activeSentIdx;

      if (v.length < prev.length) {
        // 退格修正
        run.typed = v;
        run.lastHitAt = 0;
        run.endWarn = '';
        psgSyncTypingChars(v.length, prev.length + 1);
      } else if (v.length > prev.length) {
        const now = Date.now();
        if (!run.startedAt) run.startedAt = now;

        // 找到第一个差异位置（兼容极少数中间插入）
        let diffStart = prev.length;
        if (!v.startsWith(prev)) {
          diffStart = 0;
          while (diffStart < prev.length && diffStart < v.length && prev[diffStart] === v[diffStart]) diffStart++;
        }

        const singleAppend = v.startsWith(prev) && v.length === prev.length + 1;
        for (let j = diffStart; j < v.length; j++) {
          const targetCh = run.fullText[j];
          const ch = v[j];
          const hit = ch === targetCh;
          if (hit) run.keysOk++;
          else run.keysBad++;

          const ck = psgNormKey(ch);
          if (ck) {
            run.keyN[ck] = (run.keyN[ck] || 0) + 1;
            if (!hit) run.keyBad[ck] = (run.keyBad[ck] || 0) + 1;
            if (ck === 'space') run.spaceKeys++;
          }

          let dt = 0;
          if (singleAppend && hit && run.lastHitAt) {
            const d = now - run.lastHitAt;
            if (d >= 30 && d <= 1500) dt = d;
          }
          run.lastHitAt = hit ? now : 0;

          psgRecordTypingKey(targetCh, ch, hit, dt);
        }

        run.typed = v;
        psgSyncTypingChars(diffStart, v.length + 1);
      } else if (v !== prev) {
        // 等长替换兜底（极少见编辑场景）
        let diffStart = 0;
        while (diffStart < v.length && prev[diffStart] === v[diffStart]) diffStart++;
        run.typed = v;
        psgSyncTypingChars(diffStart, v.length + 1);
      }

      const newSentIdx = psgSentenceIndexAt(run, run.typed.length);
      if (newSentIdx !== prevSentIdx) {
        psgRenderTypingSentBar();
        psgFlushKeySave();
      }
      psgUpdateHud();

      // 检查是否敲到段落末尾
      if (run.typed.length >= run.fullText.length) {
        const lastIdx = run.fullText.length - 1;
        if (run.typed[lastIdx] === run.fullText[lastIdx]) {
          psgFinishRun();
        } else {
          run.endWarn = '最后一个字符有误：可按 Backspace 退格修正，或按 Enter 直接结束查看小结';
          const wEl = root.querySelector('#psgTypingWarn');
          if (wEl) wEl.textContent = run.endWarn;
        }
      } else if (run.endWarn) {
        run.endWarn = '';
        const wEl = root.querySelector('#psgTypingWarn');
        if (wEl) wEl.textContent = '';
      }
    });
  }

  const vwSeg = root.querySelector('#psgViewSeg');
  if (vwSeg) {
    vwSeg.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-vw]');
      if (!b) return;
      psg.prefs.viewWindow = b.getAttribute('data-vw') === 'full' ? 'full' : 'window3';
      psgSavePrefs(psg.prefs);
      vwSeg.querySelectorAll('button').forEach((btn) => btn.classList.toggle('on', btn === b));
      const vp = root.querySelector('#psgViewport');
      if (vp) {
        vp.classList.toggle('window3', psg.prefs.viewWindow === 'window3');
        vp.classList.toggle('full', psg.prefs.viewWindow === 'full');
      }
      psgScrollTypingViewport();
      focusGhost();
    });
  }

  const speakBtn = root.querySelector('#psgSpeakCurBtn');
  if (speakBtn) {
    speakBtn.addEventListener('click', () => {
      const run = psg.run;
      if (!run) return;
      const cur = run.sentences[run.activeSentIdx] || run.sentences[0];
      if (cur) psgSpeakSentence(cur.text, psg.prefs.rate);
      focusGhost();
    });
  }

  const sentBar = root.querySelector('#psgSentBar');
  if (sentBar) {
    sentBar.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-speak-idx]');
      if (!b || !psg.run) return;
      const idx = Number(b.getAttribute('data-speak-idx'));
      const item = psg.run.sentences[idx];
      if (item) psgSpeakSentence(item.text, psg.prefs.rate);
      focusGhost();
    });
  }

  const restartBtn = root.querySelector('#psgRestartBtn');
  if (restartBtn) {
    restartBtn.addEventListener('click', () => {
      if (!psg.run) return;
      startPassage(psg.run.sentences, { mode: 'typing', source: psg.run.source, title: psg.run.title, saveCustom: false });
    });
  }
  const backBtn = root.querySelector('#psgBackSetupBtn');
  if (backBtn) {
    backBtn.addEventListener('click', () => {
      cleanupPassage();
      psg.phase = 'setup';
      psgRenderSetup();
    });
  }
  const finishBtn = root.querySelector('#psgFinishBtn');
  if (finishBtn) {
    finishBtn.addEventListener('click', () => psgFinishRun());
  }
}

/* ---------- 3) 逐句听写视图 ---------- */
function psgSpeakCurrentDictation() {
  const run = psg.run;
  if (!run || run.mode !== 'dictation') return;
  const cur = run.sentences[run.sentIdx];
  if (!cur) return;
  psgPreloadAhead(run, run.sentIdx);
  const spk = psg.host && psg.host.querySelector('#psgDictSpeaker');
  if (spk) spk.classList.add('speaking');
  psgSpeakSentence(cur.text, psg.prefs.rate, () => {
    const s2 = psg.host && psg.host.querySelector('#psgDictSpeaker');
    if (s2) s2.classList.remove('speaking');
  });
}

function psgRenderDiffTokensHtml(diff) {
  return diff.ops.map((op) => {
    if (op.type === 'ok') return '<span class="psg-tok ok">' + psgEsc(op.ref) + '</span>';
    if (op.type === 'miss') return '<span class="psg-tok miss" title="漏词">+ ' + psgEsc(op.ref) + '</span>';
    if (op.type === 'extra') return '<span class="psg-tok extra" title="多词">' + psgEsc(op.hyp) + '</span>';
    return '<span class="psg-tok sub" title="拼写有误"><del>' + psgEsc(op.hyp) + '</del><span>→</span><ins>' + psgEsc(op.ref) + '</ins></span>';
  }).join('');
}

function psgRenderDictationStage() {
  const run = psg.run;
  const cur = run.sentences[run.sentIdx] || run.sentences[0];
  const refWords = psgTokenizeWords(cur.text);
  const isChecked = run.dictState === 'checked';
  const rates = [0.8, 0.9, 1.0, 1.15];

  let html = '<div class="psg-wrap"><div class="psg-card psg-stage">';
  html += '<div class="psg-progress-track"><div class="psg-progress-fill" id="psgProgFill"></div></div>';

  html += '<div class="psg-hud">' +
    '<div class="psg-stat"><b id="psgHudProg">' + (run.sentIdx + 1) + ' / ' + run.sentences.length + '</b><span>当前句</span></div>' +
    '<div class="psg-stat"><b id="psgHudAcc">—</b><span>平均词准确率</span></div>' +
    '<div class="psg-stat"><b id="psgHudHints">' + run.dictHints + '</b><span>提示词数</span></div>' +
    '<div class="psg-stat"><b id="psgHudTime">0:00</b><span>用时</span></div>' +
    '<div class="psg-hud-acts">' +
    '<button type="button" class="psg-btn sm" id="psgBackSetupBtn">换文本</button>' +
    '<button type="button" class="psg-btn sm" id="psgFinishBtn">结束</button>' +
    '</div></div>';

  html += '<div class="psg-dict-center">';
  html += '<button type="button" class="psg-dict-speaker" id="psgDictSpeaker" title="重播本句 (Alt+S)">🔊</button>';

  html += '<div class="psg-dict-meta">' +
    '<span>听写第 <b>' + (run.sentIdx + 1) + '</b> / ' + run.sentences.length + ' 句 · 共 ' + refWords.length + ' 词</span>' +
    '<span class="psg-rate-group" id="psgRateGroup">' +
    rates.map((r) => '<button type="button" class="psg-rate-btn' + (Math.abs(psg.prefs.rate - r) < 0.02 ? ' on' : '') + '" data-rate="' + r + '">' + r + '×</button>').join('') +
    '</span></div>';

  // 听写阶段只展示中文释义线索（不泄露英文原文或出处词）
  if (psg.prefs.showHints && (cur.meaning || cur.trans)) {
    const clue = cur.trans ? cur.trans : ('相关释义：' + cur.meaning);
    html += '<div class="psg-dict-hint-box">中文线索：' + psgEsc(clue) + '</div>';
  }

  html += '<textarea class="psg-dict-input" id="psgDictInput" placeholder="听完后直接输入整句英文（Alt+S 重播 · Tab 提示当前词 · Enter 提交核对）"' +
    (isChecked ? ' disabled' : '') + '>' + psgEsc(run.dictTyped) + '</textarea>';

  if (!isChecked) {
    html += '<div class="psg-dict-actions">' +
      '<button type="button" class="psg-btn" id="psgDictReplayBtn">🔊 重播 (Alt+S)</button>' +
      '<button type="button" class="psg-btn" id="psgDictHintBtn">💡 提示当前词 (Tab)</button>' +
      '<button type="button" class="psg-btn primary" id="psgDictSubmitBtn">提交核对 (Enter)</button>' +
      '</div>';
  } else if (run.dictDiff) {
    const d = run.dictDiff;
    const vCls = d.perfect ? 'ok' : (d.acc >= 70 ? 'warn' : 'bad');
    const vTxt = d.perfect ? '全对！100%' : ('词准确率 ' + d.acc + '%（对 ' + d.matched + ' / ' + d.totalRef + ' 词）');
    const isLast = run.sentIdx + 1 >= run.sentences.length;

    html += '<div class="psg-diff-card">' +
      '<div class="psg-diff-head"><span class="psg-verdict ' + vCls + '">' + vTxt + '</span>' +
      '<div class="psg-diff-legend"><span>绿色=正确</span><span>删除线→绿色=拼写差异</span><span>虚线=漏词</span><span>红删除线=多词</span></div></div>' +
      '<div class="psg-diff-tokens">' + psgRenderDiffTokensHtml(d) + '</div>' +
      '<div class="psg-diff-ref">' +
      '<div class="en">原句：' + psgEsc(cur.text) + '</div>' +
      ((cur.word || cur.meaning || cur.trans)
        ? '<div>' + (cur.word ? '<b>' + psgEsc(cur.word) + '</b> ' : '') +
          (cur.pos ? '<i>' + psgEsc(cur.pos) + '</i> ' : '') +
          psgEsc(cur.meaning) + (cur.trans ? ' · ' + psgEsc(cur.trans) : '') + '</div>'
        : '') +
      '</div></div>';

    html += '<div class="psg-dict-actions">' +
      '<button type="button" class="psg-btn" id="psgDictReplayBtn">🔊 重听原句 (Alt+S)</button>' +
      '<button type="button" class="psg-btn" id="psgDictRetryBtn">再听写一遍</button>' +
      '<button type="button" class="psg-btn primary" id="psgDictNextBtn">' + (isLast ? '查看小结 (Enter)' : '下一句 (Enter)') + '</button>' +
      '</div>';
  }

  html += '</div>';

  html += '<div class="psg-keys">' +
    '<span><kbd>Alt</kbd>+<kbd>S</kbd> 重播本句</span>' +
    '<span><kbd>Tab</kbd> 提示当前词</span>' +
    '<span><kbd>Enter</kbd> ' + (isChecked ? '下一句' : '提交核对') + '</span>' +
    '<span><kbd>Esc</kbd> 结束并查看小结</span>' +
    '</div>';

  html += '</div></div>';
  psg.host.innerHTML = html;
  psgUpdateHud();
  psgBindDictationEvents();

  if (!isChecked) {
    const inp = psg.host.querySelector('#psgDictInput');
    if (inp) {
      setTimeout(() => {
        if (psgIsVisible() && psg.phase === 'active') {
          inp.focus({ preventScroll: true });
          try {
            const len = inp.value.length;
            inp.setSelectionRange(len, len);
          } catch (e) { /* 忽略 */ }
        }
      }, 20);
    }
  }
}

function psgDictationHintWord() {
  const run = psg.run;
  if (!run || run.mode !== 'dictation' || run.dictState !== 'typing') return;
  const cur = run.sentences[run.sentIdx];
  if (!cur) return;
  const refWords = psgTokenizeWords(cur.text);
  if (!refWords.length) return;

  const typedWords = psgTokenizeWords(run.dictTyped);
  let k = 0;
  while (k < typedWords.length && k < refWords.length && psgWordCore(typedWords[k]) === psgWordCore(refWords[k])) {
    k++;
  }
  if (k >= refWords.length) {
    psgToast('整句单词已基本完整，按 Enter 提交核对');
    return;
  }

  const nextPrefix = refWords.slice(0, k + 1).join(' ') + (k + 1 < refWords.length ? ' ' : '');
  run.dictTyped = nextPrefix;
  run.dictHints++;
  run.dictSentHints++;
  if (!run.startedAt) run.startedAt = Date.now();

  const inp = psg.host && psg.host.querySelector('#psgDictInput');
  if (inp) {
    inp.value = nextPrefix;
    inp.focus({ preventScroll: true });
    try { inp.setSelectionRange(nextPrefix.length, nextPrefix.length); } catch (e) { /* 忽略 */ }
  }
  psgUpdateHud();
  psgToast('已提示第 ' + (k + 1) + ' 词：' + refWords[k]);
}

function psgSubmitDictation() {
  const run = psg.run;
  if (!run || run.mode !== 'dictation') return;
  if (run.dictState === 'checked') {
    psgNextDictation();
    return;
  }
  const cur = run.sentences[run.sentIdx];
  if (!cur) return;
  const inp = psg.host && psg.host.querySelector('#psgDictInput');
  if (inp) run.dictTyped = inp.value;

  if (run.startedAt) {
    run.accumMs += Math.max(0, Date.now() - run.startedAt);
    run.startedAt = 0;
  }
  const diff = psgDiffWords(cur.text, run.dictTyped);
  run.dictDiff = diff;
  run.dictState = 'checked';
  run.dictResults[run.sentIdx] = {
    idx: run.sentIdx,
    sentence: cur,
    typed: run.dictTyped,
    diff: diff,
    hints: run.dictSentHints,
  };
  psgRenderDictationStage();
}

function psgNextDictation() {
  const run = psg.run;
  if (!run || run.mode !== 'dictation') return;
  if (run.sentIdx + 1 >= run.sentences.length) {
    psgFinishRun();
    return;
  }
  run.sentIdx++;
  run.dictState = 'typing';
  run.dictTyped = '';
  run.dictDiff = null;
  run.dictSentHints = 0;
  psgRenderDictationStage();
  setTimeout(() => {
    if (psg.run && psg.phase === 'active' && psg.run.mode === 'dictation' && psgIsVisible()) {
      psgSpeakCurrentDictation();
    }
  }, 100);
}

function psgRetryDictationSentence() {
  const run = psg.run;
  if (!run || run.mode !== 'dictation') return;
  run.dictState = 'typing';
  run.dictTyped = '';
  run.dictDiff = null;
  run.dictSentHints = 0;
  psgRenderDictationStage();
  psgSpeakCurrentDictation();
}

function psgBindDictationEvents() {
  const root = psg.host;
  const inp = root.querySelector('#psgDictInput');
  const spk = root.querySelector('#psgDictSpeaker');

  if (spk) {
    spk.addEventListener('click', () => {
      psgSpeakCurrentDictation();
      if (inp && !inp.disabled) inp.focus({ preventScroll: true });
    });
  }

  const rateGroup = root.querySelector('#psgRateGroup');
  if (rateGroup) {
    rateGroup.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-rate]');
      if (!b) return;
      psg.prefs.rate = Number(b.getAttribute('data-rate')) || 1.0;
      psgSavePrefs(psg.prefs);
      rateGroup.querySelectorAll('button').forEach((btn) => btn.classList.toggle('on', btn === b));
      psgSpeakCurrentDictation();
      if (inp && !inp.disabled) inp.focus({ preventScroll: true });
    });
  }

  if (inp) {
    inp.addEventListener('compositionstart', () => {
      psg.composing = true;
      psg.preComposeVal = psg.run ? psg.run.dictTyped : '';
    });
    inp.addEventListener('compositionend', () => {
      psg.composing = false;
      const keep = psg.run ? psg.run.dictTyped : '';
      inp.value = keep;
      setTimeout(() => {
        if (psg.run && inp.isConnected) {
          inp.value = psg.run.dictTyped;
          inp.focus({ preventScroll: true });
        }
        psgToast('检测到中文输入法，请切到英文');
      }, 0);
    });
    inp.addEventListener('input', (e) => {
      const run = psg.run;
      if (!run || run.dictState !== 'typing') return;
      if (psg.composing || e.isComposing) return;
      let v = inp.value.replace(/\r?\n/g, ' ').replace(/[\u00A0\u3000]/g, ' ');
      if (PSG_CJK_RE.test(v)) {
        inp.value = run.dictTyped;
        psgToast('检测到中文输入法，请切到英文');
        return;
      }
      if (v !== inp.value) inp.value = v;
      if (!run.startedAt && v.trim().length > 0) run.startedAt = Date.now();
      run.dictTyped = v;
    });
  }

  const replayBtn = root.querySelector('#psgDictReplayBtn');
  if (replayBtn) {
    replayBtn.addEventListener('click', () => {
      psgSpeakCurrentDictation();
      if (inp && !inp.disabled) inp.focus({ preventScroll: true });
    });
  }
  const hintBtn = root.querySelector('#psgDictHintBtn');
  if (hintBtn) hintBtn.addEventListener('click', psgDictationHintWord);
  const submitBtn = root.querySelector('#psgDictSubmitBtn');
  if (submitBtn) submitBtn.addEventListener('click', psgSubmitDictation);
  const retryBtn = root.querySelector('#psgDictRetryBtn');
  if (retryBtn) retryBtn.addEventListener('click', psgRetryDictationSentence);
  const nextBtn = root.querySelector('#psgDictNextBtn');
  if (nextBtn) nextBtn.addEventListener('click', psgNextDictation);

  const backBtn = root.querySelector('#psgBackSetupBtn');
  if (backBtn) {
    backBtn.addEventListener('click', () => {
      cleanupPassage();
      psg.phase = 'setup';
      psgRenderSetup();
    });
  }
  const finishBtn = root.querySelector('#psgFinishBtn');
  if (finishBtn) finishBtn.addEventListener('click', () => psgFinishRun());
}

/* ---------- HUD 刷新 ---------- */
function psgUpdateHud() {
  const run = psg.run;
  if (!run || !psg.host) return;
  const ms = psgElapsedMs(run);
  const timeEl = psg.host.querySelector('#psgHudTime');
  if (timeEl) timeEl.textContent = psgFmtTime(ms);

  const fillEl = psg.host.querySelector('#psgProgFill');
  if (run.mode === 'typing') {
    const totalLen = Math.max(1, run.fullText.length);
    const doneLen = run.typed.length;
    const pct = Math.min(100, Math.round((doneLen / totalLen) * 100));
    if (fillEl) fillEl.style.width = pct + '%';

    let correctNow = 0;
    for (let i = 0; i < doneLen; i++) {
      if (run.typed[i] === run.fullText[i]) correctNow++;
    }
    const wpm = ms > 1000 ? Math.round((correctNow / 5) / (ms / 60000)) : 0;
    const totalKeys = run.keysOk + run.keysBad;
    const acc = totalKeys ? Math.round((run.keysOk / totalKeys) * 100) : 100;

    const progEl = psg.host.querySelector('#psgHudProg');
    const wpmEl = psg.host.querySelector('#psgHudWpm');
    const accEl = psg.host.querySelector('#psgHudAcc');
    if (progEl) progEl.textContent = doneLen + ' / ' + run.fullText.length;
    if (wpmEl) wpmEl.textContent = String(wpm);
    if (accEl) accEl.textContent = acc + '%';
  } else {
    const doneCnt = run.dictResults.filter(Boolean).length;
    const pct = Math.min(100, Math.round((doneCnt / Math.max(1, run.sentences.length)) * 100));
    if (fillEl) fillEl.style.width = pct + '%';
    const accEl = psg.host.querySelector('#psgHudAcc');
    const hintEl = psg.host.querySelector('#psgHudHints');
    if (accEl) {
      if (doneCnt) {
        const avg = Math.round(run.dictResults.filter(Boolean).reduce((a, r) => a + r.diff.acc, 0) / doneCnt);
        accEl.textContent = avg + '%';
      } else {
        accEl.textContent = '—';
      }
    }
    if (hintEl) hintEl.textContent = String(run.dictHints);
  }
}

/* ---------- 4) 结束与小结页面 ---------- */
function psgFinishRun() {
  const run = psg.run;
  if (!run) return;
  if (run.startedAt) {
    run.accumMs += Math.max(0, Date.now() - run.startedAt);
    run.startedAt = 0;
  }
  psgStopTimers();
  psgStopSpeech();
  psgFlushKeySave();
  psg.phase = 'summary';
  psgRenderSummary();
}

function psgRenderSummary() {
  const run = psg.run;
  if (!run || !psg.host) return;
  const ms = psgElapsedMs(run);

  let html = '<div class="psg-wrap"><div class="psg-card psg-summary">';
  if (run.mode === 'typing') {
    let correctNow = 0;
    for (let i = 0; i < run.typed.length; i++) {
      if (run.typed[i] === run.fullText[i]) correctNow++;
    }
    const totalKeys = run.keysOk + run.keysBad;
    const acc = totalKeys ? Math.round((run.keysOk / totalKeys) * 100) : 100;
    const wpm = ms > 1000 ? Math.round((correctNow / 5) / (ms / 60000)) : 0;
    const topBad = Object.keys(run.keyBad || {})
      .sort((a, b) => run.keyBad[b] - run.keyBad[a] || (run.keyN[b] || 0) - (run.keyN[a] || 0))
      .slice(0, 3);

    html += '<h2>段落跟打完成</h2>' +
      '<div class="psg-sub">' + psgEsc(run.title) + ' · 共 ' + run.sentences.length + ' 句</div>' +
      '<div class="psg-sum-grid">' +
      '<div class="psg-sum-cell"><b>' + wpm + '</b><span>WPM</span></div>' +
      '<div class="psg-sum-cell"><b>' + acc + '%</b><span>键位准确率</span></div>' +
      '<div class="psg-sum-cell"><b>' + run.typed.length + ' / ' + run.fullText.length + '</b><span>完成字符</span></div>' +
      '<div class="psg-sum-cell"><b>' + psgFmtTime(ms) + '</b><span>用时</span></div>' +
      '</div>';

    if (typeof recordKey === 'function' && totalKeys > 0) {
      html += '<div class="psg-sum-note">本次跟打已累加 <b>' + totalKeys + '</b> 次击键（含空格键 <b>' + run.spaceKeys + '</b> 次）至按键统计，不改动单词学习进度与错词本。</div>';
    }
    if (topBad.length) {
      html += '<div class="psg-sum-note">本轮易错键：' +
        topBad.map((k) => (k === 'space' ? '空格' : k) + ' ' + run.keyBad[k] + ' 次').join('、') + '</div>';
    }

    html += '<div class="psg-sum-acts">' +
      '<button type="button" class="psg-btn primary" id="psgSumAgain">再打一遍</button>' +
      '<button type="button" class="psg-btn" id="psgSumSwitchMode">切到逐句听写</button>' +
      '<button type="button" class="psg-btn" id="psgSumBack">换一段文本</button>' +
      '</div>';
  } else {
    const doneList = run.dictResults.filter(Boolean);
    const perfectCnt = doneList.filter((r) => r.diff.perfect).length;
    const avgAcc = doneList.length
      ? Math.round(doneList.reduce((a, r) => a + r.diff.acc, 0) / doneList.length)
      : 0;
    const imperfect = doneList.filter((r) => !r.diff.perfect).map((r) => r.sentence);

    html += '<h2>逐句听写完成</h2>' +
      '<div class="psg-sub">' + psgEsc(run.title) + ' · 完成 ' + doneList.length + ' / ' + run.sentences.length + ' 句（不影响单词进度与错词本）</div>' +
      '<div class="psg-sum-grid">' +
      '<div class="psg-sum-cell"><b>' + perfectCnt + ' / ' + doneList.length + '</b><span>整句全对</span></div>' +
      '<div class="psg-sum-cell"><b>' + avgAcc + '%</b><span>平均词准确率</span></div>' +
      '<div class="psg-sum-cell"><b>' + run.dictHints + '</b><span>提示词数</span></div>' +
      '<div class="psg-sum-cell"><b>' + psgFmtTime(ms) + '</b><span>用时</span></div>' +
      '</div>';

    if (doneList.length) {
      html += '<div class="psg-sum-review" id="psgSumReview">';
      doneList.forEach((r) => {
        const cls = r.diff.perfect ? 'ok' : (r.diff.acc >= 70 ? 'warn' : 'bad');
        html += '<div class="psg-sum-row">' +
          '<div class="psg-sum-row-head">' +
          '<span>第 ' + (r.idx + 1) + ' 句 · <span class="psg-verdict ' + cls + '">' + (r.diff.perfect ? '全对' : r.diff.acc + '%') + '</span></span>' +
          '<button type="button" class="psg-btn sm" data-sum-speak="' + r.idx + '">🔊 朗读</button>' +
          '</div>' +
          '<div class="psg-diff-tokens">' + psgRenderDiffTokensHtml(r.diff) + '</div>' +
          '</div>';
      });
      html += '</div>';
    }

    html += '<div class="psg-sum-acts">' +
      (imperfect.length ? '<button type="button" class="psg-btn primary" id="psgSumRetryWrong">重练未全对的 ' + imperfect.length + ' 句</button>' : '') +
      '<button type="button" class="psg-btn' + (imperfect.length ? '' : ' primary') + '" id="psgSumAgain">再来一轮</button>' +
      '<button type="button" class="psg-btn" id="psgSumSwitchMode">切到段落跟打</button>' +
      '<button type="button" class="psg-btn" id="psgSumBack">换一段文本</button>' +
      '</div>';
  }
  html += '</div></div>';
  psg.host.innerHTML = html;

  const againBtn = psg.host.querySelector('#psgSumAgain');
  if (againBtn) {
    againBtn.addEventListener('click', () => {
      startPassage(run.sentences, { mode: run.mode, source: run.source, title: run.title, saveCustom: false });
    });
  }
  const switchBtn = psg.host.querySelector('#psgSumSwitchMode');
  if (switchBtn) {
    switchBtn.addEventListener('click', () => {
      const nextMode = run.mode === 'typing' ? 'dictation' : 'typing';
      startPassage(run.sentences, { mode: nextMode, source: run.source, title: run.title, saveCustom: false });
    });
  }
  const retryWrongBtn = psg.host.querySelector('#psgSumRetryWrong');
  if (retryWrongBtn) {
    retryWrongBtn.addEventListener('click', () => {
      const imperfect = run.dictResults.filter((r) => r && !r.diff.perfect).map((r) => r.sentence);
      if (imperfect.length) {
        startPassage(imperfect, { mode: 'dictation', source: run.source, title: run.title + '（复练）', saveCustom: false });
      }
    });
  }
  const backBtn = psg.host.querySelector('#psgSumBack');
  if (backBtn) {
    backBtn.addEventListener('click', () => {
      cleanupPassage();
      psg.phase = 'setup';
      psgRenderSetup();
    });
  }
  const rev = psg.host.querySelector('#psgSumReview');
  if (rev) {
    rev.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-sum-speak]');
      if (!b) return;
      const idx = Number(b.getAttribute('data-sum-speak'));
      const item = run.sentences[idx];
      if (item) psgSpeakSentence(item.text, psg.prefs.rate);
    });
  }
}

/* ---------- 全局快捷键（捕获阶段拦截，避免与单词练习串键） ---------- */
function psgOnKeyDown(e) {
  if (!psgIsVisible()) return;
  if (typeof modalOpen === 'function' && modalOpen()) return;

  // 在段落页的准备/小结阶段，避免按键泄漏到后台未结束的单词练习 session
  if (psg.phase !== 'active' || !psg.run) {
    const t = e.target;
    if (t === document.body || t === document.documentElement) {
      if (e.key === 'Tab' || e.key === 'Enter' || e.key === 'Escape' ||
          (e.altKey && e.code === 'KeyS') || (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey)) {
        e.stopImmediatePropagation();
      }
    }
    return;
  }

  const run = psg.run;
  const ae = document.activeElement;
  const inOtherField = !!ae && psg.host && !psg.host.contains(ae) &&
    ['INPUT', 'SELECT', 'TEXTAREA'].indexOf(ae.tagName) >= 0;
  if (inOtherField) return;

  // Alt+S / Ctrl+Space：重播当前句
  if ((e.altKey && e.code === 'KeyS') || ((e.ctrlKey || e.metaKey) && e.code === 'Space')) {
    e.preventDefault();
    e.stopImmediatePropagation();
    if (run.mode === 'dictation') {
      psgSpeakCurrentDictation();
    } else {
      const cur = run.sentences[run.activeSentIdx] || run.sentences[0];
      if (cur) psgSpeakSentence(cur.text, psg.prefs.rate);
    }
    return;
  }

  // Esc：结束本轮进入小结
  if (e.key === 'Escape') {
    e.preventDefault();
    e.stopImmediatePropagation();
    psgFinishRun();
    return;
  }

  if (run.mode === 'dictation') {
    if (e.key === 'Tab') {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (run.dictState === 'typing') psgDictationHintWord();
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      if (psg.composing || e.isComposing) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      psgSubmitDictation();
      return;
    }
    // 听写态输入时保持原生 textarea 输入，但阻止冒泡到单词练习的全局监听
    return;
  }

  // 段落跟打模式
  if (run.mode === 'typing') {
    if (e.key === 'Enter' && run.typed.length >= run.fullText.length) {
      e.preventDefault();
      e.stopImmediatePropagation();
      psgFinishRun();
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    const ghostEl = psg.host && psg.host.querySelector('#psgGhost');
    if (ghostEl && ae !== ghostEl) {
      if (e.key === 'Backspace' || (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey)) {
        ghostEl.focus({ preventScroll: true });
        try {
          const len = ghostEl.value.length;
          ghostEl.setSelectionRange(len, len);
        } catch (err) { /* 忽略 */ }
      }
    }
    // 防止后台未结束的单词 session 抢走按键
    if (e.key === 'Enter' || e.key === 'Backspace' || (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey)) {
      e.stopImmediatePropagation();
    }
  }
}

function psgBindGlobalListeners() {
  if (!psg.keyBound) {
    document.addEventListener('keydown', psgOnKeyDown, true);
    psg.keyBound = true;
  }
  if (psg.host && !psg.host.__psgBubbleBound) {
    // 在容器冒泡层隔离按键，防止事件冒泡到 document 被后台单词练习截获
    psg.host.addEventListener('keydown', (e) => {
      if (!psgIsVisible()) return;
      if (typeof modalOpen === 'function' && modalOpen()) return;
      if (e.altKey && (e.code === 'KeyT' || e.code === 'KeyH')) return;
      e.stopPropagation();
    });
    psg.host.__psgBubbleBound = true;
  }
  if (!psg.resizeBound) {
    window.addEventListener('resize', () => {
      if (psg.phase === 'active' && psg.run && psg.run.mode === 'typing' && psgIsVisible()) {
        psgScrollTypingViewport();
      }
    });
    window.addEventListener('beforeunload', psgFlushKeySave);
    psg.resizeBound = true;
  }
}

/* ---------- 自动挂载默认 #view-passage（切离自动清理，切入自动渲染） ---------- */
function psgAutoMount() {
  const viewEl = document.getElementById('view-passage');
  const bodyEl = document.getElementById('passageBody');
  if (!viewEl || !bodyEl) return;

  psgBindGlobalListeners();
  let wasActive = viewEl.classList.contains('active');
  if (wasActive) renderPassageView(bodyEl);

  if (typeof MutationObserver !== 'undefined') {
    psg.observer = new MutationObserver(() => {
      const nowActive = viewEl.classList.contains('active');
      if (nowActive && !wasActive) {
        wasActive = true;
        renderPassageView(bodyEl);
      } else if (!nowActive && wasActive) {
        wasActive = false;
        cleanupPassage();
      }
    });
    psg.observer.observe(viewEl, { attributes: true, attributeFilter: ['class'] });
  }
}

function psgGetSnapshot() {
  return {
    phase: psg.phase,
    prefs: Object.assign({}, psg.prefs),
    run: psg.run ? {
      mode: psg.run.mode,
      source: psg.run.source,
      title: psg.run.title,
      sentenceCount: psg.run.sentences.length,
      typedLen: psg.run.typed.length,
      fullLen: psg.run.fullText.length,
      keysOk: psg.run.keysOk,
      keysBad: psg.run.keysBad,
      spaceKeys: psg.run.spaceKeys,
      sentIdx: psg.run.sentIdx,
      dictState: psg.run.dictState,
      dictHints: psg.run.dictHints,
      dictDone: psg.run.dictResults.filter(Boolean).length,
    } : null,
  };
}

/* ---------- 对外暴露干净接口 ---------- */
if (typeof window !== 'undefined') {
  window.renderPassageView = renderPassageView;
  window.startPassage = startPassage;
  window.WC_PASSAGE = {
    renderPassageView: renderPassageView,
    startPassage: startPassage,
    cleanup: cleanupPassage,
    getState: psgGetSnapshot,
    normalizeText: psgNormalizeRaw,
    splitSentences: psgSplitSentences,
    diffWords: psgDiffWords,
  };
}

psgAutoMount();
