"""Collect full-frame YOLO proposals and OCR tracks for local OBS review."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import av
import cv2

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from floating import (  # noqa: E402
    ROI_X0, ROI_X1, ROI_Y0, ROI_Y1, DamageTracker, FloatingDamageV2, Observation,
)

ENGINE = Path(os.environ.get("TEYVAT_ENGINE_DIR") or Path(__file__).resolve().parents[3] / ".engine")
detector = None


def report_for(video: Path, recordings: Path) -> list[dict]:
    for directory in sorted(recordings.glob("*-combat"), key=lambda p: p.stat().st_mtime, reverse=True):
        if directory.name.removesuffix("-combat").removesuffix("-复核") != video.stem:
            continue
        try:
            return json.loads((directory / "combat.json").read_text(encoding="utf-8"))["hits"]
        except (OSError, ValueError, KeyError):
            continue
    return []


def candidate(track, report: list[dict], stride: int) -> dict:
    hit = track.finalize()
    same = [o for o in track.obs if o.text == hit["text"]]
    votes = Counter(o.element for o in same)
    flags = []
    if len(votes) > 1:
        flags.append("conflict")
    if hit["confidence"] < 0.76 or len(same) < 2 or hit["vote_share"] < 0.85:
        flags.append("weak")
    nearby = [r for r in report if r.get("damage") == hit["damage"]
              and abs(r["firstFrame"] - hit["first_frame"]) <= max(stride * 2, 12)]
    if nearby and min(nearby, key=lambda r: abs(r["firstFrame"] - hit["first_frame"]))["status"] == "unmatched":
        flags.append("unmatched")
    return {
        "id": str(track.tid), "text": hit["text"], "element": hit["element_est"],
        "style": hit["style_est"], "score": hit["confidence"], "votes": votes, "flags": flags,
        "peak": hit["peak_frame"],
        "samples": [{"frame": o.frame, "box": o.bbox, "element": o.element, "text": o.text} for o in track.obs],
    }


def frame_boxes(damage, other):
    """Save detector results before OCR rejection, including both YOLO classes."""
    return [
        dict(box=d["bbox"], kind=kind, score=round(d["det_conf"], 4))
        for kind, boxes in (("damage", damage), ("reject", other))
        for d in boxes
    ]


def write_json(path: Path, data) -> None:
    temp = path.with_suffix(f".{os.getpid()}.tmp")
    temp.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    temp.replace(path)


def scan(video: Path, root: Path, stride: int) -> None:
    global detector
    digest = hashlib.sha256()
    with video.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    key = digest.hexdigest()[:20]
    folder = root / key
    dest = folder / "tracks.json"
    boxes = folder / "detections.json"
    existing = json.loads(dest.read_text(encoding="utf-8")) if dest.exists() else None
    if existing and boxes.exists():
        print(f"已有标注队列，跳过 {video.name}", flush=True)
        return
    if existing:
        # Revisit old recordings at their original sampling rate. Never renumber tracks or rewrite labels.
        stride = existing["stride"]
    if detector is None:
        detector = FloatingDamageV2(*(ENGINE / "models" / f"floating_dmg_{part}_v3.onnx"
                                      for part in ("yolo", "ocr")), threads=3)
    print(f"扫描 {video.name}", flush=True)
    folder.mkdir(exist_ok=True, parents=True)
    # Saved labels refer to track numbers, so keep the association rules they were made with.
    tracker = DamageTracker(max_gap=2 * stride, split_pops=False)
    times = []
    predictions = []
    with av.open(str(video)) as container:
        stream = container.streams.video[0]
        stream.thread_type = "AUTO"
        w, h = stream.width, stream.height
        left, top = round(ROI_X0*w), round(ROI_Y0*h)
        right, bottom = round(ROI_X1*w), round(ROI_Y1*h)
        for i, frame in enumerate(container.decode(stream)):
            if i % stride:
                continue
            roi = frame.to_ndarray(format="bgr24")[top:bottom, left:right]
            damage, other = detector.detect(roi)
            predictions.append(frame_boxes(damage, other))
            pts = frame.time if frame.time is not None else i / float(stream.average_rate)
            times.append(round(pts, 5))
            if existing:
                continue
            # Keep the same pixels for review and export. No need to expose the original recording to the server.
            if not cv2.imwrite(str(folder / f"{i}.jpg"), roi, [cv2.IMWRITE_JPEG_QUALITY, 96]):
                raise OSError("无法缓存画面")
            observations = []
            for d in damage:
                x0, y0, x1, y1 = d["bbox"]
                px, py = max(6, int((x1-x0)*.09)), max(4, int((y1-y0)*.11))
                crop = roi[max(0,y0-py):y1+py, max(0,x0-px):x1+px]
                text, conf, reject, element, style = detector.read_crop(crop)
                if not reject:
                    observations.append(Observation(i, pts, d["bbox"], element, d["det_conf"], text, conf, style))
            tracker.update(i, observations)
    if not times:
        raise ValueError("未解码到画面")
    if existing:
        if existing["times"] != times or (existing["width"], existing["height"]) != (right-left, bottom-top):
            raise ValueError("检测帧与原标注队列不一致")
        write_json(boxes, predictions)
        print(f"{video.name} · 已补齐 {len(times)} 帧 · {sum(map(len, predictions))} 个框", flush=True)
        return
    report = report_for(video, ENGINE / "recordings")
    tracks = [candidate(t, report, stride) for t in tracker.closed + tracker.active]
    tracks.sort(key=lambda t: (t["samples"][0]["frame"], int(t["id"])))
    data = dict(id=key, name=video.name, width=right-left, height=bottom-top, stride=stride,
                times=times, tracks=tracks, report=bool(report))
    write_json(boxes, predictions)
    write_json(dest, data)
    print(f"{video.name} · {len(tracks)} 条候选 · {len(times)} 帧 · {key}", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", nargs="*", type=Path, default=[Path.home()/"Downloads"/"OBS录像"])
    parser.add_argument("--stride", type=int, default=8)
    parser.add_argument("--jobs", type=int, default=2)
    parser.add_argument("--first", help="先处理文件名包含指定文字的录像")
    args = parser.parse_args()
    if args.stride < 1 or args.jobs < 1:
        parser.error("stride 和 jobs 必须是正整数")
    videos = [file for path in args.input for file in (path.iterdir() if path.is_dir() else [path])
              if file.is_file() and file.suffix.lower() in {".mp4", ".mkv", ".mov"}]
    if not videos:
        parser.error("没有找到录像")
    root = ENGINE / "ml/obs_v4"
    videos.sort(key=lambda p: (bool(args.first and args.first not in p.name),p.name))
    print(f"{len(videos)} 段录像 → {root}", flush=True)
    with ProcessPoolExecutor(max_workers=args.jobs) as pool:
        jobs = [pool.submit(scan, video, root, args.stride) for video in videos]
        failures = 0
        for video, job in zip(videos, jobs):
            try:
                job.result()
            except Exception as exc:
                print(f"{video.name}: {exc}", file=sys.stderr)
                failures += 1
        if failures:
            raise SystemExit(f"{failures} 段未完成，请检查后重试。")


if __name__ == "__main__":
    main()
