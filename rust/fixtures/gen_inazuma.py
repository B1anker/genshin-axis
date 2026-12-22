#!/usr/bin/env python3
"""Generate focused single-character Inazuma differential fixtures."""

from pathlib import Path

CHARACTERS = {
    "aratakiitto": "wastergreatsword",
    "chiori": "dullblade",
    "gorou": "huntersbow",
    "kaedeharakazuha": "dullblade",
    "kamisatoayaka": "dullblade",
    "kamisatoayato": "dullblade",
    "kirara": "dullblade",
    "kujousara": "huntersbow",
    "kukishinobu": "dullblade",
    "raidenshogun": "engulfinglightning",
    "sangonomiyakokomi": "magicguide",
    "sayu": "wastergreatsword",
    "shikanoinheizou": "magicguide",
    "thoma": "thecatch",
    "yaemiko": "magicguide",
    "yoimiya": "huntersbow",
    "yumemizukimizuki": "magicguide",
}

TEMPLATE = """options iteration=1 duration=30 workers=1 swap_delay=12;
target lvl=100 pyro=0.1 hydro=0.1 electro=0.1 cryo=0.1 dendro=0.1 anemo=0.1 geo=0.1 physical=0.1 freeze_resist=0 pos=0,0 radius=0.75;

{key} char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
{key} add weapon="{weapon}" refine=1 lvl=90/90;
{key} add set="emblemofseveredfate" count=4;
{key} add stats hp=4780 atk=311 cr=0.2 cd=0.5 em=100;

active {key};
{key} skill;
{key} burst;
while 1 {{ {key} attack; }}
"""


def main() -> None:
    root = Path(__file__).resolve().parent / "inazuma"
    root.mkdir(exist_ok=True)
    for key, weapon in CHARACTERS.items():
        (root / f"{key}.txt").write_text(
            TEMPLATE.format(key=key, weapon=weapon), encoding="utf-8"
        )


if __name__ == "__main__":
    main()
