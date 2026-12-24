/* ============================================================
 * wordclack · 间隔重复（SM-2 SRS）与热力弱键反哺出题纯逻辑模块
 * 仅做纯键位诊断与选词，严禁引入任何手指/左右手推断层。
 * 注意：srsNormalizeProgress 会被 app-core.js 顶层 loadState() 调用，
 * 因此内部不依赖本文件顶层 const，避免 TDZ。
 * ============================================================ */

/* ---------- 1. 间隔重复（SM-2 SRS） ---------- */
function srsRoundEf(v) {
  const n = Number(v);
  const clamped = isFinite(n) && n > 0 ? Math.min(3.0, Math.max(1.3, n)) : 2.5;
  return Math.round(clamped * 100) / 100;
}

/* 清洗单条 progress 的 SRS 字段，并对老数据（s >= 1 && t > 0 && !due）平滑推算 */
function srsNormalizeProgress(p) {
  if (!p || typeof p !== 'object') return;
  const DAY_MS = 86400000;
  const MAX_IVL = 180;
  const int0 = (v) => {
    const n = Number(v);
    return isFinite(n) && n >= 0 ? Math.floor(n) : 0;
  };
  const rawDue = Number(p.due);
  const hasDue = isFinite(rawDue) && rawDue > 0;
  if (hasDue) {
    p.due = Math.floor(rawDue);
    p.ivl = Math.min(MAX_IVL, int0(p.ivl));
    p.reps = int0(p.reps);
    p.ef = srsRoundEf(p.ef);
  } else if (p.s >= 1 && p.t > 0) {
    // 老备份平滑升级：s === 1 → 1 天，s >= 2 → 6 天
    const ivl = p.s === 1 ? 1 : 6;
    p.ivl = ivl;
    p.reps = p.s === 1 ? 1 : Math.max(2, int0(p.reps));
    p.ef = srsRoundEf(p.ef);
    p.due = p.t + ivl * DAY_MS;
  } else {
    if (p.due != null) delete p.due;
    if (p.ivl != null) {
      const iv = Math.min(MAX_IVL, int0(p.ivl));
      if (iv > 0) p.ivl = iv; else delete p.ivl;
    }
    if (p.reps != null) {
      const rp = int0(p.reps);
      if (rp > 0) p.reps = rp; else delete p.reps;
    }
    if (p.ef != null) {
      const efNum = Number(p.ef);
      if (isFinite(efNum) && efNum > 0) p.ef = srsRoundEf(efNum);
      else delete p.ef;
    }
  }
}

function srsSnapshot(rec) {
  const r = rec && typeof rec === 'object' ? rec : {};
  const reps = Math.max(0, Math.floor(Number(r.reps) || 0));
  const ivl = Math.min(180, Math.max(0, Math.floor(Number(r.ivl) || 0)));
  const due = Math.max(0, Math.floor(Number(r.due) || 0));
  const ef = srsRoundEf(r.ef);
  return { reps: reps, ivl: ivl, ef: ef, due: due };
}

/* 基于 prev 快照按评分 q（1–4）纯函数计算下一周期，天然幂等 */
function srsCompute(prev, q, nowMs) {
  const DAY_MS = 86400000;
  const AGAIN_MS = 10 * 60 * 1000;
  const MAX_IVL = 180;
  const now = nowMs != null ? nowMs : Date.now();
  const base = srsSnapshot(prev);
  const rating = Number(q);
  let reps, ivl, ef, due;

  if (rating === 1) {
    // 1 完全不会（以及答错/跳过/提示默认重置）
    reps = 0;
    ivl = 0;
    ef = srsRoundEf(base.ef - 0.2);
    due = now + AGAIN_MS;
  } else if (rating === 2) {
    // 2 很生疏
    reps = Math.max(1, base.reps);
    ivl = Math.min(MAX_IVL, Math.max(1, Math.round((base.ivl || 1) * 0.6)));
    ef = srsRoundEf(base.ef - 0.15);
    due = now + ivl * DAY_MS;
  } else if (rating === 4) {
    // 4 记住了
    reps = base.reps + 1;
    ivl = base.reps === 0
      ? 3
      : Math.min(MAX_IVL, Math.max(1, Math.round((base.ivl || 1) * base.ef * 1.3)));
    ef = srsRoundEf(base.ef + 0.1);
    due = now + ivl * DAY_MS;
  } else {
    // 3 有点印象（以及默认答对 SM-2 推进）
    reps = base.reps + 1;
    if (base.reps === 0) ivl = 1;
    else if (base.reps === 1) ivl = 3;
    else ivl = Math.min(MAX_IVL, Math.max(1, Math.round((base.ivl || 3) * base.ef)));
    ef = base.ef;
    due = now + ivl * DAY_MS;
  }
  return { reps: reps, ivl: ivl, ef: ef, due: due };
}

function srsApplyToRecord(rec, prevSnap, q, nowMs) {
  const next = srsCompute(prevSnap, q, nowMs);
  rec.reps = next.reps;
  rec.ivl = next.ivl;
  rec.ef = next.ef;
  rec.due = next.due;
  return next;
}

function srsFormatNext(next) {
  if (!next || !next.ivl) return '10 分钟后复习';
  return next.ivl + ' 天后复习';
}

function srsDaysUntil(due, nowMs) {
  const now = nowMs != null ? nowMs : Date.now();
  if (!due || due <= now) return 0;
  return Math.max(1, Math.ceil((due - now) / 86400000));
}

function isDue(k, nowMs) {
  const p = P(k);
  const now = nowMs != null ? nowMs : Date.now();
  return !!(p.due && p.due > 0 && p.due <= now);
}

function dueWords(nowMs) {
  const now = nowMs != null ? nowMs : Date.now();
  return allWords()
    .filter((w) => isDue(w.k, now))
    .sort((a, b) => P(a.k).due - P(b.k).due);
}

function dueCount(nowMs) {
  const now = nowMs != null ? nowMs : Date.now();
  let n = 0;
  model.words.forEach((w) => { if (isDue(w.k, now)) n++; });
  return n;
}

function orderDueFirst(ws, nowMs) {
  const now = nowMs != null ? nowMs : Date.now();
  const due = [];
  const restUnmastered = [];
  ws.forEach((w, idx) => {
    if (isDue(w.k, now)) due.push({ w: w, due: P(w.k).due, idx: idx });
    else if (!isMastered(w.k)) restUnmastered.push(w);
  });
  due.sort((a, b) => a.due - b.due || a.idx - b.idx);
  return due.map((x) => x.w).concat(restUnmastered);
}

function srsSummary(nowMs) {
  const now = nowMs != null ? nowMs : Date.now();
  const weekAhead = now + 7 * 86400000;
  let dueToday = 0;
  let due7d = 0;
  let stable = 0;
  model.words.forEach((w) => {
    const p = state.progress[w.k];
    if (!p) return;
    if (p.due && p.due > 0) {
      if (p.due <= now) dueToday++;
      else if (p.due <= weekAhead) due7d++;
    }
    if ((p.ivl || 0) >= 7) stable++;
  });
  return { dueToday: dueToday, due7d: due7d, stable: stable };
}

/* ---------- 2. 纯键位弱键诊断（无手指推断） ---------- */
function analyzeWeakKeys(opts) {
  const options = opts || {};
  const ks = options.keys || (state && state.keys) || {};
  const limit = options.limit || 5;
  const minSamples = KEY_MIN_SAMPLES;

  let totalMs = 0;
  let totalMsN = 0;
  let totalAlphaN = 0;
  let totalAlphaMiss = 0;
  const rawList = [];

  for (let code = 97; code <= 122; code++) {
    const k = String.fromCharCode(code);
    const r = ks[k];
    if (!r) continue;
    const n = Math.max(0, Number(r.n) || 0);
    const bad = Math.max(0, Number(r.bad) || 0);
    const miss = Math.max(0, Number(r.miss) || 0);
    const ms = Math.max(0, Number(r.ms) || 0);
    const msN = Math.max(0, Number(r.msN) || 0);
    if (!n && !bad && !miss && !msN) continue;
    totalAlphaN += n;
    totalAlphaMiss += miss;
    if (msN > 0 && ms > 0) {
      totalMs += ms;
      totalMsN += msN;
    }
    rawList.push({ k: k, n: n, bad: bad, miss: miss, ms: ms, msN: msN });
  }

  const globalAvgMs = totalMsN > 0 ? totalMs / totalMsN : null;
  const scored = rawList.map((it) => {
    const denom = it.n + it.miss;
    const errRate = denom > 0 ? (it.bad + it.miss) / denom : 0;
    const avgMs = it.msN > 0 ? it.ms / it.msN : null;
    const slowRatio = (avgMs != null && globalAvgMs && globalAvgMs > 0)
      ? (avgMs - globalAvgMs) / globalAvgMs
      : 0;
    // 综合错键率与相对慢键比（仅正向慢键加重弱项分）
    const score = errRate * 2.0 + Math.min(1.5, Math.max(0, slowRatio)) * 0.6;
    return {
      k: it.k,
      n: it.n,
      bad: it.bad,
      miss: it.miss,
      errRate: errRate,
      avgMs: avgMs,
      slowRatio: slowRatio,
      score: score,
      qualified: it.n >= minSamples,
    };
  });

  const qualified = scored.filter((x) => x.qualified);
  let pool = [];
  let coldStart = false;
  if (qualified.length > 0) {
    pool = qualified;
  } else {
    const fallback = scored.filter((x) => x.n >= 5 || (x.bad + x.miss) > 0);
    if (fallback.length > 0) {
      pool = fallback;
      coldStart = true;
    }
  }

  pool.sort((a, b) =>
    (b.score - a.score) ||
    ((b.bad + b.miss) - (a.bad + a.miss)) ||
    (b.slowRatio - a.slowRatio) ||
    (b.n - a.n) ||
    a.k.localeCompare(b.k));

  return {
    ready: pool.length > 0,
    hasAny: totalAlphaN > 0 || totalAlphaMiss > 0,
    coldStart: coldStart,
    qualifiedCount: qualified.length,
    globalAvgMs: globalAvgMs,
    items: pool,
    top: pool.slice(0, limit),
    top3: pool.slice(0, 3),
  };
}

/* ---------- 3. 热力 × SRS 双重加权选词 ---------- */
function pickWeakKeyWords(opts) {
  const options = opts || {};
  const now = options.now != null ? options.now : Date.now();
  const targetCount = options.count > 0 ? Math.floor(options.count) : 20;

  let rawKeys = Array.isArray(options.targetKeys)
    ? options.targetKeys
    : (typeof options.targetKeys === 'string' ? [options.targetKeys] : []);
  const seenKeys = new Set();
  const targetKeys = [];
  rawKeys.forEach((raw) => {
    const k = String(raw || '').toLowerCase().trim();
    if (/^[a-z]$/.test(k) && !seenKeys.has(k)) {
      seenKeys.add(k);
      targetKeys.push(k);
    }
  });

  const diag = analyzeWeakKeys({ limit: 5 });
  if (!targetKeys.length && diag.ready) {
    diag.top.slice(0, 5).forEach((it) => {
      if (!seenKeys.has(it.k)) {
        seenKeys.add(it.k);
        targetKeys.push(it.k);
      }
    });
  }
  if (!targetKeys.length) return [];

  // 为目标键分配递减权重（若诊断中已有分数则保留顺序差异）
  const weightMap = {};
  const diagScoreMap = {};
  diag.items.forEach((it) => { diagScoreMap[it.k] = it.score; });
  targetKeys.forEach((k, idx) => {
    const rankW = Math.max(0.5, 1.0 - idx * 0.12);
    const bonus = diagScoreMap[k] > 0 ? Math.min(0.4, diagScoreMap[k] * 0.5) : 0;
    weightMap[k] = targetKeys.length === 1 ? 1.0 : (rankW + bonus);
  });

  const scoreWord = (w) => {
    const letters = String(w.w || '').toLowerCase().replace(/[^a-z]/g, '');
    if (!letters.length) return 0;
    const hitCounts = {};
    const allCounts = {};
    let weightedHits = 0;
    let distinctHits = 0;
    let maxSameChar = 0;

    for (let i = 0; i < letters.length; i++) {
      const ch = letters[i];
      const ac = (allCounts[ch] || 0) + 1;
      allCounts[ch] = ac;
      if (ac > maxSameChar) maxSameChar = ac;

      if (weightMap[ch]) {
        const c = (hitCounts[ch] || 0) + 1;
        hitCounts[ch] = c;
        if (c === 1) {
          distinctHits++;
          weightedHits += weightMap[ch];
        } else if (c === 2) {
          // 同一字母第二次命中折减，避免全挑重复字母怪词
          weightedHits += weightMap[ch] * 0.45;
        } else {
          weightedHits += weightMap[ch] * 0.1;
        }
      }
    }
    if (!weightedHits) return 0;

    let score = weightedHits / Math.max(5, letters.length);
    // 多目标弱键同时命中加成
    if (targetKeys.length > 1 && distinctHits > 1) {
      score *= 1 + 0.22 * (distinctHits - 1);
    }
    // 惩罚过度堆叠单一重复字母的怪词（如 pop / pup / peep）
    if (letters.length >= 3 && maxSameChar / letters.length >= 0.5) {
      score *= 0.6;
    }
    // 热力 × SRS 双重加权：到期复习 / 错词 / 未掌握乘 1.35×
    const due = isDue(w.k, now);
    const wrong = isWrong(w.k);
    const unmastered = !isMastered(w.k);
    if (due || wrong || unmastered) {
      score *= 1.35;
    }
    // 同分优先排到期词与错词
    if (due) score += 0.002;
    else if (wrong) score += 0.001;
    return score;
  };

  const rankPool = (words, excludedWordSet) => {
    const byWord = new Map();
    words.forEach((w) => {
      const norm = String(w.w || '').toLowerCase();
      if (!norm || excludedWordSet.has(norm)) return;
      const sc = scoreWord(w);
      if (sc <= 0) return;
      const prev = byWord.get(norm);
      if (!prev || sc > prev.score) {
        byWord.set(norm, { w: w, score: sc, norm: norm });
      }
    });
    const list = Array.from(byWord.values());
    list.sort((a, b) => b.score - a.score || a.w.w.length - b.w.w.length || a.norm.localeCompare(b.norm));
    return list;
  };

  const curBook = model.books.find((b) => b.id === state.settings.bookId) || model.books[0] || null;
  const curWords = [];
  if (curBook) {
    curBook.chapters.forEach((c) => {
      curWords.push.apply(curWords, chapterWords(c));
    });
  }

  const picked = [];
  const chosenSet = new Set();
  const primary = rankPool(curWords, chosenSet);
  for (let i = 0; i < primary.length && picked.length < targetCount; i++) {
    picked.push(primary[i].w);
    chosenSet.add(primary[i].norm);
  }

  if (picked.length < targetCount) {
    const otherWords = [];
    model.books.forEach((b) => {
      if (curBook && b.id === curBook.id) return;
      b.chapters.forEach((c) => {
        otherWords.push.apply(otherWords, chapterWords(c));
      });
    });
    const secondary = rankPool(otherWords, chosenSet);
    for (let i = 0; i < secondary.length && picked.length < targetCount; i++) {
      picked.push(secondary[i].w);
      chosenSet.add(secondary[i].norm);
    }
  }

  return picked;
}
