#!/usr/bin/env python3
"""60fps OBS Input-Overlay Key Extractor + Keypress x HUD x Cooldown-OCR Fuser.

Detects the bottom-left 9-key OBS overlay (1, 2, 3, 4, Q, E, SPACE, LMB, RMB)
at native video frame rate (idle dark charcoal vs pressed bright cyan), then
cross-validates every keypress burst against Neural HUD v3 + tight interior
RapidOCR numeric cooldown checks to:
  1. Eliminate background combat VFX false positives (no keypress -> no cast).
  2. Reject cooldown-locked spam presses while keeping multi-charge E casts.
  3. Preserve exact hold durations (Hold E, Charged Attack LMB hold, Dash, Jump).
  4. Emit a read-combat.ts-compatible `hud_nn` payload plus 60fps `input_actions`.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import time
from pathlib import Path

import av
import numpy as np
from rapidocr_onnxruntime import RapidOCR

sys.path.insert(0, str(Path(__file__).resolve().parent))
from hud_nn import (  # noqa: E402
    DEFAULT_HUD_ENCODER_ONNX,
    DEFAULT_HUD_TEMPORAL_ONNX,
    E_CENTER,
    E_CORE_1440,
    Q_CENTER,
    Q_CORE_1440,
    SLOT_CORE_1440,
    SLOT_X_CENTER,
    SLOT_YS,
    STEP,
    NeuralHudExtractor,
    cut_centered,
    detect_party_shift,
)

# Exact 1920x1080 coordinates of the 9 opaque bottom-left OBS overlay keys.
KEY_BOXES_1080: dict[str, tuple[int, int, int, int]] = {
    "1": (46, 845, 60, 62),
    "2": (111, 845, 60, 62),
    "3": (176, 845, 60, 62),
    "4": (241, 845, 60, 62),
    "Q": (111, 911, 60, 62),
    "E": (176, 911, 60, 62),
    "SPACE": (46, 980, 125, 59),
    "LMB": (176, 980, 60, 59),
    "RMB": (241, 980, 60, 59),
}
KEY_NAMES = list(KEY_BOXES_1080.keys())


def _sample_key_bgr(img: np.ndarray, key: str) -> np.ndarray:
    fh, fw = img.shape[:2]
    sc = fh / 1080.0
    x, y, _, _ = KEY_BOXES_1080[key]
    y0 = max(0, int(round((y + 7) * sc)))
    y1 = min(fh, max(y0 + 2, int(round((y + 17) * sc))))
    x0 = max(0, int(round((x + 7) * sc)))
    x1 = min(fw, max(x0 + 2, int(round((x + 19) * sc))))
    return img[y0:y1, x0:x1].mean(axis=(0, 1))


def _is_cyan_pressed(bgr: np.ndarray) -> bool:
    return bool(bgr[0] > 135.0 and bgr[1] > 125.0 and bgr[2] < 85.0 and (bgr[0] - bgr[2]) > 75.0)


def _is_idle_charcoal(bgr: np.ndarray) -> bool:
    return bool(bgr[0] < 95.0 and bgr[1] < 95.0 and bgr[2] < 95.0 and abs(float(bgr[0]) - float(bgr[2])) < 35.0)


def has_obs_key_overlay(video_path: Path) -> bool:
    """Fast 3-frame probe checking whether the 9-key bottom-left OBS overlay is present."""
    hits = 0
    with av.open(str(video_path)) as box:
        stream = box.streams.video[0]
        dur = float(stream.duration * stream.time_base) if stream.duration else (box.duration or 0) / av.time_base
        if dur <= 0.5:
            return False
        for frac in (0.20, 0.50, 0.80):
            box.seek(int(dur * frac / stream.time_base), stream=stream)
            fr = next(box.decode(stream), None)
            if fr is None:
                continue
            img = fr.to_ndarray(format="bgr24")
            ok = sum(
                1
                for k in KEY_NAMES
                if (_is_idle_charcoal(_sample_key_bgr(img, k)) or _is_cyan_pressed(_sample_key_bgr(img, k)))
            )
            if ok == 9:
                hits += 1
    return hits >= 2


def _cluster_key_bursts(events: list[dict], max_gap: float) -> list[dict]:
    """Merge rapid human buffer-spam taps of the same key into a single intent burst."""
    if not events:
        return []
    bursts: list[dict] = []
    cur = [events[0]]
    for ev in events[1:]:
        if ev["press_pts"] - cur[-1]["release_pts"] <= max_gap:
            cur.append(ev)
        else:
            bursts.append(_pack_burst(cur))
            cur = [ev]
    bursts.append(_pack_burst(cur))
    return bursts


def _pack_burst(evs: list[dict]) -> dict:
    return {
        "key": evs[0]["key"],
        "first_pts": evs[0]["press_pts"],
        "last_pts": evs[-1]["press_pts"],
        "end_pts": evs[-1]["release_pts"],
        "first_frame": evs[0]["press_frame"],
        "last_frame": evs[-1]["press_frame"],
        "max_dur": max(e["duration"] for e in evs),
        "count": len(evs),
        "raw": evs,
    }


def _parse_cd_text(txt: str) -> float | None:
    """Parse Genshin E/Q cooldown digits (e.g. '14.5', '2.1', or OCR missing dot '145' -> 14.5)."""
    s = re.sub(r"[^0-9.]", "", txt or "")
    if not s or s.count(".") > 1:
        return None
    try:
        if "." in s:
            v = float(s)
        elif len(s) in (2, 3):
            v = float(s) / 10.0
        elif len(s) == 1:
            v = float(s)
        else:
            return None
        return v if 0.05 <= v <= 45.0 else None
    except ValueError:
        return None


def _outer_icon_bright_frac(ec_chw: np.ndarray) -> float:
    """Measure bright white skill-icon artwork pixels in the outer ring (excludes center CD digits)."""
    img = ec_chw.transpose(1, 2, 0)  # [96, 80, 3]
    lum = img.mean(axis=2)
    yy, xx = np.mgrid[0:96, 0:80]
    r2 = (yy - 41.0) ** 2 + (xx - 40.0) ** 2
    ring = (r2 >= 16.0**2) & (r2 <= 30.0**2)
    sat = img.max(axis=2) - img.min(axis=2)
    return float(((lum > 185) & (sat < 55) & ring).sum()) / max(1.0, float(ring.sum()))


def _ocr_e_cds_batch(ocr: RapidOCR, e_list: list[np.ndarray], idxs: list[int]) -> dict[int, float | None]:
    """Run RapidOCR ONLY on the tight interior digit crop [24:58, 16:64] (avoids white circle arc)."""
    uniq = sorted(set(idxs))
    if not uniq:
        return {}
    crops = [e_list[k].transpose(1, 2, 0)[24:58, 16:64] for k in uniq]
    res, _ = ocr.text_recognizer(crops)
    out: dict[int, float | None] = {}
    for k, item in zip(uniq, res or []):
        txt, conf = item[0], float(item[1]) if len(item) > 1 else 0.0
        out[k] = _parse_cd_text(txt) if conf >= 0.45 else None
    return out


def _median_cd(
    cd_map: dict[int, float | None], idxs: list[int], pts_arr: np.ndarray, min_count: int = 1
) -> tuple[float | None, float | None]:
    """Return (cd_val, pts) from consistent numeric cooldown readings in idxs."""
    vals = [(cd_map.get(k), float(pts_arr[k])) for k in idxs if cd_map.get(k) is not None]
    if len(vals) < min_count:
        return None, None
    if len(vals) >= 3:
        med = float(np.median([v for v, _ in vals]))
        vals = [(v, t) for v, t in vals if abs(v - med) <= 1.8] or vals
    return vals[len(vals) // 2]


def _nearest_idx(pts_arr: np.ndarray, t: float) -> int:
    idx = int(np.searchsorted(pts_arr, t))
    if idx <= 0:
        return 0
    if idx >= len(pts_arr):
        return len(pts_arr) - 1
    return idx if abs(pts_arr[idx] - t) < abs(pts_arr[idx - 1] - t) else idx - 1


def extract_obs_hud_and_keys(
    video_path: Path,
    hud_ext: NeuralHudExtractor | None = None,
    read_party_names: bool = True,
    return_crops: bool = False,
    start_sec: float = 0.0,
    end_sec: float = 1e9,
) -> dict:
    """Single-pass native-fps key extraction + ~30fps HUD sampling + Keypress x HUD fusion."""
    t0 = time.time()
    if hud_ext is None:
        hud_ext = NeuralHudExtractor(DEFAULT_HUD_ENCODER_ONNX, DEFAULT_HUD_TEMPORAL_ONNX)

    shift = detect_party_shift(video_path)
    e_list, q_list, s_list = [], [], []
    hud_fidxs: list[int] = []
    hud_pts: list[float] = []
    name_crops_samples: list[list[np.ndarray]] = []
    key_events: list[dict] = []

    prev_down = {k: False for k in KEY_NAMES}
    down_info: dict[str, tuple[int, float]] = {}
    last_hud_pts: float | None = None
    total_raw_frames = 0

    with av.open(str(video_path)) as container:
        stream = container.streams.video[0]
        stream.codec_context.thread_type = "AUTO"
        w, h = stream.codec_context.width, stream.codec_context.height
        sc = h / 1440.0
        sh = w - 2560.0 * sc

        for fidx, fr in enumerate(container.decode(stream)):
            pts = fr.time
            if pts is None or pts < start_sec:
                continue
            if pts > end_sec:
                break
            pts_f = float(pts)
            img = fr.to_ndarray(format="bgr24")
            total_raw_frames += 1

            # 1. Exact native-fps key state sampling (~0.05ms/frame)
            for k in KEY_NAMES:
                now = _is_cyan_pressed(_sample_key_bgr(img, k))
                if now and not prev_down[k]:
                    down_info[k] = (fidx, pts_f)
                elif not now and prev_down[k]:
                    f0, t_down = down_info[k]
                    dur = max(0.0, pts_f - t_down)
                    if dur >= 0.015:
                        key_events.append(
                            {
                                "key": k,
                                "press_frame": f0,
                                "release_frame": fidx,
                                "press_pts": round(t_down, 6),
                                "release_pts": round(pts_f, 6),
                                "duration": round(dur, 4),
                            }
                        )
                prev_down[k] = now

            # 2. ~30fps HUD crop sampling (STEP = 0.025s, matching NeuralHudExtractor)
            if last_hud_pts is None or (pts_f - last_hud_pts) >= STEP:
                last_hud_pts = pts_f
                ec = cut_centered(img, E_CENTER[0], E_CENTER[1], E_CORE_1440[0], E_CORE_1440[1], 96, 80)
                qc = cut_centered(img, Q_CENTER[0], Q_CENTER[1], Q_CORE_1440[0], Q_CORE_1440[1], 96, 80)
                slots = [
                    cut_centered(img, SLOT_X_CENTER, SLOT_YS[k] + shift, SLOT_CORE_1440[0], SLOT_CORE_1440[1], 48, 96)
                    for k in range(4)
                ]
                e_list.append(ec.transpose(2, 0, 1))
                q_list.append(qc.transpose(2, 0, 1))
                s_list.append(np.stack([s.transpose(2, 0, 1) for s in slots], axis=0))
                hud_fidxs.append(fidx)
                hud_pts.append(round(pts_f, 6))
                if read_party_names and len(hud_fidxs) % 240 == 120 and len(name_crops_samples) < 10:
                    crops = [
                        img[
                            round((SLOT_YS[k] + shift - 28) * sc) : round((SLOT_YS[k] + shift + 18) * sc),
                            round(sh + 2150 * sc) : round(sh + 2356 * sc),
                        ].copy()
                        for k in range(4)
                    ]
                    name_crops_samples.append(crops)

        # Flush any key held until EOF / end_sec
        if last_hud_pts is not None:
            for k in KEY_NAMES:
                if prev_down[k] and k in down_info:
                    f0, t_down = down_info[k]
                    key_events.append(
                        {
                            "key": k,
                            "press_frame": f0,
                            "release_frame": hud_fidxs[-1] if hud_fidxs else f0,
                            "press_pts": round(t_down, 6),
                            "release_pts": round(last_hud_pts, 6),
                            "duration": round(max(0.0, last_hud_pts - t_down), 4),
                        }
                    )

    if not e_list:
        return {
            "meta": {
                "video": str(video_path.resolve()),
                "width": w,
                "height": h,
                "partyShift": shift,
                "num_frames": 0,
                "raw_frames": total_raw_frames,
                "source": "obs_keys_x_hud",
                "elapsed_sec": round(time.time() - t0, 2),
                "fps_effective": 0.0,
            },
            "party_reads": [],
            "stretches": [],
            "casts": [],
            "taps": [],
            "input_actions": [],
            "raw_key_events": [],
        }

    key_events.sort(key=lambda e: (e["press_pts"], e["key"]))

    enc_out = hud_ext.encode_frames(e_list, q_list, s_list)
    seq = hud_ext.infer_sequence(enc_out)

    ocr = RapidOCR()
    party_reads: list[list[str]] = []
    if read_party_names and name_crops_samples:
        flat = [c for sample in name_crops_samples for c in sample]
        res, _ = ocr.text_recognizer(flat)
        texts = [t for t, _ in (res or [])]
        for k in range(0, len(texts), 4):
            if k + 4 <= len(texts):
                party_reads.append(texts[k : k + 4])

    active = seq["active_slot"]
    hid_p = seq["hud_hidden_prob"]
    e_state = seq["e_state"]
    q_state = seq["q_state"]
    feat_e = enc_out["feat_e"]
    feat_q = enc_out["feat_q"]
    if "attr_probs" in enc_out:
        ap = enc_out["attr_probs"]
        e_cd = ap[:, 0]
        if ap.shape[1] >= 4:  # v2: [e_has_cd, e_has_charge, e_is_glow, q_has_cd]
            e_chg = ap[:, 1]
            q_cd = ap[:, 3]
        else:  # v3: [e_has_cd, q_has_cd]
            e_chg = np.zeros_like(e_cd)
            q_cd = ap[:, 1]
    else:
        e_cd = (e_state == 3).astype(np.float32)
        e_chg = np.zeros_like(e_cd)
        q_cd = (q_state == 3).astype(np.float32)
    pts_arr = np.array(hud_pts, dtype=np.float64)
    n = len(active)

    stretches = []
    i = 0
    while i < n:
        j = i
        while j < n and active[j] == active[i]:
            j += 1
        stretches.append(
            {
                "slot": int(active[i]) + 1,
                "frame": hud_fidxs[i],
                "pts": hud_pts[i],
                "end": hud_pts[j] if j < n else hud_pts[j - 1],
            }
        )
        i = j

    slot_protos: dict[int, list[np.ndarray]] = {}

    def icon_id(slot: int, seq_idx: int) -> int:
        pre = feat_e[max(0, seq_idx - 3) : max(1, seq_idx)]
        vec = pre.mean(axis=0)
        vec = vec / (np.linalg.norm(vec) + 1e-6)
        protos = slot_protos.setdefault(slot, [])
        for pi, p in enumerate(protos):
            if float(np.dot(vec, p)) > 0.78:
                return pi + 1
        protos.append(vec)
        return len(protos)

    # ---- Keypress x HUD + On-Demand Cooldown OCR E Cast Extraction ----
    e_bursts = _cluster_key_bursts([e for e in key_events if e["key"] == "E"], max_gap=0.35)

    ocr_needed: list[int] = []
    burst_windows: list[tuple[dict, int, int, int, int, list[int], list[int], list[int]]] = []
    for b in e_bursts:
        idx0 = _nearest_idx(pts_arr, b["first_pts"])
        idx_last = _nearest_idx(pts_arr, b["last_pts"])
        idx_end = _nearest_idx(pts_arr, b["end_pts"])
        slot_now = int(active[idx_last])
        bef_idxs = [k for k in range(max(0, idx0 - 8), idx0) if active[k] == slot_now and hid_p[k] < 0.5]
        aft_idxs = [k for k in range(idx0 + 1, min(n, idx_end + 25)) if active[k] == slot_now and hid_p[k] < 0.5]
        post_last_idxs = [k for k in range(idx_last + 1, min(n, idx_end + 25)) if active[k] == slot_now and hid_p[k] < 0.5]
        burst_windows.append((b, idx0, idx_last, idx_end, slot_now, bef_idxs, aft_idxs, post_last_idxs))
        for k in bef_idxs[-4:]:
            ocr_needed.append(k)
        ocr_needed.append(idx0)
        for k in post_last_idxs[:22:2]:
            ocr_needed.append(k)
    cd_map = _ocr_e_cds_batch(ocr, e_list, ocr_needed)

    casts: list[dict] = []
    rejected_e_taps: list[dict] = []
    for b, idx0, idx_last, idx_end, slot_now, bef_idxs, aft_idxs, post_last_idxs in burst_windows:
        is_hold = b["max_dur"] >= 0.30

        if not aft_idxs and hid_p[idx0 : min(n, idx_end + 5)].mean() > 0.7:
            continue

        cd_b_val, cd_b_t = _median_cd(cd_map, bef_idxs[-4:] + ([idx0] if active[idx0] == slot_now else []), pts_arr)
        cd_a_val, cd_a_t = _median_cd(cd_map, post_last_idxs[:18], pts_arr)
        cd_a_late, cd_a_late_t = _median_cd(cd_map, post_last_idxs[4:22], pts_arr, min_count=2)
        if cd_a_late is not None and (cd_a_val is None or cd_a_late > cd_a_val + 0.8):
            cd_a_val, cd_a_t = cd_a_late, cd_a_late_t

        chg_bef_med = float(np.median(e_chg[bef_idxs[-4:]])) if bef_idxs else float(e_chg[idx0])
        chg_aft_med = float(np.median(e_chg[post_last_idxs[6:20]])) if len(post_last_idxs) >= 7 else chg_bef_med
        art_bef = float(np.median([_outer_icon_bright_frac(e_list[k]) for k in (bef_idxs[-4:] or [idx0])]))
        art_aft = (
            float(np.median([_outer_icon_bright_frac(e_list[k]) for k in post_last_idxs[6:20]]))
            if len(post_last_idxs) >= 7
            else art_bef
        )
        spent_charge_diamond = ((chg_bef_med > 0.55) and (chg_aft_med < 0.30)) or (
            (art_bef > 0.14) and (art_aft < art_bef * 0.45) and (art_aft < 0.08)
        )

        cd_jumped_up = cd_b_val is not None and cd_a_val is not None and (cd_a_val - cd_b_val) > 0.8
        cd_appeared = cd_b_val is None and cd_a_val is not None
        monotonic_cd_tick = False
        if cd_b_val is not None and cd_a_val is not None and cd_b_t is not None and cd_a_t is not None:
            dt = max(0.0, cd_a_t - cd_b_t)
            drop = cd_b_val - cd_a_val
            if -0.25 <= drop <= dt + 0.65 and not spent_charge_diamond and not cd_jumped_up:
                monotonic_cd_tick = True

        cd_bef = float(e_cd[bef_idxs].mean()) if bef_idxs else float(e_cd[idx0])
        cd_aft_max = float(e_cd[aft_idxs].max()) if aft_idxs else 0.0
        cd_aft_mean = float(e_cd[aft_idxs[:12]].mean()) if aft_idxs else 0.0
        e_st_aft = set(int(e_state[k]) for k in aft_idxs[:14])
        e_st_bef = set(int(e_state[k]) for k in bef_idxs[-4:]) if bef_idxs else {int(e_state[idx0])}

        ref_bef = feat_e[bef_idxs[-1]] if bef_idxs else feat_e[idx0]
        cos_max = max((1.0 - float(np.dot(ref_bef, feat_e[k])) for k in aft_idxs[:14]), default=0.0)
        nn_e_peak = float(seq["e_cast_prob"][max(0, idx0 - 2) : min(n, idx_end + 6)].max())

        swapped_out_on_cd = len(aft_idxs) <= 2 and cd_b_val is not None and not is_hold and not spent_charge_diamond
        already_locked_cd = (
            monotonic_cd_tick
            or swapped_out_on_cd
            or (
                (not is_hold)
                and (not cd_jumped_up)
                and (not cd_appeared)
                and (not spent_charge_diamond)
                and cd_bef > 0.80
                and cd_aft_mean > 0.80
                and chg_bef_med < 0.45
            )
        )
        zero_visual_response = (
            (not is_hold)
            and (not cd_appeared)
            and (not cd_jumped_up)
            and (not spent_charge_diamond)
            and (cd_aft_max < 0.45)
            and (1 not in e_st_aft)
            and (4 not in e_st_aft)
            and (5 not in e_st_aft)
            and (cos_max < 0.14)
            and (nn_e_peak < 0.30)
        )

        win_lo = idx0
        win_hi = min(n, idx_last + 3)
        if b["count"] > 1 and (win_hi - win_lo) > 1:
            sub_nn = seq["e_cast_prob"][win_lo:win_hi]
            if float(sub_nn.max()) > 0.25:
                trig_idx = win_lo + int(np.argmax(sub_nn))
            else:
                trig_idx = idx_last if active[idx0] != slot_now else idx0
        else:
            trig_idx = idx0

        if casts and casts[-1]["action"] == "E" and casts[-1]["slot"] == slot_now + 1:
            if hud_pts[trig_idx] - casts[-1]["pts"] < 0.25:
                continue

        if already_locked_cd or zero_visual_response:
            rejected_e_taps.append(
                {
                    "slot": slot_now + 1,
                    "frame": hud_fidxs[trig_idx],
                    "pts": hud_pts[trig_idx],
                    "cd_bef": cd_b_val,
                    "cd_aft": cd_a_val,
                    "reason": "locked-cd" if already_locked_cd else "no-response",
                }
            )
            continue

        if cd_appeared or cd_jumped_up or (cd_aft_max > 0.55 and cd_bef < 0.65):
            reason = "cooldown"
        elif spent_charge_diamond:
            reason = "charge-spent"
        elif 1 in e_st_aft:
            reason = "icon-gone"
        elif is_hold:
            reason = "hold-key"
        elif 5 in e_st_aft and 5 not in e_st_bef:
            reason = "icon-glow"
        else:
            reason = "icon-changed"

        casts.append(
            {
                "action": "E",
                "slot": slot_now + 1,
                "frame": hud_fidxs[trig_idx],
                "pts": hud_pts[trig_idx],
                "seq_idx": trig_idx,
                "hold": is_hold,
                "hold_dur": b["max_dur"],
                "icon": icon_id(slot_now + 1, trig_idx),
                "cooldown": cd_a_val,
                "status": "observed",
                "reason": reason,
                "confidence": 1.0,
            }
        )

    # ---- Keypress x HUD Q Cast Extraction ----
    q_bursts = _cluster_key_bursts([e for e in key_events if e["key"] == "Q"], max_gap=0.50)
    for b in q_bursts:
        idx0 = _nearest_idx(pts_arr, b["first_pts"])
        idx_last = _nearest_idx(pts_arr, b["last_pts"])
        slot_now = int(active[idx_last])

        aft_end = min(n, idx_last + 25)
        bef_start = max(0, idx0 - 6)
        cutscene_hid = float(hid_p[idx0:aft_end].max()) > 0.55
        q_cd_bef = float(q_cd[bef_start : max(bef_start + 1, idx0)].mean())
        q_cd_aft = float(q_cd[idx0:aft_end].max())
        q_st_aft = set(int(q_state[k]) for k in range(idx0, aft_end))
        q_cos_max = max(
            (
                1.0 - float(np.dot(feat_q[idx0], feat_q[k]))
                for k in range(idx0 + 1, min(n, idx_last + 18))
                if active[k] == slot_now and hid_p[k] < 0.5
            ),
            default=0.0,
        )
        nn_q_peak = float(seq["q_cast_prob"][max(0, idx0 - 2) : min(n, idx_last + 8)].max())

        confirmed_q = (
            cutscene_hid
            or (q_cd_bef < 0.5 and q_cd_aft > 0.55)
            or (4 in q_st_aft)
            or (q_cos_max > 0.28 and nn_q_peak > 0.25)
            or (nn_q_peak > 0.50)
        )
        if not confirmed_q:
            continue

        if cutscene_hid:
            hid_rel = np.where(hid_p[idx0:aft_end] > 0.55)[0]
            trig_idx = max(idx0, idx0 + int(hid_rel[0]) - 1) if len(hid_rel) else idx_last
            reason = "cutscene"
        else:
            sub_nn = seq["q_cast_prob"][idx0 : min(n, idx_last + 5)]
            trig_idx = idx0 + int(np.argmax(sub_nn)) if float(sub_nn.max()) > 0.25 else idx_last
            reason = "no-cutscene"

        prev_q = [c for c in casts if c["action"] == "Q" and c["slot"] == slot_now + 1]
        if prev_q and hud_pts[trig_idx] - prev_q[-1]["pts"] < 1.5:
            continue

        casts.append(
            {
                "action": "Q",
                "slot": slot_now + 1,
                "frame": hud_fidxs[trig_idx],
                "pts": hud_pts[trig_idx],
                "seq_idx": trig_idx,
                "hold": False,
                "icon": None,
                "cooldown": None,
                "status": "observed",
                "reason": reason,
                "confidence": 1.0,
            }
        )

    casts.sort(key=lambda c: c["pts"])

    input_actions = []
    for ev in key_events:
        k = ev["key"]
        if k in ("LMB", "RMB", "SPACE"):
            si = _nearest_idx(pts_arr, ev["press_pts"])
            kind = (
                "charge"
                if (k == "LMB" and ev["duration"] >= 0.30)
                else ("attack" if k == "LMB" else ("dash" if k == "RMB" else "jump"))
            )
            input_actions.append(
                {
                    "kind": kind,
                    "key": k,
                    "slot": int(active[si]) + 1,
                    "frame": ev["press_frame"],
                    "pts": ev["press_pts"],
                    "duration": ev["duration"],
                }
            )

    elapsed = time.time() - t0
    out = {
        "meta": {
            "video": str(video_path.resolve()),
            "width": w,
            "height": h,
            "partyShift": shift,
            "num_frames": n,
            "raw_frames": total_raw_frames,
            "source": "obs_keys_x_hud",
            "elapsed_sec": round(elapsed, 2),
            "fps_effective": round(n / max(1e-3, elapsed), 1),
        },
        "party_reads": party_reads,
        "stretches": stretches,
        "casts": casts,
        "taps": rejected_e_taps,
        "input_actions": input_actions,
        "raw_key_events": key_events,
    }
    if return_crops:
        out["_debug"] = {
            "hud_fidxs": hud_fidxs,
            "hud_pts": hud_pts,
            "active_slot": active,
            "hud_hidden_prob": hid_p,
            "e_state": e_state,
            "q_state": q_state,
            "e_cd": e_cd,
            "q_cd": q_cd,
        }
    return out


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("video", type=Path)
    parser.add_argument("--out", type=Path)
    parser.add_argument("--encoder", type=Path, default=DEFAULT_HUD_ENCODER_ONNX)
    parser.add_argument("--temporal", type=Path, default=DEFAULT_HUD_TEMPORAL_ONNX)
    parser.add_argument("--start-sec", type=float, default=0.0)
    parser.add_argument("--end-sec", type=float, default=1e9)
    args = parser.parse_args()

    if not has_obs_key_overlay(args.video):
        print(
            f"[obs-keys] WARNING: {args.video.name} does not appear to have the 9-key bottom-left OBS overlay",
            file=sys.stderr,
        )
    ext = NeuralHudExtractor(args.encoder, args.temporal)
    res = extract_obs_hud_and_keys(args.video, hud_ext=ext, start_sec=args.start_sec, end_sec=args.end_sec)
    n_e = sum(1 for c in res["casts"] if c["action"] == "E")
    n_eh = sum(1 for c in res["casts"] if c["action"] == "E" and c.get("hold"))
    n_q = sum(1 for c in res["casts"] if c["action"] == "Q")
    n_atk = sum(1 for a in res["input_actions"] if a["kind"] == "attack")
    n_chg = sum(1 for a in res["input_actions"] if a["kind"] == "charge")
    print(
        f"[obs-keys] {args.video.name}: {res['meta']['num_frames']} hud frames ({res['meta']['raw_frames']} raw) in {res['meta']['elapsed_sec']}s | "
        f"stretches={len(res['stretches'])} E={n_e}(hold={n_eh}) Q={n_q} rejected_E={len(res['taps'])} atk={n_atk} chg={n_chg}",
        file=sys.stderr,
    )
    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(json.dumps(res, ensure_ascii=False, indent=2), encoding="utf-8")
    else:
        print(json.dumps({k: v for k, v in res.items() if k != "raw_key_events"}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
