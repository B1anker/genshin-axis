#!/usr/bin/env python3
"""No-panel combat vision extractor (HUD v3 / OBS Key Overlay + v2 ONNX floating damage).

Ignores any dummy combat log and reads strictly from the 16:9 party/skill HUD (via
OBS 9-key overlay fusion, HUD v3 ONNX temporal model, or legacy ocr.py rules) plus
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
    DigitReader,
    FloatingDamageV2,
    Observation,
    classify_element_from_crop,
    merge_fragmented_tracks,
)
from hud_nn import DEFAULT_HUD_ENCODER_ONNX, DEFAULT_HUD_TEMPORAL_ONNX, NeuralHudExtractor  # noqa: E402
from obs_keys import extract_obs_hud_and_keys, has_obs_key_overlay  # noqa: E402


def damage_crop(roi, bbox):
    bx0, by0, bx1, by1 = bbox
    bw, bh = bx1 - bx0, by1 - by0
    px, py = max(6, int(bw * 0.09)), max(4, int(bh * 0.11))
    cx0, cy0 = max(0, bx0 - px), max(0, by0 - py)
    cx1, cy1 = min(roi.shape[1], bx1 + px), min(roi.shape[0], by1 + py)
    return roi[cy0:cy1, cx0:cx1]


def verify_digits(tracks, frames, reader: DigitReader) -> tuple[list[dict], list[dict]]:
    """Check single-vote readings. A conflict on a longer track is advisory only."""
    pending = {}
    for i, hit in enumerate(tracks):
        if hit["match_votes"] == 1:
            pending.setdefault(hit["peak_frame"], []).append(i)
    rejected = set()
    conflicts = []
    if not pending:
        return tracks, conflicts
    for fidx, frame in frames:
        if fidx not in pending:
            continue
        img = frame.to_ndarray(format="bgr24")
        h, w = img.shape[:2]
        roi = img[round(h * ROI_Y0):round(h * ROI_Y1), round(w * ROI_X0):round(w * ROI_X1)]
        for i in pending.pop(fidx):
            hit = tracks[i]
            text, _, reject = reader.read_digits(damage_crop(roi, hit["peak_bbox"]))
            if reject or text != hit["text"]:
                drop = hit["track_len"] == 1
                conflicts.append({
                    "tid": hit["tid"], "frame": fidx, "pts": hit["peak_pts"], "bbox": hit["peak_bbox"],
                    "primary": hit["text"], "second": text, "rejected_by_reader": reject, "dropped": drop,
                })
                if drop:
                    rejected.add(i)
        if not pending:
            break
    if pending:
        raise ValueError("录像提前结束，无法复核所有待确认飘字")
    return [hit for i, hit in enumerate(tracks) if i not in rejected], conflicts


def extract_vision(
    video_path: Path,
    out_json: Path,
    yolo_path: Path = DEFAULT_YOLO_ONNX,
    ocr_path: Path = DEFAULT_OCR_ONNX,
    stride: int | None = None,
    conf: float = 0.35,
    start_sec: float = 0.0,
    end_sec: float = 1e9,
    hud_mode: str = "auto",
    hud_encoder_path: Path = DEFAULT_HUD_ENCODER_ONNX,
    hud_temporal_path: Path = DEFAULT_HUD_TEMPORAL_ONNX,
    verify_ocr: Path | None = None,
    temporal_path: Path | None = None,
) -> dict:
    if not yolo_path.exists():
        raise SystemExit(f"找不到 YOLO 权重：{yolo_path}（请先运行 bun run setup:ocr 自动从 Hugging Face 下载）")
    if not ocr_path.exists():
        raise SystemExit(f"找不到 OCR 权重：{ocr_path}（请先运行 bun run setup:ocr 自动从 Hugging Face 下载）")

    verifier = DigitReader(verify_ocr) if verify_ocr is not None else None
    models = FloatingDamageV2(yolo_path, ocr_path)
    hud_nn_result: dict | None = None
    e_presses = []
    hud = None
    party_shift = 0

    resolved_hud_mode = hud_mode
    if hud_mode == "auto":
        resolved_hud_mode = "obs" if has_obs_key_overlay(video_path) else "nn"

    if resolved_hud_mode in ("obs", "nn"):
        if not hud_encoder_path.exists():
            raise SystemExit(
                f"找不到 HUD 编码器权重：{hud_encoder_path}（请先运行 bun run setup:ocr 自动从 Hugging Face 下载）"
            )
        if not hud_temporal_path.exists():
            raise SystemExit(
                f"找不到 HUD 时序权重：{hud_temporal_path}（请先运行 bun run setup:ocr 自动从 Hugging Face 下载）"
            )
        nn_ext = NeuralHudExtractor(hud_encoder_path, hud_temporal_path)
        if resolved_hud_mode == "obs":
            hud_nn_result = extract_obs_hud_and_keys(
                video_path, hud_ext=nn_ext, start_sec=start_sec, end_sec=end_sec
            )
            # Keep vision.json compact (input_actions already retains attacks/charges/dashes/jumps).
            e_presses = [event["press_pts"] for event in hud_nn_result.pop("raw_key_events", [])
                         if event["key"] == "E"]
        else:
            hud_nn_result = nn_ext.extract_video(video_path, start_sec=start_sec, end_sec=end_sec)
        party_shift = int(hud_nn_result["meta"]["partyShift"])
        w = int(hud_nn_result["meta"]["width"])
        h = int(hud_nn_result["meta"]["height"])
    else:
        hud_ocr = RapidOCR()
        with av.open(str(video_path)) as container:
            ctx = container.streams.video[0].codec_context
            w, h = ctx.width, ctx.height
            hud = axis_ocr.Hud(hud_ocr, w, h)
        party_shift = hud.find_party(str(video_path))

    rx0, ry0 = round(w * ROI_X0), round(h * ROI_Y0)
    rx1, ry1 = round(w * ROI_X1), round(h * ROI_Y1)

    with av.open(str(video_path)) as container:
        fps = float(container.streams.video[0].average_rate or 60)
    if stride is None:
        # About 30 samples a second: every other frame at 60 fps, every frame at 30 fps.
        stride = max(1, round(fps / 30))
    tracker = DamageTracker(max_gap=max(10, round(stride * 360 / fps)), fps=fps)
    hud_frames: list[dict] = []
    last_hud_pts: float | None = None
    processed = 0
    yolo_non_dmg = 0
    ocr_x_rejected = 0

    print(
        f"[combat-vision] {video_path.name} ({w}x{h}, hud={resolved_hud_mode}, partyShift={party_shift}, stride={stride})",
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

            need_hud = (hud is not None) and (last_hud_pts is None or (pts - last_hud_pts) >= axis_ocr.STEP)
            need_dmg = (fidx % stride) == 0
            if not need_hud and not need_dmg:
                continue

            img = frame.to_ndarray(format="bgr24")

            if need_hud and hud is not None:
                last_hud_pts = pts
                hud_frames.append({"type": "frame", "i": fidx, "pts": round(pts, 6), "hud": hud.measure(img)})

            if need_dmg:
                roi = img[ry0:ry1, rx0:rx1]
                dmg_dets, non_dets = models.detect(roi, conf_thresh=conf)
                yolo_non_dmg += len(non_dets)
                obs_list: list[Observation] = []
                for d in dmg_dets:
                    crop = damage_crop(roi, d["bbox"])
                    text, ocr_conf, rejected, element, style = models.read_crop(crop)
                    if rejected:
                        ocr_x_rejected += 1
                        continue
                    obs_list.append(
                        Observation(
                            frame=fidx,
                            pts=pts,
                            bbox=d["bbox"],
                            element=element,
                            det_conf=d["det_conf"],
                            text=text,
                            ocr_conf=ocr_conf,
                            style=style,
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

    temporal = None
    if temporal_path is not None:
        from temporal import TemporalReader
        temporal = TemporalReader(temporal_path, hud_nn_result, e_presses)
    raw_tracks = tracker.finish(min_len=2, temporal=temporal)
    filtered, overlaps = temporal.filter_overlaps(raw_tracks) if temporal else (raw_tracks, [])
    tracks = merge_fragmented_tracks(filtered, max_frame_gap=18, max_span=38, fps=fps)

    verification = {}
    conflicts = []
    if verifier is not None:
        total = len(tracks)
        checked = sum(t["match_votes"] == 1 for t in tracks)
        if checked:
            # Decode in the original order for exact frame indices even with variable FPS.
            # This avoids keeping every detection crop in memory until the tracks are final.
            with av.open(str(video_path)) as container:
                stream = container.streams.video[0]
                stream.codec_context.thread_type = "AUTO"
                tracks, conflicts = verify_digits(tracks, enumerate(container.decode(stream)), verifier)
        verification = {"single_vote_checks": checked, "singletons_rejected": total - len(tracks)}

    payload = {
        "meta": {
            "video": str(video_path.resolve()),
            "width": w,
            "height": h,
            "hud_mode": resolved_hud_mode,
            "partyShift": party_shift,
            "fps": round(fps, 3),
            "stride": stride,
            "conf": conf,
            "processed_dmg_frames": processed,
            "hud_frames": len(hud_frames) if resolved_hud_mode == "rules" else hud_nn_result["meta"]["num_frames"],
            "yolo_suppressed_non_damage": yolo_non_dmg,
            "ocr_x_rejected": ocr_x_rejected,
            "raw_tracks": len(raw_tracks),
            **verification,
            "floating_hits": len(tracks),
        },
        "hud": hud_frames,
        "hud_nn": hud_nn_result,
        "floating_hits": tracks,
    }
    if temporal is not None:
        payload["meta"].update(temporal_splits=temporal.splits, temporal_changes=temporal.changes,
                               temporal_filtered=len(overlaps))
        payload["temporal_conflicts"] = overlaps
    if verifier is not None:
        payload["ocr_conflicts"] = conflicts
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
    parser.add_argument("--temporal", type=Path, help="指定跨帧飘字时序模型")
    parser.add_argument("--verify-ocr", type=Path, help="用第二个 OCR 模型复核只有一票的数字")
    parser.add_argument(
        "--hud-mode",
        choices=["auto", "obs", "nn", "rules"],
        default="auto",
        help="HUD 识别模式：auto（有 OBS 9 键悬浮窗走 obs，否则走 HUD v3 神经模型）、obs、nn 或 rules",
    )
    parser.add_argument("--hud-encoder", type=Path, default=DEFAULT_HUD_ENCODER_ONNX)
    parser.add_argument("--hud-temporal", type=Path, default=DEFAULT_HUD_TEMPORAL_ONNX)
    parser.add_argument("--stride", type=int, help="飘字抽帧步长（1=逐帧），默认按录像帧率取每秒约 30 帧")
    parser.add_argument("--conf", type=float, default=0.35, help="YOLO 检测置信度阈值")
    parser.add_argument("--start-sec", type=float, default=0.0)
    parser.add_argument("--end-sec", type=float, default=1e9)
    args = parser.parse_args()

    extract_vision(
        args.video,
        args.out,
        args.yolo,
        args.ocr,
        args.stride,
        args.conf,
        args.start_sec,
        args.end_sec,
        hud_mode=args.hud_mode,
        hud_encoder_path=args.hud_encoder,
        hud_temporal_path=args.hud_temporal,
        verify_ocr=args.verify_ocr,
        temporal_path=args.temporal,
    )


if __name__ == "__main__":
    main()
