#!/usr/bin/env python3
"""Fetch and structure Genshin Impact characters, skills, talents, constellations,
weapons, artifact sets, stat curves, and icons from gi.yatta.moe (with Enka fallback
for missing icon assets).

Usage:
  python3 scripts/fetch_gamedata.py                # fetch raw, build JSON, download icons
  python3 scripts/fetch_gamedata.py --offline      # use local data, check cached icons
  python3 scripts/fetch_gamedata.py --skip-icons   # skip downloading icons
  python3 scripts/fetch_gamedata.py --icons-only   # only download icons from built data
"""

from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
import json
from pathlib import Path
import re
import sys
import time
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT / ".engine" / "yatta-raw"
DATA_DIR = ROOT / "data"
ICON_DIR = DATA_DIR / "icons"
CATALOG_PATH = ROOT / "public" / "catalog.json"

YATTA_API = "https://gi.yatta.moe/api/v2"
AVATAR_VERSION = "7.3"
YATTA_UI = "https://gi.yatta.moe/assets/UI"
ENKA_UI = "https://enka.network/ui"
USER_AGENT = "teyvat-dps-lab-gamedata/1.0"

ELEMENT_MAP = {
    "Fire": ("pyro", "火"),
    "Water": ("hydro", "水"),
    "Ice": ("cryo", "冰"),
    "Electric": ("electro", "雷"),
    "Grass": ("dendro", "草"),
    "Rock": ("geo", "岩"),
    "Wind": ("anemo", "风"),
}

WEAPON_TYPE_MAP = {
    "WEAPON_SWORD_ONE_HAND": ("sword", "单手剑"),
    "WEAPON_CLAYMORE": ("claymore", "双手剑"),
    "WEAPON_POLE": ("polearm", "长柄武器"),
    "WEAPON_BOW": ("bow", "弓"),
    "WEAPON_CATALYST": ("catalyst", "法器"),
    "单手剑": ("sword", "单手剑"),
    "双手剑": ("claymore", "双手剑"),
    "长柄武器": ("polearm", "长柄武器"),
    "弓": ("bow", "弓"),
    "法器": ("catalyst", "法器"),
}

REGION_MAP = {
    "MONDSTADT": "蒙德",
    "LIYUE": "璃月",
    "INAZUMA": "稻妻",
    "SUMERU": "须弥",
    "FONTAINE": "枫丹",
    "NATLAN": "纳塔",
    "NODKRAI": "挪德卡莱",
    "NODKRAI_ZIBAI": "璃月",
    "SNEZHNAYA": "至冬",
    "SNEZHNAYA_STAR": "至冬",
    "MAINACTOR": "主角",
    "FATUI": "愚人众",
    "RANGER": "游侠",
    "HVISION": "魔女会",
    "OMNI_SCOURGE": "寰宇劫灭",
}

RELIC_SLOT_MAP = {
    "EQUIP_BRACER": ("flower", "生之花"),
    "EQUIP_NECKLACE": ("plume", "死之羽"),
    "EQUIP_SHOES": ("sands", "时之沙"),
    "EQUIP_RING": ("goblet", "空之杯"),
    "EQUIP_DRESS": ("circlet", "理之冠"),
}

CHAR_LEVEL_POINTS = [
    ("1", 1, 0),
    ("20", 20, 0),
    ("20+", 20, 1),
    ("40", 40, 1),
    ("40+", 40, 2),
    ("50", 50, 2),
    ("50+", 50, 3),
    ("60", 60, 3),
    ("60+", 60, 4),
    ("70", 70, 4),
    ("70+", 70, 5),
    ("80", 80, 5),
    ("80+", 80, 6),
    ("90", 90, 6),
    ("95", 95, 6),
    ("100", 100, 6),
]

WEAPON_LEVEL_POINTS_HIGH = [
    ("1", 1, 0),
    ("20", 20, 0),
    ("20+", 20, 1),
    ("40", 40, 1),
    ("40+", 40, 2),
    ("50", 50, 2),
    ("50+", 50, 3),
    ("60", 60, 3),
    ("60+", 60, 4),
    ("70", 70, 4),
    ("70+", 70, 5),
    ("80", 80, 5),
    ("80+", 80, 6),
    ("90", 90, 6),
]

WEAPON_LEVEL_POINTS_LOW = [
    ("1", 1, 0),
    ("20", 20, 0),
    ("20+", 20, 1),
    ("40", 40, 1),
    ("40+", 40, 2),
    ("50", 50, 2),
    ("50+", 50, 3),
    ("60", 60, 3),
    ("60+", 60, 4),
    ("70", 70, 4),
]

FLAT_PROPS = {
    "FIGHT_PROP_BASE_HP",
    "FIGHT_PROP_HP",
    "FIGHT_PROP_BASE_ATTACK",
    "FIGHT_PROP_ATTACK",
    "FIGHT_PROP_BASE_DEFENSE",
    "FIGHT_PROP_DEFENSE",
    "FIGHT_PROP_ELEMENT_MASTERY",
}

TAG_RE = re.compile(r"</?(?:color|i|b|size)(?:=[^>]*)?>", re.IGNORECASE)
LINK_RE = re.compile(r"\{LINK#[^}]*\}|\{/LINK\}")
LAYOUT_RE = re.compile(r"\{LAYOUT_([^#}]+)#([^}]*)\}")
PARAM_RE = re.compile(r"\{param(\d+):([^}]+)\}")
SPRITE_RE = re.compile(r"\{SPRITE_PRESET#[^}]*\}")
REALNAME_RE = re.compile(r"\{REALNAME\[ID\(\d+\)(?:\|HOSTONLY\([^)]*\))?\]\}")
SLUG_RE = re.compile(r"[^a-z0-9]+")


def fetch_bytes(url: str, retries: int = 3, timeout: int = 25) -> bytes:
    last_err: Exception | None = None
    for attempt in range(retries):
        try:
            req = Request(url, headers={"User-Agent": USER_AGENT})
            with urlopen(req, timeout=timeout) as resp:
                return resp.read()
        except HTTPError as err:
            last_err = err
            if err.code == 404:
                raise
            if err.code == 429 or err.code >= 500:
                time.sleep(0.8 * (attempt + 1))
                continue
            raise
        except (URLError, TimeoutError, OSError) as err:
            last_err = err
            time.sleep(0.6 * (attempt + 1))
    assert last_err is not None
    raise last_err


def fetch_json_cached(url: str, cache_path: Path, offline: bool = False) -> Any:
    if cache_path.exists() and cache_path.stat().st_size > 2:
        try:
            return json.loads(cache_path.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            if offline:
                raise
    if offline:
        raise FileNotFoundError(f"Offline mode and missing cache: {cache_path}")
    data = fetch_bytes(url)
    parsed = json.loads(data.decode("utf-8"))
    cache_path.parent.mkdir(parents=True, exist_ok=True)
    cache_path.write_bytes(data)
    return parsed


def clean_text(text: str | None, dict_params: list[dict[str, Any]] | None = None) -> str:
    if not text:
        return ""
    s = text.replace("\\n", "\n").replace("\r\n", "\n").replace("\r", "\n")
    s = s.replace("{NON_BREAK_SPACE}", " ").replace("{NICKNAME}", "旅行者").replace("{TIMEZONE}", "")
    s = s.replace("{M#他}{F#她}", "他/她").replace("{M#她}{F#他}", "她/他")
    s = REALNAME_RE.sub("", s)
    s = SPRITE_RE.sub("", s)

    if dict_params:
        param_map = {}
        for item in dict_params:
            full_key = item.get("skillFull")
            sp = item.get("skillParam") or {}
            if full_key and "paramValue" in sp:
                val = sp["paramValue"] * (sp.get("paramMultiplier") or 1)
                param_map[full_key] = (val, sp.get("format"))

        def _dict_param_repl(match: re.Match[str]) -> str:
            token = match.group(1)
            base, fmt_suffix = (token.split(":", 1) + [None])[:2]
            entry = param_map.get(token) or param_map.get(base)
            if not entry:
                return match.group(0)
            val, fmt = entry
            effective_fmt = fmt_suffix or fmt
            if effective_fmt:
                return format_param(val, effective_fmt)
            if float(val).is_integer():
                return str(int(val))
            return f"{round(val, 4):g}"

        s = re.sub(r"\{PARAM#([^}]+)\}", _dict_param_repl, s)

    # Prefer PC layout when multiple platform layouts are present.
    def _layout_repl(match: re.Match[str]) -> str:
        platform, value = match.group(1), match.group(2)
        return value if platform == "PC" else ""

    s = LAYOUT_RE.sub(_layout_repl, s)
    s = LINK_RE.sub("", s)
    s = TAG_RE.sub("", s)
    s = re.sub(r"\{[^}]*\}", "", s) if "{#" in s else s
    s = s.lstrip("#")
    s = re.sub(r"\n{3,}", "\n\n", s)
    return s.strip()


def format_param(value: float, fmt: str) -> str:
    if fmt == "P":
        return f"{round(value * 100)}%"
    if fmt == "F1P":
        return f"{value * 100:.1f}%"
    if fmt == "F2P":
        return f"{value * 100:.2f}%"
    if fmt == "F1":
        return f"{value:.1f}"
    if fmt == "F2":
        return f"{value:.2f}"
    if fmt == "I":
        return str(int(round(value)))
    if fmt == "F":
        return f"{value:g}"
    return f"{value:g}"


def format_talent_line(template: str, params: list[float]) -> tuple[str, str]:
    if "|" not in template:
        return template.strip(), ""
    label, expr = template.split("|", 1)

    def _repl(match: re.Match[str]) -> str:
        idx = int(match.group(1)) - 1
        fmt = match.group(2)
        if 0 <= idx < len(params):
            return format_param(params[idx], fmt)
        return match.group(0)

    return label.strip(), PARAM_RE.sub(_repl, expr).strip()


def slugify(value: str) -> str:
    return SLUG_RE.sub("", value.lower())


def icon_ref(category: str, icon_name: str | None) -> dict[str, str] | None:
    if not icon_name:
        return None
    return {
        "name": icon_name,
        "path": f"icons/{category}/{icon_name}.png",
        "url": f"{YATTA_UI}/{icon_name}.png",
    }


def resolve_costs(cost_items: dict[str, int] | None, materials: dict[str, Any]) -> list[dict[str, Any]]:
    if not cost_items:
        return []
    out = []
    for item_id, count in cost_items.items():
        mat = materials.get(str(item_id), {})
        out.append({
            "id": int(item_id) if str(item_id).isdigit() else item_id,
            "name": mat.get("name", str(item_id)),
            "count": count,
            "rank": mat.get("rank"),
            "icon": mat.get("icon"),
        })
    return out


def calc_entity_props(entity: dict[str, Any], curves: dict[str, Any], level: int, promote_idx: int) -> dict[str, float]:
    curve_infos = curves[str(level)]["curveInfos"]
    props: dict[str, float] = {}
    for prop in entity["upgrade"]["prop"]:
        prop_type = prop["propType"]
        init_value = prop["initValue"]
        curve_type = prop["type"]
        props[prop_type] = init_value * curve_infos[curve_type]
    promotes = entity["upgrade"]["promote"]
    if promote_idx < len(promotes):
        for k, v in (promotes[promote_idx].get("addProps") or {}).items():
            props[k] = props.get(k, 0.0) + v
    return props


def format_prop_value(prop_type: str, value: float) -> float:
    if prop_type in FLAT_PROPS:
        return round(value, 2)
    return round(value * 100, 2)


def build_ascensions(promotes: list[dict[str, Any]], materials: dict[str, Any], stat_names: dict[str, str]) -> list[dict[str, Any]]:
    out = []
    for p in promotes:
        add_props = []
        for k, v in (p.get("addProps") or {}).items():
            add_props.append({
                "key": k,
                "name": stat_names.get(k, k),
                "value": round(v, 6),
                "displayValue": format_prop_value(k, v),
                "isPercent": k not in FLAT_PROPS,
            })
        out.append({
            "level": p.get("promoteLevel", 0),
            "unlockMaxLevel": p.get("unlockMaxLevel"),
            "requiredPlayerLevel": p.get("requiredPlayerLevel"),
            "coinCost": p.get("coinCost") or 0,
            "addProps": add_props,
            "costItems": resolve_costs(p.get("costItems"), materials),
        })
    return out


def fetch_all_raw(offline: bool) -> dict[str, Any]:
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    # The unversioned endpoint can still return a pre-7.3 roster. Keep its
    # cache usable offline without letting it suppress an online update.
    index_path = RAW_DIR / f"avatar_index_{AVATAR_VERSION}.json"
    if offline and not index_path.exists():
        index_path = RAW_DIR / "avatar_index.json"
    avatar_index = fetch_json_cached(f"{YATTA_API}/chs/avatar?v={AVATAR_VERSION}", index_path, offline)["data"]["items"]
    weapon_index = fetch_json_cached(f"{YATTA_API}/chs/weapon", RAW_DIR / "weapon_index.json", offline)["data"]["items"]
    relic_index = fetch_json_cached(f"{YATTA_API}/chs/reliquary", RAW_DIR / "reliquary_index.json", offline)["data"]["items"]
    materials = fetch_json_cached(f"{YATTA_API}/chs/material", RAW_DIR / "material.json", offline)["data"]["items"]
    avatar_curve = fetch_json_cached(f"{YATTA_API}/static/avatarCurve", RAW_DIR / "avatarCurve.json", offline)["data"]
    weapon_curve = fetch_json_cached(f"{YATTA_API}/static/weaponCurve", RAW_DIR / "weaponCurve.json", offline)["data"]
    stat_names = fetch_json_cached(f"{YATTA_API}/chs/manualWeapon", RAW_DIR / "manualWeapon.json", offline)["data"]

    tasks: list[tuple[str, str, Path]] = []
    for aid in avatar_index:
        tasks.append(("avatar", f"{YATTA_API}/chs/avatar/{aid}?v={AVATAR_VERSION}", RAW_DIR / "avatar" / f"{aid}.json"))
    for wid in weapon_index:
        tasks.append(("weapon", f"{YATTA_API}/chs/weapon/{wid}", RAW_DIR / "weapon" / f"{wid}.json"))
    for rid in relic_index:
        tasks.append(("reliquary", f"{YATTA_API}/chs/reliquary/{rid}", RAW_DIR / "reliquary" / f"{rid}.json"))

    details: dict[str, dict[str, Any]] = {"avatar": {}, "weapon": {}, "reliquary": {}}
    errors: list[str] = []

    if offline:
        for kind, url, path in tasks:
            try:
                details[kind][path.stem] = fetch_json_cached(url, path, offline=True)["data"]
            except Exception as exc:
                errors.append(f"{kind}/{path.stem}: {exc}")
    else:
        print(f"Fetching {len(tasks)} detail JSONs (cached files skipped)...")
        with ThreadPoolExecutor(max_workers=10) as pool:
            futs = {
                pool.submit(fetch_json_cached, url, path, False): (kind, path.stem)
                for kind, url, path in tasks
            }
            done = 0
            for fut in as_completed(futs):
                kind, key = futs[fut]
                done += 1
                try:
                    details[kind][key] = fut.result()["data"]
                except Exception as exc:
                    errors.append(f"{kind}/{key}: {exc}")
                if done % 100 == 0 or done == len(tasks):
                    print(f"  JSON progress: {done}/{len(tasks)} (errors: {len(errors)})")

    if errors:
        print("Errors fetching detail JSONs:", file=sys.stderr)
        for e in errors[:20]:
            print(" ", e, file=sys.stderr)
        raise RuntimeError(f"Failed to fetch {len(errors)} detail JSON(s)")

    return {
        "avatar_index": avatar_index,
        "weapon_index": weapon_index,
        "relic_index": relic_index,
        "materials": materials,
        "avatar_curve": avatar_curve,
        "weapon_curve": weapon_curve,
        "stat_names": stat_names,
        "details": details,
    }


def classify_skill(talent_item: dict[str, Any], combat_idx: int, has_sprint: bool) -> str:
    ttype = talent_item.get("type")
    icon = talent_item.get("icon") or ""
    if ttype == 1:
        return "burst"
    if ttype == 2:
        return "passive"
    if combat_idx == 0 or icon.startswith("Skill_A_"):
        return "normal"
    if combat_idx == 1:
        return "skill"
    if has_sprint and combat_idx == 2:
        return "sprint"
    return "special"


def build_character(
    aid: str,
    raw: dict[str, Any],
    catalog_by_char: dict[tuple[str, str | None], dict[str, Any]],
    materials: dict[str, Any],
    avatar_curve: dict[str, Any],
    stat_names: dict[str, str],
) -> tuple[dict[str, Any], dict[str, Any]]:
    el_raw = raw.get("element")
    el_key, el_zh = ELEMENT_MAP.get(el_raw, (None, None))
    wt_raw = raw.get("weaponType")
    wt_key, wt_zh = WEAPON_TYPE_MAP.get(wt_raw, (wt_raw, wt_raw))
    icon_name = raw.get("icon")

    cat_match = catalog_by_char.get((icon_name, el_key)) or catalog_by_char.get((icon_name, None))
    if cat_match:
        slug = cat_match["id"]
        catalog_id = cat_match["id"]
        in_catalog = True
    else:
        slug = slugify(raw.get("route") or str(aid))
        catalog_id = None
        in_catalog = False

    # Distinguish Traveler display names while preserving original game name.
    display_name = cat_match["name"] if cat_match else raw["name"]
    if aid.startswith("10000005-") and not cat_match:
        display_name = f"空 ({el_zh}元素)"
    elif aid.startswith("10000007-") and not cat_match:
        display_name = f"荧 ({el_zh}元素)"

    fetter = raw.get("fetter") or {}
    special_key = raw.get("specialProp")
    if special_key == "NONE":
        special_key = None

    stats_by_level = {}
    for label, lvl, promo_idx in CHAR_LEVEL_POINTS:
        if str(lvl) not in avatar_curve:
            continue
        props = calc_entity_props(raw, avatar_curve, lvl, promo_idx)
        entry: dict[str, Any] = {
            "level": lvl,
            "ascension": promo_idx,
            "hp": round(props.get("FIGHT_PROP_BASE_HP", 0.0), 2),
            "atk": round(props.get("FIGHT_PROP_BASE_ATTACK", 0.0), 2),
            "def": round(props.get("FIGHT_PROP_BASE_DEFENSE", 0.0), 2),
        }
        if special_key and special_key in props:
            entry["ascensionStat"] = {
                "key": special_key,
                "name": stat_names.get(special_key, special_key),
                "value": round(props[special_key], 6),
                "displayValue": format_prop_value(special_key, props[special_key]),
                "isPercent": special_key not in FLAT_PROPS,
            }
        stats_by_level[label] = entry

    talent_items = sorted(
        (raw.get("talent") or {}).items(),
        key=lambda kv: int(kv[0]) if str(kv[0]).isdigit() else 999,
    )
    combat_raw = [(k, v) for k, v in talent_items if v.get("type") in (0, 1)]
    passive_raw = [(k, v) for k, v in talent_items if v.get("type") == 2]
    has_sprint = any(
        v.get("type") == 0 and idx >= 2 and ("冲刺" in (v.get("description") or "") or "替代冲刺" in (v.get("description") or "") or "霰步" in (v.get("name") or "") or "莫娜" in (v.get("name") or "") or "虚实流动" in (v.get("name") or ""))
        for idx, (_, v) in enumerate(combat_raw)
    )

    skills = []
    for idx, (slot, item) in enumerate(combat_raw):
        kind = classify_skill(item, idx, has_sprint)
        levels = []
        promote_map = item.get("promote") or {}
        for lv_key, lv_data in sorted(promote_map.items(), key=lambda kv: int(kv[0]) if str(kv[0]).isdigit() else 999):
            params = lv_data.get("params") or []
            attrs = []
            for tpl in lv_data.get("description") or []:
                if not tpl:
                    continue
                lbl, val = format_talent_line(tpl, params)
                attrs.append({"label": lbl, "value": val, "template": tpl})
            levels.append({
                "level": lv_data.get("level", int(lv_key) if str(lv_key).isdigit() else lv_key),
                "coinCost": lv_data.get("coinCost") or 0,
                "costItems": resolve_costs(lv_data.get("costItems"), materials),
                "attributes": attrs,
                "params": params,
            })
        skills.append({
            "slot": int(slot) if str(slot).isdigit() else slot,
            "skillId": item.get("skillId"),
            "kind": kind,
            "name": item.get("name"),
            "description": clean_text(item.get("description")),
            "descriptionRaw": item.get("description") or "",
            "descriptionBuff": clean_text(item.get("descriptionBuff")) or None,
            "icon": icon_ref("skills", item.get("icon")),
            "levels": levels,
        })

    passives = []
    for slot, item in passive_raw:
        passives.append({
            "slot": int(slot) if str(slot).isdigit() else slot,
            "skillId": item.get("skillId"),
            "name": item.get("name"),
            "description": clean_text(item.get("description")),
            "descriptionRaw": item.get("description") or "",
            "descriptionBuff": clean_text(item.get("descriptionBuff")) or None,
            "icon": icon_ref("talents", item.get("icon")),
        })

    constellations = []
    cons_items = sorted(
        (raw.get("constellation") or {}).items(),
        key=lambda kv: int(kv[0]) if str(kv[0]).isdigit() else 999,
    )
    for idx, (slot, item) in enumerate(cons_items):
        constellations.append({
            "level": idx + 1,
            "slot": int(slot) if str(slot).isdigit() else slot,
            "talentId": item.get("talentId"),
            "name": item.get("name"),
            "description": clean_text(item.get("description")),
            "descriptionRaw": item.get("description") or "",
            "descriptionBuff": clean_text(item.get("descriptionBuff")) or None,
            "icon": icon_ref("constellations", item.get("icon")),
        })

    dictionary = {}
    raw_dict = raw.get("dictionary") or {}
    effects = raw_dict.get("effectsInfo") or {}
    for eff_key, eff in effects.items():
        dictionary[eff_key] = {
            "id": eff.get("id"),
            "name": eff.get("name"),
            "description": clean_text(eff.get("description"), eff.get("params")),
            "descriptionRaw": eff.get("description") or "",
        }

    region_code = raw.get("region")
    full = {
        "id": slug,
        "yattaId": aid,
        "catalogId": catalog_id,
        "inCatalog": in_catalog,
        "name": display_name,
        "originalName": raw["name"],
        "route": raw.get("route"),
        "title": fetter.get("title") or "",
        "detail": clean_text(fetter.get("detail")),
        "rarity": raw.get("rank"),
        "element": el_key,
        "elementName": el_zh,
        "weaponType": wt_key,
        "weaponTypeName": wt_zh,
        "region": region_code,
        "regionName": REGION_MAP.get(region_code, region_code),
        "native": fetter.get("native") or "",
        "constellationName": fetter.get("constellation") or "",
        "bodyType": raw.get("bodyType"),
        "birthday": raw.get("birthday"),
        "release": raw.get("release"),
        "cv": fetter.get("cv") or {},
        "icon": icon_ref("characters", icon_name),
        "specialProp": {
            "key": special_key,
            "name": stat_names.get(special_key, special_key),
        } if special_key else None,
        "baseStats": {
            "props": raw["upgrade"]["prop"],
            "ascensions": build_ascensions(raw["upgrade"]["promote"], materials, stat_names),
        },
        "statsByLevel": stats_by_level,
        "skills": skills,
        "passives": passives,
        "constellations": constellations,
        "dictionary": dictionary,
    }

    summary = {
        "id": slug,
        "yattaId": aid,
        "catalogId": catalog_id,
        "inCatalog": in_catalog,
        "name": display_name,
        "title": full["title"],
        "rarity": full["rarity"],
        "element": el_key,
        "elementName": el_zh,
        "weaponType": wt_key,
        "weaponTypeName": wt_zh,
        "region": region_code,
        "regionName": full["regionName"],
        "specialProp": full["specialProp"],
        "birthday": full["birthday"],
        "release": full["release"],
        "icon": full["icon"],
        "file": f"characters/{slug}.json",
        "stats90": stats_by_level.get("90"),
        "skills": [{"kind": s["kind"], "name": s["name"], "icon": s["icon"]} for s in skills],
        "passives": [{"name": p["name"], "icon": p["icon"]} for p in passives],
        "constellations": [{"level": c["level"], "name": c["name"], "icon": c["icon"]} for c in constellations],
    }
    return full, summary


def build_weapon(
    wid: str,
    raw: dict[str, Any],
    catalog_by_name: dict[str, dict[str, Any]],
    materials: dict[str, Any],
    weapon_curve: dict[str, Any],
    stat_names: dict[str, str],
) -> dict[str, Any]:
    wt_raw = raw.get("type")
    wt_key, wt_zh = WEAPON_TYPE_MAP.get(wt_raw, (wt_raw, wt_raw))
    cat_match = catalog_by_name.get(raw["name"])
    slug = cat_match["id"] if cat_match else slugify(raw.get("route") or str(wid))
    special_key = raw.get("specialProp")
    if special_key == "NONE":
        special_key = None

    rank = raw.get("rank", 1)
    level_points = WEAPON_LEVEL_POINTS_LOW if rank <= 2 else WEAPON_LEVEL_POINTS_HIGH
    stats_by_level = {}
    for label, lvl, promo_idx in level_points:
        if str(lvl) not in weapon_curve:
            continue
        props = calc_entity_props(raw, weapon_curve, lvl, promo_idx)
        entry: dict[str, Any] = {
            "level": lvl,
            "ascension": promo_idx,
            "atk": round(props.get("FIGHT_PROP_BASE_ATTACK", 0.0), 2),
        }
        if special_key and special_key in props:
            entry["substat"] = {
                "key": special_key,
                "name": stat_names.get(special_key, special_key),
                "value": round(props[special_key], 6),
                "displayValue": format_prop_value(special_key, props[special_key]),
                "isPercent": special_key not in FLAT_PROPS,
            }
        stats_by_level[label] = entry

    refinement = None
    affix_map = raw.get("affix") or {}
    if affix_map:
        first_affix = next(iter(affix_map.values()))
        levels = []
        for rk, desc in sorted((first_affix.get("upgrade") or {}).items(), key=lambda kv: int(kv[0])):
            levels.append({
                "rank": int(rk) + 1,
                "description": clean_text(desc),
                "descriptionRaw": desc,
            })
        refinement = {
            "name": first_affix.get("name") or "",
            "levels": levels,
        }

    return {
        "id": slug,
        "yattaId": int(wid) if str(wid).isdigit() else wid,
        "catalogId": cat_match["id"] if cat_match else None,
        "inCatalog": bool(cat_match),
        "name": raw["name"],
        "route": raw.get("route"),
        "description": clean_text(raw.get("description")),
        "rarity": rank,
        "weaponType": wt_key,
        "weaponTypeName": wt_zh,
        "icon": icon_ref("weapons", raw.get("icon")),
        "specialProp": {
            "key": special_key,
            "name": stat_names.get(special_key, special_key),
        } if special_key else None,
        "refinement": refinement,
        "baseStats": {
            "props": raw["upgrade"]["prop"],
            "ascensions": build_ascensions(raw["upgrade"]["promote"], materials, stat_names),
        },
        "statsByLevel": stats_by_level,
    }


def build_artifact(
    rid: str,
    raw: dict[str, Any],
    catalog_by_name: dict[str, dict[str, Any]],
) -> dict[str, Any]:
    cat_match = catalog_by_name.get(raw["name"])
    slug = cat_match["id"] if cat_match else slugify(raw.get("route") or str(rid))

    affix_items = sorted((raw.get("affixList") or {}).items(), key=lambda kv: int(kv[0]))
    if len(affix_items) == 1:
        bonuses = [{"count": 1, "description": clean_text(affix_items[0][1])}]
    else:
        bonuses = [
            {"count": 2 if idx == 0 else 4, "description": clean_text(desc)}
            for idx, (_, desc) in enumerate(affix_items)
        ]

    pieces = []
    suit = raw.get("suit") or {}
    for slot_key in ["EQUIP_BRACER", "EQUIP_NECKLACE", "EQUIP_SHOES", "EQUIP_RING", "EQUIP_DRESS"]:
        piece = suit.get(slot_key)
        if not piece:
            continue
        sk, szh = RELIC_SLOT_MAP[slot_key]
        pieces.append({
            "slot": sk,
            "slotName": szh,
            "id": piece.get("id"),
            "name": piece.get("name"),
            "description": clean_text(piece.get("description")),
            "maxLevel": piece.get("maxLevel"),
            "icon": {
                "name": piece.get("icon"),
                "url": f"{YATTA_UI}/{piece.get('icon')}.png",
            } if piece.get("icon") else None,
        })

    return {
        "id": slug,
        "yattaId": int(rid) if str(rid).isdigit() else rid,
        "catalogId": cat_match["id"] if cat_match else None,
        "inCatalog": bool(cat_match),
        "name": raw["name"],
        "route": raw.get("route"),
        "rarities": raw.get("levelList") or [],
        "icon": icon_ref("artifacts", raw.get("icon")),
        "bonuses": bonuses,
        "pieces": pieces,
    }


def collect_icons(
    characters: list[dict[str, Any]],
    weapons: list[dict[str, Any]],
    artifacts: list[dict[str, Any]],
) -> list[tuple[str, str]]:
    seen: set[tuple[str, str]] = set()
    for c in characters:
        if c.get("icon"):
            seen.add(("characters", c["icon"]["name"]))
        for s in c.get("skills") or []:
            if s.get("icon"):
                seen.add(("skills", s["icon"]["name"]))
        for p in c.get("passives") or []:
            if p.get("icon"):
                seen.add(("talents", p["icon"]["name"]))
        for con in c.get("constellations") or []:
            if con.get("icon"):
                seen.add(("constellations", con["icon"]["name"]))
    for w in weapons:
        if w.get("icon"):
            seen.add(("weapons", w["icon"]["name"]))
    for a in artifacts:
        if a.get("icon"):
            seen.add(("artifacts", a["icon"]["name"]))
    return sorted(seen)


def is_valid_png(path: Path) -> bool:
    if not path.exists() or path.stat().st_size < 16:
        return False
    with path.open("rb") as f:
        return f.read(8) == b"\x89PNG\r\n\x1a\n"


def download_one_icon(category: str, icon_name: str, offline: bool = False) -> tuple[str, str, str]:
    dest = ICON_DIR / category / f"{icon_name}.png"
    if is_valid_png(dest):
        return category, icon_name, "cached"
    if offline:
        return category, icon_name, "missing"
    dest.parent.mkdir(parents=True, exist_ok=True)
    for base in (YATTA_UI, ENKA_UI):
        try:
            data = fetch_bytes(f"{base}/{icon_name}.png", retries=2, timeout=20)
            if data[:8] != b"\x89PNG\r\n\x1a\n":
                continue
            tmp = dest.with_suffix(".png.tmp")
            tmp.write_bytes(data)
            tmp.replace(dest)
            return category, icon_name, "downloaded"
        except Exception:
            continue
    return category, icon_name, "missing"


def download_icons(icon_list: list[tuple[str, str]], offline: bool = False) -> dict[str, Any]:
    print(f"{'Checking' if offline else 'Downloading'} {len(icon_list)} unique category icons...")
    stats: dict[str, dict[str, int]] = {}
    missing: list[dict[str, str]] = []
    with ThreadPoolExecutor(max_workers=12) as pool:
        futs = [pool.submit(download_one_icon, cat, name, offline) for cat, name in icon_list]
        done = 0
        for fut in as_completed(futs):
            cat, name, status = fut.result()
            done += 1
            bucket = stats.setdefault(cat, {"total": 0, "downloaded": 0, "cached": 0, "missing": 0})
            bucket["total"] += 1
            bucket[status] += 1
            if status == "missing":
                missing.append({"category": cat, "name": name})
            if done % 200 == 0 or done == len(icon_list):
                print(f"  Icon progress: {done}/{len(icon_list)} (missing: {len(missing)})")
    return {"byCategory": stats, "total": len(icon_list), "missing": missing}


def write_json(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser(description="Fetch and structure Genshin Impact game data.")
    parser.add_argument("--offline", action="store_true", help="Use local data and only check cached icons.")
    parser.add_argument("--skip-icons", action="store_true", help="Skip downloading icon PNG files.")
    parser.add_argument("--icons-only", action="store_true", help="Only download icons referenced by existing data/.")
    args = parser.parse_args()

    if args.icons_only:
        chars = [
            json.loads(p.read_text(encoding="utf-8"))
            for p in sorted((DATA_DIR / "characters").glob("*.json"))
        ]
        weapons = json.loads((DATA_DIR / "weapons.json").read_text(encoding="utf-8"))
        artifacts = json.loads((DATA_DIR / "artifacts.json").read_text(encoding="utf-8"))
        icon_report = download_icons(collect_icons(chars, weapons, artifacts), args.offline)
        manifest_path = DATA_DIR / "manifest.json"
        if manifest_path.exists():
            manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
            manifest["icons"] = icon_report
            write_json(manifest_path, manifest)
        print("Done (icons-only).", json.dumps(icon_report, ensure_ascii=False))
        return

    catalog = json.loads(CATALOG_PATH.read_text(encoding="utf-8"))
    catalog_by_char: dict[tuple[str, str | None], dict[str, Any]] = {}
    for c in catalog["characters"]:
        if c["icon"] in ("UI_AvatarIcon_PlayerBoy", "UI_AvatarIcon_PlayerGirl"):
            catalog_by_char[(c["icon"], c["element"])] = c
        else:
            catalog_by_char[(c["icon"], c["element"])] = c
            catalog_by_char[(c["icon"], None)] = c
    catalog_by_weapon = {w["name"]: w for w in catalog["weapons"]}
    catalog_by_set = {s["name"]: s for s in catalog["sets"]}

    raw_bundle = fetch_all_raw(offline=args.offline)
    materials = raw_bundle["materials"]
    avatar_curve = raw_bundle["avatar_curve"]
    weapon_curve = raw_bundle["weapon_curve"]
    stat_names = raw_bundle["stat_names"]

    # Build characters
    char_full_list: list[dict[str, Any]] = []
    char_summaries: list[dict[str, Any]] = []
    used_char_ids: set[str] = set()
    for aid, raw in sorted(raw_bundle["details"]["avatar"].items()):
        full, summary = build_character(aid, raw, catalog_by_char, materials, avatar_curve, stat_names)
        if full["id"] in used_char_ids:
            raise RuntimeError(f"Duplicate character id: {full['id']} ({aid})")
        used_char_ids.add(full["id"])
        char_full_list.append(full)
        char_summaries.append(summary)

    # Older caches predate Anastasya and Danica. Keep matching bundled
    # records only when the local raw index lacks those avatars.
    summary_path = DATA_DIR / "characters.json"
    if args.offline and summary_path.exists():
        required = {c["id"] for c in catalog["characters"]} - used_char_ids
        for summary in json.loads(summary_path.read_text(encoding="utf-8")):
            cid = summary["id"]
            if cid not in required or summary["yattaId"] in raw_bundle["avatar_index"]:
                continue
            full = json.loads((DATA_DIR / "characters" / f"{cid}.json").read_text(encoding="utf-8"))
            if full["catalogId"] == summary["catalogId"] == cid and full["yattaId"] == summary["yattaId"]:
                print(f"Offline index has no {cid}, keeping its bundled data.", file=sys.stderr)
                char_full_list.append(full)
                char_summaries.append(summary)
                required.remove(cid)

    char_summaries.sort(key=lambda x: x["id"])

    # Build weapons (separate cosmetic weapon skins)
    weapons: list[dict[str, Any]] = []
    weapon_skins: list[dict[str, Any]] = []
    used_weapon_ids: set[str] = set()
    for wid, raw in sorted(raw_bundle["details"]["weapon"].items(), key=lambda kv: int(kv[0])):
        if raw.get("isWeaponSkin"):
            wt_key, wt_zh = WEAPON_TYPE_MAP.get(raw.get("type"), (raw.get("type"), raw.get("type")))
            weapon_skins.append({
                "id": slugify(raw.get("route") or str(wid)),
                "yattaId": int(wid) if str(wid).isdigit() else wid,
                "name": raw["name"],
                "route": raw.get("route"),
                "description": clean_text(raw.get("description")),
                "rarity": raw.get("rank"),
                "weaponType": wt_key,
                "weaponTypeName": wt_zh,
                "icon": {
                    "name": raw.get("icon"),
                    "url": f"{YATTA_UI}/{raw.get('icon')}.png",
                } if raw.get("icon") else None,
            })
            continue
        w = build_weapon(wid, raw, catalog_by_weapon, materials, weapon_curve, stat_names)
        if w["id"] in used_weapon_ids:
            raise RuntimeError(f"Duplicate weapon id: {w['id']} ({wid})")
        used_weapon_ids.add(w["id"])
        weapons.append(w)
    weapons.sort(key=lambda x: (-x["rarity"], x["weaponType"], x["id"]))
    weapon_skins.sort(key=lambda x: (-(x["rarity"] or 0), x["weaponType"] or "", x["yattaId"]))

    # Build artifact sets
    artifacts: list[dict[str, Any]] = []
    used_set_ids: set[str] = set()
    for rid, raw in sorted(raw_bundle["details"]["reliquary"].items(), key=lambda kv: int(kv[0])):
        a = build_artifact(rid, raw, catalog_by_set)
        if a["id"] in used_set_ids:
            raise RuntimeError(f"Duplicate artifact id: {a['id']} ({rid})")
        used_set_ids.add(a["id"])
        artifacts.append(a)
    artifacts.sort(key=lambda x: (-(max(x["rarities"]) if x["rarities"] else 0), x["id"]))

    # Detect stale responses or broken mappings before replacing any files.
    for key, records in (("characters", char_summaries), ("weapons", weapons), ("sets", artifacts)):
        missing = {c["id"] for c in catalog[key]} - {r["catalogId"] for r in records if r["inCatalog"]}
        if missing:
            raise RuntimeError(f"Missing {key} from the simulator catalog: {sorted(missing)}")

    for full in char_full_list:
        write_json(DATA_DIR / "characters" / f"{full['id']}.json", full)
    write_json(summary_path, char_summaries)
    write_json(DATA_DIR / "weapons.json", weapons)
    write_json(DATA_DIR / "weapon-skins.json", weapon_skins)
    write_json(DATA_DIR / "artifacts.json", artifacts)

    # Save curves & stat label lookup
    write_json(DATA_DIR / "curves.json", {
        "statNames": stat_names,
        "avatarCurve": avatar_curve,
        "weaponCurve": weapon_curve,
    })

    icon_report = download_icons(collect_icons(char_full_list, weapons, artifacts), args.offline or args.skip_icons)

    manifest = {
        "source": "https://gi.yatta.moe/api/v2/chs",
        "iconSources": [YATTA_UI, ENKA_UI],
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "counts": {
            "characters": len(char_full_list),
            "charactersInCatalog": sum(1 for c in char_full_list if c["inCatalog"]),
            "skills": sum(len(c["skills"]) for c in char_full_list),
            "passives": sum(len(c["passives"]) for c in char_full_list),
            "constellations": sum(len(c["constellations"]) for c in char_full_list),
            "weapons": len(weapons),
            "weaponsInCatalog": sum(1 for w in weapons if w["inCatalog"]),
            "weaponSkins": len(weapon_skins),
            "artifacts": len(artifacts),
            "artifactsInCatalog": sum(1 for a in artifacts if a["inCatalog"]),
        },
        "icons": icon_report,
    }
    write_json(DATA_DIR / "manifest.json", manifest)
    print("Build complete:", json.dumps(manifest, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
