/* ============================================================
 * wordclack · 弹窗 / 词条编辑 / 导入导出
 * 导入统一走「候选词列表 → 人工校对 → 入库」，以后接拍照识别时
 * 只需要把识别结果塞进同一个候选列表，主干不用改。
 * ============================================================ */

const modalOpen = () => !$('#modalBackdrop').classList.contains('hidden');
function openModal(html) {
  closeSkinMenu(false);
  $('#modal').innerHTML = html;
  $('#modalBackdrop').classList.remove('hidden');
  const first = $('#modal input[type=text]');
  if (first) first.focus();
}
function closeModal() {
  $('#modalBackdrop').classList.add('hidden');
  $('#modal').innerHTML = '';
  if (ui.tab === 'practice' && session && session.state !== 'done' && !ui.drawerOpen) {
    ghost.focus({ preventScroll: true });
  }
}
function confirmDialog(text, yesLabel, onYes) {
  openModal('<h3>请确认</h3><div class="hint">' + esc(text) + '</div>' +
    '<div class="foot"><button type="button" class="btn" data-close>取消</button>' +
    '<button type="button" class="btn primary" id="mYes">' + esc(yesLabel) + '</button></div>');
  $('#mYes').onclick = () => { closeModal(); onYes(); };
}
function refreshAll() {
  rebuild();
  if (session && session.cur) {
    const updated = model.words.get(session.cur.k);
    if (updated) session.cur = updated;
    if (Array.isArray(session.words)) {
      session.words = session.words.map((x) => model.words.get(x.k) || x);
    }
  }
  renderSetup();
  renderBadge();
  if (ui.tab === 'library') renderLibrary();
  if (ui.tab === 'wrong') renderWrong();
  if (ui.tab === 'stats') renderStats();
  if (ui.tab === 'practice') {
    if (!session) {
      if (!startFromSetup({ silentAuto: true })) renderIdle();
    } else if (session.state !== 'done') {
      renderPrompt();
    }
  }
}

/* ---------- 词条增删改 ---------- */
function openWordModal(w, chapterKey) {
  const isNew = !w;
  openModal(
    '<h3>' + (isNew ? '新增单词' : '编辑单词') + '</h3>' +
    '<label class="f"><span>单词（英美拼写变体用 / 分隔，如 jeopardise/jeopardize）</span>' +
    '<input type="text" id="mWord" value="' + (w ? esc(w.v.join('/')) : '') + '"></label>' +
    '<div class="row2">' +
    '<label class="f"><span>词性</span><input type="text" id="mPos" value="' + (w ? esc(w.pos) : '') + '" placeholder="n. / v. / adj."></label>' +
    '<label class="f"><span>音标 IPA（可选）</span><input type="text" id="mIpa" value="' + (w ? esc(w.ipa) : '') + '" placeholder="/ˈætməsˌfɪr/"></label>' +
    '</div>' +
    '<label class="f"><span>释义</span><input type="text" id="mMeaning" value="' + (w ? esc(w.meaning) : '') + '"></label>' +
    '<label class="f"><span>词根助记（可选）</span><input type="text" id="mEtym" value="' + (w ? esc(w.etym) : '') + '" placeholder="如 atmo-（气）+ sphere（球）→ 大气层"></label>' +
    '<label class="f"><span>例句（可选）</span><textarea id="mExample" style="min-height:66px">' + (w ? esc(w.example) : '') + '</textarea></label>' +
    '<div class="foot"><button type="button" class="btn" data-close>取消</button>' +
    '<button type="button" class="btn primary" id="mSave">保存</button></div>');
  const doSave = () => {
    const word = $('#mWord').value.trim();
    if (!word) { toast('请填写单词'); return; }
    const pos = $('#mPos').value.trim();
    const ipa = $('#mIpa').value.trim();
    const meaning = $('#mMeaning').value.trim();
    const etym = $('#mEtym').value.trim();
    const example = $('#mExample').value.trim();
    if (isNew) {
      if (!chapterKey || !model.chapters.has(chapterKey)) { toast('请先选择章节'); return; }
      const first = word.split('/')[0].trim().toLowerCase();
      const dup = chapterWords(model.chapters.get(chapterKey)).some((x) => x.v.some((v) => v.toLowerCase() === first));
      if (dup) { toast('这一章里已经有这个词'); return; }
      const arr = state.added[chapterKey] || (state.added[chapterKey] = []);
      arr.push([uid('w'), word, pos, meaning, example, ipa, etym]);
    } else if (w.base) {
      state.overrides[w.k] = { w: word, p: pos, m: meaning, e: example, ipa: ipa, etym: etym };
    } else {
      const t = (state.added[w.ck] || []).find((x) => String(x[0]) === w.k);
      if (t) { t[1] = word; t[2] = pos; t[3] = meaning; t[4] = example; t[5] = ipa; t[6] = etym; }
    }
    save();
    closeModal();
    refreshAll();
    toast(isNew ? '已添加' : '已保存');
  };
  $('#mSave').onclick = doSave;
  $('#mWord').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); doSave(); } });
}
function deleteWord(w) {
  if (w.base) state.overrides[w.k] = { d: 1 };
  else {
    const arr = state.added[w.ck] || [];
    const i = arr.findIndex((x) => String(x[0]) === w.k);
    if (i >= 0) arr.splice(i, 1);
  }
  delete state.progress[w.k];
  save();
  refreshAll();
  toast('已删除 ' + w.w);
}
function openNameModal(title, hint, onOk) {
  openModal('<h3>' + esc(title) + '</h3><div class="hint">' + esc(hint) + '</div>' +
    '<label class="f"><span>名称</span><input type="text" id="mName"></label>' +
    '<div class="foot"><button type="button" class="btn" data-close>取消</button>' +
    '<button type="button" class="btn primary" id="mSave">创建</button></div>');
  const go = () => {
    const v = $('#mName').value.trim();
    if (!v) { toast('请填写名称'); return; }
    closeModal();
    onOk(v);
  };
  $('#mSave').onclick = go;
  $('#mName').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
}

/* ---------- 导入：解析 ---------- */
function splitCsvLine(line) {
  const out = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else quoted = false; }
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { out.push(cur.trim()); cur = ''; }
    else cur += ch;
  }
  out.push(cur.trim());
  return out;
}
function parseTextImport(text, filename) {
  const base = (filename || '').replace(/\.[^.]+$/, '') || '导入的词';
  const lines = text.split(/\r?\n/);
  const sample = lines.filter((l) => l.trim() && l.trim()[0] !== '#').slice(0, 5);
  let sep = '|';
  if (sample.length && sample.every((l) => l.indexOf('\t') >= 0)) sep = '\t';
  else if (sample.length && sample.some((l) => l.indexOf(',') >= 0) && !sample.some((l) => l.indexOf('|') >= 0)) sep = ',';
  const chapters = [];
  let cur = null;
  lines.forEach((raw) => {
    const line = raw.trim();
    if (!line) return;
    if (/^(\+\+\+|---+|===+)$/.test(line)) return;
    if (line[0] === '#') {
      cur = { name: line.replace(/^#+\s*/, '').trim() || base, words: [] };
      chapters.push(cur);
      return;
    }
    const cells = sep === ',' ? splitCsvLine(line) : line.split(sep).map((c) => c.trim());
    if (sep === ',' && cells.length && /^word$/i.test(cells[0])) return;
    const w = (cells[0] || '').trim();
    if (!w) return;
    if (!cur) { cur = { name: base, words: [] }; chapters.push(cur); }
    cur.words.push({ w: w, pos: cells[1] || '', meaning: cells[2] || '', example: cells.slice(3).join(' ') || '' });
  });
  return { chapters: chapters.filter((c) => c.words.length) };
}
function parseJsonImport(text) {
  const data = JSON.parse(text);
  if (data && data.format === 'dazi-backup' && data.state) return { backup: data.state };
  const toWord = (o) => {
    if (Array.isArray(o)) return { w: String(o[0] || ''), pos: o[1] || '', meaning: o[2] || '', example: o[3] || '' };
    if (typeof o === 'string') return { w: o, pos: '', meaning: '', example: '' };
    if (!o || typeof o !== 'object') return { w: '' };
    const w = o.word != null ? o.word : o.w;
    return {
      w: String(w || ''),
      pos: o.pos || '',
      meaning: o.meaning != null ? o.meaning : (o.m || ''),
      example: o.example != null ? o.example : (o.e || ''),
    };
  };
  const chapters = [];
  const pushChapter = (name, words, book) => {
    const ws = words.map(toWord).filter((x) => x.w.trim());
    if (ws.length) chapters.push({ name: name || '导入的词', words: ws, book: book || '' });
  };
  if (Array.isArray(data)) {
    pushChapter('导入的词', data);
  } else if (data && Array.isArray(data.books)) {
    const many = data.books.length > 1;
    data.books.forEach((b) => {
      const bname = b.name || '导入的词表';
      (b.chapters || []).forEach((c) => {
        const words = [];
        (c.groups || []).forEach((g) => g.forEach((x) => words.push(x)));
        (c.words || []).forEach((x) => words.push(x));
        // 多本词书时把书名带出来，入库时每本建独立词表；单本保持原来的行为
        pushChapter(c.name || bname, words, many ? bname : '');
      });
    });
  } else if (data && Array.isArray(data.chapters)) {
    data.chapters.forEach((c) => {
      const words = [];
      (c.groups || []).forEach((g) => g.forEach((x) => words.push(x)));
      (c.words || []).forEach((x) => words.push(x));
      pushChapter(c.name, words);
    });
  }
  return { chapters: chapters };
}
function parseImport(text, filename) {
  const t = String(text || '').replace(/^\uFEFF/, '').trim();
  if (!t) return { chapters: [] };
  if (t[0] === '{' || t[0] === '[') return parseJsonImport(t);
  return parseTextImport(t, filename);
}

/* ---------- 导入：候选列表与入库 ---------- */
function openImportModal() {
  const ocrTabs = typeof openOcrModal === 'function'
    ? '<div class="seg" style="margin-bottom:12px">' +
      '<button type="button" class="on">文本 / 文件导入</button>' +
      '<button type="button" id="mGoOcr">📷 拍照 / 截图识别</button></div>'
    : '';
  openModal(
    '<h3>导入单词</h3>' +
    ocrTabs +
    '<div class="hint">每行一条：<code>单词|词性|释义|例句</code>，也支持 Tab 分隔和 CSV。<br>' +
    '以 <code>#</code> 开头的行是章节名，例如 <code># 我的错词</code>。<br>' +
    '也可以选文件：TXT / CSV / JSON（JSON 支持本工具导出的备份，兼容 v1 与 def151b 旧备份）。<br>' +
    'JSON 里带多本词书（books 数组）时，会为每本新建独立词表。</div>' +
    '<label class="f"><span>粘贴文本</span><textarea id="mText" placeholder="# 我的错词&#10;jeopardise/jeopardize|v.|危及；损害|The storm jeopardised the crops.&#10;arid|adj.|干旱的"></textarea></label>' +
    '<label class="f"><span>或选择文件</span><input type="file" id="mFile" accept=".txt,.csv,.json,text/plain,text/csv,application/json"></label>' +
    '<div class="radio-row"><label><input type="radio" name="mTarget" value="new" checked> 新建章节</label>' +
    '<label><input type="radio" name="mTarget" value="append"> 追加到当前章节</label></div>' +
    '<div class="foot"><button type="button" class="btn" data-close>取消</button>' +
    '<button type="button" class="btn primary" id="mParse">解析并预览</button></div>');
  const goOcr = $('#mGoOcr');
  if (goOcr) goOcr.onclick = () => openOcrModal();
  $('#mFile').addEventListener('change', (e) => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      $('#mText').value = String(reader.result || '');
      $('#mText').setAttribute('data-filename', f.name);
    };
    reader.readAsText(f);
  });
  $('#mParse').onclick = () => {
    const text = $('#mText').value;
    const filename = $('#mText').getAttribute('data-filename') || '';
    const checked = $('input[name=mTarget]:checked');
    const target = checked ? checked.value : 'new';
    let parsed;
    try { parsed = parseImport(text, filename); } catch (err) { toast('解析失败：' + err.message); return; }
    if (parsed.backup) { closeModal(); restoreBackup(parsed.backup); return; }
    if (!parsed.chapters.length) { toast('没有解析出单词'); return; }
    openCandidateModal(parsed.chapters, target);
  };
}

function openCandidateModal(chapters, target) {
  const seen = new Set();
  allWords().forEach((w) => w.v.forEach((v) => seen.add(v.toLowerCase())));
  let rows = '';
  chapters.forEach((c, ci) => {
    const head = c.book ? c.book + ' · ' + c.name : c.name;
    if (chapters.length > 1) rows += '<tr><td colspan="6" class="cand-head">' + esc(head) + '</td></tr>';
    c.words.forEach((x) => {
      const first = x.w.split('/')[0].trim().toLowerCase();
      const dup = seen.has(first);
      seen.add(first);
      const tags = [];
      if (dup) tags.push('<span class="pill">已在词库</span>');
      if (x.tag) tags.push('<span class="pill' + (x.tagCls ? ' ' + esc(x.tagCls) : '') + '">' + esc(x.tag) + '</span>');
      rows += '<tr data-c="' + ci + '">' +
        '<td class="s"><input type="checkbox" class="cPick"' + (dup ? '' : ' checked') + '></td>' +
        '<td><input type="text" class="cWord" value="' + esc(x.w) + '"></td>' +
        '<td><input type="text" class="cPos" value="' + esc(x.pos) + '"></td>' +
        '<td><input type="text" class="cMeaning" value="' + esc(x.meaning) + '"></td>' +
        '<td><input type="text" class="cExample" value="' + esc(x.example) + '"></td>' +
        '<td class="s">' + tags.join(' ') + '</td></tr>';
    });
  });
  openModal(
    '<h3>校对候选词</h3>' +
    '<div class="hint">已在词库里的词默认不勾选。可以直接改错的单词或释义，勾选后导入。</div>' +
    '<div class="table-wrap" style="max-height:52vh"><table class="cand"><thead><tr><th></th><th>单词</th><th>词性</th><th>释义</th><th>例句</th><th></th></tr></thead>' +
    '<tbody>' + rows + '</tbody></table></div>' +
    '<div class="foot"><button type="button" class="btn sm" id="mAll">全选</button>' +
    '<button type="button" class="btn sm" id="mNone">全不选</button><span style="flex:1"></span>' +
    '<button type="button" class="btn" data-close>取消</button>' +
    '<button type="button" class="btn primary" id="mCommit">导入选中</button></div>');
  const trs = $$('#modal tbody tr[data-c]');
  $('#mAll').onclick = () => trs.forEach((tr) => { $('.cPick', tr).checked = true; });
  $('#mNone').onclick = () => trs.forEach((tr) => { $('.cPick', tr).checked = false; });
  $('#mCommit').onclick = () => {
    const picked = [];
    trs.forEach((tr) => {
      if (!$('.cPick', tr).checked) return;
      const w = $('.cWord', tr).value.trim();
      if (!w) return;
      picked.push({
        c: Number(tr.getAttribute('data-c')),
        w: w,
        pos: $('.cPos', tr).value.trim(),
        meaning: $('.cMeaning', tr).value.trim(),
        example: $('.cExample', tr).value.trim(),
      });
    });
    if (!picked.length) { toast('没有勾选任何单词'); return; }
    closeModal();
    commitImport(chapters, picked, target);
  };
}

function commitImport(chapters, picked, target) {
  const multiBook = target === 'new' && chapters.some((c) => c.book);
  const book = model.books.find((b) => b.id === ui.libBook);
  if (!multiBook && !book) { toast('请先选择词表'); return; }
  const byChapter = new Map();
  picked.forEach((x) => {
    const c = chapters[x.c];
    if (!byChapter.has(c)) byChapter.set(c, []);
    byChapter.get(c).push(x);
  });
  const existing = new Set();
  allWords().forEach((w) => w.v.forEach((v) => existing.add(v.toLowerCase())));
  let added = 0, skipped = 0, created = 0, booksCreated = 0;
  // 先挑出真正能新增的词（词库里已有的跳过），再决定要不要建章节和词表
  const takeNew = (words) => {
    const out = [];
    words.forEach((x) => {
      const first = x.w.split('/')[0].trim().toLowerCase();
      if (existing.has(first)) { skipped++; return; }
      existing.add(first);
      out.push(x);
    });
    return out;
  };
  const pushWords = (key, words) => {
    const arr = state.added[key] || (state.added[key] = []);
    words.forEach((x) => {
      arr.push([uid('w'), x.w, x.pos, x.meaning, x.example]);
      added++;
    });
  };
  if (target === 'append') {
    if (!model.chapters.has(ui.libChapter)) { toast('请先选择要追加的章节'); return; }
    byChapter.forEach((words) => pushWords(ui.libChapter, takeNew(words)));
  } else if (multiBook) {
    // 多本词书：按书名分组，每本建一个独立词表
    const groups = new Map();
    byChapter.forEach((words, c) => {
      if (!groups.has(c.book)) groups.set(c.book, []);
      groups.get(c.book).push({ c: c, words: takeNew(words) });
    });
    let firstKey = '';
    groups.forEach((list, bookName) => {
      const usable = list.filter((it) => it.words.length);
      if (!usable.length) return; // 这一本全是重复词，不建空词表
      let own = state.books.find((b) => b.name === bookName);
      if (!own) {
        own = { id: uid('b'), name: bookName };
        state.books.push(own);
        booksCreated++;
      }
      usable.forEach((it) => {
        const id = uid('c');
        state.chapters.push({ id: id, bookId: own.id, name: it.c.name });
        const key = own.id + '/' + id;
        pushWords(key, it.words);
        if (!firstKey) firstKey = key;
        created++;
      });
    });
    if (firstKey) { ui.libBook = firstKey.split('/')[0]; ui.libChapter = firstKey; }
  } else {
    byChapter.forEach((words, c) => {
      const id = uid('c');
      state.chapters.push({ id: id, bookId: book.id, name: c.name });
      pushWords(book.id + '/' + id, takeNew(words));
      ui.libChapter = book.id + '/' + id;
      created++;
    });
  }
  ui.libQuery = '';
  save();
  refreshAll();
  const parts = ['新增 ' + added + ' 词'];
  if (skipped) parts.push('跳过已在词库的 ' + skipped + ' 个');
  if (booksCreated) parts.push('新建 ' + booksCreated + ' 本词表、' + created + ' 个章节');
  else if (created) parts.push('新建 ' + created + ' 个章节');
  toast('导入完成：' + parts.join('，'));
}

/* ---------- 导出与备份 ---------- */
function download(text, name, type) {
  const blob = new Blob([text], { type: type + ';charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
function openExportModal() {
  const c = model.chapters.get(ui.libChapter);
  openModal(
    '<h3>导出</h3>' +
    '<div class="hint"><b>备份全部</b>：一个 JSON 文件，包含你的词库改动、全部学习进度、按键统计与皮肤偏好。换电脑或清缓存后，用「导入」选它就能恢复。建议定期备份。</div>' +
    '<button type="button" class="btn primary block" id="mBackup" style="margin-bottom:16px">备份全部（JSON）</button>' +
    '<div class="hint"><b>导出当前章节</b>：纯文本，<code>单词|词性|释义|例句</code> 格式，方便分享或再导入。</div>' +
    '<button type="button" class="btn block" id="mChapter"' + (c ? '' : ' disabled') + '>导出「' + esc(c ? c.name : '未选择章节') + '」（TXT）</button>' +
    '<div class="foot"><button type="button" class="btn" data-close>关闭</button></div>');
  $('#mBackup').onclick = () => {
    const data = { format: 'dazi-backup', v: 1, exportedAt: new Date().toISOString(), state: state };
    download(JSON.stringify(data, null, 2), 'dazi-backup-' + todayStr() + '.json', 'application/json');
    closeModal();
    toast('备份已下载');
  };
  $('#mChapter').onclick = () => {
    const lines = ['# ' + c.name];
    c.groups.forEach((g, i) => {
      if (i) lines.push('---');
      g.forEach((w) => lines.push([w.v.join('/'), w.pos, w.meaning, w.example].join('|')));
    });
    download(lines.join('\n') + '\n', c.name + '.txt', 'text/plain');
    closeModal();
  };
}
function restoreBackup(raw) {
  confirmDialog('恢复备份会覆盖当前的词库改动和学习进度，确定继续吗？', '恢复备份', () => {
    const prevSkin = state.settings.skin;
    const prevSafe = state.settings.leicaSafelight;
    const hasBackupSkin = raw && raw.settings && SKIN_IDS.indexOf(raw.settings.skin) >= 0;
    state = normalizeState(raw);
    if (!hasBackupSkin) {
      state.settings.skin = prevSkin;
      state.settings.leicaSafelight = prevSafe;
    }
    statsKey = '';
    statsHoverKey = '';
    heatmapStopReplay(true);
    clearBlind(session);
    session = null;
    clearInterval(clockId);
    save();
    rebuild();
    applySkin();
    renderSetup();
    renderBadge();
    if (!startFromSetup({ silentAuto: true })) renderIdle();
    if (ui.tab === 'library') renderLibrary();
    if (ui.tab === 'wrong') renderWrong();
    if (ui.tab === 'stats') renderStats();
    heatmapSync();
    toast('备份已恢复');
  });
}
