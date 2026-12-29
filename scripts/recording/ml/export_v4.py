"""Merge a snapshot of reviewed OBS boxes with the local v3 corpus for Colab."""

from __future__ import annotations

import csv
import io
import json
import os
import re
import sys
import tempfile
from collections import defaultdict
from pathlib import Path
from zipfile import ZipFile

import cv2

FIELDS = ("image", "text", "element", "style", "is_reject", "clip")
YAML = "train: images/train\nval: images/val\nnames:\n  0: damage\n  1: non_damage\n"


def legacy(base, archive, split):
    """Keep v3 training and validation partitions. Drop old OBS OCR crops on both sides."""
    with (base / "ocr" / f"labels_{split}.tsv").open(encoding="utf-8") as f:
        rows = [r for r in csv.DictReader(f, delimiter="\t") if not r["clip"].startswith("obs_")]
    for row in rows:
        path = Path("ocr") / row["image"]
        if path.is_absolute() or ".." in path.parts:
            raise ValueError("非法切片路径")
        archive.write(base / path, path.as_posix())
    images = sorted((base / "yolo/images" / split).glob("*.jpg"))
    if not rows or not images:
        raise ValueError("缺少 v3 基础数据集")
    for image in images:
        for path in (image, base / "yolo/labels" / split / (image.stem + ".txt")):
            archive.write(path, path.relative_to(base).as_posix())
    return rows


def yolo_line(mark, w, h):
    x, y, r, b = mark["box"]
    coords = ((x+r)/(2*w), (y+b)/(2*h), (r-x)/w, (b-y)/h)
    return str(int(mark["kind"] == "reject")) + " " + " ".join(f"{n:.7f}" for n in coords) + "\n"


def add_clip(root, archive, clip, rows, counts, manifest, reviews):
    key, split = clip["id"], clip["split"]
    if not re.fullmatch("[a-f0-9]{20}", key) or split not in rows:
        raise ValueError("录像或划分无效")
    by_frame = defaultdict(list)
    for mark in clip["marks"]:
        if mark["kind"] != "skip":
            by_frame[mark["frame"]].append(mark)
    frames = {entry["frame"]: entry["boxes"] for entry in clip["frames"]}
    for frame in sorted(by_frame.keys() | frames.keys()):
        marks = by_frame[frame]
        src = root / "obs_v4" / key / f"{int(frame)}.jpg"
        image = cv2.imread(str(src))
        if image is None:
            raise ValueError(f"无法读取画面 {src}")
        h, w = image.shape[:2]
        stem = f"obs_{key}_{frame}"
        for i, mark in enumerate(marks):
            x, y, r, b = mark["box"]
            if not (0 <= x < r <= w and 0 <= y < b <= h):
                raise ValueError("标注框超出画面")
            # Match the production detector's context margin.
            px, py = max(6, int((r-x)*.09)), max(4, int((b-y)*.11))
            crop = image[max(y-py, 0):b+py, max(x-px, 0):r+px]
            ok, png = cv2.imencode(".png", crop)
            if not ok:
                raise ValueError("切片编码失败")
            path = f"images/{split}/{stem}_{i}.png"
            archive.writestr("ocr/" + path, png.tobytes())
            reject = mark["kind"] == "reject"
            rows[split].append(dict(image=path, text="X" if reject else mark["text"],
                                    element="non_damage" if reject else mark["element"],
                                    style="none" if reject else mark["style"],
                                    is_reject=int(reject), clip=f"obs_{key}"))
            counts[mark["kind"]] += 1
            counts[split] += 1
            manifest.append(dict(image=path, clip=key, frame=frame, box=mark["box"], split=split,
                                 track=mark["id"], yolo=frame in frames))
        # Never turn an unreviewed number elsewhere on a frame into a background label.
        if frame in frames:
            boxes = frames[frame]
            for detection in boxes:
                x, y, r, b = detection["box"]
                if detection["kind"] not in ("damage", "reject") or not (0 <= x < r <= w and 0 <= y < b <= h):
                    raise ValueError("检测框无效")
            reviews.append(dict(clip=key, frame=frame, boxes=boxes, split=split))
            archive.write(src, f"yolo/images/{split}/{stem}.jpg")
            archive.writestr(f"yolo/labels/{split}/{stem}.txt", "".join(yolo_line(m, w, h) for m in boxes))
            counts["frames"] += 1


def export(root: Path, clips: list[dict]) -> dict:
    counts = dict(damage=0, reject=0, train=0, val=0, frames=0)
    manifest, reviews = [], []
    if len({c["id"] for c in clips}) != len(clips):
        raise ValueError("录像重复")
    with tempfile.TemporaryDirectory(dir=root) as work:
        dest = Path(work) / "dataset_v4.zip"
        with ZipFile(dest, "w") as archive:
            archive.writestr("yolo/data.yaml", YAML)
            rows = {split: legacy(root / "dataset_v3", archive, split) for split in ("train","val")}
            for clip in clips:
                add_clip(root, archive, clip, rows, counts, manifest, reviews)
            if not manifest and not reviews:
                raise ValueError("没有已确认标注")
            for split, items in rows.items():
                text = io.StringIO()
                writer = csv.DictWriter(text, fieldnames=FIELDS, delimiter="\t", lineterminator="\n")
                writer.writeheader()
                writer.writerows(items)
                archive.writestr(f"ocr/labels_{split}.tsv", text.getvalue())
            archive.writestr("manifest.json", json.dumps(dict(version=4, obs=counts, samples=manifest, detectionFrames=reviews), indent=2))
        os.replace(dest, root / dest.name)
    return counts


if __name__ == "__main__":
    print(json.dumps(export(Path(sys.argv[1]), json.load(sys.stdin))))
