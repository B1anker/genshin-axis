#!/usr/bin/env python3
"""Generate or validate rust/axis-data/data/monsters.json from data/monsters.json (no Go dependency).

Run from the repo root:
  python3 rust/axis-data/gen_monsters.py          # write rust/axis-data/data/monsters.json
  python3 rust/axis-data/gen_monsters.py --check  # validate schema & sync with data/monsters.json
"""
import json
import math
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "data" / "monsters.json"
OUT = Path(__file__).resolve().parent / "data" / "monsters.json"
RESIST_KEYS = ("pyro", "hydro", "dendro", "electro", "anemo", "cryo", "geo", "physical")


def validate(doc):
    curves = doc["curves"]
    monsters = doc["monsters"]
    aliases = doc["aliases"]
    assert curves and monsters and aliases, "empty curves/monsters/aliases"
    ids = set()
    for name, vals in curves.items():
        assert len(vals) >= 100, f"curve {name} shorter than 100"
        assert all(isinstance(v, (int, float)) and math.isfinite(v) and v >= 0 for v in vals), f"bad curve {name}"
    for key, m in monsters.items():
        assert m["key"] == key, f"key mismatch for {key}"
        assert m["id"] not in ids, f"duplicate id {m['id']}"
        ids.add(m["id"])
        assert m["hp_curve"] in curves, f"unknown curve {m['hp_curve']} for {key}"
        assert math.isfinite(m["base_hp"]) and m["base_hp"] >= 0, f"bad base_hp for {key}"
        assert math.isfinite(m["freeze_resist"]), f"bad freeze_resist for {key}"
        r = m["resist"]
        assert all(k in r and math.isfinite(r[k]) for k in RESIST_KEYS), f"bad resist for {key}"
        for d in m["hp_drops"]:
            assert isinstance(d["drop_id"], int), f"bad drop_id for {key}"
            assert 0.0 <= d["hp_percent"] <= 1.0, f"bad hp_percent for {key}"
    for alias, mid in aliases.items():
        assert alias and mid in ids, f"dangling alias {alias} -> {mid}"


def main():
    src_text = SRC.read_text(encoding="utf-8")
    doc = json.loads(src_text)
    validate(doc)
    if "--check" in sys.argv:
        out_doc = json.loads(OUT.read_text(encoding="utf-8"))
        if doc != out_doc:
            print("rust/axis-data/data/monsters.json does not match data/monsters.json")
            sys.exit(1)
        print(
            f"OK: {len(doc['monsters'])} monsters, {len(doc['curves'])} curves, "
            f"{len(doc['aliases'])} aliases match data/monsters.json"
        )
        return
    OUT.write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":"), sort_keys=True) + "\n", encoding="utf-8")
    print(f"Wrote {OUT}: {len(doc['monsters'])} monsters, {len(doc['curves'])} curves, {len(doc['aliases'])} aliases")


if __name__ == "__main__":
    main()
