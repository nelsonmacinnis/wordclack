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

/* ---------- 清晰高对比键位字母标记（自适应大字号 + 动态底晕保护） ---------- */
HeatmapView.prototype.renderOverlay = function (ctx, w, h, style, pal, peaks) {
  const isStats = this.tab === 'stats';
  const baseAlpha = isStats ? (pal.oneBit ? 0.98 : 0.86) : (pal.oneBit ? 0.96 : 0.82);
  const keyFontSize = isStats
    ? Math.round(Math.max(19, Math.min(25, Math.min(w * 0.026, h * 0.072))))
    : Math.round(Math.max(16, Math.min(21, Math.min(w * 0.027, h * 0.092))));
  const spaceFontSize = Math.max(12, Math.round(keyFontSize * 0.72));
  const keyFont = '700 ' + keyFontSize + 'px "SF Mono", ui-monospace, Menlo, monospace';
  const spaceFont = '700 ' + spaceFontSize + 'px "SF Mono", ui-monospace, Menlo, monospace';
  const coldHalo = Math.max(3.6, Math.round(keyFontSize * 0.24 * 10) / 10);
  const hotHalo = Math.max(5.4, Math.round(keyFontSize * 0.36 * 10) / 10);
  const isSafelight = typeof isLeicaSafelight === 'function' && isLeicaSafelight();
  const hotLabelRgb = pal.oneBit
    ? pal.label
    : isSafelight
      ? [255, 168, 150]
      : (pal.isLight ? [12, 14, 18] : [255, 255, 255]);

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;

  for (let i = 0; i < HM_KEYS.length; i++) {
    const km = HM_KEYS[i];
    const px = km.x * w;
    const py = km.y * h;
    const isSel = isStats && this.selectedKey === km.k;
    const isHov = isStats && this.hoverKey === km.k;
    const boost = this.boosts[km.k] || 0;
    const fieldVal = this.sampleField(km.x, km.y, peaks, false);
    const isHot = fieldVal > 0.28 || boost > 0.12 || isSel || isHov;

    if (isSel || isHov) {
      const bw = km.k === 'space' ? w * 0.44 : Math.max(30, w * 0.060);
      const bh = km.k === 'space' ? Math.max(22, h * 0.15) : Math.max(28, h * 0.19);
      ctx.strokeStyle = isSel ? pal.focus : rgbaStr(pal.label, 0.78);
      ctx.lineWidth = isSel ? 1.8 : 1.1;
      ctx.strokeRect(px - bw * 0.5, py - bh * 0.5, bw, bh);
    }

    ctx.font = km.k === 'space' ? spaceFont : keyFont;
    const alpha = clamp01(baseAlpha + Math.min(0.18, fieldVal * 0.24) + boost * 0.25 + (isSel || isHov ? 0.20 : 0));

    // 热区自动加宽背景色保护晕边并提亮前景字色，避免高密度圆片/光栅纹理吃掉字母轮廓
    ctx.lineWidth = isHot ? hotHalo : coldHalo;
    ctx.strokeStyle = rgbaStr(pal.bgRgb, pal.oneBit ? 1 : (isHot ? 0.96 : 0.88));
    ctx.strokeText(km.label, px, py);
    if (pal.oneBit) {
      ctx.fillStyle = rgbCss(pal.label);
    } else if (isHot) {
      ctx.fillStyle = rgbaStr(hotLabelRgb, Math.max(0.96, alpha));
    } else {
      ctx.fillStyle = rgbaStr(pal.label, alpha);
    }
    ctx.fillText(km.label, px, py);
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
