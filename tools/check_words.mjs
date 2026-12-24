#!/usr/bin/env node
/* ============================================================
 * 词库与导入文件的常驻校验（零依赖）。
 *
 * 用法：node tools/check_words.mjs [导入文件目录]
 *   默认目录是 data/books；传别的目录可以校验别处的导入文件。
 *
 * 断言：
 *   1. src/base.json 每条词是 5 元组 [id, 单词, 词性, 释义, 例句]，id 全库唯一；
 *      也接受 7 元组 [id, 单词, 词性, 释义, 例句, 音标, 词源]，第 6 / 7 项必须是字符串
 *   2. 每条词都有单词和释义
 *   3. 单词里的 / 只能是合法拼写变体（拆开后每段都非空）
 *   3b. 唯一词按词条原样去重（英美拼写变体算一条），并统计每本词书与其他词表的重合数
 *   4. 导入文件用应用自己的 parseTextImport / parseJsonImport 解析：
 *      同名 .txt 与 .json 词数一致、词条逐条一致；每条都有单词和释义
 *
 * 任何一条断言失败都以 exit 1 结束。改词库数据后必须跑一遍。
 * ============================================================ */
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, join, resolve, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BOOKS_DIR = process.argv[2] ? resolve(process.argv[2]) : join(ROOT, 'data', 'books');

const fails = [];
const fail = (msg) => { fails.push(msg); };
const section = (t) => { console.log('\n== ' + t + ' =='); };

/* ---------- 从源码里取出解析函数，保证校验和应用行为一致 ---------- */
function loadParsers() {
  const src = readFileSync(join(ROOT, 'src', 'app-import.js'), 'utf8');
  const start = src.indexOf('function splitCsvLine');
  const end = src.indexOf('/* ---------- 导入：候选列表与入库');
  if (start < 0 || end < 0 || end < start) {
    throw new Error('src/app-import.js 里找不到解析函数（splitCsvLine 或「候选列表与入库」分界），请同步更新本脚本');
  }
  const chunk = src.slice(start, end);
  return new Function(
    chunk + '\nreturn { parseTextImport: parseTextImport, parseJsonImport: parseJsonImport };'
  )();
}

/* ---------- 1~3：src/base.json ---------- */
section('src/base.json');
const base = JSON.parse(readFileSync(join(ROOT, 'src', 'base.json'), 'utf8'));
const idOwner = new Map();
const bookStats = [];
const wordBooks = new Map(); // 单词（按变体拆开） -> 出现在哪些词书
let totalEntries = 0;

(base.books || []).forEach((b) => {
  const uniq = new Set();
  let entries = 0;
  (b.chapters || []).forEach((c) => {
    (c.groups || []).forEach((g) => {
      (g || []).forEach((t) => {
        entries++;
        totalEntries++;
        const where = b.id + '/' + c.id;
        if (!Array.isArray(t) || (t.length !== 5 && t.length !== 7)) {
          fail(where + '：词条不是 5 或 7 元组：' + JSON.stringify(t).slice(0, 80));
          return;
        }
        // 可选的第 6 / 7 项（音标、词源）只能是字符串，5 元组不带这两项
        for (let i = 5; i < t.length; i++) {
          if (typeof t[i] !== 'string') {
            fail(where + ' #' + t[0] + '：第 ' + (i + 1) + ' 项不是字符串：' + JSON.stringify(t[i]));
          }
        }
        const id = t[0], word = t[1], meaning = t[3];
        if (!Number.isInteger(id)) fail(where + '：id 不是整数：' + id);
        const prev = idOwner.get(id);
        if (prev) fail('id 重复：' + id + '（' + prev + ' 与 ' + where + '）');
        else idOwner.set(id, where);
        if (typeof word !== 'string' || !word.trim()) {
          fail(where + ' #' + id + '：缺单词');
        } else {
          const parts = word.split('/');
          if (parts.length > 1 && parts.some((p) => !p.trim())) {
            fail(where + ' #' + id + '：单词里的 / 不是合法拼写变体：' + word);
          }
          // 唯一词按词条原样去重（英美拼写变体算一条），和 PLAN.md 的口径一致
          const s = word.trim().toLowerCase();
          uniq.add(s);
          if (!wordBooks.has(s)) wordBooks.set(s, new Set());
          wordBooks.get(s).add(b.id);
        }
        if (typeof meaning !== 'string' || !meaning.trim()) fail(where + ' #' + id + '：缺释义');
      });
    });
  });
  bookStats.push({ id: b.id, name: b.name, entries: entries, uniq: uniq });
});

bookStats.forEach((s) => {
  let overlap = 0;
  s.uniq.forEach((w) => { if ((wordBooks.get(w) || new Set()).size > 1) overlap++; });
  console.log(
    '- ' + s.name + '（' + s.id + '）：' + s.entries + ' 词条 · 唯一词 ' + s.uniq.size +
    ' · 与其他词表重合 ' + overlap
  );
});
console.log('- 合计：' + bookStats.length + ' 本词书 · ' + totalEntries + ' 词条 · 全库唯一词 ' + wordBooks.size);
console.log('- id 唯一性：' + (idOwner.size === totalEntries ? '通过（' + idOwner.size + ' 个）' : '有重复'));

/* ---------- 4：导入文件 ---------- */
section('导入文件：' + BOOKS_DIR);
if (!existsSync(BOOKS_DIR)) {
  console.log('- 目录不存在，跳过导入文件校验');
} else {
  const parsers = loadParsers();
  const files = readdirSync(BOOKS_DIR).filter((f) => /\.(txt|json)$/i.test(f)).sort();
  const groups = new Map();
  files.forEach((f) => {
    const key = f.replace(/\.(txt|json)$/i, '');
    if (!groups.has(key)) groups.set(key, {});
    groups.get(key)[extname(f).toLowerCase()] = f;
  });

  const parseFile = (file) => {
    const text = readFileSync(join(BOOKS_DIR, file), 'utf8');
    const t = text.replace(/^\uFEFF/, '').trim();
    return (t[0] === '{' || t[0] === '[') ? parsers.parseJsonImport(t) : parsers.parseTextImport(t, file);
  };
  const flatten = (parsed) => {
    const out = [];
    (parsed.chapters || []).forEach((c) => (c.words || []).forEach((w) => out.push(w)));
    return out;
  };
  const norm = (s) => String(s == null ? '' : s).replace(/｜/g, '|').replace(/\s+/g, ' ').trim();
  const sig = (w) => [norm(w.w), norm(w.pos), norm(w.meaning), norm(w.example)].join('\u0001');

  if (!files.length) console.log('- 目录里没有 .txt / .json 文件');
  Array.from(groups.keys()).forEach((key) => {
    const pair = groups.get(key);
    const parsedWords = {};
    ['.txt', '.json'].forEach((ext) => {
      const file = pair[ext];
      if (!file) return;
      let parsed;
      try { parsed = parseFile(file); } catch (err) {
        fail(file + '：解析失败：' + err.message);
        return;
      }
      if (parsed.backup) { console.log('- ' + file + '：备份文件，跳过'); return; }
      const ws = flatten(parsed);
      parsedWords[ext] = ws;
      ws.forEach((w, i) => {
        if (!w.w || !String(w.w).trim()) fail(file + ' 第 ' + (i + 1) + ' 条缺单词');
        if (!w.meaning || !String(w.meaning).trim()) fail(file + '「' + w.w + '」缺释义');
      });
      console.log('- ' + file + '：' + (parsed.chapters || []).length + ' 章 ' + ws.length + ' 词');
    });
    const a = parsedWords['.txt'], b = parsedWords['.json'];
    if (a && b) {
      if (a.length !== b.length) {
        fail(key + '：TXT ' + a.length + ' 词 ≠ JSON ' + b.length + ' 词');
      } else {
        let diff = 0;
        for (let i = 0; i < a.length; i++) {
          if (sig(a[i]) !== sig(b[i])) {
            diff++;
            if (diff <= 3) fail(key + ' 第 ' + (i + 1) + ' 条 TXT 与 JSON 不一致：' + a[i].w + ' / ' + b[i].w);
          }
        }
        if (diff > 3) fail(key + '：共 ' + diff + ' 条 TXT 与 JSON 不一致');
        if (!diff) console.log('  ✓ TXT 与 JSON 词数、词条逐条一致');
      }
    }
  });
}

/* ---------- 结论 ---------- */
if (fails.length) {
  console.log('\n✗ 校验失败（' + fails.length + ' 条）：');
  fails.slice(0, 40).forEach((m) => console.log('  - ' + m));
  if (fails.length > 40) console.log('  …… 另有 ' + (fails.length - 40) + ' 条');
  process.exit(1);
}
console.log('\n✓ 全部校验通过');
