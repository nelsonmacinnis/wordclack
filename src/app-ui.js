/* ============================================================
 * 打字背单词 · 界面：标签页 / 练习设置 / 词库 / 错词本
 * ============================================================ */

const ui = { tab: 'practice', libBook: '', libChapter: '', libQuery: '' };

function renderBadge() {
  const n = wrongWords().length;
  const el = $('#wrongBadge');
  el.textContent = String(n);
  el.classList.toggle('zero', n === 0);
}

function showTab(tab) {
  ui.tab = tab;
  $$('.tab').forEach((b) => b.classList.toggle('active', b.getAttribute('data-tab') === tab));
  $$('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + tab));
  if (tab === 'practice') {
    renderSetup();
    if (session && session.state !== 'done') renderStage();
    else if (!session) renderIdle();
  } else if (tab === 'library') {
    renderLibrary();
  } else if (tab === 'wrong') {
    renderWrong();
  } else if (tab === 'stats') {
    renderStats();
  }
  renderBadge();
}

/* ---------- 练习设置 ---------- */
function renderSetup() {
  const s = state.settings;
  const books = model.books;
  const book = books.find((b) => b.id === s.bookId) || books[0];
  if (!book) {
    $('#setup').innerHTML = '<h3>练习设置</h3><div class="setup-foot">词库是空的，先去「词库」添加或导入单词。</div>';
    return;
  }
  const opt = (list, cur) => list.map((o) =>
    '<option value="' + esc(o.id) + '"' + (String(o.id) === String(cur) ? ' selected' : '') + '>' + esc(o.name) + '</option>').join('');
  let html = '<h3>练习设置</h3>';
  html += '<label class="f"><span>词表</span><select id="setBook">' + opt(books.map((b) => ({ id: b.id, name: b.name })), book.id) + '</select></label>';
  html += '<label class="f"><span>章节</span><select id="setChapter">' + book.chapters.map((c) => {
    const st = chapterStat(c);
    return '<option value="' + esc(c.id) + '"' + (c.id === s.chapterId ? ' selected' : '') + '>' + esc(c.name) + '（' + st.mastered + '/' + st.total + '）</option>';
  }).join('') + '</select></label>';
  html += '<div class="mode-cards">' + MODES.map((m) =>
    '<button type="button" class="mode-card' + (m.id === s.mode ? ' on' : '') + '" data-mode="' + m.id + '"><b>' + m.name + '</b><small>' + m.desc + '</small></button>').join('') + '</div>';
  html += '<label class="f"><span>节奏</span><div class="seg" id="setPace">' + PACES.map((p) =>
    '<button type="button" data-pace="' + p.id + '"' + (p.id === s.pace ? ' class="on"' : '') + '>' + p.name + '</button>').join('') + '</div></label>';
  html += '<div class="setup-note">' + esc((PACES.find((p) => p.id === s.pace) || PACES[0]).desc) +
    (s.pace === 'speed' && s.order === 'seq' ? '<br>速度模式下会先练已掌握的词。' : '') + '</div>';
  html += '<div class="row2"><label class="f"><span>顺序</span><select id="setOrder">' + opt(ORDERS, s.order) + '</select></label>';
  html += '<label class="f"><span>本轮词数</span><select id="setCount">' + opt(COUNTS, s.count) + '</select></label></div>';
  html += '<label class="f"><span>发音</span><select id="setVoice">' + opt(VOICES, s.voice) + '</select></label>';
  html += '<label class="check"><input type="checkbox" id="setLen"' + (s.showLen ? ' checked' : '') + '>默写 / 听写时显示字母长度</label>';
  html += '<label class="f"><span>跟打先看后默（只在学习节奏）</span><select id="setBlind">' +
    opt(BLIND_OPTIONS, s.copyBlindMs) + '</select></label>';
  html += '<button type="button" class="btn primary block" id="btnStart">开始练习</button>';
  html += '<div class="setup-foot">练习中全程键盘操作：<kbd>Tab</kbd> 提示、<kbd>Enter</kbd> 提交、<kbd>Esc</kbd> 不会。<br>跟打模式只记速度，不影响记忆记录。</div>';
  $('#setup').innerHTML = html;
}

function startFromSetup() {
  const s = state.settings;
  startSession({
    type: 'chapter',
    bookId: s.bookId,
    chapterId: s.chapterId,
    key: s.bookId + '/' + s.chapterId,
    mode: s.mode,
    order: s.order,
    count: s.count,
  });
}

/* ---------- 词库 ---------- */
function renderLibrary() {
  const books = model.books;
  if (!books.some((b) => b.id === ui.libBook)) ui.libBook = state.settings.bookId || (books[0] ? books[0].id : '');
  const book = books.find((b) => b.id === ui.libBook) || books[0];
  if (!book) {
    $('#libSide').innerHTML = '';
    $('#libMain').innerHTML = '<div class="empty">词库是空的</div>';
    return;
  }
  if (!book.chapters.some((c) => c.key === ui.libChapter)) ui.libChapter = book.chapters[0] ? book.chapters[0].key : '';

  let side = '<div class="lib-side-head"><h3>词库</h3><button type="button" class="btn sm" id="btnNewBook">+ 词表</button></div>';
  const vs = vocabStats();
  books.forEach((b) => {
    const vst = vs.books.get(b.id) || { uniq: 0, overlap: 0 };
    side += '<div class="book"><div class="book-name"><span>' + esc(b.name) + '</span>' +
      (b.base ? '' : '<button type="button" class="link danger" data-act="del-book" data-id="' + esc(b.id) + '">删除</button>') + '</div>' +
      '<div class="book-meta">唯一词 ' + vst.uniq + ' · 与其他词表重合 ' + vst.overlap + '</div>';
    b.chapters.forEach((c) => {
      const st = chapterStat(c);
      side += '<button type="button" class="chap' + (c.key === ui.libChapter ? ' on' : '') + '" data-key="' + esc(c.key) + '">' +
        '<span class="nm">' + esc(c.name) + '</span><span class="ct">' + st.mastered + '/' + st.total + '</span></button>';
    });
    side += '</div>';
  });
  $('#libSide').innerHTML = side;

  $('#libMain').innerHTML =
    '<div class="lib-toolbar">' +
    '<input type="search" id="libSearch" class="grow" placeholder="搜索单词或释义（搜全部词表）" value="' + esc(ui.libQuery) + '">' +
    '<button type="button" class="btn sm" id="btnAddWord">+ 单词</button>' +
    '<button type="button" class="btn sm" id="btnNewChapter">+ 章节</button>' +
    '<button type="button" class="btn sm" id="btnImport">导入</button>' +
    '<button type="button" class="btn sm" id="btnExport">导出</button>' +
    '</div><div class="lib-info" id="libInfo"></div><div class="table-wrap" id="libTableWrap"></div>';
  renderLibTable();
}

function chapterNameOf(key) {
  const c = model.chapters.get(key);
  return c ? c.name : '';
}
function statusPill(w) {
  const p = P(w.k);
  if (p.s >= MASTER_STREAK) return '<span class="pill mastered">已掌握</span>';
  if (p.w > 0 && p.s < MASTER_STREAK) return '<span class="pill wrong">错词</span>';
  if (p.c + p.w > 0) return '<span class="pill learning">学习中</span>';
  return '<span class="pill new">未学</span>';
}
function wordRow(w, withChapter) {
  const alt = w.v.length > 1 ? ' <span class="alt">/ ' + esc(w.v.slice(1).join(' / ')) + '</span>' : '';
  return '<tr><td class="w">' + esc(w.w) + alt + '</td>' +
    '<td>' + esc(w.pos) + '</td><td class="m">' + esc(w.meaning) + '</td><td class="e">' + esc(w.example) + '</td>' +
    (withChapter ? '<td class="s">' + esc(chapterNameOf(w.ck)) + '</td>' : '') +
    '<td class="s">' + statusPill(w) + '</td>' +
    '<td class="a"><button type="button" class="link" data-act="edit-word" data-k="' + esc(w.k) + '">编辑</button>' +
    '<button type="button" class="link danger" data-act="del-word" data-k="' + esc(w.k) + '">删除</button></td></tr>';
}
function renderLibTable() {
  const chapter = model.chapters.get(ui.libChapter);
  const q = ui.libQuery.trim().toLowerCase();
  let rows, info;
  if (q) {
    rows = allWords().filter((w) =>
      w.w.toLowerCase().indexOf(q) >= 0 ||
      (w.meaning || '').toLowerCase().indexOf(q) >= 0 ||
      w.v.some((v) => v.toLowerCase().indexOf(q) >= 0));
    info = '<span>搜索「' + esc(ui.libQuery) + '」：' + rows.length + ' 条' + (rows.length > 300 ? '，只显示前 300 条' : '') + '</span>';
    rows = rows.slice(0, 300);
  } else if (chapter) {
    rows = chapterWords(chapter);
    const st = chapterStat(chapter);
    const pct = st.total ? Math.round((st.mastered / st.total) * 100) : 0;
    info = '<b>' + esc(chapter.name) + '</b>' +
      '<span>' + st.total + ' 词 · 已掌握 ' + st.mastered + '（' + pct + '%）· 待复习 ' + st.wrong + '</span>' +
      '<div class="bar"><i style="width:' + pct + '%"></i></div>' +
      '<span class="lib-acts">' +
      '<button type="button" class="btn sm" data-act="practice-chapter">练这一章</button>' +
      '<button type="button" class="btn sm" data-act="reset-chapter">重置本章进度</button>' +
      (chapter.base ? '' : '<button type="button" class="btn sm danger" data-act="del-chapter">删除章节</button>') +
      '</span>';
  } else {
    rows = [];
    info = '<span>这个词表还没有章节，点「+ 章节」或「导入」。</span>';
  }
  $('#libInfo').innerHTML = info;
  let html = '<table><thead><tr><th>单词</th><th>词性</th><th>释义</th><th>例句</th>' +
    (q ? '<th>章节</th>' : '') + '<th>状态</th><th></th></tr></thead><tbody>';
  rows.forEach((w) => { html += wordRow(w, !!q); });
  html += '</tbody></table>';
  $('#libTableWrap').innerHTML = rows.length ? html :
    '<div class="empty">' + (q ? '没有匹配的单词' : '这一章还没有单词，点「+ 单词」或「导入」') + '</div>';
}

/* ---------- 错词本 ---------- */
function fmtDate(t) {
  const d = new Date(t);
  return (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
}
function renderWrong() {
  const ws = wrongWords();
  $('#wrongHead').innerHTML = '<h2>错词本</h2><span class="sub">' +
    (ws.length ? '共 ' + ws.length + ' 词 · 连续答对 ' + MASTER_STREAK + ' 次后自动移出' : '还没有错词') + '</span>' +
    '<div class="acts">' + (ws.length ? '<button type="button" class="btn primary" id="btnPracticeWrong">练错词</button><button type="button" class="btn" id="btnClearWrong">清空</button>' : '') + '</div>';
  if (!ws.length) {
    $('#wrongBody').innerHTML = '<div class="empty">答错、用提示或按 Esc 跳过的词会自动进这里。</div>';
    return;
  }
  let html = '<div class="table-wrap"><table><thead><tr><th>单词</th><th>释义</th><th>错误次数</th><th>上次</th><th></th></tr></thead><tbody>';
  ws.forEach((w) => {
    const p = P(w.k);
    html += '<tr><td class="w">' + esc(w.w) + '</td><td class="m">' + esc((w.pos ? w.pos + ' ' : '') + w.meaning) + '</td>' +
      '<td class="s">' + p.w + '</td><td class="s">' + (p.t ? fmtDate(p.t) : '') + '</td>' +
      '<td class="a"><button type="button" class="link" data-act="edit-word" data-k="' + esc(w.k) + '">编辑</button>' +
      '<button type="button" class="link danger" data-act="wrong-remove" data-k="' + esc(w.k) + '">移出</button></td></tr>';
  });
  html += '</tbody></table></div>';
  $('#wrongBody').innerHTML = html;
}

/* ---------- 统计：手指热力图 ---------- */
let statsKey = '';
const HEAT_LABELS = ['<3%', '3–4.5%', '4.5–6%', '6–9%', '≥9%'];
function heatLevel(rate) {
  if (rate == null) return 'na';
  return rate < 3 ? 0 : rate < 4.5 ? 1 : rate < 6 ? 2 : rate < 9 ? 3 : 4;
}
const keyName = (k) => (k === 'space' ? '空格' : k);
const pct1 = (v) => v.toFixed(1) + '%';
function statsRead() {
  const ks = state.keys || {};
  if (statsKey) {
    const r = ks[statsKey];
    if (!r || !r.n) return keyName(statsKey) + '：还没有击键记录';
    const f = KEY_FINGER[statsKey];
    const who = f ? ((FINGERS.find((x) => x.id === f) || {}).name || '') : '拇指';
    return keyName(statsKey) + ' · ' + who + ' · 击键 ' + r.n + ' 次 · 敲错 ' + r.bad + ' 次 · 错键率 ' + pct1((r.bad / r.n) * 100) +
      ' · 本该敲它却没敲 ' + r.miss + ' 次' + (r.n < KEY_MIN_SAMPLES ? ' · 样本不足，暂不染色' : '');
  }
  const ranked = fingerStats().filter((f) => f.rate != null).sort((a, b) => b.rate - a.rate);
  if (!ranked.length) return '还没有够样本的跟打记录。去「练习」选英文跟打，练几轮再回来看。';
  if (ranked[0].rate <= 0) return '点任意键看明细 · 目前还没有敲错记录';
  return '点任意键看明细 · 错键率最高的手指：' + ranked[0].name + ' ' + pct1(ranked[0].rate);
}
function renderStats() {
  const ks = state.keys || {};
  const t = keyTotals();
  const fs = fingerStats();
  const ranked = fs.filter((f) => f.rate != null).sort((a, b) => b.rate - a.rate);
  const rest = fs.filter((f) => f.rate == null);
  const maxRate = ranked.length ? ranked[0].rate : 0;
  let html = '<div class="section-head"><h2>统计</h2>' +
    '<span class="sub">只统计英文跟打的击键 · 手指按 QWERTY 标准指法推断 · 击键少于 ' + KEY_MIN_SAMPLES + ' 次的键灰显</span>' +
    '<div class="acts"><button type="button" class="btn" id="btnClearKeys"' + (t.n ? '' : ' disabled') + '>清空按键统计</button></div></div>';
  html += '<div class="stats-layout"><div class="stats-top">' +
    '<div class="card kpi"><b>' + t.n + '</b><span>累计击键</span></div>' +
    '<div class="card kpi"><b>' + t.bad + '</b><span>敲错次数</span></div>' +
    '<div class="card kpi"><b>' + (t.rate == null ? '—' : pct1(t.rate)) + '</b><span>整体错键率</span></div>' +
    '<div class="card kpi"><b>' + t.counted + ' / 27</b><span>样本足够的键</span></div></div>';
  html += '<div class="card panel"><h3 class="panel-title">键盘热力</h3><div class="kb">';
  KEY_ROWS.forEach((row, i) => {
    html += '<div class="kb-row r' + (i + 1) + '">';
    row.forEach((k) => {
      const r = ks[k];
      const lv = r && r.n >= KEY_MIN_SAMPLES ? heatLevel((r.bad / r.n) * 100) : 'na';
      html += '<button type="button" class="kb-key' + (statsKey === k ? ' sel' : '') + '" data-k="' + k + '" data-lv="' + lv + '">' + k + '</button>';
    });
    html += '</div>';
  });
  const sp = ks.space;
  const spLv = sp && sp.n >= KEY_MIN_SAMPLES ? heatLevel((sp.bad / sp.n) * 100) : 'na';
  html += '<div class="kb-row"><button type="button" class="kb-key kb-space' + (statsKey === 'space' ? ' sel' : '') + '" data-k="space" data-lv="' + spLv + '">空格</button></div>';
  html += '</div>';
  html += '<div class="kb-legend"><span>错键率</span>' + HEAT_LABELS.map((lab, i) =>
    '<span class="kb-sw" data-lv="' + i + '"></span><span>' + esc(lab) + '</span>').join('') +
    '<span class="kb-sw" data-lv="na"></span><span>样本不足</span></div>';
  html += '<div class="kb-read" id="kbRead">' + esc(statsRead()) + '</div></div>';
  html += '<div class="card panel"><h3 class="panel-title">手指（按标准指法推断）</h3><div class="fingers">';
  ranked.concat(rest).forEach((f) => {
    const bar = f.rate == null
      ? '<span class="fbar"><i data-lv="na" style="width:0%"></i></span><span class="fv">样本不足</span>'
      : '<span class="fbar"><i data-lv="' + heatLevel(f.rate) + '" style="width:' + (maxRate > 0 ? Math.max(4, Math.round((f.rate / maxRate) * 100)) : 4) + '%"></i></span><span class="fv">' + pct1(f.rate) + '</span>';
    html += '<div class="finger"><span class="fn">' + esc(f.name) + '</span>' + bar + '</div>';
  });
  html += '</div></div></div>';
  $('#statsBody').innerHTML = html;
}
