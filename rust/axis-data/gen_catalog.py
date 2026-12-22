#!/usr/bin/env python3
"""Update data/catalog.json from Go pkg/catalog tables for registered Rust kits.

Run from the repo root: python3 rust/axis-data/gen_catalog.py
"""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DATA_DIR = Path(__file__).resolve().parent / "data"

CHAR_KEYS = [
    "baizhu",
    "beidou",
    "chongyun",
    "ganyu",
    "hutao",
    "keqing",
    "lanyan",
    "qiqi",
    "shenhe",
    "xiao",
    "xinyan",
    "yanfei",
    "yaoyao",
    "yelan",
    "yunjin",
    "zhongli",
    "bennett",
    "raidenshogun",
    "xiangling",
    "xingqiu",
    "collei",
    "kaeya",
    "ningguang",
    "sucrose",
    "charlotte",
    "chevreuse",
    "freminet",
    "lynette",
    "lyney",
    "furina",
    "neuvillette",
    "aetherhydro",
    "luminehydro",
    "aetheranemo",
    "lumineanemo",
    "aethercryo",
    "luminecryo",
    "aetherdendro",
    "luminedendro",
    "aetherelectro",
    "lumineelectro",
    "aethergeo",
    "luminegeo",
    "aetherpyro",
    "luminepyro",
    "aloy",
    "nicole",
    "skirk",
    "tartaglia",
    "escoffier",
    "wriothesley",
    "sigewinne",
    "clorinde",
    "emilie",
    "arlecchino",
    "gaming",
    "navia",
    "xianyun",
    "chasca",
    "citlali",
    "iansan",
    "ifa",
    "kinich",
    "mavuika",
    "mualani",
    "ororon",
    "varesa",
    "xilonen",
    "aino",
    "columbina",
    "flins",
    "illuga",
    "ineffa",
    "jahoda",
    "lauma",
    "linnea",
    "zibai",
    "sandrone",
    "odette",
    "vesna",
    "mitya",
    "anastasya",
    "danica",
    "alyosha",
    "vodyanitsa",
    "valeriy",
    "baizhu",
    "beidou",
    "chongyun",
    "gaming",
    "ganyu",
    "hutao",
    "keqing",
    "lanyan",
    "qiqi",
    "shenhe",
    "xianyun",
    "xiao",
    "xinyan",
    "yanfei",
    "yaoyao",
    "yelan",
    "yunjin",
    "zhongli",
    "aratakiitto",
    "chiori",
    "gorou",
    "kaedeharakazuha",
    "kamisatoayaka",
    "kamisatoayato",
    "kirara",
    "kujousara",
    "kukishinobu",
    "sangonomiyakokomi",
    "sayu",
    "shikanoinheizou",
    "thoma",
    "yoimiya",
    "yaemiko",
    "yumemizukimizuki",
    "alhaitham",
    "candace",
    "cyno",
    "dehya",
    "dori",
    "faruzan",
    "kaveh",
    "layla",
    "nahida",
    "nilou",
    "sethos",
    "tighnari",
    "wanderer",
    "albedo",
    "amber",
    "barbara",
    "dahlia",
    "diluc",
    "diona",
    "durin",
    "eula",
    "fischl",
    "jean",
    "klee",
    "lisa",
    "lohen",
    "mika",
    "mona",
    "noelle",
    "prune",
    "razor",
    "rosaria",
    "varka",
    "venti",
]

WEAPON_KEYS = [
    "absolution", "akuoumaru", "alleyhunter", "amenomakageuchi", "amosbow", "angelosheptades",
    "apprenticesnotes", "aquasimulacra", "aquilafavonia", "ashgravendrinkinghorn",
    "astralvulturescrimsonplumage", "ateaspoonoftranscendence", "athameartis",
    "athousandblazingsuns", "athousandfloatingdreams", "azurelight", "balladoftheboundlessblue",
    "balladofthefjords", "beaconofthereedsea", "beginnersprotector", "beyondthechrysalis",
    "blackcliffagate", "blackclifflongsword", "blackcliffpole", "blackcliffslasher",
    "blackcliffwarbow", "blackmarrowlantern", "blacktassel", "bladeofatonement",
    "bloodsoakedruins", "bloodtaintedgreatsword", "breezebornerefrain", "calamityofeshu",
    "calamityqueller", "cashflowsupervision", "chainbreaker", "cinnabarspindle", "clashofkings",
    "cloudforged", "compoundbow", "coolsteel", "covenantoffrostandsnow", "cranesechoingcall",
    "crescentpike", "crimsonmoonssemblance", "darkironsword", "dawningfrost", "deathmatch",
    "debateclub", "dialoguesofthedesertsages", "disasterandremorse", "dodocotales", "dragonsbane",
    "dragonspinespear", "dullblade", "earthshaker", "echoesoftheheart", "elegyfortheend",
    "emberwell", "emeraldorb", "endoftheline", "engulfinglightning", "etherlightspindlelute",
    "everlastingmoonglow", "exaiphanesblade", "eyeofperception", "fadingtwilight",
    "fangofthemountainking", "favoniuscodex", "favoniusgreatsword", "favoniuslance",
    "favoniussword", "favoniuswarbow", "ferrousshadow", "festeringdesire", "filletblade",
    "finaleofthedeep", "flameforgedinsight", "fleuvecendreferryman", "flowerwreathedfeathers",
    "flowingpurity", "fluteofezpitzal", "footprintoftherainbow", "forestregalia",
    "forgedbythegoldenmelody", "fracturedhalo", "freedomsworn", "frostbearer", "frostbreath",
    "fruitfulhook", "fruitoffulfillment", "gestofthemightywolf", "goldenfrostboundoath",
    "hakushinring", "halberd", "hamayumi", "harangeppakufutsu", "harbingerofdawn",
    "hereticsmoltenblade", "huntersbow", "hunterspath", "hymnofthemaelstrom", "ibispiercer",
    "ironpoint", "ironsting", "jadefallssplendor", "jadevista", "kagotsurubeisshin",
    "kagurasverity", "katsuragikirinagamasa", "keyofkhajnisut", "kingssquire", "kitaincrossspear",
    "lightbearingmoonshard", "lightoffoliarincision", "lionsroar", "lithicblade", "lithicspear",
    "lostprayertothesacredwinds", "lumidouceelegy", "luxurioussealord", "magicguide",
    "mailedflower", "makhairaaquamarine", "mappamare", "masterkey", "memoryofdust", "messenger",
    "missivewindspear", "mistsplitterreforged", "mitternachtswaltz", "moonpiercer",
    "moonweaversdawn", "mountainbracingbolt", "mouunsmoon", "newbough", "nightweaverslookingglass",
    "nocturnescurtaincall", "oathsworneye", "oldmercspal", "otherworldlystory", "peakpatrolsong",
    "pocketgrimoire", "polarstar", "portablepowersaw", "predator", "primordialjadecutter",
    "primordialjadewingedspear", "prospectorsdrill", "prospectorsshovel", "prototypeamber",
    "prototypearchaic", "prototypecrescent", "prototyperancour", "prototypestarglitter",
    "rainbowserpentsrainbow", "rainslasher", "rangegauge", "ravenbow", "recurvebow",
    "redhornstonethresher", "reliquaryoftruth", "rightfulreward", "ringofyaxche", "royalbow",
    "royalgreatsword", "royalgrimoire", "royallongsword", "royalspear", "rust", "sacrificersstaff",
    "sacrificialbow", "sacrificialfragments", "sacrificialgreatsword", "sacrificialjade",
    "sacrificialsword", "sapwoodblade", "scionoftheblazingsun", "seasonedhuntersbow",
    "sequenceofsolitude", "serenityscall", "serpentspine", "sharpshootersoath", "silverdawn",
    "silverlight", "silvershowerheartstrings", "silversword", "skyridergreatsword",
    "skyridersword", "skywardatlas", "skywardblade", "skywardharp", "skywardpride", "skywardspine",
    "slingshot", "snarehook", "snowtombedstarsilver", "solarpearl", "songofbrokenpines",
    "songofstillness", "songofthevigil", "splendoroftranquilwaters", "staffofhoma",
    "staffofthescarletsands", "starcallerswatch", "starsealededict", "sturdybone", "summitshaper",
    "sunnymorningsleepin", "surfsup", "swordofdescension", "swordofnarzissenkreuz",
    "symphonistofscents", "talkingstick", "tamayurateinoohanashi", "thealleyflash", "thebell",
    "theblacksword", "thecatch", "thedaybreakchronicles", "thedockhandsassistant",
    "thefirstgreatmagic", "theflute", "thestringless", "theunforged", "theviridescenthunt",
    "thewidsith", "thrillingtalesofdragonslayers", "thunderingpulse", "tidalshadow",
    "tomeoftheeternalflow", "torrentsofspring", "toukaboushigure", "travelershandysword",
    "tulaytullahsremembrance", "twinnephrite", "ultimateoverlordsmegamagicsword", "urakumisugiri",
    "verdict", "vividnotions", "vortexvanquisher", "wanderingevenstar", "wastergreatsword",
    "wavebreakersfin", "waveridingwhirl", "whiteblind", "whiteirongreatsword",
    "whitelakefrostfeather", "whitetassel", "windblumeode", "wineandsong", "wintersheavyheart",
    "wolffang", "wolfsgravestone", "xiphosmoonlight",
]


def parse_promo(block: str):
    m = re.search(r"PromoData:\s*\[\]\*model\.PromotionData\{", block)
    if not m:
        return []
    start = m.end() - 1
    depth = 0
    i = start
    while i < len(block):
        if block[i] == "{":
            depth += 1
        elif block[i] == "}":
            depth -= 1
            if depth == 0:
                break
        i += 1
    body = block[start + 1 : i]
    promos = []
    # Split top-level promo entries
    pos = 0
    while True:
        pm = re.search(r"\{", body[pos:])
        if not pm:
            break
        s = pos + pm.start()
        d = 0
        j = s
        while j < len(body):
            if body[j] == "{":
                d += 1
            elif body[j] == "}":
                d -= 1
                if d == 0:
                    break
            j += 1
        entry = body[s : j + 1]
        max_lvl = int(re.search(r"MaxLevel:\s*(\d+)", entry).group(1))
        props = [
            {"prop": pm_t, "value": float(pm_v)}
            for pm_t, pm_v in re.findall(
                r"PropType:\s*model\.FightPropType_(\w+),\s*Value:\s*([0-9eE.+\-]+)",
                entry,
            )
        ]
        promos.append({"max_level": max_lvl, "props": props})
        pos = j + 1
    return promos


def find_entry(text: str, key: str):
    m = re.search(rf'Key:\s*"{re.escape(key)}"', text)
    if not m:
        raise SystemExit(f"key not found: {key}")
    # walk back to opening brace at indent level 1 (\t\w+: {)
    start = text.rfind(": {", 0, m.start()) + 2
    depth = 0
    i = start
    while i < len(text):
        if text[i] == "{":
            depth += 1
        elif text[i] == "}":
            depth -= 1
            if depth == 0:
                break
        i += 1
    return text[start : i + 1]


def parse_curves(path: Path):
    text = path.read_text()
    out = {}
    for m in re.finditer(r"model\.GrowCurveType_(\w+):\s*\{([^}]*)\}", text, re.S):
        name = m.group(1)
        vals = [float(x.strip()) for x in m.group(2).split(",") if x.strip()]
        out[name] = vals
    return out


def parse_char(text: str, key: str):
    b = find_entry(text, key)
    rarity_raw = re.search(r"Rarity:\s*model\.QualityType_(\w+)", b).group(1)
    rarity = 5 if rarity_raw == "QUALITY_ORANGE" else 4
    em_m = re.search(r"ElementMastery:\s*([0-9eE.+\-]+)", b)
    return {
        "atk_curve": re.search(r"AtkCurve:\s*model\.GrowCurveType_(\w+)", b).group(1),
        "base_atk": float(re.search(r"BaseAtk:\s*([0-9eE.+\-]+)", b).group(1)),
        "base_def": float(re.search(r"BaseDef:\s*([0-9eE.+\-]+)", b).group(1)),
        "base_hp": float(re.search(r"BaseHp:\s*([0-9eE.+\-]+)", b).group(1)),
        "body": re.search(r"Body:\s*model\.BodyType_(\w+)", b).group(1),
        "def_curve": re.search(r"DefCruve:\s*model\.GrowCurveType_(\w+)", b).group(1),
        "element": re.search(r"Element:\s*model\.ElementType_(\w+)", b).group(1),
        "em": float(em_m.group(1)) if em_m else 0,
        "hp_curve": re.search(r"HpCurve:\s*model\.GrowCurveType_(\w+)", b).group(1),
        "key": key,
        "promo": parse_promo(b),
        "rarity": rarity,
        "region": re.search(r"Region:\s*model\.AssocType_(\w+)", b).group(1),
        "weapon_class": re.search(r"WeaponClass:\s*model\.WeaponType_(\w+)", b).group(1),
    }


def parse_weapon(text: str, key: str):
    b = find_entry(text, key)
    props = [
        {"curve": c, "prop": p, "value": float(v)}
        for p, v, c in re.findall(
            r"PropType:\s*model\.FightPropType_(\w+),\s*InitialValue:\s*([0-9eE.+\-]+),\s*Curve:\s*model\.GrowCurveType_(\w+)",
            b,
        )
    ]
    return {
        "class": re.search(r"WeaponClass:\s*model\.WeaponType_(\w+)", b).group(1),
        "key": key,
        "promo": parse_promo(b),
        "props": props,
        "rarity": int(re.search(r"Rarity:\s*(\d+)", b).group(1)),
    }


def main():
    char_text = (ROOT / "engine/pkg/catalog/character.dm.go").read_text()
    weapon_text = (ROOT / "engine/pkg/catalog/weapon.dm.go").read_text()
    all_curves = parse_curves(ROOT / "engine/pkg/catalog/curve.dm.go")

    characters = {k: parse_char(char_text, k) for k in CHAR_KEYS}
    # Torrents of Spring registers its own data, with Calamity Queller's base stats.
    weapons = {k: parse_weapon(weapon_text, k) for k in WEAPON_KEYS if k != "torrentsofspring"}
    weapons["torrentsofspring"] = weapons["calamityqueller"] | {
        "class": "WEAPON_CLAYMORE",
        "key": "torrentsofspring",
    }

    used_curves = set()
    for c in characters.values():
        used_curves.update([c["hp_curve"], c["atk_curve"], c["def_curve"]])
    for w in weapons.values():
        for p in w["props"]:
            used_curves.add(p["curve"])
    curves = {k: all_curves[k] for k in sorted(used_curves)}

    out = {"characters": characters, "curves": curves, "weapons": weapons}
    dest = DATA_DIR / "catalog.json"
    dest.write_text(json.dumps(out, separators=(",", ":")))
    print(f"wrote {dest}: {len(characters)} chars, {len(weapons)} weapons, {len(curves)} curves")


if __name__ == "__main__":
    main()
