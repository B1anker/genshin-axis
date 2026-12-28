#!/usr/bin/env python3
"""Build Colab-ready v3 YOLO (2-class: damage vs non_damage) & CRNN (Digit+Reject + 8-Element + 3-Style) datasets.

Example:
  .engine/ocr/bin/python scripts/recording/ml/build_dataset_v3.py --mined .engine/ml/mined_v3 --out .engine/ml/dataset_v3
"""

from __future__ import annotations

import argparse
import json
import random
import shutil
from collections import Counter
from pathlib import Path

import cv2
import numpy as np

from build_dataset_v2 import (
    compose_sample,
    is_green_healing_crop,
    load_digit_free_backgrounds,
    overlaps_stop_button,
    split_temporal,
)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--mined", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--num-train", type=int, default=2400)
    parser.add_argument("--num-val", type=int, default=450)
    parser.add_argument("--seed", type=int, default=2026)
    args = parser.parse_args()

    rng = random.Random(args.seed)
    pos_all = [json.loads(l) for l in (args.mined / "positives.jsonl").open("r", encoding="utf-8")]
    dist_raw = [json.loads(l) for l in (args.mined / "distractors.jsonl").open("r", encoding="utf-8")]
    dist_all = [
        d
        for d in dist_raw
        if (args.mined / d["crop_path"]).exists()
        and (d["kind"] != "heal" or is_green_healing_crop(args.mined / d["crop_path"]))
    ]

    train_pos, val_pos = split_temporal(pos_all, "hit_frame", 0.15)
    train_dist, val_dist = split_temporal(dist_all, "frame", 0.15)
    if args.out.exists():
        shutil.rmtree(args.out)

    # Export OCR v3 crops (image, text, element, style, is_reject, clip)
    for split, p_items, d_items in [("train", train_pos, train_dist), ("val", val_pos, val_dist)]:
        img_dir = args.out / "ocr" / "images" / split
        img_dir.mkdir(parents=True, exist_ok=True)
        d_pool = list(d_items)
        rng.shuffle(d_pool)
        # Include slightly more hard distractors (~18%) to cover OBS timers + boss banners + reaction text
        chosen_d = d_pool[: min(len(d_pool), max(80, int(len(p_items) * 0.18)))]
        with (args.out / "ocr" / f"labels_{split}.tsv").open("w", encoding="utf-8") as f:
            f.write("image\ttext\telement\tstyle\tis_reject\tclip\n")
            for i, r in enumerate(p_items):
                src = Path(r.get("abs_crop_path") or (args.mined / r["crop_path"]))
                if not src.exists():
                    continue
                style = r.get("style", "normal")
                name = f"{split}_p{i:05d}_{r['clip']}_{r['element']}_{style}_{r['text']}.png"
                shutil.copy2(src, img_dir / name)
                f.write(f"images/{split}/{name}\t{r['text']}\t{r['element']}\t{style}\t0\t{r['clip']}\n")
            for i, d in enumerate(chosen_d):
                src = args.mined / d["crop_path"]
                name = f"{split}_x{i:05d}_{d['clip']}_{d['kind']}.png"
                shutil.copy2(src, img_dir / name)
                f.write(f"images/{split}/{name}\tX\t{d['kind']}\tnone\t1\t{d['clip']}\n")

    # Export YOLO v3 Copy-Paste frames (mixing dummy + OBS glare backgrounds and hard UI distractors)
    clean_bgs = load_digit_free_backgrounds(args.mined / "backgrounds")
    if not clean_bgs:
        raise SystemExit("没有可用的无数字背景帧")
    rng.shuffle(clean_bgs)
    cut = max(1, int(len(clean_bgs) * 0.85))
    for split, count, p_items, d_items, bgs in [
        ("train", args.num_train, train_pos, train_dist, clean_bgs[:cut]),
        ("val", args.num_val, val_pos, val_dist, clean_bgs[cut:] or clean_bgs[:1]),
    ]:
        stickers = [
            r
            for r in p_items
            if r.get("ocr_score", 1.0) >= 0.72
            and 20 <= r["box_h"] <= 240
            and r["box_w"] >= 28
            and not overlaps_stop_button(r)
        ]
        by_el: dict[str, list[dict]] = {}
        for s in stickers:
            by_el.setdefault(f"{s['element']}:{s.get('style', 'normal')}", []).append(s)
        d_buckets: dict[str, list[dict]] = {}
        for d in d_items:
            bucket = d["kind"] if d["kind"] in ("heal", "ui_timer") else f"cjk_{d['clip']}"
            d_buckets.setdefault(bucket, []).append(d)

        (args.out / "yolo" / "images" / split).mkdir(parents=True, exist_ok=True)
        (args.out / "yolo" / "labels" / split).mkdir(parents=True, exist_ok=True)
        for i in range(count):
            img, lbls = compose_sample(rng.choice(bgs), by_el, stickers, d_buckets, d_items, args.mined, rng)
            stem = f"{split}_{i:05d}"
            cv2.imwrite(str(args.out / "yolo" / "images" / split / f"{stem}.jpg"), img, [cv2.IMWRITE_JPEG_QUALITY, 86])
            with (args.out / "yolo" / "labels" / split / f"{stem}.txt").open("w", encoding="utf-8") as lf:
                for cls_id, xc, yc, bw, bh in lbls:
                    lf.write(f"{cls_id} {xc:.6f} {yc:.6f} {bw:.6f} {bh:.6f}\n")

    (args.out / "yolo" / "data.yaml").write_text(
        "train: images/train\nval: images/val\nnames:\n  0: damage\n  1: non_damage\n",
        encoding="utf-8",
    )
    print(
        f"Dataset v3 built -> {args.out}\n"
        f"  elements={dict(Counter(r['element'] for r in pos_all))}\n"
        f"  styles={dict(Counter(r.get('style', 'normal') for r in pos_all))}\n"
        f"  distractors={dict(Counter(d['kind'] for d in dist_all))}",
        flush=True,
    )


if __name__ == "__main__":
    main()
