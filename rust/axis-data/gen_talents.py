#!/usr/bin/env python3
"""Extract talent multiplier tables from the Go kits that have a Rust port.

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
    "ningguang": "engine/internal/characters/ningguang/zz_ningguang.dm.go",
    "collei": "engine/internal/characters/collei/zz_collei.dm.go",
    "chasca": "engine/internal/characters/chasca/zz_chasca.dm.go",
    "citlali": "engine/internal/characters/citlali/zz_citlali.dm.go",
    "iansan": "engine/internal/characters/iansan/zz_iansan.dm.go",
    "ifa": "engine/internal/characters/ifa/zz_ifa.dm.go",
    "kinich": "engine/internal/characters/kinich/zz_kinich.dm.go",
    "mavuika": "engine/internal/characters/mavuika/zz_mavuika.dm.go",
    "mualani": "engine/internal/characters/mualani/zz_mualani.dm.go",
    "ororon": "engine/internal/characters/ororon/zz_ororon.dm.go",
    "varesa": "engine/internal/characters/varesa/zz_varesa.dm.go",
    "xilonen": "engine/internal/characters/xilonen/zz_xilonen.dm.go",
    "aino": "engine/internal/characters/aino/zz_aino.dm.go",
    "columbina": "engine/internal/characters/columbina/zz_columbina.dm.go",
    "flins": "engine/internal/characters/flins/zz_flins.dm.go",
    "illuga": "engine/internal/characters/illuga/zz_illuga.dm.go",
    "ineffa": "engine/internal/characters/ineffa/zz_ineffa.dm.go",
    "jahoda": "engine/internal/characters/jahoda/zz_jahoda.dm.go",
    "lauma": "engine/internal/characters/lauma/zz_lauma.dm.go",
    "linnea": "engine/internal/characters/linnea/zz_linnea.dm.go",
    "zibai": "engine/internal/characters/zibai/zz_zibai.dm.go",
    # Mondstadt
    "albedo": "engine/internal/characters/albedo/zz_albedo.dm.go",
    "amber": "engine/internal/characters/amber/zz_amber.dm.go",
    "barbara": "engine/internal/characters/barbara/zz_barbara.dm.go",
    "dahlia": "engine/internal/characters/dahlia/zz_dahlia.dm.go",
    "diluc": "engine/internal/characters/diluc/zz_diluc.dm.go",
    "diona": "engine/internal/characters/diona/zz_diona.dm.go",
    "durin": "engine/internal/characters/durin/zz_durin.dm.go",
    "eula": "engine/internal/characters/eula/zz_eula.dm.go",
    "fischl": "engine/internal/characters/fischl/zz_fischl.dm.go",
    "jean": "engine/internal/characters/jean/zz_jean.dm.go",
    "kaeya": "engine/internal/characters/kaeya/zz_kaeya.dm.go",
    "klee": "engine/internal/characters/klee/zz_klee.dm.go",
    "lisa": "engine/internal/characters/lisa/zz_lisa.dm.go",
    "lohen": "engine/internal/characters/lohen/zz_lohen.dm.go",
    "mika": "engine/internal/characters/mika/zz_mika.dm.go",
    "mona": "engine/internal/characters/mona/zz_mona.dm.go",
    "noelle": "engine/internal/characters/noelle/zz_noelle.dm.go",
    "prune": "engine/internal/characters/prune/zz_prune.dm.go",
    "razor": "engine/internal/characters/razor/zz_razor.dm.go",
    "rosaria": "engine/internal/characters/rosaria/zz_rosaria.dm.go",
    "sucrose": "engine/internal/characters/sucrose/zz_sucrose.dm.go",
    "varka": "engine/internal/characters/varka/zz_varka.dm.go",
    "venti": "engine/internal/characters/venti/zz_venti.dm.go",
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
