"""Queue difficult OBS crops for review. Never use an OCR prediction as a label."""
import argparse
from collections import Counter, defaultdict
import csv
from itertools import combinations
import json
from pathlib import Path
import sys
from zipfile import ZipFile

import cv2

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from combat_vision import damage_crop
from floating import DigitReader, box_iou

CHALLENGE_CLIP = "fa6d30d63f52e9c0632c"


def training_frames(manifest):
    known = defaultdict(set)
    splits = {}
    for row in manifest["samples"] + manifest["detectionFrames"]:
        clip = row["clip"]
        if splits.setdefault(clip, row["split"]) != row["split"]:
            raise ValueError("Recording appears in more than one split")
        known[clip].add(row["frame"])
    return {c: known[c] for c in sorted(known) if splits[c] == "train" and c != CHALLENGE_CLIP}


def bursts(meta, known):
    # A second pop after the first has shrunk, confirmed on each side.
    def height(s):
        return s["box"][3] - s["box"][1]

    recent = {}
    for track in sorted(meta["tracks"], key=lambda t: t["samples"][0]["frame"]):
        samples = track["samples"]
        if len(samples) < 2:
            continue
        key = track["text"], track["element"]
        prev = recent.get(key, [])
        recent[key] = samples[-2:]
        if prev and prev[-1]["frame"] < samples[0]["frame"]:
            samples = prev + samples
        for i in range(2, len(samples) - 1):
            part = samples[i-2:i+2]
            a, b, c, d = part
            if any(s["frame"] in known or not s["text"].isdigit() or len(s["text"]) < 3 for s in part):
                continue
            if len({(s["text"], s["element"]) for s in part}) != 1:
                continue
            step = meta["stride"]
            if d["frame"] - a["frame"] > 6 * step:
                continue
            ratio = height(c) / max(1, height(b))
            if ratio >= 1.35 and height(a) >= height(b) and height(d) < height(c):
                yield dict(clip=meta["id"], frame=c["frame"], time=meta["times"][c["frame"] // step],
                           kind="burst", score=ratio, boxes=[s["box"] for s in part],
                           frames=[s["frame"] for s in part])


def candidates(cache, clip, known, readers):
    path = cache / clip
    meta = json.loads((path / "tracks.json").read_text())
    if meta["id"] != clip:
        raise ValueError("Wrong recording in cache")
    yield from bursts(meta, known)
    detections = json.loads((path / "detections.json").read_text())
    for i, boxes in enumerate(detections):
        frame = i * meta["stride"]
        if frame in known:
            continue
        image = None
        damage = [d for d in boxes if d["kind"] == "damage" and d["score"] >= .5]

        def read(d):
            nonlocal image
            if "reads" not in d:
                if image is None:
                    image = cv2.imread(str(path / f"{frame}.jpg"))
                crop = damage_crop(image, d["box"])
                d["reads"] = [r.read_crop(crop) for r in readers]
            return ["" if reject else text for text, _, reject, *_ in d["reads"]]

        def case(kind, score, a, b=None):
            return dict(clip=clip, frame=frame, time=meta["times"][i], kind=kind, score=score,
                        boxes=[x["box"] for x in (a, b) if x])

        for a in damage:
            x, y, r, b = a["box"]
            if min(x, y, meta["width"] - r, meta["height"] - b) <= 1:
                yield case("edge", a["score"], a)
        for a, b in combinations(damage, 2):
            iou = box_iou(a["box"], b["box"])
            quality = min(a["score"], b["score"])
            if iou > .1:
                for target, peer in ((a, b), (b, a)):
                    x, y = read(target)
                    if x != y and max(len(x), len(y)) >= 3 and any(read(peer)):
                        confidence = min(v[1] for v in target["reads"])
                        yield case("overlap", quality + .65 * confidence + .7 * iou, target, peer)
            elif quality >= .65:
                x, y = read(a)
                if x == y and len(x) >= 3 and read(b) == [x, x]:
                    yield case("repeat", quality, a, b)


def select(pool, quotas):
    # Spread the review across recordings and keep only one crop per short burst.
    picked = []
    times = defaultdict(list)
    for kind, limit in quotas.items():
        ranked = sorted((c for c in pool if c["kind"] == kind), key=lambda c: -c["score"])
        counts = Counter()
        start = len(picked)
        for cap in range(1, limit + 1):
            for c in ranked:
                clip, t = c["clip"], c["time"]
                if len(picked) - start == limit:
                    break
                if counts[clip] >= cap or any(abs(t - s) <= .8 for s in times[clip]):
                    continue
                times[clip].append(t)
                counts[clip] += 1
                picked.append(c)
            if len(picked) - start == limit or max(counts.values(), default=0) < cap:
                break
    return picked


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--archive", type=Path, required=True)
    parser.add_argument("--cache", type=Path, required=True)
    parser.add_argument("--readers", nargs=2, type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    if args.out.exists():
        parser.error("Choose a new output directory to preserve previous reviews")
    with ZipFile(args.archive) as z:
        train = training_frames(json.loads(z.read("manifest.json")))
    readers = [DigitReader(p, threads=2) for p in args.readers]
    pool = [c for clip, known in train.items() for c in candidates(args.cache, clip, known, readers)]
    cases = select(pool, dict(repeat=60, edge=60, overlap=120, burst=36))
    args.out.mkdir(parents=True)
    with (args.out / "review.tsv").open("w", newline="") as stream:
        writer = csv.writer(stream, delimiter="\t")
        writer.writerow(["id", "clip", "frame", "seconds", "reason", "image", "kind", "text", "peer_text"])
        for i, c in enumerate(cases, 1):
            frames = c.get("frames", [c["frame"]] * len(c["boxes"]))
            for j, (frame, box) in enumerate(zip(frames, c["boxes"], strict=True)):
                img = cv2.imread(str(args.cache / c["clip"] / f"{frame}.jpg"))
                suffix = "" if j == 0 else "_peer"
                if c["kind"] == "burst":
                    suffix = "" if frame == c["frame"] else f"_frame{frame}"
                path = args.out / f"{i:03}{suffix}.png"
                if not cv2.imwrite(str(path), damage_crop(img, box)):
                    raise OSError(path)
            writer.writerow([i, c["clip"], c["frame"], c["time"], c["kind"], f"{i:03}.png", "", "", ""])
    (args.out / "cases.json").write_text(json.dumps(cases, indent=2))
    print(len({c["clip"] for c in cases}), "clips", Counter(c["kind"] for c in cases))


if __name__ == "__main__":
    main()
