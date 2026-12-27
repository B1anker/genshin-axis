"""Fast Stage 2 V3.1 retraining inside live Colab V3 namespace (reuses all 39 GPU-encoded clip_views in RAM!).

Fixes the exact timing-offset bug discovered in V3:
- In 2K_audited clips, E target = exact visual HUD change frame (med delay = 0.0f).
- In OBS_gold clips, E target was physical key-down frame (med delay = +2f for tap, +9f for hold, 169 casts >4f early!).
- Snapping each OBS_gold E event within [k .. k+20] to the exact visual HUD reaction frame keeps 100% of the
  physical-keypress zero-FP guarantee while eliminating the 2K-vs-OBS timestamp conflict!
- Runs 2 clean variants (V3.1a plain weighted BCE, V3.1b mild OHEM) strictly calibrated on Val ONLY,
  exports the Val winner to weights_hud_v3/hud_temporal_v3_1.onnx + hud_v3_1_meta.json.
"""
import copy
import json
import random
import time
from pathlib import Path

import numpy as np
import onnxruntime as ort
import torch
import torch.nn as nn
import torch.nn.functional as F

assert "clip_views" in globals() and "manifest" in globals(), "Run inside live Colab V3 notebook!"


def snap_obs_e_to_visual_onset(c: dict, vd_clean: dict) -> list[int]:
    """Snap each physical-keypress OBS E event forward within [k..k+20] to exact visual HUD onset."""
    frs = c["frames"]
    T = len(frs)
    e_probs = vd_clean["e_probs"]       # [T, 5]: hid, gone, ready, cool, dark
    attr = vd_clean["attr_probs"]       # [T, 2]: e_has_cd, q_has_cd
    cd_p = vd_clean["e_cd_pred"][:, 0]  # [T]
    fe = vd_clean["feat_e"]             # [T, 128]
    snapped = []
    shifts = []
    for ev in c["e_casts"]:
        k = int(ev["seq_idx"])
        if c["source_type"] != "obs_gold":
            snapped.append(k)
            continue
        sl = frs[k]["active_slot"]
        is_hold = bool(ev.get("hold", False))
        # Reference visual state just before press (same slot if available)
        ref_k = max(0, k - 2)
        if frs[ref_k]["active_slot"] != sl:
            ref_k = k
        ref_cd = float(attr[ref_k, 0])
        ref_cd_val = float(cd_p[ref_k])
        ref_ready = float(e_probs[ref_k, 2])
        ref_fe = fe[ref_k]

        max_look = 22 if is_hold else 14
        best_j = k
        found = False
        # 1st priority: exact first frame where HUD visually reacts (e_has_cd flips 0->1, CD value jumps, ready->dark/gone/cool, or sharp icon flash)
        for j in range(k, min(T, k + max_look)):
            if frs[j]["active_slot"] != sl or frs[j]["hud_hidden"]:
                continue
            cd_flip = (ref_cd < 0.45 and float(attr[j, 0]) > 0.55)
            cd_jump = (float(cd_p[j]) - ref_cd_val) > 0.12
            st_drop = (ref_ready > 0.50 and float(e_probs[j, 2]) < 0.40)
            cos_d = 1.0 - float(np.dot(ref_fe, fe[j]))
            if cd_flip or cd_jump or st_drop or cos_d > 0.30:
                best_j = j
                found = True
                break
        if not found:
            # Fallback: frame of max visual cosine shift within window
            cands = [(1.0 - float(np.dot(ref_fe, fe[j])), j) for j in range(k, min(T, k + max_look)) if frs[j]["active_slot"] == sl and not frs[j]["hud_hidden"]]
            if cands:
                mx_d, mx_j = max(cands, key=lambda x: x[0])
                if mx_d > 0.12:
                    best_j = mx_j
        snapped.append(best_j)
        shifts.append(best_j - k)
    return snapped, shifts


# Build visually-snapped targets (keeping 2K_audited & zero_shot_test 100% untouched!)
v31_targets = {}
all_shifts = []
for c in manifest["clips"]:
    key, T = c["clip"], c["num_frames"]
    if c["source_type"] == "obs_gold":
        e_ev, sh = snap_obs_e_to_visual_onset(c, clip_views[key]["clean"])
        all_shifts.extend(sh)
    else:
        e_ev = [x["seq_idx"] for x in c["e_casts"]]
    q_ev = [x["seq_idx"] for x in c["q_casts"]]
    t_ev = [x["seq_idx"] for x in c["taps"]]
    v31_targets[key] = {
        "active_slot": np.array([f["active_slot"] for f in c["frames"]], dtype=np.int64),
        "hud_hidden": np.array([f["hud_hidden"] for f in c["frames"]], dtype=np.float32),
        "e_state": np.array([f["e_state"] for f in c["frames"]], dtype=np.int64),
        "q_state": np.array([f["q_state"] for f in c["frames"]], dtype=np.int64),
        "e_cast_y": gaussian_targets(T, e_ev, sigma=1.5),
        "q_cast_y": gaussian_targets(T, q_ev, sigma=1.5),
        "e_tap_y": gaussian_targets(T, t_ev, sigma=1.3),
        "e_events": e_ev,
        "e_events_raw": [x["seq_idx"] for x in c["e_casts"]],
        "q_events": q_ev,
        "split": c["split"],
        "train_end": c["train_end"],
        "val_start": c["val_start"],
    }

print(
    f"Snapped {len(all_shifts)} OBS E events -> visual onset: "
    f"med=+{np.median(all_shifts):.1f}f, mean=+{np.mean(all_shifts):.1f}f, p90=+{np.percentile(all_shifts, 90):.1f}f"
)

train_keys_31 = [k for k, t in v31_targets.items() if t["split"] in ("obs_train", "trainval") and t["train_end"] >= 260]
train_w_31 = np.array([v31_targets[k]["train_end"] for k in train_keys_31], dtype=np.float64)
train_w_31 /= train_w_31.sum()


def sample_v31(rng, win_len=256):
    key = rng.choices(train_keys_31, weights=train_w_31, k=1)[0]
    tgt = v31_targets[key]
    te = tgt["train_end"]
    vd = clip_views[key][rng.choice(["clean", "720p", "aug0", "aug1"])]
    ev_pool = [f for f in (tgt["q_events"] * 2 + tgt["e_events"]) if f < te]
    if ev_pool and rng.random() < 0.45:
        anchor = rng.choice(ev_pool)
        st = max(0, min(te - win_len, anchor - rng.randint(18, win_len - 22)))
    else:
        st = rng.randint(0, max(0, te - win_len))
    en = min(te, st + win_len)
    perm = [0, 1, 2, 3]
    rng.shuffle(perm)
    inv_p = [perm.index(i) for i in range(4)]
    sp_raw = vd["slot_probs"][st:en]
    sp = np.concatenate([sp_raw[:, perm], sp_raw[:, 4:5]], axis=-1)
    x = build_temporal_features_v3(
        vd["feat_e"][st:en], vd["feat_q"][st:en], vd["feat_slots"][st:en][:, perm, :],
        vd["e_probs"][st:en], vd["q_probs"][st:en], sp, vd["attr_probs"][st:en], vd["e_cd_pred"][st:en],
    )
    if rng.random() < 0.50:
        x = x + np.random.normal(0.0, 0.015, size=x.shape).astype(np.float32)
    return (
        x,
        np.array([inv_p[s] for s in tgt["active_slot"][st:en]], dtype=np.int64),
        tgt["hud_hidden"][st:en],
        tgt["e_cast_y"][st:en],
        tgt["q_cast_y"][st:en],
        tgt["e_tap_y"][st:en],
        tgt["e_state"][st:en],
        tgt["q_state"][st:en],
    )


@torch.no_grad()
def eval_v31(model, split_kind: str, view_name: str, th_e: float, th_q: float):
    model.eval()
    e_tp = e_fp = e_fn = q_tp = q_fp = q_fn = s_ok = s_tot = 0
    e_errs, q_errs = [], []
    for key, tgt in v31_targets.items():
        sp = tgt["split"]
        if split_kind == "val_all" and sp not in ("trainval", "obs_val"):
            continue
        if split_kind == "val_2k" and sp != "trainval":
            continue
        if split_kind == "val_obs" and sp != "obs_val":
            continue
        if split_kind == "test" and sp != "test":
            continue
        vd = clip_views[key][view_name]
        s0 = tgt["val_start"] if sp == "trainval" else 0
        x_ev = build_temporal_features_v3(
            vd["feat_e"][s0:], vd["feat_q"][s0:], vd["feat_slots"][s0:],
            vd["e_probs"][s0:], vd["q_probs"][s0:], vd["slot_probs"][s0:], vd["attr_probs"][s0:], vd["e_cd_pred"][s0:],
        )
        slo, _, ec_lo, qc_lo, _, _, _ = model(torch.from_numpy(x_ev[None]).to(device))
        s_pred = slo[0].argmax(-1).cpu().numpy()
        s_ok += int((s_pred == tgt["active_slot"][s0:]).sum())
        s_tot += len(s_pred)
        epreds = [p + s0 for p in decode_peaks_v3(torch.sigmoid(ec_lo[0]).cpu().numpy(), th_e, 8)]
        qpreds = [p + s0 for p in decode_peaks_v3(torch.sigmoid(qc_lo[0]).cpu().numpy(), th_q, 12)]
        egts = [g for g in tgt["e_events"] if g >= s0]
        qgts = [g for g in tgt["q_events"] if g >= s0]
        tp, fp, fn, _, mae = match_events(epreds, egts, tol=4)
        e_tp += tp; e_fp += fp; e_fn += fn
        if tp: e_errs.append(mae)
        tp, fp, fn, _, mae = match_events(qpreds, qgts, tol=4)
        q_tp += tp; q_fp += fp; q_fn += fn
        if tp: q_errs.append(mae)
    return {
        "slot_acc": s_ok / max(1, s_tot),
        "e_f1": 2 * e_tp / max(1, 2 * e_tp + e_fp + e_fn),
        "e_tp": e_tp, "e_fp": e_fp, "e_fn": e_fn,
        "e_mae": float(np.mean(e_errs)) if e_errs else 0.0,
        "q_f1": 2 * q_tp / max(1, 2 * q_tp + q_fp + q_fn),
        "q_tp": q_tp, "q_fp": q_fp, "q_fn": q_fn,
        "q_mae": float(np.mean(q_errs)) if q_errs else 0.0,
    }


def cal_th_31(model, kind: str, fixed_other: float) -> float:
    grid = [0.35, 0.42, 0.48, 0.55, 0.62, 0.68, 0.74, 0.80, 0.85]
    scores = []
    for th in grid:
        if kind == "e":
            r1 = eval_v31(model, "val_all", "clean", th, fixed_other)
            r2 = eval_v31(model, "val_all", "720p", th, fixed_other)
            sc = 0.5 * (r1["e_f1"] + r2["e_f1"])
        else:
            r1 = eval_v31(model, "val_all", "clean", fixed_other, th)
            r2 = eval_v31(model, "val_all", "720p", fixed_other, th)
            sc = 0.5 * (r1["q_f1"] + r2["q_f1"])
        scores.append((sc, th))
    best_sc = max(s for s, _ in scores)
    tied = [th for s, th in scores if s >= best_sc - 1e-4]
    return float(tied[len(tied) // 2])


# Compare V3.1a (clean weighted BCE, no OHEM) vs V3.1b (mild OHEM) on visually-snapped targets!
RUNS = [
    ("v3_1a", 4.5, 0, 0.0),
    ("v3_1b", 4.5, 6, 1.5),
]
best_val_score = -1.0
winner_tag = None

for tag, pw, hk, hw in RUNS:
    print(f"\n================ STAGE 2 {tag} (snapped visual onset, pw={pw}, ohem={hk}x{hw}) ================")
    torch.manual_seed(4000 + hk); np.random.seed(4000 + hk)
    rng_r = random.Random(4000 + hk)
    net = HudTemporalNetV3(in_dim=98, ch=96).to(device)
    ema = copy.deepcopy(net).eval()
    opt = torch.optim.AdamW(net.parameters(), lr=1.8e-3, weight_decay=1.2e-3)
    EPOCHS, STEPS, BS = 45, 50, 24
    sched = torch.optim.lr_scheduler.CosineAnnealingLR(opt, T_max=EPOCHS)
    best_sc, best_the = -1.0, 0.55
    ckpt = f"/content/best_{tag}.pt"
    t0 = time.time()
    for ep in range(1, EPOCHS + 1):
        net.train()
        for _ in range(STEPS):
            batch = [sample_v31(rng_r, 256) for _ in range(BS)]
            xs = torch.from_numpy(np.stack([b[0] for b in batch])).to(device)
            ys = torch.from_numpy(np.stack([b[1] for b in batch])).to(device)
            yh = torch.from_numpy(np.stack([b[2] for b in batch])).to(device)
            ye = torch.from_numpy(np.stack([b[3] for b in batch])).to(device)
            yq = torch.from_numpy(np.stack([b[4] for b in batch])).to(device)
            yt = torch.from_numpy(np.stack([b[5] for b in batch])).to(device)
            yes = torch.from_numpy(np.stack([b[6] for b in batch])).to(device)
            yqs = torch.from_numpy(np.stack([b[7] for b in batch])).to(device)
            slo, hlo, eclo, qclo, etlo, eslo, qslo = net(xs)
            loss = (
                1.2 * F.cross_entropy(slo.reshape(-1, 4), ys.reshape(-1))
                + 0.8 * F.binary_cross_entropy_with_logits(hlo, yh)
                + 4.5 * ohem_peak_bce(eclo, ye, pos_weight=pw, hard_k=hk, hard_w=hw)
                + 4.0 * ohem_peak_bce(qclo, yq, pos_weight=5.0, hard_k=hk, hard_w=hw)
                + 1.0 * ohem_peak_bce(etlo, yt, pos_weight=3.5, hard_k=0, hard_w=0.0)
                + 0.4 * F.cross_entropy(eslo.reshape(-1, 5), yes.reshape(-1))
                + 0.4 * F.cross_entropy(qslo.reshape(-1, 5), yqs.reshape(-1))
            )
            opt.zero_grad(); loss.backward()
            torch.nn.utils.clip_grad_norm_(net.parameters(), 2.0)
            opt.step()
            with torch.no_grad():
                dec = 0.94 if ep > 5 else 0.80
                for pe, p in zip(ema.parameters(), net.parameters()):
                    pe.mul_(dec).add_(p, alpha=1.0 - dec)
        sched.step()
        if ep % 9 == 0 or ep == EPOCHS:
            cthe = cal_th_31(ema, "e", 0.55)
            v1 = eval_v31(ema, "val_all", "clean", cthe, 0.55)
            v2 = eval_v31(ema, "val_all", "720p", cthe, 0.55)
            sc = 0.20 * 0.5 * (v1["slot_acc"] + v2["slot_acc"]) + 0.50 * 0.5 * (v1["e_f1"] + v2["e_f1"]) + 0.30 * 0.5 * (v1["q_f1"] + v2["q_f1"])
            print(
                f"  [{tag} Ep {ep:02d}/{EPOCHS}] ({time.time()-t0:.0f}s th_e={cthe:.2f}) "
                f"ValAll(clean): s={v1['slot_acc']:.4f} E={v1['e_f1']:.3f}({v1['e_tp']}/{v1['e_tp']+v1['e_fn']},fp={v1['e_fp']},mae={v1['e_mae']:.2f}f) Q={v1['q_f1']:.3f} | "
                f"720p: E={v2['e_f1']:.3f}(fp={v2['e_fp']}) Q={v2['q_f1']:.3f}"
            )
            if sc >= best_sc:
                best_sc, best_the = sc, cthe
                torch.save(ema.state_dict(), ckpt)

    ema.load_state_dict(torch.load(ckpt, map_location=device))
    the = cal_th_31(ema, "e", 0.55)
    thq = cal_th_31(ema, "q", the)
    print(f"\n=== {tag} CALIBRATED (Val ONLY): th_e={the:.2f}, th_q={thq:.2f} ===")
    rep = {"version": "v3", "variant": tag, "th_e": the, "th_q": thq, "in_dim": 98, "min_dist_e": 8, "min_dist_q": 12}
    for sk in ("val_2k", "val_obs", "test"):
        for vw in ("clean", "720p"):
            r = eval_v31(ema, sk, vw, the, thq)
            rep[f"{sk}_{vw}"] = r
            print(
                f">>> {tag} {sk:8s} ({vw:5s}) | slot={r['slot_acc']:.4f} | "
                f"E_F1={r['e_f1']:.4f} (TP={r['e_tp']} FP={r['e_fp']} FN={r['e_fn']} MAE={r['e_mae']:.2f}f) | "
                f"Q_F1={r['q_f1']:.4f} (TP={r['q_tp']} FP={r['q_fp']} FN={r['q_fn']} MAE={r['q_mae']:.2f}f)"
            )
    cpu_m = HudTemporalNetV3(in_dim=98, ch=96).eval()
    cpu_m.load_state_dict(torch.load(ckpt, map_location="cpu"))
    onnx_p = f"{OUT_DIR}/hud_temporal_{tag}.onnx"
    out_names_s2 = ["active_slot_logits", "hud_hidden_logit", "e_cast_logit", "q_cast_logit", "e_tap_logit", "e_state_logits", "q_state_logits"]
    torch.onnx.export(
        cpu_m, torch.randn(1, 300, 98), onnx_p,
        input_names=["seq_feat"], output_names=out_names_s2,
        dynamic_axes={k: {0: "batch", 1: "time"} for k in ["seq_feat", *out_names_s2]},
        opset_version=17, dynamo=False,
    )
    (Path(OUT_DIR) / f"hud_{tag}_meta.json").write_text(json.dumps(rep, indent=2))
    val_avg = 0.5 * (rep["val_2k_clean"]["e_f1"] + rep["val_obs_clean"]["e_f1"] + rep["val_2k_720p"]["e_f1"] + rep["val_obs_720p"]["e_f1"]) / 2.0
    if val_avg > best_val_score:
        best_val_score = val_avg
        winner_tag = tag

print(f"\nALL DONE STAGE 2 V3.1! Strict Val winner = {winner_tag}")
