#!/usr/bin/env python3
"""Local ONNX Spatio-Temporal Genshin HUD Extractor (HUD v3).

Models are downloaded from Hugging Face (`seavey/genshin-combat-vision`) into `.engine/models/`
by `bun run setup:ocr` / `bun run read:combat` (or overridden via `GENSHIN_AXIS_MODELS_DIR`):
- hud_encoder_v3.onnx: Stage 1 per-frame CNN encoder for E (96x80), Q (96x80), and
  4 party slots (4x48x96) -> visual embeddings, clean state logits, cooldown attrs,
  and continuous normalized E cooldown regressor.
- hud_temporal_v3_1a.onnx: Stage 2 causal/bidirectional TCN over 98-dim character-agnostic
  temporal transition features -> active_slot (bridging cutscenes), E/Q cast onset peaks,
  and E tap probabilities.
- hud_v3_1a_meta.json: validation-calibrated decoding thresholds.
"""

from __future__ import annotations

import argparse
from dataclasses import dataclass
import json
import os
import sys
import time
from pathlib import Path

import av
import cv2
import numpy as np
import onnxruntime as ort
from rapidocr_onnxruntime import RapidOCR


def default_models_dir() -> Path:
    env_dir = os.environ.get("GENSHIN_AXIS_MODELS_DIR", "").strip()
    if env_dir:
        return Path(env_dir).expanduser().resolve()
    engine_root = os.environ.get("TEYVAT_ENGINE_DIR", "").strip()
    engine_models = (
        Path(engine_root).expanduser().resolve() / "models"
        if engine_root
        else Path(__file__).resolve().parents[2] / ".engine" / "models"
    )
    legacy_models = Path(__file__).resolve().parent / "models"
    if not engine_models.exists() and legacy_models.exists():
        return legacy_models
    return engine_models


DEFAULT_MODELS_DIR = default_models_dir()
DEFAULT_HUD_ENCODER_ONNX = DEFAULT_MODELS_DIR / "hud_encoder_v3.onnx"
DEFAULT_HUD_TEMPORAL_ONNX = DEFAULT_MODELS_DIR / "hud_temporal_v3_1a.onnx"

# Exact 2560x1440 core geometry matching colab_train_hud_v3.ipynb center crops bit-for-bit:
# E_SAVED=(224,196)->(128,112), core [16:112, 16:96]=(96,80) => 168H x 140W @ 1440p
# Q_SAVED=(248,217)->(128,112), core [16:112, 16:96]=(96,80) => 186H x 155W @ 1440p
# SLOT_SAVED=(149.333,298.667)->(64,128), core [8:56, 16:112]=(48,96) => 112H x 224W @ 1440p
E_CENTER = (2265.0, 1326.0)
E_CORE_1440 = (168.0, 140.0)
Q_CENTER = (2425.0, 1316.0)
Q_CORE_1440 = (186.0, 155.0)
SLOT_YS = [368.0, 489.0, 611.0, 733.0]
SLOT_DY_1440 = 121.5
SLOT_X_CENTER = 2414.0
SLOT_CORE_1440 = (112.0, 224.0)
KEY_BOX_X = 2496.0
E_KEY_CENTER_1440 = (2266.0, 1385.5)
Q_KEY_CENTER_1440 = (2425.5, 1385.5)
EQ_KEY_DX_1440 = 160.0
STEP = 0.025


@dataclass(frozen=True)
class HudGeometry:
    """Resolved PC HUD pixel geometry in raw video coordinates."""

    layout: str  # "pc" | "non-pc"
    scale: float
    e_center: tuple[float, float]
    q_center: tuple[float, float]
    slot_x_center: float
    slot_ys: tuple[float, float, float, float]
    party_key_x: float
    party_shift: int
    anchored_party: bool
    anchored_eq: bool

    def to_meta(self) -> dict:
        return {
            "layout": self.layout,
            "hudScale": round(self.scale, 5),
            "hudAnchored": {"party": self.anchored_party, "eq": self.anchored_eq},
            "partyShift": self.party_shift,
        }

E_STATE_NAMES = ["hidden", "gone", "ready", "cooling", "dark_locked", "active_glow"]
Q_STATE_NAMES = ["hidden", "ready", "charging", "cooling", "casting_flash"]


def softmax_np(x: np.ndarray) -> np.ndarray:
    e = np.exp(x - x.max(axis=-1, keepdims=True))
    return e / e.sum(axis=-1, keepdims=True)


def sigmoid_np(x: np.ndarray) -> np.ndarray:
    return 1.0 / (1.0 + np.exp(-np.clip(x, -30.0, 30.0)))


def shift_arr(a: np.ndarray, k: int) -> np.ndarray:
    t = a.shape[0]
    idx = np.clip(np.arange(t) + k, 0, t - 1)
    return a[idx]


def build_temporal_features(
    feat_e: np.ndarray,
    feat_q: np.ndarray,
    feat_slots: np.ndarray,
    e_probs: np.ndarray,
    q_probs: np.ndarray,
    slot_probs: np.ndarray,
) -> np.ndarray:
    """82-dim v1 character-agnostic temporal transition features."""
    feats = [
        e_probs,
        e_probs - shift_arr(e_probs, -1),
        shift_arr(e_probs, 1) - e_probs,
        q_probs,
        q_probs - shift_arr(q_probs, -1),
        shift_arr(q_probs, 1) - q_probs,
        slot_probs,
        slot_probs - shift_arr(slot_probs, -1),
        shift_arr(slot_probs, 1) - slot_probs,
    ]
    for k in (1, 2, 4, 8):
        d_prev = 1.0 - (feat_e * shift_arr(feat_e, -k)).sum(axis=-1, keepdims=True)
        d_next = 1.0 - (feat_e * shift_arr(feat_e, k)).sum(axis=-1, keepdims=True)
        feats.extend([d_prev, d_next])
    for k in (3, 6, 12):
        feats.append(1.0 - (shift_arr(feat_e, -k) * shift_arr(feat_e, k)).sum(axis=-1, keepdims=True))
    for k in (1, 2, 4, 8):
        d_prev = 1.0 - (feat_q * shift_arr(feat_q, -k)).sum(axis=-1, keepdims=True)
        d_next = 1.0 - (feat_q * shift_arr(feat_q, k)).sum(axis=-1, keepdims=True)
        feats.extend([d_prev, d_next])
    for k in (3, 6, 12):
        feats.append(1.0 - (shift_arr(feat_q, -k) * shift_arr(feat_q, k)).sum(axis=-1, keepdims=True))
    for d in (1, 3):
        feats.append(1.0 - (feat_slots * shift_arr(feat_slots, -d)).sum(axis=-1))
    feats.append(1.0 - (shift_arr(feat_slots, -3) * shift_arr(feat_slots, 3)).sum(axis=-1))
    return np.concatenate(feats, axis=-1).astype(np.float32)


def _masked_step_v3(arr: np.ndarray, s4: np.ndarray, max_d: int) -> np.ndarray:
    same_slot = lambda k: (s4 * shift_arr(s4, k)).sum(axis=-1, keepdims=True)
    b = np.zeros_like(arr)
    a = np.zeros_like(arr)
    wb = np.full((len(arr), 1), 1e-4, dtype=np.float32)
    wa = np.full((len(arr), 1), 1e-4, dtype=np.float32)
    for d in range(1, max_d + 1):
        wm, wp = same_slot(-d), same_slot(d)
        b += shift_arr(arr, -d) * wm
        wb += wm
        a += shift_arr(arr, d) * wp
        wa += wp
    guard = (wb / (wb + 0.5)) * (wa / (wa + 0.5))
    return ((a / wa) - (b / wb)) * guard


def build_temporal_features_v3(
    feat_e: np.ndarray,
    feat_q: np.ndarray,
    feat_slots: np.ndarray,
    e_probs: np.ndarray,
    q_probs: np.ndarray,
    slot_probs: np.ndarray,
    attr_probs: np.ndarray,
    e_cd_pred: np.ndarray,
) -> np.ndarray:
    """Exact 98-dim HUD v3 temporal features with continuous cooldown-jump steps."""
    s4 = slot_probs[:, :4]
    same_slot = lambda k: (s4 * shift_arr(s4, k)).sum(axis=-1, keepdims=True)
    cd3 = np.concatenate([attr_probs, e_cd_pred], axis=-1)
    feats = [
        e_probs,
        e_probs - shift_arr(e_probs, -1),
        shift_arr(e_probs, 1) - e_probs,
        q_probs,
        q_probs - shift_arr(q_probs, -1),
        shift_arr(q_probs, 1) - q_probs,
        slot_probs,
        slot_probs - shift_arr(slot_probs, -1),
        shift_arr(slot_probs, 1) - slot_probs,
        cd3,
        cd3 - shift_arr(cd3, -1),
        shift_arr(cd3, 1) - cd3,
        _masked_step_v3(cd3, s4, 6),
        _masked_step_v3(cd3, s4, 16),
        same_slot(-1),
        same_slot(1),
        same_slot(-4),
        same_slot(4),
    ]
    for k in (1, 2, 4, 8):
        feats.append(1.0 - (feat_e * shift_arr(feat_e, -k)).sum(axis=-1, keepdims=True))
        feats.append(1.0 - (feat_e * shift_arr(feat_e, k)).sum(axis=-1, keepdims=True))
    for k in (3, 6, 12):
        feats.append(1.0 - (shift_arr(feat_e, -k) * shift_arr(feat_e, k)).sum(axis=-1, keepdims=True))
    for k in (1, 2, 4, 8):
        feats.append(1.0 - (feat_q * shift_arr(feat_q, -k)).sum(axis=-1, keepdims=True))
        feats.append(1.0 - (feat_q * shift_arr(feat_q, k)).sum(axis=-1, keepdims=True))
    for k in (3, 6, 12):
        feats.append(1.0 - (shift_arr(feat_q, -k) * shift_arr(feat_q, k)).sum(axis=-1, keepdims=True))
    for d in (1, 3):
        feats.append(1.0 - (feat_slots * shift_arr(feat_slots, -d)).sum(axis=-1))
    feats.append(1.0 - (shift_arr(feat_slots, -3) * shift_arr(feat_slots, 3)).sum(axis=-1))
    return np.concatenate(feats, axis=-1).astype(np.float32)


def build_temporal_features_v2a(
    feat_e: np.ndarray,
    feat_q: np.ndarray,
    feat_slots: np.ndarray,
    e_probs: np.ndarray,
    q_probs: np.ndarray,
    slot_probs: np.ndarray,
    attr_probs: np.ndarray,
) -> np.ndarray:
    """94-dim HUD v2_A features (82-dim v1 core + 4 attrs + 1f deltas)."""
    base = build_temporal_features(feat_e, feat_q, feat_slots, e_probs, q_probs, slot_probs)
    extra = np.concatenate(
        [attr_probs, attr_probs - shift_arr(attr_probs, -1), shift_arr(attr_probs, 1) - attr_probs],
        axis=-1,
    )
    return np.concatenate([base, extra], axis=-1).astype(np.float32)


def build_temporal_features_v2(
    feat_e: np.ndarray,
    feat_q: np.ndarray,
    feat_slots: np.ndarray,
    e_probs: np.ndarray,
    q_probs: np.ndarray,
    slot_probs: np.ndarray,
    attr_probs: np.ndarray,
) -> np.ndarray:
    """131-dim HUD v2 dual-channel temporal features."""
    s4 = slot_probs[:, :4]
    same_slot = lambda k: (s4 * shift_arr(s4, k)).sum(axis=-1, keepdims=True)
    same_pair = lambda a, b: (shift_arr(s4, a) * shift_arr(s4, b)).sum(axis=-1, keepdims=True)

    def masked_step(max_d: int):
        e_b = np.zeros_like(e_probs)
        w_b = np.full((len(e_probs), 1), 1e-4, dtype=np.float32)
        e_a = np.zeros_like(e_probs)
        w_a = np.full((len(e_probs), 1), 1e-4, dtype=np.float32)
        q_b = np.zeros_like(q_probs)
        q_a = np.zeros_like(q_probs)
        a_b = np.zeros_like(attr_probs)
        a_a = np.zeros_like(attr_probs)
        for d in range(1, max_d + 1):
            wm, wp = same_slot(-d), same_slot(d)
            e_b += shift_arr(e_probs, -d) * wm
            q_b += shift_arr(q_probs, -d) * wm
            a_b += shift_arr(attr_probs, -d) * wm
            w_b += wm
            e_a += shift_arr(e_probs, d) * wp
            q_a += shift_arr(q_probs, d) * wp
            a_a += shift_arr(attr_probs, d) * wp
            w_a += wp
        guard = (w_b / (w_b + 0.5)) * (w_a / (w_a + 0.5))
        return (
            ((e_a / w_a) - (e_b / w_b)) * guard,
            ((q_a / w_a) - (q_b / w_b)) * guard,
            ((a_a / w_a) - (a_b / w_b)) * guard,
        )

    e_step5, q_step5, a_step5 = masked_step(5)
    e_step12, q_step12, a_step12 = masked_step(12)

    feats = [
        e_probs,
        q_probs,
        slot_probs,
        attr_probs,
        e_probs - shift_arr(e_probs, -1),
        shift_arr(e_probs, 1) - e_probs,
        q_probs - shift_arr(q_probs, -1),
        shift_arr(q_probs, 1) - q_probs,
        slot_probs - shift_arr(slot_probs, -1),
        shift_arr(slot_probs, 1) - slot_probs,
        attr_probs - shift_arr(attr_probs, -1),
        shift_arr(attr_probs, 1) - attr_probs,
        same_slot(-1),
        same_slot(1),
        same_slot(-3),
        same_slot(3),
        same_slot(-6),
        same_slot(6),
        same_pair(-4, 4),
        e_step5,
        q_step5,
        a_step5,
        e_step12,
        q_step12,
        a_step12,
    ]
    for k in (1, 2, 4, 8):
        feats.append((1.0 - (feat_e * shift_arr(feat_e, -k)).sum(axis=-1, keepdims=True)) * same_slot(-k))
        feats.append((1.0 - (feat_e * shift_arr(feat_e, k)).sum(axis=-1, keepdims=True)) * same_slot(k))
    for k in (3, 6, 12):
        feats.append((1.0 - (shift_arr(feat_e, -k) * shift_arr(feat_e, k)).sum(axis=-1, keepdims=True)) * same_pair(-k, k))
    for k in (1, 2, 4, 8):
        feats.append((1.0 - (feat_q * shift_arr(feat_q, -k)).sum(axis=-1, keepdims=True)) * same_slot(-k))
        feats.append((1.0 - (feat_q * shift_arr(feat_q, k)).sum(axis=-1, keepdims=True)) * same_slot(k))
    for k in (3, 6, 12):
        feats.append((1.0 - (shift_arr(feat_q, -k) * shift_arr(feat_q, k)).sum(axis=-1, keepdims=True)) * same_pair(-k, k))
    for d in (1, 3):
        feats.append(1.0 - (feat_slots * shift_arr(feat_slots, -d)).sum(axis=-1))
    feats.append(1.0 - (shift_arr(feat_slots, -3) * shift_arr(feat_slots, 3)).sum(axis=-1))
    return np.concatenate(feats, axis=-1).astype(np.float32)


def cut_box(
    img: np.ndarray, cx: float, cy: float, h_px: float, w_px: float, out_h: int, out_w: int
) -> np.ndarray:
    fh, fw = img.shape[:2]
    x0 = int(round(cx - w_px / 2.0))
    y0 = int(round(cy - h_px / 2.0))
    x1 = int(round(cx + w_px / 2.0))
    y1 = int(round(cy + h_px / 2.0))
    pl, pt, pr, pb = max(0, -x0), max(0, -y0), max(0, x1 - fw), max(0, y1 - fh)
    crop = img[max(0, y0) : min(fh, y1), max(0, x0) : min(fw, x1)]
    if crop.size == 0:
        return np.zeros((out_h, out_w, 3), dtype=np.uint8)
    if pl or pt or pr or pb:
        crop = cv2.copyMakeBorder(crop, pt, pb, pl, pr, cv2.BORDER_REPLICATE)
    interp = cv2.INTER_AREA if (crop.shape[0] >= out_h and crop.shape[1] >= out_w) else cv2.INTER_LINEAR
    return cv2.resize(crop, (out_w, out_h), interpolation=interp)


def cut_centered(
    img: np.ndarray, cx1440: float, cy1440: float, h1440: float, w1440: float, out_h: int, out_w: int
) -> np.ndarray:
    fh, fw = img.shape[:2]
    sc = fh / 1440.0
    sh = fw - 2560.0 * sc
    return cut_box(img, sh + cx1440 * sc, cy1440 * sc, h1440 * sc, w1440 * sc, out_h, out_w)


def default_pc_geometry(w: int, h: int, party_shift: int = 0, layout: str = "pc") -> HudGeometry:
    """Unity bottom-right anchored PC HUD geometry (exact on 16:9 and 16:10)."""
    sc = min(w / 2560.0, h / 1440.0)
    ex = w - (2560.0 - E_CENTER[0]) * sc
    ey = h - (1440.0 - E_CENTER[1]) * sc
    qx = w - (2560.0 - Q_CENTER[0]) * sc
    qy = h - (1440.0 - Q_CENTER[1]) * sc
    px = w - (2560.0 - KEY_BOX_X) * sc
    sx = w - (2560.0 - SLOT_X_CENTER) * sc
    sys_px = tuple(h - (1440.0 - (y + party_shift)) * sc for y in SLOT_YS)
    return HudGeometry(
        layout=layout,
        scale=sc,
        e_center=(ex, ey),
        q_center=(qx, qy),
        slot_x_center=sx,
        slot_ys=sys_px,  # type: ignore[arg-type]
        party_key_x=px,
        party_shift=party_shift,
        anchored_party=False,
        anchored_eq=False,
    )


def _detect_keycap_boxes(
    img: np.ndarray, x0: int, y0: int, x1: int, y1: int, min_w: int, max_w: int
) -> list[tuple[float, float, int, int]]:
    """Detect bright white PC keycap boxes ([1..4], [E], [Q]) in an ROI."""
    roi = img[y0:y1, x0:x1]
    if roi.size == 0:
        return []
    mn = roi.min(axis=2)
    for thresh in (185, 160):
        mask = (mn > thresh).astype(np.uint8) * 255
        n, _, stats, _ = cv2.connectedComponentsWithStats(mask)
        boxes: list[tuple[float, float, int, int]] = []
        for i in range(1, n):
            bx, by, bw, bh, area = stats[i]
            if not (min_w <= bw <= max_w and min_w * 0.65 <= bh <= max_w * 1.15):
                continue
            aspect = bw / max(1, bh)
            fill = area / max(1, bw * bh)
            if not (0.85 <= aspect <= 1.55 and 0.42 <= fill <= 0.97):
                continue
            sub = mn[by : by + bh, bx : bx + bw]
            rim = np.concatenate([sub[0:2].ravel(), sub[-2:].ravel(), sub[:, 0:2].ravel(), sub[:, -2:].ravel()])
            rim_mean = float(rim.mean())
            inner = sub[max(1, bh // 5) : max(2, bh - bh // 5), max(1, bw // 5) : max(2, bw - bw // 5)]
            if rim_mean > thresh and inner.size > 0 and (inner < rim_mean - 40.0).mean() > 0.03:
                boxes.append((x0 + bx + bw / 2.0, y0 + by + bh / 2.0, int(bw), int(bh)))
        if len(boxes) >= 2:
            return boxes
    return []


def _find_party_vote(
    pboxes: list[tuple[float, float, int, int]], h: int, sc_min: float, sc_h: float
) -> tuple[float, float, float, bool] | None:
    """Return (party_key_x, slot1_y, slot_dy, is_exact_span3) from detected keycap boxes."""
    if len(pboxes) < 3:
        return None
    x_tol = max(3.0, 5.5 * sc_min)
    w_tol = max(4.0, 8.0 * sc_min)
    best_cl: list[tuple[float, float, int, int]] = []
    for b in pboxes:
        cl = [c for c in pboxes if abs(c[0] - b[0]) <= x_tol and abs(c[2] - b[2]) <= w_tol]
        if len(cl) > len(best_cl) or (
            len(cl) == len(best_cl) and cl and best_cl and np.mean([c[0] for c in cl]) > np.mean([c[0] for c in best_cl])
        ):
            best_cl = cl
    if len(best_cl) < 3:
        return None
    best_cl.sort(key=lambda c: c[1])
    ys = [c[1] for c in best_cl]
    dys = np.diff(ys)
    lo_dy = 0.70 * SLOT_DY_1440 * sc_min
    hi_dy = 1.30 * SLOT_DY_1440 * sc_h
    unit_dys: list[float] = []
    for d in dys:
        if lo_dy <= d <= hi_dy:
            unit_dys.append(float(d))
        elif 1.80 * lo_dy <= d <= 2.20 * hi_dy:
            unit_dys.append(float(d) / 2.0)
    if len(unit_dys) < 2:
        return None
    dy = float(np.median(unit_dys))
    if max(unit_dys) - min(unit_dys) > max(3.5, 0.14 * dy):
        return None
    # Verify all boxes sit cleanly on integer grid steps of dy.
    for y in ys:
        step = (y - ys[0]) / dy
        if abs(step - round(step)) > 0.18:
            return None
    span = int(round((ys[-1] - ys[0]) / dy))
    if span not in (2, 3):
        return None
    px = float(np.median([c[0] for c in best_cl]))
    if span == 3:
        return (px, ys[0], dy, True)
    sc_est = dy / SLOT_DY_1440
    prior_y3 = h - (1440.0 - SLOT_YS[3]) * sc_est
    y0 = (ys[-1] - 3.0 * dy) if abs(ys[-1] - prior_y3) < abs(ys[-1] + dy - prior_y3) else ys[0]
    return (px, y0, dy, False)


def _find_eq_vote(
    eboxes: list[tuple[float, float, int, int]],
    sc_min: float,
    sc_h: float,
    sc_hint: float | None = None,
) -> tuple[float, float, float, float] | None:
    """Return rightmost valid (e_key_x, q_key_x, eq_key_y, dx) pair, rejecting [R]-[E]."""
    if len(eboxes) < 2:
        return None
    y_tol = max(3.0, 5.5 * sc_min)
    w_tol = max(4.0, 8.0 * sc_min)
    lo_dx = (0.88 * EQ_KEY_DX_1440 * sc_hint) if sc_hint is not None else (0.84 * EQ_KEY_DX_1440 * sc_min)
    hi_dx = (1.12 * EQ_KEY_DX_1440 * sc_hint) if sc_hint is not None else (1.18 * EQ_KEY_DX_1440 * sc_h)
    pairs: list[tuple[float, float, float, float]] = []
    for i, a in enumerate(eboxes):
        for j, b in enumerate(eboxes):
            if i == j:
                continue
            dx = b[0] - a[0]
            if abs(a[1] - b[1]) <= y_tol and abs(a[2] - b[2]) <= w_tol and lo_dx <= dx <= hi_dx:
                avg_bw = 0.5 * (a[2] + b[2])
                if 3.35 <= (dx / max(1.0, avg_bw)) <= 5.2:
                    pairs.append((a[0], b[0], 0.5 * (a[1] + b[1]), dx))
    if not pairs:
        return None
    # Rightmost pair is always (E, Q); optional [R]/[T] sits 128*sc to the left of [E].
    pairs.sort(key=lambda p: p[1], reverse=True)
    return pairs[0]


def infer_hud_geometry_from_frames(frames: list[np.ndarray], party_shift: int | None = None) -> HudGeometry:
    """Auto-anchor PC HUD geometry from sampled BGR frames (16:9, 16:10, 21:9, pillarboxed, windowed)."""
    if not frames:
        return default_pc_geometry(1920, 1080, party_shift or 0)
    h, w = frames[0].shape[:2]
    sc_min = min(w / 2560.0, h / 1440.0)
    sc_h = h / 1440.0
    kmin = max(8, int(round(22 * sc_min)))
    kmax = max(18, int(round(52 * sc_h)))

    party_votes: list[tuple[float, float, float, bool]] = []
    raw_eboxes: list[list[tuple[float, float, int, int]]] = []
    for img in frames:
        pboxes = _detect_keycap_boxes(img, int(w * 0.72), int(h * 0.10), w, int(h * 0.80), kmin, kmax)
        pv = _find_party_vote(pboxes, h, sc_min, sc_h)
        if pv is not None:
            party_votes.append(pv)
        eboxes = _detect_keycap_boxes(img, int(w * 0.65), int(h * 0.80), w, h, kmin, kmax)
        if len(eboxes) >= 2:
            raw_eboxes.append(eboxes)

    has_party = len(party_votes) >= 2
    sc_p: float | None = None
    if has_party:
        exact_votes = [v for v in party_votes if v[3]]
        use_votes = exact_votes if len(exact_votes) >= 2 else party_votes
        px = float(np.median([v[0] for v in use_votes]))
        y0 = float(np.median([v[1] for v in use_votes]))
        dy = float(np.median([v[2] for v in use_votes]))
        sc_p = dy / SLOT_DY_1440

    eq_votes: list[tuple[float, float, float, float]] = []
    for eboxes in raw_eboxes:
        ev = _find_eq_vote(eboxes, sc_min, sc_h, sc_hint=sc_p)
        if ev is not None:
            eq_votes.append(ev)

    has_eq = len(eq_votes) >= (1 if has_party else 2)
    if not has_party and not has_eq:
        return default_pc_geometry(w, h, party_shift or 0, layout="non-pc")

    if has_party and has_eq:
        ex_k = float(np.median([v[0] for v in eq_votes]))
        qx_k = float(np.median([v[1] for v in eq_votes]))
        ey_k = float(np.median([v[2] for v in eq_votes]))
        sc_e = float(np.median([v[3] for v in eq_votes])) / EQ_KEY_DX_1440
        assert sc_p is not None
        sc = 0.5 * (sc_p + sc_e) if abs(sc_p - sc_e) / max(1e-6, sc_p) <= 0.06 else sc_p
    elif has_party:
        assert sc_p is not None
        sc = sc_p
        ex_k = px - (KEY_BOX_X - E_KEY_CENTER_1440[0]) * sc
        qx_k = px - (KEY_BOX_X - Q_KEY_CENTER_1440[0]) * sc
        ey_k = h - (1440.0 - E_KEY_CENTER_1440[1]) * sc
    else:
        ex_k = float(np.median([v[0] for v in eq_votes]))
        qx_k = float(np.median([v[1] for v in eq_votes]))
        ey_k = float(np.median([v[2] for v in eq_votes]))
        sc = float(np.median([v[3] for v in eq_votes])) / EQ_KEY_DX_1440
        px = qx_k + (KEY_BOX_X - Q_KEY_CENTER_1440[0]) * sc
        dy = SLOT_DY_1440 * sc
        y0 = ey_k - (E_KEY_CENTER_1440[1] - SLOT_YS[0]) * sc

    # Derive exact centers relative to keycap anchors.
    e_center = (ex_k + (E_CENTER[0] - E_KEY_CENTER_1440[0]) * sc, ey_k + (E_CENTER[1] - E_KEY_CENTER_1440[1]) * sc)
    q_center = (qx_k + (Q_CENTER[0] - Q_KEY_CENTER_1440[0]) * sc, ey_k + (Q_CENTER[1] - Q_KEY_CENTER_1440[1]) * sc)
    slot_x_center = px + (SLOT_X_CENTER - KEY_BOX_X) * sc
    inferred_shift = int(round((y0 - (h - (1440.0 - SLOT_YS[0]) * sc)) / max(1e-6, sc)))
    if party_shift is not None:
        inferred_shift = party_shift
        y0 = h - (1440.0 - (SLOT_YS[0] + party_shift)) * sc
    slot_ys = tuple(y0 + k * dy for k in range(4))

    # Snap cleanly to canonical 16:9 if already within 3.5px on every anchor (zero regression on clean 16:9).
    if abs(w / max(1, h) - 16.0 / 9.0) < 0.01 and abs(sc - sc_h) / max(1e-6, sc_h) < 0.015:
        canon = default_pc_geometry(w, h, party_shift=inferred_shift, layout="pc")
        if (
            abs(px - canon.party_key_x) <= 3.5
            and abs(e_center[0] - canon.e_center[0]) <= 3.5
            and abs(e_center[1] - canon.e_center[1]) <= 3.5
            and abs(q_center[0] - canon.q_center[0]) <= 3.5
            and abs(q_center[1] - canon.q_center[1]) <= 3.5
            and abs(slot_ys[0] - canon.slot_ys[0]) <= 3.5
        ):
            return HudGeometry(
                layout="pc",
                scale=canon.scale,
                e_center=canon.e_center,
                q_center=canon.q_center,
                slot_x_center=canon.slot_x_center,
                slot_ys=canon.slot_ys,
                party_key_x=canon.party_key_x,
                party_shift=inferred_shift,
                anchored_party=has_party,
                anchored_eq=has_eq,
            )

    return HudGeometry(
        layout="pc",
        scale=sc,
        e_center=e_center,
        q_center=q_center,
        slot_x_center=slot_x_center,
        slot_ys=slot_ys,  # type: ignore[arg-type]
        party_key_x=px,
        party_shift=inferred_shift,
        anchored_party=has_party,
        anchored_eq=has_eq,
    )


def detect_hud_geometry(video_path: Path, party_shift: int | None = None, max_samples: int = 24) -> HudGeometry:
    """Sample frames across the video and auto-anchor PC HUD geometry."""
    frames: list[np.ndarray] = []
    with av.open(str(video_path)) as box:
        stream = box.streams.video[0]
        w, h = stream.codec_context.width, stream.codec_context.height
        length = float(stream.duration * stream.time_base) if stream.duration else (box.duration or 0) / av.time_base
        if length <= 0.1:
            return default_pc_geometry(w, h, party_shift or 0)
        for k in range(max_samples):
            at = length * (0.06 + 0.88 * ((k * 0.618034) % 1.0))
            box.seek(int(at / stream.time_base), stream=stream)
            frame = next(box.decode(stream), None)
            if frame is not None:
                frames.append(frame.to_ndarray(format="bgr24"))
    return infer_hud_geometry_from_frames(frames, party_shift=party_shift)


def detect_party_shift(video_path: Path) -> int:
    """Fast vertical party-bar shift detector (delegating to auto-anchored HUD geometry)."""
    return detect_hud_geometry(video_path).party_shift


def decode_peaks(probs: np.ndarray, thresh: float, min_dist: int) -> list[tuple[int, float]]:
    peaks: list[tuple[int, float]] = []
    t_len = len(probs)
    for i in range(t_len):
        if probs[i] < thresh:
            continue
        lo, hi = max(0, i - min_dist), min(t_len, i + min_dist + 1)
        if probs[i] >= probs[lo:hi].max() - 1e-6:
            if not peaks or i - peaks[-1][0] >= min_dist:
                peaks.append((i, float(probs[i])))
    return peaks


def decode_span_peaks(
    peak_p: np.ndarray, span_p: np.ndarray, thresh: float, min_dist: int, w_pk: float = 0.55
) -> list[tuple[int, float]]:
    """Greedy 1D NMS on coupled span+peak score, snapping to sharpest peak_p."""
    score = w_pk * peak_p + (1.0 - w_pk) * span_p
    t_len = len(score)
    cand: list[tuple[float, int]] = []
    for i in range(t_len):
        if score[i] < thresh:
            continue
        lo, hi = max(0, i - 2), min(t_len, i + 3)
        if score[i] >= score[lo:hi].max() - 1e-6:
            p_lo, p_hi = max(0, i - 3), min(t_len, i + 4)
            best_i = p_lo + int(np.argmax(peak_p[p_lo:p_hi]))
            cand.append((float(score[i]), best_i))
    cand.sort(key=lambda x: -x[0])
    selected: list[tuple[int, float]] = []
    for sc, idx in cand:
        if all(abs(idx - p) >= min_dist for p, _ in selected):
            selected.append((idx, sc))
    selected.sort(key=lambda x: x[0])
    return selected


def smooth_slots(slots: np.ndarray, min_run: int = 3) -> np.ndarray:
    """Drop <min_run single-frame slot glitches without shifting true switch boundaries."""
    out = slots.copy()
    n = len(out)
    i = 0
    while i < n:
        j = i
        while j < n and out[j] == out[i]:
            j += 1
        if j - i < min_run:
            fill = out[i - 1] if i > 0 else (out[j] if j < n else out[i])
            out[i:j] = fill
        i = j
    return out


class NeuralHudExtractor:
    def __init__(
        self,
        encoder_onnx: Path = DEFAULT_HUD_ENCODER_ONNX,
        temporal_onnx: Path = DEFAULT_HUD_TEMPORAL_ONNX,
    ):
        opts = ort.SessionOptions()
        opts.intra_op_num_threads = 4
        providers = ["CPUExecutionProvider"]
        self.enc_sess = ort.InferenceSession(str(encoder_onnx), sess_options=opts, providers=providers)
        self.tmp_sess = ort.InferenceSession(str(temporal_onnx), sess_options=opts, providers=providers)
        self.enc_outs = len(self.enc_sess.get_outputs())
        self.has_attrs = self.enc_outs >= 7
        self.has_cd_reg = self.enc_outs >= 8
        self.tmp_in_dim = int(self.tmp_sess.get_inputs()[0].shape[2])
        self.tmp_outs = len(self.tmp_sess.get_outputs())
        self.has_span = self.tmp_outs == 9
        self.is_v3 = self.has_cd_reg and self.tmp_in_dim == 98
        self.is_v2 = self.has_attrs and not self.is_v3
        self.default_th_e = 0.55 if (self.is_v2 or self.is_v3) else 0.72
        self.default_th_q = 0.55 if (self.is_v2 or self.is_v3) else 0.68
        self.min_dist_e = 7 if self.has_span else 8
        self.min_dist_q = 12
        self.w_pk = 0.55
        meta_candidates = [
            temporal_onnx.with_name(temporal_onnx.stem.replace("hud_temporal_", "hud_") + "_meta.json"),
            temporal_onnx.parent / "hud_v3_meta.json",
            temporal_onnx.parent / "hud_v2_meta.json",
        ]
        if self.has_attrs:
            for meta_path in meta_candidates:
                if meta_path.exists():
                    meta = json.loads(meta_path.read_text(encoding="utf-8"))
                    self.default_th_e = float(meta.get("th_e", self.default_th_e))
                    self.default_th_q = float(meta.get("th_q", self.default_th_q))
                    self.min_dist_e = int(meta.get("min_dist_e", self.min_dist_e))
                    self.min_dist_q = int(meta.get("min_dist_q", self.min_dist_q))
                    self.w_pk = float(meta.get("w_pk", self.w_pk))
                    break

    def encode_frames(
        self, e_list: list[np.ndarray], q_list: list[np.ndarray], s_list: list[np.ndarray], batch_size: int = 128
    ) -> dict[str, np.ndarray]:
        fe_l, fq_l, fs_l, ep_l, qp_l, sp_l, ap_l, cd_l = [], [], [], [], [], [], [], []
        n = len(e_list)
        for st in range(0, n, batch_size):
            eb = np.stack(e_list[st : st + batch_size]).astype(np.float32) / 255.0
            qb = np.stack(q_list[st : st + batch_size]).astype(np.float32) / 255.0
            sb = np.stack(s_list[st : st + batch_size]).astype(np.float32) / 255.0
            outs = self.enc_sess.run(None, {"e_img": eb, "q_img": qb, "slots_img": sb})
            fe, fq, fs, el, ql, sl = outs[:6]
            fe_l.append(fe)
            fq_l.append(fq)
            fs_l.append(fs)
            ep_l.append(softmax_np(el))
            qp_l.append(softmax_np(ql))
            sp_l.append(softmax_np(sl))
            if self.has_attrs:
                ap_l.append(sigmoid_np(outs[6]))
            if self.has_cd_reg:
                cd_l.append(outs[7])
        res = {
            "feat_e": np.concatenate(fe_l, axis=0),
            "feat_q": np.concatenate(fq_l, axis=0),
            "feat_slots": np.concatenate(fs_l, axis=0),
            "e_probs": np.concatenate(ep_l, axis=0),
            "q_probs": np.concatenate(qp_l, axis=0),
            "slot_probs": np.concatenate(sp_l, axis=0),
        }
        if self.has_attrs:
            res["attr_probs"] = np.concatenate(ap_l, axis=0)
        if self.has_cd_reg:
            res["e_cd_pred"] = np.concatenate(cd_l, axis=0)
        return res

    def infer_sequence(self, enc_out: dict[str, np.ndarray]) -> dict[str, np.ndarray]:
        if self.tmp_in_dim == 98 and self.has_cd_reg:
            x = build_temporal_features_v3(
                enc_out["feat_e"],
                enc_out["feat_q"],
                enc_out["feat_slots"],
                enc_out["e_probs"],
                enc_out["q_probs"],
                enc_out["slot_probs"],
                enc_out["attr_probs"],
                enc_out["e_cd_pred"],
            )
        elif self.tmp_in_dim == 131:
            x = build_temporal_features_v2(
                enc_out["feat_e"],
                enc_out["feat_q"],
                enc_out["feat_slots"],
                enc_out["e_probs"],
                enc_out["q_probs"],
                enc_out["slot_probs"],
                enc_out["attr_probs"],
            )
        elif self.tmp_in_dim == 94:
            x = build_temporal_features_v2a(
                enc_out["feat_e"],
                enc_out["feat_q"],
                enc_out["feat_slots"],
                enc_out["e_probs"],
                enc_out["q_probs"],
                enc_out["slot_probs"],
                enc_out["attr_probs"],
            )
        else:
            x = build_temporal_features(
                enc_out["feat_e"],
                enc_out["feat_q"],
                enc_out["feat_slots"],
                enc_out["e_probs"],
                enc_out["q_probs"],
                enc_out["slot_probs"],
            )
        if self.has_span:
            s_lo, h_lo, ep_lo, esp_lo, qp_lo, qsp_lo, et_lo, es_lo, qs_lo = self.tmp_sess.run(None, {"seq_feat": x[None]})
            ep, esp = sigmoid_np(ep_lo[0]), sigmoid_np(esp_lo[0])
            qp, qsp = sigmoid_np(qp_lo[0]), sigmoid_np(qsp_lo[0])
            return {
                "active_slot": smooth_slots(s_lo[0].argmax(axis=-1), min_run=3),
                "hud_hidden_prob": sigmoid_np(h_lo[0]),
                "e_peak_prob": ep,
                "e_span_prob": esp,
                "q_peak_prob": qp,
                "q_span_prob": qsp,
                "e_cast_prob": self.w_pk * ep + (1.0 - self.w_pk) * esp,
                "q_cast_prob": self.w_pk * qp + (1.0 - self.w_pk) * qsp,
                "e_tap_prob": sigmoid_np(et_lo[0]),
                "e_state": es_lo[0].argmax(axis=-1),
                "q_state": qs_lo[0].argmax(axis=-1),
                "feat_e": enc_out["feat_e"],
            }
        s_lo, h_lo, ec_lo, qc_lo, et_lo, es_lo, qs_lo = self.tmp_sess.run(None, {"seq_feat": x[None]})
        return {
            "active_slot": smooth_slots(s_lo[0].argmax(axis=-1), min_run=3),
            "hud_hidden_prob": sigmoid_np(h_lo[0]),
            "e_cast_prob": sigmoid_np(ec_lo[0]),
            "q_cast_prob": sigmoid_np(qc_lo[0]),
            "e_tap_prob": sigmoid_np(et_lo[0]),
            "e_state": es_lo[0].argmax(axis=-1),
            "q_state": qs_lo[0].argmax(axis=-1),
            "feat_e": enc_out["feat_e"],
        }

    def decode_events(
        self, seq: dict[str, np.ndarray], thresh_e: float | None = None, thresh_q: float | None = None
    ) -> tuple[list[tuple[int, float]], list[tuple[int, float]]]:
        te = self.default_th_e if thresh_e is None else thresh_e
        tq = self.default_th_q if thresh_q is None else thresh_q
        if self.has_span:
            e_ev = decode_span_peaks(seq["e_peak_prob"], seq["e_span_prob"], te, min_dist=self.min_dist_e, w_pk=self.w_pk)
            q_ev = decode_span_peaks(seq["q_peak_prob"], seq["q_span_prob"], tq, min_dist=self.min_dist_q, w_pk=self.w_pk)
        else:
            e_ev = decode_peaks(seq["e_cast_prob"], te, min_dist=self.min_dist_e)
            q_ev = decode_peaks(seq["q_cast_prob"], tq, min_dist=self.min_dist_q)
        return e_ev, q_ev

    def extract_video(
        self,
        video_path: Path,
        party_shift: int | None = None,
        thresh_e: float | None = None,
        thresh_q: float | None = None,
        thresh_tap: float = 0.55,
        read_party_names: bool = True,
        start_sec: float = 0.0,
        end_sec: float = 1e9,
    ) -> dict:
        t0 = time.time()
        geom = detect_hud_geometry(video_path, party_shift=party_shift)
        if geom.layout != "pc":
            print(
                f"[hud-nn] 警告：{video_path.name} 未检测到 PC 键鼠 HUD 按键框（可能为手机触屏或手柄界面），"
                "当前 HUD 模型仅支持 PC 键鼠布局。",
                file=sys.stderr,
                flush=True,
            )
        sc = geom.scale
        e_h, e_w = E_CORE_1440[0] * sc, E_CORE_1440[1] * sc
        q_h, q_w = Q_CORE_1440[0] * sc, Q_CORE_1440[1] * sc
        s_h, s_w = SLOT_CORE_1440[0] * sc, SLOT_CORE_1440[1] * sc
        e_list, q_list, s_list = [], [], []
        frame_idxs: list[int] = []
        frame_pts: list[float] = []
        name_crops_samples: list[list[np.ndarray]] = []

        last_pts: float | None = None
        with av.open(str(video_path)) as container:
            stream = container.streams.video[0]
            stream.codec_context.thread_type = "AUTO"
            w, h = stream.codec_context.width, stream.codec_context.height
            nx0 = max(0, round(geom.party_key_x - (KEY_BOX_X - 2150.0) * sc))
            nx1 = min(w, round(geom.party_key_x - (KEY_BOX_X - 2356.0) * sc))
            for fidx, fr in enumerate(container.decode(stream)):
                pts = fr.time
                if pts is None or pts < start_sec:
                    continue
                if pts > end_sec:
                    break
                if last_pts is not None and (pts - last_pts) < STEP:
                    continue
                last_pts = pts
                img = fr.to_ndarray(format="bgr24")
                ec = cut_box(img, geom.e_center[0], geom.e_center[1], e_h, e_w, 96, 80)
                qc = cut_box(img, geom.q_center[0], geom.q_center[1], q_h, q_w, 96, 80)
                slots = [
                    cut_box(img, geom.slot_x_center, geom.slot_ys[k], s_h, s_w, 48, 96)
                    for k in range(4)
                ]
                e_list.append(ec.transpose(2, 0, 1))
                q_list.append(qc.transpose(2, 0, 1))
                s_list.append(np.stack([s.transpose(2, 0, 1) for s in slots], axis=0))
                frame_idxs.append(fidx)
                frame_pts.append(round(float(pts), 6))
                if read_party_names and nx1 > nx0 and len(frame_idxs) % 240 == 120 and len(name_crops_samples) < 10:
                    crops = []
                    for k in range(4):
                        ny0 = max(0, round(geom.slot_ys[k] - 28.0 * sc))
                        ny1 = min(h, round(geom.slot_ys[k] + 18.0 * sc))
                        if ny1 > ny0:
                            crops.append(img[ny0:ny1, nx0:nx1].copy())
                        else:
                            crops.append(np.zeros((16, max(16, nx1 - nx0), 3), dtype=np.uint8))
                    name_crops_samples.append(crops)

        if not e_list:
            return {
                "meta": {
                    "video": str(video_path.resolve()),
                    "width": w,
                    "height": h,
                    **geom.to_meta(),
                    "num_frames": 0,
                    "elapsed_sec": round(time.time() - t0, 2),
                    "fps_effective": 0.0,
                },
                "party_reads": [],
                "stretches": [],
                "casts": [],
                "taps": [],
            }

        enc_out = self.encode_frames(e_list, q_list, s_list)
        seq = self.infer_sequence(enc_out)

        # Read party names with only ~8 sampled frames (~0.15s total).
        party_reads: list[list[str]] = []
        if read_party_names and name_crops_samples:
            ocr = RapidOCR()
            flat = [c for sample in name_crops_samples for c in sample]
            res, _ = ocr.text_recognizer(flat)
            texts = [t for t, _ in (res or [])]
            for k in range(0, len(texts), 4):
                if k + 4 <= len(texts):
                    party_reads.append(texts[k : k + 4])

        active = seq["active_slot"]
        e_state = seq["e_state"]
        hid_p = seq["hud_hidden_prob"]
        feat_e = seq["feat_e"]

        stretches = []
        i = 0
        n = len(active)
        while i < n:
            j = i
            while j < n and active[j] == active[i]:
                j += 1
            stretches.append(
                {
                    "slot": int(active[i]) + 1,
                    "frame": frame_idxs[i],
                    "pts": frame_pts[i],
                    "end": frame_pts[j] if j < n else frame_pts[j - 1],
                }
            )
            i = j

        # Cluster E icon embeddings per slot to populate `icon: 1, 2, ...` for fit.ts tap-vs-hold.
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

        casts = []
        e_events, q_events = self.decode_events(seq, thresh_e=thresh_e, thresh_q=thresh_q)
        for idx, prob in e_events:
            sl = int(active[idx]) + 1
            after_e = e_state[idx : min(n, idx + 20)]
            if 3 in after_e:
                reason = "cooldown"
            elif 1 in after_e:
                reason = "icon-gone"
            elif 5 in e_state[max(0, idx - 6) : min(n, idx + 4)]:
                reason = "icon-glow"
            else:
                reason = "icon-changed"
            casts.append(
                {
                    "action": "E",
                    "slot": sl,
                    "frame": frame_idxs[idx],
                    "pts": frame_pts[idx],
                    "icon": icon_id(sl, idx),
                    "cooldown": None,
                    "status": "observed",
                    "reason": reason,
                    "confidence": round(prob, 4),
                }
            )

        for idx, prob in q_events:
            sl = int(active[idx]) + 1
            is_cut = float(hid_p[idx : min(n, idx + 15)].max()) > 0.5
            casts.append(
                {
                    "action": "Q",
                    "slot": sl,
                    "frame": frame_idxs[idx],
                    "pts": frame_pts[idx],
                    "icon": None,
                    "cooldown": None,
                    "status": "observed",
                    "reason": "cutscene" if is_cut else "no-cutscene",
                    "confidence": round(prob, 4),
                }
            )

        casts.sort(key=lambda c: c["pts"])
        taps = [
            {
                "slot": int(active[idx]) + 1,
                "frame": frame_idxs[idx],
                "pts": frame_pts[idx],
                "confidence": round(prob, 4),
            }
            for idx, prob in decode_peaks(seq["e_tap_prob"], thresh_tap, min_dist=6)
        ]

        elapsed = time.time() - t0
        return {
            "meta": {
                "video": str(video_path.resolve()),
                "width": w,
                "height": h,
                **geom.to_meta(),
                "num_frames": n,
                "elapsed_sec": round(elapsed, 2),
                "fps_effective": round(n / max(1e-3, elapsed), 1),
            },
            "party_reads": party_reads,
            "stretches": stretches,
            "casts": casts,
            "taps": taps,
        }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("video", type=Path)
    parser.add_argument("--out", type=Path)
    parser.add_argument("--encoder", type=Path, default=DEFAULT_HUD_ENCODER_ONNX)
    parser.add_argument("--temporal", type=Path, default=DEFAULT_HUD_TEMPORAL_ONNX)
    parser.add_argument("--thresh-e", type=float, default=None)
    parser.add_argument("--thresh-q", type=float, default=None)
    parser.add_argument("--start-sec", type=float, default=0.0)
    parser.add_argument("--end-sec", type=float, default=1e9)
    args = parser.parse_args()

    ext = NeuralHudExtractor(args.encoder, args.temporal)
    res = ext.extract_video(
        args.video,
        thresh_e=args.thresh_e,
        thresh_q=args.thresh_q,
        start_sec=args.start_sec,
        end_sec=args.end_sec,
    )
    print(
        f"[hud-nn] {args.video.name}: {res['meta']['num_frames']} frames in {res['meta']['elapsed_sec']}s "
        f"({res['meta']['fps_effective']} fps) | stretches={len(res['stretches'])} "
        f"E={sum(1 for c in res['casts'] if c['action'] == 'E')} Q={sum(1 for c in res['casts'] if c['action'] == 'Q')}",
        file=sys.stderr,
    )
    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(json.dumps(res, ensure_ascii=False, indent=2), encoding="utf-8")
    else:
        print(json.dumps(res, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
