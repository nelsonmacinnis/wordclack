/* 五步学习与同轮复测。阶段、队列、复测结果只属于当前练习，不写入长期进度。 */
const STUDY_STEPS = ['认识', '跟打', '回忆', '默写', '应用'];
const RETEST_GAP = 3;

function needsLesson(s) {
  // 专项复习直接检索记忆，避免先展示答案。
  return !s.retest && state.settings.guided && state.settings.pace === 'learn' &&
    s.mode === 'dictation' && s.scope.type === 'chapter' && !P(s.cur.k).c;
}
function lessonChanged(s) {
  return s && s.state === 'typing' && !s.redoing && !!s.lesson !== needsLesson(s);
}
function countsTyping(s) {
  return !isWarmup(s) && !s.retest && !(s.lesson && s.lesson.recorded);
}

function isWarmup(s) {
  return !!s.lesson && s.lesson.step <= 3;
}
function isChoice(s) {
  return !!s.lesson && s.lesson.step === 5 && !!s.lesson.exercise.choices &&
    s.state === 'typing' && !s.redoing;
}
function isStudyPreview(s) {
  return !!s.lesson && s.lesson.step === 1;
}

// 只挖掉完整的词或短语。避免把 art 从 party 中挖掉，或把不同词形当作原形。
function makeCloze(w) {
  const text = w.example.trim();
  if (!text) return '';
  const forms = w.v.slice().sort((a, b) => b.length - a.length).map(reEsc).join('|');
  const pattern = new RegExp('(^|[^a-zA-Z])(?:' + forms + ')(?![a-zA-Z])', 'gi');
  const masked = text.replace(pattern, '$1\u0001');
  if (!masked.includes('\u0001') || !/[a-zA-Z]/.test(masked)) return '';
  return esc(masked).replace(/\u0001/g, '<span class="blank">_____</span>');
}

function applicationExercise(w, words) {
  const cloze = makeCloze(w);
  if (cloze) return { cloze: cloze };
  // 没有合适的原句时用真实词义辨析，优先选本轮其他同词性的词。
  const labels = new Set([w.meaning]);
  const add = (other) => {
    if (other.meaning && !other.v.some((v) => w.v.includes(v))) labels.add(other.meaning);
    return labels.size >= 3;
  };
  words.some((other) => other.pos === w.pos && add(other));
  if (labels.size < 3) words.some(add);
  if (labels.size < 3) {
    for (const other of model.words.values()) if (add(other)) break;
  }
  return { choices: shuffle(Array.from(labels)) };
}

function enterStudyStep(step) {
  const s = session;
  const lesson = s.lesson;
  if (!lesson || (step !== 1 && step <= lesson.step) || step > 5) return;
  if (step === 2 && lesson.silent) {
    lesson.silent = false;
    playAudio(s.cur);
  }
  if (step === 5) lesson.exercise = applicationExercise(s.cur, s.words);
  lesson.step = step;
  s.typed = '';
  if (step === 3) {
    // 预填约四成字母，至少保留一个字母供回忆。允许退格改用其他拼写变体。
    const n = Math.min(s.cur.w.length - 1, Math.max(1, Math.round(s.cur.w.length * .4)));
    s.typed = s.cur.w.slice(0, n);
  }
  s.state = 'typing';
  s.wordStartAt = 0;
  s.lastKeyAt = 0;
  s.hinted = false;
  s.hasTyped = false;
  ghost.value = s.typed;
  renderStage();
  restoreTypingFocus();
}

function answerChoice(index) {
  const s = session;
  if (!s || !isChoice(s)) return;
  const meaning = s.lesson.exercise.choices[index];
  if (meaning == null) return;
  s.typed = s.cur.w;
  finishWord(meaning === s.cur.meaning ? 'ok' : 'wrong');
  restoreTypingFocus();
}

function studyHeadHtml(s) {
  if (s.retest) {
    return '<div class="study-retest" role="status">错词复测 <span>第 ' +
      (s.retest.index + 1) + ' 词</span></div>';
  }
  if (!s.lesson) return '';
  const step = s.lesson.step;
  return '<ol class="study-steps" aria-label="学习阶段">' +
    STUDY_STEPS.map((name, i) => {
      const n = i + 1;
      const attr = n === step ? ' aria-current="step"' : n < step ? ' class="past"' : '';
      return '<li' + attr + '><b>' + n + '</b>' + name + '</li>';
    }).join('') + '</ol>';
}

function studyPrompt(s, speaker, meta) {
  const w = s.cur;
  if (s.lesson.step <= 2) return speaker + meaningHtml(w, true) + meta + exampleHtml(w);
  if (s.lesson.step < 5) return speaker + meaningHtml(w, true);
  if (isChoice(s)) {
    return speaker + '<div class="listen-tip">选择这个词的含义</div>' +
      '<div class="study-choices">' + s.lesson.exercise.choices.map((meaning, i) =>
        '<button type="button" data-choice="' + i + '"><b>' + (i + 1) + '</b>' + esc(meaning) + '</button>'
      ).join('') + '</div>';
  }
  if (s.lesson.exercise.cloze) {
    return speaker + '<div class="study-cloze">' + s.lesson.exercise.cloze + '</div>';
  }
  return speaker + meaningHtml(w, true);
}

function studyTip(s) {
  if (s.retest) return '不看答案，再试一次 · 复测不重复计分';
  if (!s.lesson) return '';
  switch (s.lesson.step) {
    case 1:
      return '<button type="button" class="btn sm primary" id="btnStudyStart">开始跟打 ↵</button>' +
        '<button type="button" class="study-skip" id="btnStudySkip">已认识，直接默写 →</button>';
    case 2: return '照着拼写一遍，打对后进入回忆';
    case 3: return '补全剩下的字母';
    case 4: return '根据释义默写完整单词';
    case 5: return isChoice(s) ? '按数字键或点击选项' : '根据例句，拼出空缺的词';
  }
}

// 每个词只产生一条结果。前 3 步用于练习，默写与应用合并判分，首次失误即保留。
function handleStudyAnswer(s, final) {
  const lesson = s.lesson;
  if (!lesson) return false;
  if (lesson.step <= 3) {
    if (lesson.step === 1 || final === 'ok') enterStudyStep(lesson.step + 1);
    else { shakeSlots(); toast('再试一下，按 Tab 补一个字母'); }
    return true;
  }
  if (lesson.step === 4 && final === 'ok') {
    lesson.elapsed = s.wordStartAt ? Date.now() - s.wordStartAt : 0;
    lesson.letters = s.typed.length;
    enterStudyStep(5);
    return true;
  }
  if (lesson.recorded) {
    // 默写已失误且已计分，应用仍可完成，但不能再写一条成绩。
    showExtraResult(s, final);
    return true;
  }
  lesson.recorded = true;
  return false;
}

function scheduleRetest(s, result) {
  if (result.result === 'ok' || s.mode === 'copy' || state.settings.pace !== 'learn' ||
      !state.settings.retest) return;
  s.retests.push({ index: s.i, after: s.results.length + RETEST_GAP, mode: s.mode, result: result });
  result.retest = 'pending';
}

// 原题游标 s.i 只在开始下一道原题时移动。复测不占本轮词数，也不再入队。
function beginDueRetest(s) {
  const oldMode = s.mode;
  if (s.retest) {
    s.mode = s.retest.resumeMode;
    s.retest = null;
  }
  const next = s.retests[0];
  if (!next || (s.results.length < next.after && s.i + 1 < s.words.length)) {
    if (s.mode !== oldMode) renderCtrlBar();
    return false;
  }
  s.retest = s.retests.shift();
  s.retest.resumeMode = s.mode;
  s.mode = s.retest.mode;
  if (s.mode !== oldMode) renderCtrlBar();
  beginWord(false);
  return true;
}

function showExtraResult(s, final) {
  s.lastResult = final;
  s.wordStartAt = 0;
  if (s.retest) s.retest.result.retest = final;
  s.state = final === 'ok' ? 'reveal' : 'rewrite';
  if (s.state === 'rewrite') {
    s.typed = '';
    ghost.value = '';
  }
  renderStage();
  if (s.mode === 'dictation') playAudio(s.cur);
}
