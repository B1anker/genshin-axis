#!/usr/bin/env python3
"""Head-to-head benchmark: Neural HUD ONNX (scripts/recording/hud_nn.py) vs Rule-Based ocr.py + hud.ts.

Evaluates on:
1. Temporal Val (unseen tail of 2K clips) and Gold OBS Val (`obs_val`)
2. Zero-Shot Unseen-Video & Unseen-Character Test (`test`)
3. Simulated 720p YUV420 + JPEG degradation stress test and optional real ffmpeg 720p video
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
from pathlib import Path

import cv2
import numpy as np

REC_DIR = Path(__file__).resolve().parent.parent
REPO_ROOT = REC_DIR.parent.parent
sys.path.insert(0, str(REC_DIR))
from hud_nn import DEFAULT_HUD_ENCODER_ONNX, DEFAULT_HUD_TEMPORAL_ONNX, NeuralHudExtractor  # noqa: E402


def yuv420_roundtrip(img_bgr: np.ndarray) -> np.ndarray:
    h, w = img_bgr.shape[:2]
    eh, ew = h - (h % 2), w - (w % 2)
    yuv = cv2.cvtColor(img_bgr[:eh, :ew], cv2.COLOR_BGR2YUV_I420)
    rec = cv2.cvtColor(yuv, cv2.COLOR_YUV2BGR_I420)
    if eh == h and ew == w:
        return rec
    out = img_bgr.copy()
    out[:eh, :ew] = rec
    return out


def degrade_720p(img: np.ndarray) -> np.ndarray:
    h, w = img.shape[:2]
    sw = max(8, (int(round(w * 0.62)) // 2) * 2)
    sh = max(8, (int(round(h * 0.62)) // 2) * 2)
    out = cv2.resize(img, (sw, sh), interpolation=cv2.INTER_AREA)
    out = yuv420_roundtrip(out)
    out = cv2.resize(out, (w, h), interpolation=cv2.INTER_LINEAR)
    _, enc = cv2.imencode(".jpg", out, [cv2.IMWRITE_JPEG_QUALITY, 45])
    return cv2.imdecode(enc, cv2.IMREAD_COLOR)


def match_events_pts(preds: list[float], gts: list[float], tol_sec: float = 0.18) -> tuple[int, int, int, float]:
    used = set()
    tp = 0
    errs = []
    for p in preds:
        best_j, best_d = None, tol_sec + 1.0
        for j, g in enumerate(gts):
            if j in used:
                continue
            d = abs(p - g)
            if d <= tol_sec and d < best_d:
                best_j, best_d = j, d
        if best_j is not None:
            used.add(best_j)
            tp += 1
            errs.append(best_d)
    fp = len(preds) - tp
    fn = len(gts) - tp
    mae = float(np.mean(errs)) if errs else 0.0
    return tp, fp, fn, mae


def match_events(preds: list[int], gts: list[int], tol: int = 4) -> tuple[int, int, int, float]:
    used = set()
    tp = 0
    errs = []
    for p in preds:
        best_j, best_d = None, tol + 1
        for j, g in enumerate(gts):
            if j in used:
                continue
            d = abs(p - g)
            if d <= tol and d < best_d:
                best_j, best_d = j, d
        if best_j is not None:
            used.add(best_j)
            tp += 1
            errs.append(best_d)
    fp = len(preds) - tp
    fn = len(gts) - tp
    mae = float(np.mean(errs)) if errs else 0.0
    return tp, fp, fn, mae


def load_rule_based_preds(hud_jsonl_map: dict[str, str]) -> dict[str, dict]:
    if not hud_jsonl_map:
        return {}
    js = f"""
import {{ readFileSync }} from "node:fs";
import {{ gunzipSync }} from "node:zlib";
import {{ knownNames, parseFrames }} from {json.dumps(str(REPO_ROOT / "scripts/read-log.ts"))};
import {{ readHud }} from {json.dumps(str(REPO_ROOT / "scripts/recording/hud.ts"))};

const map = JSON.parse(process.argv[1]);
const known = knownNames();
const out = {{}};
for (const [key, hp] of Object.entries(map)) {{
  const raw = hp.endsWith(".gz") ? gunzipSync(readFileSync(hp)).toString("utf8") : readFileSync(hp, "utf8");
  const {{ hud }} = parseFrames(raw);
  const res = readHud(hud, known);
  out[key] = {{
    e_frames: res.casts.filter((c) => c.action === "E" && c.status === "observed").map((c) => c.frame),
    q_frames: res.casts.filter((c) => c.action === "Q" && c.status === "observed").map((c) => c.frame),
    unsure: res.casts.filter((c) => c.status === "unsure").length,
  }};
}}
console.log(JSON.stringify(out));
"""
    proc = subprocess.run(["bun", "-e", js, json.dumps(hud_jsonl_map)], capture_output=True, text=True, check=True)
    return json.loads(proc.stdout)


def eval_nn_on_clip(
    ext: NeuralHudExtractor,
    data_root: Path,
    clip_meta: dict,
    mode: str,
    thresh_e: float | None,
    thresh_q: float | None,
):
    frames = clip_meta["frames"]
    s0 = clip_meta["val_start"] if clip_meta["split"] == "trainval" else 0
    sub = frames[s0:]
    e_l, q_l, s_l = [], [], []
    for fr in sub:
        tile = cv2.imread(str(data_root / fr["image"]))
        ec = tile[16:112, 16:96]
        qc = tile[16:112, 144:224]
        sc = [
            tile[136:184, 16:112],
            tile[136:184, 144:240],
            tile[200:248, 16:112],
            tile[200:248, 144:240],
        ]
        if mode == "720p":
            ec = degrade_720p(ec)
            qc = degrade_720p(qc)
            sc = [degrade_720p(x) for x in sc]
        e_l.append(ec.transpose(2, 0, 1))
        q_l.append(qc.transpose(2, 0, 1))
        s_l.append(np.stack([x.transpose(2, 0, 1) for x in sc], axis=0))

    enc_out = ext.encode_frames(e_l, q_l, s_l)
    seq = ext.infer_sequence(enc_out)

    gt_slots = np.array([f["active_slot"] for f in sub], dtype=np.int64)
    slot_ok = int((seq["active_slot"] == gt_slots).sum())
    slot_tot = len(sub)

    e_dec, q_dec = ext.decode_events(seq, thresh_e=thresh_e, thresh_q=thresh_q)
    epreds = [p + s0 for p, _ in e_dec]
    qpreds = [p + s0 for p, _ in q_dec]
    egts = [x["seq_idx"] for x in clip_meta["e_casts"] if x["seq_idx"] >= s0]
    qgts = [x["seq_idx"] for x in clip_meta["q_casts"] if x["seq_idx"] >= s0]

    e_res = match_events(epreds, egts, tol=4)
    q_res = match_events(qpreds, qgts, tol=4)
    return slot_ok, slot_tot, e_res, q_res, epreds, egts, qpreds, qgts


def eval_real_720p_video(
    ext: NeuralHudExtractor,
    manifest: dict,
    clip_name: str,
    video_path: Path,
    rules_jsonl: Path | None,
    thresh_e: float | None,
    thresh_q: float | None,
) -> None:
    if not video_path.exists():
        return
    clip_meta = next((c for c in manifest["clips"] if c["clip"] == clip_name), None)
    if clip_meta is None:
        return
    frames = clip_meta["frames"]
    gt_e_pts = [frames[x["seq_idx"]]["pts"] for x in clip_meta["e_casts"]]
    gt_q_pts = [frames[x["seq_idx"]]["pts"] for x in clip_meta["q_casts"]]

    res = ext.extract_video(video_path, thresh_e=thresh_e, thresh_q=thresh_q, read_party_names=False)
    nn_e_pts = [c["pts"] for c in res["casts"] if c["action"] == "E"]
    nn_q_pts = [c["pts"] for c in res["casts"] if c["action"] == "Q"]
    er = match_events_pts(nn_e_pts, gt_e_pts, tol_sec=0.18)
    qr = match_events_pts(nn_q_pts, gt_q_pts, tol_sec=0.18)
    ef1 = 2 * er[0] / max(1, 2 * er[0] + er[1] + er[2])
    qf1 = 2 * qr[0] / max(1, 2 * qr[0] + qr[1] + qr[2])
    print(f"\n==================== REAL 720p ({video_path.name}, matched by pts) ====================")
    print(
        f"  >> NN real-720p ({res['meta']['elapsed_sec']}s, {res['meta']['fps_effective']} fps): "
        f"E F1={ef1:.4f} (TP={er[0]} FP={er[1]} FN={er[2]} MAE={er[3] * 1000:.0f}ms) | "
        f"Q F1={qf1:.4f} (TP={qr[0]} FP={qr[1]} FN={qr[2]} MAE={qr[3] * 1000:.0f}ms)"
    )
    if rules_jsonl and rules_jsonl.exists():
        js = f"""
import {{ readFileSync }} from "node:fs";
import {{ knownNames, parseFrames }} from {json.dumps(str(REPO_ROOT / "scripts/read-log.ts"))};
import {{ readHud }} from {json.dumps(str(REPO_ROOT / "scripts/recording/hud.ts"))};
const {{ hud }} = parseFrames(readFileSync(process.argv[1], "utf8"));
const res = readHud(hud, knownNames());
console.log(JSON.stringify({{
  e_pts: res.casts.filter((c) => c.action === "E" && c.status === "observed").map((c) => c.pts),
  q_pts: res.casts.filter((c) => c.action === "Q" && c.status === "observed").map((c) => c.pts),
  unsure: res.casts.filter((c) => c.status === "unsure").length,
}}));
"""
        rb = json.loads(subprocess.run(["bun", "-e", js, str(rules_jsonl)], capture_output=True, text=True, check=True).stdout)
        rer = match_events_pts(rb["e_pts"], gt_e_pts, tol_sec=0.18)
        rqr = match_events_pts(rb["q_pts"], gt_q_pts, tol_sec=0.18)
        ref1 = 2 * rer[0] / max(1, 2 * rer[0] + rer[1] + rer[2])
        rqf1 = 2 * rqr[0] / max(1, 2 * rqr[0] + rqr[1] + rqr[2])
        print(
            f"  >> Rules real-720p: "
            f"E F1={ref1:.4f} (TP={rer[0]} FP={rer[1]} FN={rer[2]} MAE={rer[3] * 1000:.0f}ms) | "
            f"Q F1={rqf1:.4f} (TP={rqr[0]} FP={rqr[1]} FN={rqr[2]} MAE={rqr[3] * 1000:.0f}ms) | unsure={rb['unsure']}"
        )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", type=Path, required=True)
    parser.add_argument("--encoder", type=Path, default=DEFAULT_HUD_ENCODER_ONNX)
    parser.add_argument("--temporal", type=Path, default=DEFAULT_HUD_TEMPORAL_ONNX)
    parser.add_argument("--data-root", type=Path, default=None)
    parser.add_argument("--hud-jsonl-map", type=Path, default=None, help="Optional JSON mapping clip -> hud-*.jsonl(.gz) for rules comparison")
    parser.add_argument("--real-720p-clip", type=str, default="neuvillette")
    parser.add_argument("--real-720p-video", type=Path, default=None)
    parser.add_argument("--real-720p-rules", type=Path, default=None)
    parser.add_argument("--thresh-e", type=float, default=None)
    parser.add_argument("--thresh-q", type=float, default=None)
    args = parser.parse_args()

    data_root = args.data_root if args.data_root else args.manifest.parent
    manifest = json.loads(args.manifest.read_text(encoding="utf-8"))
    jsonl_map = json.loads(args.hud_jsonl_map.read_text(encoding="utf-8")) if args.hud_jsonl_map else {}
    rules = load_rule_based_preds(jsonl_map)
    ext = NeuralHudExtractor(args.encoder, args.temporal)
    ver = "v3" if ext.is_v3 else ("v2" if ext.is_v2 else "v1")
    print(f"Loaded HUD extractor: version={ver}, th_e={args.thresh_e or ext.default_th_e}, th_q={args.thresh_q or ext.default_th_q}")

    splits_to_eval = [
        ("TEMPORAL VAL 2K (unseen tail)", "trainval", bool(rules)),
        ("ZERO-SHOT TEST 2K (unseen clips)", "test", bool(rules)),
    ]
    if any(c["split"] == "obs_val" for c in manifest["clips"]):
        splits_to_eval.insert(1, ("GOLD OBS VAL (held-out OBS clips)", "obs_val", False))

    for split_label, split_filter, has_rules in splits_to_eval:
        if not any(c["split"] == split_filter for c in manifest["clips"]):
            continue
        print(f"\n==================== {split_label} ====================")
        for mode in ("clean", "720p"):
            s_ok = s_tot = 0
            e_tp = e_fp = e_fn = q_tp = q_fp = q_fn = 0
            r_etp = r_efp = r_efn = r_qtp = r_qfp = r_qfn = r_uns = 0
            e_errs, q_errs = [], []
            for cm in manifest["clips"]:
                if cm["split"] != split_filter:
                    continue
                so, st, er, qr, ep, eg, qp, qg = eval_nn_on_clip(ext, data_root, cm, mode, args.thresh_e, args.thresh_q)
                s_ok += so
                s_tot += st
                e_tp += er[0]
                e_fp += er[1]
                e_fn += er[2]
                if er[0]:
                    e_errs.append(er[3])
                q_tp += qr[0]
                q_fp += qr[1]
                q_fn += qr[2]
                if qr[0]:
                    q_errs.append(qr[3])

                if mode == "clean" and has_rules and cm["clip"] in rules:
                    s0 = cm["val_start"] if cm["split"] == "trainval" else 0
                    i_list = [f["i"] for f in cm["frames"]]
                    to_seq = lambda orig_f: min(range(len(i_list)), key=lambda k: abs(i_list[k] - orig_f))
                    rb = rules[cm["clip"]]
                    re_s = [to_seq(f) for f in rb["e_frames"] if to_seq(f) >= s0]
                    rq_s = [to_seq(f) for f in rb["q_frames"] if to_seq(f) >= s0]
                    rer = match_events(re_s, eg, tol=4)
                    rqr = match_events(rq_s, qg, tol=4)
                    r_etp += rer[0]
                    r_efp += rer[1]
                    r_efn += rer[2]
                    r_qtp += rqr[0]
                    r_qfp += rqr[1]
                    r_qfn += rqr[2]
                    r_uns += rb["unsure"]
                    print(
                        f"  {cm['clip']:12s} | NN slot={so / st:.4f} E={er[0]}/{len(eg)}(fp={er[1]}) Q={qr[0]}/{len(qg)}(fp={qr[1]}) "
                        f"| Rules(2K) E={rer[0]}/{len(eg)}(fp={rer[1]}) Q={rqr[0]}/{len(qg)}(fp={rqr[1]})"
                    )
                elif mode == "clean":
                    print(
                        f"  {cm['clip']:12s} | NN slot={so / st:.4f} E={er[0]}/{len(eg)}(fp={er[1]},mae={er[3]:.2f}f) Q={qr[0]}/{len(qg)}(fp={qr[1]},mae={qr[3]:.2f}f)"
                    )

            ef1 = 2 * e_tp / max(1, 2 * e_tp + e_fp + e_fn)
            qf1 = 2 * q_tp / max(1, 2 * q_tp + q_fp + q_fn)
            print(
                f"  >> NN ({mode:5s}): SlotAcc={s_ok / max(1, s_tot):.4f} | "
                f"E F1={ef1:.4f} (TP={e_tp} FP={e_fp} FN={e_fn} MAE={np.mean(e_errs) if e_errs else 0:.2f}f) | "
                f"Q F1={qf1:.4f} (TP={q_tp} FP={q_fp} FN={q_fn} MAE={np.mean(q_errs) if q_errs else 0:.2f}f)"
            )
            if mode == "clean" and has_rules:
                ref1 = 2 * r_etp / max(1, 2 * r_etp + r_efp + r_efn)
                rqf1 = 2 * r_qtp / max(1, 2 * r_qtp + r_qfp + r_qfn)
                print(
                    f"  >> Rules(2K):   "
                    f"E F1={ref1:.4f} (TP={r_etp} FP={r_efp} FN={r_efn}) | "
                    f"Q F1={rqf1:.4f} (TP={r_qtp} FP={r_qfp} FN={r_qfn}) | clip_unsure={r_uns}"
                )

    if args.real_720p_video is not None:
        eval_real_720p_video(
            ext, manifest, args.real_720p_clip, args.real_720p_video, args.real_720p_rules, args.thresh_e, args.thresh_q
        )


if __name__ == "__main__":
    main()
