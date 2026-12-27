#!/usr/bin/env python3
"""Build gold-standard HUD v3 composite dataset + manifest_v3.json(.gz) from OBS key-overlay videos.

Key properties:
1. Physical keypress-anchored E & Q events via scripts/recording/obs_keys.py (zero background
   VFX false positives, numeric cooldown OCR verifies locked-CD spam rejections & captures
   exact per-frame `e_cd_val` countdowns).
2. Saves compact 256x256 JPEG composite HUD tiles containing ONLY E, Q, and 4 party slots
   (the bottom-left OBS key overlay is never included in any crop -> zero shortcut leakage).
3. Optionally merges an existing audited 2K manifest (`--old-manifest` + `--hud-jsonl-map`)
   while keeping zero-shot test clips untouched.
"""

from __future__ import annotations

import argparse
import gzip
import json
import sys
import time
from concurrent.futures import ProcessPoolExecutor, as_completed
from pathlib import Path

import av
import cv2
import numpy as np

REC_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REC_DIR))
from hud_nn import (  # noqa: E402
    DEFAULT_HUD_ENCODER_ONNX,
    DEFAULT_HUD_TEMPORAL_ONNX,
    E_CENTER,
    Q_CENTER,
    SLOT_X_CENTER,
    SLOT_YS,
    NeuralHudExtractor,
    cut_centered,
)
from obs_keys import extract_obs_hud_and_keys, has_obs_key_overlay  # noqa: E402

# Composite 256x256 tile geometry matching colab_train_hud_v3.ipynb bit-for-bit:
# E_SAVED=(224,196)->(128,112), Q_SAVED=(248,217)->(128,112), SLOT_SAVED=(149.333,298.667)->(64,128)
E_SAVED_1440 = (224.0, 196.0)
Q_SAVED_1440 = (248.0, 217.0)
SLOT_SAVED_1440 = (149.3333, 298.6667)


def build_composite_tile(img: np.ndarray, shift: int) -> np.ndarray:
    canvas = np.zeros((256, 256, 3), dtype=np.uint8)
    canvas[0:128, 0:112] = cut_centered(img, E_CENTER[0], E_CENTER[1], E_SAVED_1440[0], E_SAVED_1440[1], 128, 112)
    canvas[0:128, 128:240] = cut_centered(img, Q_CENTER[0], Q_CENTER[1], Q_SAVED_1440[0], Q_SAVED_1440[1], 128, 112)
    for k, (y0, y1, x0, x1) in enumerate(((128, 192, 0, 128), (128, 192, 128, 256), (192, 256, 0, 128), (192, 256, 128, 256))):
        canvas[y0:y1, x0:x1] = cut_centered(
            img, SLOT_X_CENTER, SLOT_YS[k] + shift, SLOT_SAVED_1440[0], SLOT_SAVED_1440[1], 64, 128
        )
    return canvas


def interpolate_numeric_cd_per_frame(
    n: int, pts: list[float], active_slot: np.ndarray, e_cd_prob: np.ndarray, casts: list[dict]
) -> tuple[np.ndarray, np.ndarray]:
    """Propagate known cast cooldown values forward along same-slot cooling spans."""
    e_cd_val = np.full(n, -1.0, dtype=np.float32)
    e_has_cd = (e_cd_prob > 0.5).astype(np.int8)

    for c in casts:
        if c["action"] != "E" or c.get("cooldown") is None:
            continue
        k0 = int(c["seq_idx"])
        cd0 = float(c["cooldown"])
        sl = int(c["slot"]) - 1
        t0 = pts[k0]
        for k in range(k0 + 2, n):
            rem = cd0 - (pts[k] - t0)
            if rem < 0.0:
                break
            if int(active_slot[k]) == sl:
                if e_cd_prob[k] > 0.35:
                    e_cd_val[k] = max(0.0, rem)
                    e_has_cd[k] = 1
                elif rem < 0.8:
                    break
    for k in range(n):
        if e_has_cd[k] == 0 and e_cd_prob[k] < 0.25:
            e_cd_val[k] = 0.0
    return e_cd_val, e_has_cd


def process_one_obs_video(args: tuple[str, str, str, str, str, bool]) -> dict | None:
    vpath_str, clip_id, out_root_str, enc_str, tmp_str, is_val = args
    vpath = Path(vpath_str)
    out_root = Path(out_root_str)
    t0 = time.time()
    if not has_obs_key_overlay(vpath):
        return None

    ext = NeuralHudExtractor(Path(enc_str), Path(tmp_str))
    res = extract_obs_hud_and_keys(vpath, hud_ext=ext, read_party_names=True, return_crops=True)
    dbg = res["_debug"]
    hud_fidxs = dbg["hud_fidxs"]
    hud_pts = dbg["hud_pts"]
    active = dbg["active_slot"]
    hid_p = dbg["hud_hidden_prob"]
    e_state = dbg["e_state"]
    q_state = dbg["q_state"]
    e_cd_p = dbg["e_cd"]
    q_cd_p = dbg["q_cd"]
    n = len(hud_fidxs)
    if n < 120:
        return None

    ev_pts = [c["pts"] for c in res["casts"]] + [a["pts"] for a in res["input_actions"]]
    if not ev_pts:
        return None
    t_lo = max(0.0, min(ev_pts) - 1.5)
    t_hi = min(hud_pts[-1], max(ev_pts) + 2.0)
    keep_idxs = [k for k, t in enumerate(hud_pts) if t_lo <= t <= t_hi]
    if len(keep_idxs) < 90:
        return None
    k_start, k_end = keep_idxs[0], keep_idxs[-1] + 1

    e_cd_val, e_has_cd_clean = interpolate_numeric_cd_per_frame(n, hud_pts, active, e_cd_p, res["casts"])

    shift = int(res["meta"]["partyShift"])
    clip_img_dir = out_root / "frames" / clip_id
    clip_img_dir.mkdir(parents=True, exist_ok=True)
    target_fidxs = {hud_fidxs[k]: k - k_start for k in range(k_start, k_end)}
    max_fidx = hud_fidxs[k_end - 1]

    with av.open(str(vpath)) as container:
        stream = container.streams.video[0]
        stream.codec_context.thread_type = "AUTO"
        for fidx, fr in enumerate(container.decode(stream)):
            if fidx > max_fidx:
                break
            rel_idx = target_fidxs.get(fidx)
            if rel_idx is None:
                continue
            img = fr.to_ndarray(format="bgr24")
            tile = build_composite_tile(img, shift)
            cv2.imwrite(str(clip_img_dir / f"f{rel_idx:05d}.jpg"), tile, [cv2.IMWRITE_JPEG_QUALITY, 82])

    # Clean 5-class e_state: 0=hidden, 1=gone, 2=ready, 3=cooling, 4=dark_locked
    frames_out = []
    for rel_i, k in enumerate(range(k_start, k_end)):
        is_hid = int(hid_p[k] > 0.5)
        sl = int(active[k])
        sv = 4 if is_hid else sl
        raw_es = int(e_state[k])
        if is_hid:
            es = 0
        elif e_has_cd_clean[k] == 1 and raw_es not in (1, 4):
            es = 3
        elif raw_es == 5:
            es = 2
        else:
            es = raw_es
        qs = 0 if is_hid else int(q_state[k])
        frames_out.append(
            {
                "seq": rel_i,
                "i": int(hud_fidxs[k]),
                "pts": float(hud_pts[k]),
                "image": f"frames/{clip_id}/f{rel_i:05d}.jpg",
                "active_slot": sl,
                "slot_vis": sv,
                "hud_hidden": is_hid,
                "e_state": es,
                "q_state": qs,
                "e_has_cd": int(e_has_cd_clean[k]) if not is_hid else 0,
                "e_cd_val": round(float(e_cd_val[k]), 2) if (not is_hid and e_cd_val[k] >= 0) else -1.0,
                "q_has_cd": int(q_cd_p[k] > 0.5) if not is_hid else 0,
            }
        )

    e_casts_out = []
    q_casts_out = []
    for c in res["casts"]:
        si = int(c["seq_idx"]) - k_start
        if not (0 <= si < len(frames_out)):
            continue
        item = {"seq_idx": si, "slot": int(c["slot"]), "pts": float(c["pts"]), "reason": c["reason"]}
        if c["action"] == "E":
            item["hold"] = bool(c.get("hold"))
            if c.get("cooldown") is not None:
                item["cooldown"] = float(c["cooldown"])
            e_casts_out.append(item)
        else:
            q_casts_out.append(item)

    taps_out = []
    for t in res["taps"]:
        si = min(range(len(frames_out)), key=lambda j: abs(frames_out[j]["i"] - t["frame"]))
        taps_out.append({"seq_idx": si, "slot": int(t["slot"])})

    split = "obs_val" if is_val else "obs_train"
    team_guess = []
    if res["party_reads"]:
        for slot_i in range(4):
            votes = [r[slot_i] for r in res["party_reads"] if len(r) > slot_i and r[slot_i].strip()]
            team_guess.append(max(set(votes), key=votes.count) if votes else "?")

    return {
        "clip": clip_id,
        "source_file": vpath.name,
        "source_type": "obs_gold",
        "split": split,
        "team": team_guess,
        "num_frames": len(frames_out),
        "train_end": len(frames_out) if split == "obs_train" else 0,
        "val_start": 0,
        "frames": frames_out,
        "e_casts": e_casts_out,
        "q_casts": q_casts_out,
        "taps": taps_out,
        "elapsed": round(time.time() - t0, 1),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--obs-dir", type=Path, required=True, help="Directory of OBS 9-key overlay .mp4 recordings")
    parser.add_argument("--out", type=Path, required=True, help="Output HUD v3 dataset directory")
    parser.add_argument("--encoder", type=Path, default=DEFAULT_HUD_ENCODER_ONNX)
    parser.add_argument("--temporal", type=Path, default=DEFAULT_HUD_TEMPORAL_ONNX)
    parser.add_argument("--old-manifest", type=Path, default=None, help="Optional audited 2K manifest JSON to merge")
    parser.add_argument("--hud-jsonl-map", type=Path, default=None, help="Optional JSON mapping clip -> hud-*.jsonl(.gz)")
    parser.add_argument("--val-names", nargs="*", default=[], help="OBS filenames held out as obs_val")
    parser.add_argument("--exclude-names", nargs="*", default=[], help="OBS filenames excluded to prevent character leakage")
    parser.add_argument("--min-sec", type=float, default=18.0, help="Skip OBS clips shorter than this duration")
    parser.add_argument("--workers", type=int, default=2)
    args = parser.parse_args()

    t0 = time.time()
    out_root: Path = args.out
    out_root.mkdir(parents=True, exist_ok=True)
    (out_root / "frames").mkdir(parents=True, exist_ok=True)
    val_set = set(args.val_names)
    excl_set = set(args.exclude_names)

    obs_files = sorted(p for p in args.obs_dir.glob("*.mp4") if p.name not in excl_set)
    jobs: list[tuple[str, str, str, str, str, bool]] = []
    for idx, p in enumerate(obs_files):
        with av.open(str(p)) as box:
            s = box.streams.video[0]
            dur = float(s.duration * s.time_base) if s.duration else (box.duration or 0) / av.time_base
        if dur < args.min_sec and p.name not in val_set:
            print(f"[skip <{args.min_sec:.0f}s] {p.name} ({dur:.1f}s)")
            continue
        cid = f"obs_{idx:03d}_{p.stem.replace(' ', '_').replace('-', '')[-12:]}"
        jobs.append((str(p), cid, str(out_root), str(args.encoder), str(args.temporal), p.name in val_set))

    print(f"Processing {len(jobs)} OBS recordings with {args.workers} workers...")
    obs_clips: list[dict] = []
    with ProcessPoolExecutor(max_workers=max(1, args.workers)) as pool:
        futs = {pool.submit(process_one_obs_video, j): j for j in jobs}
        for fut in as_completed(futs):
            j = futs[fut]
            res = fut.result()
            if res is None:
                print(f"  [skip] {Path(j[0]).name}")
                continue
            obs_clips.append(res)
            print(
                f"  [OK {res['elapsed']:4.1f}s] {res['clip']:16s} ({res['split']:9s}) "
                f"frames={res['num_frames']:4d} E={len(res['e_casts']):2d} Q={len(res['q_casts']):2d} "
                f"team={'/'.join(res['team'])}",
                flush=True,
            )
    obs_clips.sort(key=lambda c: c["clip"])

    all_clips: list[dict] = []
    if args.old_manifest is not None:
        old_root = args.old_manifest.parent
        old_m = json.loads(args.old_manifest.read_text(encoding="utf-8"))
        jsonl_map: dict[str, str] = json.loads(args.hud_jsonl_map.read_text(encoding="utf-8")) if args.hud_jsonl_map else {}
        for c in old_m["clips"]:
            cname = c["clip"]
            src_dir = old_root / "frames" / cname
            dst_dir = out_root / "frames" / cname
            if src_dir.exists() and not dst_dir.exists():
                dst_dir.symlink_to(src_dir.resolve())
            cd_by_i: dict[int, float] = {}
            if cname in jsonl_map and Path(jsonl_map[cname]).exists():
                hp = Path(jsonl_map[cname])
                raw_lines = (gzip.open(hp, "rt", encoding="utf-8") if hp.suffix == ".gz" else hp.open("rt", encoding="utf-8")).read().splitlines()
                for line in raw_lines:
                    if not line.strip():
                        continue
                    obj = json.loads(line)
                    if obj.get("type") == "frame":
                        cd_v = (obj.get("hud") or {}).get("e", {}).get("cd")
                        if isinstance(cd_v, (int, float)) and 0.05 <= float(cd_v) <= 45.0:
                            cd_by_i[int(obj["i"])] = float(cd_v)
            frames_out = []
            for idx, fr in enumerate(c["frames"]):
                is_hid = int(fr["hud_hidden"])
                raw_es = int(fr["e_state"])
                es = 2 if raw_es == 5 else raw_es
                cdv = cd_by_i.get(int(fr["i"]), -1.0)
                if not is_hid and int(fr["e_has_cd"]) == 0:
                    cdv = 0.0
                frames_out.append(
                    {
                        "seq": idx,
                        "i": int(fr["i"]),
                        "pts": float(fr["pts"]),
                        "image": fr["image"],
                        "active_slot": int(fr["active_slot"]),
                        "slot_vis": int(fr["slot_vis"]),
                        "hud_hidden": is_hid,
                        "e_state": es,
                        "q_state": int(fr["q_state"]),
                        "e_has_cd": int(fr["e_has_cd"]),
                        "e_cd_val": round(float(cdv), 2) if (not is_hid and cdv >= 0) else -1.0,
                        "q_has_cd": int(fr["q_has_cd"]),
                    }
                )
            all_clips.append(
                {
                    "clip": cname,
                    "source_file": cname,
                    "source_type": "2k_audited",
                    "split": c["split"],
                    "num_frames": c["num_frames"],
                    "train_end": c["train_end"],
                    "val_start": c["val_start"],
                    "frames": frames_out,
                    "e_casts": c["e_casts"],
                    "q_casts": c["q_casts"],
                    "taps": c["taps"],
                }
            )

    all_clips.extend(obs_clips)

    tr_f = tr_e = tr_q = ov_f = ov_e = ov_q = v2k_f = v2k_e = v2k_q = ts_f = ts_e = ts_q = 0
    for c in all_clips:
        sp = c["split"]
        if sp == "obs_train":
            tr_f += c["num_frames"]
            tr_e += len(c["e_casts"])
            tr_q += len(c["q_casts"])
        elif sp == "trainval":
            te, vs = c["train_end"], c["val_start"]
            tr_f += te
            tr_e += sum(1 for x in c["e_casts"] if x["seq_idx"] < te)
            tr_q += sum(1 for x in c["q_casts"] if x["seq_idx"] < te)
            v2k_f += c["num_frames"] - vs
            v2k_e += sum(1 for x in c["e_casts"] if x["seq_idx"] >= vs)
            v2k_q += sum(1 for x in c["q_casts"] if x["seq_idx"] >= vs)
        elif sp == "obs_val":
            ov_f += c["num_frames"]
            ov_e += len(c["e_casts"])
            ov_q += len(c["q_casts"])
        elif sp == "test":
            ts_f += c["num_frames"]
            ts_e += len(c["e_casts"])
            ts_q += len(c["q_casts"])

    summary = {
        "total_clips": len(all_clips),
        "obs_clips": len(obs_clips),
        "train": {"frames": tr_f, "e_casts": tr_e, "q_casts": tr_q},
        "val_2k": {"frames": v2k_f, "e_casts": v2k_e, "q_casts": v2k_q},
        "val_obs": {"frames": ov_f, "e_casts": ov_e, "q_casts": ov_q},
        "zero_shot_test": {"frames": ts_f, "e_casts": ts_e, "q_casts": ts_q},
    }
    manifest = {"summary": summary, "clips": all_clips}
    (out_root / "manifest_v3.json").write_text(json.dumps(manifest, ensure_ascii=False), encoding="utf-8")
    with gzip.open(out_root / "manifest_v3.json.gz", "wt", encoding="utf-8") as gz:
        json.dump(manifest, gz, ensure_ascii=False)

    print(f"\nDONE in {time.time() - t0:.1f}s! Summary:")
    print(json.dumps(summary, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
