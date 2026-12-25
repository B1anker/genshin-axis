#!/usr/bin/env python3
"""Generate rust/axis-data/data/catalog.json from repo data/ (no Go dependency).

Reads:
  - data/characters.json and data/characters/<id>.json
  - data/weapons.json
  - data/curves.json

Run from the repo root:
  python3 rust/axis-data/gen_catalog.py          # write data/catalog.json
  python3 rust/axis-data/gen_catalog.py --check  # verify data/catalog.json matches data/
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "data"
OUT = Path(__file__).resolve().parent / "data" / "catalog.json"

ELE_MAP = {
    "pyro": "Fire",
    "hydro": "Water",
    "dendro": "Grass",
    "electro": "Electric",
    "anemo": "Wind",
    "cryo": "Ice",
    "geo": "Rock",
}
WEAPON_MAP = {
    "sword": "WEAPON_SWORD_ONE_HAND",
    "claymore": "WEAPON_CLAYMORE",
    "polearm": "WEAPON_POLE",
    "bow": "WEAPON_BOW",
    "catalyst": "WEAPON_CATALYST",
}
REGION_MAP = {
    "MONDSTADT": "ASSOC_TYPE_MONDSTADT",
    "LIYUE": "ASSOC_TYPE_LIYUE",
    "INAZUMA": "ASSOC_TYPE_INAZUMA",
    "SUMERU": "ASSOC_TYPE_SUMERU",
    "FONTAINE": "ASSOC_TYPE_FONTAINE",
    "NATLAN": "ASSOC_TYPE_NATLAN",
    "SNEZHNAYA": "ASSOC_TYPE_SNEZHNAYA",
    "SNEZHNAYA_STAR": "ASSOC_TYPE_SNEZHNAYA_STAR",
    "NODKRAI": "ASSOC_TYPE_NODKRAI",
    "NODKRAI_ZIBAI": "ASSOC_TYPE_NODKRAI_ZIBAI",
    "FATUI": "ASSOC_TYPE_FATUI",
    "RANGER": "ASSOC_TYPE_RANGER",
    "MAINACTOR": "ASSOC_TYPE_MAINACTOR",
    "OMNI_SCOURGE": "ASSOC_TYPE_OMNI_SCOURGE",
    "HVISION": "ASSOC_TYPE_HVISION",
}

# Explicit simulator overrides where data/ differs from the combat engine model.
CHAR_OVERRIDES = {
    "aloy": {"rarity": 4},
    "lauma": {"em": 200.0},
    "mitya": {"em": 100.0},
}


def promo_from_ascensions(ascensions):
    out = []
    for a in ascensions:
        props = [{"prop": p["key"], "value": p["value"]} for p in a.get("addProps", [])]
        out.append({"max_level": a["unlockMaxLevel"], "props": props})
    return out


def build_catalog(existing):
    curves_raw = json.loads((DATA / "curves.json").read_text(encoding="utf-8"))
    weapons_raw = json.loads((DATA / "weapons.json").read_text(encoding="utf-8"))
    chars_idx = json.loads((DATA / "characters.json").read_text(encoding="utf-8"))

    char_by_key = {c["catalogId"]: c for c in chars_idx if c.get("inCatalog")}
    weap_by_key = {w["catalogId"]: w for w in weapons_raw if w.get("inCatalog")}

    curves = {}
    for name in existing["curves"]:
        src = curves_raw["avatarCurve"] if name.endswith(("_S4", "_S5")) else curves_raw["weaponCurve"]
        curves[name] = [src[str(lvl)]["curveInfos"][name] for lvl in range(1, 101)]

    characters = {}
    for key, old in existing["characters"].items():
        entry = char_by_key[key]
        detail = json.loads((DATA / "characters" / f"{entry['id']}.json").read_text(encoding="utf-8"))
        bs = detail["baseStats"]
        props = {p["propType"]: p for p in bs["props"]}
        ovr = CHAR_OVERRIDES.get(key, {})
        region_raw = (detail.get("region") or "").upper()
        characters[key] = {
            "key": key,
            "rarity": ovr.get("rarity", detail["rarity"]),
            "element": ELE_MAP.get(detail["element"], old["element"]),
            "weapon_class": WEAPON_MAP.get(detail["weaponType"], old["weapon_class"]),
            "body": (f"BODY_{detail['bodyType']}" if detail.get("bodyType") else old["body"]),
            "region": REGION_MAP.get(region_raw, old["region"]),
            "base_hp": props["FIGHT_PROP_BASE_HP"]["initValue"],
            "base_atk": props["FIGHT_PROP_BASE_ATTACK"]["initValue"],
            "base_def": props["FIGHT_PROP_BASE_DEFENSE"]["initValue"],
            "em": ovr.get("em", props.get("FIGHT_PROP_ELEMENT_MASTERY", {}).get("initValue", 0)),
            "hp_curve": props["FIGHT_PROP_BASE_HP"]["type"],
            "atk_curve": props["FIGHT_PROP_BASE_ATTACK"]["type"],
            "def_curve": props["FIGHT_PROP_BASE_DEFENSE"]["type"],
            "promo": promo_from_ascensions(bs["ascensions"]),
        }

    weapons = {}
    for key, old in existing["weapons"].items():
        w = weap_by_key[key]
        bs = w["baseStats"]
        weapons[key] = {
            "key": key,
            "class": WEAPON_MAP.get(w["weaponType"], old["class"]),
            "rarity": w["rarity"],
            "props": [
                {"prop": p["propType"], "value": p["initValue"], "curve": p["type"]}
                for p in bs["props"]
            ],
            "promo": promo_from_ascensions(bs["ascensions"]),
        }

    return {"characters": characters, "curves": curves, "weapons": weapons}


def check_close(a, b, path=""):
    if isinstance(a, (int, float)) and isinstance(b, (int, float)):
        if abs(a - b) > max(1e-4, 1e-6 * max(abs(a), abs(b))):
            return [f"{path}: {a} != {b}"]
        return []
    if isinstance(a, list) and isinstance(b, list):
        if len(a) != len(b):
            return [f"{path}: len {len(a)} != {len(b)}"]
        errs = []
        for i, (x, y) in enumerate(zip(a, b)):
            errs.extend(check_close(x, y, f"{path}[{i}]"))
        return errs
    if isinstance(a, dict) and isinstance(b, dict):
        if set(a.keys()) != set(b.keys()):
            return [f"{path}: keys {sorted(a.keys())} != {sorted(b.keys())}"]
        errs = []
        for k in a:
            errs.extend(check_close(a[k], b[k], f"{path}.{k}"))
        return errs
    if a != b:
        return [f"{path}: {a!r} != {b!r}"]
    return []


def main():
    existing = json.loads(OUT.read_text(encoding="utf-8"))
    built = build_catalog(existing)
    if "--check" in sys.argv:
        errs = check_close(built, existing)
        if errs:
            print(f"catalog.json out of sync with data/ ({len(errs)} diffs):")
            for e in errs[:20]:
                print(" ", e)
            sys.exit(1)
        print(
            f"OK: {len(built['characters'])} chars, {len(built['weapons'])} weapons, "
            f"{len(built['curves'])} curves match data/"
        )
        return
    OUT.write_text(json.dumps(built, ensure_ascii=False, separators=(",", ":"), sort_keys=True) + "\n", encoding="utf-8")
    print(f"Wrote {OUT}: {len(built['characters'])} chars, {len(built['weapons'])} weapons, {len(built['curves'])} curves")


if __name__ == "__main__":
    main()
