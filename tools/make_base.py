#!/usr/bin/env python3
"""把 data/vocabulary.source.js 转成内嵌用的紧凑词库 src/base.json。

来源：https://github.com/hefengxian/my-ielts （src/pages/vocabulary/vocabulary.js）
该词库整理自《雅思词汇真经》，原作者声明禁止商用。
"""
import json
import pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent


def main() -> None:
    src = (ROOT / "data" / "vocabulary.source.js").read_text(encoding="utf-8")
    start = src.index('{"')
    end = src.rindex("}") + 1
    data = json.loads(src[start:end])
    chapters = []
    for i, (name, chapter) in enumerate(data.items(), start=1):
        groups = []
        for group in chapter["words"]:
            words = [
                [w["id"], "/".join(w["word"]), w.get("pos") or "", w.get("meaning") or "", w.get("example") or ""]
                for w in group
            ]
            groups.append(words)
        chapters.append({"id": "c%02d" % i, "name": name, "groups": groups})
    out = {"books": [{"id": "ielts", "name": "雅思词汇真经", "chapters": chapters}]}
    text = json.dumps(out, ensure_ascii=False, separators=(",", ":"))
    (ROOT / "src" / "base.json").write_text(text, encoding="utf-8")
    count = sum(len(g) for c in chapters for g in c["groups"])
    print("已生成 src/base.json（%d 章，%d 词）" % (len(chapters), count))


if __name__ == "__main__":
    main()
