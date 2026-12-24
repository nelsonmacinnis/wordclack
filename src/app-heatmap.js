/* ============================================================
 * wordclack · 实时艺术键盘热力图引擎（7 款装置 × 7 套皮肤自动校准配色）
 * 纯 Canvas 2D + 原生 Web Audio API，零外部依赖，支持 DPR≤2、resize、静止自动停帧（0% CPU）。
 * ============================================================ */

const HEATMAP_CATALOG = [
  { id: 'topo',     name: '等高线',   alts: ['主质', '反转'] },
  { id: 'halftone', name: '网点纸',   alts: ['主质', '反转'] },
  { id: 'flipdot',  name: '翻牌墙',   alts: ['主质', '反转'] },
  { id: 'louver',   name: '光栅',     alts: ['主质', '反转'] },
  { id: 'sand',     name: '沙盘',     alts: ['主质', '反转'] },
  { id: 'weave',    name: '织毯',     alts: ['主质', '反转'] },
  { id: 'grille',   name: '铝板',     alts: ['主质', '反转'] },
];
const HEATMAP_METRIC_META = [
  { id: 'freq', short: '热度', name: '击键热度' },
  { id: 'rate', short: '错率', name: '错键率' },
  { id: 'ms',   short: '耗时', name: '击键耗时(ms)' },
];

const HM_ASPECT = 2.82;
const HM_CORE_INV = 1 / (2 * 0.082 * 0.082);
const HM_HALO_INV = 1 / (2 * 0.215 * 0.215);

/* QWERTY 26 字母 + 空格统一归一化坐标 */
const HM_KEYS = [];
const HM_KEY_MAP = {};
(function initHmKeys() {
  const stepX = 0.0855;
  const rowStarts = [0.115, 0.140, 0.178];
  const rowYs = [0.21, 0.44, 0.67];
  KEY_ROWS.forEach((row, r) => {
    row.forEach((k, c) => {
      const item = {
        k: k,
        label: k.toUpperCase(),
        x: rowStarts[r] + c * stepX,
        y: rowYs[r],
        col: c,
        row: r,
        lobes: null,
      };
      HM_KEYS.push(item);
      HM_KEY_MAP[k] = item;
    });
  });
  const sp = {
    k: 'space',
    label: 'SPACE',
    x: 0.48,
    y: 0.87,
    col: 4.5,
    row: 3,
    lobes: [
      { x: 0.34, y: 0.87 },
      { x: 0.48, y: 0.87 },
      { x: 0.62, y: 0.87 },
    ],
  };
  HM_KEYS.push(sp);
  HM_KEY_MAP.space = sp;
})();

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
function lerpRgb(a, b, t) {
  const p = clamp01(t);
  return 'rgb(' +
    Math.round(a[0] + (b[0] - a[0]) * p) + ',' +
    Math.round(a[1] + (b[1] - a[1]) * p) + ',' +
    Math.round(a[2] + (b[2] - a[2]) * p) + ')';
}
function rgbaStr(rgb, a) {
  return 'rgba(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ',' + clamp01(a).toFixed(3) + ')';
}
function rgbCss(rgb) {
  return 'rgb(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ')';
}

/* ---------- 随当前皮肤自动校准热力画布配色 ---------- */
function getHeatPalette(style, alt) {
  const skin = typeof getSkin === 'function' ? getSkin() : 'solari';
  const safelight = typeof isLeicaSafelight === 'function' && isLeicaSafelight();

  /* 1) Playdate 强制 1-bit 反射液晶墨感（支持正显/反显切换） */
  if (skin === 'playdate') {
    const inv = !!alt;
    const bgRgb = inv ? [28, 33, 25] : [198, 206, 186];
    const inkRgb = inv ? [198, 206, 186] : [28, 33, 25];
    const wellRgb = inv ? [18, 22, 16] : [178, 187, 165];
    return {
      skin: skin,
      oneBit: true,
      isLight: !inv,
      bg: rgbCss(bgRgb),
      bgRgb: bgRgb,
      ink: inkRgb,
      accent: inkRgb,
      hot: inkRgb,
      well: rgbCss(wellRgb),
      darkFace: inv ? '#2c3327' : '#b2bba5',
      warp: inv ? [56, 64, 51] : [172, 182, 158],
      label: inkRgb,
      focus: rgbCss(inkRgb),
      brightTextOnFlip: bgRgb,
    };
  }

  /* 2) Leica 暗房红灯模式：全画布纯正暗房安全红光（零蓝绿黄光泄漏） */
  if (safelight) {
    const dimBg = alt ? [24, 5, 5] : [11, 2, 2];
    const lowRed = [148, 34, 26];
    const midRed = [255, 56, 40];
    const hiRed = [255, 138, 118];
    return {
      skin: skin,
      oneBit: false,
      isLight: false,
      bg: rgbCss(dimBg),
      bgRgb: dimBg,
      ink: lowRed,
      accent: midRed,
      hot: hiRed,
      well: '#070101',
      darkFace: '#200606',
      warp: [66, 16, 13],
      label: [255, 92, 76],
      focus: '#ff5c4c',
      brightTextOnFlip: [22, 4, 4],
    };
  }

  /* 3) 其余皮肤的基底明暗倾向 + 专属信号色校准 */
  const styleNaturallyDark = style === 'flipdot' || style === 'sand' || style === 'grille';
  const skinBaseDark = skin === 'solari' || skin === 'leica';
  /* 保持各装置辨识度：自然暗底装置默认暗底，浅底皮肤上的纸/织/光栅默认浅底；alt 反转明暗质感 */
  const baseDark = styleNaturallyDark ? !alt : (skinBaseDark ? !alt : !!alt);

  const presets = {
    solari: {
      lightBg: [244, 240, 228],
      darkBg: [18, 21, 26],
      lightInk: [32, 34, 38],
      darkInk: [212, 218, 228],
      accentLight: [214, 150, 0],
      accentDark: [245, 196, 0],
      hotDark: [255, 222, 68],
      hotLight: [232, 74, 42],
    },
    kyoto: {
      lightBg: [245, 241, 231],
      darkBg: [22, 21, 19],
      lightInk: [34, 31, 27],
      darkInk: [228, 222, 210],
      accentLight: [199, 54, 35],
      accentDark: [224, 72, 48],
      hotDark: [248, 150, 112],
      hotLight: [199, 54, 35],
    },
    nomos: {
      lightBg: [248, 246, 240],
      darkBg: [18, 21, 27],
      lightInk: [28, 30, 34],
      darkInk: [216, 221, 230],
      accentLight: [23, 73, 196],
      accentDark: [72, 128, 255],
      hotDark: [158, 196, 255],
      hotLight: [23, 73, 196],
    },
    leica: {
      lightBg: [239, 237, 231],
      darkBg: [16, 17, 20],
      lightInk: [26, 28, 31],
      darkInk: [222, 226, 232],
      accentLight: [214, 31, 38],
      accentDark: [232, 46, 52],
      hotDark: [255, 134, 118],
      hotLight: [214, 31, 38],
    },
    nagra: {
      lightBg: [227, 222, 210],
      darkBg: [22, 24, 28],
      lightInk: [38, 39, 43],
      darkInk: [228, 222, 208],
      accentLight: [201, 88, 26],
      accentDark: [240, 134, 48],
      hotDark: [255, 216, 148],
      hotLight: [201, 88, 26],
    },
    swiss: (function () {
      const sw = typeof getSwissPalette === 'function' ? getSwissPalette().rgb : [225, 37, 27];
      const swHot = [
        Math.min(255, sw[0] + 45),
        Math.min(255, sw[1] + 45),
        Math.min(255, sw[2] + 45),
      ];
      return {
        lightBg: [245, 242, 235],
        darkBg: [17, 17, 17],
        lightInk: [17, 17, 17],
        darkInk: [236, 233, 225],
        accentLight: sw,
        accentDark: sw,
        hotDark: swHot,
        hotLight: sw,
      };
    })(),
  };

  const p = presets[skin] || presets.solari;
  const bgRgb = baseDark ? p.darkBg : p.lightBg;
  const inkRgb = baseDark ? p.darkInk : p.lightInk;
  const accentRgb = baseDark ? p.accentDark : p.accentLight;
  const hotRgb = baseDark ? p.hotDark : p.hotLight;
  return {
    skin: skin,
    oneBit: false,
    isLight: !baseDark,
    bg: rgbCss(bgRgb),
    bgRgb: bgRgb,
    ink: inkRgb,
    accent: accentRgb,
    hot: hotRgb,
    well: baseDark ? '#0b0d10' : '#d5d0c4',
    darkFace: baseDark ? '#23272f' : '#e6e1d5',
    warp: baseDark ? [44, 49, 58] : [214, 208, 196],
    label: baseDark ? [232, 236, 242] : [26, 28, 32],
    focus: baseDark ? '#ffffff' : '#111111',
    brightTextOnFlip: baseDark ? [18, 20, 24] : [255, 255, 255],
  };
}

/* ---------- 原生 Web Audio 装置微音效 ---------- */
let hmAudioCtx = null;
let hmNoiseBuf = null;
function ensureHmAudio() {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!hmAudioCtx) hmAudioCtx = new Ctx();
  if (hmAudioCtx.state === 'suspended') {
    try { hmAudioCtx.resume(); } catch (e) { /* 忽略 */ }
  }
  if (!hmNoiseBuf && hmAudioCtx) {
    const len = Math.floor(hmAudioCtx.sampleRate * 0.06);
    hmNoiseBuf = hmAudioCtx.createBuffer(1, len, hmAudioCtx.sampleRate);
    const data = hmNoiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.25));
  }
  return hmAudioCtx;
}
function playHeatSound(style, key, hit) {
  if (!state.settings.heatmapOn || !state.settings.heatmapSound) return;
  try {
    const ctx = ensureHmAudio();
    if (!ctx) return;
    const now = ctx.currentTime;
    const meta = HM_KEY_MAP[key] || HM_KEY_MAP.space;
    const pitchRatio = (hit === false ? 0.82 : 1) * (0.92 + (meta.col / 10) * 0.22);

    if (style === 'flipdot') {
      const src = ctx.createBufferSource();
      src.buffer = hmNoiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2200 * pitchRatio, now);
      bp.Q.value = 2.4;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.065, now);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.026);
      src.connect(bp); bp.connect(g); g.connect(ctx.destination);
      src.start(now); src.stop(now + 0.03);

      const osc = ctx.createOscillator();
      const g2 = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(420 * pitchRatio, now + 0.008);
      osc.frequency.exponentialRampToValueAtTime(160 * pitchRatio, now + 0.036);
      g2.gain.setValueAtTime(0.045, now + 0.008);
      g2.gain.exponentialRampToValueAtTime(0.0008, now + 0.038);
      osc.connect(g2); g2.connect(ctx.destination);
      osc.start(now + 0.008); osc.stop(now + 0.042);
    } else if (style === 'sand') {
      const baseF = 520 * pitchRatio;
      [1, 2.756].forEach((mult, idx) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(baseF * mult, now);
        g.gain.setValueAtTime(idx === 0 ? 0.038 : 0.016, now);
        g.gain.exponentialRampToValueAtTime(0.0006, now + (idx === 0 ? 0.085 : 0.055));
        osc.connect(g); g.connect(ctx.destination);
        osc.start(now); osc.stop(now + 0.09);
      });
    } else if (style === 'grille') {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(2400 * pitchRatio, now);
      osc.frequency.exponentialRampToValueAtTime(1800 * pitchRatio, now + 0.04);
      g.gain.setValueAtTime(0.024, now);
      g.gain.exponentialRampToValueAtTime(0.0006, now + 0.045);
      osc.connect(g); g.connect(ctx.destination);
      osc.start(now); osc.stop(now + 0.05);
    } else if (style === 'weave') {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(360 * pitchRatio, now);
      osc.frequency.exponentialRampToValueAtTime(220 * pitchRatio, now + 0.045);
      g.gain.setValueAtTime(0.04, now);
      g.gain.exponentialRampToValueAtTime(0.0007, now + 0.05);
      osc.connect(g); g.connect(ctx.destination);
      osc.start(now); osc.stop(now + 0.055);
    } else {
      const src = ctx.createBufferSource();
      src.buffer = hmNoiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime((style === 'halftone' ? 3000 : style === 'louver' ? 1150 : 1650) * pitchRatio, now);
      bp.Q.value = style === 'louver' ? 3.5 : 1.8;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.048, now);
      g.gain.exponentialRampToValueAtTime(0.0007, now + 0.024);
      src.connect(bp); bp.connect(g); g.connect(ctx.destination);
      src.start(now); src.stop(now + 0.028);
    }
  } catch (e) { /* 静默容错 */ }
}

/* ---------- 底层数据标量场计算 ---------- */
function computeKeyWeights(metric) {
  const ks = state.keys || {};
  const out = {};
  if (metric === 'freq') {
    let maxN = 0;
    HM_KEYS.forEach((km) => {
      const r = ks[km.k];
      if (r && r.n > maxN) maxN = r.n;
    });
    if (maxN > 0) {
      HM_KEYS.forEach((km) => {
        const r = ks[km.k];
        if (r && r.n > 0) out[km.k] = Math.pow(r.n / maxN, 0.68);
      });
    }
  } else if (metric === 'rate') {
    HM_KEYS.forEach((km) => {
      const r = ks[km.k];
      if (r && r.n >= KEY_MIN_SAMPLES) {
        const rate = (r.bad / r.n) * 100;
        out[km.k] = rate <= 0 ? 0.07 : clamp01(0.12 + (rate / 10.5) * 0.88);
      }
    });
  } else if (metric === 'ms') {
    HM_KEYS.forEach((km) => {
      const r = ks[km.k];
      if (r && r.msN >= KEY_MIN_SAMPLES) {
        const avg = r.ms / r.msN;
        out[km.k] = clamp01(0.08 + ((avg - 115) / 320) * 0.92);
      }
    });
  }
  return out;
}

/* 键位坐标命中检测（统计画廊悬停/点击用） */
function heatmapKeyAt(nx, ny) {
  if (nx >= 0.24 && nx <= 0.72 && ny >= 0.78 && ny <= 0.96) return 'space';
  let best = '';
  let bestD2 = 0.056 * 0.056;
  for (let i = 0; i < HM_KEYS.length; i++) {
    const km = HM_KEYS[i];
    if (km.k === 'space') continue;
    const dx = (nx - km.x) * (HM_ASPECT * 0.44);
    const dy = ny - km.y;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestD2) { bestD2 = d2; best = km.k; }
  }
  return best;
}

/* ---------- 单个画布实例引擎 ---------- */
function HeatmapView(tab, canvas) {
  this.tab = tab;
  this.canvas = canvas;
  this.ctx = canvas.getContext('2d');
  this.w = 0;
  this.h = 0;
  this.dpr = 1;
  this.rafId = 0;
  this.lastT = 0;
  this.dirty = true;
  this.active = false;
  this.impulses = [];
  this.boosts = {};
  this.hoverKey = '';
  this.selectedKey = '';

  /* 机械翻牌墙 56×19 物理态 */
  this.fdCols = 56;
  this.fdRows = 19;
  const fdN = this.fdCols * this.fdRows;
  this.fdAng = new Float32Array(fdN);
  this.fdVel = new Float32Array(fdN);
  this.fdInit = false;

  /* 声波沙盘 1400 粒流沙物理态 */
  this.sandN = 1400;
  this.sandX = new Float32Array(this.sandN);
  this.sandY = new Float32Array(this.sandN);
  this.sandVX = new Float32Array(this.sandN);
  this.sandVY = new Float32Array(this.sandN);
  this.sandSeed = new Float32Array(this.sandN);
  this.sandInit = false;
  this.sandEnergy = 0;
  this.sandSig = '';

  /* 等高线复用的标量场缓存 */
  this.topoCols = 74;
  this.topoRows = 26;
  this.topoGrid = new Float32Array((this.topoCols + 1) * (this.topoRows + 1));

  this._tick = this._tick.bind(this);
}

HeatmapView.prototype.resize = function () {
  if (!this.canvas) return false;
  const rect = this.canvas.getBoundingClientRect();
  const w = Math.floor(rect.width);
  const h = Math.floor(rect.height);
  if (w < 20 || h < 20) return false;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (w !== this.w || h !== this.h || dpr !== this.dpr) {
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.dirty = true;
  }
  return true;
};

HeatmapView.prototype.stop = function () {
  if (this.rafId) {
    cancelAnimationFrame(this.rafId);
    this.rafId = 0;
  }
  this.lastT = 0;
  if (this.canvas) this.canvas.dataset.animating = '0';
};

HeatmapView.prototype.wake = function () {
  this.dirty = true;
  if (!this.active || !state.settings.heatmapOn) {
    this.stop();
    return;
  }
  if (!this.rafId) {
    this.lastT = performance.now();
    this.canvas.dataset.animating = '1';
    this.rafId = requestAnimationFrame(this._tick);
  }
};

HeatmapView.prototype.pulse = function (key, hit, withSound) {
  const km = HM_KEY_MAP[key];
  if (!km) return;
  this.boosts[key] = 1;
  this.impulses.push({
    k: key,
    x: km.x,
    y: km.y,
    t: 0,
    dur: 0.72,
    hit: hit !== false,
  });
  if (this.impulses.length > 16) this.impulses.shift();

  const style = state.settings.heatmapStyle;
  if (style === 'flipdot' && this.fdInit) {
    const cols = this.fdCols, rows = this.fdRows;
    for (let r = 0; r < rows; r++) {
      const ny = (r + 0.5) / rows;
      const dy = ny - km.y;
      for (let c = 0; c < cols; c++) {
        const nx = (c + 0.5) / cols;
        const dx = (nx - km.x) * HM_ASPECT;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d < 0.38) {
          const idx = r * cols + c;
          const strength = (1 - d / 0.38) * 18;
          this.fdVel[idx] += strength * (hit === false ? -1.15 : 1);
        }
      }
    }
  }
  if (style === 'sand' && this.sandInit) {
    this.sandEnergy = 1;
    for (let i = 0; i < this.sandN; i++) {
      const dx = (this.sandX[i] - km.x) * HM_ASPECT;
      const dy = this.sandY[i] - km.y;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d < 0.34) {
        const f = (1 - d / 0.34) * 0.42;
        const ang = d > 0.002 ? Math.atan2(dy, dx) : (this.sandSeed[i] * 6.28318);
        const jitter = (Math.random() - 0.5) * 0.16;
        this.sandVX[i] += (Math.cos(ang) * f + jitter) / HM_ASPECT;
        this.sandVY[i] += Math.sin(ang) * f + jitter;
      }
    }
  }
  if (withSound) playHeatSound(style, key, hit);
  this.wake();
};

HeatmapView.prototype.buildPeaks = function () {
  const weights = computeKeyWeights(state.settings.heatmapMetric);
  const peaks = [];
  for (let i = 0; i < HM_KEYS.length; i++) {
    const km = HM_KEYS[i];
    const base = weights[km.k] || 0;
    const boost = this.boosts[km.k] || 0;
    const v = clamp01(base + boost * 0.85);
    if (v <= 0.003) continue;
    if (km.lobes) {
      for (let j = 0; j < km.lobes.length; j++) {
        peaks.push({ x: km.lobes[j].x, y: km.lobes[j].y, w: v * 0.78 });
      }
    } else {
      peaks.push({ x: km.x, y: km.y, w: v });
    }
  }
  return peaks;
};

HeatmapView.prototype.sampleField = function (nx, ny, peaks, includeWave) {
  let sum = 0;
  for (let i = 0; i < peaks.length; i++) {
    const p = peaks[i];
    const dx = (nx - p.x) * HM_ASPECT;
    const dy = ny - p.y;
    const d2 = dx * dx + dy * dy;
    if (d2 > 0.46) continue;
    sum += p.w * (0.82 * Math.exp(-d2 * HM_CORE_INV) + 0.18 * Math.exp(-d2 * HM_HALO_INV));
  }
  if (includeWave && this.impulses.length) {
    for (let i = 0; i < this.impulses.length; i++) {
      const imp = this.impulses[i];
      const u = imp.t / imp.dur;
      const dx = (nx - imp.x) * HM_ASPECT;
      const dy = ny - imp.y;
      const d = Math.sqrt(dx * dx + dy * dy);
      const radius = 0.04 + u * 0.42;
      const band = Math.exp(-Math.pow((d - radius) / 0.055, 2));
      const fade = (1 - u) * (1 - u);
      sum += band * fade * 0.44;
    }
  }
  if (sum <= 0) return 0;
  return 1 - Math.exp(-1.18 * sum);
};

HeatmapView.prototype.stepPhysics = function (dt, peaks) {
  let moving = false;

  for (let i = this.impulses.length - 1; i >= 0; i--) {
    const imp = this.impulses[i];
    imp.t += dt;
    if (imp.t >= imp.dur) this.impulses.splice(i, 1);
    else moving = true;
  }
  const boostKeys = Object.keys(this.boosts);
  const decay = Math.exp(-dt * 4.8);
  for (let i = 0; i < boostKeys.length; i++) {
    const k = boostKeys[i];
    this.boosts[k] *= decay;
    if (this.boosts[k] < 0.002) delete this.boosts[k];
    else moving = true;
  }

  const style = state.settings.heatmapStyle;
  if (style === 'flipdot') {
    const cols = this.fdCols, rows = this.fdRows;
    const stiff = 64, damp = 10.5;
    for (let r = 0; r < rows; r++) {
      const ny = (r + 0.5) / rows;
      for (let c = 0; c < cols; c++) {
        const nx = (c + 0.5) / cols;
        const idx = r * cols + c;
        const f = this.sampleField(nx, ny, peaks, true);
        const thresh = 0.34 + (((c & 1) * 2 + (r & 1)) * 0.035);
        const target = f > thresh ? Math.PI : 0;
        if (!this.fdInit) {
          this.fdAng[idx] = target;
          this.fdVel[idx] = 0;
        } else {
          const diff = target - this.fdAng[idx];
          const acc = diff * stiff - this.fdVel[idx] * damp;
          this.fdVel[idx] += acc * dt;
          this.fdAng[idx] += this.fdVel[idx] * dt;
          if (Math.abs(diff) > 0.005 || Math.abs(this.fdVel[idx]) > 0.008) {
            moving = true;
          } else {
            this.fdAng[idx] = target;
            this.fdVel[idx] = 0;
          }
        }
      }
    }
    this.fdInit = true;
  }

  if (style === 'sand') {
    const sig = state.settings.heatmapMetric + ':' + peaks.map((p) => p.x.toFixed(2) + '=' + p.w.toFixed(2)).join(',');
    if (!this.sandInit) {
      for (let i = 0; i < this.sandN; i++) {
        const s1 = ((i * 2654435761) >>> 0) / 4294967296;
        const s2 = (((i + 17) * 2246822519) >>> 0) / 4294967296;
        this.sandSeed[i] = s1;
        this.sandX[i] = 0.05 + s1 * 0.90;
        this.sandY[i] = 0.08 + s2 * 0.84;
        this.sandVX[i] = 0;
        this.sandVY[i] = 0;
      }
      this.sandInit = true;
      this.sandEnergy = 0.65;
      this.sandSig = sig;
    } else if (sig !== this.sandSig) {
      this.sandSig = sig;
      this.sandEnergy = Math.max(this.sandEnergy, 0.72);
    }

    const activePeaks = peaks.length ? peaks : HM_KEYS.slice(0, 26).map((km) => ({ x: km.x, y: km.y, w: 0.14 }));
    let totalW = 0;
    for (let i = 0; i < activePeaks.length; i++) totalW += activePeaks[i].w;
    const drag = Math.exp(-dt * 6.8);
    const pull = 12.5 * dt;
    let maxSpeed2 = 0;

    for (let i = 0; i < this.sandN; i++) {
      const seed = this.sandSeed[i];
      const seed2 = (((i + 53) * 1597334677) >>> 0) / 4294967296;
      let tx, ty;
      if (i % 6 === 0 && !peaks.length) {
        tx = 0.06 + seed * 0.88;
        ty = 0.21 + Math.floor((i % 18) / 6) * 0.23 + Math.sin(seed * 18.84) * 0.025;
      } else if (i % 11 === 0) {
        tx = 0.05 + seed * 0.90;
        ty = 0.09 + seed2 * 0.82;
      } else {
        let pick = ((i * 0.61803398875) % 1) * totalW;
        let pk = activePeaks[0];
        for (let j = 0; j < activePeaks.length; j++) {
          pick -= activePeaks[j].w;
          if (pick <= 0) { pk = activePeaks[j]; break; }
        }
        const ang = seed * 6.2831853 + (i % 7) * 0.9;
        const ringLayer = (i % 3 === 0) ? 0.056 : 0.030;
        const chladni = 1 + 0.14 * Math.cos(4 * ang);
        const jitter = (seed2 - 0.5) * 0.016;
        const ringR = Math.max(0.012, ringLayer * (0.64 + pk.w * 0.54) * chladni + jitter);
        tx = pk.x + (Math.cos(ang) * ringR) / HM_ASPECT;
        ty = pk.y + Math.sin(ang) * ringR;
      }
      const dx = tx - this.sandX[i];
      const dy = ty - this.sandY[i];
      this.sandVX[i] = (this.sandVX[i] + dx * pull) * drag;
      this.sandVY[i] = (this.sandVY[i] + dy * pull) * drag;
      this.sandX[i] = clamp01(this.sandX[i] + this.sandVX[i] * dt * 4.2);
      this.sandY[i] = clamp01(this.sandY[i] + this.sandVY[i] * dt * 4.2);
      const sp2 = this.sandVX[i] * this.sandVX[i] + this.sandVY[i] * this.sandVY[i] + dx * dx + dy * dy;
      if (sp2 > maxSpeed2) maxSpeed2 = sp2;
    }
    this.sandEnergy *= Math.exp(-dt * 2.2);
    if (this.sandEnergy > 0.008 || maxSpeed2 > 0.00018) moving = true;
    else this.sandEnergy = 0;
  }

  return moving;
};

/* ---------- 7 款装置渲染实现（自动适配皮肤校准配色） ---------- */

/* 1. topo — 等高线地形（Marching Squares 实时等高线） */
HeatmapView.prototype.renderTopo = function (ctx, w, h, peaks, pal) {
  ctx.fillStyle = pal.bg;
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = rgbaStr(pal.ink, pal.oneBit ? 0.14 : 0.05);
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 28; x < w; x += 28) { ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, h); }
  for (let y = 28; y < h; y += 28) { ctx.moveTo(0, y + 0.5); ctx.lineTo(w, y + 0.5); }
  ctx.stroke();

  if (!pal.oneBit) {
    for (let i = 0; i < peaks.length; i++) {
      const p = peaks[i];
      if (p.w < 0.25) continue;
      const px = p.x * w, py = p.y * h;
      const rad = h * (0.14 + p.w * 0.12);
      const grad = ctx.createRadialGradient(px, py, 0, px, py, rad);
      grad.addColorStop(0, rgbaStr(pal.accent, p.w * (pal.isLight ? 0.16 : 0.24)));
      grad.addColorStop(1, rgbaStr(pal.accent, 0));
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(px, py, rad, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const cols = this.topoCols, rows = this.topoRows;
  const grid = this.topoGrid;
  const stride = cols + 1;
  for (let r = 0; r <= rows; r++) {
    const ny = r / rows;
    for (let c = 0; c <= cols; c++) {
      grid[r * stride + c] = this.sampleField(c / cols, ny, peaks, true);
    }
  }

  const levels = [0.07, 0.16, 0.27, 0.39, 0.52, 0.65, 0.78, 0.89];
  const cellW = w / cols, cellH = h / rows;
  const edgePts = new Float32Array(8);

  for (let li = 0; li < levels.length; li++) {
    const lv = levels[li];
    const isPeak = li >= 5;
    ctx.beginPath();
    if (pal.oneBit) {
      ctx.lineWidth = isPeak ? 2.0 : 1.0;
      ctx.strokeStyle = rgbCss(pal.ink);
    } else {
      ctx.lineWidth = isPeak ? 1.4 : (li <= 1 ? 0.75 : 1.0);
      ctx.strokeStyle = isPeak
        ? rgbaStr(pal.accent, 0.62 + (li - 5) * 0.15)
        : rgbaStr(pal.ink, 0.12 + li * 0.06);
    }

    for (let r = 0; r < rows; r++) {
      const y0 = r * cellH, y1 = y0 + cellH;
      const off = r * stride;
      for (let c = 0; c < cols; c++) {
        const tl = grid[off + c];
        const tr = grid[off + c + 1];
        const br = grid[off + stride + c + 1];
        const bl = grid[off + stride + c];
        const mask = (tl >= lv ? 8 : 0) | (tr >= lv ? 4 : 0) | (br >= lv ? 2 : 0) | (bl >= lv ? 1 : 0);
        if (mask === 0 || mask === 15) continue;

        const x0 = c * cellW, x1 = x0 + cellW;
        let cnt = 0;
        const pushPt = (px, py) => { edgePts[cnt++] = px; edgePts[cnt++] = py; };
        const interp = (a, b) => (Math.abs(b - a) < 1e-5 ? 0.5 : (lv - a) / (b - a));

        if ((tl >= lv) !== (tr >= lv)) pushPt(x0 + interp(tl, tr) * cellW, y0);
        if ((tr >= lv) !== (br >= lv)) pushPt(x1, y0 + interp(tr, br) * cellH);
        if ((br >= lv) !== (bl >= lv)) pushPt(x1 - interp(br, bl) * cellW, y1);
        if ((bl >= lv) !== (tl >= lv)) pushPt(x0, y1 - interp(bl, tl) * cellH);

        if (cnt === 4) {
          ctx.moveTo(edgePts[0], edgePts[1]);
          ctx.lineTo(edgePts[2], edgePts[3]);
        } else if (cnt === 8) {
          ctx.moveTo(edgePts[0], edgePts[1]);
          ctx.lineTo(edgePts[2], edgePts[3]);
          ctx.moveTo(edgePts[4], edgePts[5]);
          ctx.lineTo(edgePts[6], edgePts[7]);
        }
      }
    }
    ctx.stroke();
  }
};

/* 2. halftone — 热敏网点纸（高密度变径半调点阵） */
HeatmapView.prototype.renderHalftone = function (ctx, w, h, peaks, pal) {
  ctx.fillStyle = pal.bg;
  ctx.fillRect(0, 0, w, h);

  const step = pal.oneBit ? 7 : 8;
  const maxR = step * 0.45;
  const minR = 0.68;
  const offX = (w % step) * 0.5 + step * 0.5;
  const offY = (h % step) * 0.5 + step * 0.5;

  if (pal.oneBit) ctx.fillStyle = rgbCss(pal.ink);
  for (let y = offY; y < h; y += step) {
    const ny = y / h;
    for (let x = offX; x < w; x += step) {
      const nx = x / w;
      const f = this.sampleField(nx, ny, peaks, true);
      if (pal.oneBit) {
        const sz = f < 0.04 ? 1 : Math.round(1 + Math.pow(f, 0.8) * (step - 1.5));
        ctx.fillRect(Math.round(x - sz * 0.5), Math.round(y - sz * 0.5), sz, sz);
        continue;
      }
      const r = minR + Math.pow(f, 0.85) * (maxR - minR);
      if (f > 0.46) {
        ctx.fillStyle = lerpRgb(pal.ink, pal.accent, clamp01((f - 0.46) / 0.36));
      } else {
        ctx.fillStyle = rgbaStr(pal.ink, 0.24 + f * 1.45);
      }
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
};

/* 3. flipdot — 机械翻牌墙（56×19 双面斜轴物理圆片，默认） */
HeatmapView.prototype.renderFlipdot = function (ctx, w, h, peaks, pal) {
  ctx.fillStyle = pal.bg;
  ctx.fillRect(0, 0, w, h);

  const cols = this.fdCols, rows = this.fdRows;
  const padX = Math.max(10, w * 0.024);
  const padY = Math.max(8, h * 0.048);
  const cellW = (w - padX * 2) / cols;
  const cellH = (h - padY * 2) / rows;
  const rad = Math.min(cellW, cellH) * 0.42;
  const diag = -Math.PI / 4;
  const rim = pal.isLight ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.05)';

  for (let r = 0; r < rows; r++) {
    const cy = padY + (r + 0.5) * cellH;
    const ny = (r + 0.5) / rows;
    for (let c = 0; c < cols; c++) {
      const cx = padX + (c + 0.5) * cellW;
      const nx = (c + 0.5) / cols;
      const idx = r * cols + c;
      const ang = this.fdAng[idx];
      const cosA = Math.cos(ang);
      const isLit = cosA < 0;
      const scaleY = Math.max(0.08, Math.abs(cosA));

      ctx.fillStyle = pal.well;
      ctx.beginPath();
      ctx.arc(cx, cy, rad, 0, Math.PI * 2);
      ctx.fill();

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(diag);
      ctx.scale(1, scaleY);
      if (isLit) {
        if (pal.oneBit) {
          ctx.fillStyle = rgbCss(pal.ink);
        } else {
          const f = this.sampleField(nx, ny, peaks, true);
          ctx.fillStyle = lerpRgb(pal.accent, pal.hot, clamp01((f - 0.5) / 0.38));
        }
      } else {
        ctx.fillStyle = pal.darkFace;
      }
      ctx.beginPath();
      ctx.arc(0, 0, rad * 0.95, 0, Math.PI * 2);
      ctx.fill();
      if (!isLit) {
        ctx.strokeStyle = rim;
        ctx.lineWidth = 0.7;
        ctx.stroke();
      }
      ctx.restore();
    }
  }
};

/* 4. louver — 欧普光栅百叶（等距建筑竖向光栅膨胀缎带） */
HeatmapView.prototype.renderLouver = function (ctx, w, h, peaks, pal) {
  ctx.fillStyle = pal.bg;
  ctx.fillRect(0, 0, w, h);

  const pitch = 9.5;
  const cols = Math.floor(w / pitch);
  const startX = (w - (cols - 1) * pitch) * 0.5;
  const segs = 40;
  const segH = h / segs;

  const xsL = new Float32Array(segs + 1);
  const xsR = new Float32Array(segs + 1);

  for (let c = 0; c < cols; c++) {
    const cx = startX + c * pitch;
    const nx = cx / w;
    let maxF = 0;
    for (let s = 0; s <= segs; s++) {
      const ny = s / segs;
      const f = this.sampleField(nx, ny, peaks, true);
      if (f > maxF) maxF = f;
      const halfW = 0.72 + Math.pow(f, 0.9) * (pitch * 0.42);
      xsL[s] = cx - halfW;
      xsR[s] = cx + halfW;
    }

    if (pal.oneBit) {
      ctx.fillStyle = rgbCss(pal.ink);
    } else if (maxF > 0.24) {
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      for (let k = 0; k <= 8; k++) {
        const ny = k / 8;
        const f = this.sampleField(nx, ny, peaks, true);
        grad.addColorStop(ny, lerpRgb(pal.ink, pal.accent, clamp01((f - 0.22) / 0.55)));
      }
      ctx.fillStyle = grad;
    } else {
      ctx.fillStyle = rgbaStr(pal.ink, 0.36);
    }

    ctx.beginPath();
    ctx.moveTo(xsL[0], 0);
    for (let s = 1; s <= segs; s++) ctx.lineTo(xsL[s], s * segH);
    for (let s = segs; s >= 0; s--) ctx.lineTo(xsR[s], s * segH);
    ctx.closePath();
    ctx.fill();
  }
};

/* 5. sand — 声波沙盘（物理克拉尼共振板 + 1400 粒流沙） */
HeatmapView.prototype.renderSand = function (ctx, w, h, peaks, pal) {
  ctx.fillStyle = pal.bg;
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = rgbaStr(pal.ink, pal.oneBit ? 0.22 : 0.06);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, h * 0.5); ctx.lineTo(w, h * 0.5);
  ctx.moveTo(w * 0.5, 0); ctx.lineTo(w * 0.5, h);
  ctx.stroke();

  for (let i = 0; i < this.impulses.length; i++) {
    const imp = this.impulses[i];
    const u = imp.t / imp.dur;
    const rad = h * (0.04 + u * 0.36);
    ctx.strokeStyle = pal.oneBit ? rgbCss(pal.ink) : rgbaStr(pal.accent, (1 - u) * 0.48);
    ctx.lineWidth = pal.oneBit ? 1.5 : 1.2;
    ctx.beginPath();
    ctx.arc(imp.x * w, imp.y * h, rad, 0, Math.PI * 2);
    ctx.stroke();
  }

  for (let i = 0; i < this.sandN; i++) {
    const nx = this.sandX[i], ny = this.sandY[i];
    const f = this.sampleField(nx, ny, peaks, true);
    const sz = pal.oneBit ? (f > 0.35 ? 2 : 1.4) : (1.15 + (this.sandSeed[i] > 0.72 ? 0.55 : 0) + f * 0.5);
    if (pal.oneBit) {
      ctx.fillStyle = rgbCss(pal.ink);
    } else if (f > 0.44) {
      ctx.fillStyle = lerpRgb(pal.ink, pal.accent, (f - 0.44) / 0.42);
    } else {
      ctx.fillStyle = rgbaStr(pal.ink, 0.44 + f * 1.1);
    }
    ctx.fillRect(nx * w - sz * 0.5, ny * h - sz * 0.5, sz, sz);
  }
};

/* 6. weave — 提花织毯（包豪斯 Jacquard 2/2 斜纹织布） */
HeatmapView.prototype.renderWeave = function (ctx, w, h, peaks, pal) {
  ctx.fillStyle = pal.bg;
  ctx.fillRect(0, 0, w, h);

  const stepX = 7;
  const stepY = 6;
  const cols = Math.ceil(w / stepX);
  const rows = Math.ceil(h / stepY);

  ctx.fillStyle = pal.oneBit ? rgbaStr(pal.warp, 0.9) : rgbaStr(pal.warp, pal.isLight ? 0.72 : 0.55);
  for (let c = 0; c < cols; c++) {
    ctx.fillRect(c * stepX + 2, 0, 2.2, h);
  }

  for (let r = 0; r < rows; r++) {
    const py = r * stepY;
    const ny = (py + stepY * 0.5) / h;
    for (let c = 0; c < cols; c++) {
      const px = c * stepX;
      const nx = (px + stepX * 0.5) / w;
      const f = this.sampleField(nx, ny, peaks, true);
      const isWeftTop = ((c + r) & 3) < 2;
      if (isWeftTop || f > 0.56) {
        const thick = 2.0 + f * 2.5;
        const yOff = (stepY - thick) * 0.5;
        if (pal.oneBit) {
          ctx.fillStyle = f > 0.14 ? rgbCss(pal.ink) : rgbCss(pal.warp);
        } else if (f > 0.24) {
          ctx.fillStyle = lerpRgb(pal.ink, pal.accent, clamp01((f - 0.24) / 0.46));
        } else {
          ctx.fillStyle = rgbaStr(pal.ink, pal.isLight ? 0.25 : 0.46);
        }
        ctx.fillRect(px, py + yOff, stepX - 1, thick);
      }
    }
  }
};

/* 7. grille — 穿孔铝板（Dieter Rams 六角交错 CNC 金属格栅） */
HeatmapView.prototype.renderGrille = function (ctx, w, h, peaks, pal) {
  ctx.fillStyle = pal.bg;
  ctx.fillRect(0, 0, w, h);

  if (!pal.oneBit) {
    ctx.fillStyle = pal.isLight ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.02)';
    for (let y = 0; y < h; y += 3) ctx.fillRect(0, y, w, 1);
  }

  const pitch = 11.5;
  const rowH = pitch * 0.866;
  const holeR = pitch * 0.31;
  const rows = Math.ceil(h / rowH) + 1;
  const cols = Math.ceil(w / pitch) + 1;
  const holeBase = pal.isLight ? [40, 42, 46] : [10, 11, 14];

  for (let r = 0; r < rows; r++) {
    const cy = r * rowH + rowH * 0.5;
    if (cy > h + holeR) break;
    const ny = cy / h;
    const shift = (r & 1) ? pitch * 0.5 : 0;
    for (let c = 0; c < cols; c++) {
      const cx = c * pitch + shift;
      if (cx > w + holeR) break;
      const nx = cx / w;
      const f = this.sampleField(nx, ny, peaks, true);

      if (pal.oneBit) {
        /* Playdate 1-bit 格栅：静态为空心孔框，热区实心填墨 */
        ctx.beginPath();
        ctx.arc(cx, cy, holeR, 0, Math.PI * 2);
        if (f > 0.26) {
          ctx.fillStyle = rgbCss(pal.ink);
          ctx.fill();
        } else {
          ctx.strokeStyle = rgbCss(pal.ink);
          ctx.lineWidth = 1;
          ctx.stroke();
        }
        continue;
      }

      if (f > 0.16) {
        const gAlpha = (f - 0.16) * (pal.isLight ? 0.24 : 0.36);
        ctx.fillStyle = rgbaStr(pal.accent, gAlpha);
        ctx.beginPath();
        ctx.arc(cx, cy, holeR * (1.45 + f * 0.55), 0, Math.PI * 2);
        ctx.fill();
      }

      if (f > 0.12) {
        const t1 = clamp01((f - 0.12) / 0.55);
        const t2 = clamp01((f - 0.65) / 0.35);
        ctx.fillStyle = t2 > 0 ? lerpRgb(pal.accent, pal.hot, t2) : lerpRgb(holeBase, pal.accent, t1);
      } else {
        ctx.fillStyle = rgbaStr(holeBase, 1);
      }
      ctx.beginPath();
      ctx.arc(cx, cy, holeR, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = pal.isLight ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.06)';
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.arc(cx, cy, holeR + 0.3, Math.PI * 0.15, Math.PI * 0.85);
      ctx.stroke();
    }
  }
};

/* ---------- 7 套皮肤 × 7 款热力装置 = 49 种独有键位字母设计 ---------- */
function hmPathRoundRect(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function hmPathChamferRect(ctx, x, y, w, h, c) {
  const cut = Math.min(c, w * 0.35, h * 0.35);
  ctx.beginPath();
  ctx.moveTo(x + cut, y);
  ctx.lineTo(x + w - cut, y);
  ctx.lineTo(x + w, y + cut);
  ctx.lineTo(x + w, y + h - cut);
  ctx.lineTo(x + w - cut, y + h);
  ctx.lineTo(x + cut, y + h);
  ctx.lineTo(x, y + h - cut);
  ctx.lineTo(x, y + cut);
  ctx.closePath();
}

function hmPathPolygon(ctx, cx, cy, r, sides, rot) {
  ctx.beginPath();
  for (let i = 0; i < sides; i++) {
    const a = rot + (i / sides) * Math.PI * 2;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function hmPathSteppedOct(ctx, x, y, w, h, s) {
  ctx.beginPath();
  ctx.moveTo(x + s, y);
  ctx.lineTo(x + w - s, y);
  ctx.lineTo(x + w - s, y + s);
  ctx.lineTo(x + w, y + s);
  ctx.lineTo(x + w, y + h - s);
  ctx.lineTo(x + w - s, y + h - s);
  ctx.lineTo(x + w - s, y + h);
  ctx.lineTo(x + s, y + h);
  ctx.lineTo(x + s, y + h - s);
  ctx.lineTo(x, y + h - s);
  ctx.lineTo(x, y + s);
  ctx.lineTo(x + s, y + s);
  ctx.closePath();
}

function hmStrokeCorners(ctx, x, y, w, h, arm) {
  ctx.beginPath();
  ctx.moveTo(x, y + arm); ctx.lineTo(x, y); ctx.lineTo(x + arm, y);
  ctx.moveTo(x + w - arm, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + arm);
  ctx.moveTo(x, y + h - arm); ctx.lineTo(x, y + h); ctx.lineTo(x + arm, y + h);
  ctx.moveTo(x + w - arm, y + h); ctx.lineTo(x + w, y + h); ctx.lineTo(x + w, y + h - arm);
  ctx.stroke();
}

function hmRgbLuma(rgb) {
  return rgb[0] * 0.299 + rgb[1] * 0.587 + rgb[2] * 0.114;
}

/* ============================================================
 * SKIN 1 · SOLARI（06 机场机械翻页牌 × 7 款装置专属设计）
 * ============================================================ */
function hmDrawKeySolari(ctx, k) {
  const bx = Math.round(k.px - k.bw * 0.5) + 0.5;
  const by = Math.round(k.py - k.bh * 0.5) + 0.5;
  const bw = Math.round(k.bw);
  const bh = Math.round(k.bh);
  const active = k.isHot || k.isSel || k.isHov;
  const amber = [245, 196, 0];
  const outerAmber = k.pal.isLight ? [196, 132, 0] : amber;
  const rimCol = active ? rgbaStr(amber, k.isSel ? 0.96 : 0.78) : (k.pal.isLight ? 'rgba(24,26,30,0.52)' : 'rgba(255,255,255,0.18)');
  const textCol = active ? '#ffd428' : '#efeae0';
  const fontMono = '700 ' + (k.isSpace ? Math.round(k.fs * 0.7) : k.fs) + 'px "SF Mono", ui-monospace, Menlo, monospace';

  if (k.isSel || k.isHov) {
    hmPathRoundRect(ctx, bx - 3, by - 3, bw + 6, bh + 6, 4);
    ctx.strokeStyle = rgbaStr(outerAmber, k.isSel ? 0.95 : (k.pal.isLight ? 0.68 : 0.55));
    ctx.lineWidth = k.isSel ? 1.5 : 1;
    ctx.stroke();
  }

  if (k.style === 'topo') {
    /* 1.1 Solari × 等高线：航空航图六角航路信标 + 十字方位标线 */
    if (k.isSpace) {
      hmPathChamferRect(ctx, bx, by + 1, bw, bh - 2, 5);
    } else {
      hmPathPolygon(ctx, k.px, k.py, Math.min(bw, bh) * 0.58, 6, -Math.PI / 2);
    }
    ctx.fillStyle = active ? 'rgba(20,23,29,0.92)' : 'rgba(16,19,24,0.82)';
    ctx.fill();
    ctx.strokeStyle = rimCol;
    ctx.lineWidth = active ? 1.25 : 0.9;
    ctx.stroke();
    /* 航空航路外延十字方位标（适配浅底反转模式，避免浅色线隐身） */
    const ext = 3.5;
    ctx.strokeStyle = active
      ? rgbaStr(outerAmber, k.pal.isLight ? 0.9 : 0.78)
      : (k.pal.isLight ? 'rgba(28,31,36,0.48)' : 'rgba(239,234,224,0.28)');
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(k.px, by - ext); ctx.lineTo(k.px, by);
    ctx.moveTo(k.px, by + bh); ctx.lineTo(k.px, by + bh + ext);
    if (!k.isSpace) {
      ctx.moveTo(bx - ext, k.py); ctx.lineTo(bx, k.py);
      ctx.moveTo(bx + bw, k.py); ctx.lineTo(bx + bw + ext, k.py);
    }
    ctx.stroke();
    ctx.font = fontMono;
    ctx.fillStyle = textCol;
    ctx.fillText(k.isSpace ? 'WP · SPACE' : k.label, k.px, k.py + 0.5);
  } else if (k.style === 'halftone') {
    /* 1.2 Solari × 网点纸：复古登机牌针打撕裂票根 */
    ctx.fillStyle = active ? 'rgba(22,25,31,0.92)' : 'rgba(17,20,25,0.84)';
    ctx.fillRect(bx, by, bw, bh);
    ctx.strokeStyle = rimCol;
    ctx.lineWidth = 0.9;
    ctx.strokeRect(bx, by, bw, bh);
    /* 上下针打齿孔虚线 + 左侧条码微纹 */
    ctx.fillStyle = active ? '#ffd428' : 'rgba(239,234,224,0.34)';
    for (let x = bx + 3; x < bx + bw - 2; x += 4) {
      ctx.fillRect(x, by + 1.5, 1.6, 1.3);
      ctx.fillRect(x, by + bh - 2.8, 1.6, 1.3);
    }
    ctx.fillStyle = active ? rgbaStr(amber, 0.85) : 'rgba(239,234,224,0.26)';
    ctx.fillRect(bx + 2, by + 5, 1.5, bh - 10);
    ctx.font = fontMono;
    ctx.fillStyle = textCol;
    ctx.fillText(k.isSpace ? 'GATE · SPACE' : k.label, k.px + 0.5, k.py + 0.5);
  } else if (k.style === 'louver') {
    /* 1.4 Solari × 光栅：航站楼百叶灯箱竖栅牌 */
    ctx.fillStyle = active ? 'rgba(20,23,29,0.92)' : 'rgba(15,18,23,0.84)';
    ctx.fillRect(bx, by, bw, bh);
    /* 左右三道竖向百叶栅条 + 顶底琥珀灯缝 */
    ctx.fillStyle = active ? rgbaStr(amber, 0.85) : 'rgba(239,234,224,0.28)';
    ctx.fillRect(bx, by, bw, active ? 1.8 : 1);
    ctx.fillRect(bx, by + bh - (active ? 1.8 : 1), bw, active ? 1.8 : 1);
    const slats = k.isSpace ? 4 : 2;
    for (let s = 0; s < slats; s++) {
      const off = 2 + s * 2.5;
      ctx.fillStyle = active ? rgbaStr(amber, 0.48) : 'rgba(239,234,224,0.18)';
      ctx.fillRect(bx + off, by + 3, 1, bh - 6);
      ctx.fillRect(bx + bw - off - 1, by + 3, 1, bh - 6);
    }
    ctx.font = fontMono;
    ctx.fillStyle = textCol;
    ctx.fillText(k.isSpace ? '|||  SPACE  |||' : k.label, k.px, k.py + 0.5);
  } else if (k.style === 'sand') {
    /* 1.5 Solari × 沙盘：机场跑道雷达共振环标 */
    if (k.isSpace) {
      hmPathRoundRect(ctx, bx, by + 1, bw, bh - 2, (bh - 2) * 0.5);
      ctx.fillStyle = active ? 'rgba(18,21,27,0.92)' : 'rgba(14,17,22,0.82)';
      ctx.fill();
      ctx.strokeStyle = rimCol;
      ctx.lineWidth = 1;
      ctx.stroke();
    } else {
      const r = Math.min(bw, bh) * 0.54;
      ctx.beginPath();
      ctx.arc(k.px, k.py, r, 0, Math.PI * 2);
      ctx.fillStyle = active ? 'rgba(18,21,27,0.92)' : 'rgba(14,17,22,0.82)';
      ctx.fill();
      ctx.save();
      ctx.setLineDash([3, 2.2]);
      ctx.strokeStyle = rimCol;
      ctx.lineWidth = active ? 1.2 : 0.9;
      ctx.stroke();
      ctx.restore();
      /* 45° 雷达扫描短线与热态荧光点 */
      ctx.beginPath();
      ctx.moveTo(k.px + r * 0.62, k.py - r * 0.62);
      ctx.lineTo(k.px + r * 0.98, k.py - r * 0.98);
      ctx.strokeStyle = active ? '#ffd428' : 'rgba(239,234,224,0.35)';
      ctx.lineWidth = 1;
      ctx.stroke();
      if (active) {
        ctx.fillStyle = '#ffd428';
        ctx.beginPath();
        ctx.arc(k.px + r * 0.72, k.py - r * 0.72, 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.font = fontMono;
    ctx.fillStyle = textCol;
    ctx.fillText(k.isSpace ? 'RADAR · SPACE' : k.label, k.px, k.py + 0.5);
  } else if (k.style === 'weave') {
    /* 1.6 Solari × 织毯：航空行李织带缝线标签 */
    hmPathRoundRect(ctx, bx, by, bw, bh, 2.5);
    ctx.fillStyle = active ? 'rgba(24,27,34,0.92)' : 'rgba(18,21,26,0.84)';
    ctx.fill();
    ctx.save();
    ctx.setLineDash([2.5, 2]);
    ctx.strokeStyle = rimCol;
    ctx.lineWidth = 1;
    hmPathRoundRect(ctx, bx + 1.5, by + 1.5, bw - 3, bh - 3, 2);
    ctx.stroke();
    ctx.restore();
    /* 右上斜纹航空标签彩带角标 */
    ctx.beginPath();
    ctx.moveTo(bx + bw - 7, by);
    ctx.lineTo(bx + bw, by);
    ctx.lineTo(bx + bw, by + 7);
    ctx.closePath();
    ctx.fillStyle = active ? '#f5c400' : 'rgba(245,196,0,0.35)';
    ctx.fill();
    ctx.font = fontMono;
    ctx.fillStyle = textCol;
    ctx.fillText(k.isSpace ? 'TAG · SPACE' : k.label, k.px, k.py + 0.5);
  } else if (k.style === 'grille') {
    /* 1.7 Solari × 铝板：航站广播 CNC 四角螺孔铭牌 */
    hmPathRoundRect(ctx, bx, by, bw, bh, 4);
    ctx.fillStyle = active ? 'rgba(20,23,28,0.92)' : 'rgba(14,17,21,0.84)';
    ctx.fill();
    ctx.strokeStyle = rimCol;
    ctx.lineWidth = active ? 1.15 : 0.85;
    ctx.stroke();
    /* 四角 CNC 微铆钉孔 */
    const rivet = active ? '#ffd428' : 'rgba(180,188,200,0.45)';
    ctx.fillStyle = rivet;
    [[bx + 3, by + 3], [bx + bw - 3, by + 3], [bx + 3, by + bh - 3], [bx + bw - 3, by + bh - 3]].forEach((pt) => {
      ctx.beginPath();
      ctx.arc(pt[0], pt[1], 1.1, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.font = fontMono;
    ctx.fillStyle = textCol;
    ctx.fillText(k.isSpace ? 'PA · SPACE' : k.label, k.px, k.py + 0.5);
  } else {
    /* 1.3 Solari × 翻牌墙（默认经典）：机械微翻牌中缝铰链与边钉 */
    const g = ctx.createLinearGradient(0, by, 0, by + bh);
    g.addColorStop(0, active ? 'rgba(36,40,48,0.93)' : 'rgba(26,30,37,0.84)');
    g.addColorStop(0.49, active ? 'rgba(22,25,31,0.93)' : 'rgba(18,21,26,0.84)');
    g.addColorStop(0.51, active ? 'rgba(14,16,21,0.95)' : 'rgba(12,14,18,0.86)');
    g.addColorStop(1, active ? 'rgba(24,27,34,0.93)' : 'rgba(20,23,29,0.84)');
    hmPathRoundRect(ctx, bx, by, bw, bh, 3.5);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = rimCol;
    ctx.lineWidth = active ? 1.15 : 0.85;
    ctx.stroke();
    ctx.font = fontMono;
    ctx.fillStyle = textCol;
    ctx.fillText(k.isSpace ? 'S P A C E' : k.label, k.px, k.py + 0.5);
    const midY = Math.round(k.py) + 0.5;
    ctx.beginPath();
    ctx.moveTo(bx + 1, midY); ctx.lineTo(bx + bw - 1, midY);
    ctx.strokeStyle = k.isSpace ? 'rgba(5,6,8,0.38)' : 'rgba(5,6,8,0.68)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = active ? 'rgba(245,196,0,0.68)' : 'rgba(148,156,170,0.45)';
    ctx.fillRect(bx + 1, midY - 1.5, 1.5, 3);
    ctx.fillRect(bx + bw - 2.5, midY - 1.5, 1.5, 3);
  }

  if (k.isHome) {
    ctx.fillStyle = active ? '#ffd428' : 'rgba(239,234,224,0.55)';
    /* 网点纸底部有针打齿孔（by+bh-2.8），定位杠上移避让 */
    const homeY = k.style === 'halftone' ? by + bh - 4.8 : by + bh - 3.2;
    ctx.fillRect(Math.round(k.px - 4), homeY, 8, 1.3);
  }
}

/* ============================================================
 * SKIN 2 · PLAYDATE（07 1-Bit 反射液晶掌机 × 7 款装置，严格双色零彩光）
 * ============================================================ */
function hmDrawKeyPlaydate(ctx, k) {
  const bw = Math.round(k.bw);
  const bh = Math.round(k.bh);
  const bx = Math.round(k.px - bw * 0.5);
  const by = Math.round(k.py - bh * 0.5);
  const bgCss = rgbCss(k.pal.bgRgb);
  const inkCss = rgbCss(k.pal.ink);
  const invert = k.isHot || k.isSel;
  const fontPx = '800 ' + (k.isSpace ? Math.round(k.fs * 0.72) : k.fs) + 'px "SF Mono", ui-monospace, Menlo, monospace';

  if (k.isSel || k.isHov) {
    ctx.strokeStyle = inkCss;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(bx - 3.5, by - 3.5, bw + 7, bh + 7);
  }

  if (k.style === 'topo') {
    /* 2.1 Playdate × 等高线：8-bit 阶梯像素八边形等高框 */
    if (invert) {
      hmPathSteppedOct(ctx, bx - 2, by - 2, bw + 4, bh + 4, 4);
      ctx.strokeStyle = inkCss;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    hmPathSteppedOct(ctx, bx, by, bw, bh, 3);
    ctx.fillStyle = invert ? inkCss : bgCss;
    ctx.fill();
    ctx.strokeStyle = inkCss;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.font = fontPx;
    ctx.fillStyle = invert ? bgCss : inkCss;
    ctx.fillText(k.isSpace ? '< SPACE >' : k.label, Math.round(k.px), Math.round(k.py + 0.5));
  } else if (k.style === 'halftone') {
    /* 2.2 Playdate × 网点纸：Bayer 50% 棋盘网点像素外框 */
    const pad = 3;
    ctx.fillStyle = inkCss;
    for (let yy = by - pad; yy < by + bh + pad; yy += 2) {
      for (let xx = bx - pad; xx < bx + bw + pad; xx += 2) {
        if (xx >= bx + 1 && xx < bx + bw - 1 && yy >= by + 1 && yy < by + bh - 1) continue;
        if (((xx >> 1) + (yy >> 1)) & 1) ctx.fillRect(xx, yy, 2, 2);
      }
    }
    ctx.fillStyle = invert ? inkCss : bgCss;
    ctx.fillRect(bx + 1, by + 1, bw - 2, bh - 2);
    ctx.strokeStyle = inkCss;
    ctx.lineWidth = 1;
    ctx.strokeRect(bx + 1.5, by + 1.5, bw - 3, bh - 3);
    ctx.font = fontPx;
    ctx.fillStyle = invert ? bgCss : inkCss;
    ctx.fillText(k.isSpace ? ':: SPACE ::' : k.label, Math.round(k.px), Math.round(k.py + 0.5));
  } else if (k.style === 'louver') {
    /* 2.4 Playdate × 光栅：1-bit 竖向像素百叶窗键 */
    ctx.fillStyle = invert ? inkCss : bgCss;
    ctx.fillRect(bx, by, bw, bh);
    ctx.strokeStyle = inkCss;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);
    /* 左右竖向像素栅栏条 */
    const slatW = invert ? 2 : 1;
    ctx.fillStyle = invert ? bgCss : inkCss;
    ctx.fillRect(bx + 2, by + 2, slatW, bh - 4);
    ctx.fillRect(bx + bw - 2 - slatW, by + 2, slatW, bh - 4);
    ctx.fillStyle = inkCss;
    ctx.fillRect(bx - 3, by + 2, 1.5, bh - 4);
    ctx.fillRect(bx + bw + 1.5, by + 2, 1.5, bh - 4);
    ctx.font = fontPx;
    ctx.fillStyle = invert ? bgCss : inkCss;
    ctx.fillText(k.isSpace ? '|| SPACE ||' : k.label, Math.round(k.px), Math.round(k.py + 0.5));
  } else if (k.style === 'sand') {
    /* 2.5 Playdate × 沙盘：1-bit 像素离散沙粒轨道圆环 */
    if (k.isSpace) {
      ctx.fillStyle = invert ? inkCss : bgCss;
      ctx.fillRect(bx, by, bw, bh);
      ctx.fillStyle = inkCss;
      for (let x = bx; x <= bx + bw - 2; x += 4) {
        ctx.fillRect(x, by - 2, 2, 2);
        ctx.fillRect(x, by + bh, 2, 2);
      }
    } else {
      const r = Math.round(Math.min(bw, bh) * 0.46);
      ctx.beginPath();
      ctx.arc(Math.round(k.px), Math.round(k.py), r, 0, Math.PI * 2);
      ctx.fillStyle = invert ? inkCss : bgCss;
      ctx.fill();
      ctx.strokeStyle = inkCss;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      const dots = invert ? 12 : 8;
      const orb = r + 3;
      ctx.fillStyle = inkCss;
      for (let d = 0; d < dots; d++) {
        const a = (d / dots) * Math.PI * 2;
        ctx.fillRect(Math.round(k.px + Math.cos(a) * orb - 1), Math.round(k.py + Math.sin(a) * orb - 1), 2, 2);
      }
    }
    ctx.font = fontPx;
    ctx.fillStyle = invert ? bgCss : inkCss;
    ctx.fillText(k.isSpace ? '· SPACE ·' : k.label, Math.round(k.px), Math.round(k.py + 0.5));
  } else if (k.style === 'weave') {
    /* 2.6 Playdate × 织毯：1-bit 像素十字绣针脚键 */
    ctx.fillStyle = invert ? inkCss : bgCss;
    ctx.fillRect(bx, by, bw, bh);
    ctx.save();
    ctx.setLineDash([3, 2]);
    ctx.strokeStyle = invert ? bgCss : inkCss;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(bx + 1.5, by + 1.5, bw - 3, bh - 3);
    ctx.restore();
    /* 四角 2×2 十字绣像素块 */
    ctx.fillStyle = inkCss;
    ctx.fillRect(bx - 1, by - 1, 3, 3);
    ctx.fillRect(bx + bw - 2, by - 1, 3, 3);
    ctx.fillRect(bx - 1, by + bh - 2, 3, 3);
    ctx.fillRect(bx + bw - 2, by + bh - 2, 3, 3);
    ctx.font = fontPx;
    ctx.fillStyle = invert ? bgCss : inkCss;
    ctx.fillText(k.isSpace ? '× SPACE ×' : k.label, Math.round(k.px), Math.round(k.py + 0.5));
  } else if (k.style === 'grille') {
    /* 2.7 Playdate × 铝板：掌机四角穿孔扬声器像素键 */
    ctx.fillStyle = invert ? inkCss : bgCss;
    ctx.fillRect(bx, by, bw, bh);
    ctx.strokeStyle = inkCss;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);
    const hole = invert ? bgCss : inkCss;
    ctx.fillStyle = hole;
    [[bx + 3, by + 3], [bx + bw - 5, by + 3], [bx + 3, by + bh - 5], [bx + bw - 5, by + bh - 5]].forEach((p) => {
      ctx.fillRect(p[0], p[1], 2, 2);
    });
    ctx.font = fontPx;
    ctx.fillStyle = invert ? bgCss : inkCss;
    ctx.fillText(k.isSpace ? '⋮ SPACE ⋮' : k.label, Math.round(k.px), Math.round(k.py + 0.5));
  } else {
    /* 2.3 Playdate × 翻牌墙：硬 2px 像素投影键帽 + 1-bit 反显内框 */
    ctx.fillStyle = inkCss;
    ctx.fillRect(bx + 2, by + 2, bw, bh);
    ctx.fillStyle = invert ? inkCss : bgCss;
    ctx.fillRect(bx, by, bw, bh);
    ctx.strokeStyle = inkCss;
    ctx.lineWidth = k.isSel || k.isHov ? 2 : 1.5;
    ctx.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);
    if (invert) {
      ctx.strokeStyle = bgCss;
      ctx.lineWidth = 1;
      ctx.strokeRect(bx + 2.5, by + 2.5, bw - 5, bh - 5);
    }
    ctx.font = fontPx;
    ctx.fillStyle = invert ? bgCss : inkCss;
    ctx.fillText(k.isSpace ? '[ SPACE ]' : k.label, Math.round(k.px), Math.round(k.py + 0.5));
  }

  if (k.isHome) {
    ctx.fillStyle = invert ? bgCss : inkCss;
    ctx.fillRect(Math.round(k.px - 2), by + bh - (invert ? 5 : 4), 4, 1.5);
  }
}

/* ============================================================
 * SKIN 3 · KYOTO（08 京都留白辞典 × 7 款装置，和纸/墨/朱红衬线）
 * ============================================================ */
function hmDrawKeyKyoto(ctx, k) {
  const bx = k.px - k.bw * 0.5;
  const by = k.py - k.bh * 0.5;
  const bw = k.bw;
  const bh = k.bh;
  const vermilion = k.pal.isLight ? [199, 54, 35] : [236, 86, 62];
  const ink = k.pal.isLight ? [28, 25, 22] : [236, 230, 218];
  const active = k.isHot || k.isSel || k.isHov;
  const serifFont = '600 ' + (k.isSpace ? Math.round(k.fs * 0.74) : Math.round(k.fs * 1.08)) + 'px Georgia, "Times New Roman", "Songti SC", serif';

  if (k.isSel || k.isHov) {
    /* 选中态加盖朱红印框，悬停态提供轻朱红细外框（确保热键悬停也有明确反馈） */
    ctx.strokeStyle = k.isSel ? rgbCss(vermilion) : rgbaStr(vermilion, 0.54);
    ctx.lineWidth = k.isSel ? 1.4 : 0.95;
    ctx.strokeRect(bx - 2.5, by - 2.5, bw + 5, bh + 5);
  }

  if (k.style === 'topo') {
    /* 3.1 Kyoto × 等高线：枯山水石纹双层椭圆弧 + 留白衬线 */
    ctx.fillStyle = rgbaStr(k.pal.bgRgb, active ? 0.84 : 0.72);
    ctx.beginPath();
    ctx.ellipse(k.px, k.py, bw * 0.54, bh * 0.50, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = active ? rgbaStr(vermilion, 0.78) : rgbaStr(ink, 0.28);
    ctx.lineWidth = 0.85;
    ctx.stroke();
    if (active) {
      ctx.beginPath();
      ctx.ellipse(k.px, k.py, bw * 0.64, bh * 0.60, 0, -0.5, Math.PI * 1.25);
      ctx.strokeStyle = rgbaStr(vermilion, 0.42);
      ctx.lineWidth = 0.75;
      ctx.stroke();
    }
    ctx.font = serifFont;
    ctx.fillStyle = active ? rgbCss(vermilion) : rgbaStr(ink, 0.92);
    ctx.fillText(k.isSpace ? '—  SPACE  —' : k.label, k.px, k.py + 0.5);
  } else if (k.style === 'halftone') {
    /* 3.2 Kyoto × 网点纸：活字印刷点阵边框 + 右上朱砂校色点 */
    ctx.fillStyle = rgbaStr(k.pal.bgRgb, active ? 0.84 : 0.74);
    ctx.fillRect(bx, by, bw, bh);
    ctx.save();
    ctx.setLineDash([1.2, 2.6]);
    ctx.strokeStyle = active ? rgbaStr(vermilion, 0.82) : rgbaStr(ink, 0.34);
    ctx.lineWidth = 1;
    ctx.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);
    ctx.restore();
    if (active && !k.isSpace) {
      ctx.fillStyle = rgbCss(vermilion);
      ctx.beginPath();
      ctx.arc(bx + bw - 3.5, by + 3.5, 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.font = serifFont;
    ctx.fillStyle = active ? rgbCss(vermilion) : rgbaStr(ink, 0.92);
    ctx.fillText(k.isSpace ? '·  S P A C E  ·' : k.label, k.px, k.py + 0.5);
  } else if (k.style === 'flipdot') {
    /* 3.3 Kyoto × 翻牌墙：京都书肆木札（kifuda 削肩竖牌 + 顶穿绳孔） */
    const kw = k.isSpace ? bw : Math.round(bw * 0.86);
    const kh = k.isSpace ? bh : Math.round(bh * 1.12);
    const kx = k.px - kw * 0.5;
    const ky = k.py - kh * 0.5;
    hmPathChamferRect(ctx, kx, ky, kw, kh, k.isSpace ? 3 : 4.5);
    ctx.fillStyle = rgbaStr(k.pal.bgRgb, active ? 0.9 : 0.8);
    ctx.fill();
    ctx.strokeStyle = active ? rgbaStr(vermilion, 0.88) : rgbaStr(ink, 0.36);
    ctx.lineWidth = active ? 1.1 : 0.85;
    ctx.stroke();
    /* 顶部穿绳小圆孔 */
    if (!k.isSpace) {
      ctx.beginPath();
      ctx.arc(k.px, ky + 3.4, 1.3, 0, Math.PI * 2);
      ctx.strokeStyle = active ? rgbCss(vermilion) : rgbaStr(ink, 0.45);
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }
    ctx.font = serifFont;
    ctx.fillStyle = active ? rgbCss(vermilion) : rgbaStr(ink, 0.92);
    ctx.fillText(k.isSpace ? '木 札 · SPACE' : k.label, k.px, k.py + (k.isSpace ? 0.5 : 1.5));
  } else if (k.style === 'louver') {
    /* 3.4 Kyoto × 光栅：京都町家千本格子窗（左右细木格栅） */
    ctx.fillStyle = rgbaStr(k.pal.bgRgb, active ? 0.86 : 0.78);
    ctx.fillRect(bx, by, bw, bh);
    ctx.strokeStyle = active ? rgbaStr(vermilion, 0.82) : rgbaStr(ink, 0.32);
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    [bx + 0.5, bx + 3.2, bx + bw - 3.2, bx + bw - 0.5].forEach((x) => {
      ctx.moveTo(x, by); ctx.lineTo(x, by + bh);
    });
    ctx.stroke();
    ctx.font = serifFont;
    ctx.fillStyle = active ? rgbCss(vermilion) : rgbaStr(ink, 0.92);
    ctx.fillText(k.isSpace ? '格 子 · SPACE' : k.label, k.px, k.py + 0.5);
  } else if (k.style === 'sand') {
    /* 3.5 Kyoto × 沙盘：枯山水禅意円相（Ensō 断口墨环） */
    if (k.isSpace) {
      ctx.fillStyle = rgbaStr(k.pal.bgRgb, active ? 0.84 : 0.74);
      hmPathRoundRect(ctx, bx, by, bw, bh, bh * 0.5);
      ctx.fill();
      ctx.strokeStyle = active ? rgbaStr(vermilion, 0.82) : rgbaStr(ink, 0.32);
      ctx.lineWidth = 1;
      ctx.stroke();
    } else {
      const r = Math.min(bw, bh) * 0.54;
      ctx.beginPath();
      ctx.arc(k.px, k.py, r, 0, Math.PI * 2);
      ctx.fillStyle = rgbaStr(k.pal.bgRgb, active ? 0.84 : 0.72);
      ctx.fill();
      /* 305° 禅意断口墨环 */
      ctx.beginPath();
      ctx.arc(k.px, k.py, r, -0.35, Math.PI * 1.38);
      ctx.strokeStyle = active ? rgbaStr(vermilion, 0.9) : rgbaStr(ink, 0.44);
      ctx.lineWidth = active ? 1.5 : 1.05;
      ctx.stroke();
    }
    ctx.font = serifFont;
    ctx.fillStyle = active ? rgbCss(vermilion) : rgbaStr(ink, 0.92);
    ctx.fillText(k.isSpace ? '◯  SPACE  ◯' : k.label, k.px, k.py + 0.5);
  } else if (k.style === 'weave') {
    /* 3.6 Kyoto × 织毯：西阵织金襴书签（上下出头双经纬细线） */
    ctx.fillStyle = rgbaStr(k.pal.bgRgb, active ? 0.86 : 0.76);
    ctx.fillRect(bx, by, bw, bh);
    ctx.strokeStyle = active ? rgbaStr(vermilion, 0.85) : rgbaStr(ink, 0.34);
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(bx - 3, by + 1); ctx.lineTo(bx + bw + 3, by + 1);
    ctx.moveTo(bx - 3, by + bh - 1); ctx.lineTo(bx + bw + 3, by + bh - 1);
    ctx.moveTo(bx + 1, by - 2); ctx.lineTo(bx + 1, by + bh + 2);
    ctx.moveTo(bx + bw - 1, by - 2); ctx.lineTo(bx + bw - 1, by + bh + 2);
    ctx.stroke();
    ctx.font = serifFont;
    ctx.fillStyle = active ? rgbCss(vermilion) : rgbaStr(ink, 0.92);
    ctx.fillText(k.isSpace ? '═  SPACE  ═' : k.label, k.px, k.py + 0.5);
  } else {
    /* 3.7 Kyoto × 铝板：京都铜透孔香炉菱花窗 */
    if (k.isSpace) {
      hmPathChamferRect(ctx, bx, by, bw, bh, 6);
    } else {
      hmPathPolygon(ctx, k.px, k.py, Math.min(bw, bh) * 0.62, 4, 0);
    }
    ctx.fillStyle = rgbaStr(k.pal.bgRgb, active ? 0.88 : 0.78);
    ctx.fill();
    ctx.strokeStyle = active ? rgbaStr(vermilion, 0.88) : rgbaStr(ink, 0.36);
    ctx.lineWidth = active ? 1.15 : 0.85;
    ctx.stroke();
    ctx.font = serifFont;
    ctx.fillStyle = active ? rgbCss(vermilion) : rgbaStr(ink, 0.92);
    ctx.fillText(k.isSpace ? '◇  SPACE  ◇' : k.label, k.px, k.py + 0.5);
  }

  if (k.isHome) {
    ctx.fillStyle = active ? rgbCss(vermilion) : rgbaStr(ink, 0.55);
    ctx.beginPath();
    ctx.arc(k.px, by + bh - 3.2, 1.2, 0, Math.PI * 2);
    ctx.fill();
  }
}

/* ============================================================
 * SKIN 4 · NOMOS（10 格拉苏蒂钟表仪 × 7 款装置，烤蓝钢 #1749c4）
 * ============================================================ */
function hmDrawKeyNomos(ctx, k) {
  const bx = k.px - k.bw * 0.5;
  const by = k.py - k.bh * 0.5;
  const bw = k.bw;
  const bh = k.bh;
  const blue = k.pal.isLight ? [23, 73, 196] : [92, 148, 255];
  const ink = k.pal.isLight ? [26, 27, 29] : [224, 229, 238];
  const active = k.isHot || k.isSel || k.isHov;
  const bauhaus = '600 ' + (k.isSpace ? Math.round(k.fs * 0.7) : Math.round(k.fs * 0.96)) + 'px "Helvetica Neue", "Avenir Next", -apple-system, sans-serif';
  const r = Math.min(bw, bh) * 0.54;

  if (k.style === 'topo') {
    /* 4.1 Nomos × 等高线：格拉苏蒂气压海拔双圈表盘 + 12 点蓝钢三角指针 */
    if (k.isSpace) {
      hmPathRoundRect(ctx, bx, by + 1, bw, bh - 2, (bh - 2) * 0.5);
      ctx.fillStyle = rgbaStr(k.pal.bgRgb, 0.84);
      ctx.fill();
      ctx.strokeStyle = active ? rgbCss(blue) : rgbaStr(ink, 0.4);
      ctx.lineWidth = 0.95;
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(k.px, k.py, r, 0, Math.PI * 2);
      ctx.fillStyle = rgbaStr(k.pal.bgRgb, 0.84);
      ctx.fill();
      ctx.strokeStyle = active ? rgbCss(blue) : rgbaStr(ink, 0.42);
      ctx.lineWidth = active ? 1.15 : 0.85;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(k.px, k.py, r + 2.8, 0, Math.PI * 2);
      ctx.strokeStyle = active ? rgbaStr(blue, 0.45) : rgbaStr(ink, 0.16);
      ctx.lineWidth = 0.65;
      ctx.stroke();
      /* 12 点蓝钢微三角指 */
      ctx.beginPath();
      ctx.moveTo(k.px, k.py - r + 2.5);
      ctx.lineTo(k.px - 2.2, k.py - r - 1.2);
      ctx.lineTo(k.px + 2.2, k.py - r - 1.2);
      ctx.closePath();
      ctx.fillStyle = active ? rgbCss(blue) : rgbaStr(ink, 0.45);
      ctx.fill();
    }
    ctx.font = bauhaus;
    ctx.fillStyle = active ? rgbCss(blue) : rgbaStr(ink, 0.92);
    ctx.fillText(k.isSpace ? 'ALT · SPACE' : k.label, k.px, k.py + 0.5);
  } else if (k.style === 'halftone') {
    /* 4.2 Nomos × 网点纸：Nomos Metro 12 点精密圆点分钟圈 */
    if (k.isSpace) {
      hmPathRoundRect(ctx, bx, by + 1, bw, bh - 2, (bh - 2) * 0.5);
      ctx.fillStyle = rgbaStr(k.pal.bgRgb, 0.84);
      ctx.fill();
      ctx.strokeStyle = active ? rgbCss(blue) : rgbaStr(ink, 0.36);
      ctx.lineWidth = 0.9;
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(k.px, k.py, r, 0, Math.PI * 2);
      ctx.fillStyle = rgbaStr(k.pal.bgRgb, 0.84);
      ctx.fill();
      const nDots = 12;
      for (let d = 0; d < nDots; d++) {
        const a = (d / nDots) * Math.PI * 2 - Math.PI / 2;
        const major = d % 3 === 0;
        ctx.fillStyle = active ? rgbCss(blue) : rgbaStr(ink, major ? 0.65 : 0.32);
        ctx.beginPath();
        ctx.arc(k.px + Math.cos(a) * r, k.py + Math.sin(a) * r, major ? 1.25 : 0.75, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.font = bauhaus;
    ctx.fillStyle = active ? rgbCss(blue) : rgbaStr(ink, 0.92);
    ctx.fillText(k.isSpace ? '•  S P A C E  •' : k.label, k.px, k.py + 0.5);
  } else if (k.style === 'flipdot') {
    /* 4.3 Nomos × 翻牌墙：格拉苏蒂大日历（Panorama Date）双阶矩形视窗 */
    ctx.fillStyle = rgbaStr(k.pal.bgRgb, active ? 0.9 : 0.82);
    ctx.fillRect(bx, by, bw, bh);
    ctx.strokeStyle = active ? rgbCss(blue) : rgbaStr(ink, 0.48);
    ctx.lineWidth = active ? 1.25 : 0.9;
    ctx.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);
    ctx.strokeStyle = active ? rgbaStr(blue, 0.35) : rgbaStr(ink, 0.18);
    ctx.lineWidth = 0.65;
    ctx.strokeRect(bx + 2.5, by + 2.5, bw - 5, bh - 5);
    ctx.font = bauhaus;
    ctx.fillStyle = active ? rgbCss(blue) : rgbaStr(ink, 0.92);
    ctx.fillText(k.isSpace ? 'DATE · SPACE' : k.label, k.px, k.py + 0.5);
  } else if (k.style === 'louver') {
    /* 4.4 Nomos × 光栅：Tangente 直线精密游标刻度尺 */
    ctx.fillStyle = rgbaStr(k.pal.bgRgb, 0.84);
    ctx.fillRect(bx, by, bw, bh);
    ctx.strokeStyle = active ? rgbCss(blue) : rgbaStr(ink, 0.45);
    ctx.lineWidth = 0.95;
    ctx.beginPath();
    ctx.moveTo(bx, by + 0.5); ctx.lineTo(bx + bw, by + 0.5);
    ctx.moveTo(bx, by + bh - 0.5); ctx.lineTo(bx + bw, by + bh - 0.5);
    const ticks = k.isSpace ? 9 : 5;
    for (let t = 0; t < ticks; t++) {
      const tx = bx + 2 + (t / (ticks - 1)) * (bw - 4);
      const mid = t === Math.floor(ticks / 2);
      const len = mid ? 3.2 : 1.8;
      ctx.moveTo(tx, by + 0.5); ctx.lineTo(tx, by + 0.5 + len);
      ctx.moveTo(tx, by + bh - 0.5); ctx.lineTo(tx, by + bh - 0.5 - len);
    }
    ctx.stroke();
    ctx.font = bauhaus;
    ctx.fillStyle = active ? rgbCss(blue) : rgbaStr(ink, 0.92);
    ctx.fillText(k.isSpace ? 'SCALE · SPACE' : k.label, k.px, k.py + 0.5);
  } else if (k.style === 'sand') {
    /* 4.5 Nomos × 沙盘：格拉苏蒂摆轮游丝（260° 开放弧 + 6 点蓝钢轴承红宝石） */
    if (k.isSpace) {
      hmPathRoundRect(ctx, bx, by + 1, bw, bh - 2, (bh - 2) * 0.5);
      ctx.fillStyle = rgbaStr(k.pal.bgRgb, 0.84);
      ctx.fill();
      ctx.strokeStyle = active ? rgbCss(blue) : rgbaStr(ink, 0.42);
      ctx.lineWidth = 0.95;
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(k.px, k.py, r, 0, Math.PI * 2);
      ctx.fillStyle = rgbaStr(k.pal.bgRgb, 0.84);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(k.px, k.py, r, -Math.PI * 1.22, Math.PI * 0.22);
      ctx.strokeStyle = active ? rgbCss(blue) : rgbaStr(ink, 0.45);
      ctx.lineWidth = active ? 1.25 : 0.9;
      ctx.stroke();
      /* 6 点摆轮微轴孔 */
      ctx.beginPath();
      ctx.arc(k.px, k.py + r - 1.2, 2.0, 0, Math.PI * 2);
      ctx.fillStyle = active ? rgbCss(blue) : rgbaStr(ink, 0.45);
      ctx.fill();
    }
    ctx.font = bauhaus;
    ctx.fillStyle = active ? rgbCss(blue) : rgbaStr(ink, 0.92);
    ctx.fillText(k.isSpace ? 'BALANCE · SPACE' : k.label, k.px, k.py + 0.5);
  } else if (k.style === 'weave') {
    /* 4.6 Nomos × 织毯：米兰尼斯精钢织带表耳格 */
    ctx.fillStyle = rgbaStr(k.pal.bgRgb, 0.86);
    ctx.fillRect(bx, by, bw, bh);
    ctx.strokeStyle = active ? rgbCss(blue) : rgbaStr(ink, 0.42);
    ctx.lineWidth = 0.9;
    ctx.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);
    /* 左右精细斜纹表耳纹理 */
    ctx.strokeStyle = active ? rgbaStr(blue, 0.55) : rgbaStr(ink, 0.22);
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    for (let y = by + 3; y < by + bh - 2; y += 4) {
      ctx.moveTo(bx + 1, y); ctx.lineTo(bx + 3.5, y - 2);
      ctx.moveTo(bx + bw - 3.5, y); ctx.lineTo(bx + bw - 1, y - 2);
    }
    ctx.stroke();
    ctx.font = bauhaus;
    ctx.fillStyle = active ? rgbCss(blue) : rgbaStr(ink, 0.92);
    ctx.fillText(k.isSpace ? 'MESH · SPACE' : k.label, k.px, k.py + 0.5);
  } else {
    /* 4.7 Nomos × 铝板：格拉苏蒂背透 3 枚烤蓝钢一字螺丝圆盘 */
    if (k.isSpace) {
      hmPathRoundRect(ctx, bx, by + 1, bw, bh - 2, (bh - 2) * 0.5);
      ctx.fillStyle = rgbaStr(k.pal.bgRgb, 0.86);
      ctx.fill();
      ctx.strokeStyle = active ? rgbCss(blue) : rgbaStr(ink, 0.42);
      ctx.lineWidth = 0.95;
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(k.px, k.py, r, 0, Math.PI * 2);
      ctx.fillStyle = rgbaStr(k.pal.bgRgb, 0.86);
      ctx.fill();
      ctx.strokeStyle = active ? rgbCss(blue) : rgbaStr(ink, 0.4);
      ctx.lineWidth = active ? 1.15 : 0.85;
      ctx.stroke();
      /* 120° 均布 3 枚微缩烤蓝钢螺丝 */
      for (let s = 0; s < 3; s++) {
        const a = -Math.PI / 2 + (s * Math.PI * 2) / 3;
        const sx = k.px + Math.cos(a) * (r - 2.2);
        const sy = k.py + Math.sin(a) * (r - 2.2);
        ctx.beginPath();
        ctx.arc(sx, sy, 1.5, 0, Math.PI * 2);
        ctx.fillStyle = active ? rgbCss(blue) : rgbaStr(ink, 0.45);
        ctx.fill();
      }
    }
    ctx.font = bauhaus;
    ctx.fillStyle = active ? rgbCss(blue) : rgbaStr(ink, 0.92);
    ctx.fillText(k.isSpace ? 'CAL · SPACE' : k.label, k.px, k.py + 0.5);
  }

  if (k.isSel || k.isHov) {
    ctx.strokeStyle = k.isSel ? rgbCss(blue) : rgbaStr(blue, 0.54);
    ctx.lineWidth = k.isSel ? 1.4 : 0.95;
    if (!k.isSpace && (k.style === 'topo' || k.style === 'halftone' || k.style === 'sand' || k.style === 'grille')) {
      ctx.beginPath();
      ctx.arc(k.px, k.py, r + 3.5, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      ctx.strokeRect(bx - 3, by - 3, bw + 6, bh + 6);
    }
  }
  if (k.isHome) {
    ctx.fillStyle = active ? rgbCss(blue) : rgbaStr(ink, 0.52);
    ctx.beginPath();
    ctx.arc(k.px, by + bh - 3.6, 1.2, 0, Math.PI * 2);
    ctx.fill();
  }
}

/* ============================================================
 * SKIN 5 · LEICA（11 徕卡 35mm 光学取景器 × 7 款装置，严格适配暗房红灯）
 * ============================================================ */
function hmDrawKeyLeica(ctx, k) {
  const bx = Math.round(k.px - k.bw * 0.5) + 0.5;
  const by = Math.round(k.py - k.bh * 0.5) + 0.5;
  const bw = Math.round(k.bw);
  const bh = Math.round(k.bh);
  const safe = k.isSafelight;
  const active = k.isHot || k.isSel || k.isHov;
  const frameRgb = safe
    ? (active ? [255, 78, 62] : [205, 48, 38])
    : (k.pal.isLight ? [26, 28, 32] : [234, 238, 244]);
  const dotRgb = safe ? [255, 62, 46] : [214, 31, 38];
  const glyphRgb = safe
    ? (active ? [255, 118, 100] : [235, 64, 52])
    : (active ? (k.pal.isLight ? [16, 18, 22] : [255, 255, 255]) : frameRgb);
  const optFont = '600 ' + (k.isSpace ? Math.round(k.fs * 0.7) : Math.round(k.fs * 0.96)) + 'px "SF Mono", ui-monospace, Menlo, monospace';

  if (k.style === 'topo') {
    /* 5.1 Leica × 等高线：光学测距景深上下弧标尺 */
    ctx.fillStyle = rgbaStr(k.pal.bgRgb, active ? 0.78 : 0.66);
    ctx.fillRect(bx, by, bw, bh);
    const r = Math.min(bw, bh) * 0.56;
    ctx.strokeStyle = rgbaStr(frameRgb, active ? 0.94 : 0.48);
    ctx.lineWidth = active ? 1.15 : 0.85;
    if (k.isSpace) {
      ctx.beginPath();
      ctx.moveTo(bx, by + 1); ctx.lineTo(bx + bw, by + 1);
      ctx.moveTo(bx, by + bh - 1); ctx.lineTo(bx + bw, by + bh - 1);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(k.px, k.py, r, -Math.PI * 0.78, -Math.PI * 0.22);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(k.px, k.py, r, Math.PI * 0.22, Math.PI * 0.78);
      ctx.stroke();
    }
    ctx.font = optFont;
    ctx.fillStyle = rgbaStr(glyphRgb, active ? 0.98 : 0.84);
    ctx.fillText(k.isSpace ? '∞  SPACE  ∞' : k.label, k.px, k.py + 0.5);
  } else if (k.style === 'halftone') {
    /* 5.2 Leica × 网点纸：35mm 银盐底片微齿孔印相框 */
    ctx.fillStyle = rgbaStr(k.pal.bgRgb, active ? 0.84 : 0.72);
    ctx.fillRect(bx, by, bw, bh);
    ctx.strokeStyle = rgbaStr(frameRgb, active ? 0.88 : 0.42);
    ctx.lineWidth = 0.85;
    ctx.strokeRect(bx, by, bw, bh);
    /* 上下底片微齿孔 */
    const holes = k.isSpace ? 9 : 3;
    ctx.fillStyle = rgbaStr(frameRgb, active ? 0.75 : 0.35);
    for (let h = 0; h < holes; h++) {
      const hx = bx + 3 + (h / Math.max(1, holes - 1)) * (bw - 8);
      ctx.fillRect(hx, by + 1.5, 2.2, 1.5);
      ctx.fillRect(hx, by + bh - 3, 2.2, 1.5);
    }
    ctx.font = optFont;
    ctx.fillStyle = rgbaStr(glyphRgb, active ? 0.98 : 0.85);
    ctx.fillText(k.isSpace ? '35MM · SPACE' : k.label, k.px, k.py + 0.5);
  } else if (k.style === 'louver') {
    /* 5.4 Leica × 光栅：裂像对焦光栅测距窗（左右对焦微刻线 + 竖向光圈叶边） */
    ctx.fillStyle = rgbaStr(k.pal.bgRgb, active ? 0.8 : 0.68);
    ctx.fillRect(bx, by, bw, bh);
    ctx.strokeStyle = rgbaStr(frameRgb, active ? 0.92 : 0.48);
    ctx.lineWidth = active ? 1.15 : 0.85;
    ctx.beginPath();
    ctx.moveTo(bx, by + 2); ctx.lineTo(bx, by + bh - 2);
    ctx.moveTo(bx + bw, by + 2); ctx.lineTo(bx + bw, by + bh - 2);
    ctx.moveTo(bx - 3.5, k.py); ctx.lineTo(bx + 2.5, k.py);
    ctx.moveTo(bx + bw - 2.5, k.py); ctx.lineTo(bx + bw + 3.5, k.py);
    ctx.stroke();
    ctx.font = optFont;
    ctx.fillStyle = rgbaStr(glyphRgb, active ? 0.98 : 0.85);
    ctx.fillText(k.isSpace ? '—| SPACE |—' : k.label, k.px, k.py + 0.5);
  } else if (k.style === 'sand') {
    /* 5.5 Leica × 沙盘：Summilux 六瓣六边形光圈环 */
    if (k.isSpace) {
      hmPathChamferRect(ctx, bx, by + 1, bw, bh - 2, 6);
    } else {
      hmPathPolygon(ctx, k.px, k.py, Math.min(bw, bh) * (active ? 0.55 : 0.58), 6, 0);
    }
    ctx.fillStyle = rgbaStr(k.pal.bgRgb, active ? 0.82 : 0.68);
    ctx.fill();
    ctx.strokeStyle = rgbaStr(frameRgb, active ? 0.94 : 0.48);
    ctx.lineWidth = active ? 1.2 : 0.85;
    ctx.stroke();
    ctx.font = optFont;
    ctx.fillStyle = rgbaStr(glyphRgb, active ? 0.98 : 0.85);
    ctx.fillText(k.isSpace ? 'f/1.4 · SPACE' : k.label, k.px, k.py + 0.5);
  } else if (k.style === 'weave') {
    /* 5.6 Leica × 织毯：徕卡饰皮对角菱格压纹微角 */
    ctx.fillStyle = rgbaStr(k.pal.bgRgb, active ? 0.82 : 0.7);
    ctx.fillRect(bx, by, bw, bh);
    ctx.strokeStyle = rgbaStr(frameRgb, active ? 0.85 : 0.42);
    ctx.lineWidth = 0.85;
    ctx.strokeRect(bx, by, bw, bh);
    /* 四角 45° 饰皮斜切线 */
    ctx.beginPath();
    ctx.moveTo(bx, by + 5); ctx.lineTo(bx + 5, by);
    ctx.moveTo(bx + bw - 5, by); ctx.lineTo(bx + bw, by + 5);
    ctx.moveTo(bx, by + bh - 5); ctx.lineTo(bx + 5, by + bh);
    ctx.moveTo(bx + bw - 5, by + bh); ctx.lineTo(bx + bw, by + bh - 5);
    ctx.stroke();
    ctx.font = optFont;
    ctx.fillStyle = rgbaStr(glyphRgb, active ? 0.98 : 0.85);
    ctx.fillText(k.isSpace ? 'M · SPACE' : k.label, k.px, k.py + 0.5);
  } else if (k.style === 'grille') {
    /* 5.7 Leica × 铝板：徕卡镂空遮光罩四缺口光学环 */
    if (k.isSpace) {
      hmPathRoundRect(ctx, bx, by + 1, bw, bh - 2, 4);
      ctx.fillStyle = rgbaStr(k.pal.bgRgb, active ? 0.82 : 0.68);
      ctx.fill();
      ctx.strokeStyle = rgbaStr(frameRgb, active ? 0.9 : 0.45);
      ctx.lineWidth = 1;
      ctx.stroke();
    } else {
      const r = Math.min(bw, bh) * 0.54;
      ctx.beginPath();
      ctx.arc(k.px, k.py, r, 0, Math.PI * 2);
      ctx.fillStyle = rgbaStr(k.pal.bgRgb, active ? 0.82 : 0.68);
      ctx.fill();
      ctx.strokeStyle = rgbaStr(frameRgb, active ? 0.92 : 0.48);
      ctx.lineWidth = active ? 1.2 : 0.9;
      for (let q = 0; q < 4; q++) {
        const a0 = q * (Math.PI * 0.5) + 0.22;
        const a1 = (q + 1) * (Math.PI * 0.5) - 0.22;
        ctx.beginPath();
        ctx.arc(k.px, k.py, r, a0, a1);
        ctx.stroke();
      }
    }
    ctx.font = optFont;
    ctx.fillStyle = rgbaStr(glyphRgb, active ? 0.98 : 0.85);
    ctx.fillText(k.isSpace ? 'HOOD · SPACE' : k.label, k.px, k.py + 0.5);
  } else {
    /* 5.3 Leica × 翻牌墙（经典）：徕卡 M 光学亮线四角取景框 */
    ctx.fillStyle = rgbaStr(k.pal.bgRgb, active ? 0.78 : 0.64);
    ctx.fillRect(bx, by, bw, bh);
    const arm = k.isSpace ? 9 : Math.max(5, Math.min(7, bw * 0.26));
    ctx.strokeStyle = rgbaStr(frameRgb, active ? 0.95 : 0.46);
    ctx.lineWidth = k.isSel ? 1.5 : (active ? 1.15 : 0.85);
    if (k.isSel) ctx.strokeRect(bx - 1, by - 1, bw + 2, bh + 2);
    else hmStrokeCorners(ctx, bx, by, bw, bh, arm);
    ctx.font = optFont;
    ctx.fillStyle = rgbaStr(glyphRgb, active ? 0.98 : 0.84);
    ctx.fillText(k.isSpace ? '◆  SPACE  ◆' : k.label, k.px, k.py + 0.5);
  }

  /* 选中高亮整框 & 悬停外框（暗房模式下严格仅用安全红光色） */
  if (k.isSel && k.style !== 'flipdot') {
    ctx.strokeStyle = rgbCss(dotRgb);
    ctx.lineWidth = 1.4;
    ctx.strokeRect(bx - 2.5, by - 2.5, bw + 5, bh + 5);
  } else if (k.isHov && !k.isSel) {
    ctx.strokeStyle = rgbaStr(frameRgb, safe ? 0.62 : 0.52);
    ctx.lineWidth = 0.95;
    ctx.strokeRect(bx - 2.5, by - 2.5, bw + 5, bh + 5);
  }
  /* 热态/选中点亮标志性徕卡小红点（附暗圈保锐度） */
  if (active) {
    const dx = (k.style === 'grille' || k.style === 'sand') && !k.isSpace ? k.px : bx + bw - 3.6;
    const dy = (k.style === 'grille' || k.style === 'sand') && !k.isSpace ? by + 1 : by + 3.6;
    ctx.beginPath();
    ctx.arc(dx, dy, 2.1, 0, Math.PI * 2);
    ctx.fillStyle = rgbCss(dotRgb);
    ctx.fill();
    ctx.strokeStyle = rgbaStr(k.pal.bgRgb, 0.85);
    ctx.lineWidth = 0.7;
    ctx.stroke();
  }
  if (k.isHome) {
    ctx.strokeStyle = rgbaStr(frameRgb, active ? 0.88 : 0.52);
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(bx - 3, k.py); ctx.lineTo(bx + 1.5, k.py);
    ctx.moveTo(bx + bw - 1.5, k.py); ctx.lineTo(bx + bw + 3, k.py);
    ctx.stroke();
  }
}

/* ============================================================
 * SKIN 6 · NAGRA（12 瑞士开盘磁带机 × 7 款装置，阳极铝 + 琥珀暖灯）
 * ============================================================ */
function hmDrawKeyNagra(ctx, k) {
  const bx = Math.round(k.px - k.bw * 0.5) + 0.5;
  const by = Math.round(k.py - k.bh * 0.5) + 0.5;
  const bw = Math.round(k.bw);
  const bh = Math.round(k.bh);
  const active = k.isHot || k.isSel || k.isHov;
  const amber = [242, 132, 42];
  const metalCol = k.pal.isLight ? 'rgba(110,104,92,0.68)' : 'rgba(228,222,208,0.24)';
  const textCol = active ? (k.pal.isLight ? '#b84b10' : '#ffbd69') : (k.pal.isLight ? '#232528' : '#e8e2d4');
  const techFont = '700 ' + (k.isSpace ? Math.round(k.fs * 0.7) : Math.round(k.fs * 0.94)) + 'px "DIN Alternate", "Helvetica Neue", -apple-system, sans-serif';

  const makeGrad = () => {
    const g = ctx.createLinearGradient(0, by, 0, by + bh);
    if (k.pal.isLight) {
      g.addColorStop(0, active ? 'rgba(242,238,228,0.92)' : 'rgba(232,227,216,0.84)');
      g.addColorStop(1, active ? 'rgba(216,210,196,0.92)' : 'rgba(208,202,188,0.84)');
    } else {
      g.addColorStop(0, active ? 'rgba(48,51,58,0.92)' : 'rgba(34,37,43,0.84)');
      g.addColorStop(1, active ? 'rgba(28,30,35,0.94)' : 'rgba(22,24,28,0.86)');
    }
    return g;
  };

  if (k.isSel || k.isHov) {
    hmPathChamferRect(ctx, bx - 3, by - 3, bw + 6, bh + 6, 5);
    ctx.strokeStyle = rgbaStr(amber, k.isSel ? 0.95 : 0.6);
    ctx.lineWidth = k.isSel ? 1.5 : 1;
    ctx.stroke();
  }

  if (k.style === 'topo') {
    /* 6.1 Nagra × 等高线：声学频响表窗（圆角表壳 + 顶部弧形 dB 刻度） */
    hmPathRoundRect(ctx, bx, by, bw, bh, 5);
    ctx.fillStyle = makeGrad();
    ctx.fill();
    ctx.strokeStyle = active ? rgbaStr(amber, 0.88) : metalCol;
    ctx.lineWidth = active ? 1.2 : 0.9;
    ctx.stroke();
    ctx.strokeStyle = active ? '#ff882b' : (k.pal.isLight ? 'rgba(92,86,74,0.45)' : 'rgba(232,226,212,0.32)');
    ctx.lineWidth = 1;
    ctx.beginPath();
    if (k.isSpace) {
      ctx.moveTo(bx + 12, by + 3.5);
      ctx.quadraticCurveTo(k.px, by + 1.2, bx + bw - 12, by + 3.5);
    } else {
      ctx.arc(k.px, by + bh * 0.92, Math.min(bw, bh) * 0.42, -Math.PI * 0.76, -Math.PI * 0.24);
    }
    ctx.stroke();
    ctx.font = techFont;
    ctx.fillStyle = textCol;
    ctx.fillText(k.isSpace ? 'dB · SPACE' : k.label, k.px, k.py + 1.8);
  } else if (k.style === 'halftone') {
    /* 6.2 Nagra × 网点纸：Neo-Pilot 同步三孔穿孔铝牌 */
    hmPathRoundRect(ctx, bx, by, bw, bh, 2.5);
    ctx.fillStyle = makeGrad();
    ctx.fill();
    ctx.strokeStyle = active ? rgbaStr(amber, 0.85) : metalCol;
    ctx.lineWidth = 0.95;
    ctx.stroke();
    /* 顶部 3 颗同步冲孔 */
    for (let p = -1; p <= 1; p++) {
      ctx.beginPath();
      ctx.arc(k.px + p * 5, by + 3.2, 1.15, 0, Math.PI * 2);
      ctx.fillStyle = active ? '#ff882b' : (k.pal.isLight ? 'rgba(70,66,58,0.48)' : 'rgba(232,226,212,0.3)');
      ctx.fill();
    }
    ctx.font = techFont;
    ctx.fillStyle = textCol;
    ctx.fillText(k.isSpace ? 'SYNC · SPACE' : k.label, k.px, k.py + 1.8);
  } else if (k.style === 'louver') {
    /* 6.4 Nagra × 光栅：调音台推子金属帽 + 左右刻度梯 */
    ctx.fillStyle = makeGrad();
    ctx.fillRect(bx, by, bw, bh);
    ctx.strokeStyle = active ? rgbaStr(amber, 0.88) : metalCol;
    ctx.lineWidth = 1;
    ctx.strokeRect(bx, by, bw, bh);
    /* 左右精密推子刻度梯 */
    ctx.strokeStyle = active ? rgbaStr(amber, 0.82) : (k.pal.isLight ? 'rgba(76,72,64,0.52)' : 'rgba(232,226,212,0.36)');
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    for (let y = by + 4; y <= by + bh - 4; y += 5) {
      ctx.moveTo(bx - 3.5, y); ctx.lineTo(bx - 1, y);
      ctx.moveTo(bx + bw + 1, y); ctx.lineTo(bx + bw + 3.5, y);
    }
    ctx.stroke();
    ctx.font = techFont;
    ctx.fillStyle = textCol;
    ctx.fillText(k.isSpace ? 'FADER · SPACE' : k.label, k.px, k.py + 0.6);
  } else if (k.style === 'sand') {
    /* 6.5 Nagra × 沙盘：微型 NAB 三叶金属带盘圆环 */
    if (k.isSpace) {
      hmPathChamferRect(ctx, bx, by + 1, bw, bh - 2, 5);
      ctx.fillStyle = makeGrad();
      ctx.fill();
      ctx.strokeStyle = active ? rgbaStr(amber, 0.88) : metalCol;
      ctx.lineWidth = 1;
      ctx.stroke();
    } else {
      const r = Math.min(bw, bh) * 0.56;
      ctx.beginPath();
      ctx.arc(k.px, k.py, r, 0, Math.PI * 2);
      ctx.fillStyle = makeGrad();
      ctx.fill();
      ctx.strokeStyle = active ? rgbaStr(amber, 0.9) : metalCol;
      ctx.lineWidth = active ? 1.25 : 0.95;
      ctx.stroke();
      /* 120° 三叶 NAB 卡槽径向刻线 */
      ctx.strokeStyle = active ? rgbaStr(amber, 0.75) : (k.pal.isLight ? 'rgba(80,76,68,0.48)' : 'rgba(232,226,212,0.32)');
      ctx.lineWidth = 1.2;
      for (let s = 0; s < 3; s++) {
        const a = -Math.PI / 2 + (s * Math.PI * 2) / 3;
        ctx.beginPath();
        ctx.moveTo(k.px + Math.cos(a) * (r - 3.5), k.py + Math.sin(a) * (r - 3.5));
        ctx.lineTo(k.px + Math.cos(a) * (r - 0.5), k.py + Math.sin(a) * (r - 0.5));
        ctx.stroke();
      }
    }
    ctx.font = techFont;
    ctx.fillStyle = textCol;
    ctx.fillText(k.isSpace ? 'NAB · SPACE' : k.label, k.px, k.py + 0.6);
  } else if (k.style === 'weave') {
    /* 6.6 Nagra × 织毯：屏蔽金属铭牌（四角六角铆钉 + 拉丝底纹） */
    ctx.fillStyle = makeGrad();
    ctx.fillRect(bx, by, bw, bh);
    ctx.strokeStyle = active ? rgbaStr(amber, 0.85) : metalCol;
    ctx.lineWidth = 0.95;
    ctx.strokeRect(bx, by, bw, bh);
    ctx.fillStyle = active ? rgbaStr(amber, 0.85) : (k.pal.isLight ? 'rgba(92,86,74,0.52)' : 'rgba(218,212,198,0.38)');
    [[bx + 2.8, by + 2.8], [bx + bw - 2.8, by + 2.8], [bx + 2.8, by + bh - 2.8], [bx + bw - 2.8, by + bh - 2.8]].forEach((pt) => {
      ctx.fillRect(pt[0] - 1, pt[1] - 1, 2, 2);
    });
    ctx.font = techFont;
    ctx.fillStyle = textCol;
    ctx.fillText(k.isSpace ? 'DECK · SPACE' : k.label, k.px, k.py + 0.5);
  } else if (k.style === 'grille') {
    /* 6.7 Nagra × 铝板：监听扬声穿孔圆形铝盖（外圈 8 孔微铆） */
    if (k.isSpace) {
      hmPathRoundRect(ctx, bx, by + 1, bw, bh - 2, (bh - 2) * 0.5);
      ctx.fillStyle = makeGrad();
      ctx.fill();
      ctx.strokeStyle = active ? rgbaStr(amber, 0.88) : metalCol;
      ctx.lineWidth = 1;
      ctx.stroke();
    } else {
      const r = Math.min(bw, bh) * 0.56;
      ctx.beginPath();
      ctx.arc(k.px, k.py, r, 0, Math.PI * 2);
      ctx.fillStyle = makeGrad();
      ctx.fill();
      ctx.strokeStyle = active ? rgbaStr(amber, 0.88) : metalCol;
      ctx.lineWidth = active ? 1.2 : 0.9;
      ctx.stroke();
      for (let d = 0; d < 8; d++) {
        const a = (d / 8) * Math.PI * 2;
        ctx.fillStyle = active ? rgbaStr(amber, 0.8) : (k.pal.isLight ? 'rgba(84,78,68,0.45)' : 'rgba(220,214,200,0.28)');
        ctx.beginPath();
        ctx.arc(k.px + Math.cos(a) * (r - 2.2), k.py + Math.sin(a) * (r - 2.2), 0.9, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.font = techFont;
    ctx.fillStyle = textCol;
    ctx.fillText(k.isSpace ? 'MON · SPACE' : k.label, k.px, k.py + 0.6);
  } else {
    /* 6.3 Nagra × 翻牌墙（经典）：45° CNC 倒角八角铝牌 + 顶置琥珀指示灯 */
    hmPathChamferRect(ctx, bx, by, bw, bh, k.isSpace ? 5 : 4);
    ctx.fillStyle = makeGrad();
    ctx.fill();
    ctx.strokeStyle = active ? rgbaStr(amber, 0.88) : metalCol;
    ctx.lineWidth = active ? 1.2 : 0.9;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(k.px, by + 3.2, active ? 1.7 : 1.1, 0, Math.PI * 2);
    ctx.fillStyle = active ? '#ff882b' : (k.pal.isLight ? 'rgba(92,86,74,0.38)' : 'rgba(228,222,208,0.24)');
    ctx.fill();
    if (k.isSpace) {
      ctx.fillStyle = k.pal.isLight ? 'rgba(90,85,75,0.55)' : 'rgba(218,212,198,0.38)';
      ctx.beginPath();
      ctx.arc(bx + 12, k.py, 2, 0, Math.PI * 2);
      ctx.arc(bx + bw - 12, k.py, 2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.font = techFont;
    ctx.fillStyle = textCol;
    ctx.fillText(k.isSpace ? 'SPACE · TAPE' : k.label, k.px, k.py + 1.0);
  }

  if (k.isHome) {
    ctx.fillStyle = active ? rgbCss(amber) : (k.pal.isLight ? 'rgba(60,56,50,0.48)' : 'rgba(232,226,212,0.44)');
    ctx.fillRect(Math.round(k.px - 4), by + bh - 2.6, 8, 1.1);
  }
}

/* ============================================================
 * SKIN 7 · SWISS（15 瑞士构成主义动态海报 × 7 款装置，0px 尖角 + 动态词色）
 * ============================================================ */
function hmDrawKeySwiss(ctx, k) {
  const bw = Math.round(k.bw);
  const bh = Math.round(k.bh);
  const bx = Math.round(k.px - bw * 0.5);
  const by = Math.round(k.py - bh * 0.5);
  const accent = k.pal.accent;
  const accentCss = rgbCss(accent);
  const active = k.isHot || k.isSel;
  const borderCol = k.pal.isLight ? '#111111' : '#f2efe8';
  const baseInk = k.pal.isLight ? '#111111' : '#f4f1ea';
  const contrastOnAccent = hmRgbLuma(accent) > 152 ? '#111111' : '#ffffff';
  const helv = '800 ' + (k.isSpace ? Math.round(k.fs * 0.72) : Math.round(k.fs * 1.02)) + 'px "Helvetica Neue", Helvetica, Arial, sans-serif';
  let textCol = baseInk;

  if (k.isSel || k.isHov) {
    ctx.fillStyle = borderCol;
    ctx.fillRect(bx + 3, by + 3, bw, bh);
  }

  if (k.style === 'topo') {
    /* 7.1 Swiss × 等高线：构成主义几何圆靶海报格 */
    ctx.fillStyle = rgbaStr(k.pal.bgRgb, 0.88);
    ctx.fillRect(bx, by, bw, bh);
    if (!k.isSpace) {
      ctx.beginPath();
      ctx.arc(k.px, k.py, Math.min(bw, bh) * 0.42, 0, Math.PI * 2);
      if (active) {
        ctx.fillStyle = accentCss;
        ctx.fill();
        textCol = contrastOnAccent;
      } else {
        ctx.strokeStyle = accentCss;
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
    } else if (active) {
      ctx.fillStyle = accentCss;
      ctx.fillRect(bx, by, bw, bh);
      textCol = contrastOnAccent;
    }
    ctx.strokeStyle = borderCol;
    ctx.lineWidth = k.isSel ? 1.8 : 1.1;
    ctx.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);
  } else if (k.style === 'halftone') {
    /* 7.2 Swiss × 网点纸：瑞士波普 2×2 不对称角点阵印章 */
    ctx.fillStyle = active ? accentCss : rgbaStr(k.pal.bgRgb, 0.88);
    ctx.fillRect(bx, by, bw, bh);
    textCol = active ? contrastOnAccent : baseInk;
    ctx.strokeStyle = borderCol;
    ctx.lineWidth = k.isSel ? 1.8 : 1.1;
    ctx.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);
    const dotCol = active ? contrastOnAccent : accentCss;
    ctx.fillStyle = dotCol;
    ctx.fillRect(bx + bw - 6, by + 2.5, 2, 2);
    ctx.fillRect(bx + bw - 3, by + 2.5, 2, 2);
    ctx.fillRect(bx + bw - 3, by + 5.5, 2, 2);
  } else if (k.style === 'louver') {
    /* 7.4 Swiss × 光栅：苏黎世不对称构成主义竖条纹格 */
    ctx.fillStyle = active ? accentCss : rgbaStr(k.pal.bgRgb, 0.88);
    ctx.fillRect(bx, by, bw, bh);
    textCol = active ? contrastOnAccent : baseInk;
    ctx.fillStyle = active ? borderCol : accentCss;
    ctx.fillRect(bx + 1, by + 1, 2.5, bh - 2);
    ctx.fillRect(bx + 5, by + 1, 1.2, bh - 2);
    ctx.strokeStyle = borderCol;
    ctx.lineWidth = k.isSel ? 1.8 : 1.1;
    ctx.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);
  } else if (k.style === 'sand') {
    /* 7.5 Swiss × 沙盘：利西茨基对角三角形几何切割块 */
    ctx.fillStyle = rgbaStr(k.pal.bgRgb, 0.88);
    ctx.fillRect(bx, by, bw, bh);
    ctx.beginPath();
    if (active) {
      ctx.moveTo(bx, by); ctx.lineTo(bx + bw, by); ctx.lineTo(bx + bw, by + bh); ctx.lineTo(bx, by + bh);
      ctx.closePath();
      ctx.fillStyle = accentCss;
      ctx.fill();
      /* 右下黑角构成切角 */
      ctx.beginPath();
      ctx.moveTo(bx + bw, by + bh - 8);
      ctx.lineTo(bx + bw, by + bh);
      ctx.lineTo(bx + bw - 8, by + bh);
      ctx.closePath();
      ctx.fillStyle = borderCol;
      ctx.fill();
      textCol = contrastOnAccent;
    } else {
      ctx.moveTo(bx + bw, by + bh - 9);
      ctx.lineTo(bx + bw, by + bh);
      ctx.lineTo(bx + bw - 9, by + bh);
      ctx.closePath();
      ctx.fillStyle = accentCss;
      ctx.fill();
    }
    ctx.strokeStyle = borderCol;
    ctx.lineWidth = k.isSel ? 1.8 : 1.1;
    ctx.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);
  } else if (k.style === 'weave') {
    /* 7.6 Swiss × 织毯：包豪斯十字延长网格 + 棋盘角块 */
    ctx.fillStyle = active ? accentCss : rgbaStr(k.pal.bgRgb, 0.88);
    ctx.fillRect(bx, by, bw, bh);
    textCol = active ? contrastOnAccent : baseInk;
    ctx.strokeStyle = borderCol;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(bx - 3, by + 0.5); ctx.lineTo(bx + bw + 3, by + 0.5);
    ctx.moveTo(bx - 3, by + bh - 0.5); ctx.lineTo(bx + bw + 3, by + bh - 0.5);
    ctx.moveTo(bx + 0.5, by - 3); ctx.lineTo(bx + 0.5, by + bh + 3);
    ctx.moveTo(bx + bw - 0.5, by - 3); ctx.lineTo(bx + bw - 0.5, by + bh + 3);
    ctx.stroke();
    ctx.fillStyle = active ? borderCol : accentCss;
    ctx.fillRect(bx + 1, by + 1, 4, 4);
    ctx.fillRect(bx + bw - 5, by + bh - 5, 4, 4);
  } else if (k.style === 'grille') {
    /* 7.7 Swiss × 铝板：构成主义穿孔圆洞海报块 */
    ctx.fillStyle = borderCol;
    ctx.fillRect(bx, by, bw, bh);
    if (!k.isSpace) {
      ctx.beginPath();
      ctx.arc(k.px, k.py, Math.min(bw, bh) * 0.44, 0, Math.PI * 2);
      ctx.fillStyle = active ? accentCss : rgbCss(k.pal.bgRgb);
      ctx.fill();
      textCol = active ? contrastOnAccent : baseInk;
    } else {
      ctx.fillStyle = active ? accentCss : rgbCss(k.pal.bgRgb);
      ctx.fillRect(bx + 3, by + 3, bw - 6, bh - 6);
      textCol = active ? contrastOnAccent : baseInk;
    }
  } else {
    /* 7.3 Swiss × 翻牌墙（经典）：左侧主色边条 / 热态整块翻转 */
    if (active) {
      ctx.fillStyle = accentCss;
      ctx.fillRect(bx, by, bw, bh);
      textCol = contrastOnAccent;
    } else {
      ctx.fillStyle = rgbaStr(k.pal.bgRgb, 0.86);
      ctx.fillRect(bx, by, bw, bh);
      ctx.fillStyle = rgbaStr(accent, k.isHov ? 0.95 : 0.78);
      ctx.fillRect(bx, by, k.isSpace ? 7 : 3, bh);
    }
    ctx.strokeStyle = borderCol;
    ctx.lineWidth = k.isSel ? 1.8 : 1.1;
    ctx.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);
  }

  ctx.font = helv;
  ctx.fillStyle = textCol;
  ctx.fillText(k.isSpace ? 'SPACE' : k.label, Math.round(k.px + (k.style === 'louver' && !k.isSpace ? 2 : 0)), Math.round(k.py + 0.8));

  if (k.isSel && !k.isSpace) {
    /* 将构成主义序号标放到左上外缘微标签位，避免与 weave/louver/grille 内部几何元素重叠 */
    ctx.save();
    const tagW = 13;
    const tagH = 8.5;
    const tagX = bx;
    const tagY = by - tagH - 1;
    ctx.fillStyle = borderCol;
    ctx.fillRect(tagX, tagY, tagW, tagH);
    ctx.font = '700 6.5px "SF Mono", ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = rgbCss(k.pal.bgRgb);
    ctx.fillText(String(k.index + 1).padStart(2, '0'), tagX + tagW * 0.5, tagY + tagH * 0.5 + 0.3);
    ctx.restore();
  }
  if (k.isHome) {
    ctx.fillStyle = textCol;
    ctx.fillRect(Math.round(k.px - 4.5), by + bh - 3.3, 9, 1.6);
  }
}

HeatmapView.prototype.renderOverlay = function (ctx, w, h, style, pal, peaks) {
  const isStats = this.tab === 'stats';
  const skin = pal.skin || 'solari';
  const isSafelight = typeof isLeicaSafelight === 'function' && isLeicaSafelight();

  /* 合理比例的键位徽章尺寸：清晰易读且四周留出 >60% 空间让热力材质呼吸 */
  const keyS = isStats
    ? Math.round(Math.max(28, Math.min(36, Math.min(w * 0.034, h * 0.098))))
    : Math.round(Math.max(22, Math.min(28, Math.min(w * 0.031, h * 0.112))));
  const fs = Math.round(keyS * 0.50);
  const spaceW = Math.round(Math.max(keyS * 4.2, Math.min(w * 0.34, keyS * 6.2)));
  const spaceH = Math.round(keyS * 0.84);

  const drawers = {
    solari: hmDrawKeySolari,
    playdate: hmDrawKeyPlaydate,
    kyoto: hmDrawKeyKyoto,
    nomos: hmDrawKeyNomos,
    leica: hmDrawKeyLeica,
    nagra: hmDrawKeyNagra,
    swiss: hmDrawKeySwiss,
  };
  const drawFn = drawers[skin] || hmDrawKeySolari;

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (let i = 0; i < HM_KEYS.length; i++) {
    const km = HM_KEYS[i];
    const isSpace = km.k === 'space';
    const isSel = isStats && this.selectedKey === km.k;
    const isHov = isStats && this.hoverKey === km.k;
    const boost = this.boosts[km.k] || 0;
    const fieldVal = this.sampleField(km.x, km.y, peaks, false);
    const isHot = fieldVal > 0.28 || boost > 0.10;

    drawFn(ctx, {
      index: i,
      k: km.k,
      label: km.label,
      px: km.x * w,
      py: km.y * h,
      bw: isSpace ? spaceW : keyS,
      bh: isSpace ? spaceH : keyS,
      fs: fs,
      isSpace: isSpace,
      isHome: km.k === 'f' || km.k === 'j',
      isSel: isSel,
      isHov: isHov,
      isHot: isHot,
      fieldVal: fieldVal,
      boost: boost,
      isStats: isStats,
      isSafelight: isSafelight,
      style: style,
      pal: pal,
    });
  }
  ctx.restore();
};

HeatmapView.prototype.draw = function (peaks) {
  if (!this.w || !this.h) return;
  const ctx = this.ctx;
  const w = this.w, h = this.h;
  const style = state.settings.heatmapStyle;
  const alt = !!state.settings.heatmapAlt;
  const pal = getHeatPalette(style, alt);

  if (style === 'topo') this.renderTopo(ctx, w, h, peaks, pal);
  else if (style === 'halftone') this.renderHalftone(ctx, w, h, peaks, pal);
  else if (style === 'louver') this.renderLouver(ctx, w, h, peaks, pal);
  else if (style === 'sand') this.renderSand(ctx, w, h, peaks, pal);
  else if (style === 'weave') this.renderWeave(ctx, w, h, peaks, pal);
  else if (style === 'grille') this.renderGrille(ctx, w, h, peaks, pal);
  else this.renderFlipdot(ctx, w, h, peaks, pal);

  this.renderOverlay(ctx, w, h, style, pal, peaks);
};

HeatmapView.prototype._tick = function (now) {
  this.rafId = 0;
  if (!this.active || !state.settings.heatmapOn) {
    this.stop();
    return;
  }
  if (!this.resize()) {
    this.stop();
    return;
  }
  const dt = Math.min(0.05, Math.max(0.001, (now - this.lastT) / 1000));
  this.lastT = now;

  const peaks = this.buildPeaks();
  const moving = this.stepPhysics(dt, peaks);
  this.draw(peaks);
  this.dirty = false;

  if (moving || this.dirty) {
    this.canvas.dataset.animating = '1';
    this.rafId = requestAnimationFrame(this._tick);
  } else {
    this.canvas.dataset.animating = '0';
  }
};

/* ---------- 全局多画布调度、换肤校准与回放 ---------- */
const hmViews = { practice: null, stats: null };
let hmReplayTimers = [];
let hmReplaying = false;
let hmResizeObserver = null;

function heatmapMount(tab, canvas) {
  if (!canvas) return null;
  if (hmViews[tab] && hmViews[tab].canvas === canvas) return hmViews[tab];
  if (hmViews[tab]) hmViews[tab].stop();
  const view = new HeatmapView(tab, canvas);
  hmViews[tab] = view;
  if (typeof ResizeObserver !== 'undefined') {
    if (!hmResizeObserver) {
      hmResizeObserver = new ResizeObserver(() => {
        Object.keys(hmViews).forEach((k) => {
          const v = hmViews[k];
          if (v && v.active && v.resize()) v.wake();
        });
      });
    }
    hmResizeObserver.observe(canvas);
  }
  return view;
}

function heatmapSync() {
  const on = !!state.settings.heatmapOn;
  const activeTab = ui.tab;
  const practiceVisible = on && activeTab === 'practice' && (!session || session.state !== 'done');
  const statsVisible = on && activeTab === 'stats';

  if (hmViews.practice) {
    hmViews.practice.active = practiceVisible;
    if (practiceVisible) {
      hmViews.practice.resize();
      hmViews.practice.wake();
    } else {
      hmViews.practice.stop();
    }
  }
  if (hmViews.stats) {
    hmViews.stats.active = statsVisible;
    if (statsVisible) {
      hmViews.stats.selectedKey = statsKey;
      hmViews.stats.hoverKey = statsHoverKey;
      hmViews.stats.resize();
      hmViews.stats.wake();
    } else {
      hmViews.stats.stop();
    }
  }
  if (!on || activeTab !== 'stats') heatmapStopReplay(true);
}

function heatmapOnSkinChange() {
  Object.keys(hmViews).forEach((k) => {
    const v = hmViews[k];
    if (v && v.active && state.settings.heatmapOn) v.wake();
  });
}

function heatmapPulse(key, hit) {
  if (!state.settings.heatmapOn) return;
  if (ui.tab === 'practice' && hmViews.practice && hmViews.practice.active) {
    hmViews.practice.pulse(key, hit, true);
  }
}

function heatmapIsReplaying() {
  return hmReplaying;
}

function heatmapStopReplay(silent) {
  hmReplayTimers.forEach((id) => clearTimeout(id));
  hmReplayTimers = [];
  if (!hmReplaying) return;
  hmReplaying = false;
  const btn = $('#btnReplayWave');
  if (btn) btn.textContent = '▶ 回放本轮热浪';
  if (!silent) updateStatsRead();
}

function heatmapStartReplay() {
  if (hmReplaying) {
    heatmapStopReplay(false);
    return;
  }
  const log = getReplayLog();
  if (!log || !log.length) {
    toast('先在「英文跟打」敲一轮，再回来回放本轮热浪');
    return;
  }
  if (!state.settings.heatmapOn) {
    toast('请先开启键盘热力图');
    return;
  }
  const view = hmViews.stats;
  if (!view || !view.active) return;

  hmReplaying = true;
  const btn = $('#btnReplayWave');
  if (btn) btn.textContent = '■ 停止回放';

  let acc = 40;
  for (let i = 0; i < log.length; i++) {
    const item = log[i];
    if (i > 0) {
      const rawDt = item.t - log[i - 1].t;
      const stepDt = Math.max(55, Math.min(240, rawDt || 110));
      acc += stepDt;
    }
    const idx = i;
    const tid = setTimeout(() => {
      if (!hmReplaying) return;
      view.pulse(item.k, item.hit, true);
      setText('#kbRead', '正在回放本轮热浪 ' + (idx + 1) + ' / ' + log.length + ' · ' + (item.k === 'space' ? '空格' : item.k));
    }, acc);
    hmReplayTimers.push(tid);
  }
  const endTid = setTimeout(() => {
    hmReplaying = false;
    hmReplayTimers = [];
    const b = $('#btnReplayWave');
    if (b) b.textContent = '▶ 回放本轮热浪';
    updateStatsRead();
  }, acc + 650);
  hmReplayTimers.push(endTid);
}

window.addEventListener('resize', () => {
  Object.keys(hmViews).forEach((k) => {
    const v = hmViews[k];
    if (v && v.active && v.resize()) v.wake();
  });
});

/* ---------- 对同域暴露公共接口（供后续 T4 / T6 模块无缝对接） ---------- */
const Heatmap = {
  pulse: function (k, hit) {
    if (!state.settings.heatmapOn) return false;
    const raw = k == null ? '' : String(k).toLowerCase();
    const key = raw === 'space' || raw === ' ' ? 'space' : (/^[a-z]$/.test(raw) ? raw : '');
    if (!key) return false;
    const targetView = (typeof ui !== 'undefined' && ui.tab === 'stats' && hmViews.stats && hmViews.stats.active)
      ? hmViews.stats
      : (hmViews.practice && hmViews.practice.active ? hmViews.practice : null);
    if (!targetView) return false;
    targetView.pulse(key, hit !== false, true);
    return true;
  },
  getCanvas: function () {
    if (!state.settings.heatmapOn) return null;
    if (typeof ui !== 'undefined' && ui.tab === 'stats' && hmViews.stats && hmViews.stats.active) {
      return hmViews.stats.canvas || null;
    }
    if (hmViews.practice && hmViews.practice.active) {
      return hmViews.practice.canvas || null;
    }
    return null;
  },
  getMeta: function () {
    const skinId = typeof getSkin === 'function' ? getSkin() : (state.settings.skin || 'solari');
    const skinMeta = typeof getSkinMeta === 'function' ? getSkinMeta(skinId) : null;
    const styleId = state.settings.heatmapStyle || 'flipdot';
    const styleMeta = HEATMAP_CATALOG.find((x) => x.id === styleId) || HEATMAP_CATALOG[2];
    const metricId = state.settings.heatmapMetric || 'freq';
    const metricMeta = HEATMAP_METRIC_META.find((x) => x.id === metricId) || HEATMAP_METRIC_META[0];
    const keysCopy = {};
    Object.keys(state.keys || {}).forEach((k) => {
      const r = state.keys[k];
      keysCopy[k] = Object.assign({}, r, r.conf ? { conf: Object.assign({}, r.conf) } : {});
    });
    return {
      skin: skinId,
      skinName: skinMeta ? skinMeta.name : skinId,
      skinCode: skinMeta ? skinMeta.code : '',
      leicaSafelight: skinId === 'leica' && !!state.settings.leicaSafelight,
      style: styleId,
      styleName: styleMeta ? styleMeta.name : styleId,
      alt: !!state.settings.heatmapAlt,
      metric: metricId,
      metricName: metricMeta ? metricMeta.name : metricId,
      on: !!state.settings.heatmapOn,
      sound: !!state.settings.heatmapSound,
      tab: typeof ui !== 'undefined' ? ui.tab : 'practice',
      totals: keyTotals(),
      keys: keysCopy,
    };
  },
};
window.Heatmap = Heatmap;
