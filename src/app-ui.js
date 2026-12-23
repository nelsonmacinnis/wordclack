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
  html += '<div class="row2"><label class="f"><span>顺序</span><select id="setOrder">' + opt(ORDERS, s.order) + '</select></label>';
  html += '<label class="f"><span>本轮词数</span><select id="setCount">' + opt(COUNTS, s.count) + '</select></label></div>';
  html += '<label class="f"><span>发音</span><select id="setVoice">' + opt(VOICES, s.voice) + '</select></label>';
  html += '<label class="check"><input type="checkbox" id="setLen"' + (s.showLen ? ' checked' : '') + '>默写 / 听写时显示字母长度</label>';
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
  books.forEach((b) => {
    side += '<div class="book"><div class="book-name"><span>' + esc(b.name) + '</span>' +
      (b.base ? '' : '<button type="button" class="link danger" data-act="del-book" data-id="' + esc(b.id) + '">删除</button>') + '</div>';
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
