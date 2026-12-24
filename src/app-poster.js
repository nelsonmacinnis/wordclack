/* ============================================================
 * wordclack · 每日学习日历、成长曲线与高定艺术海报 PNG 导出
 * 独立自包含模块（零外部库），仅暴露两个对外接口：
 *   1) renderDailyCharts(containerEl)
 *   2) exportArtPosterPNG(opts)
 * 所有配色动态读取根元素 CSS 变量（--bg / --panel / --text / --muted / --brand / --line），
 * 自动适配深浅色与未来多套皮肤切换。
 * ============================================================ */

const _WCPosterModule = (function () {
  'use strict';

  /* ---------- 内部状态 ---------- */
  const uiState = {
    calRange: '16w',      // '16w' | '1y'
    trendRange: 14,       // 14 | 30
    trendMetric: 'words', // 'words' | 'quality'
    pinnedDate: '',       // 日历点击锁定的日期
    hoverDate: '',        // 日历悬停日期
    trendHoverIdx: -1,    // 趋势图悬停索引
    lastContainer: null,  // 最近渲染的容器，用于主题/皮肤切换自动刷新
    lastOpts: null,
  };

  const posterState = {
    orientation: 'portrait', // 'portrait' (1080x1440) | 'landscape' (1200x900)
    source: 'auto',          // 'auto' (优先实况画布) | 'fallback' (极简键位等高线)
    opts: null,
    canvas: null,
    filename: '',
    overlay: null,
  };

  const WEEKDAY_CN = ['日', '一', '二', '三', '四', '五', '六'];
  const WEEKDAY_EN = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
  const MONTH_SHORT = ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'];

  const DEVICE_NAMES = {
    topo: '等高线',
    halftone: '网点纸',
    flipdot: '翻牌墙',
    louver: '光栅',
    sand: '沙盘',
    weave: '织毯',
    grille: '铝板',
  };

  const FALLBACK_KEY_ROWS = [
    ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
    ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'],
    ['z', 'x', 'c', 'v', 'b', 'n', 'm'],
  ];

  /* 英文常用字母权重（仅在 state.keys 完全为空时用于绘制静态校准点阵，避免空白画框） */
  const CALIBRATION_WEIGHTS = {
    e: 1.0, t: 0.88, a: 0.82, o: 0.78, i: 0.74, n: 0.72, s: 0.68, r: 0.66, h: 0.56,
    l: 0.48, d: 0.44, c: 0.40, u: 0.38, m: 0.35, f: 0.30, p: 0.30, g: 0.28, w: 0.26,
    y: 0.25, b: 0.22, v: 0.18, k: 0.16, x: 0.08, j: 0.07, q: 0.06, z: 0.06, space: 0.52,
  };

  /* ---------- 基础工具（零外部污染） ---------- */
  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }
  function p2(n) {
    return String(Math.floor(Math.abs(n))).padStart(2, '0');
  }
  function escHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }
  function localTodayDate() {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  }
  function formatDateKey(d) {
    return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
  }
  function parseDateKey(str) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(str || ''));
    if (!m) return null;
    const y = Number(m[1]), mo = Number(m[2]), da = Number(m[3]);
    const d = new Date(y, mo - 1, da);
    if (d.getFullYear() !== y || d.getMonth() !== mo - 1 || d.getDate() !== da) return null;
    return d;
  }
  function addDays(d, delta) {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() + delta);
  }
  function diffDays(a, b) {
    const utcA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
    const utcB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
    return Math.round((utcB - utcA) / 86400000);
  }
  function dayOfYear(d) {
    const start = new Date(d.getFullYear(), 0, 1);
    return diffDays(start, d) + 1;
  }
  function formatDuration(ms) {
    if (!ms || !isFinite(ms) || ms < 1000) return '—';
    const totalSec = Math.round(ms / 1000);
    const hrs = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    if (hrs > 0) return hrs + '小时' + p2(mins) + '分';
    if (mins > 0) return mins + '分' + p2(secs) + '秒';
    return secs + '秒';
  }
  function formatDurationCompact(ms) {
    if (!ms || !isFinite(ms) || ms < 1000) return '0:00';
    const totalSec = Math.round(ms / 1000);
    const hrs = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    if (hrs > 0) return hrs + ':' + p2(mins) + ':' + p2(secs);
    return mins + ':' + p2(secs);
  }
  function notify(msg) {
    if (typeof toast === 'function') toast(msg);
  }

  /* ---------- 颜色解析与动态皮肤适配 ---------- */
  let _colorProbeCtx = null;
  function parseColorToRgb(raw, fallbackRgb) {
    const str = String(raw || '').trim();
    if (!str) return fallbackRgb.slice();

    // Fast path: #rgb / #rrggbb / #rrggbbaa
    const hm = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(str);
    if (hm) {
      const hex = hm[1];
      if (hex.length === 3) {
        return [
          parseInt(hex[0] + hex[0], 16),
          parseInt(hex[1] + hex[1], 16),
          parseInt(hex[2] + hex[2], 16),
        ];
      }
      return [
        parseInt(hex.slice(0, 2), 16),
        parseInt(hex.slice(2, 4), 16),
        parseInt(hex.slice(4, 6), 16),
      ];
    }

    // Fast path: rgb(r, g, b) / rgba(r, g, b, a) / rgb(r g b / a)
    const rm = /^rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)/i.exec(str);
    if (rm) {
      return [
        clamp(Math.round(Number(rm[1])), 0, 255),
        clamp(Math.round(Number(rm[2])), 0, 255),
        clamp(Math.round(Number(rm[3])), 0, 255),
      ];
    }

    // Universal fallback: Canvas 2D resolves hsl/oklch/lab/color-mix/named colors natively
    try {
      if (!_colorProbeCtx) {
        const c = document.createElement('canvas');
        c.width = 1;
        c.height = 1;
        _colorProbeCtx = c.getContext('2d', { willReadFrequently: true });
      }
      if (_colorProbeCtx) {
        _colorProbeCtx.clearRect(0, 0, 1, 1);
        _colorProbeCtx.fillStyle = '#000000';
        _colorProbeCtx.fillStyle = str;
        _colorProbeCtx.fillRect(0, 0, 1, 1);
        const px = _colorProbeCtx.getImageData(0, 0, 1, 1).data;
        if (px[3] > 0) return [px[0], px[1], px[2]];
      }
    } catch (e) { /* 忽略 */ }
    return fallbackRgb.slice();
  }

  function mixRgb(a, b, t) {
    const p = clamp(t, 0, 1);
    return [
      Math.round(a[0] + (b[0] - a[0]) * p),
      Math.round(a[1] + (b[1] - a[1]) * p),
      Math.round(a[2] + (b[2] - a[2]) * p),
    ];
  }
  function rgbCss(rgb, alpha) {
    if (alpha == null || alpha >= 0.999) {
      return 'rgb(' + rgb[0] + ', ' + rgb[1] + ', ' + rgb[2] + ')';
    }
    return 'rgba(' + rgb[0] + ', ' + rgb[1] + ', ' + rgb[2] + ', ' + clamp(alpha, 0, 1).toFixed(3) + ')';
  }
  function relLuminance(rgb) {
    const ch = rgb.map(function (v) {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
  }
  function contrastRatio(a, b) {
    const la = relLuminance(a);
    const lb = relLuminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  }

  function readThemeTokens() {
    const root = document.documentElement;
    const cs = window.getComputedStyle(root);
    const getVar = function (name) {
      return (cs.getPropertyValue(name) || '').trim();
    };
    const isAttrDark = root.getAttribute('data-theme') === 'dark';

    const bgRgb = parseColorToRgb(getVar('--bg'), isAttrDark ? [14, 17, 22] : [245, 246, 248]);
    const panelRgb = parseColorToRgb(getVar('--panel'), isAttrDark ? [22, 27, 34] : [255, 255, 255]);
    const isDark = relLuminance(panelRgb) < 0.32;

    let textRgb = parseColorToRgb(getVar('--text'), isDark ? [230, 233, 238] : [27, 31, 36]);
    let mutedRgb = parseColorToRgb(getVar('--muted'), isDark ? [152, 162, 179] : [107, 114, 128]);
    let brandRgb = parseColorToRgb(getVar('--brand'), isDark ? [107, 140, 255] : [59, 108, 246]);
    const lineRgb = parseColorToRgb(getVar('--line'), isDark ? [38, 45, 55] : [229, 231, 235]);
    // 直接从 --panel 与 --bg 混色生成展板衬底，避免未来 7 套皮肤未覆盖 --panel-2 时色温冲突
    const panel2Rgb = mixRgb(panelRgb, bgRgb, 0.48);
    const monoFont = getVar('--mono') || '"SF Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

    // 高对比度兜底保障（适配任意未来极端皮肤）
    if (contrastRatio(textRgb, panelRgb) < 4.5) {
      textRgb = isDark ? [238, 241, 246] : [20, 23, 28];
    }
    if (contrastRatio(mutedRgb, panelRgb) < 2.8) {
      mutedRgb = mixRgb(textRgb, panelRgb, 0.36);
    }
    // 保证品牌色与面板底色之间具有足够视觉分离度
    let heatBrandRgb = brandRgb.slice();
    if (contrastRatio(heatBrandRgb, panelRgb) < 2.1) {
      heatBrandRgb = mixRgb(heatBrandRgb, isDark ? [245, 247, 252] : [24, 28, 36], 0.38);
    }

    // 遵循当前皮肤主色单色阶深浅（0..4 共 5 阶）
    const emptyCellRgb = isDark
      ? mixRgb(panelRgb, lineRgb, 0.62)
      : mixRgb(panelRgb, lineRgb, 0.48);
    const scale = [
      rgbCss(emptyCellRgb),
      rgbCss(mixRgb(panelRgb, heatBrandRgb, isDark ? 0.28 : 0.22)),
      rgbCss(mixRgb(panelRgb, heatBrandRgb, isDark ? 0.50 : 0.46)),
      rgbCss(mixRgb(panelRgb, heatBrandRgb, isDark ? 0.74 : 0.72)),
      rgbCss(mixRgb(panelRgb, heatBrandRgb, isDark ? 0.96 : 0.95)),
    ];

    // 次级曲线（估算速度）用与主色区分清晰且对比足够的墨色/中性色
    const secondaryRgb = mixRgb(textRgb, mutedRgb, 0.28);
    // 按钮文字颜色自适应（适配亮黄/浅青等高亮度皮肤主色）
    const onBrand = contrastRatio(brandRgb, [255, 255, 255]) >= contrastRatio(brandRgb, [17, 20, 24])
      ? '#ffffff'
      : '#111418';

    return {
      isDark: isDark,
      bgRgb: bgRgb,
      panelRgb: panelRgb,
      panel2Rgb: panel2Rgb,
      textRgb: textRgb,
      mutedRgb: mutedRgb,
      brandRgb: heatBrandRgb,
      rawBrandRgb: brandRgb,
      lineRgb: lineRgb,
      secondaryRgb: secondaryRgb,
      bg: rgbCss(bgRgb),
      panel: rgbCss(panelRgb),
      panel2: rgbCss(panel2Rgb),
      text: rgbCss(textRgb),
      muted: rgbCss(mutedRgb),
      brand: rgbCss(heatBrandRgb),
      onBrand: onBrand,
      line: rgbCss(lineRgb),
      secondary: rgbCss(secondaryRgb),
      mono: monoFont,
      scale: scale,
      scaleRgb: [
        emptyCellRgb,
        mixRgb(panelRgb, heatBrandRgb, isDark ? 0.28 : 0.22),
        mixRgb(panelRgb, heatBrandRgb, isDark ? 0.50 : 0.46),
        mixRgb(panelRgb, heatBrandRgb, isDark ? 0.74 : 0.72),
        mixRgb(panelRgb, heatBrandRgb, isDark ? 0.96 : 0.95),
      ],
    };
  }

  /* ---------- 样式自注入（严禁改动 style.css） ---------- */
  function ensureStyles() {
    if (document.getElementById('wc-poster-styles')) return;
    const style = document.createElement('style');
    style.id = 'wc-poster-styles';
    style.textContent = [
      '.wc-charts-root { display: grid; gap: 16px; margin-top: 18px; }',
      '.wc-charts-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }',
      '.wc-charts-head-left { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; }',
      '.wc-charts-title { font-size: 16px; font-weight: 700; letter-spacing: .01em; color: var(--text); margin: 0; }',
      '.wc-charts-sub { font-size: 12px; color: var(--muted); font-variant-numeric: tabular-nums; }',
      '.wc-poster-trigger { display: inline-flex; align-items: center; gap: 6px; padding: 6px 12px; border-radius: 9px; border: 1px solid var(--brand); background: var(--brand); color: var(--wc-on-brand, #fff); font-size: 13px; font-weight: 600; cursor: pointer; transition: filter .15s, transform .12s; }',
      '.wc-poster-trigger:hover { filter: brightness(1.06); transform: translateY(-1px); }',
      '.wc-card { background: var(--panel); border: 1px solid var(--line); border-radius: 16px; padding: 16px 18px; box-shadow: var(--shadow, 0 1px 2px rgba(0,0,0,.04)); }',
      '.wc-card-top { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-bottom: 12px; }',
      '.wc-card-title-group { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }',
      '.wc-card-title { font-size: 14px; font-weight: 650; color: var(--text); margin: 0; letter-spacing: .02em; }',
      '.wc-kpis { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; font-size: 12px; color: var(--muted); }',
      '.wc-kpi-item { display: inline-flex; align-items: baseline; gap: 4px; font-variant-numeric: tabular-nums; }',
      '.wc-kpi-item b { font-size: 14px; font-weight: 700; color: var(--text); font-family: var(--mono, ui-monospace, monospace); }',
      '.wc-kpi-item b.accent { color: var(--brand); }',
      '.wc-controls { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }',
      '.wc-seg { display: inline-flex; padding: 2px; border-radius: 9px; border: 1px solid var(--line); background: var(--bg); gap: 2px; }',
      '.wc-seg button { border: 0; background: transparent; color: var(--muted); padding: 4px 10px; border-radius: 7px; font-size: 12px; font-weight: 600; cursor: pointer; transition: background .15s, color .15s; white-space: nowrap; }',
      '.wc-seg button:hover { color: var(--text); }',
      '.wc-seg button.on { background: var(--panel); color: var(--text); box-shadow: 0 1px 2px rgba(0,0,0,.08); }',
      '.wc-cal-scroll { overflow-x: auto; padding-bottom: 4px; }',
      '.wc-cal-svg { display: block; width: 100%; height: auto; user-select: none; }',
      '.wc-cal-svg.year-mode { min-width: 680px; }',
      '.wc-cal-cell { cursor: pointer; transition: stroke .1s; }',
      '.wc-cal-cell:hover { stroke: var(--text); stroke-width: 1.4; }',
      '.wc-cal-foot { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-top: 10px; padding-top: 10px; border-top: 1px solid var(--line); font-size: 12.5px; color: var(--muted); }',
      '.wc-cal-read { min-height: 20px; color: var(--text); font-variant-numeric: tabular-nums; flex: 1; min-width: 220px; }',
      '.wc-cal-read .dim { color: var(--muted); }',
      '.wc-cal-legend { display: inline-flex; align-items: center; gap: 4px; font-size: 11px; color: var(--muted); }',
      '.wc-cal-sw { width: 11px; height: 11px; border-radius: 2.5px; display: inline-block; }',
      '.wc-trend-wrap { position: relative; }',
      '.wc-trend-svg { display: block; width: 100%; height: auto; user-select: none; }',
      '.wc-trend-foot { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-top: 8px; padding-top: 9px; border-top: 1px solid var(--line); font-size: 12.5px; color: var(--muted); font-variant-numeric: tabular-nums; }',
      '.wc-trend-read { color: var(--text); min-height: 19px; flex: 1; min-width: 220px; }',
      '.wc-trend-read .dim { color: var(--muted); }',
      '.wc-trend-legend { display: inline-flex; align-items: center; gap: 12px; font-size: 11.5px; color: var(--muted); }',
      '.wc-leg-item { display: inline-flex; align-items: center; gap: 5px; }',
      '.wc-empty-box { display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; padding: 28px 16px; border: 1px dashed var(--line); border-radius: 12px; background: var(--bg); gap: 6px; }',
      '.wc-empty-box b { font-size: 13.5px; color: var(--text); font-weight: 650; }',
      '.wc-empty-box span { font-size: 12px; color: var(--muted); max-width: 420px; line-height: 1.6; }',
      /* Poster Preview Overlay */
      '.wc-poster-overlay { position: fixed; inset: 0; z-index: 80; background: rgba(10, 14, 22, .62); backdrop-filter: blur(6px); display: flex; align-items: center; justify-content: center; padding: 18px; }',
      '.wc-poster-dialog { width: 100%; max-width: 760px; max-height: 92vh; background: var(--panel); color: var(--text); border: 1px solid var(--line); border-radius: 18px; box-shadow: 0 24px 64px rgba(0, 0, 0, .35); display: flex; flex-direction: column; overflow: hidden; }',
      '.wc-poster-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 14px 18px; border-bottom: 1px solid var(--line); }',
      '.wc-poster-head-l { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; }',
      '.wc-poster-head h3 { margin: 0; font-size: 15px; font-weight: 700; color: var(--text); }',
      '.wc-poster-meta { font-size: 12px; color: var(--muted); font-family: var(--mono, ui-monospace, monospace); }',
      '.wc-poster-close { width: 30px; height: 30px; border-radius: 8px; border: 1px solid var(--line); background: transparent; color: var(--muted); font-size: 15px; display: grid; place-items: center; cursor: pointer; }',
      '.wc-poster-close:hover { border-color: var(--brand); color: var(--text); }',
      '.wc-poster-bar { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; padding: 10px 18px; background: var(--bg); border-bottom: 1px solid var(--line); }',
      '.wc-poster-stage { flex: 1; min-height: 220px; overflow: auto; display: flex; align-items: center; justify-content: center; padding: 18px; background: var(--bg); }',
      '.wc-poster-img { display: block; max-width: 100%; max-height: 58vh; width: auto; height: auto; border-radius: 6px; box-shadow: 0 12px 36px rgba(0, 0, 0, .22); border: 1px solid var(--line); }',
      '.wc-poster-foot { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; padding: 12px 18px; border-top: 1px solid var(--line); }',
      '.wc-poster-hint { font-size: 12px; color: var(--muted); }',
      '.wc-poster-acts { display: flex; align-items: center; gap: 8px; }',
      '.wc-btn { border: 1px solid var(--line); background: var(--panel); color: var(--text); padding: 7px 14px; border-radius: 9px; font-size: 13px; font-weight: 600; cursor: pointer; }',
      '.wc-btn:hover { border-color: var(--brand); color: var(--brand); }',
      '.wc-btn.primary { background: var(--brand); border-color: var(--brand); color: var(--wc-on-brand, #fff); }',
      '.wc-btn.primary:hover { filter: brightness(1.06); color: var(--wc-on-brand, #fff); }',
      '@media (max-width: 640px) { .wc-card { padding: 14px; } .wc-poster-stage { padding: 12px; } }',
    ].join('\n');
    document.head.appendChild(style);
  }

  /* ---------- 数据读取与指标计算 ---------- */
  function readDailyRecords() {
    const raw = (typeof state !== 'undefined' && state && state.daily && typeof state.daily === 'object')
      ? state.daily
      : {};
    const map = Object.create(null);
    const keys = Object.keys(raw);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (!parseDateKey(k)) continue;
      const v = raw[k];
      if (!v || typeof v !== 'object') continue;
      const n = Math.max(0, Math.floor(Number(v.n) || 0));
      const ok = Math.max(0, Math.min(n, Math.floor(Number(v.ok) || 0)));
      const ms = Math.max(0, Math.floor(Number(v.ms) || 0));
      const hasChars = v.chars != null && isFinite(Number(v.chars)) && Number(v.chars) > 0;
      const chars = hasChars ? Math.floor(Number(v.chars)) : null;
      if (n > 0 || ok > 0 || ms > 0 || chars) {
        map[k] = { date: k, n: n, ok: ok, ms: ms, chars: chars };
      }
    }
    return map;
  }

  function dayMetrics(rec) {
    if (!rec || rec.n <= 0) {
      return { n: 0, ok: 0, ms: 0, chars: null, acc: null, wpm: null, wpmExact: false, wpmWords: null };
    }
    const acc = Math.round((rec.ok / rec.n) * 1000) / 10;
    let wpm = null;
    let wpmExact = false;
    let wpmWords = null;
    if (rec.ms >= 1500) {
      const minutes = rec.ms / 60000;
      wpmWords = Math.round((rec.n / minutes) * 10) / 10;
      if (rec.chars && rec.chars > 0) {
        wpm = Math.round((rec.chars / 5) / minutes);
        wpmExact = true;
      } else {
        // 未记录 chars 时，按英文雅思词库均长 ~6.5 字母估算等效 WPM
        wpm = Math.round(((rec.n * 6.5) / 5) / minutes);
        wpmExact = false;
      }
      if (!isFinite(wpm) || wpm <= 0) wpm = null;
      else if (wpm > 300) wpm = 300;
    }
    return {
      n: rec.n,
      ok: rec.ok,
      ms: rec.ms,
      chars: rec.chars,
      acc: clamp(acc, 0, 100),
      wpm: wpm,
      wpmExact: wpmExact,
      wpmWords: wpmWords,
    };
  }

  function computeStreaks(dailyMap, today) {
    const activeDates = Object.keys(dailyMap)
      .filter(function (k) { return dailyMap[k] && dailyMap[k].n > 0; })
      .sort();

    if (!activeDates.length) {
      return { current: 0, longest: 0, activeToday: false, totalDays: 0, totalWords: 0 };
    }

    let longest = 1;
    let run = 1;
    let totalWords = dailyMap[activeDates[0]].n;
    for (let i = 1; i < activeDates.length; i++) {
      totalWords += dailyMap[activeDates[i]].n;
      const prev = parseDateKey(activeDates[i - 1]);
      const cur = parseDateKey(activeDates[i]);
      if (prev && cur && diffDays(prev, cur) === 1) {
        run++;
        if (run > longest) longest = run;
      } else {
        run = 1;
      }
    }

    const todayKey = formatDateKey(today);
    const yestKey = formatDateKey(addDays(today, -1));
    const activeToday = !!(dailyMap[todayKey] && dailyMap[todayKey].n > 0);
    const startKey = activeToday ? todayKey : (dailyMap[yestKey] && dailyMap[yestKey].n > 0 ? yestKey : '');

    let current = 0;
    if (startKey) {
      let cursor = parseDateKey(startKey);
      while (cursor) {
        const k = formatDateKey(cursor);
        if (dailyMap[k] && dailyMap[k].n > 0) {
          current++;
          cursor = addDays(cursor, -1);
        } else {
          break;
        }
      }
    }

    return {
      current: current,
      longest: longest,
      activeToday: activeToday,
      totalDays: activeDates.length,
      totalWords: totalWords,
    };
  }

  function readMasterySummary() {
    let total = 0;
    let mastered = 0;
    try {
      if (typeof allWords === 'function') {
        const ws = allWords();
        total = ws.length;
        if (typeof isMastered === 'function') {
          for (let i = 0; i < ws.length; i++) {
            if (isMastered(ws[i].k)) mastered++;
          }
        }
      } else if (typeof state !== 'undefined' && state && state.progress) {
        const ms = typeof MASTER_STREAK === 'number' ? MASTER_STREAK : 2;
        Object.keys(state.progress).forEach(function (k) {
          total++;
          if ((state.progress[k].s || 0) >= ms) mastered++;
        });
      }
    } catch (e) { /* 忽略 */ }
    return { total: total, mastered: mastered };
  }

  function readImprintWords(limit) {
    const maxItems = limit || 5;
    const out = [];
    const seen = Object.create(null);
    const pushWord = function (w, tag) {
      if (!w || !w.w) return;
      const lw = String(w.w).trim();
      const key = lw.toLowerCase();
      if (!lw || seen[key]) return;
      seen[key] = true;
      out.push({ word: lw, tag: tag });
    };

    try {
      // 1) 优先取当前/刚刚结束会话的错词
      if (typeof session !== 'undefined' && session && Array.isArray(session.results) && typeof model !== 'undefined' && model && model.words) {
        for (let i = 0; i < session.results.length && out.length < maxItems; i++) {
          const r = session.results[i];
          if (r && r.result !== 'ok') pushWord(model.words.get(r.k), '错词');
        }
      }
      // 2) 错词本高频错词（按错误次数与时间排序）
      if (out.length < maxItems && typeof wrongWords === 'function' && typeof P === 'function') {
        const ww = wrongWords().slice().sort(function (a, b) {
          const pa = P(a.k), pb = P(b.k);
          return (pb.w - pa.w) || (pb.t - pa.t);
        });
        for (let i = 0; i < ww.length && out.length < maxItems; i++) {
          pushWord(ww[i], '错词');
        }
      }
      // 3) 若不足，补近期高频练习词
      if (out.length < maxItems && typeof allWords === 'function' && typeof P === 'function') {
        const practiced = allWords()
          .filter(function (w) { const p = P(w.k); return (p.c + p.w) > 0; })
          .sort(function (a, b) {
            const pa = P(a.k), pb = P(b.k);
            return ((pb.c + pb.w) - (pa.c + pa.w)) || (pb.t - pa.t);
          });
        for (let i = 0; i < practiced.length && out.length < maxItems; i++) {
          pushWord(practiced[i], '高频');
        }
      }
    } catch (e) { /* 忽略 */ }

    return out;
  }

  function detectSkinAndDeviceLabel(tokens, usedLiveCanvas, customOpts) {
    const opts = customOpts || {};
    let skinLabel = opts.skinName || '';
    if (!skinLabel) {
      const rootSkin = document.documentElement.getAttribute('data-skin')
        || (typeof state !== 'undefined' && state && state.settings && state.settings.skin)
        || '';
      if (rootSkin) {
        if (typeof SKINS !== 'undefined' && Array.isArray(SKINS)) {
          const sk = SKINS.find(function (x) { return x.id === rootSkin; });
          if (sk && sk.name) skinLabel = sk.name;
        }
        if (!skinLabel) skinLabel = String(rootSkin).toUpperCase();
      } else {
        skinLabel = tokens.isDark ? '暗夜墨黑' : '纸白极简';
      }
    }

    let deviceLabel = opts.deviceName || '';
    if (!deviceLabel) {
      if (usedLiveCanvas && typeof window !== 'undefined' && window.Heatmap && typeof window.Heatmap.getMeta === 'function') {
        try {
          const meta = window.Heatmap.getMeta();
          if (meta && meta.styleName) deviceLabel = meta.styleName;
        } catch (e) { /* 忽略 */ }
      }
      if (!deviceLabel && usedLiveCanvas && typeof state !== 'undefined' && state && state.settings && state.settings.heatmapStyle) {
        const styleId = state.settings.heatmapStyle;
        if (typeof HEATMAP_CATALOG !== 'undefined' && Array.isArray(HEATMAP_CATALOG)) {
          const found = HEATMAP_CATALOG.find(function (x) { return x.id === styleId; });
          if (found) deviceLabel = found.name;
        }
        if (!deviceLabel && DEVICE_NAMES[styleId]) deviceLabel = DEVICE_NAMES[styleId];
      }
      if (!deviceLabel) deviceLabel = usedLiveCanvas ? '热力装置' : '键位等高线';
    }
    return { skin: skinLabel, device: deviceLabel };
  }

  /* ---------- 组件一：打卡日历热力格（纯 SVG） ---------- */
  function buildCalendarData(dailyMap, today, range) {
    const weeks = range === '1y' ? 52 : 16;
    // 以周一为每列第 0 行（0=周一 .. 6=周日）
    const todayDowMon = (today.getDay() + 6) % 7;
    const endSunday = addDays(today, 6 - todayDowMon);
    const startMonday = addDays(endSunday, -(weeks * 7 - 1));

    const cells = [];
    let maxN = 0;
    let sumN = 0;
    let activeDays = 0;
    const monthMarks = [];
    let lastMonth = -1;

    for (let col = 0; col < weeks; col++) {
      for (let row = 0; row < 7; row++) {
        const d = addDays(startMonday, col * 7 + row);
        const key = formatDateKey(d);
        const future = diffDays(today, d) > 0;
        const rec = future ? null : (dailyMap[key] || null);
        const n = rec ? rec.n : 0;
        if (!future && n > 0) {
          if (n > maxN) maxN = n;
          sumN += n;
          activeDays++;
        }
        if (row === 0 && !future) {
          const m = d.getMonth();
          if (m !== lastMonth) {
            if (monthMarks.length === 1 && monthMarks[0].col === 0 && col === 1) {
              monthMarks[0] = { col: col, label: MONTH_SHORT[m] };
            } else if (!monthMarks.length || col - monthMarks[monthMarks.length - 1].col >= 2) {
              monthMarks.push({ col: col, label: MONTH_SHORT[m] });
            }
            lastMonth = m;
          }
        }
        cells.push({
          col: col,
          row: row,
          date: d,
          key: key,
          future: future,
          isToday: diffDays(today, d) === 0,
          rec: rec,
          n: n,
        });
      }
    }

    // 自适应 4 阶非零色档（单天数据也能清晰点亮，不出现 NaN）
    const denom = Math.max(maxN, 1);
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      if (c.future || c.n <= 0) {
        c.lv = 0;
      } else if (maxN <= 4) {
        c.lv = clamp(c.n, 1, 4);
      } else {
        const ratio = c.n / denom;
        c.lv = ratio <= 0.25 ? 1 : ratio <= 0.52 ? 2 : ratio <= 0.78 ? 3 : 4;
      }
    }

    return { weeks: weeks, cells: cells, maxN: maxN, sumN: sumN, activeDays: activeDays, monthMarks: monthMarks };
  }

  function formatCalendarDetail(dateKey, dailyMap, streaks) {
    if (!dateKey) {
      if (!streaks.totalDays) {
        return '<span class="dim">还没有每日学习记录。完成一轮默写、听写或跟打后，这里会逐日点亮你的节奏。</span>';
      }
      return '<span class="dim">悬停或点击任意日期格查看当天词数、正确率与有效学习时长</span>';
    }
    const d = parseDateKey(dateKey);
    const wd = d ? '周' + WEEKDAY_CN[d.getDay()] : '';
    const rec = dailyMap[dateKey];
    if (!rec || rec.n <= 0) {
      return '<b>' + escHtml(dateKey) + '</b> <span class="dim">(' + wd + ') · 当日暂无练习记录</span>';
    }
    const m = dayMetrics(rec);
    const parts = [
      '<b>' + escHtml(dateKey) + '</b> <span class="dim">(' + wd + ')</span>',
      '词数 <b>' + m.n + '</b>',
      '正确率 <b>' + (m.acc == null ? '—' : m.acc.toFixed(m.acc % 1 === 0 ? 0 : 1) + '%') + '</b>',
      '有效时长 <b>' + escHtml(formatDuration(m.ms)) + '</b>',
    ];
    if (m.wpm != null) {
      parts.push((m.wpmExact ? '速度 ' : '估算速度 ') + '<b>' + m.wpm + ' WPM</b>');
    }
    if (m.chars != null) {
      parts.push('字符 <b>' + m.chars + '</b>');
    }
    return parts.join(' <span class="dim">·</span> ');
  }

  function renderCalendarCard(dailyMap, streaks, today, tokens) {
    const cal = buildCalendarData(dailyMap, today, uiState.calRange);
    const isYear = uiState.calRange === '1y';
    const cell = isYear ? 11 : 18;
    const gap = isYear ? 3 : 5;
    const step = cell + gap;
    const leftPad = 26;
    const topPad = 18;
    const svgW = leftPad + cal.weeks * step - gap + 6;
    const svgH = topPad + 7 * step - gap + 4;
    const rx = isYear ? 2.2 : 3.6;

    const activeKey = uiState.hoverDate || uiState.pinnedDate;
    const maxCssW = Math.round(svgW * (isYear ? 1.45 : 1.38));

    let svg = '<svg class="wc-cal-svg' + (isYear ? ' year-mode' : '') + '" style="max-width:' + maxCssW + 'px" viewBox="0 0 ' + svgW + ' ' + svgH + '" role="img" aria-label="学习打卡日历热力图">';

    // 月份刻度
    for (let i = 0; i < cal.monthMarks.length; i++) {
      const mm = cal.monthMarks[i];
      const mx = leftPad + mm.col * step;
      svg += '<text x="' + mx + '" y="11" fill="' + tokens.muted + '" font-size="' + (isYear ? 9.5 : 10.5) + '" font-family="' + escHtml(tokens.mono) + '">' + escHtml(mm.label) + '</text>';
    }

    // 星期轴（仅显示一 / 三 / 五 / 日，克制无冗余）
    const dowMarks = [
      { row: 0, label: '一' },
      { row: 2, label: '三' },
      { row: 4, label: '五' },
      { row: 6, label: '日' },
    ];
    for (let i = 0; i < dowMarks.length; i++) {
      const dm = dowMarks[i];
      const my = topPad + dm.row * step + cell * 0.78;
      svg += '<text x="2" y="' + my.toFixed(1) + '" fill="' + tokens.muted + '" font-size="' + (isYear ? 9 : 10) + '">' + dm.label + '</text>';
    }

    // 格子矩阵
    for (let i = 0; i < cal.cells.length; i++) {
      const c = cal.cells[i];
      if (c.future) continue;
      const x = leftPad + c.col * step;
      const y = topPad + c.row * step;
      const fill = tokens.scale[c.lv];
      const isSelected = activeKey === c.key;
      const stroke = isSelected
        ? tokens.text
        : c.isToday
          ? tokens.brand
          : (c.lv === 0 ? tokens.line : 'none');
      const sw = isSelected ? 1.6 : (c.isToday ? 1.4 : 0.7);
      svg += '<rect class="wc-cal-cell" data-date="' + c.key + '" x="' + x + '" y="' + y +
        '" width="' + cell + '" height="' + cell + '" rx="' + rx + '" fill="' + fill + '"' +
        (stroke !== 'none' ? ' stroke="' + stroke + '" stroke-width="' + sw + '"' : '') + '>' +
        '<title>' + c.key + '：' + c.n + ' 词</title></rect>';
    }
    svg += '</svg>';

    const streakNote = streaks.current > 0 && !streaks.activeToday ? '（今日待续）' : '';
    const legendHtml = '<span class="wc-cal-legend"><span>少</span>' +
      tokens.scale.map(function (col, idx) {
        return '<span class="wc-cal-sw" style="background:' + col + (idx === 0 ? ';border:1px solid ' + tokens.line : '') + '"></span>';
      }).join('') +
      '<span>多</span></span>';

    return '<section class="wc-card wc-cal-card">' +
      '<div class="wc-card-top">' +
        '<div class="wc-card-title-group">' +
          '<h3 class="wc-card-title">学习打卡日历</h3>' +
          '<div class="wc-kpis">' +
            '<span class="wc-kpi-item">当前连续 <b class="accent">' + streaks.current + '</b> 天' + escHtml(streakNote) + '</span>' +
            '<span class="wc-kpi-item">最长连续 <b>' + streaks.longest + '</b> 天</span>' +
            '<span class="wc-kpi-item">区间 <b>' + cal.sumN + '</b> 词 / <b>' + cal.activeDays + '</b> 天</span>' +
          '</div>' +
        '</div>' +
        '<div class="wc-controls">' +
          '<div class="wc-seg" role="tablist" aria-label="日历跨度">' +
            '<button type="button" data-cal-range="16w"' + (uiState.calRange === '16w' ? ' class="on"' : '') + '>近 16 周</button>' +
            '<button type="button" data-cal-range="1y"' + (uiState.calRange === '1y' ? ' class="on"' : '') + '>近一年</button>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="wc-cal-scroll">' + svg + '</div>' +
      '<div class="wc-cal-foot">' +
        '<div class="wc-cal-read" data-role="cal-read">' + formatCalendarDetail(activeKey, dailyMap, streaks) + '</div>' +
        legendHtml +
      '</div>' +
    '</section>';
  }

  /* ---------- 组件二：近 14 / 30 天成长趋势图（纯 SVG，极简瑞士风） ---------- */
  function buildTrendSeries(dailyMap, today, days) {
    const items = [];
    let totalN = 0;
    let activeDays = 0;
    let maxN = 0;
    let okSum = 0;
    let accDenom = 0;
    let speedSum = 0;
    let speedCount = 0;
    let maxWpm = 0;
    let anyExactWpm = false;

    for (let i = days - 1; i >= 0; i--) {
      const d = addDays(today, -i);
      const key = formatDateKey(d);
      const rec = dailyMap[key] || null;
      const m = dayMetrics(rec);
      if (m.n > 0) {
        totalN += m.n;
        activeDays++;
        if (m.n > maxN) maxN = m.n;
        okSum += m.ok;
        accDenom += m.n;
      }
      if (m.wpm != null) {
        speedSum += m.wpm;
        speedCount++;
        if (m.wpm > maxWpm) maxWpm = m.wpm;
        if (m.wpmExact) anyExactWpm = true;
      }
      items.push({
        idx: days - 1 - i,
        date: d,
        key: key,
        shortLabel: (d.getMonth() + 1) + '/' + d.getDate(),
        weekday: WEEKDAY_CN[d.getDay()],
        n: m.n,
        ok: m.ok,
        ms: m.ms,
        chars: m.chars,
        acc: m.acc,
        wpm: m.wpm,
        wpmExact: m.wpmExact,
        wpmWords: m.wpmWords,
      });
    }

    return {
      days: days,
      items: items,
      totalN: totalN,
      activeDays: activeDays,
      maxN: maxN,
      avgN: activeDays ? Math.round((totalN / activeDays) * 10) / 10 : 0,
      avgAcc: accDenom ? Math.round((okSum / accDenom) * 1000) / 10 : null,
      avgWpm: speedCount ? Math.round(speedSum / speedCount) : null,
      maxWpm: maxWpm,
      anyExactWpm: anyExactWpm,
    };
  }

  function formatTrendDetail(item, series) {
    if (!item) {
      if (!series.activeDays) return '';
      return '<span class="dim">悬停曲线查看每日明细 · 区间活跃 ' + series.activeDays + ' / ' + series.days + ' 天</span>';
    }
    if (item.n <= 0) {
      return '<b>' + escHtml(item.key) + '</b> <span class="dim">(周' + item.weekday + ') · 当日暂无记录</span>';
    }
    const parts = [
      '<b>' + escHtml(item.key) + '</b> <span class="dim">(周' + item.weekday + ')</span>',
      '词数 <b>' + item.n + '</b>',
      '正确率 <b>' + (item.acc == null ? '—' : item.acc.toFixed(item.acc % 1 === 0 ? 0 : 1) + '%') + '</b>',
    ];
    if (item.wpm != null) {
      parts.push((item.wpmExact ? '速度 ' : '估算速度 ') + '<b>' + item.wpm + ' WPM</b>' +
        (item.wpmWords != null ? ' <span class="dim">(' + item.wpmWords + ' 词/分)</span>' : ''));
    } else {
      parts.push('速度 <span class="dim">—</span>');
    }
    parts.push('时长 <b>' + escHtml(formatDuration(item.ms)) + '</b>');
    return parts.join(' <span class="dim">·</span> ');
  }

  function niceCeiling(val, minFloor) {
    const v = Math.max(val || 0, minFloor || 10);
    const pow = Math.pow(10, Math.floor(Math.log10(v)));
    const norm = v / pow;
    const step = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10;
    return Math.ceil(step * pow);
  }

  function renderTrendSvg(series, tokens, hoverIdx) {
    const W = 720;
    const H = 204;
    const padL = 44;
    const padR = uiState.trendMetric === 'quality' ? 48 : 20;
    const padT = 22;
    const padB = 28;
    const innerPadX = 12;
    const plotL = padL + innerPadX;
    const plotR = W - padR - innerPadX;
    const plotW = plotR - plotL;
    const plotH = H - padT - padB;
    const count = series.items.length;
    const xAt = function (i) {
      return count <= 1 ? plotL + plotW / 2 : plotL + (i / (count - 1)) * plotW;
    };
    const labelAnchor = function (x) {
      if (x > plotR - 26) return { anchor: 'end', dx: -6 };
      if (x < plotL + 26) return { anchor: 'start', dx: 6 };
      return { anchor: 'middle', dx: 0 };
    };

    const uidGrad = 'wcTrendFill_' + series.days + '_' + uiState.trendMetric;
    let svg = '<svg class="wc-trend-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="学习成长趋势图">';
    svg += '<defs><linearGradient id="' + uidGrad + '" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0%" stop-color="' + tokens.brand + '" stop-opacity="' + (tokens.isDark ? '0.26' : '0.18') + '"/>' +
      '<stop offset="100%" stop-color="' + tokens.brand + '" stop-opacity="0"/>' +
      '</linearGradient></defs>';

    // 极简瑞士 3 条水平参考线（底线 + 中线 + 顶线，无冗余纵网格）
    const refs = [0, 0.5, 1];
    if (uiState.trendMetric === 'words') {
      const yMax = niceCeiling(series.maxN, 10);
      for (let r = 0; r < refs.length; r++) {
        const y = padT + plotH * (1 - refs[r]);
        const val = Math.round(yMax * refs[r]);
        svg += '<line x1="' + padL + '" y1="' + y.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + y.toFixed(1) + '" stroke="' + tokens.line + '" stroke-width="' + (r === 0 ? 1.1 : 0.7) + '"' + (r > 0 ? ' stroke-dasharray="2 4"' : '') + '/>';
        svg += '<text x="' + (padL - 8) + '" y="' + (y + 3.5).toFixed(1) + '" text-anchor="end" fill="' + tokens.muted + '" font-size="10.5" font-family="' + escHtml(tokens.mono) + '">' + val + '</text>';
      }

      const barW = clamp(Math.floor((plotW / count) * 0.46), 4, 22);
      const pts = [];
      for (let i = 0; i < count; i++) {
        const it = series.items[i];
        const x = xAt(i);
        const y = padT + plotH * (1 - it.n / yMax);
        pts.push({ x: x, y: y, item: it });
        if (it.n > 0) {
          const bh = Math.max(2, padT + plotH - y);
          const barAlpha = hoverIdx === i ? 0.36 : (tokens.isDark ? 0.22 : 0.16);
          svg += '<rect x="' + (x - barW / 2).toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + barW + '" height="' + bh.toFixed(1) + '" rx="2.5" fill="' + rgbCss(tokens.brandRgb, barAlpha) + '"/>';
        }
      }

      // 面积柔和渐变 + 主折线
      if (pts.length >= 2) {
        const linePath = pts.map(function (p, idx) { return (idx === 0 ? 'M' : 'L') + p.x.toFixed(1) + ' ' + p.y.toFixed(1); }).join(' ');
        const areaPath = linePath + ' L' + pts[pts.length - 1].x.toFixed(1) + ' ' + (padT + plotH).toFixed(1) + ' L' + pts[0].x.toFixed(1) + ' ' + (padT + plotH).toFixed(1) + ' Z';
        svg += '<path d="' + areaPath + '" fill="url(#' + uidGrad + ')"/>';
        svg += '<path d="' + linePath + '" fill="none" stroke="' + tokens.brand + '" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>';
      }

      // 悬停准线
      if (hoverIdx >= 0 && hoverIdx < pts.length) {
        const hp = pts[hoverIdx];
        svg += '<line x1="' + hp.x.toFixed(1) + '" y1="' + padT + '" x2="' + hp.x.toFixed(1) + '" y2="' + (padT + plotH) + '" stroke="' + tokens.muted + '" stroke-width="1" stroke-dasharray="2 3"/>';
      }

      // 活跃数据点
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        if (p.item.n <= 0 && hoverIdx !== i) continue;
        const rDot = hoverIdx === i ? 4.8 : (series.activeDays === 1 ? 4.5 : 3);
        svg += '<circle cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="' + rDot + '" fill="' + (hoverIdx === i ? tokens.brand : tokens.panel) + '" stroke="' + tokens.brand + '" stroke-width="2"/>';
        if (series.activeDays === 1 || hoverIdx === i) {
          const ly = Math.max(padT + 10, p.y - 9);
          svg += '<text x="' + p.x.toFixed(1) + '" y="' + ly.toFixed(1) + '" text-anchor="middle" fill="' + tokens.text + '" font-size="11" font-weight="700" font-family="' + escHtml(tokens.mono) + '">' + p.item.n + '</text>';
        }
      }
    } else {
      // 双指标：正确率（左轴 0..100%）+ 估算速度（右轴 0..speedMax WPM）
      const speedMax = niceCeiling(series.maxWpm || 40, 20);
      for (let r = 0; r < refs.length; r++) {
        const y = padT + plotH * (1 - refs[r]);
        const pctVal = Math.round(100 * refs[r]);
        const spdVal = Math.round(speedMax * refs[r]);
        svg += '<line x1="' + padL + '" y1="' + y.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + y.toFixed(1) + '" stroke="' + tokens.line + '" stroke-width="' + (r === 0 ? 1.1 : 0.7) + '"' + (r > 0 ? ' stroke-dasharray="2 4"' : '') + '/>';
        svg += '<text x="' + (padL - 7) + '" y="' + (y + 3.5).toFixed(1) + '" text-anchor="end" fill="' + tokens.brand + '" font-size="10" font-family="' + escHtml(tokens.mono) + '">' + pctVal + '%</text>';
        svg += '<text x="' + (W - padR + 7) + '" y="' + (y + 3.5).toFixed(1) + '" text-anchor="start" fill="' + tokens.muted + '" font-size="10" font-family="' + escHtml(tokens.mono) + '">' + spdVal + '</text>';
      }

      const accPts = [];
      const spdPts = [];
      for (let i = 0; i < count; i++) {
        const it = series.items[i];
        const x = xAt(i);
        if (it.acc != null) {
          accPts.push({ i: i, x: x, y: padT + plotH * (1 - it.acc / 100), val: it.acc });
        }
        if (it.wpm != null) {
          spdPts.push({ i: i, x: x, y: padT + plotH * (1 - it.wpm / speedMax), val: it.wpm });
        }
      }

      // 悬停准线
      if (hoverIdx >= 0 && hoverIdx < count) {
        const hx = xAt(hoverIdx);
        svg += '<line x1="' + hx.toFixed(1) + '" y1="' + padT + '" x2="' + hx.toFixed(1) + '" y2="' + (padT + plotH) + '" stroke="' + tokens.muted + '" stroke-width="1" stroke-dasharray="2 3"/>';
      }

      // 正确率曲线（实线，主色）
      if (accPts.length >= 2) {
        const dAcc = accPts.map(function (p, idx) { return (idx === 0 ? 'M' : 'L') + p.x.toFixed(1) + ' ' + p.y.toFixed(1); }).join(' ');
        svg += '<path d="' + dAcc + '" fill="none" stroke="' + tokens.brand + '" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>';
      }
      // 估算速度曲线（虚线，高对比中性墨色）
      if (spdPts.length >= 2) {
        const dSpd = spdPts.map(function (p, idx) { return (idx === 0 ? 'M' : 'L') + p.x.toFixed(1) + ' ' + p.y.toFixed(1); }).join(' ');
        svg += '<path d="' + dSpd + '" fill="none" stroke="' + tokens.secondary + '" stroke-width="1.8" stroke-dasharray="5 3.5" stroke-linejoin="round" stroke-linecap="round"/>';
      }

      // 正确率节点（圆点）与速度节点（菱形）标签防碰撞排布
      const spdByIdx = Object.create(null);
      for (let i = 0; i < spdPts.length; i++) spdByIdx[spdPts[i].i] = spdPts[i];
      const accByIdx = Object.create(null);
      for (let i = 0; i < accPts.length; i++) accByIdx[accPts[i].i] = accPts[i];

      for (let i = 0; i < accPts.length; i++) {
        const p = accPts[i];
        const isH = hoverIdx === p.i;
        svg += '<circle cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="' + (isH ? 4.8 : (accPts.length === 1 ? 4.5 : 3.2)) + '" fill="' + (isH ? tokens.brand : tokens.panel) + '" stroke="' + tokens.brand + '" stroke-width="2"/>';
        if (accPts.length === 1 || isH) {
          const peer = spdByIdx[p.i];
          const placeBelow = peer && peer.y <= p.y && Math.abs(peer.y - p.y) < 26;
          const ly = placeBelow ? Math.min(padT + plotH - 4, p.y + 16) : Math.max(padT - 4, p.y - 9);
          const la = labelAnchor(p.x);
          svg += '<text x="' + (p.x + la.dx).toFixed(1) + '" y="' + ly.toFixed(1) + '" text-anchor="' + la.anchor + '" fill="' + tokens.brand + '" font-size="10.5" font-weight="700" font-family="' + escHtml(tokens.mono) + '">' + Math.round(p.val) + '%</text>';
        }
      }
      for (let i = 0; i < spdPts.length; i++) {
        const p = spdPts[i];
        const isH = hoverIdx === p.i;
        const s = isH ? 4.4 : (spdPts.length === 1 ? 4.2 : 3.0);
        const ptsDiamond = p.x.toFixed(1) + ',' + (p.y - s).toFixed(1) + ' ' +
          (p.x + s).toFixed(1) + ',' + p.y.toFixed(1) + ' ' +
          p.x.toFixed(1) + ',' + (p.y + s).toFixed(1) + ' ' +
          (p.x - s).toFixed(1) + ',' + p.y.toFixed(1);
        svg += '<polygon points="' + ptsDiamond + '" fill="' + (isH ? tokens.text : tokens.panel) + '" stroke="' + tokens.secondary + '" stroke-width="1.8"/>';
        if (spdPts.length === 1 || isH) {
          const peer = accByIdx[p.i];
          const placeAbove = peer && p.y < peer.y && Math.abs(peer.y - p.y) < 26;
          const ly = placeAbove ? Math.max(padT - 4, p.y - 9) : Math.min(padT + plotH - 4, p.y + 16);
          const la = labelAnchor(p.x);
          svg += '<text x="' + (p.x + la.dx).toFixed(1) + '" y="' + ly.toFixed(1) + '" text-anchor="' + la.anchor + '" fill="' + tokens.secondary + '" font-size="10" font-weight="600" font-family="' + escHtml(tokens.mono) + '">' + p.val + 'wpm</text>';
        }
      }
    }

    // X 轴稀疏日期刻度（永不重叠）
    const tickStep = series.days <= 14 ? 2 : 5;
    for (let i = 0; i < count; i++) {
      if (i !== 0 && i !== count - 1 && i % tickStep !== 0) continue;
      if (i !== count - 1 && count - 1 - i < Math.ceil(tickStep * 0.55)) continue;
      const x = xAt(i);
      svg += '<text x="' + x.toFixed(1) + '" y="' + (H - 7) + '" text-anchor="middle" fill="' + tokens.muted + '" font-size="10" font-family="' + escHtml(tokens.mono) + '">' + escHtml(series.items[i].shortLabel) + '</text>';
    }

    // 透明交互热区列
    const colW = plotW / Math.max(count - 1, 1);
    for (let i = 0; i < count; i++) {
      const cx = xAt(i);
      const rx = Math.max(padL - 4, cx - colW / 2);
      const rw = Math.min(W - padR + 4, cx + colW / 2) - rx;
      svg += '<rect class="wc-trend-hit" data-tidx="' + i + '" x="' + rx.toFixed(1) + '" y="' + padT + '" width="' + Math.max(4, rw).toFixed(1) + '" height="' + (plotH + 8) + '" fill="transparent" style="cursor:crosshair"/>';
    }

    svg += '</svg>';
    return svg;
  }

  function renderTrendCard(dailyMap, today, tokens) {
    const series = buildTrendSeries(dailyMap, today, uiState.trendRange);
    const kpiHtml = uiState.trendMetric === 'words'
      ? '<span class="wc-kpi-item">日均 <b class="accent">' + (series.activeDays ? series.avgN : '—') + '</b> 词</span>' +
        '<span class="wc-kpi-item">单日峰值 <b>' + (series.maxN || '—') + '</b></span>' +
        '<span class="wc-kpi-item">合计 <b>' + series.totalN + '</b> 词</span>'
      : '<span class="wc-kpi-item">平均正确率 <b class="accent">' + (series.avgAcc == null ? '—' : series.avgAcc.toFixed(series.avgAcc % 1 === 0 ? 0 : 1) + '%') + '</b></span>' +
        '<span class="wc-kpi-item">' + (series.anyExactWpm ? '平均速度 ' : '估算均速 ') + '<b>' + (series.avgWpm == null ? '—' : series.avgWpm + ' WPM') + '</b></span>';

    let bodyHtml = '';
    if (!series.activeDays) {
      bodyHtml = '<div class="wc-empty-box">' +
        '<b>近 ' + series.days + ' 天暂无练习趋势数据</b>' +
        '<span>完成首轮练习后，这里会自动绘制你的每日词量、一次答对率与估算打字速度曲线。</span>' +
      '</div>';
    } else {
      const hoverIdx = uiState.trendHoverIdx >= 0 && uiState.trendHoverIdx < series.items.length ? uiState.trendHoverIdx : -1;
      const activeItem = hoverIdx >= 0 ? series.items[hoverIdx] : null;
      const legendHtml = uiState.trendMetric === 'words'
        ? '<span class="wc-trend-legend"><span class="wc-leg-item"><svg width="14" height="10"><line x1="0" y1="5" x2="14" y2="5" stroke="' + tokens.brand + '" stroke-width="2"/><circle cx="7" cy="5" r="2.5" fill="' + tokens.panel + '" stroke="' + tokens.brand + '" stroke-width="1.6"/></svg>每日练习词数</span></span>'
        : '<span class="wc-trend-legend">' +
            '<span class="wc-leg-item"><svg width="14" height="10"><line x1="0" y1="5" x2="14" y2="5" stroke="' + tokens.brand + '" stroke-width="2"/><circle cx="7" cy="5" r="2.5" fill="' + tokens.panel + '" stroke="' + tokens.brand + '" stroke-width="1.6"/></svg>正确率 (%)</span>' +
            '<span class="wc-leg-item"><svg width="14" height="10"><line x1="0" y1="5" x2="14" y2="5" stroke="' + tokens.secondary + '" stroke-width="1.8" stroke-dasharray="3 2"/></svg>' + (series.anyExactWpm ? '速度 (WPM)' : '估算速度 (WPM)') + '</span>' +
          '</span>';
      bodyHtml = '<div class="wc-trend-wrap" data-role="trend-wrap">' + renderTrendSvg(series, tokens, hoverIdx) + '</div>' +
        '<div class="wc-trend-foot">' +
          '<div class="wc-trend-read" data-role="trend-read">' + formatTrendDetail(activeItem, series) + '</div>' +
          legendHtml +
        '</div>';
    }

    return '<section class="wc-card wc-trend-card">' +
      '<div class="wc-card-top">' +
        '<div class="wc-card-title-group">' +
          '<h3 class="wc-card-title">成长趋势</h3>' +
          '<div class="wc-kpis">' + kpiHtml + '</div>' +
        '</div>' +
        '<div class="wc-controls">' +
          '<div class="wc-seg" role="tablist" aria-label="趋势指标">' +
            '<button type="button" data-trend-metric="words"' + (uiState.trendMetric === 'words' ? ' class="on"' : '') + '>每日词数</button>' +
            '<button type="button" data-trend-metric="quality"' + (uiState.trendMetric === 'quality' ? ' class="on"' : '') + '>正确率 · 速度</button>' +
          '</div>' +
          '<div class="wc-seg" role="tablist" aria-label="趋势天数">' +
            '<button type="button" data-trend-range="14"' + (uiState.trendRange === 14 ? ' class="on"' : '') + '>14 天</button>' +
            '<button type="button" data-trend-range="30"' + (uiState.trendRange === 30 ? ' class="on"' : '') + '>30 天</button>' +
          '</div>' +
        '</div>' +
      '</div>' +
      bodyHtml +
    '</section>';
  }

  /* ---------- 对外接口 1：renderDailyCharts(containerEl) ---------- */
  function renderDailyCharts(containerEl, opts) {
    if (!containerEl) return;
    ensureStyles();
    ensureThemeObserver();

    uiState.lastContainer = containerEl;
    uiState.lastOpts = opts || null;

    const tokens = readThemeTokens();
    const today = localTodayDate();
    const dailyMap = readDailyRecords();
    const streaks = computeStreaks(dailyMap, today);
    const showPosterBtn = !(opts && opts.showPosterBtn === false);

    const headSub = streaks.totalDays
      ? '累计活跃 ' + streaks.totalDays + ' 天 · 共练习 ' + streaks.totalWords + ' 词'
      : '记录每日词量、节奏与成长轨迹';

    containerEl.innerHTML = '<div class="wc-charts-root" style="--wc-on-brand:' + tokens.onBrand + '">' +
      '<div class="wc-charts-head">' +
        '<div class="wc-charts-head-left">' +
          '<h3 class="wc-charts-title">学习日历与成长曲线</h3>' +
          '<span class="wc-charts-sub">' + escHtml(headSub) + '</span>' +
        '</div>' +
        (showPosterBtn ? '<button type="button" class="wc-poster-trigger" data-act="open-poster">✦ 导出今日艺术海报</button>' : '') +
      '</div>' +
      renderCalendarCard(dailyMap, streaks, today, tokens) +
      renderTrendCard(dailyMap, today, tokens) +
    '</div>';

    bindChartsEvents(containerEl, dailyMap, streaks, today, tokens);
  }

  function bindChartsEvents(containerEl, dailyMap, streaks, today, tokens) {
    const root = containerEl.querySelector('.wc-charts-root');
    if (!root) return;

    const calRead = root.querySelector('[data-role="cal-read"]');
    const trendWrap = root.querySelector('[data-role="trend-wrap"]');
    const trendRead = root.querySelector('[data-role="trend-read"]');
    const series = buildTrendSeries(dailyMap, today, uiState.trendRange);

    root.addEventListener('click', function (e) {
      const posterBtn = e.target.closest('[data-act="open-poster"]');
      if (posterBtn) {
        exportArtPosterPNG();
        return;
      }
      const calRangeBtn = e.target.closest('[data-cal-range]');
      if (calRangeBtn) {
        const next = calRangeBtn.getAttribute('data-cal-range');
        if (next && next !== uiState.calRange) {
          uiState.calRange = next;
          renderDailyCharts(containerEl, uiState.lastOpts);
        }
        return;
      }
      const metricBtn = e.target.closest('[data-trend-metric]');
      if (metricBtn) {
        const next = metricBtn.getAttribute('data-trend-metric');
        if (next && next !== uiState.trendMetric) {
          uiState.trendMetric = next;
          uiState.trendHoverIdx = -1;
          renderDailyCharts(containerEl, uiState.lastOpts);
        }
        return;
      }
      const rangeBtn = e.target.closest('[data-trend-range]');
      if (rangeBtn) {
        const next = Number(rangeBtn.getAttribute('data-trend-range'));
        if ((next === 14 || next === 30) && next !== uiState.trendRange) {
          uiState.trendRange = next;
          uiState.trendHoverIdx = -1;
          renderDailyCharts(containerEl, uiState.lastOpts);
        }
        return;
      }
      const cell = e.target.closest('.wc-cal-cell');
      if (cell) {
        const dk = cell.getAttribute('data-date') || '';
        uiState.pinnedDate = uiState.pinnedDate === dk ? '' : dk;
        renderDailyCharts(containerEl, uiState.lastOpts);
      }
    });

    // 日历悬停交互（仅更新明细文字与高亮描边，避免整块重建闪烁）
    const calSvg = root.querySelector('.wc-cal-svg');
    if (calSvg && calRead) {
      calSvg.addEventListener('pointermove', function (e) {
        const cell = e.target.closest('.wc-cal-cell');
        const dk = cell ? (cell.getAttribute('data-date') || '') : '';
        if (dk !== uiState.hoverDate) {
          uiState.hoverDate = dk;
          calRead.innerHTML = formatCalendarDetail(dk || uiState.pinnedDate, dailyMap, streaks);
        }
      });
      calSvg.addEventListener('pointerleave', function () {
        if (uiState.hoverDate) {
          uiState.hoverDate = '';
          calRead.innerHTML = formatCalendarDetail(uiState.pinnedDate, dailyMap, streaks);
        }
      });
    }

    // 趋势图悬停准线交互
    if (trendWrap && trendRead && series.activeDays > 0) {
      let lastHover = -1;
      const updateTrendHover = function (idx) {
        if (idx === lastHover) return;
        lastHover = idx;
        uiState.trendHoverIdx = idx;
        trendWrap.innerHTML = renderTrendSvg(series, tokens, idx);
        trendRead.innerHTML = formatTrendDetail(idx >= 0 ? series.items[idx] : null, series);
      };
      trendWrap.addEventListener('pointermove', function (e) {
        const hit = e.target.closest('.wc-trend-hit');
        if (!hit) return;
        const idx = Number(hit.getAttribute('data-tidx'));
        if (isFinite(idx) && idx >= 0 && idx < series.items.length) {
          updateTrendHover(idx);
        }
      });
      trendWrap.addEventListener('pointerleave', function () {
        updateTrendHover(-1);
      });
    }
  }

  /* ---------- 高定艺术海报：查找实况热力画布 & 兜底极简等高线点阵绘制 ---------- */
  function findLiveHeatmapCanvas(opts) {
    const candidates = [];
    if (opts && opts.canvas && typeof opts.canvas.getContext === 'function') {
      candidates.push(opts.canvas);
    }
    if (typeof window !== 'undefined' && window.Heatmap && typeof window.Heatmap.getCanvas === 'function') {
      try {
        const hcv = window.Heatmap.getCanvas();
        if (hcv && typeof hcv.getContext === 'function') candidates.push(hcv);
      } catch (e) { /* 忽略 */ }
    }
    const selectors = ['#statsCanvas', '#statsHeatCanvas', '#practiceCanvas', '#practiceHeatCanvas', 'canvas.heat-canvas'];
    for (let i = 0; i < selectors.length; i++) {
      const el = document.querySelector(selectors[i]);
      if (el && typeof el.getContext === 'function') candidates.push(el);
    }
    for (let i = 0; i < candidates.length; i++) {
      const cv = candidates[i];
      if (cv.width > 8 && cv.height > 8) return cv;
    }
    return null;
  }

  function buildKeyFieldNodes() {
    const rows = (typeof KEY_ROWS !== 'undefined' && Array.isArray(KEY_ROWS) && KEY_ROWS.length === 3)
      ? KEY_ROWS
      : FALLBACK_KEY_ROWS;
    const ks = (typeof state !== 'undefined' && state && state.keys && typeof state.keys === 'object') ? state.keys : {};
    let totalN = 0;
    let maxN = 0;
    Object.keys(ks).forEach(function (k) {
      const n = Number(ks[k] && ks[k].n) || 0;
      totalN += n;
      if (n > maxN) maxN = n;
    });
    const hasRealKeys = totalN > 0;

    const nodes = [];
    const stepX = 0.0855;
    const rowStarts = [0.115, 0.140, 0.178];
    const rowYs = [0.22, 0.45, 0.68];
    for (let r = 0; r < rows.length; r++) {
      for (let c = 0; c < rows[r].length; c++) {
        const k = rows[r][c];
        const rec = ks[k];
        const n = rec ? (Number(rec.n) || 0) : 0;
        const val = hasRealKeys
          ? (maxN > 0 ? Math.pow(n / maxN, 0.72) : 0)
          : (CALIBRATION_WEIGHTS[k] || 0.15) * 0.65;
        nodes.push({
          k: k,
          label: k.toUpperCase(),
          x: rowStarts[r] + c * stepX,
          y: rowYs[r],
          w: 0.068,
          h: 0.16,
          n: n,
          val: clamp(val, 0, 1),
          lobes: null,
        });
      }
    }
    const spN = ks.space ? (Number(ks.space.n) || 0) : 0;
    const spVal = hasRealKeys
      ? (maxN > 0 ? Math.pow(spN / maxN, 0.72) : 0)
      : CALIBRATION_WEIGHTS.space * 0.55;
    nodes.push({
      k: 'space',
      label: 'SPACE',
      x: 0.48,
      y: 0.87,
      w: 0.36,
      h: 0.13,
      n: spN,
      val: clamp(spVal, 0, 1),
      lobes: [{ x: 0.35, y: 0.87 }, { x: 0.48, y: 0.87 }, { x: 0.61, y: 0.87 }],
    });

    return { nodes: nodes, totalN: totalN, hasRealKeys: hasRealKeys };
  }

  function evalKeyField(nx, ny, nodes) {
    const coreInv = 1 / (2 * 0.078 * 0.078);
    const haloInv = 1 / (2 * 0.185 * 0.185);
    let sum = 0;
    for (let i = 0; i < nodes.length; i++) {
      const nd = nodes[i];
      if (nd.val <= 0.001) continue;
      if (nd.lobes) {
        let best = 0;
        for (let j = 0; j < nd.lobes.length; j++) {
          const dx = nx - nd.lobes[j].x;
          const dy = (ny - nd.lobes[j].y) * 0.55;
          const d2 = dx * dx + dy * dy;
          const g = Math.exp(-d2 * coreInv) * 0.72 + Math.exp(-d2 * haloInv) * 0.28;
          if (g > best) best = g;
        }
        sum += nd.val * best;
      } else {
        const dx = nx - nd.x;
        const dy = (ny - nd.y) * 0.55;
        const d2 = dx * dx + dy * dy;
        sum += nd.val * (Math.exp(-d2 * coreInv) * 0.74 + Math.exp(-d2 * haloInv) * 0.26);
      }
    }
    return clamp(sum / 1.42, 0, 1);
  }

  function drawRoundedRectPath(ctx, x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }

  /* 兜底绘制：极简瑞士等高线 + 点阵键位艺术图（零外部资源、100% 无污染） */
  function drawFallbackKeyfieldArt(ctx, box, tokens) {
    const field = buildKeyFieldNodes();
    const nodes = field.nodes;

    ctx.save();
    ctx.beginPath();
    ctx.rect(box.x, box.y, box.w, box.h);
    ctx.clip();

    // 1) 标量场网格采样（用于等高线 Marching Squares + 点阵调制）
    const cols = 48;
    const rows = 20;
    const grid = new Float32Array((cols + 1) * (rows + 1));
    for (let gy = 0; gy <= rows; gy++) {
      const ny = gy / rows;
      for (let gx = 0; gx <= cols; gx++) {
        const nx = gx / cols;
        grid[gy * (cols + 1) + gx] = evalKeyField(nx, ny, nodes);
      }
    }

    // 2) 极细点阵背景场（按局部热度调制点径与透明度）
    for (let gy = 1; gy < rows; gy++) {
      for (let gx = 1; gx < cols; gx++) {
        const v = grid[gy * (cols + 1) + gx];
        const px = box.x + (gx / cols) * box.w;
        const py = box.y + (gy / rows) * box.h;
        const rDot = 0.65 + v * 1.65;
        ctx.fillStyle = v > 0.22
          ? rgbCss(tokens.brandRgb, 0.12 + v * 0.42)
          : rgbCss(tokens.mutedRgb, tokens.isDark ? 0.20 : 0.18);
        ctx.beginPath();
        ctx.arc(px, py, rDot, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 3) 数学等高线（Marching Squares 4 层清晰细线）
    const levels = [0.22, 0.40, 0.58, 0.76];
    const interp = function (v1, v2, lv) {
      const d = v2 - v1;
      return Math.abs(d) < 1e-6 ? 0.5 : clamp((lv - v1) / d, 0, 1);
    };
    for (let li = 0; li < levels.length; li++) {
      const lv = levels[li];
      ctx.beginPath();
      ctx.strokeStyle = rgbCss(tokens.brandRgb, 0.24 + li * 0.18);
      ctx.lineWidth = li === levels.length - 1 ? 1.35 : 0.85;

      for (let gy = 0; gy < rows; gy++) {
        for (let gx = 0; gx < cols; gx++) {
          const tl = grid[gy * (cols + 1) + gx];
          const tr = grid[gy * (cols + 1) + gx + 1];
          const br = grid[(gy + 1) * (cols + 1) + gx + 1];
          const bl = grid[(gy + 1) * (cols + 1) + gx];
          const segs = [];
          if ((tl >= lv) !== (tr >= lv)) segs.push([gx + interp(tl, tr, lv), gy]);
          if ((tr >= lv) !== (br >= lv)) segs.push([gx + 1, gy + interp(tr, br, lv)]);
          if ((bl >= lv) !== (br >= lv)) segs.push([gx + interp(bl, br, lv), gy + 1]);
          if ((tl >= lv) !== (bl >= lv)) segs.push([gx, gy + interp(tl, bl, lv)]);
          if (segs.length >= 2) {
            ctx.moveTo(box.x + (segs[0][0] / cols) * box.w, box.y + (segs[0][1] / rows) * box.h);
            ctx.lineTo(box.x + (segs[1][0] / cols) * box.w, box.y + (segs[1][1] / rows) * box.h);
          }
          if (segs.length === 4) {
            ctx.moveTo(box.x + (segs[2][0] / cols) * box.w, box.y + (segs[2][1] / rows) * box.h);
            ctx.lineTo(box.x + (segs[3][0] / cols) * box.w, box.y + (segs[3][1] / rows) * box.h);
          }
        }
      }
      ctx.stroke();
    }

    // 4) 极简键帽坐标轮廓与字体印记
    for (let i = 0; i < nodes.length; i++) {
      const nd = nodes[i];
      const kw = nd.w * box.w;
      const kh = nd.h * box.h;
      const kx = box.x + nd.x * box.w - kw / 2;
      const ky = box.y + nd.y * box.h - kh / 2;
      const hot = field.hasRealKeys && nd.val >= 0.48;

      drawRoundedRectPath(ctx, kx, ky, kw, kh, 3.5);
      const keyFillRgb = hot
        ? mixRgb(tokens.panelRgb, tokens.brandRgb, tokens.isDark ? 0.28 : 0.15)
        : tokens.panelRgb;
      ctx.fillStyle = rgbCss(keyFillRgb, 0.92);
      ctx.fill();
      ctx.lineWidth = hot ? 1.15 : 0.75;
      ctx.strokeStyle = hot
        ? rgbCss(tokens.brandRgb, 0.88)
        : rgbCss(tokens.lineRgb, 0.95);
      ctx.stroke();

      ctx.fillStyle = hot ? tokens.brand : (nd.val > 0.12 ? tokens.text : tokens.muted);
      ctx.font = (hot ? '700 ' : '600 ') + (nd.k === 'space' ? 8.5 : 10) + 'px ' + tokens.mono;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(nd.label, kx + kw / 2, ky + kh / 2 + 0.5);
    }

    ctx.restore();
    return field;
  }

  /* ---------- 高定瑞士展览海报离屏 Canvas 合成器 ---------- */
  function renderPosterCanvas(orientation, sourceMode, customOpts) {
    const opts = customOpts || {};
    const tokens = readThemeTokens();
    const isLandscape = orientation === 'landscape';
    const dpr = 2;
    const W = isLandscape ? 600 : 540;
    const H = isLandscape ? 450 : 720;

    const canvas = document.createElement('canvas');
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);

    // 读取今日与历史战绩数据
    const targetDate = parseDateKey(opts.date) || localTodayDate();
    const targetKey = formatDateKey(targetDate);
    const dailyMap = readDailyRecords();
    const todayRec = dailyMap[targetKey] || null;
    const todayM = dayMetrics(todayRec);
    const streaks = computeStreaks(dailyMap, targetDate);
    const mastery = readMasterySummary();
    const imprints = readImprintWords(isLandscape ? 4 : 5);
    const trend14 = buildTrendSeries(dailyMap, targetDate, isLandscape ? 10 : 14);

    // 决定中央画布来源
    const liveCanvas = sourceMode === 'fallback' ? null : findLiveHeatmapCanvas(opts);
    let usedLiveCanvas = false;

    const fontSans = '-apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Helvetica Neue", system-ui, sans-serif';
    const fontMono = tokens.mono;

    // 1) 纸面背景与精致画框
    ctx.fillStyle = tokens.bg;
    ctx.fillRect(0, 0, W, H);

    const pad = isLandscape ? 28 : 34;
    // 内页展板底色
    drawRoundedRectPath(ctx, pad - 10, pad - 10, W - (pad - 10) * 2, H - (pad - 10) * 2, 6);
    ctx.fillStyle = tokens.panel;
    ctx.fill();
    ctx.strokeStyle = tokens.line;
    ctx.lineWidth = 0.85;
    ctx.stroke();

    // 四角细微瑞士印刷裁切标记
    const drawCropMarks = function (rx, ry, rw, rh) {
      const m = 5;
      ctx.strokeStyle = rgbCss(tokens.mutedRgb, 0.45);
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      // TL
      ctx.moveTo(rx - m, ry); ctx.lineTo(rx + m, ry);
      ctx.moveTo(rx, ry - m); ctx.lineTo(rx, ry + m);
      // TR
      ctx.moveTo(rx + rw - m, ry); ctx.lineTo(rx + rw + m, ry);
      ctx.moveTo(rx + rw, ry - m); ctx.lineTo(rx + rw, ry + m);
      // BL
      ctx.moveTo(rx - m, ry + rh); ctx.lineTo(rx + m, ry + rh);
      ctx.moveTo(rx, ry + rh - m); ctx.lineTo(rx, ry + rh + m);
      // BR
      ctx.moveTo(rx + rw - m, ry + rh); ctx.lineTo(rx + rw + m, ry + rh);
      ctx.moveTo(rx + rw, ry + rh - m); ctx.lineTo(rx + rw, ry + rh + m);
      ctx.stroke();
    };

    const innerX = pad + 4;
    const innerW = W - innerX * 2;

    // 2) 顶部瑞士展览标题栏
    const headY = pad + 4;
    // 顶部信号色细条 + 基准线
    ctx.fillStyle = tokens.brand;
    ctx.fillRect(innerX, headY, 26, 3);
    ctx.fillStyle = tokens.line;
    ctx.fillRect(innerX + 32, headY + 1, innerW - 32, 0.9);

    // 左侧 WORDCLACK 主标题
    ctx.fillStyle = tokens.text;
    ctx.font = '800 ' + (isLandscape ? 24 : 28) + 'px ' + fontSans;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText('WORDCLACK', innerX, headY + 12);

    ctx.fillStyle = tokens.muted;
    ctx.font = '600 9.5px ' + fontMono;
    ctx.fillText('DAILY KEYSTROKE EXHIBITION · NO.' + String(dayOfYear(targetDate)).padStart(3, '0'), innerX, headY + (isLandscape ? 41 : 46));

    // 先判断画布区域坐标
    const artTop = isLandscape ? headY + 62 : headY + 72;
    const artH = isLandscape ? 196 : 292;
    const artBox = { x: innerX, y: artTop, w: innerW, h: artH };

    // 3) 中央展框与核心热力艺术画布
    ctx.fillStyle = tokens.panel2;
    ctx.fillRect(artBox.x, artBox.y, artBox.w, artBox.h);
    ctx.strokeStyle = tokens.line;
    ctx.lineWidth = 0.9;
    ctx.strokeRect(artBox.x, artBox.y, artBox.w, artBox.h);
    drawCropMarks(artBox.x, artBox.y, artBox.w, artBox.h);

    const artInnerPadX = isLandscape ? 18 : 16;
    const artInnerPadTop = 28;
    const artInnerPadBottom = 18;
    const drawBox = {
      x: artBox.x + artInnerPadX,
      y: artBox.y + artInnerPadTop,
      w: artBox.w - artInnerPadX * 2,
      h: artBox.h - artInnerPadTop - artInnerPadBottom,
    };

    let fallbackInfo = null;
    if (liveCanvas) {
      try {
        // 保持宽高比 contain 居中绘制实况热力画布
        const srcAspect = liveCanvas.width / liveCanvas.height;
        const dstAspect = drawBox.w / drawBox.h;
        let dw = drawBox.w, dh = drawBox.h;
        if (srcAspect > dstAspect) {
          dh = drawBox.w / srcAspect;
        } else {
          dw = drawBox.h * srcAspect;
        }
        const dx = drawBox.x + (drawBox.w - dw) / 2;
        const dy = drawBox.y + (drawBox.h - dh) / 2;
        ctx.save();
        drawRoundedRectPath(ctx, dx, dy, dw, dh, 4);
        ctx.clip();
        ctx.drawImage(liveCanvas, dx, dy, dw, dh);
        ctx.restore();
        // 校验未被污染（若外部传入跨域污染画布，立即退回程序化兜底）
        canvas.toDataURL('image/png');
        usedLiveCanvas = true;
      } catch (err) {
        usedLiveCanvas = false;
        ctx.fillStyle = tokens.panel2;
        ctx.fillRect(artBox.x + 1, artBox.y + 1, artBox.w - 2, artBox.h - 2);
      }
    }

    if (!usedLiveCanvas) {
      // 保持优雅的键盘黄金比例（~2.45:1）居中绘制等高线+点阵艺术图
      const targetAspect = 2.45;
      let fw = drawBox.w;
      let fh = fw / targetAspect;
      if (fh > drawBox.h) {
        fh = drawBox.h;
        fw = fh * targetAspect;
      }
      const fBox = {
        x: drawBox.x + (drawBox.w - fw) / 2,
        y: drawBox.y + (drawBox.h - fh) / 2,
        w: fw,
        h: fh,
      };
      fallbackInfo = drawFallbackKeyfieldArt(ctx, fBox, tokens);
    }

    // 皮肤与装置名标签（顶部右侧印章 + 展框微注）
    const metaNames = detectSkinAndDeviceLabel(tokens, usedLiveCanvas, opts);

    // 右上角瑞士日期印章
    const stampW = isLandscape ? 154 : 148;
    const stampH = isLandscape ? 42 : 46;
    const stampX = innerX + innerW - stampW;
    const stampY = headY + 11;
    ctx.strokeStyle = tokens.brand;
    ctx.lineWidth = 1.1;
    ctx.strokeRect(stampX, stampY, stampW, stampH);
    ctx.fillStyle = tokens.brand;
    ctx.fillRect(stampX, stampY, 4, stampH);

    ctx.fillStyle = tokens.text;
    ctx.font = '700 ' + (isLandscape ? 13 : 13.5) + 'px ' + fontMono;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillText(targetKey.replace(/-/g, '.') + ' ' + WEEKDAY_EN[targetDate.getDay()], stampX + stampW - 8, stampY + 7);

    ctx.fillStyle = tokens.muted;
    ctx.font = '600 9.5px ' + fontSans;
    ctx.fillText(metaNames.skin + ' · ' + metaNames.device, stampX + stampW - 8, stampY + (isLandscape ? 25 : 27), stampW - 18);

    // 展框顶部微排印说明
    ctx.fillStyle = tokens.muted;
    ctx.font = '600 8.5px ' + fontMono;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText('FIG. 01 — ' + (usedLiveCanvas ? 'LIVE HEATMAP CAPTURE' : (fallbackInfo && fallbackInfo.hasRealKeys ? 'KEYSTROKE CONTOUR MATRIX' : 'CALIBRATION KEYFIELD')), artBox.x + 12, artBox.y + 10);

    const keyTot = (typeof keyTotals === 'function') ? keyTotals() : { n: fallbackInfo ? fallbackInfo.totalN : 0 };
    ctx.textAlign = 'right';
    ctx.fillText((keyTot.n > 0 ? keyTot.n + ' KEYS' : 'STANDBY') + ' · ' + metaNames.device, artBox.x + artBox.w - 12, artBox.y + 10);

    // 4) 下半部今日战绩数据区
    const kpiMetrics = [
      {
        label: '今日词数',
        val: String(todayM.n),
        sub: todayM.ms >= 1000 ? '用时 ' + formatDurationCompact(todayM.ms) : (todayM.n > 0 ? '已完成练习' : '待开启今日'),
        accent: true,
      },
      {
        label: '今日正确率',
        val: todayM.acc == null ? '—' : (todayM.acc % 1 === 0 ? todayM.acc.toFixed(0) : todayM.acc.toFixed(1)) + '%',
        sub: todayM.wpm != null ? (todayM.wpmExact ? todayM.wpm + ' WPM' : '~' + todayM.wpm + ' WPM') : '一次答对率',
        accent: false,
      },
      {
        label: '累计掌握',
        val: String(mastery.mastered),
        sub: mastery.total > 0 ? '共 ' + mastery.total + ' 词' : '词库记录',
        accent: false,
      },
      {
        label: '连续打卡',
        val: streaks.current + '天',
        sub: '最长 ' + streaks.longest + ' 天',
        accent: streaks.current > 0,
      },
    ];

    if (!isLandscape) {
      // 竖版：4 列大数字网格 + 14 天节奏微条 + 词迹印记
      const dataY = artBox.y + artBox.h + 24;
      ctx.fillStyle = tokens.line;
      ctx.fillRect(innerX, dataY, innerW, 0.9);

      const colW = innerW / 4;
      const cellTop = dataY + 16;
      for (let i = 0; i < kpiMetrics.length; i++) {
        const km = kpiMetrics[i];
        const cx = innerX + i * colW;
        if (i > 0) {
          ctx.fillStyle = tokens.line;
          ctx.fillRect(cx, cellTop + 2, 0.8, 66);
        }
        const tx = cx + (i === 0 ? 0 : 12);
        ctx.fillStyle = tokens.muted;
        ctx.font = '600 10px ' + fontSans;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText(km.label, tx, cellTop);

        ctx.fillStyle = km.accent ? tokens.brand : tokens.text;
        ctx.font = '700 28px ' + fontMono;
        ctx.fillText(km.val, tx, cellTop + 18, colW - 14);

        ctx.fillStyle = tokens.muted;
        ctx.font = '500 10px ' + fontSans;
        ctx.fillText(km.sub, tx, cellTop + 54, colW - 14);
      }

      // 14 天迷你节奏柱（极简瑞士编排）
      const sparkY = dataY + 104;
      ctx.fillStyle = tokens.line;
      ctx.fillRect(innerX, sparkY, innerW, 0.8);

      ctx.fillStyle = tokens.muted;
      ctx.font = '600 9px ' + fontMono;
      ctx.textAlign = 'left';
      ctx.fillText('14-DAY CADENCE', innerX, sparkY + 11);
      ctx.textAlign = 'right';
      ctx.fillText(trend14.totalN + ' WORDS · ' + trend14.activeDays + '/14 DAYS', innerX + innerW, sparkY + 11);

      const barBaseY = sparkY + 46;
      const barMaxH = 18;
      const maxS = Math.max(trend14.maxN, 1);
      const slotW = innerW / trend14.items.length;
      const bw = Math.max(4, slotW * 0.56);
      for (let i = 0; i < trend14.items.length; i++) {
        const it = trend14.items[i];
        const bx = innerX + i * slotW + (slotW - bw) / 2;
        const bh = it.n > 0 ? Math.max(3, (it.n / maxS) * barMaxH) : 2;
        ctx.fillStyle = it.n > 0
          ? (i === trend14.items.length - 1 ? tokens.brand : rgbCss(tokens.brandRgb, 0.58))
          : tokens.line;
        ctx.fillRect(bx, barBaseY - bh, bw, bh);
      }

      // 代表错词 / 高频词印记
      const impY = sparkY + 60;
      ctx.fillStyle = tokens.line;
      ctx.fillRect(innerX, impY, innerW, 0.8);

      ctx.fillStyle = tokens.muted;
      ctx.font = '600 9px ' + fontMono;
      ctx.textAlign = 'left';
      ctx.fillText('LEXICAL IMPRINT · 代表词迹', innerX, impY + 12);

      drawImprintStrip(ctx, imprints, innerX, impY + 30, innerW, tokens, fontMono);
    } else {
      // 横版：左 64% 四列 KPI + 右 36% 词迹与节奏微条
      const dataY = artBox.y + artBox.h + 16;
      ctx.fillStyle = tokens.line;
      ctx.fillRect(innerX, dataY, innerW, 0.85);

      const leftW = Math.floor(innerW * 0.63);
      const rightX = innerX + leftW + 16;
      const rightW = innerW - leftW - 16;
      const colW = leftW / 4;

      for (let i = 0; i < kpiMetrics.length; i++) {
        const km = kpiMetrics[i];
        const cx = innerX + i * colW;
        if (i > 0) {
          ctx.fillStyle = tokens.line;
          ctx.fillRect(cx, dataY + 14, 0.75, 58);
        }
        const tx = cx + (i === 0 ? 0 : 9);
        ctx.fillStyle = tokens.muted;
        ctx.font = '600 9.5px ' + fontSans;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText(km.label, tx, dataY + 14);

        ctx.fillStyle = km.accent ? tokens.brand : tokens.text;
        ctx.font = '700 22px ' + fontMono;
        ctx.fillText(km.val, tx, dataY + 31, colW - 12);

        ctx.fillStyle = tokens.muted;
        ctx.font = '500 9.5px ' + fontSans;
        ctx.fillText(km.sub, tx, dataY + 60, colW - 12);
      }

      // 竖分隔线
      ctx.fillStyle = tokens.line;
      ctx.fillRect(innerX + leftW + 6, dataY + 12, 0.9, 66);

      // 右侧词迹与 10 天节奏条
      ctx.fillStyle = tokens.muted;
      ctx.font = '600 8.5px ' + fontMono;
      ctx.textAlign = 'left';
      ctx.fillText('LEXICAL IMPRINT · 词迹', rightX, dataY + 14);

      drawImprintStrip(ctx, imprints, rightX, dataY + 29, rightW, tokens, fontMono);

      // 底部微型 10 天节奏柱
      const barBaseY = dataY + 76;
      const barMaxH = 14;
      const maxS = Math.max(trend14.maxN, 1);
      const slotW = rightW / trend14.items.length;
      const bw = Math.max(4, slotW * 0.56);
      for (let i = 0; i < trend14.items.length; i++) {
        const it = trend14.items[i];
        const bx = rightX + i * slotW + (slotW - bw) / 2;
        const bh = it.n > 0 ? Math.max(2.5, (it.n / maxS) * barMaxH) : 2;
        ctx.fillStyle = it.n > 0
          ? (i === trend14.items.length - 1 ? tokens.brand : rgbCss(tokens.brandRgb, 0.58))
          : tokens.line;
        ctx.fillRect(bx, barBaseY - bh, bw, bh);
      }
    }

    // 5) 末尾极简注脚
    const footY = H - pad - 18;
    ctx.fillStyle = tokens.line;
    ctx.fillRect(innerX, footY, innerW, 0.85);

    ctx.fillStyle = tokens.muted;
    ctx.font = '600 8.5px ' + fontMono;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText('WORDCLACK — TYPE TO REMEMBER', innerX, footY + 7);

    ctx.textAlign = 'right';
    ctx.fillText(targetDate.getFullYear() + ' · LOCAL ARCHIVE · ' + (W * dpr) + '×' + (H * dpr), innerX + innerW, footY + 7);

    return {
      canvas: canvas,
      width: W * dpr,
      height: H * dpr,
      usedLiveCanvas: usedLiveCanvas,
      hasLiveOption: !!findLiveHeatmapCanvas(opts),
      filename: 'wordclack-poster-' + targetKey + '-' + (isLandscape ? 'landscape' : 'portrait') + '.png',
    };
  }

  function drawImprintStrip(ctx, imprints, x, y, maxW, tokens, fontMono) {
    if (!imprints.length) {
      ctx.fillStyle = tokens.muted;
      ctx.font = '500 11px ' + fontMono;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText('FIRST IMPRESSION · READY TO CLACK', x, y + 4);
      return;
    }

    let cursorX = x;
    ctx.font = '600 11px ' + fontMono;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    for (let i = 0; i < imprints.length; i++) {
      const item = imprints[i];
      const label = item.word.length > 16 ? item.word.slice(0, 15) + '…' : item.word;
      const textW = ctx.measureText(label).width;
      const pillW = textW + 16;
      if (cursorX + pillW > x + maxW) {
        if (i === 0) {
          // 单个超长词兜底截断
          ctx.fillStyle = tokens.text;
          ctx.fillText(label, x, y + 11, maxW);
        }
        break;
      }
      drawRoundedRectPath(ctx, cursorX, y, pillW, 22, 4);
      ctx.fillStyle = item.tag === '错词'
        ? rgbCss(tokens.brandRgb, tokens.isDark ? 0.18 : 0.11)
        : tokens.panel2;
      ctx.fill();
      ctx.strokeStyle = item.tag === '错词'
        ? rgbCss(tokens.brandRgb, 0.55)
        : tokens.line;
      ctx.lineWidth = 0.8;
      ctx.stroke();

      ctx.fillStyle = item.tag === '错词' ? tokens.brand : tokens.text;
      ctx.fillText(label, cursorX + 8, y + 11.5);
      cursorX += pillW + 6;
    }
  }

  /* ---------- 兼容 file:// 与桌面浏览器的 PNG 下载 ---------- */
  function triggerPngDownload(canvas, filename) {
    const clickLink = function (href, revoke) {
      const a = document.createElement('a');
      a.href = href;
      a.download = filename;
      a.rel = 'noopener';
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      a.remove();
      if (revoke) {
        setTimeout(function () {
          try { URL.revokeObjectURL(href); } catch (e) { /* 忽略 */ }
        }, 2500);
      }
    };

    try {
      if (typeof canvas.toBlob === 'function') {
        canvas.toBlob(function (blob) {
          if (blob) {
            try {
              const url = URL.createObjectURL(blob);
              clickLink(url, true);
              notify('已下载海报：' + filename);
              return;
            } catch (e) { /* 退回 toDataURL */ }
          }
          try {
            clickLink(canvas.toDataURL('image/png'), false);
            notify('已下载海报：' + filename);
          } catch (err) {
            notify('海报导出失败：' + err.message);
          }
        }, 'image/png');
        return true;
      }
    } catch (e) { /* 退回 toDataURL */ }

    try {
      clickLink(canvas.toDataURL('image/png'), false);
      notify('已下载海报：' + filename);
      return true;
    } catch (err) {
      notify('海报导出失败：' + err.message);
      return false;
    }
  }

  /* ---------- 海报预览弹窗 ---------- */
  function closePosterOverlay() {
    if (posterState.overlay && posterState.overlay.parentNode) {
      posterState.overlay.parentNode.removeChild(posterState.overlay);
    }
    posterState.overlay = null;
    if (typeof session !== 'undefined' && session && session.state !== 'done' && typeof ghost !== 'undefined' && ghost) {
      try { ghost.focus({ preventScroll: true }); } catch (e) { /* 忽略 */ }
    }
  }

  function refreshPosterPreview() {
    if (!posterState.overlay || !posterState.overlay.isConnected) return;
    const tokens = readThemeTokens();
    posterState.overlay.style.setProperty('--wc-on-brand', tokens.onBrand);
    const res = renderPosterCanvas(posterState.orientation, posterState.source, posterState.opts);
    posterState.canvas = res.canvas;
    posterState.filename = res.filename;

    const img = posterState.overlay.querySelector('[data-role="poster-img"]');
    const meta = posterState.overlay.querySelector('[data-role="poster-meta"]');
    const srcSeg = posterState.overlay.querySelector('[data-role="poster-src-seg"]');

    if (img) {
      img.src = res.canvas.toDataURL('image/png');
      img.alt = 'wordclack 今日打字艺术海报 (' + res.width + '×' + res.height + ')';
    }
    if (meta) {
      meta.textContent = res.width + ' × ' + res.height + ' px · 2x PNG';
    }
    if (srcSeg) {
      srcSeg.style.display = res.hasLiveOption ? 'inline-flex' : 'none';
    }

    const orientBtns = posterState.overlay.querySelectorAll('[data-poster-orient]');
    for (let i = 0; i < orientBtns.length; i++) {
      orientBtns[i].classList.toggle('on', orientBtns[i].getAttribute('data-poster-orient') === posterState.orientation);
    }
    const srcBtns = posterState.overlay.querySelectorAll('[data-poster-src]');
    for (let i = 0; i < srcBtns.length; i++) {
      srcBtns[i].classList.toggle('on', srcBtns[i].getAttribute('data-poster-src') === posterState.source);
    }
  }

  function openPosterPreviewModal(opts) {
    ensureStyles();
    ensureThemeObserver();
    closePosterOverlay();

    posterState.opts = opts || {};
    posterState.orientation = opts && opts.orientation === 'landscape' ? 'landscape' : 'portrait';
    posterState.source = 'auto';

    const overlay = document.createElement('div');
    overlay.id = 'wcPosterOverlay';
    overlay.className = 'wc-poster-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', '今日打字艺术海报预览');

    overlay.innerHTML = '<div class="wc-poster-dialog">' +
      '<div class="wc-poster-head">' +
        '<div class="wc-poster-head-l">' +
          '<h3>今日打字艺术海报</h3>' +
          '<span class="wc-poster-meta" data-role="poster-meta"></span>' +
        '</div>' +
        '<button type="button" class="wc-poster-close" data-poster-close aria-label="关闭">✕</button>' +
      '</div>' +
      '<div class="wc-poster-bar">' +
        '<div class="wc-seg" role="tablist" aria-label="海报版式">' +
          '<button type="button" data-poster-orient="portrait" class="on">竖版 3:4（1080×1440）</button>' +
          '<button type="button" data-poster-orient="landscape">横版 4:3（1200×900）</button>' +
        '</div>' +
        '<div class="wc-seg" data-role="poster-src-seg" role="tablist" aria-label="中央图像">' +
          '<button type="button" data-poster-src="auto" class="on">当前热力画布</button>' +
          '<button type="button" data-poster-src="fallback">极简键位等高线</button>' +
        '</div>' +
      '</div>' +
      '<div class="wc-poster-stage">' +
        '<img class="wc-poster-img" data-role="poster-img" alt="今日打字艺术海报预览">' +
      '</div>' +
      '<div class="wc-poster-foot">' +
        '<span class="wc-poster-hint">配色自动跟随当前皮肤 · 纯本地离屏高清合成</span>' +
        '<div class="wc-poster-acts">' +
          '<button type="button" class="wc-btn" data-poster-close>关闭</button>' +
          '<button type="button" class="wc-btn primary" data-poster-download>下载 PNG 海报</button>' +
        '</div>' +
      '</div>' +
    '</div>';

    overlay.addEventListener('click', function (e) {
      if (e.target === overlay || e.target.closest('[data-poster-close]')) {
        closePosterOverlay();
        return;
      }
      const oBtn = e.target.closest('[data-poster-orient]');
      if (oBtn) {
        posterState.orientation = oBtn.getAttribute('data-poster-orient') === 'landscape' ? 'landscape' : 'portrait';
        refreshPosterPreview();
        return;
      }
      const sBtn = e.target.closest('[data-poster-src]');
      if (sBtn) {
        posterState.source = sBtn.getAttribute('data-poster-src') === 'fallback' ? 'fallback' : 'auto';
        refreshPosterPreview();
        return;
      }
      if (e.target.closest('[data-poster-download]')) {
        if (posterState.canvas) {
          triggerPngDownload(posterState.canvas, posterState.filename || 'wordclack-poster.png');
        }
      }
    });

    document.body.appendChild(overlay);
    posterState.overlay = overlay;
    refreshPosterPreview();

    return {
      canvas: posterState.canvas,
      filename: posterState.filename,
      close: closePosterOverlay,
    };
  }

  /* ---------- 对外接口 2：exportArtPosterPNG(opts) ---------- */
  function exportArtPosterPNG(opts) {
    const cfg = opts && typeof opts === 'object' ? opts : {};
    if (cfg.preview === false || cfg.directDownload === true) {
      const orientation = cfg.orientation === 'landscape' ? 'landscape' : 'portrait';
      const res = renderPosterCanvas(orientation, cfg.source === 'fallback' ? 'fallback' : 'auto', cfg);
      triggerPngDownload(res.canvas, res.filename);
      return res;
    }
    return openPosterPreviewModal(cfg);
  }

  /* ---------- 主题 / 皮肤变更自动同步（含 Esc 关闭弹窗） ---------- */
  let _observerBound = false;
  let _refreshRaf = 0;
  function ensureThemeObserver() {
    if (_observerBound) return;
    _observerBound = true;

    const scheduleRefresh = function () {
      if (_refreshRaf) cancelAnimationFrame(_refreshRaf);
      _refreshRaf = requestAnimationFrame(function () {
        _refreshRaf = 0;
        if (uiState.lastContainer && uiState.lastContainer.isConnected) {
          renderDailyCharts(uiState.lastContainer, uiState.lastOpts);
        }
        if (posterState.overlay && posterState.overlay.isConnected) {
          refreshPosterPreview();
        }
      });
    };

    if (typeof MutationObserver === 'function') {
      const mo = new MutationObserver(scheduleRefresh);
      mo.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-theme', 'data-skin', 'class', 'style'],
      });
    }

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && posterState.overlay && posterState.overlay.isConnected) {
        e.preventDefault();
        e.stopPropagation();
        closePosterOverlay();
      }
    }, true);
  }

  return {
    renderDailyCharts: renderDailyCharts,
    exportArtPosterPNG: exportArtPosterPNG,
  };
})();

function renderDailyCharts(containerEl, opts) {
  return _WCPosterModule.renderDailyCharts(containerEl, opts);
}

function exportArtPosterPNG(opts) {
  return _WCPosterModule.exportArtPosterPNG(opts);
}

if (typeof window !== 'undefined') {
  window.renderDailyCharts = renderDailyCharts;
  window.exportArtPosterPNG = exportArtPosterPNG;
}
