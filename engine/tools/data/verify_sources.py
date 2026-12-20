"""Compare the lock to local Git objects. No checkout, download or source writes."""
import argparse
import csv
import hashlib
import json
import re
import subprocess
from collections import defaultdict
from pathlib import Path

here = Path(__file__).resolve().parent


def rows(name):
    with (here / name).open(encoding="utf-8") as source:
        return list(csv.DictReader(source, delimiter="\t"))


def objects(repo, specs):
    """Read a set of git objects in a single batch, preserving arbitrary file bytes."""
    data = subprocess.check_output(
        ["git", "-C", repo, "cat-file", "--batch"],
        input="".join(spec + "\n" for spec in specs).encode(),
    )
    offset = 0
    for spec in specs:
        end = data.index(b"\n", offset)
        header = data[offset:end].split()
        if len(header) != 3 or header[1] != b"blob":
            raise ValueError(f"{repo}: missing blob {spec}")
        offset = end + 1 + int(header[2])
        yield data[end + 1:offset]
        offset += 1


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--axis", type=Path, default=here.parents[2])
    parser.add_argument("--k", type=Path, required=True, help="local KQMSim Git repository")
    parser.add_argument("--g", type=Path, required=True, help="local gcsim Git repository")
    args = parser.parse_args()
    sources = json.loads((here / "sources.json").read_text())
    grouped = defaultdict(list)
    for row in rows("files.tsv"):
        grouped[row["source"]].append(row)
    for tag, group in sorted(grouped.items()):
        repo = {"K": args.k, "G": args.g}.get(tag, args.axis)
        prefix = "engine/" if tag.startswith("A-") else ""
        specs = [sources[tag] + ":" + prefix + row["path"] for row in group]
        for row, blob in zip(group, objects(repo, specs)):
            if hashlib.sha256(blob).hexdigest() != row["sha256"]:
                raise ValueError(f'{tag}: source mismatch for {row["path"]}')
        print(tag, len(group))

    # K's endpoint also contains the ten G097 monsters. Compare complete
    # records, allowing only the two documented seven-digit HP roundings.
    catalog = "pkg/catalog/monster.dm.go"
    live = (here.parents[1] / catalog).read_bytes()
    locations = {"G097": (args.g, "5dacbb4f0e27944a1409743342a7ad17998eae53"),
                 "K074": (args.k, "c177c5096bcf0f43f06ecdf22a20138945156726"),
                 "K149": (args.k, "8c4c217f8c61ecc922550756d517cf2e0983f99e")}
    for label, (repo, sha) in locations.items():
        source, names = objects(repo, [sha + ":" + catalog,
                                      sha + ":ui/packages/localization/src/locales/names.dm.json"])
        zh = json.loads(names)["Chinese"]["monster_names"]
        selected = [row for row in rows("monsters.tsv") if row["commit"] == label]
        for row in selected:
            if zh[row["key"]] != row["zh"]:
                raise ValueError(f"{label}: label differs for {row}")
            pattern = rb"\n\t" + row["id"].encode() + rb": \{.*?\n\t\},"
            before, after = [re.search(pattern, text, re.S).group() for text in (source, live)]
            if before != after:
                hp = {b"25137201": (b"100.58158", b"100.5816"),
                      b"28021802": (b"414.20334", b"414.2033")}
                expected = hp.get(row["id"].encode())
                old = before.splitlines()
                new = after.splitlines()
                diff = [(x.strip().split()[-1].rstrip(b","), y.strip().split()[-1].rstrip(b","))
                        for x, y in zip(old, new) if x != y and b"BaseHp:" in x and b"BaseHp:" in y]
                if diff != [expected] or len(old) != len(new) or sum(x != y for x, y in zip(old, new)) != 1:
                    raise ValueError(f"{label}: unexpected record change for {row}")
        print(label, len(selected))


if __name__ == "__main__":
    main()
