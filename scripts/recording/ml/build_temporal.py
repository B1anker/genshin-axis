"""Replay labelled OBS windows with the same detector and reader as combat_vision."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import csv
import hashlib
import io
import json
from pathlib import Path
import sys
import threading
import zipfile

import av
import cv2

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from combat_vision import damage_crop
from floating import ROI_X0, ROI_Y0, ROI_X1, ROI_Y1, FloatingDamageV2
from obs_keys import _is_cyan_pressed, _sample_key_bgr


def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def reviewed_images(review, anchors):
    events = set(zip(review.get("representativeFrames", []), map(str, review.get("damageSequence", []))))
    return [a["image"] for a in anchors if a["clip"] == review.get("clip")
            and (a["frame"], a["text"]) in events and a["element"] == review.get("element")]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("archive", "videos", "out", "yolo", "ocr"):
        parser.add_argument("--" + name, required=True, type=Path)
    parser.add_argument("--hud", required=True, type=Path, nargs="+")
    parser.add_argument("--jobs", type=int, default=3)
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    cv2.setNumThreads(1)
    with zipfile.ZipFile(args.archive) as z:
        samples = json.loads(z.read("manifest.json"))["samples"]
        review = json.loads(z.read("review/vesna_v5.json")) if "review/vesna_v5.json" in z.namelist() else {}
        labels = {}
        for split in ("train_mix", "val"):
            data = z.read(f"ocr/labels_{split}.tsv").decode("utf-8-sig")
            for row in csv.DictReader(io.StringIO(data), delimiter="\t"):
                labels[row["image"]] = row
    by_clip = {}
    for s in samples:
        label = labels[s["image"]]
        if label["is_reject"] == "0":
            by_clip.setdefault(s["clip"], []).append({**s, "text": label["text"], "element": label["element"]})
    hud = {}
    for path in (p for root in args.hud for p in root.rglob("vision.json")):
        doc = json.loads(path.read_text())
        name = Path(doc["meta"]["video"]).name
        if doc.get("hud_nn"):
            current = {k: doc["hud_nn"].get(k, []) for k in ("casts", "stretches", "party_reads")}
            if name in hud and hud[name] != current:
                raise ValueError(f"Conflicting HUD results for {name}")
            hud[name] = current
    versions = {k: digest(getattr(args, k)) for k in ("yolo", "ocr", "archive")}
    local = threading.local()

    def extract(video):
        clip = digest(video)[:20]
        if clip not in by_clip:
            return None
        anchors = by_clip[clip]
        output = args.out / (clip + ".json")
        if video.name not in hud:
            raise ValueError(f"Missing HUD results for {video.name}")
        if output.exists():
            cached = json.loads(output.read_text())
            if cached["versions"] == versions:
                cached.update(hud=hud[video.name], video=video.name, reviewed_burst=reviewed_images(review, anchors))
                output.write_text(json.dumps(cached, ensure_ascii=False))
                return clip
        if not hasattr(local, "model"):
            local.model = FloatingDamageV2(args.yolo, args.ocr, threads=3)
        model = local.model
        splits = {a["split"] for a in anchors}
        if len(splits) != 1:
            raise ValueError(f"video appears in two splits: {video.name}")
        wanted = {a["frame"] + offset for a in anchors for offset in range(-12, 13, 2)}
        frames = []
        keys = []
        end = max(wanted)
        with av.open(str(video)) as container:
            stream = container.streams.video[0]
            stream.codec_context.thread_count = 3
            stream.codec_context.thread_type = "AUTO"
            for i, frame in enumerate(container.decode(stream)):
                if i > end:
                    break
                if i not in wanted and i % 2:
                    continue
                img = frame.to_ndarray(format="bgr24")
                if _is_cyan_pressed(_sample_key_bgr(img, "E")):
                    keys.append(round(frame.time, 6))
                if i not in wanted:
                    continue
                h, w = img.shape[:2]
                roi = img[round(h*ROI_Y0):round(h*ROI_Y1), round(w*ROI_X0):round(w*ROI_X1)]
                dets, _ = model.detect(roi)
                obs = []
                for d in dets:
                    text, conf, reject, element, style = model.read_crop(damage_crop(roi, d["bbox"]))
                    if not reject:
                        obs.append([d["bbox"], text, element, style, float(conf), float(d["det_conf"])])
                frames.append([i, round(frame.time, 6), obs])
        doc = dict(clip=clip, video=video.name, versions=versions, anchors=anchors, frames=frames,
                   reviewed_burst=reviewed_images(review, anchors),
                   hud=hud[video.name], keys=keys, split=splits.pop())
        output.write_text(json.dumps(doc, ensure_ascii=False))
        print(video.name, clip, len(anchors), len(frames), flush=True)
        return clip

    with ThreadPoolExecutor(args.jobs) as pool:
        done = set(pool.map(extract, sorted(args.videos.glob("*.mp4"), reverse=True)))
    if by_clip.keys() - done:
        raise ValueError(f"Missing recordings: {by_clip.keys() - done}")


if __name__ == "__main__":
    main()
