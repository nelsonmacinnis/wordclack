#!/usr/bin/env python3
"""把 data/vocabulary.source.js 转成内嵌用的紧凑词库 src/base.json。

若 data/vocab_enrichment.json 存在，默认自动合入第 6、7 项（IPA 音标与中文词根助记），
保证与 tools/enrich_vocab.py 的 7 元紧凑数组格式兼容；传 --raw 可还原 5 元数组。

来源：https://github.com/hefengxian/my-ielts （src/pages/vocabulary/vocabulary.js）
该词库整理自《雅思词汇真经》，原作者声明禁止商用。
"""
import argparse
import json
import pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
ENRICHMENT_PATH = ROOT / "data" / "vocab_enrichment.json"


def main() -> None:
    parser = argparse.ArgumentParser(description="生成 src/base.json")
    parser.add_argument("--raw", action="store_true", help="忽略 vocab_enrichment.json，仅输出 5 元数组")
    args = parser.parse_args()

    src = (ROOT / "data" / "vocabulary.source.js").read_text(encoding="utf-8")
    start = src.index('{"')
    end = src.rindex("}") + 1
    data = json.loads(src[start:end])

    enrichment = {}
    if not args.raw and ENRICHMENT_PATH.exists():
        enrichment = json.loads(ENRICHMENT_PATH.read_text(encoding="utf-8"))

    chapters = []
    for i, (name, chapter) in enumerate(data.items(), start=1):
        groups = []
        for group in chapter["words"]:
            words = []
            for w in group:
                row = [
                    w["id"],
                    "/".join(w["word"]),
                    w.get("pos") or "",
                    w.get("meaning") or "",
                    w.get("example") or "",
                ]
                extra = enrichment.get(str(w["id"]))
                if extra is not None:
                    row.extend([extra[0] or "", extra[1] or ""])
                words.append(row)
            groups.append(words)
        chapters.append({"id": "c%02d" % i, "name": name, "groups": groups})
    out = {"books": [{"id": "ielts", "name": "雅思词汇真经", "chapters": chapters}]}
    text = json.dumps(out, ensure_ascii=False, separators=(",", ":"))
    (ROOT / "src" / "base.json").write_text(text, encoding="utf-8")
    count = sum(len(g) for c in chapters for g in c["groups"])
    mode = "7 元增强版" if enrichment else "5 元基础版"
    print("已生成 src/base.json（%d 章，%d 词，%s）" % (len(chapters), count, mode))


if __name__ == "__main__":
    main()
