#!/usr/bin/env python3
"""Decode a recording and measure the dummy stage's log panel and the party HUD.

Prints JSON lines: one "meta" object, then one "frame" object per decoded frame.
"rows" holds the raw text of the 近期出伤顺序 rows, newest first, on sampled frames.
"sums" holds the clock and the running total of each member above them.
"hud" holds measurements of the party list and skill icons on every frame.
Interpretation, voting and error checks happen in log.ts and hud.ts. Frames and
pts follow the decoded stream, so variable frame rate recordings keep their real
timestamps.
"""

from __future__ import annotations

import argparse
import json
import re
from statistics import median, mode
import sys

import av
import cv2
import numpy as np
from rapidocr_onnxruntime import RapidOCR

ROW = re.compile(r"^\d{1,3}[.:]?\d\d秒")
# The recognizer merges thin repeated digits, 11110 comes out as 1110.
# Reading the row stretched gets them back, but can also lose some of its own.
ONES = re.compile(r"秒.*11")
DAMAGE = re.compile(r"^(.*?秒)\D*(\d+)")
STRETCH = 1.5
STRETCH_READS = 3
# The clock and the four running totals: center above the first row, half height
# and width, in row heights.
SUMS = [(-10.8, 0.85, 8.6)] + [(y, 0.62, 19.3) for y in (-9.3, -8.05, -6.79, -5.54)]
# hud.ts counts in frames of about 1/30 s. A 60 fps recording uses every other frame.
STEP = 0.025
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


class Panel:
    """Read the log rows and the totals above them."""

    def __init__(self, engine: RapidOCR):
        self.engine = engine
        # Stretched readings by plain reading. A row stays on screen for many
        # samples, a few stretched readings of it are enough.
        self.wide: dict[str, list[str]] = {}

    def read(self, rows, sums):
        texts, _ = self.engine.text_recognizer(rows + sums)
        texts = [[text, round(float(score), 3)] for text, score in texts]
        log, totals = texts[: len(rows)], texts[len(rows) :]
        keys = {k: re.sub(r"[^\w.]", "", text) for k, (text, _) in enumerate(log) if ONES.search(text)}
        again = [k for k, key in keys.items() if len(self.wide.get(key, [])) < STRETCH_READS]
        if again:
            wide = [cv2.resize(rows[k], None, fx=STRETCH, fy=1, interpolation=cv2.INTER_CUBIC) for k in again]
            for k, (text, _) in zip(again, self.engine.text_recognizer(wide)[0]):
                self.wide.setdefault(keys[k], []).append(re.sub(r"\s", "", text))
        for k, key in keys.items():
            text = mode(self.wide[key])
            plain, stretched = DAMAGE.match(re.sub(r"\s", "", log[k][0])), DAMAGE.match(text)
            if plain and stretched and plain[1] == stretched[1] and len(stretched[2]) > len(plain[2]):
                log[k][0] = text
        return log, totals


class Hud:
    """Measure the PC keyboard HUD. Positions are for 2560 x 1440 and scale with height."""

    # The party list moves up when a team shows more status icons. See find_party.
    KEYS = [(2497, 368), (2497, 489), (2497, 611), (2497, 733)]
    SKILL = (2265, 1323)
    BURST = (2425, 1295)
    SKILL_KEY = (2264, 1385)
    BURST_KEY = (2424, 1385)

    def __init__(self, engine: RapidOCR, width: int, height: int):
        self.engine = engine
        self.count = 0
        self.scale = height / 1440
        self.shift = width - 2560 * self.scale
        yy, xx = np.mgrid[-60:60, -60:60]
        radius = np.hypot(yy, xx)
        self.disc = radius <= 38
        self.ys = [y for _, y in self.KEYS]

    def find_party(self, path: str) -> int:
        """Look for the key boxes of the members in reserve, which sit at a fixed distance from each other."""
        votes = []
        with av.open(path) as box:
            stream = box.streams.video[0]
            length = float(stream.duration * stream.time_base) if stream.duration else (box.duration or 0) / av.time_base
            for k in range(LOCATE_TRIES):
                at = length * ((k * 0.618034 + 0.5) % 1)
                box.seek(int(at / stream.time_base), stream=stream)
                frame = next(box.decode(stream), None)
                if not frame:
                    continue
                image = frame.to_ndarray(format="bgr24")
                hits = [d for d in range(-50, 51) if sum(self.key(image, x, y + d) for x, y in self.KEYS) >= 3]
                if hits:
                    votes.append(median(hits))
                    if len(votes) >= LOCATE_VOTES:
                        break
        shift = round(median(votes)) if votes else 0
        self.ys = [y + shift for _, y in self.KEYS]
        return shift

    def key(self, image, x, y) -> bool:
        """A white key box with its dark letter. Effects behind the HUD can be white, but have no letter."""
        box = self.cut(image, x - 15, y - 13, x + 15, y + 13)
        if min(box.shape[:2]) < 8:
            return False
        box = cv2.resize(box, (30, 26), interpolation=cv2.INTER_AREA).min(axis=2)
        rim = np.concatenate([box[1:4].ravel(), box[-4:-1].ravel(), box[:, 1:4].ravel(), box[:, -4:-1].ravel()])
        return bool((rim > 215).mean() > 0.8 and (box[5:-5, 8:-8] < 120).mean() > 0.05)

    def cut(self, image, x0, y0, x1, y1):
        s = self.scale
        return image[round(y0 * s) : round(y1 * s), round(self.shift + x0 * s) : round(self.shift + x1 * s)]

    def text(self, crops):
        found, _ = self.engine.text_recognizer(crops)
        return [t for t, _ in found]

    def names(self, image):
        """Text of the four party rows. The active member's name sits further left."""
        return self.text([self.cut(image, 2150, y - 28, 2356, y + 18) for y in self.ys])

    def measure(self, image):
        index, self.count = self.count, self.count + 1

        def white(crop, level):
            return round(float((crop.min(axis=2) > level).mean()), 3)

        # Members in reserve have a white key box. The active member's box is gray.
        keys = [white(self.cut(image, x - 19, y - 15, x + 19, y + 15), 225) for (x, _), y in zip(self.KEYS, self.ys)]
        names = [white(self.cut(image, 2160, y - 22, 2352, y + 14), 235) for y in self.ys]
        x, y = self.SKILL
        icon = cv2.resize(self.cut(image, x - 60, y - 60, x + 60, y + 60), (120, 120), interpolation=cv2.INTER_AREA)
        floor = icon.min(axis=2)
        dark, bright = np.percentile(floor[self.disc], [45, 93])
        # Strongest point along each angle, so a ring a pixel off or thinner still counts.
        polar = cv2.warpPolar(icon, (60, 72), (59.5, 59.5), 60, cv2.WARP_POLAR_LINEAR)[:, 40:53].astype(int)
        pink = np.median((polar[..., 2] - polar[..., 1]).max(axis=1))
        # A recharged special skill sets the whole icon on fire.
        flame = np.median((icon[..., 2].astype(int) - icon[..., 0])[self.disc])
        # The symbol without its backdrop, so a dimmed copy still matches the bright one.
        flat = floor.astype(np.float32)
        flat = cv2.GaussianBlur(flat, (0, 0), 2) - cv2.GaussianBlur(flat, (0, 0), 14)
        flat[~self.disc] = 0
        small = cv2.resize(flat[20:100, 20:100], (12, 12), interpolation=cv2.INTER_AREA)
        small = np.clip(np.round(small / (small.std() + 1e-3) * 2.5 + 8), 0, 15).astype(int)
        crops = [self.cut(image, x - 46, y - 24, x + 46, y + 24)]
        x, y = self.BURST
        if index % 5 == 0:
            crops.append(self.cut(image, x - 58, y - 30, x + 58, y + 30))
        skill, *burst = self.text(crops)
        out = {
            "keys": keys,
            "names": names,
            "shown": [self.key(image, *self.SKILL_KEY), self.key(image, *self.BURST_KEY)],
            "contrast": int(bright - dark),
            "pink": int(pink),
            "flame": int(flame),
            "skill": skill,
            "art": "".join("%x" % v for v in small.ravel()),
        }
        if burst:
            out["burst"] = burst[0]
        if index % 30 == 0:
            out["party"] = self.names(image)
        return out


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("video")
    parser.add_argument("--fps", type=float, default=10, help="sampled frames per second, 0 reads every frame")
    parser.add_argument("--rows", type=int, default=10)
    parser.add_argument("--roi", help="x,y,w,h of the rows in pixels, title excluded")
    parser.add_argument("--no-hud", action="store_true", help="read the log panel only")
    args = parser.parse_args()

    engine = RapidOCR()
    if args.roi:
        x, y, w, h = (float(v) for v in args.roi.split(","))
        panel, votes = (x, y, w, h / args.rows), 0
    else:
        panel, votes = locate(engine, args.video, args.rows)
    say("战报区域 x=%.0f y=%.0f w=%.0f 行高=%.1f" % panel)

    hud, shift = None, None
    if not args.no_hud:
        with av.open(args.video) as box:
            context = box.streams.video[0].codec_context
            hud = Hud(engine, context.width, context.height)
        shift = hud.find_party(args.video)

    with av.open(args.video) as box:
        stream = box.streams.video[0]
        stream.codec_context.thread_type = "AUTO"
        meta = {
            "type": "meta",
            "width": stream.codec_context.width,
            "height": stream.codec_context.height,
            "panel": [round(v, 2) for v in panel],
            "panelVotes": votes,
            "partyShift": shift,
            "rows": args.rows,
            "fps": args.fps,
        }
        print(json.dumps(meta), flush=True)
        x, y, w, pitch = panel
        due = last = None
        # Frames since the last sample. They are read too when the panel came or went
        # in between, because a hit may be on screen for a frame or two only.
        pending = []
        shown = False
        samples = 0
        reader = Panel(engine)

        def read(item, totals=True):
            out, rows, sums = item
            out["rows"], sums = reader.read(rows, sums if totals else [])
            if sums:
                out["sums"] = sums

        def flush():
            for out, _, _ in pending:
                if "rows" in out or "hud" in out:
                    print(json.dumps(out, ensure_ascii=False))
            pending.clear()

        for index, frame in enumerate(box.decode(stream)):
            pts = frame.time
            if pts is None:
                raise SystemExit(f"第 {index} 帧没有时间戳")
            sampled = args.fps <= 0 or due is None or pts >= due - 1e-6
            dense = last is None or pts - last >= STEP
            if not sampled and not dense:
                continue
            image = frame.to_ndarray(format="bgr24")
            out = {"type": "frame", "i": index, "pts": round(pts, 6)}
            if dense:
                last = pts
                if hud is not None:
                    out["hud"] = hud.measure(image)
            # Copies, or every slice would keep its whole frame in memory.
            rows = [c.copy() for c in crop_rows(image, x, y, w, pitch, args.rows)]
            sums = [
                image[
                    max(0, round(y + (at - half) * pitch)) : max(1, round(y + (at + half) * pitch)),
                    max(0, round(x)) : round(x + wide * pitch),
                ].copy()
                for at, half, wide in SUMS
            ]
            pending.append((out, rows, sums))
            if sampled:
                if args.fps > 0:
                    due = (pts if due is None or pts - due > 1 / args.fps else due) + 1 / args.fps
                # Totals stay on screen until the next hit, so every other sample will do.
                read(pending[-1], samples % 2 == 0)
                samples += 1
                now = sum(bool(ROW.match(text.replace(" ", ""))) for text, _ in out["rows"]) >= 3
                if now != shown:
                    for item in pending[:-1]:
                        read(item)
                shown = now
                flush()
            if index % 300 == 0:
                say("已识别到 %.1f 秒" % pts)
        # The recording may stop right after the last hit.
        for item in pending:
            read(item)
        flush()


if __name__ == "__main__":
    main()
