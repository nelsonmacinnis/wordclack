/* ============================================================
 * wordclack · 界面：标签页 / 顶部精简控制条 / 抽屉设置 / 词库 / 错词本 / 统计画廊
 * ============================================================ */

const LIB_PAGE_SIZE = 200;
const ui = { tab: 'practice', libBook: '', libChapter: '', libQuery: '', libLimit: LIB_PAGE_SIZE, drawerOpen: false, lastNonRandomOrder: '' };
let statsKey = '';
let statsHoverKey = '';

function renderBadge() {
  const n = wrongWords().length;
  const el = $('#wrongBadge');
  if (el) {
    el.textContent = String(n);
    el.classList.toggle('zero', n === 0);
  }
  renderDueBtn();
}

function renderDueBtn() {
  const pill = $('#ctrlBar .ctrl-pill');
  if (!pill) return;
  const n = dueCount();
  let btn = $('#btnDueReview', pill);
  if (n <= 0) {
    if (btn) btn.remove();
    return;
  }
  if (!btn) {
    btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'btnDueReview';
    btn.className = 'btn sm ctrl-due';
    pill.appendChild(btn);
  }
  const activeDue = !!(session && session.state !== 'done' && session.scope && session.scope.type === 'due');
  btn.classList.toggle('on', activeDue);
  btn.textContent = '⏰ 复习 ' + n;
  btn.title = '开始全库到期复习（共 ' + n + ' 词到期）';
}

function renderTopbarHeat() {
  const btn = $('#heatmapBtn');
  const on = !!state.settings.heatmapOn;
  if (btn) {
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    btn.title = (on ? '关闭实时键盘热力图' : '开启实时键盘热力图') + '（Alt+H）';
  }
  skinSyncHeatSeal();
}

function showTab(tab) {
  ui.tab = tab;
  closeSkinMenu(false);
  if (tab !== 'practice') {
    if (ui.drawerOpen) closeDrawer(false);
    nagraStop();
  }
  if (tab !== 'passage' && typeof cleanupPassage === 'function') {
    cleanupPassage();
  }
  $$('.tab').forEach((b) => b.classList.toggle('active', b.getAttribute('data-tab') === tab));
  $$('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + tab));
  if (tab === 'practice') {
    renderSetup();
    if (session && session.state !== 'done') {
      renderStage();
      ghost.focus({ preventScroll: true });
    } else if (!session) {
      if (!startFromSetup({ silentAuto: true })) renderIdle();
    } else {
      skinRenderStageChrome(session);
      syncPracticeChrome();
    }
  } else if (tab === 'library') {
    renderLibrary();
  } else if (tab === 'wrong') {
    renderWrong();
  } else if (tab === 'stats') {
    renderStats();
  }
  renderBadge();
  renderTopbarHeat();
  heatmapSync();
}

/* ---------- 顶部精简控制条 + 右侧滑出设置抽屉 ---------- */
function currentBook() {
  const books = model.books;
  return books.find((b) => b.id === state.settings.bookId) || books[0] || null;
}

function renderCtrlBar() {
  const s = state.settings;
  const book = currentBook();
  const bar = $('#ctrlBar');
  if (!bar) return;
  if (!book) {
    bar.innerHTML = '<div class="ctrl-empty">词库是空的，先去「词库」添加或导入单词。</div>';
    return;
  }
  const curKey = s.bookId + '/' + s.chapterId;
  const chapOpts = model.books.length > 1
    ? model.books.map((b) =>
      '<optgroup label="' + esc(b.name) + '">' +
      b.chapters.map((c) => {
        const st = chapterStat(c);
        return '<option value="' + esc(c.key) + '"' + (c.key === curKey ? ' selected' : '') + '>' +
          esc(b.name + ' · ' + c.name) + '（' + st.mastered + '/' + st.total + '）</option>';
      }).join('') + '</optgroup>'
    ).join('')
    : book.chapters.map((c) => {
      const st = chapterStat(c);
      return '<option value="' + esc(c.key) + '"' + (c.key === curKey ? ' selected' : '') + '>' +
        esc(c.name) + '（' + st.mastered + '/' + st.total + '）</option>';
    }).join('');
  const activeMode = (session && session.state !== 'done') ? session.mode : s.mode;
  const modeBtns = MODES.map((m) =>
    '<button type="button" data-mode="' + m.id + '" title="' + esc(m.name + '：' + m.desc) + '"' +
    (m.id === activeMode ? ' class="on"' : '') + '>' + esc(m.short) + '</button>').join('');
  const paceBtns = PACES.map((p) =>
    '<button type="button" data-pace="' + p.id + '" title="' + esc(p.desc) + '"' +
    (p.id === s.pace ? ' class="on"' : '') + '>' + esc(p.name) + '</button>').join('');
  const isRandom = s.order === 'random';
  const shuffleBtnHtml =
    '<button type="button" class="btn sm ctrl-shuffle' + (isRandom ? ' on' : '') +
    '" id="btnShuffleOrder" aria-pressed="' + (isRandom ? 'true' : 'false') +
    '" title="' + (isRandom ? '当前为乱序出题，点击切回顺序出题' : '一键切换为乱序出题') + '">🔀 乱序</button>';
  const dueN = dueCount();
  const activeDue = !!(session && session.state !== 'done' && session.scope && session.scope.type === 'due');
  const dueBtnHtml = dueN > 0
    ? '<button type="button" class="btn sm ctrl-due' + (activeDue ? ' on' : '') + '" id="btnDueReview" title="开始全库到期复习（共 ' + dueN + ' 词到期）">⏰ 复习 ' + dueN + '</button>'
    : '';

  bar.innerHTML =
    '<div class="ctrl-pill">' +
      '<select id="setChapter" class="ctrl-select" aria-label="选择章节">' + chapOpts + '</select>' +
      '<span class="ctrl-sep"></span>' +
      '<div class="seg-mini" id="ctrlMode" role="group" aria-label="练习模式">' + modeBtns + '</div>' +
      '<span class="ctrl-sep"></span>' +
      '<div class="seg-mini" id="setPace" role="group" aria-label="节奏档位">' + paceBtns + '</div>' +
      shuffleBtnHtml +
      '<span class="ctrl-sep"></span>' +
      '<div class="ctrl-stats" aria-label="实时练习指标">' +
        '<span>进度<b id="cProg">—</b></span>' +
        '<span>准<b id="cAcc">100%</b></span>' +
        '<span>WPM<b id="cWpm">0</b></span>' +
      '</div>' +
      '<button type="button" class="btn sm ctrl-more" id="btnMoreSettings" title="词表、顺序、词数、发音、皮肤与热力默认设置">⚙ 设置</button>' +
      dueBtnHtml +
    '</div>';
  if (session) updateHeadValues();
}

function renderDrawer() {
  const s = state.settings;
  const books = model.books;
  const book = currentBook();
  const el = $('#drawer');
  if (!el) return;
  if (!book) {
    el.innerHTML = '<div class="drawer-head"><h3>更多设置</h3><button type="button" class="icon-btn sm" data-close-drawer aria-label="关闭">✕</button></div>' +
      '<div class="setup-foot">词库是空的，先去「词库」添加或导入单词。</div>';
    return;
  }
  const opt = (list, cur) => list.map((o) =>
    '<option value="' + esc(o.id) + '"' + (String(o.id) === String(cur) ? ' selected' : '') + '>' + esc(o.name) + '</option>').join('');
  const paceObj = PACES.find((p) => p.id === s.pace) || PACES[0];

  let html = '<div class="drawer-head"><h3>更多设置</h3><button type="button" class="icon-btn sm" data-close-drawer aria-label="关闭">✕</button></div>';

  html += '<div class="drawer-sec">词库与练习</div>';
  html += '<label class="f"><span>词表</span><select id="setBook">' + opt(books.map((b) => ({ id: b.id, name: b.name })), book.id) + '</select></label>';
  html += '<label class="f"><span>章节</span><select id="setChapterDrawer">' + book.chapters.map((c) => {
    const st = chapterStat(c);
    return '<option value="' + esc(c.id) + '"' + (c.id === s.chapterId ? ' selected' : '') + '>' + esc(c.name) + '（' + st.mastered + '/' + st.total + '）</option>';
  }).join('') + '</select></label>';
  html += '<div class="row2"><label class="f"><span>顺序</span><select id="setOrder">' + opt(ORDERS, s.order) + '</select></label>';
  html += '<label class="f"><span>本轮词数</span><select id="setCount">' + opt(COUNTS, s.count) + '</select></label></div>';
  html += '<label class="check"><input type="checkbox" id="setGuided"' + (s.guided ? ' checked' : '') + '>新词五步学习（默写 · 学习）</label>';
  html += '<label class="check"><input type="checkbox" id="setRetest"' + (s.retest ? ' checked' : '') + '>错词隔 3 词复测（默写或听写 · 学习）</label>';
  html += '<div class="row2"><label class="f"><span>发音</span><select id="setVoice">' + opt(VOICES, s.voice) + '</select></label>';
  html += '<label class="f"><span>播音倍速</span><select id="setVoiceRate">' + opt(VOICE_RATES, s.voiceRate || 1.0) + '</select></label></div>';
  html += '<label class="check"><input type="checkbox" id="setLen"' + (s.showLen ? ' checked' : '') + '>默写 / 听写时显示字母长度</label>';
  html += '<label class="check"><input type="checkbox" id="setShowIpa"' + (s.showIpa ? ' checked' : '') + '>显示 IPA 音标</label>';
  html += '<label class="check"><input type="checkbox" id="setShowEtym"' + (s.showEtym ? ' checked' : '') + '>显示词根助记</label>';
  html += '<label class="f"><span>跟打先看后默（只在学习节奏）</span><select id="setBlind">' + opt(BLIND_OPTIONS, s.copyBlindMs) + '</select></label>';
  html += '<div class="setup-note">当前节奏：' + esc(paceObj.name) + '（' + esc(paceObj.desc) + '）' +
    (s.pace === 'speed' && s.order === 'seq' ? '<br>速度模式下会先练已掌握的词。' : '') + '</div>';

  html += '<div class="drawer-sec">艺术皮肤（Alt+T）</div>';
  html += '<div class="drawer-skins">' + SKINS.map((sk) =>
    '<button type="button" class="drawer-skin-btn' + (sk.id === s.skin ? ' on' : '') + '" data-drawer-skin="' + sk.id + '">' +
      '<i style="background:linear-gradient(135deg,' + sk.swatch[0] + ' 48%,' + sk.swatch[1] + ' 52%)"></i>' +
      '<span>' + esc(sk.code + ' ' + sk.short) + '</span>' +
    '</button>').join('') + '</div>';
  if (s.skin === 'leica') {
    html += '<label class="check"><input type="checkbox" id="setLeicaSafe"' + (s.leicaSafelight ? ' checked' : '') + '>徕卡暗房红灯模式</label>';
  }

  html += '<div class="drawer-sec">热力装置默认设置</div>';
  html += '<label class="check"><input type="checkbox" id="setHeatOn"' + (s.heatmapOn ? ' checked' : '') + '>开启实时键盘热力画布（Alt+H）</label>';
  html += '<div class="row2"><label class="f"><span>默认装置</span><select id="setHeatStyle">' + opt(HEATMAP_CATALOG, s.heatmapStyle) + '</select></label>';
  html += '<label class="f"><span>默认视角</span><select id="setHeatMetric">' + opt(HEATMAP_METRIC_META, s.heatmapMetric) + '</select></label></div>';
  html += '<label class="check"><input type="checkbox" id="setHeatSound"' + (s.heatmapSound ? ' checked' : '') + '>开启装置机械微音效（默认关闭）</label>';

  html += '<div class="drawer-acts"><button type="button" class="btn primary block" id="btnDrawerStart">应用并重新开始本轮</button></div>';
  html += '<div class="setup-foot">快捷键：<kbd>Tab</kbd> 提示、<kbd>Enter</kbd> 提交/继续、<kbd>Esc</kbd> 跳过、<kbd>Alt</kbd>+<kbd>S</kbd> 发音、<kbd>Alt</kbd>+<kbd>H</kbd> 热力、<kbd>Alt</kbd>+<kbd>T</kbd> 换肤。<br>跟打模式只计打字统计，不影响记忆记录与错词本。</div>';
  el.innerHTML = html;
}

function openDrawer() {
  closeSkinMenu(false);
  ui.drawerOpen = true;
  renderDrawer();
  $('#drawerBackdrop').classList.remove('hidden');
}

function closeDrawer(restoreFocus) {
  ui.drawerOpen = false;
  $('#drawerBackdrop').classList.add('hidden');
  if (restoreFocus !== false && session && session.state !== 'done') {
    ghost.focus({ preventScroll: true });
  }
}

function renderSetup() {
  renderTopbarHeat();
  renderTopbarSkin();
  renderCtrlBar();
  if (ui.drawerOpen) renderDrawer();
  syncPracticeHeatDock();
}

function startFromSetup(opts) {
  const s = state.settings;
  return startSession({
    type: 'chapter',
    bookId: s.bookId,
    chapterId: s.chapterId,
    key: s.bookId + '/' + s.chapterId,
    mode: s.mode,
    order: s.order,
    count: s.count,
  }, opts);
}

/* ---------- 艺术热力工具条 & 练习页热力画布 ---------- */
function heatToolbarHtml(isGallery) {
  const s = state.settings;
  const curStyle = HEATMAP_CATALOG.find((x) => x.id === s.heatmapStyle) || HEATMAP_CATALOG[2];
  const altLabel = curStyle.alts[s.heatmapAlt ? 1 : 0];
  const stylesHtml = HEATMAP_CATALOG.map((st) =>
    '<button type="button" class="hm-chip' + (st.id === s.heatmapStyle ? ' on' : '') + '" data-hm-style="' + st.id + '">' + esc(st.name) + '</button>').join('');
  const metricsHtml = HEATMAP_METRIC_META.map((m) =>
    '<button type="button" class="hm-chip' + (m.id === s.heatmapMetric ? ' on' : '') + '" data-hm-metric="' + m.id + '">' +
    esc(isGallery ? m.name : m.short) + '</button>').join('');
  const toolsRight =
    '<button type="button" class="hm-chip hm-tool' + (s.heatmapAlt ? ' on' : '') + '" data-hm-act="alt" title="切换画布明暗/质感">' + esc(altLabel) + '</button>' +
    '<button type="button" class="hm-chip hm-tool' + (s.heatmapSound ? ' on' : '') + '" data-hm-act="sound" title="开关装置微音效">♪</button>' +
    (isGallery
      ? '<button type="button" class="hm-chip hm-replay" id="btnReplayWave">' + (heatmapIsReplaying() ? '■ 停止回放' : '▶ 回放本轮热浪') + '</button>'
      : '<button type="button" class="hm-chip hm-close" data-hm-act="close" title="关闭热力图（Alt+H）" aria-label="关闭热力图">✕</button>');

  return '<div class="heat-bar' + (isGallery ? ' gallery' : '') + '">' +
    '<div class="hm-group hm-styles">' + stylesHtml + '</div>' +
    '<div class="hm-group hm-metrics">' + metricsHtml + '</div>' +
    '<div class="hm-group hm-right">' + toolsRight + '</div>' +
    '</div>';
}

function updateHeatToolbars() {
  const s = state.settings;
  const curStyle = HEATMAP_CATALOG.find((x) => x.id === s.heatmapStyle) || HEATMAP_CATALOG[2];
  const altLabel = curStyle.alts[s.heatmapAlt ? 1 : 0];
  $$('.heat-bar').forEach((bar) => {
    $$('[data-hm-style]', bar).forEach((b) => b.classList.toggle('on', b.getAttribute('data-hm-style') === s.heatmapStyle));
    $$('[data-hm-metric]', bar).forEach((b) => b.classList.toggle('on', b.getAttribute('data-hm-metric') === s.heatmapMetric));
    const altBtn = $('[data-hm-act="alt"]', bar);
    if (altBtn) { altBtn.classList.toggle('on', !!s.heatmapAlt); altBtn.textContent = altLabel; }
    const sndBtn = $('[data-hm-act="sound"]', bar);
    if (sndBtn) sndBtn.classList.toggle('on', !!s.heatmapSound);
  });
}

function syncPracticeHeatDock() {
  const dock = $('#stageHeatDock');
  const stage = $('#stage');
  if (!dock || !stage) return;
  const show = !!state.settings.heatmapOn && (!session || (session.state !== 'done' && session.state !== 'group'));
  dock.classList.toggle('hidden', !show);
  stage.classList.toggle('has-heat', show);
  if (show) {
    if (!$('#practiceHeatCanvas', dock)) {
      dock.innerHTML = heatToolbarHtml(false) +
        '<div class="heat-canvas-wrap"><canvas id="practiceHeatCanvas" class="heat-canvas" data-animating="0"></canvas></div>';
      heatmapMount('practice', $('#practiceHeatCanvas', dock));
    } else {
      updateHeatToolbars();
    }
  }
  heatmapSync();
}

function toggleHeatmap(forceVal) {
  const next = typeof forceVal === 'boolean' ? forceVal : !state.settings.heatmapOn;
  if (state.settings.heatmapOn === next) return;
  state.settings.heatmapOn = next;
  save();
  renderTopbarHeat();
  if (ui.drawerOpen) renderDrawer();
  if (ui.tab === 'stats') {
    renderStats();
  } else {
    syncPracticeHeatDock();
  }
  heatmapSync();
  if (!next) toast('已关闭热力画布（后台跟打仍照常统计，Alt+H 可随时开启）');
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
    '<input type="search" id="libSearch" class="grow" placeholder="搜索单词、释义或词根（搜全部词表）" value="' + esc(ui.libQuery) + '">' +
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
  const now = Date.now();
  if (isDue(w.k, now)) return '<span class="pill due">到期复习</span>';
  if (p.s >= MASTER_STREAK) {
    const days = p.due > now ? srsDaysUntil(p.due, now) : 0;
    return '<span class="pill mastered">' + (days > 0 ? ('已掌握 · ' + days + '天后') : '已掌握') + '</span>';
  }
  if (p.w > 0 && p.s < MASTER_STREAK) return '<span class="pill wrong">错词</span>';
  if (p.c + p.w > 0) {
    const days = p.ivl >= 1 && p.due > now ? srsDaysUntil(p.due, now) : 0;
    return '<span class="pill learning">' + (days > 0 ? ('学习中 · ' + days + '天后') : '学习中') + '</span>';
  }
  return '<span class="pill new">未学</span>';
}
function wordRow(w, withChapter) {
  const alt = w.v.length > 1 ? ' <span class="alt">/ ' + esc(w.v.slice(1).join(' / ')) + '</span>' : '';
  const ipaHtml = w.ipa ? '<div class="w-ipa">' + esc(w.ipa) + '</div>' : '';
  const etymHtml = w.etym ? '<div class="m-etym">' + esc(w.etym) + '</div>' : '';
  return '<tr><td class="w"><div class="w-word">' + esc(w.w) + alt + '</div>' + ipaHtml + '</td>' +
    '<td>' + esc(w.pos) + '</td><td class="m"><div class="m-txt">' + esc(w.meaning) + '</div>' + etymHtml + '</td><td class="e">' + esc(w.example) + '</td>' +
    (withChapter ? '<td class="s">' + esc(chapterNameOf(w.ck)) + '</td>' : '') +
    '<td class="s">' + statusPill(w) + '</td>' +
    '<td class="a"><button type="button" class="link" data-act="edit-word" data-k="' + esc(w.k) + '">编辑</button>' +
    '<button type="button" class="link danger" data-act="del-word" data-k="' + esc(w.k) + '">删除</button></td></tr>';
}
function renderLibTable() {
  const chapter = model.chapters.get(ui.libChapter);
  const q = ui.libQuery.trim().toLowerCase();
  let rows, info, visible, hasMore = false;
  if (q) {
    rows = allWords().filter((w) =>
      w.w.toLowerCase().indexOf(q) >= 0 ||
      (w.meaning || '').toLowerCase().indexOf(q) >= 0 ||
      (w.etym || '').toLowerCase().indexOf(q) >= 0 ||
      w.v.some((v) => v.toLowerCase().indexOf(q) >= 0));
    info = '<span>搜索「' + esc(ui.libQuery) + '」：' + rows.length + ' 条' + (rows.length > 300 ? '，只显示前 300 条' : '') + '</span>';
    visible = rows.slice(0, 300);
  } else if (chapter) {
    rows = chapterWords(chapter);
    const st = chapterStat(chapter);
    const pct = st.total ? Math.round((st.mastered / st.total) * 100) : 0;
    const owner = model.books.find((b) => b.id === chapter.key.split('/')[0]);
    const chapTitle = (owner && model.books.length > 1) ? (owner.name + ' · ' + chapter.name) : chapter.name;
    info = '<b>' + esc(chapTitle) + '</b>' +
      '<span>' + st.total + ' 词 · 已掌握 ' + st.mastered + '（' + pct + '%）· 待复习 ' + st.wrong + '</span>' +
      '<div class="bar"><i style="width:' + pct + '%"></i></div>' +
      '<span class="lib-acts">' +
      '<button type="button" class="btn sm" data-act="practice-chapter">练这一章</button>' +
      '<button type="button" class="btn sm" data-act="reset-chapter">重置本章进度</button>' +
      (chapter.base ? '' : '<button type="button" class="btn sm danger" data-act="del-chapter">删除章节</button>') +
      '</span>';
    const limit = Math.max(LIB_PAGE_SIZE, ui.libLimit || LIB_PAGE_SIZE);
    visible = rows.slice(0, limit);
    hasMore = rows.length > visible.length;
  } else {
    rows = [];
    visible = [];
    info = '<span>这个词表还没有章节，点「+ 章节」或「导入」。</span>';
  }
  $('#libInfo').innerHTML = info;
  let html = '<table><thead><tr><th>单词</th><th>词性</th><th>释义</th><th>例句</th>' +
    (q ? '<th>章节</th>' : '') + '<th>状态</th><th></th></tr></thead><tbody>';
  visible.forEach((w) => { html += wordRow(w, !!q); });
  html += '</tbody></table>';
  if (hasMore) {
    const rest = rows.length - visible.length;
    html += '<div class="lib-more">' +
      '<span>已显示 ' + visible.length + ' / ' + rows.length + ' 词</span>' +
      '<button type="button" class="btn sm" id="btnLibMore">再加载 ' + Math.min(LIB_PAGE_SIZE, rest) + ' 词</button>' +
      (rest <= 1000 ? '<button type="button" class="btn sm" id="btnLibAll">全部显示</button>' : '') +
      '</div>';
  }
  $('#libTableWrap').innerHTML = visible.length ? html :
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
    const ipaHtml = w.ipa ? '<div class="w-ipa">' + esc(w.ipa) + '</div>' : '';
    const etymHtml = w.etym ? '<div class="m-etym">' + esc(w.etym) + '</div>' : '';
    html += '<tr><td class="w"><div class="w-word">' + esc(w.w) + '</div>' + ipaHtml + '</td>' +
      '<td class="m"><div class="m-txt">' + esc((w.pos ? w.pos + ' ' : '') + w.meaning) + '</div>' + etymHtml + '</td>' +
      '<td class="s">' + p.w + '</td><td class="s">' + (p.t ? fmtDate(p.t) : '') + '</td>' +
      '<td class="a"><button type="button" class="link" data-act="edit-word" data-k="' + esc(w.k) + '">编辑</button>' +
      '<button type="button" class="link danger" data-act="wrong-remove" data-k="' + esc(w.k) + '">移出</button></td></tr>';
  });
  html += '</tbody></table></div>';
  $('#wrongBody').innerHTML = html;
}

/* ---------- 统计：全宽画廊检视台（无手指层） ---------- */
const keyName = (k) => (k === 'space' ? '空格' : k);
const pct1 = (v) => v.toFixed(1) + '%';
const fmtMs = (v) => Math.round(v) + ' ms';

function statsRead() {
  const ks = state.keys || {};
  const metric = state.settings.heatmapMetric;
  const activeKey = statsHoverKey || statsKey;
  if (activeKey) {
    const r = ks[activeKey];
    const n = r ? r.n : 0;
    const bad = r ? r.bad : 0;
    const miss = r ? r.miss : 0;
    const msN = r ? (r.msN || 0) : 0;
    const ms = r ? (r.ms || 0) : 0;
    if (!r || (!n && !miss && !msN)) {
      return keyName(activeKey) + ' · 还没有击键记录 · 还差 ' + KEY_MIN_SAMPLES + ' 次达标';
    }
    const parts = [keyName(activeKey), '击键 ' + n + ' 次'];
    if (n > 0) {
      parts.push('敲错 ' + bad + ' 次');
      parts.push('错键率 ' + pct1((bad / n) * 100));
    }
    parts.push('漏敲 ' + miss + ' 次');
    const conf = topConfusions(r, 3);
    if (conf.length) {
      parts.push('最常错敲成 ' + conf.map((x) => keyName(x.k) + ' ' + x.n + ' 次').join('、'));
    }
    parts.push(msN > 0 ? ('均耗时 ' + fmtMs(ms / msN) + '（' + msN + ' 次）') : '均耗时 —');
    if (metric === 'ms' && msN < KEY_MIN_SAMPLES) {
      parts.push('有效耗时样本不足，还差 ' + (KEY_MIN_SAMPLES - msN) + ' 次达标');
    } else if (metric === 'rate' && n < KEY_MIN_SAMPLES) {
      parts.push('样本不足，还差 ' + (KEY_MIN_SAMPLES - n) + ' 次达标');
    } else if (metric === 'freq' && n < KEY_MIN_SAMPLES) {
      parts.push('错率/耗时门槛还差 ' + (KEY_MIN_SAMPLES - n) + ' 次达标');
    }
    return parts.join(' · ');
  }
  const t = keyTotals();
  if (!t.n) return '还没有英文跟打记录。去「练习」选跟打模式敲几轮，再回来画廊检视或回放热浪。';
  if (metric === 'freq') return '悬停或点击画布任意键位查看单键明细 · 当前视角：击键热度（首轮即亮）';
  if (metric === 'rate') {
    return t.counted
      ? '悬停或点击画布任意键位查看单键明细 · 错键率视角已达标 ' + t.counted + ' / 27 键（门槛 ' + KEY_MIN_SAMPLES + ' 次）'
      : '悬停或点击任意键查看差值 · 错键率视角需单键累计 ≥ ' + KEY_MIN_SAMPLES + ' 次才会点亮';
  }
  return t.msCounted
    ? '悬停或点击画布任意键位查看单键明细 · 耗时视角已达标 ' + t.msCounted + ' / 27 键（门槛 ' + KEY_MIN_SAMPLES + ' 次）'
    : '悬停或点击任意键查看差值 · 耗时视角需单键累计 ≥ ' + KEY_MIN_SAMPLES + ' 次有效间隔才会点亮';
}

function updateStatsRead() {
  if (heatmapIsReplaying()) return;
  setText('#kbRead', statsRead());
}

function bindStatsCanvasPointer(canvas) {
  if (!canvas || canvas.dataset.ptrBound) return;
  canvas.dataset.ptrBound = '1';
  const getKey = (e) => {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return '';
    return heatmapKeyAt((e.clientX - rect.left) / rect.width, (e.clientY - rect.top) / rect.height);
  };
  canvas.addEventListener('pointermove', (e) => {
    const k = getKey(e);
    if (k !== statsHoverKey) {
      statsHoverKey = k;
      canvas.style.cursor = k ? 'pointer' : 'default';
      if (hmViews.stats) { hmViews.stats.hoverKey = k; hmViews.stats.wake(); }
      updateStatsRead();
    }
  });
  canvas.addEventListener('pointerleave', () => {
    if (statsHoverKey) {
      statsHoverKey = '';
      canvas.style.cursor = 'default';
      if (hmViews.stats) { hmViews.stats.hoverKey = ''; hmViews.stats.wake(); }
      updateStatsRead();
    }
  });
  canvas.addEventListener('click', (e) => {
    const k = getKey(e);
    statsKey = !k ? '' : (statsKey === k ? '' : k);
    if (hmViews.stats) { hmViews.stats.selectedKey = statsKey; hmViews.stats.wake(); }
    updateStatsRead();
    updateWeakKeyUi();
  });
}

function statsWeakState() {
  const diag = analyzeWeakKeys({ limit: 5 });
  const selAlpha = /^[a-z]$/.test(statsKey) ? statsKey : '';
  const canDrill = diag.hasAny && (!!selAlpha || diag.ready);
  const label = selAlpha ? ('🎯 特训 ' + selAlpha.toUpperCase() + ' 键') : '🎯 弱键特训';
  const title = !diag.hasAny
    ? '还没有英文跟打记录，请先跟打一轮'
    : selAlpha
      ? ('默认切入跟打模式，针对 ' + selAlpha.toUpperCase() + ' 键定向选词特训')
      : diag.ready
        ? ('默认切入跟打模式，针对弱键 ' + diag.top.slice(0, 5).map((x) => x.k.toUpperCase()).join(' / ') + ' 定向特训')
        : '样本积累中，再多跟打几词或点击画布指定单键';
  return { diag: diag, selAlpha: selAlpha, canDrill: canDrill, label: label, title: title };
}

function weakTagsHtml(ws) {
  const d = ws.diag;
  if (!d.hasAny) {
    return '<div class="strip-weak" id="stripWeak"><span class="wk-empty">弱键诊断：还没有跟打记录，先跟打一轮后自动生成</span></div>';
  }
  if (!d.ready) {
    return '<div class="strip-weak" id="stripWeak"><span class="wk-empty">弱键诊断：样本积累中（再多跟打几词，或点击画布指定单键特训）</span></div>';
  }
  const chips = d.top3.map((it) => {
    const meta = it.errRate > 0
      ? pct1(it.errRate * 100)
      : (it.slowRatio > 0.05 ? ('+' + Math.round(it.slowRatio * 100) + '%慢') : (it.n + '次'));
    const on = ws.selAlpha === it.k ? ' on' : '';
    return '<button type="button" class="wk-tag' + on + '" data-wk-key="' + it.k + '" title="点击选中 ' + it.k.toUpperCase() + ' 键（错/漏 ' + (it.bad + it.miss) + ' 次，击键 ' + it.n + ' 次）"><b>' + it.k.toUpperCase() + '</b><span>' + esc(meta) + '</span></button>';
  }).join('');
  const note = d.coldStart ? '<span class="wk-cold">样本积累中</span>' : '';
  return '<div class="strip-weak" id="stripWeak"><span class="wk-lbl">弱键 Top 3</span>' + chips + note + '</div>';
}

function updateWeakKeyUi() {
  const ws = statsWeakState();
  const btn = $('#btnWeakDrill');
  if (btn) {
    btn.textContent = ws.label;
    btn.disabled = !ws.canDrill;
    btn.title = ws.title;
  }
  $$('#stripWeak [data-wk-key]').forEach((el) => {
    el.classList.toggle('on', el.getAttribute('data-wk-key') === ws.selAlpha);
  });
}

function statsSrsHtml() {
  const srs = srsSummary();
  return '<div class="stats-srs-bar" id="statsSrsBar">' +
    '<span class="srs-tag">间隔重复</span>' +
    '<span class="srs-metrics">今日到期 <b>' + srs.dueToday + '</b> · 7 天内待复习 <b>' + srs.due7d + '</b> · 稳定记忆（≥7天）<b>' + srs.stable + '</b></span>' +
    (srs.dueToday > 0 ? '<button type="button" class="btn sm ctrl-due" id="btnStatsDueReview">⏰ 立即复习 ' + srs.dueToday + '</button>' : '') +
    '</div>';
}

function mountStatsPoster() {
  if (typeof renderDailyCharts !== 'function') return;
  const host = $('#statsBody');
  if (!host) return;
  let posterHost = $('#statsPosterHost', host);
  if (!posterHost) {
    posterHost = document.createElement('div');
    posterHost.id = 'statsPosterHost';
    posterHost.style.marginTop = '18px';
    host.appendChild(posterHost);
  }
  renderDailyCharts(posterHost);
}

function renderStats() {
  const ks = state.keys || {};
  const t = keyTotals();
  const hasAny = Object.keys(ks).length > 0;
  const on = !!state.settings.heatmapOn;
  const ws = statsWeakState();

  const stripHtml = '<div class="stats-strip">' +
    '<div class="strip-left">' +
      '<div class="strip-head-row"><h2>统计画廊</h2>' +
      '<div class="strip-metrics">' +
      '<span>累计击键 <b>' + t.n + '</b></span>' +
      '<span>整体错键率 <b>' + (t.rate == null ? '—' : pct1(t.rate)) + '</b></span>' +
      '<span>均耗时 <b>' + (t.avgMs == null ? '—' : fmtMs(t.avgMs)) + '</b></span>' +
      '<span class="strip-note">仅统计英文跟打</span>' +
      '</div></div>' +
      weakTagsHtml(ws) +
    '</div>' +
    '<div class="strip-acts">' +
      '<button type="button" class="btn sm primary" id="btnWeakDrill" title="' + esc(ws.title) + '"' + (ws.canDrill ? '' : ' disabled') + '>' + esc(ws.label) + '</button>' +
      '<button type="button" class="btn sm" id="btnClearKeys"' + (hasAny ? '' : ' disabled') + '>清空按键统计</button>' +
    '</div>' +
    '</div>';
  const srsBarHtml = statsSrsHtml();

  if (!on) {
    const html = stripHtml + srsBarHtml + '<div class="card gallery-panel"><div class="heat-off-banner">' +
      '<p>键盘热力画布当前已关闭（后台英文跟打仍正常累计数据）</p>' +
      '<button type="button" class="btn primary" id="btnReopenHeat">重新开启热力画布</button>' +
      '</div><div class="kb-read" id="kbRead">' + esc(statsRead()) + '</div></div>';
    $('#statsBody').innerHTML = html;
    heatmapSync();
    mountStatsPoster();
    return;
  }

  const existingCanvas = $('#statsHeatCanvas');
  if (existingCanvas && $('#statsBody').contains(existingCanvas)) {
    const strip = $('.stats-strip', $('#statsBody'));
    if (strip) strip.outerHTML = stripHtml;
    const srsEl = $('#statsSrsBar', $('#statsBody'));
    if (srsEl) srsEl.outerHTML = srsBarHtml;
    updateHeatToolbars();
    const repBtn = $('#btnReplayWave');
    if (repBtn) repBtn.textContent = heatmapIsReplaying() ? '■ 停止回放' : '▶ 回放本轮热浪';
    updateStatsRead();
    heatmapSync();
    mountStatsPoster();
    return;
  }

  const html = stripHtml + srsBarHtml + '<div class="card gallery-panel">' +
    heatToolbarHtml(true) +
    '<div class="heat-canvas-wrap gallery"><canvas id="statsHeatCanvas" class="heat-canvas" data-animating="0"></canvas></div>' +
    '<div class="kb-read" id="kbRead">' + esc(statsRead()) + '</div>' +
    '</div>';
  $('#statsBody').innerHTML = html;
  const cv = $('#statsHeatCanvas');
  heatmapMount('stats', cv);
  bindStatsCanvasPointer(cv);
  heatmapSync();
  mountStatsPoster();
}
