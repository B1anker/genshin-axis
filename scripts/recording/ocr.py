#!/usr/bin/env python3
"""Decode a recording and OCR the dummy stage's 近期出伤顺序 panel.

Prints JSON lines: one "meta" object, then one "frame" object per sampled frame
with the raw text of every row, newest first. Interpreting the text, voting and
error checks all happen in log.ts. Frames and pts follow the decoded stream, so
variable frame rate recordings keep their real timestamps.
"""

from __future__ import annotations

import argparse
import json
import re
from statistics import median
import sys

import av
import cv2
from rapidocr_onnxruntime import RapidOCR

ROW = re.compile(r"^\d{1,3}[.:]?\d\d秒")
LOCATE_TRIES = 60
LOCATE_VOTES = 5


def say(text: str) -> None:
    print(text, file=sys.stderr, flush=True)


def find_panel(engine: RapidOCR, image, max_rows: int):
    """Locate the title and its rows in one full frame. Returns (x, y, w, pitch) or None."""
    # Small sources have text near the detector's lower limit.
    scale = 2 if image.shape[0] < 900 else 1
    if scale > 1:
        image = cv2.resize(image, None, fx=scale, fy=scale, interpolation=cv2.INTER_CUBIC)
    found, _ = engine(image)
    boxes = [
        (min(p[0] for p in b), min(p[1] for p in b), max(p[0] for p in b), max(p[1] for p in b), text.replace(" ", ""))
        for b, text, _ in found or []
    ]
    title = next((b for b in boxes if "出伤" in b[4]), None)
    if not title:
        return None
    height = title[3] - title[1]
    centers = sorted(
        (b[1] + b[3]) / 2
        for b in boxes
        if ROW.match(b[4]) and abs(b[0] - title[0]) < height and b[1] > title[1] + height / 2
    )
    if len(centers) < 4:
        return None
    # A missed detection leaves a double gap, so take the pitch from the smaller gaps.
    gaps = [b - a for a, b in zip(centers, centers[1:])]
    small = median(sorted(gaps)[: max(1, len(gaps) // 2 + 1)])
    steps = [0]
    for gap in gaps:
        steps.append(steps[-1] + max(1, round(gap / small)))
    pitch = (centers[-1] - centers[0]) / steps[-1]
    first = median(c - s * pitch for c, s in zip(centers, steps))
    # Newest rows may be unreadable in this frame. Step up to the slot below the title.
    first -= pitch * max(0, round((first - (title[1] + title[3]) / 2) / pitch) - 1)
    if steps[-1] >= max_rows:
        return None
    other = next((b for b in boxes if "反应" in b[4] and abs(b[1] - title[1]) < height and b[0] > title[2]), None)
    right = other[0] - pitch * 0.3 if other else title[0] + pitch * 16
    left = title[0] - pitch * 0.2
    return tuple(v / scale for v in (left, first - pitch / 2, right - left, pitch))


def locate(engine: RapidOCR, path: str, max_rows: int):
    votes = []
    with av.open(path) as box:
        stream = box.streams.video[0]
        length = float(stream.duration * stream.time_base) if stream.duration else (box.duration or 0) / av.time_base
        for k in range(LOCATE_TRIES):
            # Spread the tries: middle of the clip first, then ever finer steps.
            at = length * ((k * 0.618034 + 0.5) % 1)
            box.seek(int(at / stream.time_base), stream=stream)
            frame = next(box.decode(stream), None)
            hit = frame and find_panel(engine, frame.to_ndarray(format="bgr24"), max_rows)
            if hit:
                votes.append(hit)
                if len(votes) >= LOCATE_VOTES:
                    break
    if not votes:
        raise SystemExit("没有找到「近期出伤顺序」战报。确认画面里有这块面板，或用 --roi 指定各行所在的区域。")
    return tuple(median(v[i] for v in votes) for i in range(4)), len(votes)


def crop_rows(image, x, y, w, pitch, rows):
    height, width = image.shape[:2]
    out = []
    for k in range(rows):
        top, bottom = round(y + (k - 0.03) * pitch), round(y + (k + 1.03) * pitch)
        # A row cut by the frame edge cannot be read reliably.
        if bottom > height + pitch * 0.2:
            break
        out.append(image[max(0, top) : min(bottom, height), max(0, round(x)) : min(width, round(x + w))])
    return out


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("video")
    parser.add_argument("--fps", type=float, default=10, help="sampled frames per second, 0 reads every frame")
    parser.add_argument("--rows", type=int, default=10)
    parser.add_argument("--roi", help="x,y,w,h of the rows in pixels, title excluded")
    args = parser.parse_args()

    engine = RapidOCR()
    if args.roi:
        x, y, w, h = (float(v) for v in args.roi.split(","))
        panel, votes = (x, y, w, h / args.rows), 0
    else:
        panel, votes = locate(engine, args.video, args.rows)
    say("战报区域 x=%.0f y=%.0f w=%.0f 行高=%.1f" % panel)

    with av.open(args.video) as box:
        stream = box.streams.video[0]
        stream.codec_context.thread_type = "AUTO"
        meta = {
            "type": "meta",
            "width": stream.codec_context.width,
            "height": stream.codec_context.height,
            "panel": [round(v, 2) for v in panel],
            "panelVotes": votes,
            "rows": args.rows,
            "fps": args.fps,
        }
        print(json.dumps(meta), flush=True)
        due = None
        for index, frame in enumerate(box.decode(stream)):
            pts = frame.time
            if pts is None:
                raise SystemExit(f"第 {index} 帧没有时间戳")
            if args.fps > 0:
                if due is not None and pts < due - 1e-6:
                    continue
                due = (pts if due is None or pts - due > 1 / args.fps else due) + 1 / args.fps
            crops = crop_rows(frame.to_ndarray(format="bgr24"), *panel, args.rows)
            texts, _ = engine.text_recognizer(crops)
            rows = [[text, round(float(score), 3)] for text, score in texts]
            print(json.dumps({"type": "frame", "i": index, "pts": round(pts, 6), "rows": rows}, ensure_ascii=False))
            if index % 300 < 3:
                say("已识别到 %.1f 秒" % pts)


if __name__ == "__main__":
    main()
