#!/usr/bin/env python3
"""Extract the airborne plunge attacks that follow the common Go kit layout.

Run from the repo root: python3 rust/axis-data/gen_plunges.py
Writes src/plunges.rs. Kits that need more than this handle the action themselves.
"""
import re
from pathlib import Path

from gen_talents import ROOT, SOURCES, strip_comments

ACTIONS = ["INVALID", "Attack", "Charge", "Skill", "Burst", "Dash", "Jump", "Walk", "Swap", "Aim", "LowPlunge", "HighPlunge", "Wait"]
# Kits that adjust the generated attack themselves (Sim::plunge's `tweak`).
TWEAKED = {"aratakiitto", "xilonen"}
KNOWN = {"ActorIndex", "Abil", "AttackTag", "ICDTag", "ICDGroup", "StrikeType", "PoiseDMG", "Element", "Durability", "Mult",
         "FlatDmg", "IgnoreInfusion", "UseDef"}


def consts(text):
    out = {}
    for name, expr in re.findall(r"^(?:\t|const )(\w+)\s*=\s*([\w\s.+*/-]+)$", text, re.M):
        out[name] = expr.strip()
    return out


def number(expr, env):
    for _ in range(5):
        expr = re.sub(r"[A-Za-z_]\w*", lambda m: f"({env[m.group(0)]})" if m.group(0) in env else m.group(0), expr)
    return eval(expr, {"__builtins__": {}})


def attack(fn, name, env):
    body = re.search(rf"func \(c \*char\) {fn}\(.*?\n}}\n", name, re.S)
    if not body:
        return None
    body = body.group(0)
    ai = dict(re.findall(r"^\t\t(\w+):\s*(.*?),$", re.search(r"info\.AttackInfo\{(.*?)\n\t\}", body, re.S).group(1), re.M))
    pat = re.search(r"combat\.NewCircleHitOnTarget\(c\.Core\.Combat\.Player\(\), (nil|info\.Point\{Y: (\S+?)\}), ([\w.]+)\)(,\n\t\t(\w+),\n|, delay)", body)
    if not pat:
        raise ValueError(f"{fn}: no pattern")
    extra = {k: v for k, v in ai.items() if k not in KNOWN}
    return body, ai, pat, extra


def rust(v):
    return repr(float(v))


def main():
    rows, skipped = [], []
    for key, rel in sorted(SOURCES.items()):
        d = (ROOT / rel).parent
        files = [f for f in d.glob("*.go") if "lungeXY(" in f.read_text()]
        if not files:
            continue
        text = strip_comments(files[0].read_text())
        text = re.sub(r"[ \t]+$", "", text, flags=re.M)
        env = consts(text)
        frames = {}
        for name, n in re.findall(r"(\w+) = frames\.InitAbilSlice\((\w+)\)", text):
            f = {"": number(n, env)}
            for a, v in re.findall(rf"\b{name}\[action\.Action(\w+)\] = (.*)", text):
                f[a] = number(v, env)
            frames[name] = f
        for sfx in ("XY", "BXY"):
            try:
                coll = attack("plungeCollisionB" if "plungeCollisionB(" in text and sfx == "BXY" else "plungeCollision", text, env)
                pair = [attack(p + sfx, text, env) for p in ("lowPlunge", "highPlunge")]
                if not all(pair):
                    continue
                cells = []
                for body, ai, pat, extra in pair:
                    if extra or key not in TWEAKED and ("FlatDmg" in ai or "UseDef" in ai or body.count("QueueAttack(") != 1 or "Tasks.Add" in body or "if " in body.replace("if collision > 0", "").replace("if !ok", "")):
                        raise ValueError(f"extra {extra or 'logic'}")
                    fr = frames[re.search(r"NewAbilFunc\((\w+)\)", body).group(1)]
                    after = re.search(r"CanQueueAfter:\s*\w+\[action\.Action(\w+)\]", body).group(1)
                    default = fr[""]
                    row = [default if a == "INVALID" else fr.get(a, default) for a in ACTIONS]
                    cells.append(
                        "Plunge { abil: %s, element: %r, strike: %r, poise: %s, ignore_infusion: %s, mult: &t::%s, offset: %s, radius: %s, hitmark: %d, frames: [%s], cancel: %d }"
                        % (ai["Abil"], ai["Element"].split(".")[1].lower(), ai["StrikeType"].split("StrikeType")[1].lower(),
                           rust(number(ai.get("PoiseDMG", "0"), env)), str("IgnoreInfusion" in ai).lower(), ai["Mult"].split("[")[0].upper(),
                           f"Some({rust(pat.group(2))})" if pat.group(2) else "None", rust(number(pat.group(3), env)),
                           number(pat.group(5), env), ", ".join(map(str, row)), fr[after]))
                    cells[-1] = cells[-1].replace("'", '"')
                c = coll
                if c[3] or "FlatDmg" in c[1]:
                    raise ValueError(f"collision {c[3]}")
                delay = number(re.search(r"plungeCollisionB?\((\w+)\)", pair[0][0]).group(1), env)
                element = c[1]["Element"].split(".")[1].lower()
                if sfx == "BXY" and (infused := re.search(r"ai\.Element = attributes\.(\w+)", c[0])):
                    element = infused.group(1).lower()
                cells.append('Collision { abil: %s, element: "%s", strike: "%s", ignore_infusion: %s, mult: &t::%s, offset: %s, radius: %s, delay: %d }' % (
                    c[1]["Abil"], element, c[1]["StrikeType"].split("StrikeType")[1].lower(), str("IgnoreInfusion" in c[0]).lower(), c[1]["Mult"].split("[")[0].upper(),
                    f"Some({rust(c[2].group(2))})" if c[2].group(2) else "None", rust(number(c[2].group(3), env)), delay))
                stance = "" if sfx == "XY" else "#burst"
                cells.append(str("TalentLvlBurst" in pair[0][1]["Mult"]).lower())
                rows.append((key, stance, cells))
            except (ValueError, KeyError, AttributeError, NameError, TypeError) as e:
                skipped.append(f"{key} {sfx}: {type(e).__name__} {e}")
    out = ["//! Generated by gen_plunges.py; do not edit.", "use crate::{Collision, Plunge, PlungeSet};", "",
           "pub fn plunges(key: &str) -> Option<&'static PlungeSet> {", "    Some(match key {"]
    for key, stance, (low, high, col, burst) in rows:
        out += [f'        "{key}{stance}" => {{', f"            use crate::talents::{key} as t;",
                "            static P: PlungeSet = PlungeSet {", f"                low: {low},", f"                high: {high},",
                f"                collision: {col},", f"                burst_talent: {burst},", "            };", "            &P", "        }"]
    out += ["        _ => return None,", "    })", "}", ""]
    (Path(__file__).resolve().parent / "src" / "plunges.rs").write_text("\n".join(out))
    print(len(rows), "sets:", " ".join(k + s for k, s, _ in rows))
    print("\n".join(skipped))


if __name__ == "__main__":
    main()
