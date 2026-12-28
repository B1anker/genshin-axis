#!/usr/bin/env python3
"""Single-pass no-panel combat vision extractor (HUD + v2 ONNX floating damage).

Ignores any dummy combat log and reads strictly from the 16:9 party/skill HUD plus
center combat floating numbers. Outputs JSON consumed by scripts/read-combat.ts.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import av
from rapidocr_onnxruntime import RapidOCR

sys.path.insert(0, str(Path(__file__).resolve().parent))
import ocr as axis_ocr  # noqa: E402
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
    merge_fragmented_tracks,
)


def extract_vision(
    video_path: Path,
    out_json: Path,
    yolo_path: Path = DEFAULT_YOLO_ONNX,
    ocr_path: Path = DEFAULT_OCR_ONNX,
    stride: int = 2,
    conf: float = 0.35,
    start_sec: float = 0.0,
    end_sec: float = 1e9,
) -> dict:
    if not yolo_path.exists():
        raise SystemExit(f"找不到 YOLO 权重：{yolo_path}")
    if not ocr_path.exists():
        raise SystemExit(f"找不到 OCR 权重：{ocr_path}")

    models = FloatingDamageV2(yolo_path, ocr_path)
    hud_ocr = RapidOCR()

    with av.open(str(video_path)) as container:
        ctx = container.streams.video[0].codec_context
        w, h = ctx.width, ctx.height
        hud = axis_ocr.Hud(hud_ocr, w, h)

    party_shift = hud.find_party(str(video_path))
    rx0, ry0 = round(w * ROI_X0), round(h * ROI_Y0)
    rx1, ry1 = round(w * ROI_X1), round(h * ROI_Y1)

    tracker = DamageTracker(max_gap=max(10, stride * 6))
    hud_frames: list[dict] = []
    last_hud_pts: float | None = None
    processed = 0
    yolo_non_dmg = 0
    ocr_x_rejected = 0

    print(
        f"[combat-vision] {video_path.name} ({w}x{h}, partyShift={party_shift}, stride={stride})",
        file=sys.stderr,
        flush=True,
    )

    with av.open(str(video_path)) as container:
        stream = container.streams.video[0]
        stream.codec_context.thread_type = "AUTO"
        for fidx, frame in enumerate(container.decode(stream)):
            pts = frame.time
            if pts is None or pts < start_sec:
                continue
            if pts > end_sec:
                break

            need_hud = last_hud_pts is None or (pts - last_hud_pts) >= axis_ocr.STEP
            need_dmg = (fidx % stride) == 0
            if not need_hud and not need_dmg:
                continue

            img = frame.to_ndarray(format="bgr24")

            if need_hud:
                last_hud_pts = pts
                hud_frames.append({"type": "frame", "i": fidx, "pts": round(pts, 6), "hud": hud.measure(img)})

            if need_dmg:
                roi = img[ry0:ry1, rx0:rx1]
                dmg_dets, non_dets = models.detect(roi, conf_thresh=conf)
                yolo_non_dmg += len(non_dets)
                obs_list: list[Observation] = []
                for d in dmg_dets:
                    bx0, by0, bx1, by1 = d["bbox"]
                    bw, bh = bx1 - bx0, by1 - by0
                    px, py = max(6, int(bw * 0.09)), max(4, int(bh * 0.11))
                    cx0, cy0 = max(0, bx0 - px), max(0, by0 - py)
                    cx1, cy1 = min(roi.shape[1], bx1 + px), min(roi.shape[0], by1 + py)
                    crop = roi[cy0:cy1, cx0:cx1]
                    text, ocr_conf, rejected = models.read_digits(crop)
                    if rejected:
                        ocr_x_rejected += 1
                        continue
                    obs_list.append(
                        Observation(
                            frame=fidx,
                            pts=pts,
                            bbox=d["bbox"],
                            element=classify_element_from_crop(crop),
                            det_conf=d["det_conf"],
                            text=text,
                            ocr_conf=ocr_conf,
                        )
                    )
                tracker.update(fidx, obs_list)
                processed += 1

            if fidx > 0 and fidx % 400 == 0:
                print(
                    f"  [combat-vision] 已扫描到 {pts:.1f}s (frame {fidx}, hud={len(hud_frames)})",
                    file=sys.stderr,
                    flush=True,
                )

    raw_tracks = tracker.finish(min_len=2)
    tracks = merge_fragmented_tracks(raw_tracks, max_frame_gap=18, max_span=38)

    payload = {
        "meta": {
            "video": str(video_path.resolve()),
            "width": w,
            "height": h,
            "partyShift": party_shift,
            "stride": stride,
            "conf": conf,
            "processed_dmg_frames": processed,
            "hud_frames": len(hud_frames),
            "yolo_suppressed_non_damage": yolo_non_dmg,
            "ocr_x_rejected": ocr_x_rejected,
            "raw_tracks": len(raw_tracks),
            "floating_hits": len(tracks),
        },
        "hud": hud_frames,
        "floating_hits": tracks,
    }
    out_json.parent.mkdir(parents=True, exist_ok=True)
    out_json.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
    print(f"[combat-vision] 完成：{json.dumps(payload['meta'], ensure_ascii=False)}", file=sys.stderr, flush=True)
    return payload


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("video", type=Path)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--yolo", type=Path, default=DEFAULT_YOLO_ONNX)
    parser.add_argument("--ocr", type=Path, default=DEFAULT_OCR_ONNX)
    parser.add_argument("--stride", type=int, default=2, help="飘字抽帧步长（1=逐帧最准，2=约2倍速）")
    parser.add_argument("--conf", type=float, default=0.35, help="YOLO 检测置信度阈值")
    parser.add_argument("--start-sec", type=float, default=0.0)
    parser.add_argument("--end-sec", type=float, default=1e9)
    args = parser.parse_args()

    extract_vision(args.video, args.out, args.yolo, args.ocr, args.stride, args.conf, args.start_sec, args.end_sec)


if __name__ == "__main__":
    main()
