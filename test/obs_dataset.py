"""Offline scanner and export regression using temporary images without trained weights."""
import csv
import io
import json
import sys
import tempfile
from pathlib import Path
from zipfile import ZipFile

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts/recording/ml'))
from train_v6 import KINDS, prepare, sample
from export_v4 import export
from scan_v4 import candidate, frame_boxes
from floating import Observation, Track
from mine_obs_cases import CHALLENGE_CLIP, bursts, select, training_frames

manifest = dict(samples=[dict(clip="a", frame=8, split="train"), dict(clip="b", frame=0, split="val")],
                detectionFrames=[dict(clip="a", frame=16, split="train"),
                                 dict(clip=CHALLENGE_CLIP, frame=8, split="train")])
assert training_frames(manifest) == {"a": {8, 16}}
manifest["samples"].append(dict(clip="a", frame=32, split="val"))
try:
    training_frames(manifest)
except ValueError:
    pass
else:
    raise AssertionError("Mixed splits must be rejected")

samples = [dict(frame=i * 8, text="117318", element="pyro", box=[0, 0, 160, h])
           for i, h in enumerate([48, 46, 148, 77])]
meta = dict(id="a", stride=8, times=[0, .13, .27, .4],
            tracks=[dict(text="117318", element="pyro", samples=part) for part in (samples[:2], samples[2:])])
burst, = bursts(meta, set())
assert burst["frame"] == 16 and burst["frames"] == [0, 8, 16, 24]
assert not list(bursts(meta, {8}))
near = dict(burst, kind="edge", time=.5)
far = dict(near, time=2.)
assert select([near, far, burst], dict(burst=1, edge=2)) == [burst, far]

box = [20, 10, 60, 30]
track = Track(1, [Observation(i*8, i/8, tuple(box), el, .93, "1738", .99)
                  for i, el in enumerate(["hydro", "anemo", "hydro"])])
row = candidate(track, [dict(firstFrame=2, damage=1738, status="unmatched")], 8)
assert row["votes"] == {"anemo": 1, "hydro": 2}
assert row["flags"] == ["conflict", "unmatched"]

predicted = frame_boxes([dict(bbox=box, det_conf=.91)],
                        [dict(bbox=[30,40,70,60], det_conf=.85)])
assert [d["kind"] for d in predicted] == ["damage", "reject"]
assert predicted[1]["score"] == .85

with tempfile.TemporaryDirectory() as tmp:
    root = Path(tmp)
    base = root / "dataset_v3"
    clips = []
    for i, split in enumerate(["train", "val"]):
        key = str(i) * 20
        for p in (f"ocr/images/{split}", f"yolo/images/{split}", f"yolo/labels/{split}"):
            (base / p).mkdir(parents=True)
        directory = root / "obs_v4" / key
        directory.mkdir(parents=True)
        image = np.zeros((80, 100, 3), np.uint8)
        for p in (directory / "8.jpg", base / f"yolo/images/{split}/0.jpg", base / f"ocr/images/{split}/0.png"):
            assert cv2.imwrite(str(p), image)
        (base / f"yolo/labels/{split}/0.txt").write_text("0 0.5 0.5 0.5 0.5\n")
        (base / f"ocr/labels_{split}.tsv").write_text(
            "image\ttext\telement\tstyle\tis_reject\tclip\n"
            f"images/{split}/0.png\t123\tpyro\tnormal\t0\tlegacy\n"
            f"images/{split}/excluded.png\tX\tother\tnone\t1\tobs_old\n")
        marks = [dict(id="1", kind="damage", frame=8, box=box, text="1738", element="anemo", style="normal"),
                 dict(id="2", kind="reject", frame=8, box=[30,40,70,60]),
                 dict(id="3", kind="skip", frame=16)]
        clips.append(dict(id=key, marks=marks, split=split, frames=[dict(frame=8,boxes=predicted)] if i == 0 else []))
    assert export(root, clips) == dict(damage=2, reject=2, train=2, val=2, frames=1)
    with ZipFile(root / "dataset_v4.zip") as archive:
        manifest = json.loads(archive.read("manifest.json"))
        assert len(manifest["samples"]) == 4
        train, val = (c["id"] for c in clips)
        for c in clips:
            rows = list(csv.DictReader(io.StringIO(archive.read(f"ocr/labels_{c['split']}.tsv").decode()), delimiter="\t"))
            assert [r["text"] for r in rows] == ["123","1738","X"]
            assert rows[1]["element"] == "anemo" and rows[2]["is_reject"] == "1"
            assert rows[1]["clip"] == "obs_"+c["id"]
            png = np.frombuffer(archive.read("ocr/"+rows[1]["image"]), dtype=np.uint8)
            assert cv2.imdecode(png, cv2.IMREAD_COLOR).shape == (28, 52, 3)
        assert f"yolo/images/val/obs_{val}_8.jpg" not in archive.namelist()
        lines = archive.read(f"yolo/labels/train/obs_{train}_8.txt").decode().splitlines()
        assert list(map(float,lines[0].split())) == [0,.4,.25,.4,.25]
        assert lines[1].startswith("1 ")

    # A YOLO-only review need not invent OCR crops. Reviewed empty images get an empty txt.
    clips[0]["marks"] = []
    clips[1]["marks"] = []
    clips[1]["frames"] = [dict(frame=8, boxes=[])]
    assert export(root, clips) == dict(damage=0, reject=0, train=0, val=0, frames=2)
    with ZipFile(root / "dataset_v4.zip") as archive:
        manifest = json.loads(archive.read("manifest.json"))
        assert manifest["samples"] == [] and len(manifest["detectionFrames"]) == 2
        assert archive.read(f"yolo/labels/val/obs_{val}_8.txt") == b""
        assert len(archive.read(f"yolo/labels/train/obs_{train}_8.txt").splitlines()) == 2

# Rebuild a tiny v6 detector subset without importing training dependencies.
with tempfile.TemporaryDirectory() as tmp:
    root = Path(tmp)
    def build_test_zip(val_clip, background):
        with ZipFile(root / "v5.zip", "w") as z:
            frames = [dict(clip="a" * 20, split="train", frame=1), dict(clip=val_clip, split="val", frame=2)]
            z.writestr("manifest.json", json.dumps(dict(detectionFrames=frames)))
            mixes = [dict(stem=f"mix5_{i}", background=background, kind=k) for i, k in enumerate(KINDS)]
            z.writestr("review/synthetic_v5.jsonl", "".join(json.dumps(r) + "\n" for r in mixes))
            names = [("train", "train_1")] + [("train", r["stem"]) for r in mixes]
            names += [(r["split"], f"obs_{r['clip']}_{r['frame']}") for r in frames]
            for split, stem in names:
                z.writestr(f"yolo/images/{split}/{stem}.jpg", b"sample")
                z.writestr(f"yolo/labels/{split}/{stem}.txt", b"0 .5 .5 .1 .1")
    build_test_zip("b" * 20, "a" * 20)
    with ZipFile(root / "v5.zip") as z:
        data = prepare(z, root, old_count=1, per_kind=1).parent
        assert len((data / "train.txt").read_text().splitlines()) == 6
        assert (data / "val.txt").read_text().strip() == "./images/val/obs_" + "b" * 20 + "_2.jpg"
        assert len(list((data / "labels/train").glob("*.txt"))) == 6
    for val_clip, background in [("a" * 20, "c" * 20), ("b" * 20, "b" * 20)]:
        build_test_zip(val_clip, background)
        with ZipFile(root / "v5.zip") as z:
            try:
                sample(z, old_count=1, per_kind=1)
            except ValueError as err:
                assert "video" in str(err)
            else:
                raise AssertionError("Validation clip leaked into detector training")
