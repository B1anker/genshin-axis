#!/usr/bin/env python3
"""Auto-mine floating-damage positives and non-damage distractors from dummy-stage videos.

Reads the fixed 16:9 left combat log ("近期出伤顺序") to align center-ROI floating damage
numbers (all 8 elements + Lunar/Star italics) with zero manual labeling, while harvesting
real 'non_damage' distractor crops (Chinese reaction words & green '+healing' numbers) and
clean combat backgrounds.

Example:
  python scripts/recording/ml/mine_v2.py --videos ~/Downloads/*.mp4 --out .engine/ml/mined_v2
"""

from __future__ import annotations

import argparse
import json
import math
import re
from collections import Counter
from pathlib import Path

import av
import cv2
import numpy as np
from rapidocr_onnxruntime import RapidOCR

ROI_X0, ROI_Y0, ROI_X1, ROI_Y1 = 0.298, 0.115, 0.835, 0.855
LOG_X0, LOG_X1 = 0.007, 0.194
LOG_Y0, LOG_PITCH, LOG_ROW_H = 0.458, 0.0211, 0.0205
LOG_ROWS = 8
STOP_BTN_NORM = (0.56, 0.45, 0.78, 0.56)

EL_MAP = {
    "火": "pyro",
    "水": "hydro",
    "冰": "cryo",
    "雷": "electro",
    "草": "dendro",
    "岩": "geo",
    "风": "anemo",
    "物理": "physical",
}
LOG_DMG_RE = re.compile(r"(\d{2,8})\s*(火|水|冰|雷|草|岩|风|物理)")
DIGIT_ONLY = re.compile(r"^\d{2,8}$")
HEAL_RE = re.compile(r"^[+十]\s*\d{2,6}$")
REACTION_KEYWORDS = (
    "冻结", "潮湿", "蒸发", "融化", "超载", "感电", "超导", "扩散",
    "结晶", "绽放", "碎冰", "激化", "燃烧", "星超导", "星扩散",
    "月结晶", "月绽放", "月感电", "修改数据", "停止挑战", "切换角色",
)


def overlaps_stop_button(bx0: int, by0: int, bx1: int, by1: int, rx0: int, ry0: int, fw: int, fh: int) -> bool:
    nx0, ny0, nx1, ny1 = (bx0 + rx0) / fw, (by0 + ry0) / fh, (bx1 + rx0) / fw, (by1 + ry0) / fh
    sx0, sy0, sx1, sy1 = STOP_BTN_NORM
    return nx1 > sx0 and nx0 < sx1 and ny1 > sy0 and ny0 < sy1


def read_left_log_hits(engine: RapidOCR, img: np.ndarray) -> dict[str, str]:
    h, w = img.shape[:2]
    x0, x1 = round(w * LOG_X0), round(w * LOG_X1)
    crops = [
        img[round(h * (LOG_Y0 + k * LOG_PITCH)) : round(h * (LOG_Y0 + k * LOG_PITCH + LOG_ROW_H)), x0:x1]
        for k in range(LOG_ROWS)
    ]
    res, _ = engine.text_recognizer(crops)
    found: dict[str, str] = {}
    for text, score in res or []:
        if float(score) < 0.55:
            continue
        m = LOG_DMG_RE.search(text.replace(" ", ""))
        if m:
            found[m.group(1)] = EL_MAP[m.group(2)]
    return found


def classify_distractor(raw_text: str, score: float) -> str | None:
    clean = raw_text.strip().replace(" ", "").replace(",", "")
    if not clean or score < 0.55:
        return None
    if HEAL_RE.match(clean):
        return "heal"
    if any(kw in clean for kw in REACTION_KEYWORDS):
        return "cjk_reaction"
    cjk_cnt = sum("\u4e00" <= ch <= "\u9fff" for ch in clean)
    digit_cnt = sum(ch.isdigit() for ch in clean)
    if cjk_cnt >= 2 and digit_cnt == 0 and score >= 0.72:
        return "cjk_other"
    return None


def mine_clip(
    engine: RapidOCR,
    clip_name: str,
    video_path: Path,
    out_dir: Path,
    stride: int,
    det_scale: float,
    max_frame: int | None,
    bg_limit: int,
    distractor_limit: int,
) -> tuple[list[dict], list[dict], int]:
    pos_dir = out_dir / "crops" / clip_name
    dist_dir = out_dir / "distractors" / clip_name
    bg_dir = out_dir / "backgrounds" / clip_name
    for d in (pos_dir, dist_dir, bg_dir):
        d.mkdir(parents=True, exist_ok=True)

    positives: list[dict] = []
    distractors: list[dict] = []
    bgs_saved = 0
    scanned = 0
    recent_log: list[dict[str, str]] = []

    with av.open(str(video_path)) as container:
        stream = container.streams.video[0]
        stream.codec_context.thread_type = "AUTO"
        w, h = stream.codec_context.width, stream.codec_context.height
        total_f = stream.frames or 4000
        end_f = min(total_f, max_frame) if max_frame else total_f
        rx0, ry0 = round(w * ROI_X0), round(h * ROI_Y0)
        rx1, ry1 = round(w * ROI_X1), round(h * ROI_Y1)
        print(f"[{clip_name}] {video_path.name} ({w}x{h}, end_f={end_f}, stride={stride})", flush=True)

        for fidx, frame in enumerate(container.decode(stream)):
            if fidx < 45:
                continue
            if fidx >= end_f:
                break
            if fidx % stride != 0:
                continue

            scanned += 1
            img = frame.to_ndarray(format="bgr24")
            roi = img[ry0:ry1, rx0:rx1]

            cur_log = read_left_log_hits(engine, img)
            recent_log.append(cur_log)
            if len(recent_log) > 3:
                recent_log.pop(0)
            active_hits: dict[str, str] = {}
            for d in recent_log:
                active_hits.update(d)

            roi_in = (
                cv2.resize(roi, None, fx=det_scale, fy=det_scale, interpolation=cv2.INTER_AREA)
                if det_scale != 1.0
                else roi
            )
            result, _ = engine(roi_in)

            if not result:
                if bgs_saved < bg_limit and fidx % (stride * 4) == 0:
                    cv2.imwrite(str(bg_dir / f"{clip_name}_bg_{fidx:05d}.jpg"), roi, [cv2.IMWRITE_JPEG_QUALITY, 90])
                    bgs_saved += 1
                continue

            has_any_digit = any(any(ch.isdigit() for ch in text) for _, text, _ in result)
            if not has_any_digit and bgs_saved < bg_limit and fidx % (stride * 3) == 0:
                cv2.imwrite(str(bg_dir / f"{clip_name}_bg_{fidx:05d}.jpg"), roi, [cv2.IMWRITE_JPEG_QUALITY, 90])
                bgs_saved += 1

            for b_idx, (box, text, score) in enumerate(result):
                score_f = float(score)
                xs = [p[0] / det_scale for p in box]
                ys = [p[1] / det_scale for p in box]
                bx0, by0 = max(0, int(math.floor(min(xs)))), max(0, int(math.floor(min(ys))))
                bx1, by1 = min(roi.shape[1], int(math.ceil(max(xs)))), min(roi.shape[0], int(math.ceil(max(ys))))
                bw, bh = bx1 - bx0, by1 - by0
                if bw < 16 or bh < 14 or bh > 260:
                    continue

                dkind = classify_distractor(text, score_f)
                if dkind and len(distractors) < distractor_limit:
                    if not overlaps_stop_button(bx0, by0, bx1, by1, rx0, ry0, w, h):
                        px, py = max(4, int(bw * 0.08)), max(4, int(bh * 0.12))
                        crop = roi[max(0, by0 - py) : min(roi.shape[0], by1 + py), max(0, bx0 - px) : min(roi.shape[1], bx1 + px)]
                        rel = f"distractors/{clip_name}/f{fidx:05d}_{b_idx}_{dkind}.png"
                        cv2.imwrite(str(out_dir / rel), crop)
                        distractors.append(
                            {
                                "clip": clip_name,
                                "frame": fidx,
                                "kind": dkind,
                                "text": text.strip(),
                                "score": round(score_f, 4),
                                "roi_size": [roi.shape[1], roi.shape[0]],
                                "box_w": bw,
                                "box_h": bh,
                                "crop_path": rel,
                            }
                        )
                    continue

                if not active_hits:
                    continue
                digits = text.strip().replace(" ", "").replace(",", "")
                if not DIGIT_ONLY.match(digits):
                    continue
                el = active_hits.get(digits)
                if not el or score_f < 0.65 or overlaps_stop_button(bx0, by0, bx1, by1, rx0, ry0, w, h):
                    continue

                px, py = max(6, int(bw * 0.10)), max(5, int(bh * 0.12))
                crop = roi[max(0, by0 - py) : min(roi.shape[0], by1 + py), max(0, bx0 - px) : min(roi.shape[1], bx1 + px)]
                rel = f"crops/{clip_name}/f{fidx:05d}_{b_idx}_{el}_{digits}.png"
                cv2.imwrite(str(out_dir / rel), crop)
                positives.append(
                    {
                        "clip": clip_name,
                        "frame": fidx,
                        "hit_frame": fidx,
                        "roi_size": [roi.shape[1], roi.shape[0]],
                        "full_size": [w, h],
                        "bbox_full_xyxy": [bx0 + rx0, by0 + ry0, bx1 + rx0, by1 + ry0],
                        "box_w": bw,
                        "box_h": bh,
                        "damage": int(digits),
                        "text": digits,
                        "element": el,
                        "ocr_score": round(score_f, 4),
                        "crop_path": rel,
                        "abs_crop_path": str((out_dir / rel).resolve()),
                    }
                )

    print(f"[{clip_name}] DONE: scanned={scanned}, pos={len(positives)}, dist={len(distractors)}, bg={bgs_saved}", flush=True)
    return positives, distractors, bgs_saved


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--videos", type=Path, nargs="+", required=True, help="dummy-stage 16:9 mp4 files")
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--stride", type=int, default=4)
    parser.add_argument("--det-scale", type=float, default=0.75)
    parser.add_argument("--bg-limit", type=int, default=30)
    parser.add_argument("--distractor-limit", type=int, default=220)
    args = parser.parse_args()

    args.out.mkdir(parents=True, exist_ok=True)
    engine = RapidOCR()
    all_pos: list[dict] = []
    all_dist: list[dict] = []
    bg_total = 0

    for vp in args.videos:
        pos, dist, bgs = mine_clip(
            engine, vp.stem, vp, args.out, args.stride, args.det_scale, None, args.bg_limit, args.distractor_limit
        )
        all_pos.extend(pos)
        all_dist.extend(dist)
        bg_total += bgs

    with (args.out / "positives.jsonl").open("w", encoding="utf-8") as f:
        for r in all_pos:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
    with (args.out / "distractors.jsonl").open("w", encoding="utf-8") as f:
        for r in all_dist:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")

    summary = {
        "total_positives": len(all_pos),
        "by_element": dict(Counter(r["element"] for r in all_pos)),
        "by_clip": dict(Counter(r["clip"] for r in all_pos)),
        "total_distractors": len(all_dist),
        "distractors_by_kind": dict(Counter(r["kind"] for r in all_dist)),
        "backgrounds": bg_total,
    }
    (args.out / "summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(summary, ensure_ascii=False, indent=2), flush=True)


if __name__ == "__main__":
    main()
