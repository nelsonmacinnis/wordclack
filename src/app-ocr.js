/* ============================================================
 * 打字背单词 · 拍照 / 截图视觉大模型抽词入库（BYOK）
 * - 内部状态完全封装在闭包内，仅对外暴露 openOcrModal。
 * - API 配置独立存入 localStorage['dazi-vocab-ocr-cfg-v1']，
 *   严禁写入 state，确保「导出全部备份 JSON」绝不包含任何 API Key。
 * - 识别结果清洗去重后直接复用 openCandidateModal(chapters, target)。
 * ============================================================ */

const openOcrModal = (() => {
  const CFG_KEY = 'dazi-vocab-ocr-cfg-v1';
  const MAX_EDGE = 1600;
  const JPEG_QUALITY = 0.85;
  const REQ_TIMEOUT_MS = 90000;

  const PRESETS = [
    {
      id: 'openai',
      name: 'OpenAI 兼容接口',
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4o-mini',
      needKey: true,
      note: '支持 OpenAI、OpenRouter、阿里云百炼、硅基流动等任意 OpenAI 兼容视觉接口。',
    },
    {
      id: 'gemini',
      name: 'Gemini（OpenAI 兼容端点）',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
      model: 'gemini-2.5-flash',
      needKey: true,
      note: 'Google AI Studio OpenAI 兼容端点，填入 Gemini API Key 即可直连。',
    },
    {
      id: 'ollama-qwen',
      name: '本机 Ollama · qwen2.5vl',
      baseUrl: 'http://localhost:11434/v1',
      model: 'qwen2.5vl',
      needKey: false,
      note: '本机运行无需 Key。若浏览器报 CORS 拦截，请用 OLLAMA_ORIGINS="*" 启动 Ollama。',
    },
    {
      id: 'ollama-llava',
      name: '本机 Ollama · llava',
      baseUrl: 'http://localhost:11434/v1',
      model: 'llava',
      needKey: false,
      note: '本机运行无需 Key。若浏览器报 CORS 拦截，请用 OLLAMA_ORIGINS="*" 启动 Ollama。',
    },
    {
      id: 'custom',
      name: '自定义端点',
      baseUrl: '',
      model: '',
      needKey: true,
      note: '填入任意支持图片输入的 OpenAI 兼容 /v1 接口地址与视觉模型名。',
    },
  ];

  const SCENES = [
    {
      id: 'vocab',
      icon: '📖',
      name: '书页 / 词表截图',
      desc: '带释义的词汇书、讲义或 App 词表，精准抽取词条',
      chapterPrefix: '拍照导入 · 词表',
      systemPrompt:
        '你是专业的英语词汇录入助手。请从用户提供的词表、书页或学习软件截图中提取所有英语词条，忽略页眉、页码、按钮、状态栏与无关装饰文字。' +
        '只输出严格合法的 JSON 对象，不要输出多余说明。格式如下：\n' +
        '{"chapter":"若图中有明确章节或标题则填，否则为空字符串","words":[{"word":"英文单词或词组（若有英美拼写变体用 / 分隔，如 jeopardise/jeopardize）","pos":"词性如 n. / v. / adj.，无则留空","meaning":"中文释义，尽量忠实于原图","example":"原图中的英文例句，无则留空","uncertain":false}]}',
      userPrompt:
        '请识别这张书页或词表截图中的全部英语词条，提取 word、pos、meaning、example 字段。若某条释义或拼写模糊不清，将 uncertain 设为 true。只返回 JSON。',
    },
    {
      id: 'article',
      icon: '📄',
      name: '英文段落 / 文章',
      desc: '自动挑出生词并补全词性释义（本地词库优先）',
      chapterPrefix: '拍照导入 · 阅读生词',
      systemPrompt:
        '你是专业的英语阅读精读助手。请从用户提供的纯英文段落或文章截图中，挑选出有学习价值的核心词汇或实用词组（自动跳过 the/and/is/have/good 等基础高频功能词），统一还原为词典原形（lemma），补全常见词性与简洁准确的中文释义，并从原文截取包含该词的短句作为 example。' +
        '只输出严格合法的 JSON 对象，不要输出多余说明。格式如下：\n' +
        '{"chapter":"若图中有文章标题则简短概括，否则为空字符串","words":[{"word":"词典原形单词或短语","pos":"词性如 n. / v. / adj. / phr.","meaning":"简洁中文释义","example":"包含该词的原文短句","uncertain":false}]}',
      userPrompt:
        '请从这张英文段落/文章截图中挑出值得记忆的生词（一般 5–30 个），还原词典原形并补全词性、中文释义及原文例句。只返回 JSON。',
    },
    {
      id: 'handwriting',
      icon: '✍️',
      name: '手写错词本',
      desc: '容错识别手写拼写、连笔与中英混写笔记',
      chapterPrefix: '拍照导入 · 手写错词',
      systemPrompt:
        '你是擅长识别手写英语笔记与错词本的专家。照片可能包含连笔、倾斜、阴影、涂改或中英混写。' +
        '请忽略被划掉/涂掉的内容；对易混淆的手写字母（如 rn/m、cl/d、l/i/1、u/v、a/o）结合英语拼写常识做容错纠正；优先保留手写标注的中文释义；若只写了英文单词未写释义，可补充简洁中文释义并将 modelFilled 设为 true；若个别单词或释义字迹过于潦草无法完全确定，请保留最可能的结果并将 uncertain 设为 true。' +
        '只输出严格合法的 JSON 对象，不要输出多余说明。格式如下：\n' +
        '{"chapter":"若本页顶部有手写标题或日期则填，否则为空字符串","words":[{"word":"纠正后的英文单词或词组","pos":"词性，无则留空","meaning":"中文释义","example":"手写例句或搭配，无则留空","uncertain":false,"modelFilled":false}]}',
      userPrompt:
        '请识别这张手写错词本照片中的英语词条与中文注释，做好手写拼写容错，字迹存疑项标记 uncertain: true，模型代补释义标记 modelFilled: true。只返回 JSON。',
    },
  ];

  /* ---------- 闭包内私有状态（绝不写入全局 state） ---------- */
  const mem = {
    sceneId: 'vocab',
    target: 'new',
    chapterName: '',
    image: null, // { dataUrl, origW, origH, outW, outH, origBytes, outBytes, name }
    busy: false,
    abortCtrl: null,
    timerId: 0,
    startedAt: 0,
    reqSeq: 0,
    cfgOpen: null, // null 表示按是否缺 Key 自动决定
    showKey: false,
    msg: null, // { type: 'err'|'info', text: '', raw: '' }
  };

  /* ---------- 注入极简独立样式（不改 src/style.css） ---------- */
  let styleInjected = false;
  function ensureStyles() {
    if (styleInjected || $('#ocr-style')) { styleInjected = true; return; }
    const css = [
      '.modal:has(.ocr-wrap){max-width:680px;padding-bottom:0}',
      '.modal:has(table.cand){max-width:min(820px,94vw)}',
      '.ocr-wrap{display:flex;flex-direction:column;gap:10px}',
      '.ocr-wrap h3{margin-bottom:2px}',
      '.ocr-scenes{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}',
      '.ocr-scene{text-align:left;border:1px solid var(--line,#e5e7eb);background:var(--panel-2,#fafbfc);border-radius:11px;padding:8px 10px;display:flex;flex-direction:column;gap:2px;transition:border-color .15s,background .15s}',
      '.ocr-scene:hover{border-color:var(--brand,#3b6cf6)}',
      '.ocr-scene.on{border-color:var(--brand,#3b6cf6);background:var(--brand-soft,#e8effe)}',
      '.ocr-scene b{font-size:13px;display:flex;align-items:center;gap:4px}',
      '.ocr-scene.on b{color:var(--brand,#3b6cf6)}',
      '.ocr-scene small{font-size:11.5px;color:var(--muted,#6b7280);line-height:1.35}',
      '.ocr-drop{border:1.5px dashed var(--line,#e5e7eb);border-radius:12px;background:var(--panel-2,#fafbfc);padding:12px 14px;text-align:center;transition:border-color .15s,background .15s}',
      '.ocr-drop.dragover{border-color:var(--brand,#3b6cf6);background:var(--brand-soft,#e8effe)}',
      '.ocr-drop-title{font-size:13.5px;font-weight:600;margin-bottom:8px}',
      '.ocr-drop-acts{display:flex;gap:8px;justify-content:center;flex-wrap:wrap;margin-bottom:6px}',
      '.ocr-drop-sub{font-size:11.5px;color:var(--muted,#6b7280)}',
      '.ocr-preview{display:flex;gap:12px;align-items:center;text-align:left;flex-wrap:wrap}',
      '.ocr-thumb{width:116px;height:80px;object-fit:contain;border-radius:8px;border:1px solid var(--line,#e5e7eb);background:var(--panel,#fff);flex-shrink:0}',
      '.ocr-meta{flex:1;min-width:180px;display:flex;flex-direction:column;gap:5px}',
      '.ocr-meta-name{font-size:13px;font-weight:600;word-break:break-all}',
      '.ocr-meta-info{font-size:12px;color:var(--muted,#6b7280);font-variant-numeric:tabular-nums}',
      '.ocr-meta-acts{display:flex;gap:6px;flex-wrap:wrap;margin-top:2px}',
      '.ocr-dest{display:flex;flex-direction:column;gap:8px}',
      '.ocr-dest .radio-row{margin-bottom:0}',
      '.ocr-cfg{border:1px solid var(--line,#e5e7eb);border-radius:12px;background:var(--panel-2,#fafbfc);overflow:hidden}',
      '.ocr-cfg-head{width:100%;border:0;background:transparent;padding:9px 12px;display:flex;align-items:center;gap:8px;font-size:13px;font-weight:600;text-align:left}',
      '.ocr-cfg-head:hover{background:color-mix(in srgb,var(--brand,#3b6cf6) 6%,transparent)}',
      '.ocr-cfg-summary{color:var(--muted,#6b7280);font-weight:400;font-size:12px;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.ocr-cfg-body{padding:2px 12px 12px;border-top:1px solid var(--line-2,#eef0f3);display:flex;flex-direction:column;gap:9px}',
      '.ocr-cfg-body label.f{margin-bottom:0}',
      '.ocr-wrap input[type=password],.ocr-wrap input[type=url]{width:100%;padding:8px 10px;border-radius:10px;border:1px solid var(--line,#e5e7eb);background:var(--panel,#fff);outline:none}',
      '.ocr-cfg-body input[type=text],.ocr-cfg-body select{background:var(--panel,#fff)}',
      '.ocr-key-row{display:flex;gap:6px;align-items:center}',
      '.ocr-key-row input{flex:1;min-width:0;font-family:var(--mono,monospace);font-size:12.5px}',
      '.ocr-sec-note{font-size:11.5px;color:var(--muted,#6b7280);line-height:1.5;padding:7px 9px;border-radius:8px;background:var(--panel,#fff);border:1px solid var(--line-2,#eef0f3)}',
      '.ocr-sec-note code{font-family:var(--mono,monospace);font-size:11px}',
      '.ocr-msg{border-radius:10px;padding:10px 12px;font-size:12.5px;line-height:1.55}',
      '.ocr-msg.err{background:var(--bad-soft,#fdecec);color:var(--bad,#dc2626);border:1px solid color-mix(in srgb,var(--bad,#dc2626) 28%,transparent)}',
      '.ocr-msg.info{background:var(--brand-soft,#e8effe);color:var(--brand,#3b6cf6);border:1px solid color-mix(in srgb,var(--brand,#3b6cf6) 28%,transparent);display:flex;align-items:center;gap:10px}',
      '.ocr-spin{width:14px;height:14px;border:2px solid currentColor;border-right-color:transparent;border-radius:50%;display:inline-block;animation:ocrSpin .75s linear infinite;flex-shrink:0}',
      '@keyframes ocrSpin{to{transform:rotate(360deg)}}',
      '.ocr-raw{margin-top:8px}',
      '.ocr-raw summary{cursor:pointer;font-size:12px;opacity:.9}',
      '.ocr-raw pre{margin:6px 0 0;padding:8px;border-radius:8px;background:var(--panel,#fff);color:var(--text,#1b1f24);border:1px solid var(--line,#e5e7eb);font-family:var(--mono,monospace);font-size:11.5px;white-space:pre-wrap;word-break:break-all;max-height:140px;overflow:auto}',
      '.ocr-wrap .foot{position:sticky;bottom:0;background:var(--panel,#fff);padding:12px 0 18px;margin-top:2px;border-top:1px solid var(--line-2,#eef0f3);z-index:2}',
      '.ocr-foot-tip{font-size:12px;color:var(--muted,#6b7280);margin-right:auto;align-self:center}',
      '@media (max-width:640px){.ocr-scenes{grid-template-columns:1fr}.ocr-thumb{width:100%;height:130px}}',
    ].join('');
    const el = document.createElement('style');
    el.id = 'ocr-style';
    el.textContent = css;
    document.head.appendChild(el);
    styleInjected = true;
  }

  /* ---------- 凭据强隔离读写（仅 localStorage[CFG_KEY]） ---------- */
  function defaultCfg() {
    const p = PRESETS[0];
    return { preset: p.id, baseUrl: p.baseUrl, apiKey: '', model: p.model };
  }
  function loadCfg() {
    const def = defaultCfg();
    try {
      const raw = JSON.parse(localStorage.getItem(CFG_KEY) || 'null');
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return def;
      const preset = typeof raw.preset === 'string' && PRESETS.some((p) => p.id === raw.preset) ? raw.preset : def.preset;
      return {
        preset: preset,
        baseUrl: typeof raw.baseUrl === 'string' ? raw.baseUrl : def.baseUrl,
        apiKey: typeof raw.apiKey === 'string' ? raw.apiKey : '',
        model: typeof raw.model === 'string' ? raw.model : def.model,
      };
    } catch (e) {
      return def;
    }
  }
  function saveCfg(cfg) {
    const payload = {
      preset: cfg.preset || 'openai',
      baseUrl: String(cfg.baseUrl || '').trim(),
      model: String(cfg.model || '').trim(),
    };
    const key = String(cfg.apiKey || '').trim();
    if (key) payload.apiKey = key;
    try {
      localStorage.setItem(CFG_KEY, JSON.stringify(payload));
    } catch (e) {
      toast('本地存储写入失败，可能空间已满');
    }
  }
  function clearLocalKey() {
    const cfg = loadCfg();
    cfg.apiKey = '';
    saveCfg(cfg);
    mem.showKey = false;
    return cfg;
  }

  /* ---------- 辅助工具 ---------- */
  function isOcrActive() {
    return modalOpen() && !!$('#ocrRoot');
  }
  function getPreset(id) {
    return PRESETS.find((p) => p.id === id) || PRESETS[0];
  }
  function getScene(id) {
    return SCENES.find((s) => s.id === id) || SCENES[0];
  }
  function fmtBytes(bytes) {
    if (!bytes || bytes <= 0) return '0 KB';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(bytes < 10240 ? 1 : 0) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
  }
  function isLocalEndpoint(baseUrl) {
    try {
      const u = new URL(baseUrl);
      const h = u.hostname.toLowerCase();
      return h === 'localhost' || h === '127.0.0.1' || h === '[::1]' || h === '0.0.0.0';
    } catch (e) {
      return false;
    }
  }
  function buildChatEndpoint(baseUrl) {
    const clean = String(baseUrl || '').trim().replace(/\/+$/, '');
    if (!clean) return '';
    if (/\/chat\/completions$/i.test(clean)) return clean;
    return clean + '/chat/completions';
  }
  function isImageFile(file) {
    if (!file) return false;
    if (file.type && /^image\//i.test(file.type)) return true;
    return /\.(png|jpe?g|webp|gif|bmp|avif|heic|heif)$/i.test(file.name || '');
  }

  /* ---------- 客户端 Canvas 压缩（长边 ≤ 1600px，JPEG 0.85） ---------- */
  function loadImageFromBlob(file) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      let objUrl = '';
      const cleanup = () => { if (objUrl) { try { URL.revokeObjectURL(objUrl); } catch (e) { /* 忽略 */ } objUrl = ''; } };
      img.onload = () => { cleanup(); resolve(img); };
      img.onerror = () => {
        cleanup();
        // 某些浏览器对特殊 Blob 用 FileReader 兜底
        const reader = new FileReader();
        reader.onload = () => {
          const img2 = new Image();
          img2.onload = () => resolve(img2);
          img2.onerror = () => reject(new Error('无法解码该图片，请确认文件为常见图片格式（JPG/PNG/WebP）'));
          img2.src = String(reader.result || '');
        };
        reader.onerror = () => reject(new Error('读取图片文件失败'));
        reader.readAsDataURL(file);
      };
      try {
        objUrl = URL.createObjectURL(file);
        img.src = objUrl;
      } catch (e) {
        img.onerror();
      }
    });
  }

  function compressImage(file, labelName) {
    return loadImageFromBlob(file).then((img) => {
      const origW = img.naturalWidth || img.width || 1;
      const origH = img.naturalHeight || img.height || 1;
      const longEdge = Math.max(origW, origH);
      const scale = longEdge > MAX_EDGE ? MAX_EDGE / longEdge : 1;
      const outW = Math.max(1, Math.round(origW * scale));
      const outH = Math.max(1, Math.round(origH * scale));
      const canvas = document.createElement('canvas');
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('浏览器不支持 Canvas 压缩');
      // 透明 PNG 转 JPEG 前垫白底，避免发黑影响文字识别
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, outW, outH);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, outW, outH);
      const dataUrl = canvas.toDataURL('image/jpeg', JPEG_QUALITY);
      const comma = dataUrl.indexOf(',');
      const b64 = comma >= 0 ? dataUrl.slice(comma + 1) : '';
      const outBytes = Math.round((b64.length * 3) / 4);
      return {
        dataUrl: dataUrl,
        origW: origW,
        origH: origH,
        outW: outW,
        outH: outH,
        origBytes: file.size || 0,
        outBytes: outBytes,
        name: labelName || file.name || '已选图片',
      };
    });
  }

  /* ---------- 模型返回文本 → 容错 JSON 提取 ---------- */
  function extractMessageText(apiJson) {
    if (!apiJson || typeof apiJson !== 'object') return '';
    const choice = Array.isArray(apiJson.choices) ? apiJson.choices[0] : null;
    const content = choice && choice.message ? choice.message.content : apiJson.content;
    if (typeof content === 'string') return content;
    if (Array.isArray(content)) {
      return content.map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part.text === 'string') return part.text;
        return '';
      }).join('\n');
    }
    return '';
  }

  function tryParseJsonRelaxed(str) {
    const s = String(str || '').trim();
    if (!s) return null;
    try { return JSON.parse(s); } catch (e) { /* 尝试清洗尾逗号 */ }
    const noTrail = s.replace(/,\s*([}\]])/g, '$1');
    try { return JSON.parse(noTrail); } catch (e) { return null; }
  }

  function findBalancedJson(text) {
    for (let start = 0; start < text.length; start++) {
      const open = text[start];
      if (open !== '{' && open !== '[') continue;
      const close = open === '{' ? '}' : ']';
      let depth = 0;
      let inStr = false;
      let escaped = false;
      for (let i = start; i < text.length; i++) {
        const ch = text[i];
        if (inStr) {
          if (escaped) escaped = false;
          else if (ch === '\\') escaped = true;
          else if (ch === '"') inStr = false;
        } else if (ch === '"') {
          inStr = true;
        } else if (ch === open) {
          depth++;
        } else if (ch === close) {
          depth--;
          if (depth === 0) {
            const candidate = text.slice(start, i + 1);
            const parsed = tryParseJsonRelaxed(candidate);
            if (parsed != null) return parsed;
            break;
          }
        }
      }
    }
    return null;
  }

  function extractJsonPayload(rawText) {
    const cleaned = String(rawText || '')
      .replace(/^\uFEFF/, '')
      .replace(/<think>[\s\S]*?<\/think>/gi, '')
      .trim();
    if (!cleaned) throw new Error('模型返回内容为空');

    // 1) 优先提取 markdown 代码块（支持 ```json ... ``` 或 ``` ... ```）
    const fenceRe = /```(?:json|javascript|js)?\s*([\s\S]*?)```/gi;
    let m;
    while ((m = fenceRe.exec(cleaned)) !== null) {
      const parsed = tryParseJsonRelaxed(m[1]);
      if (parsed != null) return parsed;
    }

    // 2) 直接解析整段文本
    const direct = tryParseJsonRelaxed(cleaned);
    if (direct != null) return direct;

    // 3) 从带前后解释文字的正文中定位首个完整 JSON 对象/数组
    const balanced = findBalancedJson(cleaned);
    if (balanced != null) return balanced;

    throw new Error('未能从模型输出中解析出合法 JSON');
  }

  /* ---------- 清洗、本地词库对照补齐、去重 → openCandidateModal 结构 ---------- */
  function buildLocalIndex() {
    const map = new Map();
    allWords().forEach((w) => {
      w.v.forEach((v) => {
        const k = v.trim().toLowerCase();
        if (k && !map.has(k)) map.set(k, w);
      });
    });
    return map;
  }

  function cleanWordText(raw) {
    let s = String(raw == null ? '' : raw)
      .replace(/[\r\n\t]+/g, ' ')
      .replace(/[／｜|]/g, '/')
      .replace(/[’‘]/g, "'")
      .replace(/^\s*(?:\d+[.)、]|[•·*\-–—]+)\s*/, '')
      .replace(/\s+/g, ' ')
      .trim();
    // 清理首尾误识别的非词内标点（保留合法括号与词中连字符/撇号）
    s = s.replace(/^[^A-Za-z(]+/, '').replace(/[^A-Za-z0-9).']+$/, '').trim();
    if (s[0] === '(' && s.indexOf(')') < 0) s = s.slice(1).trim();
    if (!s || !/[A-Za-z]/.test(s) || s.length > 80) return '';
    // 去重斜杠变体
    const uniq = [];
    const seenV = new Set();
    s.split('/').forEach((part) => {
      const p = part.trim();
      if (!p || !/[A-Za-z]/.test(p)) return;
      const lk = p.toLowerCase();
      if (seenV.has(lk)) return;
      seenV.add(lk);
      uniq.push(p);
    });
    return uniq.join('/');
  }

  function cleanLine(raw, maxLen) {
    const s = String(raw == null ? '' : raw).replace(/\r?\n+/g, ' ').replace(/\s+/g, ' ').trim();
    return maxLen && s.length > maxLen ? s.slice(0, maxLen).trim() : s;
  }

  function rawItemToObj(item) {
    if (Array.isArray(item)) {
      return { word: item[0], pos: item[1], meaning: item[2], example: item[3], uncertain: false, modelFilled: false };
    }
    if (typeof item === 'string') {
      return { word: item, pos: '', meaning: '', example: '', uncertain: false, modelFilled: false };
    }
    if (!item || typeof item !== 'object') return null;
    return {
      word: item.word != null ? item.word : (item.w != null ? item.w : (item.term != null ? item.term : item.english)),
      pos: item.pos != null ? item.pos : (item.p != null ? item.p : (item.part_of_speech || item.partOfSpeech || '')),
      meaning: item.meaning != null ? item.meaning : (item.m != null ? item.m : (item.definition != null ? item.definition : (item.cn != null ? item.cn : (item.zh || item.translation || '')))),
      example: item.example != null ? item.example : (item.e != null ? item.e : (item.sentence || '')),
      uncertain: !!(item.uncertain || item.needs_review || item.needsReview || item.low_confidence || item.confidence === 'low'),
      modelFilled: !!(item.modelFilled || item.model_filled),
    };
  }

  function extractRawChapters(parsed, fallbackName) {
    const out = [];
    if (Array.isArray(parsed)) {
      out.push({ name: fallbackName, items: parsed });
      return out;
    }
    if (!parsed || typeof parsed !== 'object') return out;

    if (Array.isArray(parsed.chapters) && parsed.chapters.length) {
      parsed.chapters.forEach((c) => {
        if (!c || typeof c !== 'object') return;
        const arr = Array.isArray(c.words) ? c.words : (Array.isArray(c.items) ? c.items : []);
        out.push({ name: cleanLine(c.name || c.title || '', 60) || fallbackName, items: arr });
      });
      return out;
    }

    const list = Array.isArray(parsed.words)
      ? parsed.words
      : (Array.isArray(parsed.items)
        ? parsed.items
        : (Array.isArray(parsed.vocabulary)
          ? parsed.vocabulary
          : (Array.isArray(parsed.list)
            ? parsed.list
            : (Array.isArray(parsed.data) ? parsed.data : null))));
    if (list) {
      const chapName = cleanLine(parsed.chapter || parsed.title || parsed.name || '', 60) || fallbackName;
      out.push({ name: chapName, items: list });
    }
    return out;
  }

  function buildCandidateChapters(parsed, sceneId, customChapterName) {
    const scene = getScene(sceneId);
    const defaultName = cleanLine(customChapterName, 60) || (scene.chapterPrefix + ' ' + todayStr());
    const rawChapters = extractRawChapters(parsed, defaultName);
    const localIndex = buildLocalIndex();

    const batchSeen = new Map(); // lowercase variant -> word object in chapters
    const chapters = [];

    rawChapters.forEach((rc) => {
      const words = [];
      const chapName = cleanLine(customChapterName, 60) || rc.name || defaultName;
      (rc.items || []).forEach((raw) => {
        const obj = rawItemToObj(raw);
        if (!obj) return;
        const w = cleanWordText(obj.word);
        if (!w) return;

        const variants = w.split('/').map((x) => x.trim()).filter(Boolean);
        const lowerVars = variants.map((x) => x.toLowerCase());

        let pos = cleanLine(obj.pos, 28);
        let meaning = cleanLine(obj.meaning, 240);
        let example = cleanLine(obj.example, 320);

        // 对照本地词库 allWords()
        let localHit = null;
        let hitIdx = -1;
        for (let i = 0; i < lowerVars.length; i++) {
          if (localIndex.has(lowerVars[i])) { localHit = localIndex.get(lowerVars[i]); hitIdx = i; break; }
        }
        const finalWord = hitIdx > 0
          ? [variants[hitIdx]].concat(variants.slice(0, hitIdx), variants.slice(hitIdx + 1)).join('/')
          : w;

        let tag = '';
        let tagCls = '';

        if (sceneId === 'article') {
          if (localHit && localHit.meaning) {
            pos = localHit.pos || pos;
            meaning = localHit.meaning;
            example = example || localHit.example || '';
            tag = '词库释义';
            tagCls = 'mastered';
          } else {
            if (localHit && !pos && localHit.pos) pos = localHit.pos;
            tag = '待校对';
            tagCls = 'learning';
          }
        } else if (sceneId === 'handwriting') {
          if (!meaning && localHit && localHit.meaning) {
            pos = pos || localHit.pos || '';
            meaning = localHit.meaning;
            example = example || localHit.example || '';
            tag = '词库补齐';
            tagCls = 'mastered';
          } else if (obj.uncertain) {
            tag = '手写待核';
            tagCls = 'learning';
          } else if (obj.modelFilled || !meaning) {
            tag = '待校对';
            tagCls = 'learning';
          }
        } else {
          // 书页 / 词表截图：优先保留图中释义，缺释义时对照本地词库补齐
          if (!meaning && localHit && localHit.meaning) {
            pos = pos || localHit.pos || '';
            meaning = localHit.meaning;
            example = example || localHit.example || '';
            tag = '词库补齐';
            tagCls = 'mastered';
          } else if (obj.uncertain || !meaning) {
            tag = '待校对';
            tagCls = 'learning';
          }
        }

        // 本批次内去重（若重复出现则合并空缺字段）
        let prev = null;
        for (let i = 0; i < lowerVars.length; i++) {
          if (batchSeen.has(lowerVars[i])) { prev = batchSeen.get(lowerVars[i]); break; }
        }
        if (prev) {
          if (!prev.pos && pos) prev.pos = pos;
          if (!prev.meaning && meaning) prev.meaning = meaning;
          if (!prev.example && example) prev.example = example;
          return;
        }

        const entry = { w: finalWord, pos: pos, meaning: meaning, example: example };
        if (tag) {
          entry.tag = tag;
          entry.tagCls = tagCls;
        }
        lowerVars.forEach((lk) => batchSeen.set(lk, entry));
        words.push(entry);
      });
      if (words.length) chapters.push({ name: chapName, words: words });
    });

    return chapters;
  }

  /* ---------- 网络请求与清晰错误提示 ---------- */
  function describeHttpError(status, detail) {
    const suffix = detail ? '（' + detail.slice(0, 140) + '）' : '';
    if (status === 401 || status === 403) {
      return '鉴权失败（HTTP ' + status + '）：API Key 无效、已过期或无权访问该模型，请检查后重试。' + suffix;
    }
    if (status === 404) {
      return '接口地址或模型不存在（HTTP 404）：请确认 Base URL（通常以 /v1 结尾）和模型名拼写正确。' + suffix;
    }
    if (status === 429) {
      return '请求超限或额度不足（HTTP 429）：请稍后重试或检查账号余额与频率限制。' + suffix;
    }
    if (status === 400 || status === 413 || status === 422) {
      return '模型拒绝了本次请求（HTTP ' + status + '）：请确认所选模型支持图片视觉输入。' + suffix;
    }
    if (status >= 500) {
      return '模型服务端暂时异常（HTTP ' + status + '），请稍后重试。' + suffix;
    }
    return '接口返回异常（HTTP ' + status + '）。' + suffix;
  }

  function describeNetworkError(baseUrl) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return '当前浏览器处于离线状态，请检查网络连接（若使用本机 Ollama，请确认本地服务已运行）。';
    }
    if (isLocalEndpoint(baseUrl)) {
      return '无法连接本机模型服务（可能是 Ollama 未启动，或浏览器跨域 CORS 被拦截）。请确认已启动 Ollama，并使用 OLLAMA_ORIGINS="*" 允许本地网页直连。';
    }
    const fileTip = location.protocol === 'file:'
      ? '当前通过 file:// 直接打开，页面 Origin 为 null，部分接口会拒绝跨域；可改用本地 HTTP 服务打开或更换允许跨域的端点。'
      : '可能是目标接口未开放浏览器跨域（CORS）、代理异常或 Base URL 填写有误。';
    return '网络请求失败或被浏览器 CORS 拦截：' + fileTip;
  }

  async function requestVisionModel(cfg, scene, imageDataUrl, signal) {
    const endpoint = buildChatEndpoint(cfg.baseUrl);
    const headers = { 'Content-Type': 'application/json' };
    const key = String(cfg.apiKey || '').trim();
    if (key) headers.Authorization = 'Bearer ' + key;

    const payload = {
      model: String(cfg.model || '').trim(),
      temperature: 0.1,
      messages: [
        { role: 'system', content: scene.systemPrompt },
        {
          role: 'user',
          content: [
            { type: 'text', text: scene.userPrompt },
            { type: 'image_url', image_url: { url: imageDataUrl } },
          ],
        },
      ],
    };

    let res;
    try {
      res = await fetch(endpoint, {
        method: 'POST',
        headers: headers,
        body: JSON.stringify(payload),
        signal: signal,
      });
    } catch (err) {
      if (err && err.name === 'AbortError') throw err;
      throw new Error(describeNetworkError(cfg.baseUrl));
    }

    const bodyText = await res.text();
    if (!res.ok) {
      let detail = '';
      try {
        const j = JSON.parse(bodyText);
        detail = (j && j.error && (j.error.message || j.error)) || (j && j.message) || '';
      } catch (e) {
        detail = bodyText.replace(/\s+/g, ' ').trim();
      }
      // 严禁把 API Key 回显进报错信息
      if (key && detail.indexOf(key) >= 0) detail = detail.split(key).join('***');
      throw new Error(describeHttpError(res.status, String(detail || '')));
    }

    let apiJson;
    try {
      apiJson = JSON.parse(bodyText);
    } catch (e) {
      const err = new Error('接口返回了非 JSON 响应，请检查 Base URL 是否指向 OpenAI 兼容端点。');
      err.rawText = bodyText.slice(0, 600);
      throw err;
    }

    const contentText = extractMessageText(apiJson);
    try {
      const parsed = extractJsonPayload(contentText);
      return { parsed: parsed, rawText: contentText };
    } catch (e) {
      const err = new Error(e.message + '，可更换清晰截图或重试。');
      err.rawText = contentText.slice(0, 600);
      throw err;
    }
  }

  /* ---------- 中断与计时清理 ---------- */
  function stopPending() {
    clearInterval(mem.timerId);
    mem.timerId = 0;
    if (mem.abortCtrl) {
      try { mem.abortCtrl.abort(); } catch (e) { /* 忽略 */ }
      mem.abortCtrl = null;
    }
    mem.busy = false;
  }

  /* ---------- 处理图片输入（选图 / 拍照 / 拖拽 / 粘贴） ---------- */
  function handleImageFile(file, labelName) {
    if (!isImageFile(file)) {
      toast('请选择或粘贴图片文件（JPG / PNG / WebP）');
      return;
    }
    mem.msg = { type: 'info', text: '正在本地压缩图片（长边 ≤ ' + MAX_EDGE + 'px）…', raw: '' };
    renderOcrModal();
    compressImage(file, labelName).then((info) => {
      if (!isOcrActive()) return;
      mem.image = info;
      mem.msg = null;
      renderOcrModal();
      toast('已加载图片（' + info.outW + '×' + info.outH + '，' + fmtBytes(info.outBytes) + '）');
    }).catch((err) => {
      if (!isOcrActive()) return;
      mem.msg = { type: 'err', text: err.message || '图片处理失败', raw: '' };
      renderOcrModal();
    });
  }

  /* ---------- 全局剪贴板粘贴监听（仅在 OCR 弹窗激活且剪贴板含图片时生效） ---------- */
  let pasteBound = false;
  function bindPasteOnce() {
    if (pasteBound) return;
    pasteBound = true;
    document.addEventListener('paste', (e) => {
      if (!isOcrActive() || mem.busy) return;
      const cd = e.clipboardData;
      if (!cd) return;
      let imgFile = null;
      if (cd.items) {
        for (let i = 0; i < cd.items.length; i++) {
          const item = cd.items[i];
          if (item.kind === 'file' && /^image\//i.test(item.type)) {
            imgFile = item.getAsFile();
            break;
          }
        }
      }
      if (!imgFile && cd.files && cd.files.length) {
        for (let i = 0; i < cd.files.length; i++) {
          if (isImageFile(cd.files[i])) { imgFile = cd.files[i]; break; }
        }
      }
      if (!imgFile) return; // 普通文本粘贴（如 API Key / URL）正常放行
      e.preventDefault();
      handleImageFile(imgFile, '剪贴板截图');
    });
  }

  /* ---------- 渲染与交互 ---------- */
  function renderOcrModal() {
    ensureStyles();
    bindPasteOnce();

    const cfg = loadCfg();
    const preset = getPreset(cfg.preset);
    const scene = getScene(mem.sceneId);
    const curChap = model.chapters.get(ui.libChapter);
    if (mem.target === 'append' && !curChap) mem.target = 'new';

    const localApi = isLocalEndpoint(cfg.baseUrl);
    const hasKey = !!String(cfg.apiKey || '').trim();
    const needKeyNow = !localApi && !hasKey;
    const cfgOpen = mem.cfgOpen === null ? needKeyNow : mem.cfgOpen;

    const keyPill = localApi
      ? '<span class="pill" id="ocrKeyPill">本机免 Key</span>'
      : (hasKey ? '<span class="pill mastered" id="ocrKeyPill">已配置 Key</span>' : '<span class="pill learning" id="ocrKeyPill">未填 Key</span>');

    let dropHtml = '';
    if (mem.image) {
      const im = mem.image;
      const resized = im.origW !== im.outW || im.origH !== im.outH;
      const infoLine = (resized ? '已压缩至 ' : '已转换为 JPEG：') +
        im.outW + '×' + im.outH + ' · ' + fmtBytes(im.outBytes) +
        (im.origBytes ? '（原图 ' + im.origW + '×' + im.origH + ' · ' + fmtBytes(im.origBytes) + '）' : '');
      dropHtml =
        '<div class="ocr-preview">' +
        '<img class="ocr-thumb" src="' + im.dataUrl + '" alt="待识别图片预览">' +
        '<div class="ocr-meta">' +
        '<div class="ocr-meta-name">' + esc(im.name) + '</div>' +
        '<div class="ocr-meta-info" id="ocrImgMeta">' + esc(infoLine) + '</div>' +
        '<div class="ocr-meta-acts">' +
        '<button type="button" class="btn sm" id="ocrPickBtn"' + (mem.busy ? ' disabled' : '') + '>更换图片</button>' +
        '<button type="button" class="btn sm" id="ocrCamBtn"' + (mem.busy ? ' disabled' : '') + '>📷 重拍</button>' +
        '<button type="button" class="btn sm danger" id="ocrClearImg"' + (mem.busy ? ' disabled' : '') + '>清除</button>' +
        '</div></div></div>';
    } else {
      dropHtml =
        '<div class="ocr-drop-title">拖拽图片到这里，或直接按 <kbd>Cmd/Ctrl+V</kbd> 粘贴截图</div>' +
        '<div class="ocr-drop-acts">' +
        '<button type="button" class="btn sm" id="ocrPickBtn">🖼️ 选择本地图片</button>' +
        '<button type="button" class="btn sm" id="ocrCamBtn">📷 拍照上传</button>' +
        '</div>' +
        '<div class="ocr-drop-sub">上传前客户端自动压缩长边 ≤ ' + MAX_EDGE + 'px（JPEG 0.85），省流量与 Token</div>';
    }

    let msgHtml = '';
    if (mem.msg) {
      if (mem.msg.type === 'info') {
        msgHtml =
          '<div class="ocr-msg info" id="ocrStatus">' +
          '<span class="ocr-spin"></span>' +
          '<span style="flex:1" id="ocrStatusText">' + esc(mem.msg.text) + '</span>' +
          (mem.busy ? '<button type="button" class="btn sm" id="ocrAbortBtn">取消</button>' : '') +
          '</div>';
      } else {
        msgHtml =
          '<div class="ocr-msg err" id="ocrStatus">' +
          '<div>' + esc(mem.msg.text) + '</div>' +
          (mem.msg.raw ? '<details class="ocr-raw"><summary>查看模型原始返回片段</summary><pre>' + esc(mem.msg.raw) + '</pre></details>' : '') +
          '</div>';
      }
    }

    const html =
      '<div class="ocr-wrap" id="ocrRoot">' +
      '<h3>导入单词</h3>' +
      '<div class="seg">' +
      '<button type="button" id="ocrToText"' + (mem.busy ? ' disabled' : '') + '>文本 / 文件导入</button>' +
      '<button type="button" class="on">📷 拍照 / 截图识别</button>' +
      '</div>' +

      // 3 种场景模板
      '<div class="ocr-scenes">' +
      SCENES.map((s) =>
        '<button type="button" class="ocr-scene' + (s.id === mem.sceneId ? ' on' : '') + '" data-scene="' + s.id + '"' + (mem.busy ? ' disabled' : '') + '>' +
        '<b><span>' + s.icon + '</span>' + esc(s.name) + '</b>' +
        '<small>' + esc(s.desc) + '</small></button>'
      ).join('') +
      '</div>' +

      // 图片输入与预览区（含本地选图 + 手机 capture="environment" 拍照）
      '<div class="ocr-drop" id="ocrDrop">' +
      dropHtml +
      '<input type="file" id="ocrFileInput" accept="image/*" class="hidden">' +
      '<input type="file" id="ocrCamInput" accept="image/*" capture="environment" class="hidden">' +
      '</div>' +

      // 入库目标
      '<div class="ocr-dest">' +
      '<div class="radio-row">' +
      '<label><input type="radio" name="ocrTarget" value="new"' + (mem.target === 'new' ? ' checked' : '') + (mem.busy ? ' disabled' : '') + '> 新建章节</label>' +
      '<label><input type="radio" name="ocrTarget" value="append"' + (mem.target === 'append' ? ' checked' : '') + (!curChap || mem.busy ? ' disabled' : '') + '> 追加到当前章节' +
      (curChap ? '（' + esc(curChap.name) + '）' : '（请先选择章节）') + '</label>' +
      '</div>' +
      (mem.target === 'new'
        ? '<input type="text" id="ocrChapName" value="' + esc(mem.chapterName) + '" placeholder="章节名（留空自动命名：' + esc(scene.chapterPrefix + ' ' + todayStr()) + '）"' + (mem.busy ? ' disabled' : '') + '>'
        : '') +
      '</div>' +

      // BYOK 视觉模型配置（独立存储、强隔离）
      '<div class="ocr-cfg">' +
      '<button type="button" class="ocr-cfg-head" id="ocrCfgToggle">' +
      '<span>⚙️ 视觉模型配置</span>' +
      '<span class="ocr-cfg-summary" id="ocrCfgSummary">' + esc((cfg.model || '未填模型') + ' · ' + (cfg.baseUrl || '未填端点')) + '</span>' +
      keyPill +
      '<span>' + (cfgOpen ? '▾' : '▸') + '</span>' +
      '</button>' +
      (cfgOpen
        ? '<div class="ocr-cfg-body">' +
          '<label class="f"><span>接口预设</span><select id="ocrPreset"' + (mem.busy ? ' disabled' : '') + '>' +
          PRESETS.map((p) => '<option value="' + p.id + '"' + (p.id === cfg.preset ? ' selected' : '') + '>' + esc(p.name) + '</option>').join('') +
          '</select></label>' +
          '<div class="row2">' +
          '<label class="f"><span>API Base URL</span><input type="url" id="ocrBaseUrl" value="' + esc(cfg.baseUrl) + '" placeholder="https://api.openai.com/v1"' + (mem.busy ? ' disabled' : '') + '></label>' +
          '<label class="f"><span>视觉模型名</span><input type="text" id="ocrModel" value="' + esc(cfg.model) + '" placeholder="gpt-4o-mini / qwen2.5vl"' + (mem.busy ? ' disabled' : '') + '></label>' +
          '</div>' +
          '<label class="f"><span>API Key' + (localApi ? '（本机服务可留空）' : '') + '</span>' +
          '<div class="ocr-key-row">' +
          '<input type="' + (mem.showKey ? 'text' : 'password') + '" id="ocrApiKey" value="' + esc(cfg.apiKey) + '" autocomplete="off" spellcheck="false" placeholder="' + (localApi ? '本机 Ollama 可留空' : '填入你的 API Key') + '"' + (mem.busy ? ' disabled' : '') + '>' +
          '<button type="button" class="btn sm" id="ocrToggleKey">' + (mem.showKey ? '隐藏' : '显示') + '</button>' +
          '<button type="button" class="btn sm danger" id="ocrClearKey"' + (!hasKey || mem.busy ? ' disabled' : '') + '>清除本地 Key</button>' +
          '</div></label>' +
          '<div class="ocr-sec-note">🔒 ' + esc(preset.note) + '<br>凭据仅保存在独立键 <code>' + CFG_KEY + '</code>，绝不写入词库 <code>state</code>，「导出全部备份 JSON」不会包含任何 Key。</div>' +
          '</div>'
        : '') +
      '</div>' +

      msgHtml +

      '<div class="foot">' +
      '<span class="ocr-foot-tip">识别后进入候选列表人工校对</span>' +
      '<button type="button" class="btn" id="ocrCloseBtn">取消</button>' +
      '<button type="button" class="btn primary" id="ocrRunBtn"' + (mem.busy ? ' disabled' : '') + '>' + (mem.busy ? '识别中…' : '开始识别') + '</button>' +
      '</div>' +
      '</div>';

    openModal(html);
    wireEvents();
  }

  function readFormCfg() {
    const cfg = loadCfg();
    const elPreset = $('#ocrPreset');
    const elUrl = $('#ocrBaseUrl');
    const elModel = $('#ocrModel');
    const elKey = $('#ocrApiKey');
    if (elPreset) cfg.preset = elPreset.value;
    if (elUrl) cfg.baseUrl = elUrl.value.trim();
    if (elModel) cfg.model = elModel.value.trim();
    if (elKey) cfg.apiKey = elKey.value.trim();
    return cfg;
  }

  function wireEvents() {
    const toText = $('#ocrToText');
    if (toText) toText.onclick = () => { stopPending(); openImportModal(); };

    const closeBtn = $('#ocrCloseBtn');
    if (closeBtn) closeBtn.onclick = () => { stopPending(); closeModal(); };

    $$('.ocr-scene', $('#ocrRoot')).forEach((btn) => {
      btn.onclick = () => {
        if (mem.busy) return;
        mem.sceneId = btn.getAttribute('data-scene');
        mem.msg = null;
        renderOcrModal();
      };
    });

    const pickBtn = $('#ocrPickBtn');
    const camBtn = $('#ocrCamBtn');
    const fileInput = $('#ocrFileInput');
    const camInput = $('#ocrCamInput');
    if (pickBtn && fileInput) pickBtn.onclick = () => fileInput.click();
    if (camBtn && camInput) camBtn.onclick = () => camInput.click();
    if (fileInput) {
      fileInput.onchange = (e) => {
        const f = e.target.files && e.target.files[0];
        if (f) handleImageFile(f, f.name);
      };
    }
    if (camInput) {
      camInput.onchange = (e) => {
        const f = e.target.files && e.target.files[0];
        if (f) handleImageFile(f, f.name || '拍照图片');
      };
    }

    const clearImg = $('#ocrClearImg');
    if (clearImg) {
      clearImg.onclick = () => {
        if (mem.busy) return;
        mem.image = null;
        mem.msg = null;
        renderOcrModal();
      };
    }

    const drop = $('#ocrDrop');
    if (drop) {
      drop.addEventListener('dragover', (e) => {
        e.preventDefault();
        if (!mem.busy) drop.classList.add('dragover');
      });
      drop.addEventListener('dragleave', (e) => {
        if (!drop.contains(e.relatedTarget)) drop.classList.remove('dragover');
      });
      drop.addEventListener('drop', (e) => {
        e.preventDefault();
        drop.classList.remove('dragover');
        if (mem.busy) return;
        const dt = e.dataTransfer;
        const f = dt && dt.files && dt.files[0];
        if (f) handleImageFile(f, f.name);
      });
    }

    $$('input[name="ocrTarget"]', $('#ocrRoot')).forEach((r) => {
      r.onchange = () => {
        mem.target = r.value;
        renderOcrModal();
      };
    });

    const chapInput = $('#ocrChapName');
    if (chapInput) {
      chapInput.oninput = () => { mem.chapterName = chapInput.value; };
    }

    const cfgToggle = $('#ocrCfgToggle');
    if (cfgToggle) {
      cfgToggle.onclick = () => {
        const curOpen = !!$('.ocr-cfg-body', $('#ocrRoot'));
        mem.cfgOpen = !curOpen;
        renderOcrModal();
      };
    }

    const elPreset = $('#ocrPreset');
    if (elPreset) {
      elPreset.onchange = () => {
        const nextId = elPreset.value;
        const p = getPreset(nextId);
        const cfg = readFormCfg();
        cfg.preset = p.id;
        if (p.id !== 'custom') {
          cfg.baseUrl = p.baseUrl;
          cfg.model = p.model;
        }
        saveCfg(cfg);
        mem.msg = null;
        renderOcrModal();
      };
    }

    const persistFields = () => {
      const cfg = readFormCfg();
      saveCfg(cfg);
      setText('#ocrCfgSummary', (cfg.model || '未填模型') + ' · ' + (cfg.baseUrl || '未填端点'));
      const pill = $('#ocrKeyPill');
      if (pill) {
        const loc = isLocalEndpoint(cfg.baseUrl);
        const hk = !!cfg.apiKey;
        pill.className = 'pill' + (loc ? '' : (hk ? ' mastered' : ' learning'));
        pill.textContent = loc ? '本机免 Key' : (hk ? '已配置 Key' : '未填 Key');
      }
      const clr = $('#ocrClearKey');
      if (clr) clr.disabled = !cfg.apiKey;
    };
    const elUrl = $('#ocrBaseUrl');
    const elModel = $('#ocrModel');
    const elKey = $('#ocrApiKey');
    if (elUrl) elUrl.oninput = persistFields;
    if (elModel) elModel.oninput = persistFields;
    if (elKey) elKey.oninput = persistFields;

    const toggleKey = $('#ocrToggleKey');
    if (toggleKey) {
      toggleKey.onclick = () => {
        persistFields();
        mem.showKey = !mem.showKey;
        renderOcrModal();
      };
    }

    const clearKeyBtn = $('#ocrClearKey');
    if (clearKeyBtn) {
      clearKeyBtn.onclick = () => {
        clearLocalKey();
        toast('已清除本地 API Key');
        renderOcrModal();
      };
    }

    const abortBtn = $('#ocrAbortBtn');
    if (abortBtn) {
      abortBtn.onclick = () => {
        stopPending();
        mem.msg = { type: 'err', text: '已取消本次识别。', raw: '' };
        renderOcrModal();
      };
    }

    const runBtn = $('#ocrRunBtn');
    if (runBtn) runBtn.onclick = runRecognition;
  }

  async function runRecognition() {
    if (mem.busy) return;
    const cfg = readFormCfg();
    saveCfg(cfg);

    if (!mem.image || !mem.image.dataUrl) {
      mem.msg = { type: 'err', text: '请先选择本地图片、拖拽图片，或按 Cmd/Ctrl+V 粘贴截图。', raw: '' };
      renderOcrModal();
      toast('请先添加图片');
      return;
    }
    if (!/^https?:\/\/\S+/i.test(cfg.baseUrl)) {
      mem.cfgOpen = true;
      mem.msg = { type: 'err', text: '请先在「视觉模型配置」中填写合法的 API Base URL（以 http:// 或 https:// 开头）。', raw: '' };
      renderOcrModal();
      const u = $('#ocrBaseUrl');
      if (u) u.focus();
      return;
    }
    if (!cfg.model) {
      mem.cfgOpen = true;
      mem.msg = { type: 'err', text: '请先填写视觉模型名（如 gpt-4o-mini、gemini-2.5-flash 或 qwen2.5vl）。', raw: '' };
      renderOcrModal();
      const m = $('#ocrModel');
      if (m) m.focus();
      return;
    }
    if (!isLocalEndpoint(cfg.baseUrl) && !cfg.apiKey) {
      mem.cfgOpen = true;
      mem.msg = { type: 'err', text: '尚未填写 API Key。请先填入你的视觉模型 Key，或切换为「本机 Ollama」视觉模型。', raw: '' };
      renderOcrModal();
      const k = $('#ocrApiKey');
      if (k) k.focus();
      return;
    }

    const scene = getScene(mem.sceneId);
    const seq = ++mem.reqSeq;
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    mem.abortCtrl = ctrl;
    mem.busy = true;
    mem.startedAt = Date.now();
    mem.msg = { type: 'info', text: '正在调用 ' + cfg.model + ' 识别「' + scene.name + '」… 0s', raw: '' };
    renderOcrModal();

    let timedOut = false;
    const timeoutId = setTimeout(() => {
      timedOut = true;
      if (ctrl) ctrl.abort();
    }, REQ_TIMEOUT_MS);

    clearInterval(mem.timerId);
    mem.timerId = setInterval(() => {
      if (!isOcrActive() || mem.reqSeq !== seq) {
        clearTimeout(timeoutId);
        stopPending();
        return;
      }
      const sec = Math.max(0, Math.round((Date.now() - mem.startedAt) / 1000));
      setText('#ocrStatusText', '正在调用 ' + cfg.model + ' 识别「' + scene.name + '」… ' + sec + 's');
    }, 1000);

    try {
      const res = await requestVisionModel(cfg, scene, mem.image.dataUrl, ctrl ? ctrl.signal : undefined);
      clearTimeout(timeoutId);
      if (mem.reqSeq !== seq || !isOcrActive()) return;
      stopPending();

      const chapters = buildCandidateChapters(res.parsed, mem.sceneId, mem.chapterName);
      const total = chapters.reduce((sum, c) => sum + c.words.length, 0);
      if (!total) {
        mem.msg = {
          type: 'err',
          text: '模型未从图片中识别出有效英语词条，请换更清晰的截图或切换识别场景后重试。',
          raw: (res.rawText || '').slice(0, 600),
        };
        renderOcrModal();
        return;
      }

      mem.msg = null;
      openCandidateModal(chapters, mem.target);
      toast('已识别出 ' + total + ' 个候选词，请校对后入库');
    } catch (err) {
      clearTimeout(timeoutId);
      if (mem.reqSeq !== seq) return;
      stopPending();
      if (!isOcrActive()) return;
      if (err && err.name === 'AbortError') {
        mem.msg = {
          type: 'err',
          text: timedOut ? '识别超时（超过 90 秒），请重试或更换更快的视觉模型。' : '已取消本次识别。',
          raw: '',
        };
      } else {
        mem.msg = {
          type: 'err',
          text: (err && err.message) || '识别失败，请稍后重试。',
          raw: (err && err.rawText) || '',
        };
      }
      renderOcrModal();
    }
  }

  return function openOcrModal() {
    stopPending();
    mem.msg = null;
    mem.cfgOpen = null;
    renderOcrModal();
  };
})();
