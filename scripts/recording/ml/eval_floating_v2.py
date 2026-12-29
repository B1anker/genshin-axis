#!/usr/bin/env python3
"""Blind benchmark evaluating v2 ONNX floating-damage extraction against a truth TSV (e.g. dec24/*.tsv).

Example:
  python scripts/recording/ml/eval_floating_v2.py \
    --video ~/Downloads/月结晶.mp4 \
    --truth examples/validation/field/dec24/geo.tsv \
    --cutoff-frame 2172 --stride 1
"""

from __future__ import annotations

import argparse
import csv
import json
import sys
from pathlib import Path

import av

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from floating import (  # noqa: E402
    DEFAULT_OCR_ONNX,
    DEFAULT_YOLO_ONNX,
    ROI_X0,
    ROI_X1,
    ROI_Y0,
    ROI_Y1,
    DamageTracker,
    FloatingDamageV2,
    Observation,
    classify_element_from_crop,
    edit_distance,
    merge_fragmented_tracks,
)


def load_truth(tsv_path: Path) -> list[dict]:
    with tsv_path.open("r", encoding="utf-8") as f:
        return [
            {
                "video_frame": int(r["video_frame"]),
                "seconds": float(r["seconds"]),
                "actor": r["actor"],
                "ability": r["ability"],
                "damage": int(r["damage"]),
            }
            for r in csv.DictReader(f, delimiter="\t")
        ]


def eval_subset(tracks: list[dict], truth: list[dict]) -> dict:
    used_t, used_p = set(), set()
    exact, near = 0, 0

    cands = [
        (abs(p["first_frame"] - t["video_frame"]), ti, pi)
        for ti, t in enumerate(truth)
        for pi, p in enumerate(tracks)
        if -10 <= p["first_frame"] - t["video_frame"] <= 22 and p["damage"] == t["damage"]
    ]
    for _, ti, pi in sorted(cands):
        if ti in used_t or pi in used_p:
            continue
        used_t.add(ti)
        used_p.add(pi)
        exact += 1

    near_cands = [
        (abs(p["first_frame"] - t["video_frame"]), ti, pi)
        for ti, t in enumerate(truth)
        if ti not in used_t
        for pi, p in enumerate(tracks)
        if pi not in used_p and -10 <= p["first_frame"] - t["video_frame"] <= 22 and edit_distance(str(t["damage"]), p["text"]) == 1
    ]
    for _, ti, pi in sorted(near_cands):
        if ti in used_t or pi in used_p:
            continue
        used_t.add(ti)
        used_p.add(pi)
        near += 1

    n_t, n_p = len(truth), len(tracks)
    return {
        "truth_hits": n_t,
        "pred_tracks": n_p,
        "exact_matches": exact,
        "near_1digit": near,
        "extra_preds": n_p - exact - near,
        "exact_precision": round(exact / max(1, n_p), 4),
        "exact_recall": round(exact / max(1, n_t), 4),
        "detect_plus_near_recall": round((exact + near) / max(1, n_t), 4),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--video", type=Path, required=True)
    parser.add_argument("--truth", type=Path, required=True)
    parser.add_argument("--yolo", type=Path, default=DEFAULT_YOLO_ONNX)
    parser.add_argument("--ocr", type=Path, default=DEFAULT_OCR_ONNX)
    parser.add_argument("--stride", type=int, default=1)
    parser.add_argument("--conf", type=float, default=0.35)
    parser.add_argument("--cutoff-frame", type=int, default=0, help="optional held-out tail start frame")
    args = parser.parse_args()

    models = FloatingDamageV2(args.yolo, args.ocr)
    truth = load_truth(args.truth)
    min_f, max_f = min(t["video_frame"] for t in truth) - 15, max(t["video_frame"] for t in truth) + 30

    with av.open(str(args.video)) as container:
        stream = container.streams.video[0]
        stream.codec_context.thread_type = "AUTO"
        fps = float(stream.average_rate or 60)
        tracker = DamageTracker(max_gap=max(10, round(args.stride * 360 / fps)), fps=fps)
        w, h = stream.codec_context.width, stream.codec_context.height
        rx0, ry0, rx1, ry1 = round(w * ROI_X0), round(h * ROI_Y0), round(w * ROI_X1), round(h * ROI_Y1)
        for fidx, frame in enumerate(container.decode(stream)):
            if fidx < min_f or fidx % args.stride != 0:
                continue
            if fidx > max_f:
                break
            roi = frame.to_ndarray(format="bgr24")[ry0:ry1, rx0:rx1]
            pts = float(frame.time or 0.0)
            dmg_dets, _ = models.detect(roi, conf_thresh=args.conf)
            obs = []
            for d in dmg_dets:
                bx0, by0, bx1, by1 = d["bbox"]
                px, py = max(6, int((bx1 - bx0) * 0.09)), max(4, int((by1 - by0) * 0.11))
                crop = roi[max(0, by0 - py) : min(roi.shape[0], by1 + py), max(0, bx0 - px) : min(roi.shape[1], bx1 + px)]
                text, ocr_conf, rejected = models.read_digits(crop)
                if not rejected:
                    obs.append(Observation(fidx, pts, d["bbox"], classify_element_from_crop(crop), d["det_conf"], text, ocr_conf))
            tracker.update(fidx, obs)

    tracks = merge_fragmented_tracks(tracker.finish(min_len=2), fps=fps)
    out = {"overall": eval_subset(tracks, truth)}
    if args.cutoff_frame > 0:
        out["unseen_tail"] = eval_subset(
            [p for p in tracks if p["first_frame"] >= args.cutoff_frame],
            [t for t in truth if t["video_frame"] >= args.cutoff_frame],
        )
    print(json.dumps(out, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
