#!/usr/bin/env python3
"""把 src/ 下的模板、样式、脚本和基础词库合并成单文件 index.html。

用法：python3 tools/build.py
"""
import json
import pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "src"
STYLES = ["style.css", "skins.css"]
PARTS = [
    "app-core.js",
    "app-study.js",
    "app-srs.js",
    "app-skins.js",
    "app-heatmap.js",
    "app-poster.js",
    "app-ui.js",
    "app-import.js",
    "app-ocr.js",
    "app-events.js",
    "app-passage.js",
]


def main() -> None:
    template = (SRC / "template.html").read_text(encoding="utf-8")
    css = "\n".join((SRC / name).read_text(encoding="utf-8") for name in STYLES)
    base = (SRC / "base.json").read_text(encoding="utf-8")
    data = json.loads(base)  # 顺带校验词库是合法 JSON
    if "</" in base or "<!--" in base:
        raise SystemExit("base.json 含有会破坏内嵌的字符（</ 或 <!--）")
    base_safe = base.replace("</", "<\\/")
    app = "\n".join((SRC / name).read_text(encoding="utf-8") for name in PARTS)
    if "</script" in app.lower():
        raise SystemExit("脚本里不能出现 </script")
    if "</style" in css.lower():
        raise SystemExit("样式里不能出现 </style")
    wrapped = "(function () {\n'use strict';\n" + app + "\n})();"
    html = (
        template.replace("/*__CSS__*/", css)
        .replace("/*__BASE__*/", base_safe)
        .replace("/*__APP__*/", wrapped)
    )
    for token in ("/*__CSS__*/", "/*__BASE__*/", "/*__APP__*/"):
        if token in html:
            raise SystemExit("模板里还有未替换的占位符：" + token)
    out = ROOT / "index.html"
    out.write_text(html, encoding="utf-8")
    words = sum(len(g) for b in data["books"] for c in b["chapters"] for g in c["groups"])
    print("已生成 %s（%.0f KB，基础词库 %d 词）" % (out.name, out.stat().st_size / 1024, words))


if __name__ == "__main__":
    main()
