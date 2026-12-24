#!/usr/bin/env python3
"""离线增强 wordclack 基础词库：为 22 章 3674 词补充 IPA 音标与中文词根助记。

特性：
- 数据源可核验：优先使用官方 CMUdict（ARPAbet → 标准美式学习型 IPA，支持本地缓存与离线子集
  `data/cmudict_subset.json`），结合 `data/ipa_overrides.json` 覆盖 OOV 词组与多音异义词；
  中文词根/词缀/构词助记读取可断点续跑的缓存文件 `data/etym_cache.json`。
- 严格遵守数据契约：保留原 `src/base.json` 的章节结构、词序、稳定 `id` 及前 5 项内容 100% 不变，
  仅在每条词末尾追加第 6 项 `ipa` 与第 7 项 `etym`：
  `[id, word, pos, meaning, example, ipa, etym]`
- 同步生成紧凑离线映射 `data/vocab_enrichment.json`，供 `tools/make_base.py` 兼容复用。
- 内置完整自动校验、覆盖率报告、体积对比与随机抽检。

用法：
  python3 tools/enrich_vocab.py                  # 生成 src/base.json 并运行全量校验
  python3 tools/enrich_vocab.py --fetch-cmu      # 下载/刷新完整 CMUdict 并重建 data/cmudict_subset.json
  python3 tools/enrich_vocab.py --validate       # 仅校验当前 src/base.json，不重写文件
  python3 tools/enrich_vocab.py --audit 35       # 校验并随机抽检 35 条样本（支持 --seed）
  python3 tools/enrich_vocab.py --export-missing-etym  # 导出尚未填充词根的条目列表（用于断点续跑）
"""
from __future__ import annotations

import argparse
import json
import pathlib
import random
import re
import sys
import urllib.request
from typing import Dict, List, Optional, Tuple

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
CACHE_DIR = DATA_DIR / "cache"
SOURCE_JS = DATA_DIR / "vocabulary.source.js"
BASE_JSON = ROOT / "src" / "base.json"

CMU_URL = "https://raw.githubusercontent.com/cmusphinx/cmudict/master/cmudict.dict"
CMU_CACHE = CACHE_DIR / "cmudict.dict"
CMU_SUBSET = DATA_DIR / "cmudict_subset.json"
IPA_OVERRIDES = DATA_DIR / "ipa_overrides.json"
ETYM_CACHE = DATA_DIR / "etym_cache.json"
ENRICHMENT_OUT = DATA_DIR / "vocab_enrichment.json"

# Standard ARPAbet -> learner General American IPA (Oxford / Cambridge US style)
VOWEL_BASE = {
    "AA": ("ɑ", "ɑː", "ɑː"),
    "AE": ("æ", "æ", "æ"),
    "AH": ("ə", "ʌ", "ʌ"),
    "AO": ("ɔ", "ɔː", "ɔː"),
    "AW": ("aʊ", "aʊ", "aʊ"),
    "AY": ("aɪ", "aɪ", "aɪ"),
    "EH": ("e", "e", "e"),
    "ER": ("ər", "ɜːr", "ɜːr"),
    "EY": ("eɪ", "eɪ", "eɪ"),
    "IH": ("ɪ", "ɪ", "ɪ"),
    "IY": ("i", "iː", "iː"),
    "OW": ("oʊ", "oʊ", "oʊ"),
    "OY": ("ɔɪ", "ɔɪ", "ɔɪ"),
    "UH": ("ʊ", "ʊ", "ʊ"),
    "UW": ("u", "uː", "uː"),
}

CONSONANT_MAP = {
    "B": "b",
    "CH": "tʃ",
    "D": "d",
    "DH": "ð",
    "F": "f",
    "G": "ɡ",
    "HH": "h",
    "JH": "dʒ",
    "K": "k",
    "L": "l",
    "M": "m",
    "N": "n",
    "NG": "ŋ",
    "P": "p",
    "R": "r",
    "S": "s",
    "SH": "ʃ",
    "T": "t",
    "TH": "θ",
    "V": "v",
    "W": "w",
    "Y": "j",
    "Z": "z",
    "ZH": "ʒ",
}

# Valid English syllable onsets (ARPAbet tuples) for Maximal Onset Principle (MOP)
ONSETS_2 = {
    ("P", "L"), ("P", "R"), ("P", "Y"),
    ("B", "L"), ("B", "R"), ("B", "Y"),
    ("T", "R"), ("T", "W"), ("T", "Y"),
    ("D", "R"), ("D", "W"), ("D", "Y"),
    ("K", "L"), ("K", "R"), ("K", "W"), ("K", "Y"),
    ("G", "L"), ("G", "R"), ("G", "W"), ("G", "Y"),
    ("F", "L"), ("F", "R"), ("F", "Y"),
    ("V", "Y"),
    ("TH", "R"), ("TH", "W"),
    ("S", "P"), ("S", "T"), ("S", "K"), ("S", "M"), ("S", "N"),
    ("S", "L"), ("S", "W"), ("S", "Y"),
    ("SH", "R"),
    ("HH", "Y"),
    ("M", "Y"),
    ("N", "Y"),
    ("L", "Y"),
}

ONSETS_3 = {
    ("S", "P", "L"), ("S", "P", "R"), ("S", "P", "Y"),
    ("S", "T", "R"),
    ("S", "K", "L"), ("S", "K", "R"), ("S", "K", "W"), ("S", "K", "Y"),
}

ALLOWED_IPA_CHARS = set(
    "/; ˈˌːɑæəʌɔʊɪiueoaɛɜɝɚpbtdkɡfvθðszʃʒhmnŋlrwj"
)

BANNED_ETYM_PATTERNS = [
    "</",
    "<!--",
    "谐音",
    "读音像",
    "听起来像",
    "长得像",
    "记忆口诀",
    "\n",
    "\r",
    "\t",
]


def is_vowel(phone: str) -> bool:
    return phone[-1] in "012" and phone[:-1] in VOWEL_BASE


def split_cluster_mop(cluster: List[str]) -> Tuple[List[str], List[str]]:
    """Split intervocalic consonant cluster into (coda, onset) by Maximal Onset Principle."""
    n = len(cluster)
    if n == 0:
        return [], []
    if n >= 3 and tuple(cluster[-3:]) in ONSETS_3:
        return cluster[:-3], cluster[-3:]
    if n >= 2 and tuple(cluster[-2:]) in ONSETS_2:
        return cluster[:-2], cluster[-2:]
    if cluster[-1] == "NG":
        # /ŋ/ cannot start an English syllable
        return cluster, []
    return cluster[:-1], cluster[-1:]


def arpabet_to_ipa(phones: List[str]) -> str:
    """Convert a CMUdict ARPAbet phoneme list into clean learner General American IPA."""
    # Expand prevocalic ER0 -> AH0 + R so MOP places R in the following syllable onset
    # (e.g. horizon -> /həˈraɪzən/, marine -> /məˈriːn/, generator -> /ˈdʒenəˌreɪtər/).
    expanded: List[str] = []
    for i, p in enumerate(phones):
        if p == "ER0" and i + 1 < len(phones) and is_vowel(phones[i + 1]):
            expanded.extend(["AH0", "R"])
        else:
            expanded.append(p)
    phones = expanded

    # Fix CMUdict entries with multiple primary stresses ('1'): demote earlier ones to '2'
    primary_indices = [i for i, p in enumerate(phones) if p.endswith("1")]
    if len(primary_indices) > 1:
        for idx in primary_indices[:-1]:
            phones[idx] = phones[idx][:-1] + "2"

    vowel_indices = [i for i, p in enumerate(phones) if is_vowel(p)]
    if not vowel_indices:
        return "/" + "".join(CONSONANT_MAP.get(p, "") for p in phones) + "/"

    # Build syllables: list of (stress_int, [phonemes])
    syllables: List[Tuple[int, List[str]]] = []
    start = 0
    for s_idx, v_idx in enumerate(vowel_indices):
        stress = int(phones[v_idx][-1])
        if s_idx == len(vowel_indices) - 1:
            syl = phones[start:]
            syllables.append((stress, syl))
        else:
            next_v = vowel_indices[s_idx + 1]
            cluster = phones[v_idx + 1 : next_v]
            coda, _onset = split_cluster_mop(cluster)
            end = v_idx + 1 + len(coda)
            syllables.append((stress, phones[start:end]))
            start = end

    multi_syllable = len(syllables) > 1
    out_parts: List[str] = []
    for stress, syl in syllables:
        if multi_syllable:
            if stress == 1:
                out_parts.append("ˈ")
            elif stress == 2:
                out_parts.append("ˌ")
        for p in syl:
            if is_vowel(p):
                base, st = p[:-1], int(p[-1])
                out_parts.append(VOWEL_BASE[base][st])
            else:
                out_parts.append(CONSONANT_MAP.get(p, ""))

    ipa = "".join(out_parts)
    # Collapse rare adjacent identical vowel length marks or glitches
    return f"/{ipa}/"


def load_source_structure() -> dict:
    """Parse data/vocabulary.source.js into the exact canonical 5-element base structure."""
    src = SOURCE_JS.read_text(encoding="utf-8")
    start = src.index('{"')
    end = src.rindex("}") + 1
    data = json.loads(src[start:end])
    chapters = []
    for i, (name, chapter) in enumerate(data.items(), start=1):
        groups = []
        for group in chapter["words"]:
            words = [
                [
                    w["id"],
                    "/".join(w["word"]),
                    w.get("pos") or "",
                    w.get("meaning") or "",
                    w.get("example") or "",
                ]
                for w in group
            ]
            groups.append(words)
        chapters.append({"id": f"c{i:02d}", "name": name, "groups": groups})
    return {"books": [{"id": "ielts", "name": "雅思词汇真经", "chapters": chapters}]}


def parse_cmudict(path: pathlib.Path) -> Dict[str, List[str]]:
    """Parse CMUdict preserving the primary (unnumbered) pronunciation for each lowercase word."""
    cmu: Dict[str, List[str]] = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        if not line or line.startswith(";;;"):
            continue
        parts = line.split()
        raw_word = parts[0]
        # Ignore numbered alternates if primary already seen
        m = re.match(r"^(.+)\(\d+\)$", raw_word)
        word = (m.group(1) if m else raw_word).lower()
        if word in cmu:
            continue
        phones: List[str] = []
        for tok in parts[1:]:
            if tok.startswith("#"):
                break
            phones.append(tok)
        if phones:
            cmu[word] = phones
    return cmu


def load_or_build_cmu_subset(
    source_data: dict,
    cmu_path: pathlib.Path,
    fetch_cmu: bool = False,
) -> Dict[str, List[str]]:
    """Load distilled offline CMUdict subset, or build/refresh it from full cmudict.dict."""
    if not fetch_cmu and CMU_SUBSET.exists():
        raw = json.loads(CMU_SUBSET.read_text(encoding="utf-8"))
        return {k: v.split() for k, v in raw.items() if k != "_meta"}

    if fetch_cmu or not cmu_path.exists():
        cmu_path.parent.mkdir(parents=True, exist_ok=True)
        print(f"正在下载 CMUdict → {cmu_path} ...")
        urllib.request.urlretrieve(CMU_URL, cmu_path)

    full_cmu = parse_cmudict(cmu_path)
    subset: Dict[str, str] = {}
    for b in source_data["books"]:
        for c in b["chapters"]:
            for g in c["groups"]:
                for entry in g:
                    for variant in entry[1].split("/"):
                        key = variant.strip().lower()
                        if key in full_cmu and key not in subset:
                            subset[key] = " ".join(full_cmu[key])

    payload = {
        "_meta": {
            "source": CMU_URL,
            "license": "BSD-2-Clause (CMU Pronouncing Dictionary)",
            "entries": len(subset),
        },
        **dict(sorted(subset.items())),
    }
    CMU_SUBSET.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print(f"已写入离线 CMUdict 子集 {CMU_SUBSET.relative_to(ROOT)}（{len(subset)} 词条）")
    return {k: v.split() for k, v in subset.items()}


def load_json_dict(path: pathlib.Path) -> Dict[str, str]:
    if not path.exists():
        return {}
    raw = json.loads(path.read_text(encoding="utf-8"))
    return {str(k): str(v) for k, v in raw.items() if k != "_meta"}


def resolve_ipa(
    wid: int,
    raw_word: str,
    cmu_subset: Dict[str, List[str]],
    overrides: Dict[str, str],
) -> Tuple[str, str]:
    """Return (ipa_str, source_tag) for a vocabulary entry."""
    sid = str(wid)
    if sid in overrides:
        return overrides[sid].strip(), "override"

    variants = [v.strip() for v in raw_word.split("/") if v.strip()]
    for v in variants:
        key = v.lower()
        if key in cmu_subset:
            return arpabet_to_ipa(cmu_subset[key]), "cmudict"

    return "", "missing"


def validate_base_json(
    source_data: dict,
    base_path: pathlib.Path,
    audit_n: int = 0,
    seed: int = 42,
) -> bool:
    """Strictly validate src/base.json against source_data and format contracts."""
    if not base_path.exists():
        print(f"FAIL: {base_path} 不存在", file=sys.stderr)
        return False

    raw_text = base_path.read_text(encoding="utf-8")
    struct_errors: List[str] = []
    errors: List[str] = []
    warnings: List[str] = []

    if "</" in raw_text or "<!--" in raw_text:
        errors.append("src/base.json 含有会破坏 tools/build.py 内嵌的字符（</ 或 <!--）")

    try:
        enriched = json.loads(raw_text)
    except json.JSONDecodeError as exc:
        print(f"FAIL: src/base.json 不是合法 JSON: {exc}", file=sys.stderr)
        return False

    src_books = source_data["books"]
    enr_books = enriched.get("books", [])
    if len(src_books) != len(enr_books):
        struct_errors.append(f"books 数量不一致: {len(enr_books)} != {len(src_books)}")

    total = 0
    ipa_filled = 0
    etym_filled = 0
    all_entries: List[Tuple[str, list]] = []
    src_ids: List[int] = []
    enr_ids: List[int] = []

    for sb, eb in zip(src_books, enr_books):
        if sb["id"] != eb.get("id") or sb["name"] != eb.get("name"):
            struct_errors.append(f"book 元信息变更: {eb.get('id')}/{eb.get('name')}")
        sc_list = sb["chapters"]
        ec_list = eb.get("chapters", [])
        if len(sc_list) != len(ec_list):
            struct_errors.append(f"章节数不一致: {len(ec_list)} != {len(sc_list)}")
        for sc, ec in zip(sc_list, ec_list):
            if sc["id"] != ec.get("id") or sc["name"] != ec.get("name"):
                struct_errors.append(f"章节元信息变更: {sc['id']} vs {ec.get('id')}")
            sg_list = sc["groups"]
            eg_list = ec.get("groups", [])
            if len(sg_list) != len(eg_list):
                struct_errors.append(f"章节 {sc['id']} 分组数不一致: {len(eg_list)} != {len(sg_list)}")
            for sg, eg in zip(sg_list, eg_list):
                if len(sg) != len(eg):
                    struct_errors.append(f"章节 {sc['id']} 分组词数不一致")
                for sw, ew in zip(sg, eg):
                    total += 1
                    src_ids.append(sw[0])
                    if not isinstance(ew, list) or len(ew) != 7:
                        struct_errors.append(f"ID {sw[0]} 长度非 7: {ew!r}")
                        continue
                    enr_ids.append(ew[0])
                    if ew[:5] != sw[:5]:
                        struct_errors.append(f"ID {sw[0]} 前 5 项不一致: {ew[:5]!r} != {sw[:5]!r}")
                    ipa, etym = ew[5], ew[6]
                    if not isinstance(ipa, str) or not isinstance(etym, str):
                        errors.append(f"ID {sw[0]} ipa/etym 非字符串")
                        continue
                    if ipa:
                        ipa_filled += 1
                        parts = [p.strip() for p in ipa.split(";")]
                        for p in parts:
                            if not (p.startswith("/") and p.endswith("/") and len(p) >= 3):
                                errors.append(f"ID {sw[0]} ({ew[1]}) IPA 格式异常: {ipa!r}")
                            if p.count("ˈ") > 1:
                                warnings.append(f"ID {sw[0]} ({ew[1]}) IPA 含多个主重音: {ipa!r}")
                            bad_chars = set(p) - ALLOWED_IPA_CHARS
                            if bad_chars:
                                errors.append(f"ID {sw[0]} ({ew[1]}) IPA 含非法字符 {bad_chars}: {ipa!r}")
                    if etym:
                        etym_filled += 1
                        if len(etym) < 15 or len(etym) > 45:
                            errors.append(f"ID {sw[0]} ({ew[1]}) etym 长度越界({len(etym)}): {etym!r}")
                        for pat in BANNED_ETYM_PATTERNS:
                            if pat in etym:
                                errors.append(f"ID {sw[0]} ({ew[1]}) etym 含禁止模式 {pat!r}: {etym!r}")
                    all_entries.append((sc["name"], ew))

    if total != 3674:
        struct_errors.append(f"总词数不是 3674: {total}")
    if src_ids != enr_ids or len(set(enr_ids)) != 3674:
        struct_errors.append("id 集合或词序与原始 base.json 不一致")

    all_errors = struct_errors + errors
    orig_text = json.dumps(source_data, ensure_ascii=False, separators=(",", ":"))
    orig_bytes = len(orig_text.encode("utf-8"))
    new_bytes = len(raw_text.encode("utf-8"))

    print("=== 校验与覆盖率报告 ===")
    print(f"章节数: {len(enr_books[0]['chapters'])} / 22")
    print(f"总词数: {total} / 3674（前 5 项 & id 顺序一致性: {'通过' if not struct_errors else '有错误'}）")
    print(f"内嵌安全（无 </ 或 <!--）: {'通过' if ('</' not in raw_text and '<!--' not in raw_text) else '失败'}")
    print(f"IPA 覆盖率: {ipa_filled}/{total} ({ipa_filled / total * 100:.2f}%)")
    print(f"词根助记覆盖率: {etym_filled}/{total} ({etym_filled / total * 100:.2f}%)")
    print(
        f"src/base.json 体积: {orig_bytes:,} B ({orig_bytes / 1024:.1f} KB) → "
        f"{new_bytes:,} B ({new_bytes / 1024:.1f} KB), 增量 +{new_bytes - orig_bytes:,} B (+{(new_bytes - orig_bytes) / 1024:.1f} KB)"
    )
    if warnings:
        print(f"警告 ({len(warnings)} 条，展示前 10):")
        for w in warnings[:10]:
            print("  WARN:", w)
    if all_errors:
        print(f"错误 ({len(all_errors)} 条，展示前 30):", file=sys.stderr)
        for e in all_errors[:30]:
            print("  ERR:", e, file=sys.stderr)
        return False

    print("校验结果: PASS（全部契约校验通过）")

    if audit_n > 0:
        rng = random.Random(seed)
        sample = rng.sample(all_entries, min(audit_n, len(all_entries)))
        print(f"\n=== 随机抽检 {len(sample)} 词（seed={seed}）===")
        for chap, ew in sample:
            wid, word, pos, meaning, _ex, ipa, etym = ew
            etym_disp = f"{etym} ({len(etym)}字)" if etym else '""（留空）'
            print(f"[{wid:4d}] {word} ({pos}) | {meaning[:18]} | {ipa} | {etym_disp}")
    return True


def main() -> None:
    parser = argparse.ArgumentParser(description="wordclack 离线词库 IPA + 词根助记增强与校验脚本")
    parser.add_argument("--fetch-cmu", action="store_true", help="下载/刷新完整 CMUdict 并重建离线子集")
    parser.add_argument("--cmu-file", type=pathlib.Path, default=CMU_CACHE, help="本地 cmudict.dict 路径")
    parser.add_argument("--validate", action="store_true", help="仅校验当前 src/base.json")
    parser.add_argument("--audit", type=int, default=0, help="随机抽检 N 条样本（默认 0）")
    parser.add_argument("--seed", type=int, default=42, help="随机抽检种子")
    parser.add_argument(
        "--export-missing-etym",
        action="store_true",
        help="导出尚未在 data/etym_cache.json 中的词条数量（断点续跑检查）",
    )
    args = parser.parse_args()

    source_data = load_source_structure()

    if args.validate:
        ok = validate_base_json(source_data, BASE_JSON, audit_n=args.audit, seed=args.seed)
        raise SystemExit(0 if ok else 1)

    cmu_subset = load_or_build_cmu_subset(source_data, args.cmu_file, fetch_cmu=args.fetch_cmu)
    overrides = load_json_dict(IPA_OVERRIDES)
    etym_cache = load_json_dict(ETYM_CACHE)

    if args.export_missing_etym:
        missing = []
        for b in source_data["books"]:
            for c in b["chapters"]:
                for g in c["groups"]:
                    for ew in g:
                        if str(ew[0]) not in etym_cache:
                            missing.append((ew[0], ew[1], ew[2], ew[3]))
        print(f"已缓存词根条数: {len(etym_cache)}，待补充条数: {len(missing)}")
        return

    enrichment_map: Dict[str, List[str]] = {}
    ipa_sources = {"cmudict": 0, "override": 0, "missing": 0}

    enriched = json.loads(json.dumps(source_data, ensure_ascii=False))
    for b in enriched["books"]:
        for c in b["chapters"]:
            for g in c["groups"]:
                for entry in g:
                    wid = entry[0]
                    sid = str(wid)
                    ipa, src_tag = resolve_ipa(wid, entry[1], cmu_subset, overrides)
                    ipa_sources[src_tag] += 1
                    etym = etym_cache.get(sid, "").strip()
                    entry.extend([ipa, etym])
                    enrichment_map[sid] = [ipa, etym]

    ENRICHMENT_OUT.write_text(
        json.dumps(enrichment_map, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )

    out_text = json.dumps(enriched, ensure_ascii=False, separators=(",", ":"))
    if "</" in out_text or "<!--" in out_text:
        raise SystemExit("生成失败：内容含有破坏内嵌的字符（</ 或 <!--）")
    BASE_JSON.write_text(out_text, encoding="utf-8")

    print(
        f"已生成 src/base.json 与 data/vocab_enrichment.json"
        f"（IPA 来源: cmudict={ipa_sources['cmudict']}, override={ipa_sources['override']}, missing={ipa_sources['missing']}）"
    )
    ok = validate_base_json(source_data, BASE_JSON, audit_n=args.audit, seed=args.seed)
    raise SystemExit(0 if ok else 1)


if __name__ == "__main__":
    main()
