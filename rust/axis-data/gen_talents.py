#!/usr/bin/env python3
"""Extract talent multiplier tables from the Go kits for the Phase 0 prototype team.

Run from the repo root: python3 rust/axis-data/gen_talents.py
The output is checked in as data/talents.json; build.rs turns it into Rust statics.
"""
import ast
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SOURCES = {
    "raidenshogun": "engine/internal/characters/raiden/zz_raidenshogun.dm.go",
    "xingqiu": "engine/internal/characters/xingqiu/zz_xingqiu.dm.go",
    "bennett": "engine/internal/characters/bennett/zz_bennett.dm.go",
    "xiangling": "engine/internal/characters/xiangling/zz_xiangling.dm.go",
    "kaeya": "engine/internal/characters/kaeya/zz_kaeya.dm.go",
    "sucrose": "engine/internal/characters/sucrose/zz_sucrose.dm.go",
    "ningguang": "engine/internal/characters/ningguang/zz_ningguang.dm.go",
    "collei": "engine/internal/characters/collei/zz_collei.dm.go",
    "aratakiitto": "engine/internal/characters/itto/zz_aratakiitto.dm.go",
    "chiori": "engine/internal/characters/chiori/zz_chiori.dm.go",
    "gorou": "engine/internal/characters/gorou/zz_gorou.dm.go",
    "kaedeharakazuha": "engine/internal/characters/kazuha/zz_kaedeharakazuha.dm.go",
    "kamisatoayaka": "engine/internal/characters/ayaka/zz_kamisatoayaka.dm.go",
    "kamisatoayato": "engine/internal/characters/ayato/zz_kamisatoayato.dm.go",
    "kirara": "engine/internal/characters/kirara/zz_kirara.dm.go",
    "kujousara": "engine/internal/characters/sara/zz_kujousara.dm.go",
    "kukishinobu": "engine/internal/characters/kuki/zz_kukishinobu.dm.go",
    "sangonomiyakokomi": "engine/internal/characters/kokomi/zz_sangonomiyakokomi.dm.go",
    "sayu": "engine/internal/characters/sayu/zz_sayu.dm.go",
    "shikanoinheizou": "engine/internal/characters/heizou/zz_shikanoinheizou.dm.go",
    "thoma": "engine/internal/characters/thoma/zz_thoma.dm.go",
    "yaemiko": "engine/internal/characters/yaemiko/zz_yaemiko.dm.go",
    "yoimiya": "engine/internal/characters/yoimiya/zz_yoimiya.dm.go",
    "yumemizukimizuki": "engine/internal/characters/mizuki/zz_yumemizukimizuki.dm.go",
}


def strip_comments(text: str) -> str:
    return re.sub(r"//[^\n]*", "", text)


def extract_vars(path: Path):
    text = strip_comments(path.read_text())
    block = re.search(r"var\s*\((.*?)\n\)", text, re.S)
    if not block:
        raise SystemExit(f"no var block in {path}")
    body = block.group(1)
    result = {}
    for m in re.finditer(r"(\w+)\s*=\s*(\[\][\w\[\]]+)\s*\{", body):
        name = m.group(1)
        start = m.end() - 1
        depth = 0
        i = start
        while i < len(body):
            if body[i] == "{":
                depth += 1
            elif body[i] == "}":
                depth -= 1
                if depth == 0:
                    break
            i += 1
        literal = body[start : i + 1].replace("{", "[").replace("}", "]")
        try:
            result[name] = ast.literal_eval(literal)
        except Exception as e:
            raise SystemExit(f"failed to parse {path.name}:{name}: {e}")
    return result


def main():
    out = {}
    for char, rel in SOURCES.items():
        out[char] = extract_vars(ROOT / rel)
    dest = Path(__file__).resolve().parent / "data" / "talents.json"
    dest.write_text(json.dumps(out, separators=(",", ":")))
    for char, vars_ in out.items():
        print(char, {k: (len(v), type(v[0]).__name__) for k, v in vars_.items()})


if __name__ == "__main__":
    main()
