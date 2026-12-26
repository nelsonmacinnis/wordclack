/* ============================================================
 * wordclack · 事件绑定与「打开即练」启动序列
 * ============================================================ */

const inField = () => {
  const ae = document.activeElement;
  return !!ae && ae !== ghost && ['INPUT', 'SELECT', 'TEXTAREA'].indexOf(ae.tagName) >= 0;
};

function restoreTypingFocus() {
  if (ui.tab === 'practice' && session && session.state !== 'done' && !modalOpen() && !ui.drawerOpen) {
    ghost.focus({ preventScroll: true });
  }
}

/* ---------- 全局键盘 ---------- */
document.addEventListener('keydown', (e) => {
  if (modalOpen()) {
    if (e.key === 'Escape') { e.preventDefault(); closeModal(); }
    return;
  }
  if (ui.drawerOpen) {
    if (e.key === 'Escape') { e.preventDefault(); closeDrawer(true); }
    return;
  }
  if (skinRt.menuOpen && e.key === 'Escape') {
    e.preventDefault();
    closeSkinMenu(true);
    return;
  }
  if (e.altKey && e.code === 'KeyH') {
    e.preventDefault();
    toggleHeatmap();
    restoreTypingFocus();
    return;
  }
  if (e.altKey && e.code === 'KeyT') {
    e.preventDefault();
    cycleSkin();
    restoreTypingFocus();
    return;
  }
  if (ui.tab === 'practice' && session && session.state !== 'done') {
    if (inField()) return;
    const plain = !e.ctrlKey && !e.metaKey && !e.altKey;
    if (plain && isChoice(session) && /^[1-3]$/.test(e.key)) {
      e.preventDefault();
      suppressShortcutKey(e.key);
      if (!e.repeat) answerChoice(Number(e.key) - 1);
      return;
    }
    if (plain && isWarmup(session) && e.key === 'ArrowRight') {
      e.preventDefault();
      enterStudyStep(4);
      return;
    }
    if (plain && isStudyPreview(session) && e.key === ' ') {
      e.preventDefault();
      suppressShortcutKey(e.key);
      session.lesson.silent = false;
      playAudio(session.cur);
      return;
    }
    if (e.key === 'Tab') { e.preventDefault(); hint(); }
    else if (e.key === 'Enter') { e.preventDefault(); submit(); }
    else if (e.key === 'Escape') { e.preventDefault(); giveUp(); }
    else if (e.key === 'Backspace' || e.key === 'Delete') { session.lastKeyAt = 0; }
    else if (e.altKey && e.code === 'KeyS') { e.preventDefault(); playAudio(session.cur); }
    else if ((e.ctrlKey || e.metaKey) && e.code === 'Space') { e.preventDefault(); playAudio(session.cur); }
    else if (plain && canBindTextKeys(session) && e.key === ' ') { e.preventDefault(); suppressShortcutKey(e.key); playAudio(session.cur); }
    else if (plain && canBindTextKeys(session) && (e.key === 'r' || e.key === 'R')) { e.preventDefault(); suppressShortcutKey(e.key); redoWord(); }
    else if (plain && inPause(session) && /^[1-4]$/.test(e.key)) { e.preventDefault(); suppressShortcutKey(e.key); rateWord(Number(e.key)); }
    else if (e.key.length === 1 && plain) ghost.focus({ preventScroll: true });
    return;
  }
  if (ui.tab === 'practice' && !session && e.key === 'Enter' && !inField()) {
    e.preventDefault();
    startFromSetup();
  }
});
document.addEventListener('keyup', (e) => {
  clearShortcutGuard(e.key);
});

/* ---------- 点击空白处关闭皮肤下拉菜单 ---------- */
document.addEventListener('click', (e) => {
  if (skinRt.menuOpen && !e.target.closest('#skinSwitch')) {
    closeSkinMenu(true);
  }
});

/* ---------- 弹窗与设置抽屉 ---------- */
$('#modalBackdrop').addEventListener('click', (e) => {
  if (e.target === $('#modalBackdrop') || e.target.hasAttribute('data-close')) closeModal();
});
$('#drawerBackdrop').addEventListener('click', (e) => {
  if (e.target === $('#drawerBackdrop') || e.target.closest('[data-close-drawer]')) {
    closeDrawer(true);
    return;
  }
  const skinBtn = e.target.closest('[data-drawer-skin]');
  if (skinBtn) {
    setSkin(skinBtn.getAttribute('data-drawer-skin'), { toast: true });
    return;
  }
  if (e.target.closest('#btnDrawerStart')) {
    closeDrawer(false);
    startFromSetup();
  }
});
$('#drawer').addEventListener('change', (e) => {
  const t = e.target;
  const s = state.settings;
  if (t.id === 'setBook') {
    s.bookId = t.value;
    const b = model.books.find((x) => x.id === s.bookId);
    s.chapterId = b && b.chapters[0] ? b.chapters[0].id : '';
    save();
    renderSetup();
  } else if (t.id === 'setChapterDrawer') {
    s.chapterId = t.value;
    save();
    renderCtrlBar();
  } else if (t.id === 'setOrder') {
    s.order = t.value;
    if (s.order !== 'random') ui.lastNonRandomOrder = s.order;
    save();
    renderCtrlBar();
    if (ui.drawerOpen) renderDrawer();
  } else if (t.id === 'setCount') {
    s.count = Number(t.value); save();
  } else if (t.id === 'setGuided') {
    s.guided = t.checked;
    save();
    if (lessonChanged(session) && !(session.lesson && session.lesson.recorded)) beginWord(true);
  } else if (t.id === 'setRetest') {
    s.retest = t.checked;
    if (!s.retest && session && session.state !== 'done') {
      session.retests.forEach((item) => { delete item.result.retest; });
      session.retests.length = 0;
      renderHead();
      renderFeedback();
    }
    save();
  } else if (t.id === 'setVoice') {
    s.voice = t.value; save();
    if (typeof preloadUpcomingAudio === 'function') preloadUpcomingAudio();
    if (session && session.cur && s.voice !== 'off') playAudio(session.cur);
  } else if (t.id === 'setVoiceRate') {
    const r = Number(t.value);
    s.voiceRate = isFinite(r) && r >= 0.7 && r <= 2.0 ? r : 1.0;
    save();
    if (session && session.cur && s.voice !== 'off') playAudio(session.cur);
  } else if (t.id === 'setLen') {
    s.showLen = t.checked;
    save();
    if (session && session.state !== 'done') renderSlots();
  } else if (t.id === 'setShowIpa') {
    s.showIpa = t.checked;
    save();
    if (session && session.state !== 'done') renderPrompt();
  } else if (t.id === 'setShowEtym') {
    s.showEtym = t.checked;
    save();
    if (session && session.state !== 'done') renderPrompt();
  } else if (t.id === 'setBlind') {
    s.copyBlindMs = Number(t.value); save();
    if (session && session.state === 'typing' && session.mode === 'copy') {
      if (!blindMs()) clearBlind(session);
      else if (!session.typed) startBlind(session);
      renderPrompt();
      renderSlots();
      renderFeedback();
    }
  } else if (t.id === 'setLeicaSafe') {
    toggleLeicaSafelight(t.checked);
  } else if (t.id === 'setHeatOn') {
    toggleHeatmap(t.checked);
  } else if (t.id === 'setHeatStyle') {
    if (HEATMAP_STYLES.indexOf(t.value) >= 0) {
      s.heatmapStyle = t.value; save(); updateHeatToolbars(); heatmapSync();
    }
  } else if (t.id === 'setHeatMetric') {
    if (HEATMAP_METRICS.indexOf(t.value) >= 0) {
      s.heatmapMetric = t.value; save(); updateHeatToolbars();
      if (ui.tab === 'stats') updateStatsRead();
      heatmapSync();
    }
  } else if (t.id === 'setHeatSound') {
    s.heatmapSound = t.checked; save(); updateHeatToolbars();
    if (s.heatmapSound) playHeatSound(s.heatmapStyle, 'f', true);
  }
});

/* ---------- 顶栏：标签页 / 热力开关 / 一键皮肤切换器 ---------- */
$('#tabs').addEventListener('click', (e) => {
  const b = e.target.closest('.tab');
  if (b) showTab(b.getAttribute('data-tab'));
});
$('#heatmapBtn').addEventListener('click', () => {
  toggleHeatmap();
  restoreTypingFocus();
});
$('#skinBtn').addEventListener('click', () => {
  cycleSkin();
  restoreTypingFocus();
});
$('#skinMenuBtn').addEventListener('click', (e) => {
  e.stopPropagation();
  if (skinRt.menuOpen) closeSkinMenu(true);
  else openSkinMenu();
});
$('#skinMenu').addEventListener('click', (e) => {
  const opt = e.target.closest('[data-pick-skin]');
  if (!opt) return;
  setSkin(opt.getAttribute('data-pick-skin'), { toast: true });
  restoreTypingFocus();
});

/* ---------- 练习顶部精简控制条 ---------- */
$('#ctrlBar').addEventListener('change', (e) => {
  const t = e.target;
  if (t.id === 'setChapter') {
    const val = String(t.value || '');
    const slash = val.indexOf('/');
    if (slash > 0) {
      state.settings.bookId = val.slice(0, slash);
      state.settings.chapterId = val.slice(slash + 1);
    } else {
      state.settings.chapterId = val;
    }
    save();
    t.blur();
    if (ui.drawerOpen) renderDrawer();
    startFromSetup();
    restoreTypingFocus();
  }
});
$('#ctrlBar').addEventListener('click', (e) => {
  const modeBtn = e.target.closest('#ctrlMode button');
  const paceBtn = e.target.closest('#setPace button');
  if ((modeBtn || paceBtn) && session && session.state !== 'done' &&
      (session.retest || (session.lesson && session.lesson.recorded))) {
    toast('请先完成当前词，再切换模式或节奏');
    restoreTypingFocus();
    return;
  }
  if (modeBtn) {
    const nextMode = modeBtn.getAttribute('data-mode');
    if (session && session.mode === nextMode && session.state !== 'done') { restoreTypingFocus(); return; }
    state.settings.mode = nextMode;
    if (session && session.state !== 'done') {
      session.mode = nextMode;
      if (session.scope) session.scope.mode = nextMode;
      session.lastKeyAt = 0;
      clearBlind(session);
    }
    save();
    renderCtrlBar();
    if (session && session.state !== 'done') {
      if (lessonChanged(session)) {
        beginWord(false);
        restoreTypingFocus();
        return;
      }
      renderStage();
      if (session.state === 'typing' && autoPlayOnAppear(nextMode)) playAudio(session.cur);
    }
    restoreTypingFocus();
    return;
  }
  if (paceBtn) {
    if (state.settings.pace === paceBtn.getAttribute('data-pace')) { restoreTypingFocus(); return; }
    state.settings.pace = paceBtn.getAttribute('data-pace');
    save();
    renderCtrlBar();
    if (ui.drawerOpen) renderDrawer();
    if (session && session.state !== 'done') {
      if (lessonChanged(session)) beginWord(false);
      else { clearBlind(session); renderStage(); }
    }
    restoreTypingFocus();
    return;
  }
  if (e.target.closest('#btnShuffleOrder')) {
    const s = state.settings;
    const toRandom = s.order !== 'random';
    if (toRandom) {
      ui.lastNonRandomOrder = s.order;
      s.order = 'random';
    } else {
      const prev = ui.lastNonRandomOrder;
      s.order = (prev && prev !== 'random' && ORDERS.some((o) => o.id === prev)) ? prev : 'seq';
    }
    save();
    renderCtrlBar();
    const orderSel = $('#setOrder');
    if (orderSel) orderSel.value = s.order;
    if (ui.drawerOpen) renderDrawer();
    startFromSetup();
    toast(toRandom ? '已切为乱序出题' : '已切回顺序出题');
    restoreTypingFocus();
    return;
  }
  if (e.target.closest('#btnDueReview')) {
    const dueMode = state.settings.mode === 'copy' ? 'dictation' : state.settings.mode;
    startSession({ type: 'due', mode: dueMode, count: state.settings.count });
    return;
  }
  if (e.target.closest('#btnMoreSettings')) {
    openDrawer();
  }
});

/* ---------- 共用热力工具条事件 ---------- */
function handleHeatControlClick(e, fromPractice) {
  const styleBtn = e.target.closest('[data-hm-style]');
  if (styleBtn) {
    const next = styleBtn.getAttribute('data-hm-style');
    if (HEATMAP_STYLES.indexOf(next) >= 0) {
      state.settings.heatmapStyle = next;
      save();
      updateHeatToolbars();
      if (ui.drawerOpen) renderDrawer();
      heatmapSync();
    }
    if (fromPractice) restoreTypingFocus();
    return true;
  }
  const metricBtn = e.target.closest('[data-hm-metric]');
  if (metricBtn) {
    const next = metricBtn.getAttribute('data-hm-metric');
    if (HEATMAP_METRICS.indexOf(next) >= 0) {
      state.settings.heatmapMetric = next;
      save();
      updateHeatToolbars();
      if (ui.drawerOpen) renderDrawer();
      if (ui.tab === 'stats') updateStatsRead();
      heatmapSync();
    }
    if (fromPractice) restoreTypingFocus();
    return true;
  }
  const actBtn = e.target.closest('[data-hm-act]');
  if (actBtn) {
    const act = actBtn.getAttribute('data-hm-act');
    if (act === 'alt') {
      state.settings.heatmapAlt = !state.settings.heatmapAlt;
      save();
      updateHeatToolbars();
      heatmapSync();
    } else if (act === 'sound') {
      state.settings.heatmapSound = !state.settings.heatmapSound;
      save();
      updateHeatToolbars();
      if (ui.drawerOpen) renderDrawer();
      if (state.settings.heatmapSound) playHeatSound(state.settings.heatmapStyle, 'f', true);
      toast(state.settings.heatmapSound ? '已开启装置微音效' : '已关闭装置微音效');
    } else if (act === 'close') {
      toggleHeatmap(false);
    }
    if (fromPractice) restoreTypingFocus();
    return true;
  }
  return false;
}

/* ---------- 练习舞台与皮肤专属互动 ---------- */
$('#stage').addEventListener('click', (e) => {
  const skinActEl = e.target.closest('[data-skin-act]');
  if (skinActEl) {
    const act = skinActEl.getAttribute('data-skin-act');
    if (act === 'kyoto-heat') {
      toggleHeatmap();
      restoreTypingFocus();
      return;
    }
    if (act === 'leica-safelight') {
      toggleLeicaSafelight();
      restoreTypingFocus();
      return;
    }
  }
  if (e.target.closest('#stageHeatDock')) {
    if (handleHeatControlClick(e, true)) return;
    restoreTypingFocus();
    return;
  }
  const btn = e.target.closest('button');
  const id = btn ? btn.id : '';
  if (id === 'btnStudyStart') enterStudyStep(2);
  else if (id === 'btnStudySkip') enterStudyStep(4);
  else if (btn && btn.hasAttribute('data-choice')) answerChoice(Number(btn.dataset.choice));
  else if (id === 'btnStartBig') startFromSetup();
  else if (id === 'btnAgain') { if (session) startSession(session.scope); }
  else if (id === 'btnQuit') { if (session) endSession(); }
  else if (id === 'btnSpeak') {
    if (session && isStudyPreview(session)) session.lesson.silent = false;
    if (session) playAudio(session.cur);
    restoreTypingFocus();
  }
  else if (id === 'btnSumWrong') {
    const bad = wordsForAnotherTry(session);
    startSession({ type: 'words', words: bad, mode: session.mode, count: 0 });
  } else if (id === 'btnSumWeakKeys') {
    const keys = (btn.getAttribute('data-keys') || '').split(',').filter((k) => /^[a-z]$/.test(k));
    if (keys.length) {
      startSession({ type: 'weak-keys', targetKeys: keys, mode: 'copy', count: state.settings.count || 20 });
    }
  } else if (id === 'btnSumAgain') startSession(session.scope);
  else if (id === 'btnSumIdle') { openDrawer(); }
  else if (id === 'btnGroupGo') continueGroup();
  else if (id === 'btnGroupQuit') { if (session) endSession(); }
  else restoreTypingFocus();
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
    ui.libLimit = LIB_PAGE_SIZE;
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
  } else if (btn.id === 'btnLibMore' || btn.id === 'btnLibAll') {
    const wrap = $('#libTableWrap');
    const top = wrap ? wrap.scrollTop : 0;
    ui.libLimit = btn.id === 'btnLibAll' ? 999999 : (ui.libLimit || LIB_PAGE_SIZE) + LIB_PAGE_SIZE;
    renderLibTable();
    if (wrap) wrap.scrollTop = top;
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

/* ---------- 统计画廊 ---------- */
$('#view-stats').addEventListener('click', (e) => {
  if (handleHeatControlClick(e, false)) return;
  if (e.target.closest('#btnReplayWave')) {
    heatmapStartReplay();
    return;
  }
  if (e.target.closest('#btnStatsDueReview')) {
    const dueMode = state.settings.mode === 'copy' ? 'dictation' : state.settings.mode;
    showTab('practice');
    startSession({ type: 'due', mode: dueMode, count: state.settings.count });
    return;
  }
  const wkTag = e.target.closest('[data-wk-key]');
  if (wkTag) {
    const k = wkTag.getAttribute('data-wk-key') || '';
    statsKey = statsKey === k ? '' : k;
    if (hmViews.stats) { hmViews.stats.selectedKey = statsKey; hmViews.stats.wake(); }
    updateStatsRead();
    updateWeakKeyUi();
    return;
  }
  if (e.target.closest('#btnWeakDrill')) {
    const ws = statsWeakState();
    if (!ws.diag.hasAny) {
      toast('还没有英文跟打记录，先去跟打模式练一轮吧');
      return;
    }
    const targetKeys = ws.selAlpha ? [ws.selAlpha] : ws.diag.top.slice(0, 5).map((x) => x.k);
    if (!targetKeys.length) {
      toast('样本积累中，再多跟打几词或点击画布指定单键');
      return;
    }
    showTab('practice');
    startSession({ type: 'weak-keys', targetKeys: targetKeys, mode: 'copy', count: state.settings.count || 20 });
    return;
  }
  if (e.target.closest('#btnReopenHeat')) {
    toggleHeatmap(true);
    return;
  }
  if (e.target.closest('#btnClearKeys')) {
    confirmDialog('清空全部按键统计？学习进度和词库不会动。', '清空', () => {
      heatmapStopReplay(true);
      state.keys = {};
      statsKey = '';
      statsHoverKey = '';
      if (session) { session.lastKeyAt = 0; session.replayLog = []; }
      lastReplayLog = [];
      save();
      renderStats();
      heatmapSync();
      toast('已清空按键统计');
    });
  }
});

/* ---------- 启动：打开即练 ---------- */
rebuild();
applySkin();
ui.libBook = state.settings.bookId;
if (state.settings.order !== 'random') ui.lastNonRandomOrder = state.settings.order;
renderSetup();
renderBadge();
if (!startFromSetup({ silentAuto: true })) {
  renderIdle();
}
