#!/usr/bin/env python3
"""Build Colab-ready v2 YOLO (2-class: damage vs non_damage) & CRNN Digit+Reject datasets.

Example:
  python scripts/recording/ml/build_dataset_v2.py --mined .engine/ml/mined_v2 --out .engine/ml/dataset_v2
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
from rapidocr_onnxruntime import RapidOCR

YOLO_CLASSES = ["damage", "non_damage"]
STOP_BTN_NORM = (0.56, 0.45, 0.78, 0.56)


def estimate_glyph_alpha(crop_bgr: np.ndarray) -> np.ndarray:
    h, w = crop_bgr.shape[:2]
    border = np.concatenate([crop_bgr[0, :], crop_bgr[-1, :], crop_bgr[:, 0], crop_bgr[:, -1]], axis=0).astype(np.float32)
    bg_med = np.median(border, axis=0)
    diff = np.linalg.norm(crop_bgr.astype(np.float32) - bg_med[None, None, :], axis=2)
    hsv = cv2.cvtColor(crop_bgr, cv2.COLOR_BGR2HSV)
    v, s = hsv[..., 2].astype(np.float32), hsv[..., 1].astype(np.float32)
    core = (
        ((v > max(150.0, float(np.percentile(v, 68)))) & (diff > 28))
        | (diff > max(46.0, float(np.percentile(diff, 73))))
        | ((s > 95) & (v > 155))
    )
    mask = core.astype(np.uint8) * 255
    k = max(3, int(round(min(h, w) * 0.06)) | 1)
    mask = cv2.dilate(mask, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k)), iterations=1)
    alpha = cv2.GaussianBlur(mask.astype(np.float32) / 255.0, (5, 5), 0)
    fx = np.minimum(np.linspace(0, 1, w), np.linspace(1, 0, w)) * 10.0
    fy = np.minimum(np.linspace(0, 1, h), np.linspace(1, 0, h)) * 8.0
    edge = np.clip(np.outer(np.clip(fy, 0, 1), np.clip(fx, 0, 1)), 0, 1).astype(np.float32)
    return np.clip(alpha * edge, 0.0, 1.0)


def overlaps_stop_button(rec: dict) -> bool:
    if "bbox_full_xyxy" not in rec or "full_size" not in rec:
        return False
    fw, fh = rec["full_size"]
    x0, y0, x1, y1 = rec["bbox_full_xyxy"]
    nx0, ny0, nx1, ny1 = x0 / fw, y0 / fh, x1 / fw, y1 / fh
    sx0, sy0, sx1, sy1 = STOP_BTN_NORM
    return nx1 > sx0 and nx0 < sx1 and ny1 > sy0 and ny0 < sy1


def is_green_healing_crop(crop_path: Path) -> bool:
    img = cv2.imread(str(crop_path))
    if img is None or img.size == 0:
        return False
    hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
    h, s, v = hsv[..., 0], hsv[..., 1], hsv[..., 2]
    return float(((h >= 28) & (h <= 75) & (s >= 75) & (v >= 135)).mean()) >= 0.08


def split_temporal(records: list[dict], frame_key: str, val_ratio: float = 0.15) -> tuple[list[dict], list[dict]]:
    train, val = [], []
    by_clip: dict[str, list[dict]] = {}
    for r in records:
        by_clip.setdefault(r["clip"], []).append(r)
    for items in by_clip.values():
        min_f = min(x[frame_key] for x in items)
        max_f = max(x[frame_key] for x in items)
        cutoff = min_f + (max_f - min_f) * (1.0 - val_ratio)
        for x in items:
            (val if x[frame_key] >= cutoff else train).append(x)
    return train, val


def load_digit_free_backgrounds(bg_dir: Path) -> list[np.ndarray]:
    engine = RapidOCR()
    paths = sorted(bg_dir.rglob("*.jpg")) if bg_dir.exists() else []
    clean = []
    for p in paths:
        img = cv2.imread(str(p))
        if img is None:
            continue
        small = cv2.resize(img, None, fx=0.55, fy=0.55, interpolation=cv2.INTER_AREA)
        res, _ = engine(small)
        if not any(any(ch.isdigit() for ch in text) for _, text, _ in (res or [])):
            clean.append(img)
    print(f"[BG] Verified {len(clean)}/{len(paths)} digit-free backgrounds", flush=True)
    return clean


def paste_sticker(
    canvas: np.ndarray,
    crop: np.ndarray,
    roi_w: int,
    rng: random.Random,
    target_w: int,
    target_h: int,
    placed_boxes: list[tuple[int, int, int, int]],
    is_distractor: bool,
    near_anchor: tuple[int, int] | None = None,
    max_overlap_ratio: float = 0.62,
) -> tuple[float, float, float, float] | None:
    scale = rng.uniform(0.62, 1.08) * (target_w / max(1, roi_w))
    nw, nh = max(22, int(round(crop.shape[1] * scale))), max(20, int(round(crop.shape[0] * scale)))
    max_h = 94 if is_distractor else 138
    if nh > max_h:
        shrink = max_h / nh
        nw, nh = max(22, int(round(nw * shrink))), max_h
    if nw >= target_w - 40 or nh >= target_h - 40:
        return None

    crop_r = cv2.resize(crop, (nw, nh), interpolation=cv2.INTER_AREA if scale < 1 else cv2.INTER_CUBIC)
    alpha = estimate_glyph_alpha(crop_r)
    opacity = rng.uniform(0.38, 0.72) if (not is_distractor and rng.random() < 0.28) else rng.uniform(0.86, 1.0)
    alpha *= opacity

    if near_anchor is not None:
        ax, ay = near_anchor
        cx, cy = int(ax + rng.uniform(-nw * 0.9, nw * 0.9)), int(ay + rng.uniform(-nh * 1.4, nh * 1.4))
    else:
        cx, cy = int(rng.gauss(target_w * 0.48, target_w * 0.19)), int(rng.gauss(target_h * 0.46, target_h * 0.19))
    x0, y0 = max(12, min(target_w - nw - 12, cx - nw // 2)), max(12, min(target_h - nh - 12, cy - nh // 2))
    x1, y1 = x0 + nw, y0 + nh

    for px0, py0, px1, py1 in placed_boxes:
        ix0, iy0, ix1, iy1 = max(x0, px0), max(y0, py0), min(x1, px1), min(y1, py1)
        if ix1 > ix0 and iy1 > iy0:
            inter = (ix1 - ix0) * (iy1 - iy0)
            if inter / max(1, min((x1 - x0) * (y1 - y0), (px1 - px0) * (py1 - py0))) > max_overlap_ratio:
                return None

    roi_dst = canvas[y0:y1, x0:x1].astype(np.float32)
    canvas[y0:y1, x0:x1] = np.clip(crop_r.astype(np.float32) * alpha[..., None] + roi_dst * (1.0 - alpha[..., None]), 0, 255).astype(np.uint8)
    placed_boxes.append((x0, y0, x1, y1))

    tx0, ty0, tx1, ty1 = x0 + nw * 0.07, y0 + nh * 0.09, x1 - nw * 0.07, y1 - nh * 0.09
    return (((tx0 + tx1) * 0.5) / target_w, ((ty0 + ty1) * 0.5) / target_h, (tx1 - tx0) / target_w, (ty1 - ty0) / target_h)


def compose_sample(
    bg_img: np.ndarray,
    pos_by_el: dict[str, list[dict]],
    pos_all: list[dict],
    dist_by_bucket: dict[str, list[dict]],
    dist_all: list[dict],
    mined_dir: Path,
    rng: random.Random,
    target_w: int = 1024,
    target_h: int = 768,
) -> tuple[np.ndarray, list[tuple[int, float, float, float, float]]]:
    canvas = cv2.resize(bg_img, (target_w, target_h), interpolation=cv2.INTER_AREA)
    canvas = np.clip(canvas.astype(np.float32) * rng.uniform(0.84, 1.20) + rng.uniform(-14, 18), 0, 255).astype(np.uint8)
    if rng.random() < 0.30:
        fx, fy, rad = rng.randint(150, target_w - 150), rng.randint(120, target_h - 120), rng.randint(120, 380)
        yy, xx = np.ogrid[:target_h, :target_w]
        dist2 = ((xx - fx) ** 2 + (yy - fy) ** 2) / float(rad * rad)
        tint = np.array(rng.choice([(1.0, 1.0, 1.0), (1.0, 0.9, 0.7), (0.95, 0.75, 1.0), (0.7, 0.95, 1.0)]), dtype=np.float32)
        glow = np.exp(-dist2 * 1.4)[..., None] * rng.uniform(45, 145) * tint[None, None, :]
        canvas = np.clip(canvas.astype(np.float32) + glow, 0, 255).astype(np.uint8)

    labels: list[tuple[int, float, float, float, float]] = []
    placed_boxes: list[tuple[int, int, int, int]] = []

    if rng.random() < 0.08:
        n_pos = 0
    elif rng.random() < 0.30:
        n_pos = rng.randint(5, 9)
    else:
        n_pos = rng.choices([1, 2, 3, 4, 5], weights=[14, 22, 26, 22, 16])[0]

    cluster = (int(rng.gauss(target_w * 0.48, target_w * 0.14)), int(rng.gauss(target_h * 0.44, target_h * 0.14)))
    dmg_anchors: list[tuple[int, int]] = []
    for idx in range(n_pos):
        rec = rng.choice(pos_by_el[rng.choice(list(pos_by_el))]) if (pos_by_el and rng.random() < 0.6) else rng.choice(pos_all)
        crop = cv2.imread(rec.get("abs_crop_path") or str(mined_dir / rec["crop_path"]))
        if crop is None:
            continue
        box = paste_sticker(
            canvas, crop, rec["roi_size"][0], rng, target_w, target_h, placed_boxes,
            is_distractor=False, near_anchor=cluster if (n_pos >= 5 and idx > 0 and rng.random() < 0.65) else None, max_overlap_ratio=0.66,
        )
        if box is not None:
            labels.append((0, *box))
            dmg_anchors.append((int(box[0] * target_w), int(box[1] * target_h)))

    if dist_all and rng.random() < 0.82:
        for _ in range(rng.choices([1, 2, 3, 4], weights=[30, 35, 23, 12])[0]):
            if "heal" in dist_by_bucket and rng.random() < 0.25:
                drec = rng.choice(dist_by_bucket["heal"])
            else:
                cjk_keys = [k for k in dist_by_bucket if k != "heal"]
                drec = rng.choice(dist_by_bucket[rng.choice(cjk_keys)]) if cjk_keys else rng.choice(dist_all)
            dcrop = cv2.imread(str(mined_dir / drec["crop_path"]))
            if dcrop is None:
                continue
            box = paste_sticker(
                canvas, dcrop, drec["roi_size"][0], rng, target_w, target_h, placed_boxes,
                is_distractor=True, near_anchor=rng.choice(dmg_anchors) if (dmg_anchors and rng.random() < 0.55) else None, max_overlap_ratio=0.45,
            )
            if box is not None:
                labels.append((1, *box))

    if rng.random() < 0.38:
        _, enc = cv2.imencode(".jpg", canvas, [cv2.IMWRITE_JPEG_QUALITY, rng.randint(52, 86)])
        canvas = cv2.imdecode(enc, cv2.IMREAD_COLOR)
    return canvas, labels


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--mined", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--num-train", type=int, default=2000)
    parser.add_argument("--num-val", type=int, default=400)
    parser.add_argument("--seed", type=int, default=2026)
    args = parser.parse_args()

    rng = random.Random(args.seed)
    pos_all = [json.loads(l) for l in (args.mined / "positives.jsonl").open("r", encoding="utf-8")]
    dist_raw = [json.loads(l) for l in (args.mined / "distractors.jsonl").open("r", encoding="utf-8")]
    dist_all = [d for d in dist_raw if (args.mined / d["crop_path"]).exists() and (d["kind"] != "heal" or is_green_healing_crop(args.mined / d["crop_path"]))]

    train_pos, val_pos = split_temporal(pos_all, "hit_frame", 0.15)
    train_dist, val_dist = split_temporal(dist_all, "frame", 0.15)
    if args.out.exists():
        shutil.rmtree(args.out)

    # Export OCR v2 crops
    for split, p_items, d_items in [("train", train_pos, train_dist), ("val", val_pos, val_dist)]:
        img_dir = args.out / "ocr" / "images" / split
        img_dir.mkdir(parents=True, exist_ok=True)
        d_pool = list(d_items)
        rng.shuffle(d_pool)
        chosen_d = d_pool[: min(len(d_pool), max(60, int(len(p_items) * 0.14)))]
        with (args.out / "ocr" / f"labels_{split}.tsv").open("w", encoding="utf-8") as f:
            f.write("image\ttext\telement\tis_reject\tclip\n")
            for i, r in enumerate(p_items):
                src = Path(r.get("abs_crop_path") or (args.mined / r["crop_path"]))
                if not src.exists():
                    continue
                name = f"{split}_p{i:05d}_{r['clip']}_{r['text']}.png"
                shutil.copy2(src, img_dir / name)
                f.write(f"images/{split}/{name}\t{r['text']}\t{r['element']}\t0\t{r['clip']}\n")
            for i, d in enumerate(chosen_d):
                src = args.mined / d["crop_path"]
                name = f"{split}_x{i:05d}_{d['clip']}_{d['kind']}.png"
                shutil.copy2(src, img_dir / name)
                f.write(f"images/{split}/{name}\tX\t{d['kind']}\t1\t{d['clip']}\n")

    # Export YOLO v2 Copy-Paste frames
    clean_bgs = load_digit_free_backgrounds(args.mined / "backgrounds")
    if not clean_bgs:
        raise SystemExit("没有可用的无数字背景帧")
    rng.shuffle(clean_bgs)
    cut = max(1, int(len(clean_bgs) * 0.85))
    for split, count, p_items, d_items, bgs in [
        ("train", args.num_train, train_pos, train_dist, clean_bgs[:cut]),
        ("val", args.num_val, val_pos, val_dist, clean_bgs[cut:] or clean_bgs[:1]),
    ]:
        stickers = [r for r in p_items if r.get("ocr_score", 1.0) >= 0.72 and 20 <= r["box_h"] <= 240 and r["box_w"] >= 28 and not overlaps_stop_button(r)]
        by_el: dict[str, list[dict]] = {}
        for s in stickers:
            by_el.setdefault(s["element"], []).append(s)
        d_buckets: dict[str, list[dict]] = {}
        for d in d_items:
            d_buckets.setdefault("heal" if d["kind"] == "heal" else f"cjk_{d['clip']}", []).append(d)

        (args.out / "yolo" / "images" / split).mkdir(parents=True, exist_ok=True)
        (args.out / "yolo" / "labels" / split).mkdir(parents=True, exist_ok=True)
        for i in range(count):
            img, lbls = compose_sample(rng.choice(bgs), by_el, stickers, d_buckets, d_items, args.mined, rng)
            stem = f"{split}_{i:05d}"
            cv2.imwrite(str(args.out / "yolo" / "images" / split / f"{stem}.jpg"), img, [cv2.IMWRITE_JPEG_QUALITY, 86])
            with (args.out / "yolo" / "labels" / split / f"{stem}.txt").open("w", encoding="utf-8") as lf:
                for cls_id, xc, yc, bw, bh in lbls:
                    lf.write(f"{cls_id} {xc:.6f} {yc:.6f} {bw:.6f} {bh:.6f}\n")

    (args.out / "yolo" / "data.yaml").write_text("train: images/train\nval: images/val\nnames:\n  0: damage\n  1: non_damage\n", encoding="utf-8")
    print(f"Dataset built -> {args.out} (pos={Counter(r['element'] for r in pos_all)})", flush=True)


if __name__ == "__main__":
    main()
