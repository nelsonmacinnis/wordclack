#!/usr/bin/env python3
"""把开源考试词库转成 wordclack 能直接用的词书。

数据来源：https://github.com/KyleBing/english-vocabulary （BSD-3-Clause）
取 full_line_jsonl/full/正序/<词库>.jsonl：
词条、词性、中文释义、例句；四级/六级还带真题例句（年份+套次+题型）。

输出（写到 data/books/）：
  <slug>.txt        导入用文本，每行 单词|词性|释义|例句，# 开头是章节名
  <slug>.json       导入用 JSON，词条写成 [单词, 词性, 释义, 例句]
  all-exams.json    六本合一，一次导入
加 --embed 把六本写进 src/base.json，成为词表下拉里的一等公民。

用法：
  python3 tools/make_books.py
  python3 tools/make_books.py --embed
"""
import argparse
import json
import pathlib
import re
import subprocess
import urllib.parse

from shuffle_units import reshuffle_book

ROOT = pathlib.Path(__file__).resolve().parent.parent
CACHE = ROOT / "data" / ".cache"
OUT = ROOT / "data" / "books"
SRC_BASE = "https://raw.githubusercontent.com/KyleBing/english-vocabulary/master/full_line_jsonl/"

BOOKS = [
    ("cet4", "四级词汇", "四级"),
    ("cet6", "六级词汇", "六级"),
    ("kaoyan", "考研词汇", "考研"),
    ("tem4", "专四词汇", "专四"),
    ("tem8", "专八词汇", "专八"),
    ("toefl", "托福词汇", "托福"),
]

POS_MAP = {
    "n": "n.", "v": "v.", "vt": "vt.", "vi": "vi.", "adj": "adj.", "adv": "adv.",
    "prep": "prep.", "conj": "conj.", "pron": "pron.", "num": "num.", "int": "int.",
    "interj": "int.", "aux": "aux.", "art": "art.", "abbr": "abbr.", "pro": "pro.",
    "det": "det.", "comb": "comb.", "ord": "ord.",
}
# 源数据里个别词没给词性，这里按词形补上
POS_FALLBACK = {"misled": "v.", "frontbench": "n."}
GROUP_SIZE = 10
ID_BASE = 100000
MAX_MEANING = 200
MAX_EXAMPLE = 180
MAX_ETYM = 68


def clean(text):
    """压平空白，并干掉会破坏 | 分隔格式的字符。"""
    if text is None:
        return ""
    s = re.sub(r"\s+", " ", str(text)).strip()
    return s.replace("|", "｜").replace("\t", " ")


def format_ipa(raw):
    """规范化音标为 /.../（取首读音，统一重音符号）。"""
    s = clean(raw)
    if not s:
        return ""
    # 多读音取第一个保持界面紧凑
    if ";" in s:
        s = s.split(";", 1)[0].strip()
    s = s.strip("/[]() ")
    if not s:
        return ""
    s = s.replace("'", "ˈ").replace(",", "ˌ")
    if "</" in s or "<!--" in s:
        return ""
    return "/" + s + "/"


def clean_etym(raw):
    """清洗词根/助记文本，统一连接符并控长。"""
    s = clean(raw)
    if not s:
        return ""
    s = re.sub(r"<[^>]+>", "", s)
    s = s.replace("＋", "+")
    s = re.sub(r"\s*\+\s*", " + ", s)
    s = re.sub(r"\s*→\s*", " → ", s)
    s = re.sub(r"\s+", " ", s).strip(" ；;，,")
    if not s or "</" in s or "<!--" in s:
        return ""
    return shorten(s, MAX_ETYM)


def norm_pos(pos):
    p = clean(pos).lower().rstrip(".")
    if not p:
        return ""
    return POS_MAP.get(p, p + ".")


def tidy_pos(pos_list):
    """合并词性：有了 vt./vi. 就不再来一个笼统的 v.。"""
    pos = dedupe([p for p in pos_list if p])
    if ("vt." in pos or "vi." in pos) and "v." in pos:
        pos = [p for p in pos if p != "v."]
    return "/".join(pos)[:40]


def norm_key(text):
    """释义去重用的比较键：去掉标点、空白和大小写。"""
    return re.sub(r"[^0-9a-z\u4e00-\u9fff]+", "", text.lower())


def dedupe(seq):
    out, keys = [], set()
    for x in seq:
        k = norm_key(x)
        if x and k and k not in keys:
            keys.add(k)
            out.append(x)
    return out


def shorten(text, limit):
    """超长就截断，尽量断在句号或空格上。"""
    if len(text) <= limit:
        return text
    cut = text[:limit]
    for sep in ("。", "; ", ". ", ", ", " "):
        i = cut.rfind(sep)
        if i > limit * 0.6:
            return cut[:i + len(sep)].strip()
    return cut.strip()


def download(cn):
    CACHE.mkdir(parents=True, exist_ok=True)
    dest = CACHE / ("full_%s.jsonl" % cn)
    if dest.exists() and dest.stat().st_size > 100000:
        return dest
    url = SRC_BASE + urllib.parse.quote("full/正序/%s.jsonl" % cn)
    subprocess.run(["curl", "-sL", "--retry", "2", "-m", "900", "-o", str(dest), url], check=True)
    if dest.stat().st_size < 100000:
        raise SystemExit("下载失败：" + url)
    return dest


def extract(record):
    """一条原始记录 -> (单词, [词性], [释义], 例句, 单元, rank)"""
    w = record.get("content", {}).get("word", {}) or {}
    c = w.get("content", {}) or {}
    word = clean(w.get("wordHead") or record.get("headWord"))
    wid = str(w.get("wordId") or "")
    parts = wid.split("_")
    unit = "_".join(parts[:-1]) if len(parts) >= 3 else wid

    syno = (c.get("syno") or {}).get("synos") or []
    trans = c.get("trans") or []

    # 释义：syno 是词典义项（稳定、完整），trans 是词书自己的说法，做兜底
    mean_list = [clean(s.get("tran")) for s in syno]
    mean_list = [m for m in mean_list if m]
    if not mean_list:
        mean_list = [clean(t.get("tranCn")) for t in trans]
        mean_list = [m for m in mean_list if m]

    # 词性：两处都收，缺一个补一个
    pos_list = [norm_pos(s.get("pos")) for s in syno]
    pos_list += [norm_pos(t.get("pos")) for t in trans]

    example = ""
    for s in (c.get("realExamSentence") or {}).get("sentences") or []:
        body = clean(s.get("sContent"))
        if not body:
            continue
        si = s.get("sourceInfo") or {}
        tag = " ".join(str(si[k]) for k in ("year", "paper", "type") if si.get(k))
        example = body + ("（%s）" % tag if tag else "")
        break
    if not example:
        for s in (c.get("sentence") or {}).get("sentences") or []:
            body = clean(s.get("sContent"))
            if body:
                example = body
                break

    ipa = format_ipa(c.get("usphone") or c.get("ukphone") or c.get("phone"))
    etym = clean_etym((c.get("remMethod") or {}).get("val"))

    return word, pos_list, mean_list, example, ipa, etym, unit, record.get("wordRank") or 0


def read_book(cn):
    """读一本词书 -> (词 -> 数据, 单元顺序)"""
    src = download(cn)
    words, units = {}, []
    with open(src, encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            word, pos, mean, ex, ipa, etym, unit, rank = extract(json.loads(line))
            if not word:
                continue
            if unit not in units:
                units.append(unit)
            slot = words.get(word)
            if slot is None:
                words[word] = {"word": word, "unit": unit, "rank": rank,
                                "pos": pos, "mean": mean, "ex": ex, "ipa": ipa, "etym": etym}
            else:
                # 同一本书里多次出现：保留最早分册的位置，但补齐缺失的内容
                if not slot["mean"] and mean:
                    slot["mean"] = mean
                if not slot["pos"] and pos:
                    slot["pos"] = pos
                if not slot["ex"] and ex:
                    slot["ex"] = ex
                if not slot["ipa"] and ipa:
                    slot["ipa"] = ipa
                if not slot["etym"] and etym:
                    slot["etym"] = etym
    return words, units


def unit_name(u):
    m = re.search(r"(\d+)$", u)
    return "第%s册" % m.group(1) if m else u


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--embed", action="store_true", help="把六本写进 src/base.json")
    args = ap.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)

    raw = {}
    for slug, name, cn in BOOKS:
        raw[slug] = read_book(cn)

    # 读取现有 src/base.json（如雅思真经 7 元组）的优质音标与词根索引，优先复用
    base_path = ROOT / "src" / "base.json"
    base_ipa_index, base_etym_index = {}, {}
    if base_path.exists():
        cur_base = json.loads(base_path.read_text(encoding="utf-8"))
        for b in cur_base.get("books") or []:
            if b.get("id") in {slug for slug, _, _ in BOOKS}:
                continue
            for c in b.get("chapters") or []:
                for g in c.get("groups") or []:
                    for t in g:
                        if len(t) >= 7:
                            for v in str(t[1]).split("/"):
                                k = v.strip().lower()
                                if k:
                                    if t[5] and k not in base_ipa_index:
                                        base_ipa_index[k] = t[5]
                                    if t[6] and k not in base_etym_index:
                                        base_etym_index[k] = t[6]

    # 全书之间的例句 / IPA / 词根索引：跨书互补，让专四/专八也能继承共享词助记
    example_index, ipa_index, etym_index = {}, dict(base_ipa_index), dict(base_etym_index)
    for slug, _, _ in BOOKS:
        for word, d in raw[slug][0].items():
            lk = word.lower()
            if d["ex"] and word not in example_index:
                example_index[word] = d["ex"]
            if d["ipa"] and lk not in ipa_index:
                ipa_index[lk] = d["ipa"]
            if d["etym"] and lk not in etym_index:
                etym_index[lk] = d["etym"]
    filled_ex = filled_ipa = filled_etym = 0
    for slug, _, _ in BOOKS:
        for d in raw[slug][0].values():
            lk = d["word"].lower()
            if not d["ex"] and example_index.get(d["word"]):
                d["ex"] = example_index[d["word"]]
                filled_ex += 1
            if base_ipa_index.get(lk):
                d["ipa"] = base_ipa_index[lk]
            elif not d["ipa"] and ipa_index.get(lk):
                d["ipa"] = ipa_index[lk]
                filled_ipa += 1
            if base_etym_index.get(lk):
                d["etym"] = base_etym_index[lk]
            elif not d["etym"] and etym_index.get(lk):
                d["etym"] = etym_index[lk]
                filled_etym += 1

    uid = ID_BASE
    books, total, imports = [], 0, []
    for slug, name, cn in BOOKS:
        words, units = raw[slug]
        chapters = []
        ipa_n = etym_n = 0
        for u in units:
            items = sorted((w for w in words.values() if w["unit"] == u), key=lambda x: x["rank"])
            if not items:
                continue
            groups = []
            for i in range(0, len(items), GROUP_SIZE):
                row = []
                for it in items[i:i + GROUP_SIZE]:
                    uid += 1
                    pos = tidy_pos(it["pos"]) or POS_FALLBACK.get(it["word"].lower(), "")
                    mean = "；".join(dedupe(it["mean"]))[:MAX_MEANING].strip("；，, ")
                    ipa = it.get("ipa") or ""
                    etym = it.get("etym") or ""
                    if ipa:
                        ipa_n += 1
                    if etym:
                        etym_n += 1
                    row.append([uid, it["word"], pos, mean, shorten(it["ex"], MAX_EXAMPLE), ipa, etym])
                groups.append(row)
            chapters.append({"id": "c%d" % (len(chapters) + 1), "name": unit_name(u), "groups": groups})
        book = reshuffle_book({"id": slug, "name": name, "chapters": chapters})
        chapters = book["chapters"]
        books.append(book)
        n = sum(len(g) for c in chapters for g in c["groups"])
        total += n

        # 导入用的文本（保持 4 列格式与 check_words.mjs 一致）
        lines = []
        for c in chapters:
            lines.append("# %s · %s（%d 词）" % (name, c["name"], sum(len(g) for g in c["groups"])))
            for g in c["groups"]:
                for t in g:
                    lines.append("|".join([str(t[1]), str(t[2]), str(t[3]), str(t[4])]))
            lines.append("")
        (OUT / ("%s.txt" % slug)).write_text("\n".join(lines), encoding="utf-8")

        # 导入用的 JSON：词条是 [单词, 词性, 释义, 例句]，不带 id
        import_book = {
            "name": name,
            "chapters": [
                {"name": "%s · %s" % (name, c["name"]),
                 "words": [t[1:5] for g in c["groups"] for t in g]}
                for c in chapters
            ],
        }
        imports.append(import_book)
        (OUT / ("%s.json" % slug)).write_text(
            json.dumps({"books": [import_book]}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        print("%-8s %-8s 词条 %6d  分册 %d  IPA %5.1f%%  词根 %5.1f%%" % (
            slug, name, n, len(chapters), ipa_n * 100 / n, etym_n * 100 / n))

    # 合一文件：章节名只写分册名，导入时应用会自动加上词书名前缀
    combined = {
        "books": [
            {"name": b["name"],
             "chapters": [{"name": c["name"].split(" · ")[-1], "words": c["words"]} for c in b["chapters"]]}
            for b in imports
        ]
    }
    (OUT / "all-exams.json").write_text(
        json.dumps(combined, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print("六本合计 %d 词（跨书补例句 %d / 补音标 %d / 补词根 %d）-> %s" % (
        total, filled_ex, filled_ipa, filled_etym, OUT))

    if args.embed:
        base = json.loads(base_path.read_text(encoding="utf-8"))
        for b in books:
            base["books"] = [x for x in base["books"] if x["id"] != b["id"]]
            base["books"].append(b)
        text = json.dumps(base, ensure_ascii=False, separators=(",", ":"))
        if "</" in text or "<!--" in text:
            raise SystemExit("base.json 含有会破坏内嵌的字符")
        base_path.write_text(text, encoding="utf-8")
        print("已写入 %s（%d 本词书）" % (base_path, len(base["books"])))


if __name__ == "__main__":
    main()
