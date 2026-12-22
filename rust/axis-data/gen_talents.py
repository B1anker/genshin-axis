#!/usr/bin/env python3
"""Extract talent multiplier tables from the Go kits used by the Rust migration.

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
    "xianyun": "engine/internal/characters/xianyun/zz_xianyun.dm.go",
    # Fontaine and the other playable characters released during the 4.x cycle.
    **{
        name: f"engine/internal/characters/{name}/zz_{name}.dm.go"
        for name in (
            "arlecchino", "charlotte", "chevreuse", "chiori", "clorinde",
            "emilie", "freminet", "furina", "gaming", "lynette", "lyney",
            "navia", "neuvillette", "sethos", "sigewinne", "wriothesley",
        )
    },
    **{
        f"traveler{ele}": f"engine/internal/characters/traveler/common/{ele}/stats.go"
        for ele in ("anemo", "cryo", "dendro", "electro", "geo", "hydro", "pyro")
    },
    **{name: f"engine/internal/characters/{name}/zz_{name}.dm.go" for name in ("aloy", "nicole", "skirk", "tartaglia")},
    "escoffier": "engine/internal/characters/escoffier/zz_escoffier.dm.go",
    "aratakiitto": "engine/internal/characters/itto/zz_aratakiitto.dm.go",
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
    "yoimiya": "engine/internal/characters/yoimiya/zz_yoimiya.dm.go",
    "baizhu": "engine/internal/characters/baizhu/zz_baizhu.dm.go",
    "beidou": "engine/internal/characters/beidou/talents_gen.go",
    "chongyun": "engine/internal/characters/chongyun/zz_chongyun.dm.go",
    "ganyu": "engine/internal/characters/ganyu/zz_ganyu.dm.go",
    "hutao": "engine/internal/characters/hutao/zz_hutao.dm.go",
    "keqing": "engine/internal/characters/keqing/zz_keqing.dm.go",
    "lanyan": "engine/internal/characters/lanyan/zz_lanyan.dm.go",
    "qiqi": "engine/internal/characters/qiqi/zz_qiqi.dm.go",
    "shenhe": "engine/internal/characters/shenhe/zz_shenhe.dm.go",
    "xiao": "engine/internal/characters/xiao/zz_xiao.dm.go",
    "xinyan": "engine/internal/characters/xinyan/zz_xinyan.dm.go",
    "yanfei": "engine/internal/characters/yanfei/zz_yanfei.dm.go",
    "yaoyao": "engine/internal/characters/yaoyao/zz_yaoyao.dm.go",
    "yelan": "engine/internal/characters/yelan/zz_yelan.dm.go",
    "yunjin": "engine/internal/characters/yunjin/zz_yunjin.dm.go",
    "zhongli": "engine/internal/characters/zhongli/zz_zhongli.dm.go",
    "zibai": "engine/internal/characters/zibai/zz_zibai.dm.go",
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
    "yaemiko": "engine/internal/characters/yaemiko/zz_yaemiko.dm.go",
    "yumemizukimizuki": "engine/internal/characters/mizuki/zz_yumemizukimizuki.dm.go",
    "aino": "engine/internal/characters/aino/zz_aino.dm.go",
    "columbina": "engine/internal/characters/columbina/zz_columbina.dm.go",
    "flins": "engine/internal/characters/flins/zz_flins.dm.go",
    "illuga": "engine/internal/characters/illuga/zz_illuga.dm.go",
    "ineffa": "engine/internal/characters/ineffa/zz_ineffa.dm.go",
    "jahoda": "engine/internal/characters/jahoda/zz_jahoda.dm.go",
    "lauma": "engine/internal/characters/lauma/zz_lauma.dm.go",
    "linnea": "engine/internal/characters/linnea/zz_linnea.dm.go",
    "sandrone": "engine/internal/characters/sandrone/zz_sandrone.dm.go",
    "odette": "engine/internal/characters/odette/zz_odette.dm.go",
    "vesna": "engine/internal/characters/vesna/zz_vesna.dm.go",
    "mitya": "engine/internal/characters/mitya/zz_mitya.dm.go",
    "anastasya": "engine/internal/characters/anastasya/zz_anastasya.dm.go",
    "danica": "engine/internal/characters/danica/zz_danica.dm.go",
    "alyosha": "engine/internal/characters/alyosha/zz_alyosha.dm.go",
    "vodyanitsa": "engine/internal/characters/vodyanitsa/zz_vodyanitsa.dm.go",
    "valeriy": "engine/internal/characters/valeriy/zz_valeriy.dm.go",
    "alhaitham": "engine/internal/characters/alhaitham/zz_alhaitham.dm.go",
    "candace": "engine/internal/characters/candace/zz_candace.dm.go",
    "cyno": "engine/internal/characters/cyno/zz_cyno.dm.go",
    "dehya": "engine/internal/characters/dehya/zz_dehya.dm.go",
    "dori": "engine/internal/characters/dori/zz_dori.dm.go",
    "faruzan": "engine/internal/characters/faruzan/zz_faruzan.dm.go",
    "kaveh": "engine/internal/characters/kaveh/zz_kaveh.dm.go",
    "layla": "engine/internal/characters/layla/zz_layla.dm.go",
    "nahida": "engine/internal/characters/nahida/zz_nahida.dm.go",
    "nilou": "engine/internal/characters/nilou/zz_nilou.dm.go",
    "sethos": "engine/internal/characters/sethos/zz_sethos.dm.go",
    "tighnari": "engine/internal/characters/tighnari/zz_tighnari.dm.go",
    "wanderer": "engine/internal/characters/wanderer/zz_wanderer.dm.go",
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
    "klee": "engine/internal/characters/klee/zz_klee.dm.go",
    "lisa": "engine/internal/characters/lisa/zz_lisa.dm.go",
    "lohen": "engine/internal/characters/lohen/zz_lohen.dm.go",
    "mika": "engine/internal/characters/mika/zz_mika.dm.go",
    "mona": "engine/internal/characters/mona/zz_mona.dm.go",
    "noelle": "engine/internal/characters/noelle/zz_noelle.dm.go",
    "prune": "engine/internal/characters/prune/zz_prune.dm.go",
    "razor": "engine/internal/characters/razor/zz_razor.dm.go",
    "rosaria": "engine/internal/characters/rosaria/zz_rosaria.dm.go",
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
