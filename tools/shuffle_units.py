#!/usr/bin/env python3
"""将 src/base.json 中除雅思词汇真经（ielts）外的 6 本大词书按固定种子确定性乱序并拆分为 200 词单元。

设计不变量：
  1. ielts（22 个主题章节）保持原封不动。
  2. 其余 6 本（cet4 / cet6 / kaoyan / tem4 / tem8 / toefl）先按全局整数 id（t[0]）
     归范排序后再用基于 book.id 的确定性 Mulberry32 Fisher-Yates 洗牌，确保重复运行完全幂等。
  3. 每单元 200 词（Unit 01、Unit 02…，id 沿用 c1、c2…），若末单元不足 50 词则并入上一单元；
     单元内部保持每 10 词一组（groups）。
  4. 每条词的全局整数 id 及全部 7 元组字段一字不改，老用户 localStorage 进度（b<id>）100% 无损保留。

用法：
  python3 tools/shuffle_units.py          # 原地更新 src/base.json
  python3 tools/shuffle_units.py --check  # 仅校验不写文件
"""
import argparse
import hashlib
import json
import pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
BASE_PATH = ROOT / "src" / "base.json"

TARGET_BOOKS = ("cet4", "cet6", "kaoyan", "tem4", "tem8", "toefl")
UNIT_SIZE = 200
MIN_TAIL = 50
GROUP_SIZE = 10
SEED_SALT = "wordclack:units:v1"


def seed_for_book(book_id: str) -> int:
    digest = hashlib.sha256(f"{SEED_SALT}:{book_id}".encode("utf-8")).digest()
    return int.from_bytes(digest[:4], "big")


def shuffle_deterministic(items: list, book_id: str) -> list:
    """先按全局整数 id 排序再做 32-bit Mulberry32 Fisher-Yates 确定性洗牌（完全幂等）。"""
    out = sorted(items, key=lambda t: t[0])
    state = seed_for_book(book_id)
    for i in range(len(out) - 1, 0, -1):
        state = (state + 0x6D2B79F5) & 0xFFFFFFFF
        t = ((state ^ (state >> 15)) * (1 | state)) & 0xFFFFFFFF
        t = (t + (((t ^ (t >> 7)) * (61 | t)) & 0xFFFFFFFF)) ^ t
        r = (t ^ (t >> 14)) & 0xFFFFFFFF
        j = (r * (i + 1)) >> 32
        out[i], out[j] = out[j], out[i]
    return out


def split_units(words: list, unit_size: int = UNIT_SIZE, min_tail: int = MIN_TAIL, group_size: int = GROUP_SIZE) -> list:
    """将扁平词列表按每单元 unit_size 词拆分；末单元 < min_tail 词时并入上一单元。"""
    chunks = [words[i:i + unit_size] for i in range(0, len(words), unit_size)]
    if len(chunks) >= 2 and len(chunks[-1]) < min_tail:
        chunks[-2].extend(chunks[-1])
        chunks.pop()
    chapters = []
    for idx, chunk in enumerate(chunks, start=1):
        groups = [chunk[i:i + group_size] for i in range(0, len(chunk), group_size)]
        chapters.append({
            "id": "c%d" % idx,
            "name": "Unit %02d" % idx,
            "groups": groups,
        })
    return chapters


def reshuffle_book(book: dict) -> dict:
    """对单本词书执行确定性乱序分单元，保持词条元组一字不改。"""
    flat = [t for c in book.get("chapters", []) for g in c.get("groups", []) for t in g]
    shuffled = shuffle_deterministic(flat, book["id"])
    chapters = split_units(shuffled)
    return {
        "id": book["id"],
        "name": book["name"],
        "chapters": chapters,
    }


def _tuple_key(t: list) -> tuple:
    return tuple(t)


def main() -> None:
    ap = argparse.ArgumentParser(description="对 src/base.json 中非雅思 6 本大词书做固定种子乱序分单元")
    ap.add_argument("--check", action="store_true", help="仅校验结果与当前文件是否一致，不写文件")
    args = ap.parse_args()

    raw_text = BASE_PATH.read_text(encoding="utf-8")
    data = json.loads(raw_text)

    before_books = {b["id"]: b for b in data.get("books", [])}
    ielts_before = json.dumps(before_books["ielts"], ensure_ascii=False, separators=(",", ":"))

    new_books = []
    for b in data.get("books", []):
        bid = b["id"]
        if bid not in TARGET_BOOKS:
            new_books.append(b)
            continue
        before_tuples = [_tuple_key(t) for c in b["chapters"] for g in c["groups"] for t in g]
        nb = reshuffle_book(b)
        after_tuples = [_tuple_key(t) for c in nb["chapters"] for g in c["groups"] for t in g]
        if len(before_tuples) != len(after_tuples) or set(before_tuples) != set(after_tuples):
            raise SystemExit(f"不变量校验失败：{bid} 词条内容或数量发生变动")
        new_books.append(nb)

        unit_lens = [sum(len(g) for g in c["groups"]) for c in nb["chapters"]]
        first_words = [t[1] for t in nb["chapters"][0]["groups"][0][:5]]
        print("%-7s %-6s %5d 词 -> %2d 单元（首单元 %d 词 / 末单元 %d 词）Unit 01 首5词: %s" % (
            bid, nb["name"], len(after_tuples), len(nb["chapters"]),
            unit_lens[0], unit_lens[-1], ", ".join(first_words)
        ))

    out_data = {"books": new_books}
    ielts_after = json.dumps(
        next(b for b in out_data["books"] if b["id"] == "ielts"),
        ensure_ascii=False, separators=(",", ":"),
    )
    if ielts_before != ielts_after:
        raise SystemExit("不变量校验失败：ielts 发生意外改动")

    out_text = json.dumps(out_data, ensure_ascii=False, separators=(",", ":"))
    if "</" in out_text or "<!--" in out_text:
        raise SystemExit("base.json 含有会破坏内嵌的字符（</ 或 <!--）")

    if args.check:
        if out_text != raw_text:
            raise SystemExit("校验失败：src/base.json 与确定性乱序分单元结果不一致")
        print("✓ 校验通过：src/base.json 已是最新确定性乱序分单元结果")
        return

    BASE_PATH.write_text(out_text, encoding="utf-8")
    total_words = sum(len(g) for b in new_books for c in b["chapters"] for g in c["groups"])
    total_chaps = sum(len(b["chapters"]) for b in new_books)
    print("已更新 %s（%d 本词书，%d 章节/单元，%d 词条）" % (BASE_PATH.name, len(new_books), total_chaps, total_words))


if __name__ == "__main__":
    main()
