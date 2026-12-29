#!/usr/bin/env python3
"""Train a v6 detector on a reproducible subset of the v5 export. OCR stays separate."""
from __future__ import annotations

import argparse
import hashlib
import json
import random
import re
import shutil
from pathlib import Path
from zipfile import ZipFile

KINDS = ("different", "same_color", "same_value", "scale")
NAMES = {0: "damage", 1: "non_damage"}


def sample(archive: ZipFile, *, old_count=192, per_kind=45):
    """Keep the OBS clip split and mix in equal quotas of overlap scenarios."""
    frames = json.loads(archive.read("manifest.json"))["detectionFrames"]
    obs = {"train": [], "val": []}
    sources = {"train": set(), "val": set()}
    for row in frames:
        clip, split, frame = row["clip"], row["split"], row["frame"]
        if not re.fullmatch("[a-f0-9]{20}", clip) or not isinstance(frame, int) or frame < 0:
            raise ValueError("Invalid OBS clip or frame")
        obs[split].append(f"obs_{clip}_{frame}.jpg")
        sources[split].add(clip)
    if not all(obs.values()) or sources["train"] & sources["val"]:
        raise ValueError("Need nonempty OBS splits with disjoint videos")

    synth = sorted(Path(n).name for n in archive.namelist() if re.fullmatch(r"yolo/images/train/train_\w+\.jpg", n))
    scenarios = {kind: [] for kind in KINDS}
    with archive.open("review/synthetic_v5.jsonl") as metadata:
        for line in metadata:
            row = json.loads(line)
            if not re.fullmatch(r"mix5_\d+", row["stem"]):
                raise ValueError("Invalid synthetic image name")
            if row["background"] in sources["val"]:
                raise ValueError("Synthetic background uses an OBS validation video")
            scenarios[row["kind"]].append(row["stem"] + ".jpg")

    rng = random.Random(202612)
    train = sorted(obs["train"]) + rng.sample(synth, old_count)
    for key in KINDS:
        train.extend(rng.sample(scenarios[key], per_kind))
    val = sorted(obs["val"])
    if len(set(train + val)) != len(train) + len(val):
        raise ValueError("Duplicate image in selected data")
    return {"train": train, "val": val}


def prepare(archive: ZipFile, out: Path, **sampling) -> Path:
    selected = sample(archive, **sampling)
    data = out.resolve() / "yolo"
    data.mkdir(parents=True, exist_ok=False)
    for split, images in selected.items():
        for folder, suffix in (("images", ".jpg"), ("labels", ".txt")):
            target = data / folder / split
            target.mkdir(parents=True)
            for image in images:
                name = Path(image).with_suffix(suffix).name
                with archive.open(f"yolo/{folder}/{split}/{name}") as src, (target / name).open("xb") as dest:
                    shutil.copyfileobj(src, dest)
        listing = "".join(f"./images/{split}/{name}\n" for name in images)
        (data / f"{split}.txt").write_text(listing, encoding="utf-8")
        digest = hashlib.sha256("".join(f"{p}\n" for p in images).encode()).hexdigest()
        print(f"{split} {len(images)} files, list SHA256 {digest}")
    yaml = data / "data.yaml"
    yaml.write_text("train: train.txt\nval: val.txt\nnames: " + json.dumps(list(NAMES.values())) + "\n")
    return yaml


def export(best: Path, out: Path):
    import numpy as np
    import onnxruntime as ort
    from ultralytics import YOLO

    model = YOLO(best)
    if model.names != NAMES:
        raise ValueError(f"Unexpected class order {model.names}")
    # FloatingDamageV2 performs NMS after decoding raw cx, cy, w, h and two scores.
    path = model.export(format="onnx", imgsz=960, opset=17, device="cpu", simplify=True, dynamic=False, nms=None)
    session = ort.InferenceSession(str(path), providers=["CPUExecutionProvider"])
    image = np.random.default_rng(6).random((1, 3, 960, 960), dtype=np.float32)
    pred = session.run(None, {session.get_inputs()[0].name: image})[0]
    if pred.shape != (1, 6, 18900) or not np.isfinite(pred).all():
        raise ValueError(f"Expected finite [1, 6, 18900] output, got {pred.shape}")
    dest = out / "floating_dmg_yolo_v6.onnx"
    shutil.copyfile(path, dest)
    print(dest, hashlib.sha256(dest.read_bytes()).hexdigest())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dataset", type=Path, required=True, help="dataset_v5.zip")
    parser.add_argument("--out", type=Path, required=True, help="New experiment directory")
    parser.add_argument("--base", type=Path, help="Local Ultralytics detector .pt, e.g. yolo11s.pt")
    parser.add_argument("--device", default="mps", help="mps, cpu, or CUDA device index")
    parser.add_argument("--prepare-only", action="store_true")
    args = parser.parse_args()
    if not args.prepare_only and (not args.base or not args.base.is_file() or args.base.suffix != ".pt"):
        parser.error("Provide a local .pt checkpoint with --base")
    out = args.out.resolve()
    if out.exists():
        parser.error("--out already exists, choose a fresh directory")
    with ZipFile(args.dataset) as archive:
        data = prepare(archive, out)
    if args.prepare_only:
        return

    from ultralytics import YOLO

    model = YOLO(args.base.resolve())
    model.train(
        data=str(data), project=str(out), name="train", exist_ok=False, device=args.device,
        imgsz=960, batch=8, workers=0, epochs=12, patience=5, freeze=10,
        optimizer="AdamW", lr0=.0015, lrf=.12, warmup_epochs=1., warmup_bias_lr=.0015, cos_lr=True,
        fliplr=0., flipud=0., degrees=1.5, translate=.07, scale=.25, mosaic=.08, close_mosaic=3,
        hsv_h=.008, hsv_s=.18, hsv_v=.23, amp=False, seed=2026, plots=False, verbose=False, save=True,
    )
    export(model.trainer.best, out)


if __name__ == "__main__":
    main()
