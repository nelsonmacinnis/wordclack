/* ============================================================
 * wordclack · 7 套艺术皮肤引擎（Solari / Playdate / Kyoto / Nomos / Leica / Nagra / Swiss）
 * 负责全站统一 Token 切换、皮肤专属舞台机械/光学/排版互动、静止自动停帧。
 * ============================================================ */

const SWISS_PALETTES = [
  { name: '朱红',   accent: '#e1251b', ink: '#ffffff', soft: '#fbe4e2', rgb: [225, 37, 27] },
  { name: '钴蓝',   accent: '#0046ad', ink: '#ffffff', soft: '#e0eaf9', rgb: [0, 70, 173] },
  { name: '信号黄', accent: '#e6a800', ink: '#111111', soft: '#fcf2ce', rgb: [204, 144, 0] },
  { name: '松绿',   accent: '#007a4d', ink: '#ffffff', soft: '#dbf2e8', rgb: [0, 122, 77] },
  { name: '洋红',   accent: '#c81458', ink: '#ffffff', soft: '#f9e0ea', rgb: [200, 20, 88] },
  { name: '信号橙', accent: '#e54d1a', ink: '#ffffff', soft: '#fce7df', rgb: [229, 77, 26] },
];

const skinRt = {
  menuOpen: false,
  solariWordKey: '',
  solariTokens: [],
  playdateCrankDeg: 0,
  swissStep: 0,
  swissPaletteIdx: 0,
  swissLayoutIdx: 0,
  nagra: {
    angleL: 0,
    angleR: 22,
    reelVel: 0,
    vuPos: 0,
    vuVel: 0,
    rafId: 0,
    lastT: 0,
  },
};

function getSkin() {
  const id = state && state.settings ? state.settings.skin : 'solari';
  return SKIN_IDS.indexOf(id) >= 0 ? id : 'solari';
}
function getSkinMeta(id) {
  const target = id || getSkin();
  return SKINS.find((x) => x.id === target) || SKINS[0];
}
function getSwissPalette() {
  return SWISS_PALETTES[skinRt.swissPaletteIdx % SWISS_PALETTES.length];
}
function isLeicaSafelight() {
  return getSkin() === 'leica' && !!(state && state.settings && state.settings.leicaSafelight);
}

/* ---------- Nagra 惯性双盘与 Modulometer VU 物理引擎（静止自动停帧 0% CPU） ---------- */
function nagraApplyDom() {
  const st = skinRt.nagra;
  const rL = $('#nagraReelL');
  const rR = $('#nagraReelR');
  const vu = $('#nagraVuNeedle');
  const led = $('#nagraPilotLed');
  if (rL) rL.setAttribute('transform', 'rotate(' + st.angleL.toFixed(2) + ' 50 50)');
  if (rR) rR.setAttribute('transform', 'rotate(' + st.angleR.toFixed(2) + ' 50 50)');
  if (vu) {
    const deg = -44 + Math.max(-0.08, Math.min(1.08, st.vuPos)) * 84;
    vu.setAttribute('transform', 'rotate(' + deg.toFixed(2) + ' 90 88)');
  }
  if (led) {
    led.classList.toggle('hot', Math.abs(st.reelVel) > 0.4 || st.vuPos > 0.12);
  }
}

function nagraStop() {
  const st = skinRt.nagra;
  if (st.rafId) {
    cancelAnimationFrame(st.rafId);
    st.rafId = 0;
  }
  st.lastT = 0;
  const stage = $('#stage');
  if (stage) stage.dataset.nagraAnimating = '0';
}

function nagraTick(now) {
  const st = skinRt.nagra;
  st.rafId = 0;
  if (getSkin() !== 'nagra' || (typeof ui !== 'undefined' && ui.tab !== 'practice')) {
    nagraStop();
    return;
  }
  const dt = st.lastT ? Math.min(0.05, Math.max(0.001, (now - st.lastT) / 1000)) : 0.016;
  st.lastT = now;

  /* 磁带双盘惯性阻尼旋转 */
  st.reelVel *= Math.exp(-dt * 2.75);
  st.angleL = (st.angleL + st.reelVel * dt * 26) % 360;
  st.angleR = (st.angleR + st.reelVel * dt * 26) % 360;

  /* Modulometer VU 针欠阻尼弹簧回弹 */
  const acc = -54 * st.vuPos - 8.6 * st.vuVel;
  st.vuVel += acc * dt;
  st.vuPos = Math.max(-0.08, Math.min(1.12, st.vuPos + st.vuVel * dt));

  nagraApplyDom();

  const stillMoving = Math.abs(st.reelVel) > 0.045 || Math.abs(st.vuPos) > 0.004 || Math.abs(st.vuVel) > 0.02;
  const stage = $('#stage');
  if (stillMoving) {
    if (stage) stage.dataset.nagraAnimating = '1';
    st.rafId = requestAnimationFrame(nagraTick);
  } else {
    st.reelVel = 0;
    st.vuPos = 0;
    st.vuVel = 0;
    nagraApplyDom();
    if (stage) stage.dataset.nagraAnimating = '0';
  }
}

function nagraImpulse(hit, isBackspace) {
  if (getSkin() !== 'nagra') return;
  if (typeof ui !== 'undefined' && ui.tab !== 'practice') return;
  const st = skinRt.nagra;
  if (isBackspace) {
    st.reelVel = Math.max(-14, st.reelVel - 6.5);
    st.vuVel += 2.6;
  } else {
    st.reelVel = Math.min(26, st.reelVel + 10.2);
    st.vuVel += hit ? 7.6 : 11.4;
  }
  if (!st.rafId) {
    st.lastT = performance.now();
    const stage = $('#stage');
    if (stage) stage.dataset.nagraAnimating = '1';
    st.rafId = requestAnimationFrame(nagraTick);
  }
}

/* ---------- 全站皮肤应用与顶栏切换器 ---------- */
function syncSwissRootTokens() {
  const pal = getSwissPalette();
  const root = document.documentElement;
  root.style.setProperty('--swiss-accent', pal.accent);
  root.style.setProperty('--swiss-accent-ink', pal.ink);
  root.style.setProperty('--swiss-accent-soft', pal.soft);
}

function renderTopbarSkin() {
  const meta = getSkinMeta();
  const sw = $('#skinSwatch');
  const lbl = $('#skinLbl');
  const btn = $('#skinBtn');
  const logo = $('#brandLogo');
  if (sw) sw.style.background = 'linear-gradient(135deg, ' + meta.swatch[0] + ' 48%, ' + meta.swatch[1] + ' 52%)';
  if (lbl) lbl.textContent = meta.short;
  if (btn) btn.title = '当前皮肤：' + meta.code + ' ' + meta.name + ' · 点击一键切换（Alt+T）';
  if (logo) {
    const marks = {
      solari: '06',
      playdate: 'PD',
      kyoto: '辞',
      nomos: '10',
      leica: 'M',
      nagra: 'IV',
      swiss: '15',
    };
    logo.textContent = marks[meta.id] || 'W';
  }
  renderSkinMenu();
}

function renderSkinMenu() {
  const menu = $('#skinMenu');
  if (!menu) return;
  const cur = getSkin();
  menu.innerHTML =
    '<div class="skin-menu-head"><span>7 套艺术皮肤</span><kbd>Alt+T</kbd></div>' +
    SKINS.map((sk) =>
      '<button type="button" class="skin-opt' + (sk.id === cur ? ' on' : '') + '" data-pick-skin="' + sk.id + '" role="menuitem">' +
      '<span class="skin-opt-sw" style="background:linear-gradient(135deg,' + sk.swatch[0] + ' 48%,' + sk.swatch[1] + ' 52%)"></span>' +
      '<span class="skin-opt-meta"><b>' + esc(sk.code + ' ' + sk.name) + '</b><small>' + esc(sk.desc) + '</small></span>' +
      (sk.id === cur ? '<span class="skin-opt-ck">●</span>' : '') +
      '</button>').join('');
}

function openSkinMenu() {
  skinRt.menuOpen = true;
  renderSkinMenu();
  const menu = $('#skinMenu');
  const caret = $('#skinMenuBtn');
  if (menu) menu.classList.remove('hidden');
  if (caret) caret.setAttribute('aria-expanded', 'true');
}

function closeSkinMenu(restoreFocus) {
  if (!skinRt.menuOpen) return;
  skinRt.menuOpen = false;
  const menu = $('#skinMenu');
  const caret = $('#skinMenuBtn');
  if (menu) menu.classList.add('hidden');
  if (caret) caret.setAttribute('aria-expanded', 'false');
  if (restoreFocus && typeof restoreTypingFocus === 'function') restoreTypingFocus();
}

function applySkin() {
  const skin = getSkin();
  const root = document.documentElement;
  root.dataset.skin = skin;
  if (skin === 'leica' && state.settings.leicaSafelight) {
    root.dataset.leicaSafelight = '1';
  } else {
    delete root.dataset.leicaSafelight;
  }
  syncSwissRootTokens();
  if (skin !== 'nagra') nagraStop();
  renderTopbarSkin();

  /* 清除上一皮肤缓存的舞台壳体，重建当前皮肤舞台 */
  const topEl = $('#skinTop');
  if (topEl && topEl.dataset.skinBuilt && topEl.dataset.skinBuilt !== skin) {
    topEl.dataset.skinBuilt = '';
    topEl.innerHTML = '';
  }
  skinRt.solariWordKey = '';
  skinRt.solariTokens = [];

  if (typeof session !== 'undefined' && session) {
    if (session.state !== 'done') {
      renderSlots();
      skinRenderStageChrome(session);
      updateHeadValues();
    } else {
      skinRenderStageChrome(session);
    }
  } else {
    skinRenderStageChrome(null);
  }
  if (typeof ui !== 'undefined' && ui.drawerOpen && typeof renderDrawer === 'function') {
    renderDrawer();
  }
  if (typeof heatmapOnSkinChange === 'function') heatmapOnSkinChange();
}

function setSkin(id, opts) {
  if (SKIN_IDS.indexOf(id) < 0) return;
  const options = opts || {};
  state.settings.skin = id;
  save();
  applySkin();
  closeSkinMenu(false);
  if (options.toast) {
    const meta = getSkinMeta(id);
    toast('皮肤：' + meta.code + ' ' + meta.name);
  }
}

function cycleSkin() {
  const cur = getSkin();
  const next = SKIN_IDS[(SKIN_IDS.indexOf(cur) + 1) % SKIN_IDS.length];
  setSkin(next, { toast: true });
}

function toggleLeicaSafelight(forceVal) {
  const next = typeof forceVal === 'boolean' ? forceVal : !state.settings.leicaSafelight;
  state.settings.leicaSafelight = next;
  save();
  if (getSkin() === 'leica') {
    if (next) document.documentElement.dataset.leicaSafelight = '1';
    else delete document.documentElement.dataset.leicaSafelight;
    const btn = $('[data-skin-act="leica-safelight"]');
    if (btn) {
      btn.classList.toggle('on', next);
      btn.setAttribute('aria-pressed', next ? 'true' : 'false');
    }
    if (typeof heatmapOnSkinChange === 'function') heatmapOnSkinChange();
    toast(next ? '徕卡暗房红灯：已开启' : '徕卡暗房红灯：已关闭');
  }
  if (typeof ui !== 'undefined' && ui.drawerOpen && typeof renderDrawer === 'function') renderDrawer();
}

/* ---------- 京都朱红「热」印双向同步 ---------- */
function skinSyncHeatSeal() {
  const seal = $('[data-skin-act="kyoto-heat"]');
  if (!seal) return;
  const on = !!(state && state.settings && state.settings.heatmapOn);
  seal.classList.toggle('on', on);
  seal.classList.toggle('off', !on);
  seal.setAttribute('aria-pressed', on ? 'true' : 'false');
  seal.title = on ? '朱红「热」印 · 点击收起热力画布（Alt+H）' : '朱红「热」印 · 点击盖印开启热力画布（Alt+H）';
}

/* ---------- 换词钩子（Swiss 动态重组、Solari 翻页基线） ---------- */
function skinOnWordChange(s) {
  skinRt.solariWordKey = '';
  skinRt.solariTokens = [];
  if (!s || !s.cur) return;
  skinRt.swissStep++;
  let hash = s.i * 7 + skinRt.swissStep;
  const word = s.cur.w || '';
  for (let i = 0; i < word.length; i++) hash = (hash * 31 + word.charCodeAt(i)) & 0x7fffffff;
  const nextPal = (skinRt.swissPaletteIdx + 1 + (hash % (SWISS_PALETTES.length - 1))) % SWISS_PALETTES.length;
  skinRt.swissPaletteIdx = nextPal;
  skinRt.swissLayoutIdx = (skinRt.swissLayoutIdx + 1 + (hash % 3)) % 4;
  syncSwissRootTokens();
  if (getSkin() === 'swiss' && typeof heatmapOnSkinChange === 'function') {
    heatmapOnSkinChange();
  }
}

/* ---------- 敲键物理钩子（Nagra 双盘 + VU / Playdate 摇柄） ---------- */
function skinOnKeystroke(ck, hit, isBackspace) {
  const skin = getSkin();
  if (skin === 'nagra') {
    nagraImpulse(hit, isBackspace);
  } else if (skin === 'playdate') {
    skinRt.playdateCrankDeg = (skinRt.playdateCrankDeg + (isBackspace ? -24 : 36)) % 360;
    const arm = $('#pdCrankArm');
    if (arm) arm.setAttribute('transform', 'rotate(' + skinRt.playdateCrankDeg + ' 14 14)');
  }
}

/* ---------- Solari 3D 机械翻页字母卡渲染 ---------- */
function skinRenderSlotsHtml(items, s) {
  if (getSkin() !== 'solari') return null;
  const wordKey = (s.cur ? s.cur.k : '') + ':' + s.i + ':' + s.mode + ':' + s.state;
  const isNewWord = skinRt.solariWordKey !== wordKey;
  const prev = isNewWord ? [] : skinRt.solariTokens;
  const nextTokens = [];

  let html = '';
  let stagger = 0;
  const activeInput = (s.state === 'typing' || s.state === 'rewrite') && !isStudyPreview(s) && !isChoice(s);
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const tok = it.cls + ':' + it.ch;
    nextTokens.push(tok);
    if (activeInput && it.idx === 0 && s.typed.length === 0) {
      html += '<span class="caret solari-caret"></span>';
    }
    if (it.isSp) {
      html += '<span class="ch flap-space ' + it.cls + '" aria-hidden="true">&nbsp;</span>';
    } else if (it.cls === 'todo' && !it.ch) {
      /* 关闭「显示字母长度」时不渲染空翻页卡，防止泄露词长 */
    } else {
      const changed = isNewWord ? (it.ch !== '' && it.ch !== '_') : (prev[i] !== tok);
      const isCur = activeInput && it.idx === s.typed.length;
      const disp = it.ch === '_' ? '·' : it.ch;
      html += '<span class="ch flap ' + it.cls + (isCur ? ' is-cur' : '') + (changed ? ' flap-anim' : '') +
        '" style="--fi:' + (isNewWord ? Math.min(stagger++, 14) : 0) + '">' +
        '<span class="flap-glyph">' + (disp ? esc(disp) : '&nbsp;') + '</span>' +
        '<span class="flap-hinge" aria-hidden="true"></span>' +
        '</span>';
    }
    if (activeInput && it.idx === s.typed.length - 1) {
      html += '<span class="caret solari-caret"></span>';
    }
  }
  if (!items.length && activeInput) {
    html = '<span class="caret solari-caret"></span>';
  }
  skinRt.solariWordKey = wordKey;
  skinRt.solariTokens = nextTokens;
  return html;
}

/* ---------- 各皮肤专属舞台构筑 ---------- */
function chapterLabelForSkin(s) {
  const chapKey = (s && s.scope && s.scope.type === 'chapter')
    ? s.scope.key
    : (state.settings.bookId + '/' + state.settings.chapterId);
  if (s && s.scope && s.scope.type === 'due') return '今日到期复习';
  if (s && s.scope && s.scope.type === 'weak-keys') {
    const ks = (s.scope.targetKeys || []).filter((k) => /^[a-z]$/.test(k)).slice(0, 5);
    return ks.length ? ('弱键特训 · ' + ks.map((k) => k.toUpperCase()).join(' / ')) : '弱键特训';
  }
  if (s && s.scope && s.scope.type === 'wrong') return '错词本专项';
  if (s && s.scope && s.scope.type === 'words') return '本轮错词复练';
  const c = model.chapters.get(chapKey);
  if (!c) return '未选章节';
  const b = model.books.find((x) => x.id === chapKey.split('/')[0]);
  return (b && model.books.length > 1) ? (b.name + ' · ' + c.name) : c.name;
}

function modeMetaForSkin(s) {
  const id = (s && s.mode) || state.settings.mode;
  return MODES.find((m) => m.id === id) || MODES[0];
}

function buildNomosDialsHtml() {
  /* 生成 60 格极细刻度的 SVG 路径 */
  const progTicks = [];
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2 - Math.PI / 2;
    const major = i % 5 === 0;
    const r1 = major ? 37.5 : 40.5;
    const r2 = 44.5;
    progTicks.push('<line x1="' + (50 + Math.cos(a) * r1).toFixed(1) + '" y1="' + (50 + Math.sin(a) * r1).toFixed(1) +
      '" x2="' + (50 + Math.cos(a) * r2).toFixed(1) + '" y2="' + (50 + Math.sin(a) * r2).toFixed(1) +
      '" stroke="' + (major ? '#1a1b1d' : '#9c988e') + '" stroke-width="' + (major ? '1.1' : '0.6') + '"/>');
  }
  const wpmTicks = [];
  for (let i = 0; i <= 24; i++) {
    const deg = -135 + (i / 24) * 270;
    const a = (deg - 90) * Math.PI / 180;
    const major = i % 4 === 0;
    const red = i >= 18;
    const r1 = major ? 37 : 40.5;
    const r2 = 44.5;
    wpmTicks.push('<line x1="' + (50 + Math.cos(a) * r1).toFixed(1) + '" y1="' + (50 + Math.sin(a) * r1).toFixed(1) +
      '" x2="' + (50 + Math.cos(a) * r2).toFixed(1) + '" y2="' + (50 + Math.sin(a) * r2).toFixed(1) +
      '" stroke="' + (red ? '#b82929' : (major ? '#1a1b1d' : '#9c988e')) + '" stroke-width="' + (major ? '1.1' : '0.6') + '"/>');
  }

  return '<div class="nomos-deck">' +
    '<div class="nomos-dial-box">' +
      '<svg class="nomos-svg" viewBox="0 0 100 100" aria-label="进度表盘">' +
        '<circle cx="50" cy="50" r="47" fill="#faf8f3" stroke="#1a1b1d" stroke-width="1"/>' +
        '<circle cx="50" cy="50" r="45.2" fill="none" stroke="#e4e0d5" stroke-width="0.5"/>' +
        progTicks.join('') +
        '<text x="50" y="22" text-anchor="middle" class="nomos-num">0</text>' +
        '<text x="79" y="53" text-anchor="middle" class="nomos-num">25</text>' +
        '<text x="50" y="84" text-anchor="middle" class="nomos-num">50</text>' +
        '<text x="21" y="53" text-anchor="middle" class="nomos-num">75</text>' +
        '<text x="50" y="67" text-anchor="middle" class="nomos-sub">PROG</text>' +
        '<g id="nomosProgHand" class="nomos-hand" transform="rotate(0 50 50)">' +
          '<line x1="50" y1="58" x2="50" y2="15" stroke="#1749c4" stroke-width="1.8" stroke-linecap="round"/>' +
          '<circle cx="50" cy="50" r="2.6" fill="#1749c4"/>' +
        '</g>' +
      '</svg>' +
      '<div class="nomos-dial-cap"><span>PROGRESS</span><b id="nomosProgVal">0%</b></div>' +
    '</div>' +

    '<div class="nomos-specimen">' +
      '<div class="nomos-brand-row"><span>GLASHÜTTE · INSTRUMENT NO. 10</span><span id="nomosSpecNo">SPECIMEN 01/20</span></div>' +
      '<div class="nomos-spec-title" id="nomosSpecChap">WORDCLACK</div>' +
      '<div class="nomos-spec-meta"><span id="nomosSpecMode">MODE: DICTATION</span><span>·</span><span id="nomosSpecPace">PACE: LEARN</span><span>·</span><span>ACCURACY <b id="nomosSpecAcc">100%</b></span></div>' +
    '</div>' +

    '<div class="nomos-dial-box">' +
      '<svg class="nomos-svg" viewBox="0 0 100 100" aria-label="WPM 速度表盘">' +
        '<circle cx="50" cy="50" r="47" fill="#faf8f3" stroke="#1a1b1d" stroke-width="1"/>' +
        '<circle cx="50" cy="50" r="45.2" fill="none" stroke="#e4e0d5" stroke-width="0.5"/>' +
        wpmTicks.join('') +
        '<text x="28" y="75" text-anchor="middle" class="nomos-num">0</text>' +
        '<text x="50" y="23" text-anchor="middle" class="nomos-num">60</text>' +
        '<text x="72" y="75" text-anchor="middle" class="nomos-num">120</text>' +
        '<text x="50" y="67" text-anchor="middle" class="nomos-sub">WPM</text>' +
        '<g id="nomosWpmHand" class="nomos-hand" transform="rotate(-135 50 50)">' +
          '<line x1="50" y1="58" x2="50" y2="15" stroke="#1749c4" stroke-width="1.8" stroke-linecap="round"/>' +
          '<circle cx="50" cy="50" r="2.6" fill="#1749c4"/>' +
        '</g>' +
      '</svg>' +
      '<div class="nomos-dial-cap"><span>CADENCE</span><b id="nomosWpmVal">0 WPM</b></div>' +
    '</div>' +
  '</div>';
}

function buildNagraReelSvg(id, tapeId) {
  return '<svg class="nagra-reel-svg" viewBox="0 0 100 100" aria-hidden="true">' +
    '<defs><linearGradient id="nabMetal' + id + '" x1="0" y1="0" x2="1" y2="1">' +
      '<stop offset="0%" stop-color="#f0ece0"/><stop offset="48%" stop-color="#c8c2b4"/><stop offset="100%" stop-color="#e4dfd2"/>' +
    '</linearGradient></defs>' +
    '<circle cx="50" cy="50" r="47" fill="#141619" stroke="#857f72" stroke-width="1.2"/>' +
    '<circle id="' + tapeId + '" cx="50" cy="50" r="35" fill="#2a221c" stroke="#3c3027" stroke-width="1"/>' +
    '<g id="' + id + '" transform="rotate(0 50 50)">' +
      '<circle cx="50" cy="50" r="44" fill="none" stroke="url(#nabMetal' + id + ')" stroke-width="5.5"/>' +
      '<path d="M50 11 L58 34 L42 34 Z M84 69 L60 64 L68 50 Z M16 69 L32 50 L40 64 Z" fill="url(#nabMetal' + id + ')" opacity="0.94"/>' +
      '<circle cx="50" cy="50" r="15" fill="url(#nabMetal' + id + ')" stroke="#6f695d" stroke-width="1"/>' +
      '<circle cx="50" cy="50" r="6" fill="#1a1c1f" stroke="#a69f90" stroke-width="1.2"/>' +
      '<line x1="50" y1="36" x2="50" y2="41" stroke="#3b3833" stroke-width="1.4"/>' +
      '<line x1="62" y1="57" x2="58" y2="54" stroke="#3b3833" stroke-width="1.4"/>' +
      '<line x1="38" y1="57" x2="42" y2="54" stroke="#3b3833" stroke-width="1.4"/>' +
    '</g>' +
  '</svg>';
}

function buildNagraDeckHtml() {
  return '<div class="nagra-deck">' +
    '<div class="nagra-reel-box">' + buildNagraReelSvg('nagraReelL', 'nagraTapeL') + '</div>' +
    '<div class="nagra-center">' +
      '<div class="nagra-plate"><span class="nagra-pilot" id="nagraPilotLed"></span><span>NAGRA IV-S · 7½ IPS</span><span id="nagraChap">WORDCLACK</span></div>' +
      '<div class="nagra-vu-well">' +
        '<svg class="nagra-vu-svg" viewBox="0 0 180 96" aria-label="Nagra Modulometer VU 表">' +
          '<rect x="2" y="2" width="176" height="92" rx="5" fill="#f2ead4" stroke="#5b5548" stroke-width="1.5"/>' +
          '<path d="M 28 74 A 74 74 0 0 1 124 28" fill="none" stroke="#1e2022" stroke-width="1.6"/>' +
          '<path d="M 124 28 A 74 74 0 0 1 154 74" fill="none" stroke="#c83022" stroke-width="2.6"/>' +
          '<text x="34" y="54" class="vu-txt">-20</text>' +
          '<text x="58" y="34" class="vu-txt">-10</text>' +
          '<text x="86" y="24" class="vu-txt">-5</text>' +
          '<text x="114" y="24" class="vu-txt">0</text>' +
          '<text x="140" y="42" class="vu-txt red">+3</text>' +
          '<text x="90" y="64" text-anchor="middle" class="vu-lbl">MODULOMETER dB</text>' +
          '<g id="nagraVuNeedle" transform="rotate(-44 90 88)">' +
            '<line x1="90" y1="88" x2="90" y2="16" stroke="#c83022" stroke-width="1.7" stroke-linecap="round"/>' +
          '</g>' +
          '<circle cx="90" cy="88" r="7" fill="#232528" stroke="#999284" stroke-width="1.2"/>' +
        '</svg>' +
      '</div>' +
    '</div>' +
    '<div class="nagra-reel-box">' + buildNagraReelSvg('nagraReelR', 'nagraTapeR') + '</div>' +
  '</div>';
}

function skinRenderStageChrome(s) {
  const skin = getSkin();
  const stage = $('#stage');
  const topEl = $('#skinTop');
  const asideEl = $('#skinAside');
  const frameEl = $('#skinFrame');
  const botEl = $('#skinBottom');
  if (!stage || !topEl || !asideEl || !frameEl || !botEl) return;

  const chap = chapterLabelForSkin(s);
  const modeMeta = modeMetaForSkin(s);
  const inPractice = !!s && s.state !== 'done' && s.state !== 'group';
  const curIdx = s ? Math.min(s.i + 1, s.words.length) : 0;
  const totalWords = s ? s.words.length : 0;

  /* 重置通用附加区 */
  asideEl.classList.add('hidden');
  asideEl.innerHTML = '';
  frameEl.innerHTML = '';
  botEl.innerHTML = '';
  stage.removeAttribute('data-swiss-layout');

  if (skin === 'solari') {
    const statusMap = !s ? 'STANDBY'
      : s.state === 'done' ? 'ARRIVED'
      : s.state === 'group' ? 'CHECKPOINT'
      : s.state === 'rewrite' ? 'REWRITE'
      : s.state === 'wait' ? 'HOLD'
      : s.state === 'reveal' ? 'ON TIME'
      : s.redoing ? 'REDO'
      : s.hasTyped ? 'BOARDING' : 'READY';
    const statusCls = s && (s.state === 'wait' || s.state === 'rewrite') ? 'bad' : (s && (s.state === 'reveal' || s.state === 'done' || s.state === 'group') ? 'ok' : 'amber');
    topEl.dataset.skinBuilt = 'solari';
    topEl.innerHTML =
      '<div class="solari-bar">' +
        '<div class="solari-left"><span class="solari-lamp ' + statusCls + '"></span><span class="solari-term">SOLARI DI UDINE // DEPARTURES</span></div>' +
        '<div class="solari-mid"><span class="solari-gate">GATE ' + esc(modeMeta.code) + '</span><span class="solari-chap">' + esc(chap) + '</span></div>' +
        '<div class="solari-right"><span class="solari-status ' + statusCls + '">' + statusMap + '</span></div>' +
      '</div>';
  } else if (skin === 'playdate') {
    const blocks = 12;
    const filled = totalWords ? Math.round((curIdx / totalWords) * blocks) : 0;
    const barTxt = '█'.repeat(Math.max(0, Math.min(blocks, filled))) + '░'.repeat(Math.max(0, blocks - filled));
    topEl.dataset.skinBuilt = 'playdate';
    topEl.innerHTML =
      '<div class="pd-bar">' +
        '<span class="pd-brand">PLAYDATE // 1-BIT MEMORY LCD</span>' +
        '<span class="pd-chap">' + esc(chap) + '</span>' +
        '<span class="pd-meter" id="pdBar">' + barTxt + '</span>' +
        '<span class="pd-crank" title="硬件摇柄随敲键转动">' +
          '<svg viewBox="0 0 28 28" width="20" height="20"><circle cx="14" cy="14" r="10" fill="none" stroke="currentColor" stroke-width="2.5"/>' +
          '<g id="pdCrankArm" transform="rotate(' + skinRt.playdateCrankDeg + ' 14 14)">' +
          '<line x1="14" y1="14" x2="14" y2="4" stroke="currentColor" stroke-width="2.8" stroke-linecap="square"/>' +
          '<circle cx="14" cy="4" r="2.6" fill="currentColor"/></g></svg>' +
        '</span>' +
      '</div>';
    botEl.innerHTML =
      '<div class="pd-foot">' +
        '<span class="pd-grille" aria-hidden="true">⋮⋮⋮⋮⋮⋮</span>' +
        '<span class="pd-hw-tips"><b>Ⓐ</b> ENTER 提交 · <b>Ⓑ</b> ESC 跳过 · <b>CRANK</b> 1-BIT REFLECTIVE</span>' +
      '</div>';
  } else if (skin === 'kyoto') {
    const heatOn = !!state.settings.heatmapOn;
    topEl.dataset.skinBuilt = 'kyoto';
    topEl.innerHTML =
      '<div class="kyoto-head">' +
        '<div class="kyoto-meta"><span class="kyoto-vol">京都留白辞典</span><span class="kyoto-sep">／</span><span class="kyoto-chap">' + esc(chap) + '</span></div>' +
        '<div class="kyoto-right">' +
          '<span class="kyoto-idx" id="kyotoIdx">' + (totalWords ? (pad2(curIdx) + ' / ' + pad2(totalWords)) : '—') + '</span>' +
          '<button type="button" class="kyoto-seal ' + (heatOn ? 'on' : 'off') + '" data-skin-act="kyoto-heat" aria-pressed="' + (heatOn ? 'true' : 'false') + '" title="' + (heatOn ? '朱红「热」印 · 点击收起热力画布（Alt+H）' : '朱红「热」印 · 点击盖印开启热力画布（Alt+H）') + '"><span>热</span></button>' +
        '</div>' +
      '</div>';
    if (inPractice && s.cur) {
      asideEl.classList.remove('hidden');
      const hiddenListen = s.mode === 'listen' && s.state === 'typing';
      const hideMeaning = s.lesson && s.lesson.step === 5 && s.state === 'typing';
      const rawMean = (hideMeaning ? '学以致用' : hiddenListen ? '听音辨字 · 静待落键' : (s.cur.meaning || '无释义')).trim();
      const truncMean = rawMean.length > 18 ? rawMean.slice(0, 17) + '…' : rawMean;
      const posTxt = hiddenListen ? '听' : (s.cur.pos || '词');
      asideEl.innerHTML =
        '<div class="kyoto-vert" title="' + esc(hiddenListen ? '听写模式待作答后显示释义' : rawMean) + '">' +
          '<span class="kyoto-pos">' + esc(posTxt) + '</span>' +
          '<span class="kyoto-vtext">' + esc(truncMean) + '</span>' +
        '</div>';
    }
  } else if (skin === 'nomos') {
    if (topEl.dataset.skinBuilt !== 'nomos') {
      topEl.dataset.skinBuilt = 'nomos';
      topEl.innerHTML = buildNomosDialsHtml();
    }
    setText('#nomosSpecNo', 'SPECIMEN ' + pad2(curIdx) + '/' + pad2(totalWords));
    setText('#nomosSpecChap', chap);
    setText('#nomosSpecMode', 'MODE: ' + modeMeta.code);
    const paceObj = PACES.find((p) => p.id === state.settings.pace) || PACES[0];
    setText('#nomosSpecPace', 'PACE: ' + paceObj.name);
  } else if (skin === 'leica') {
    const safe = !!state.settings.leicaSafelight;
    topEl.dataset.skinBuilt = 'leica';
    topEl.innerHTML =
      '<div class="leica-sprockets top" aria-hidden="true">' +
        '<span class="sprocket-code">▲ ' + pad2(curIdx) + 'A</span>' +
        '<div class="sprocket-holes"></div>' +
        '<span class="sprocket-code">LEICA M · TRI-X 400</span>' +
      '</div>' +
      '<div class="leica-bar">' +
        '<div class="leica-id"><span class="leica-dot"></span><span>M-VIEWFINDER · 35MM</span><span class="leica-chap">' + esc(chap) + '</span></div>' +
        '<div class="leica-acts">' +
          '<span class="leica-exp" id="leicaExp">EXP ' + pad2(curIdx) + '/' + pad2(totalWords) + '</span>' +
          '<button type="button" class="leica-safelight-btn' + (safe ? ' on' : '') + '" data-skin-act="leica-safelight" aria-pressed="' + (safe ? 'true' : 'false') + '" title="切换徕卡暗房红灯模式（持久化）"><span class="sl-led"></span><span>暗房红灯</span></button>' +
        '</div>' +
      '</div>';
    if (inPractice) {
      frameEl.innerHTML =
        '<div class="leica-vf">' +
          '<span class="vf-c tl"></span><span class="vf-c tr"></span>' +
          '<span class="vf-c bl"></span><span class="vf-c br"></span>' +
          '<span class="vf-patch"></span>' +
        '</div>';
    }
    const pct = totalWords ? Math.round((curIdx / totalWords) * 100) : 0;
    botEl.innerHTML =
      '<div class="leica-focus-scale">' +
        '<div class="leica-dists"><span>0.7m</span><span>1m</span><span>1.5m</span><span>2m</span><span>3m</span><span>5m</span><span>∞</span></div>' +
        '<div class="leica-track"><i id="leicaFocusMark" style="left:' + pct + '%"></i></div>' +
      '</div>' +
      '<div class="leica-sprockets bottom" aria-hidden="true">' +
        '<span class="sprocket-code">WORDCLACK SAFETY FILM</span>' +
        '<div class="sprocket-holes"></div>' +
        '<span class="sprocket-code">FRAME ' + pad2(curIdx) + 'A</span>' +
      '</div>';
  } else if (skin === 'nagra') {
    if (topEl.dataset.skinBuilt !== 'nagra') {
      topEl.dataset.skinBuilt = 'nagra';
      topEl.innerHTML = buildNagraDeckHtml();
      nagraApplyDom();
    }
    setText('#nagraChap', chap);
  } else if (skin === 'swiss') {
    const pal = getSwissPalette();
    stage.setAttribute('data-swiss-layout', String(skinRt.swissLayoutIdx));
    topEl.dataset.skinBuilt = 'swiss';
    topEl.innerHTML =
      '<div class="swiss-head">' +
        '<span class="swiss-tag">NO.' + pad2(curIdx) + '</span>' +
        '<span class="swiss-title">WORDCLACK / ' + esc(chap) + '</span>' +
        '<span class="swiss-pigment"><i style="background:' + pal.accent + '"></i>' + esc(pal.name) + ' · ' + esc(modeMeta.code) + '</span>' +
      '</div>';
    if (inPractice) {
      frameEl.innerHTML =
        '<div class="swiss-poster-bg">' +
          '<span class="swiss-block-a"></span>' +
          '<span class="swiss-block-b"></span>' +
          '<span class="swiss-bleed-num">' + pad2(curIdx) + '</span>' +
        '</div>';
    }
  }
}

/* ---------- 实时遥测驱动各皮肤表盘 / 对焦尺 / 磁带卷径 ---------- */
function skinUpdateTelemetry(t) {
  const skin = getSkin();
  const ratio = t.total > 0 ? Math.min(1, Math.max(0, t.doneCount / t.total)) : 0;
  const posRatio = t.total > 0 ? Math.min(1, Math.max(0, (t.i + 1) / t.total)) : 0;

  if (skin === 'nomos') {
    const progHand = $('#nomosProgHand');
    const wpmHand = $('#nomosWpmHand');
    const progDeg = ratio * 360;
    const wpmClamped = Math.min(120, Math.max(0, t.wpm));
    const wpmDeg = -135 + (wpmClamped / 120) * 270;
    if (progHand) progHand.setAttribute('transform', 'rotate(' + progDeg.toFixed(1) + ' 50 50)');
    if (wpmHand) wpmHand.setAttribute('transform', 'rotate(' + wpmDeg.toFixed(1) + ' 50 50)');
    setText('#nomosProgVal', Math.round(ratio * 100) + '%');
    setText('#nomosWpmVal', t.wpm + ' WPM');
    setText('#nomosSpecAcc', t.acc + '%');
  } else if (skin === 'leica') {
    const mark = $('#leicaFocusMark');
    if (mark) mark.style.left = (posRatio * 100).toFixed(1) + '%';
    setText('#leicaExp', 'EXP ' + pad2(Math.min(t.i + 1, t.total)) + '/' + pad2(t.total));
  } else if (skin === 'nagra') {
    const tapeL = $('#nagraTapeL');
    const tapeR = $('#nagraTapeR');
    if (tapeL) tapeL.setAttribute('r', (38 - ratio * 13).toFixed(1));
    if (tapeR) tapeR.setAttribute('r', (23 + ratio * 15).toFixed(1));
  } else if (skin === 'playdate') {
    const blocks = 12;
    const filled = Math.round(posRatio * blocks);
    setText('#pdBar', '█'.repeat(Math.max(0, Math.min(blocks, filled))) + '░'.repeat(Math.max(0, blocks - filled)));
  } else if (skin === 'kyoto') {
    setText('#kyotoIdx', t.total ? (pad2(Math.min(t.i + 1, t.total)) + ' / ' + pad2(t.total)) : '—');
  }
}
