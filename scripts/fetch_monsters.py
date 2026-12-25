#!/usr/bin/env python3
"""Fetch monster base HP, growth curves, resistances, and HP particle drops from gi.yatta.moe.

Caches raw API responses under .engine/yatta-raw/monsters/ (gitignored).
Preserves simulator-only fields (key, aliases, freeze_resist, and 0%-HP death
drop entries) from data/monsters.json when merging or checking.

Usage:
  python3 scripts/fetch_monsters.py --check     # fetch (or use cache) and diff vs data/monsters.json
  python3 scripts/fetch_monsters.py --update    # fetch and update data/monsters.json in place
  python3 scripts/fetch_monsters.py --offline   # use cached responses only
"""

from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
import json
from pathlib import Path
import sys
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT / ".engine" / "yatta-raw" / "monsters"
DATA_PATH = ROOT / "data" / "monsters.json"

YATTA_API = "https://gi.yatta.moe/api/v2"
USER_AGENT = "teyvat-dps-lab-gamedata/1.0"
CURVE_NAMES = ("GROW_CURVE_HP", "GROW_CURVE_HP_2", "GROW_CURVE_HP_ENVIRONMENT")
RESIST_MAP = {
    "pyro": "fireSubHurt",
    "hydro": "waterSubHurt",
    "dendro": "grassSubHurt",
    "electro": "elecSubHurt",
    "anemo": "windSubHurt",
    "cryo": "iceSubHurt",
    "geo": "rockSubHurt",
    "physical": "physicalSubHurt",
}


def fetch_json(url: str, cache_path: Path, offline: bool) -> dict[str, Any]:
    if cache_path.exists() and (offline or cache_path.stat().st_size > 2):
        return json.loads(cache_path.read_text(encoding="utf-8"))
    if offline:
        raise FileNotFoundError(f"Missing cached response: {cache_path}")
    req = Request(url, headers={"User-Agent": USER_AGENT})
    with urlopen(req, timeout=20) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    cache_path.parent.mkdir(parents=True, exist_ok=True)
    cache_path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    return data


def normalize_entry(entry: dict[str, Any], old: dict[str, Any]) -> dict[str, Any]:
    props = {p["propType"]: p for p in entry.get("prop", [])}
    hp_prop = props["FIGHT_PROP_BASE_HP"]
    res_raw = entry.get("resistance") or {}
    resist = {dst: float(res_raw.get(src, 0.0) or 0.0) for dst, src in RESIST_MAP.items()}
    drops = [
        {"drop_id": int(d["id"]), "hp_percent": float(d["hpPercent"]) / 100.0}
        for d in (entry.get("hpDrops") or [])
    ]
    # yatta.moe omits the 0%-HP death drop entry that some simulator monsters include.
    old_zero_drops = [d for d in old.get("hp_drops", []) if d.get("hp_percent") == 0]
    if old_zero_drops and not any(d["hp_percent"] == 0 for d in drops):
        drops.extend(old_zero_drops)
    return {
        "id": old["id"],
        "key": old["key"],
        "base_hp": float(hp_prop["initValue"]),
        "hp_curve": hp_prop["type"],
        "freeze_resist": old["freeze_resist"],
        "resist": resist,
        "hp_drops": drops,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Fetch monster stats from gi.yatta.moe")
    parser.add_argument("--offline", action="store_true", help="Use cached raw API files only")
    parser.add_argument("--check", action="store_true", help="Diff upstream data against data/monsters.json")
    parser.add_argument("--update", action="store_true", help="Write merged result to data/monsters.json")
    parser.add_argument("--limit", type=int, default=0, help="Limit number of monsters to fetch (for testing)")
    args = parser.parse_args()

    local = json.loads(DATA_PATH.read_text(encoding="utf-8"))
    index = fetch_json(f"{YATTA_API}/chs/monster", RAW_DIR / "index.json", args.offline)["data"]["items"]
    curve_raw = fetch_json(f"{YATTA_API}/static/monsterCurve", RAW_DIR / "monsterCurve.json", args.offline)["data"]

    curves = {}
    for name in CURVE_NAMES:
        curves[name] = [float(curve_raw[str(lvl)]["curveInfos"][name]) for lvl in range(1, 201)]

    # Group local monsters by parent ID in yatta index (usually id == entry id).
    local_by_id = {m["id"]: m for m in local["monsters"].values()}
    id_to_parent: dict[int, int] = {}
    for pid_str in index:
        pid = int(pid_str)
        id_to_parent[pid] = pid

    targets = sorted(local_by_id.keys())
    if args.limit > 0:
        targets = targets[: args.limit]

    # Fetch detail pages only for parent IDs we need.
    to_fetch = sorted({id_to_parent.get(mid, mid) for mid in targets})
    entries: dict[int, dict[str, Any]] = {}
    missing_upstream: list[int] = []

    def fetch_one(pid: int) -> tuple[int, dict[str, Any] | None]:
        try:
            doc = fetch_json(f"{YATTA_API}/chs/monster/{pid}", RAW_DIR / f"{pid}.json", args.offline)
            return pid, doc.get("data")
        except (HTTPError, URLError, FileNotFoundError):
            return pid, None

    with ThreadPoolExecutor(max_workers=12) as pool:
        futs = [pool.submit(fetch_one, pid) for pid in to_fetch]
        for fut in as_completed(futs):
            pid, data = fut.result()
            if not data:
                missing_upstream.append(pid)
                continue
            for eid_str, entry in (data.get("entries") or {}).items():
                entries[int(eid_str)] = entry

    merged_monsters = dict(local["monsters"])
    matched = 0
    diffs: list[str] = []
    for mid in targets:
        old = local_by_id[mid]
        entry = entries.get(mid)
        if entry is None:
            continue
        matched += 1
        new = normalize_entry(entry, old)
        if abs(new["base_hp"] - old["base_hp"]) > max(1e-4, 1e-6 * abs(old["base_hp"])):
            diffs.append(f"{old['key']}.base_hp: {old['base_hp']} -> {new['base_hp']}")
        if new["hp_curve"] != old["hp_curve"]:
            diffs.append(f"{old['key']}.hp_curve: {old['hp_curve']} -> {new['hp_curve']}")
        for rkey in RESIST_MAP:
            if abs(new["resist"][rkey] - old["resist"][rkey]) > 1e-6:
                diffs.append(f"{old['key']}.resist.{rkey}: {old['resist'][rkey]} -> {new['resist'][rkey]}")
        if new["hp_drops"] != old["hp_drops"]:
            diffs.append(f"{old['key']}.hp_drops: {old['hp_drops']} -> {new['hp_drops']}")
        merged_monsters[old["key"]] = new

    # Check curves vs local
    curve_diffs = 0
    for name in CURVE_NAMES:
        for i, (a, b) in enumerate(zip(curves[name], local["curves"][name])):
            if abs(a - b) > max(1e-4, 1e-6 * abs(b)):
                curve_diffs += 1
                if curve_diffs <= 5:
                    diffs.append(f"curve.{name}[{i}]: {b} -> {a}")

    print(
        f"Fetched {len(entries)} entries ({len(missing_upstream)} missing upstream); "
        f"matched {matched}/{len(targets)} local monsters; {len(diffs)} diffs ({curve_diffs} curve diffs)"
    )
    for d in diffs[:20]:
        print(" ", d)

    if args.update:
        out = {"curves": curves, "monsters": merged_monsters, "aliases": local["aliases"]}
        DATA_PATH.write_text(
            json.dumps(out, ensure_ascii=False, separators=(",", ":"), sort_keys=True) + "\n",
            encoding="utf-8",
        )
        print(f"Updated {DATA_PATH}")
    elif args.check and diffs:
        sys.exit(1)


if __name__ == "__main__":
    main()
