/* ============================================================
 * 打字背单词 · 事件与启动
 * ============================================================ */

const inField = () => {
  const ae = document.activeElement;
  return !!ae && ae !== ghost && ['INPUT', 'SELECT', 'TEXTAREA'].indexOf(ae.tagName) >= 0;
};

/* ---------- 全局键盘 ---------- */
document.addEventListener('keydown', (e) => {
  if (modalOpen()) {
    if (e.key === 'Escape') { e.preventDefault(); closeModal(); }
    return;
  }
  if (session && session.state !== 'done') {
    if (inField()) return;
    const plain = !e.ctrlKey && !e.metaKey && !e.altKey;
    if (e.key === 'Tab') { e.preventDefault(); hint(); }
    else if (e.key === 'Enter') { e.preventDefault(); submit(); }
    else if (e.key === 'Escape') { e.preventDefault(); giveUp(); }
    else if (e.altKey && e.code === 'KeyS') { e.preventDefault(); playAudio(session.cur); }
    else if ((e.ctrlKey || e.metaKey) && e.code === 'Space') { e.preventDefault(); playAudio(session.cur); }
    else if (plain && canBindTextKeys(session) && e.key === ' ') { e.preventDefault(); playAudio(session.cur); }
    else if (plain && canBindTextKeys(session) && (e.key === 'r' || e.key === 'R')) { e.preventDefault(); redoWord(); }
    else if (plain && inPause(session) && /^[1-4]$/.test(e.key)) { e.preventDefault(); rateWord(Number(e.key)); }
    else if (e.key.length === 1 && plain) ghost.focus({ preventScroll: true });
    return;
  }
  if (ui.tab === 'practice' && !session && e.key === 'Enter' && !inField()) {
    e.preventDefault();
    startFromSetup();
  }
});

/* ---------- 弹窗 ---------- */
$('#modalBackdrop').addEventListener('click', (e) => {
  if (e.target === $('#modalBackdrop') || e.target.hasAttribute('data-close')) closeModal();
});

/* ---------- 顶栏 ---------- */
$('#tabs').addEventListener('click', (e) => {
  const b = e.target.closest('.tab');
  if (b) showTab(b.getAttribute('data-tab'));
});
$('#themeBtn').addEventListener('click', () => {
  const order = ['auto', 'light', 'dark'];
  const names = { auto: '跟随系统', light: '浅色', dark: '深色' };
  state.settings.theme = order[(order.indexOf(state.settings.theme) + 1) % order.length];
  save();
  applyTheme();
  toast('外观：' + names[state.settings.theme]);
});

/* ---------- 练习设置 ---------- */
$('#setup').addEventListener('change', (e) => {
  const t = e.target;
  const s = state.settings;
  if (t.id === 'setBook') {
    s.bookId = t.value;
    const b = model.books.find((x) => x.id === s.bookId);
    s.chapterId = b && b.chapters[0] ? b.chapters[0].id : '';
    save();
    renderSetup();
  } else if (t.id === 'setChapter') { s.chapterId = t.value; save(); }
  else if (t.id === 'setOrder') { s.order = t.value; save(); }
  else if (t.id === 'setCount') { s.count = Number(t.value); save(); }
  else if (t.id === 'setVoice') { s.voice = t.value; save(); }
  else if (t.id === 'setLen') {
    s.showLen = t.checked;
    save();
    if (session && session.state === 'typing') renderSlots();
  } else if (t.id === 'setBlind') { s.copyBlindMs = Number(t.value); save(); }
  if (!session) renderIdle();
});
$('#setup').addEventListener('click', (e) => {
  const card = e.target.closest('.mode-card');
  if (card) {
    state.settings.mode = card.getAttribute('data-mode');
    save();
    renderSetup();
    if (session && session.state !== 'done') {
      session.mode = state.settings.mode;
      clearBlind(session);
      renderStage();
      ghost.focus({ preventScroll: true });
    }
    return;
  }
  const paceBtn = e.target.closest('#setPace button');
  if (paceBtn) {
    state.settings.pace = paceBtn.getAttribute('data-pace');
    save();
    renderSetup();
    if (session && session.state !== 'done') { clearBlind(session); renderStage(); ghost.focus({ preventScroll: true }); }
    return;
  }
  if (e.target.closest('#btnStart')) startFromSetup();
});

/* ---------- 练习区 ---------- */
$('#stage').addEventListener('click', (e) => {
  const btn = e.target.closest('button');
  const id = btn ? btn.id : '';
  if (id === 'btnStartBig') startFromSetup();
  else if (id === 'btnAgain') { if (session) startSession(session.scope); }
  else if (id === 'btnQuit') { if (session) endSession(); }
  else if (id === 'btnSpeak') {
    if (session) playAudio(session.cur);
    if (session && session.state !== 'done') ghost.focus({ preventScroll: true });
  }
  else if (id === 'btnSumWrong') {
    const bad = session.results.filter((r) => r.result !== 'ok').map((r) => model.words.get(r.k)).filter(Boolean);
    startSession({ type: 'words', words: bad, mode: session.mode, count: 0 });
  } else if (id === 'btnSumAgain') startSession(session.scope);
  else if (id === 'btnSumIdle') { session = null; renderIdle(); }
  else if (id === 'btnGroupGo') continueGroup();
  else if (id === 'btnGroupQuit') { if (session) endSession(); }
  else if (session && session.state !== 'done') ghost.focus();
});

/* ---------- 词库 ---------- */
$('#libSide').addEventListener('click', (e) => {
  const del = e.target.closest('[data-act=del-book]');
  if (del) {
    const id = del.getAttribute('data-id');
    const b = model.books.find((x) => x.id === id);
    if (!b) return;
    confirmDialog('删除词表「' + b.name + '」和它下面的所有章节、单词？', '删除', () => {
      const keys = b.chapters.map((c) => c.key);
      state.books = state.books.filter((x) => x.id !== id);
      state.chapters = state.chapters.filter((c) => c.bookId !== id);
      keys.forEach((k) => { delete state.added[k]; });
      save();
      refreshAll();
      toast('已删除词表');
    });
    return;
  }
  if (e.target.closest('#btnNewBook')) {
    openNameModal('新建词表', '比如「我的错词」「阅读生词」。', (name) => {
      const id = uid('b');
      state.books.push({ id: id, name: name });
      ui.libBook = id;
      ui.libChapter = '';
      save();
      refreshAll();
    });
    return;
  }
  const chap = e.target.closest('.chap');
  if (chap) {
    ui.libChapter = chap.getAttribute('data-key');
    ui.libBook = ui.libChapter.split('/')[0];
    ui.libQuery = '';
    renderLibrary();
  }
});
$('#libMain').addEventListener('input', (e) => {
  if (e.target.id === 'libSearch') {
    ui.libQuery = e.target.value;
    renderLibTable();
  }
});
$('#libMain').addEventListener('click', (e) => {
  const btn = e.target.closest('button');
  if (!btn) return;
  const act = btn.getAttribute('data-act');
  const chapter = model.chapters.get(ui.libChapter);
  if (btn.id === 'btnAddWord') {
    if (!chapter) { toast('请先新建或选择章节'); return; }
    openWordModal(null, ui.libChapter);
  } else if (btn.id === 'btnNewChapter') {
    const book = model.books.find((b) => b.id === ui.libBook);
    if (!book) return;
    openNameModal('新建章节', '会建在当前词表「' + book.name + '」下。', (name) => {
      const id = uid('c');
      state.chapters.push({ id: id, bookId: ui.libBook, name: name });
      ui.libChapter = ui.libBook + '/' + id;
      save();
      refreshAll();
    });
  } else if (btn.id === 'btnImport') {
    openImportModal();
  } else if (btn.id === 'btnExport') {
    openExportModal();
  } else if (act === 'edit-word') {
    const w = model.words.get(btn.getAttribute('data-k'));
    if (w) openWordModal(w);
  } else if (act === 'del-word') {
    const w = model.words.get(btn.getAttribute('data-k'));
    if (w) confirmDialog('删除单词「' + w.w + '」？', '删除', () => deleteWord(w));
  } else if (act === 'practice-chapter') {
    if (!chapter) return;
    showTab('practice');
    startSession({
      type: 'chapter',
      bookId: ui.libBook,
      chapterId: chapter.id,
      key: chapter.key,
      mode: state.settings.mode,
      order: state.settings.order,
      count: state.settings.count,
    });
  } else if (act === 'reset-chapter') {
    if (!chapter) return;
    confirmDialog('清空「' + chapter.name + '」的学习进度？单词本身不会删。', '清空进度', () => {
      chapterWords(chapter).forEach((w) => { delete state.progress[w.k]; });
      save();
      refreshAll();
      toast('已重置本章进度');
    });
  } else if (act === 'del-chapter') {
    if (!chapter) return;
    confirmDialog('删除章节「' + chapter.name + '」和里面的单词？', '删除', () => {
      state.chapters = state.chapters.filter((c) => c.bookId + '/' + c.id !== chapter.key);
      delete state.added[chapter.key];
      chapterWords(chapter).forEach((w) => { delete state.progress[w.k]; });
      ui.libChapter = '';
      save();
      refreshAll();
      toast('已删除章节');
    });
  }
});

/* ---------- 错词本 ---------- */
$('#view-wrong').addEventListener('click', (e) => {
  const btn = e.target.closest('button');
  if (!btn) return;
  const act = btn.getAttribute('data-act');
  if (btn.id === 'btnPracticeWrong') {
    if (!wrongWords().length) return;
    showTab('practice');
    startSession({ type: 'wrong', mode: state.settings.mode, count: state.settings.count });
  } else if (btn.id === 'btnClearWrong') {
    confirmDialog('清空错词本？这些词会回到「未学」状态。', '清空', () => {
      wrongWords().forEach((w) => { delete state.progress[w.k]; });
      save();
      refreshAll();
    });
  } else if (act === 'edit-word') {
    const w = model.words.get(btn.getAttribute('data-k'));
    if (w) openWordModal(w);
  } else if (act === 'wrong-remove') {
    delete state.progress[btn.getAttribute('data-k')];
    save();
    refreshAll();
  }
});

/* ---------- 统计 ---------- */
$('#view-stats').addEventListener('click', (e) => {
  const key = e.target.closest('.kb-key');
  if (key) {
    const k = key.getAttribute('data-k');
    statsKey = statsKey === k ? '' : k;
    renderStats();
    return;
  }
  if (e.target.closest('#btnClearKeys')) {
    confirmDialog('清空全部按键统计？学习进度和词库不会动。', '清空', () => {
      state.keys = {};
      statsKey = '';
      save();
      renderStats();
      toast('已清空按键统计');
    });
  }
});

/* ---------- 启动 ---------- */
applyTheme();
rebuild();
ui.libBook = state.settings.bookId;
renderSetup();
renderIdle();
renderBadge();
if (window.matchMedia) {
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  if (mq.addEventListener) mq.addEventListener('change', applyTheme);
}
