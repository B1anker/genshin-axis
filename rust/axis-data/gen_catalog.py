#!/usr/bin/env python3
"""Add generated character/weapon entries to the Rust static catalog.

Run from the repository root after updating the fetched game data:
    python rust/axis-data/gen_catalog.py
"""
import json
from decimal import Decimal, ROUND_HALF_UP, localcontext
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CATALOG = Path(__file__).resolve().parent / "data" / "catalog.json"

ELEMENTS = {
    "anemo": "Wind", "geo": "Rock", "electro": "Electric", "dendro": "Grass",
    "hydro": "Water", "pyro": "Fire", "cryo": "Ice",
}
WEAPONS = {
    "sword": "WEAPON_SWORD_ONE_HAND", "claymore": "WEAPON_CLAYMORE",
    "polearm": "WEAPON_POLE", "bow": "WEAPON_BOW", "catalyst": "WEAPON_CATALYST",
}


def seven_significant_digits(value):
    # Go's %.7g rounds exact decimal ties away from zero; Python uses ties-to-even.
    with localcontext() as ctx:
        ctx.rounding = ROUND_HALF_UP
        return float(f"{Decimal(str(value)):.7g}")


def promotion_rows(raw):
    return [
        {
            "max_level": row["unlockMaxLevel"],
            "props": [
                # The Go catalog generator emits seven significant digits.
                {"prop": prop["key"], "value": seven_significant_digits(prop["value"])}
                for prop in row["addProps"]
            ],
        }
        for row in raw["baseStats"]["ascensions"]
    ]


def character(raw):
    props = {p["propType"]: p for p in raw["baseStats"]["props"]}
    return {
        "key": raw["id"], "rarity": raw["rarity"],
        "element": ELEMENTS[raw["element"]], "weapon_class": WEAPONS[raw["weaponType"]],
        "body": "BODY_" + raw["bodyType"], "region": "ASSOC_TYPE_" + raw["region"],
        "base_hp": props["FIGHT_PROP_BASE_HP"]["initValue"],
        "base_atk": props["FIGHT_PROP_BASE_ATTACK"]["initValue"],
        "base_def": seven_significant_digits(props["FIGHT_PROP_BASE_DEFENSE"]["initValue"]), "em": 0,
        "hp_curve": props["FIGHT_PROP_BASE_HP"]["type"],
        "atk_curve": props["FIGHT_PROP_BASE_ATTACK"]["type"],
        "def_curve": props["FIGHT_PROP_BASE_DEFENSE"]["type"],
        "promo": promotion_rows(raw),
    }


def weapon(raw):
    return {
        "key": raw["id"], "rarity": raw["rarity"], "class": WEAPONS[raw["weaponType"]],
        "props": [
            {"prop": p["propType"], "value": p["initValue"], "curve": p["type"]}
            for p in raw["baseStats"]["props"]
        ],
        "promo": promotion_rows(raw),
    }


def main():
    catalog = json.loads(CATALOG.read_text())
    for path in sorted((ROOT / "data" / "characters").glob("*.json")):
        raw = json.loads(path.read_text())
        if raw.get("region") == "INAZUMA":
            catalog["characters"][raw["id"]] = character(raw)
    for raw in json.loads((ROOT / "data" / "weapons.json").read_text()):
        if raw["id"] == "wastergreatsword":
            catalog["weapons"][raw["id"]] = weapon(raw)
    catalog["characters"] = dict(sorted(catalog["characters"].items()))
    catalog["weapons"] = dict(sorted(catalog["weapons"].items()))
    CATALOG.write_text(json.dumps(catalog, separators=(",", ":")))
    print(f"catalog: {len(catalog['characters'])} characters, {len(catalog['weapons'])} weapons")


if __name__ == "__main__":
    main()
