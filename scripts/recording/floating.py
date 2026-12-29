#!/usr/bin/env python3
"""ONNX floating-damage detection (YOLO11n v7), digit+reject OCR (CRNN v8), and multi-frame tracker.

Models are downloaded from Hugging Face (`seavey/genshin-combat-vision`) into `.engine/models/`
by `bun run setup:ocr` / `bun run read:combat` (or overridden via `GENSHIN_AXIS_MODELS_DIR`):
- floating_dmg_yolo_v7.onnx: 2-class detector (0=damage, 1=non_damage reaction words & +healing)
- floating_dmg_ocr_v8_overlap.onnx: 48x224 BGR CRNN with 8px left pad, chars='0123456789X' ('X'=reject)
"""

from __future__ import annotations

import math
import os
from collections import Counter, defaultdict
from collections.abc import Iterator
from dataclasses import dataclass, field
from pathlib import Path

import cv2
import numpy as np
import onnxruntime as ort

# Combat center ROI for 16:9 (excludes left dummy log if present, top timer, right HUD, bottom stats).
ROI_X0, ROI_Y0, ROI_X1, ROI_Y1 = 0.298, 0.115, 0.835, 0.855
CHARS = "0123456789X"
IDX2CHAR = {i + 1: c for i, c in enumerate(CHARS)}
ELEMENTS = ("pyro", "hydro", "cryo", "electro", "anemo", "geo", "dendro", "physical")
STYLES = ("normal", "lunar", "stellar")
OCR_H, OCR_W, LEFT_PAD = 48, 224, 8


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
DEFAULT_YOLO_ONNX = DEFAULT_MODELS_DIR / "floating_dmg_yolo_v7.onnx"
DEFAULT_OCR_ONNX = DEFAULT_MODELS_DIR / "floating_dmg_ocr_v8_overlap.onnx"


def letterbox(img: np.ndarray, new_size: int = 960) -> tuple[np.ndarray, float, tuple[int, int]]:
    h, w = img.shape[:2]
    r = min(new_size / h, new_size / w)
    nw, nh = int(round(w * r)), int(round(h * r))
    resized = cv2.resize(img, (nw, nh), interpolation=cv2.INTER_LINEAR)
    dw, dh = (new_size - nw) / 2, (new_size - nh) / 2
    top, bottom = int(round(dh - 0.1)), int(round(dh + 0.1))
    left, right = int(round(dw - 0.1)), int(round(dw + 0.1))
    padded = cv2.copyMakeBorder(resized, top, bottom, left, right, cv2.BORDER_CONSTANT, value=(114, 114, 114))
    return padded, r, (left, top)


def nms_boxes(boxes: np.ndarray, scores: np.ndarray, iou_thresh: float = 0.55) -> list[int]:
    if len(boxes) == 0:
        return []
    x1, y1, x2, y2 = boxes[:, 0], boxes[:, 1], boxes[:, 2], boxes[:, 3]
    areas = np.maximum(0.0, x2 - x1) * np.maximum(0.0, y2 - y1)
    order = scores.argsort()[::-1]
    keep: list[int] = []
    while order.size > 0:
        i = int(order[0])
        keep.append(i)
        if order.size == 1:
            break
        xx1 = np.maximum(x1[i], x1[order[1:]])
        yy1 = np.maximum(y1[i], y1[order[1:]])
        xx2 = np.minimum(x2[i], x2[order[1:]])
        yy2 = np.minimum(y2[i], y2[order[1:]])
        inter = np.maximum(0.0, xx2 - xx1) * np.maximum(0.0, yy2 - yy1)
        iou = inter / (areas[i] + areas[order[1:]] - inter + 1e-6)
        order = order[1:][iou <= iou_thresh]
    return keep


def box_iou(a: tuple[int, int, int, int], b: tuple[int, int, int, int]) -> float:
    ix0, iy0 = max(a[0], b[0]), max(a[1], b[1])
    ix1, iy1 = min(a[2], b[2]), min(a[3], b[3])
    if ix1 <= ix0 or iy1 <= iy0:
        return 0.0
    inter = (ix1 - ix0) * (iy1 - iy0)
    area_a = max(1, (a[2] - a[0]) * (a[3] - a[1]))
    area_b = max(1, (b[2] - b[0]) * (b[3] - b[1]))
    return inter / (area_a + area_b - inter)


def edit_distance(a: str, b: str) -> int:
    if a == b:
        return 0
    dp = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        prev, dp[0] = dp[0], i
        for j, cb in enumerate(b, 1):
            prev, dp[j] = dp[j], min(dp[j] + 1, dp[j - 1] + 1, prev + (ca != cb))
    return dp[-1]


def classify_element_from_crop(crop_bgr: np.ndarray) -> str:
    """Estimate Genshin damage element from bright foreground glyph HSV pixels."""
    if crop_bgr.size == 0:
        return "unknown"
    hsv = cv2.cvtColor(crop_bgr, cv2.COLOR_BGR2HSV)
    v, s, h = hsv[..., 2], hsv[..., 1], hsv[..., 0]
    mask = v >= max(float(np.percentile(v, 70)), 140.0)
    if mask.sum() < 12:
        return "unknown"
    med_h, med_s = float(np.median(h[mask])), float(np.median(s[mask]))
    if med_s < 28:
        return "physical"
    if med_h <= 18 or med_h >= 165:
        return "pyro"
    if 19 <= med_h <= 34:
        return "geo"
    if 35 <= med_h <= 74:
        return "dendro"
    if 75 <= med_h <= 88:
        return "anemo"
    if 89 <= med_h <= 102:
        return "cryo"
    if 103 <= med_h <= 125:
        return "hydro"
    if 126 <= med_h <= 164:
        return "electro"
    return "unknown"


class DigitReader:
    """OCR only, so a second reader can share detections without loading another YOLO."""

    def __init__(self, ocr_onnx: Path, threads: int = 4):
        opts = ort.SessionOptions()
        opts.intra_op_num_threads = threads
        self.ocr = ort.InferenceSession(str(ocr_onnx), sess_options=opts, providers=["CPUExecutionProvider"])
        self.ocr_in = self.ocr.get_inputs()[0].name
        self.ocr_has_attrs = len(self.ocr.get_outputs()) >= 3

    def read_crop(self, crop_bgr: np.ndarray) -> tuple[str, float, bool, str, str]:
        """Run DigitCRNN (v2 or v3). Returns (text, conf, rejected, element, style)."""
        h, w = crop_bgr.shape[:2]
        avail_w = OCR_W - LEFT_PAD * 2
        scale = min(avail_w / max(1, w), OCR_H / max(1, h))
        nw, nh = max(1, int(w * scale)), max(1, int(h * scale))
        resized = cv2.resize(crop_bgr, (nw, nh), interpolation=cv2.INTER_AREA if scale < 1 else cv2.INTER_CUBIC)
        canvas = np.zeros((OCR_H, OCR_W, 3), dtype=np.uint8)
        oy = (OCR_H - nh) // 2
        canvas[oy : oy + nh, LEFT_PAD : LEFT_PAD + nw] = resized
        x = (canvas.astype(np.float32).transpose(2, 0, 1) / 255.0)[None, ...]

        outputs = self.ocr.run(None, {self.ocr_in: x})
        logits = outputs[0][0]  # [56, 12]
        shifted = logits - logits.max(axis=-1, keepdims=True)
        probs = np.exp(shifted)
        probs /= probs.sum(axis=-1, keepdims=True)

        pred_ids = probs.argmax(axis=-1)
        chars: list[str] = []
        char_probs: list[float] = []
        prev = 0
        for t, idx in enumerate(pred_ids):
            idx_i = int(idx)
            if idx_i != 0 and idx_i != prev:
                chars.append(IDX2CHAR[idx_i])
                char_probs.append(float(probs[t, idx_i]))
            prev = idx_i
        text = "".join(chars)
        conf = float(np.mean(char_probs)) if char_probs else 0.0
        if "X" in text or len(text) < 2:
            return text, conf, True, "unknown", "normal"

        if self.ocr_has_attrs and len(outputs) >= 3:
            el_idx = int(outputs[1][0].argmax())
            st_idx = int(outputs[2][0].argmax())
            element = ELEMENTS[el_idx] if 0 <= el_idx < len(ELEMENTS) else "unknown"
            style = STYLES[st_idx] if 0 <= st_idx < len(STYLES) else "normal"
        else:
            element = classify_element_from_crop(crop_bgr)
            style = "normal"
        return text, conf, False, element, style

    def read_digits(self, crop_bgr: np.ndarray) -> tuple[str, float, bool]:
        """Backward-compatible wrapper returning (text, conf, rejected)."""
        text, conf, rejected, _, _ = self.read_crop(crop_bgr)
        return text, conf, rejected


class FloatingDamageV2(DigitReader):
    def __init__(
        self,
        yolo_onnx: Path = DEFAULT_YOLO_ONNX,
        ocr_onnx: Path = DEFAULT_OCR_ONNX,
        imgsz: int = 960,
        threads: int = 4,
    ):
        super().__init__(ocr_onnx, threads)
        opts = ort.SessionOptions()
        opts.intra_op_num_threads = threads
        providers = ["CPUExecutionProvider"]
        self.yolo = ort.InferenceSession(str(yolo_onnx), sess_options=opts, providers=providers)
        self.yolo_in = self.yolo.get_inputs()[0].name
        self.imgsz = imgsz

    def detect(
        self, roi_bgr: np.ndarray, conf_thresh: float = 0.35, iou_thresh: float = 0.55
    ) -> tuple[list[dict], list[dict]]:
        """Run class-agnostic NMS over (damage, non_damage) and return (damage_dets, non_damage_dets)."""
        img_lb, r, (pad_x, pad_y) = letterbox(roi_bgr, self.imgsz)
        rgb = cv2.cvtColor(img_lb, cv2.COLOR_BGR2RGB)
        blob = (rgb.astype(np.float32) / 255.0).transpose(2, 0, 1)[None, ...]
        out = self.yolo.run(None, {self.yolo_in: blob})[0][0]  # [6, N]
        preds = out.T  # [N, 6]: cx, cy, w, h, p_damage, p_non_damage
        class_scores = preds[:, 4:]
        cls_ids = class_scores.argmax(axis=1)
        confs = class_scores[np.arange(len(preds)), cls_ids]
        mask = confs >= conf_thresh
        if not np.any(mask):
            return [], []

        preds, cls_ids, confs = preds[mask], cls_ids[mask], confs[mask]
        cx, cy, bw, bh = preds[:, 0], preds[:, 1], preds[:, 2], preds[:, 3]
        x0 = (cx - bw / 2 - pad_x) / r
        y0 = (cy - bh / 2 - pad_y) / r
        x1 = (cx + bw / 2 - pad_x) / r
        y1 = (cy + bh / 2 - pad_y) / r
        boxes = np.stack([x0, y0, x1, y1], axis=1)

        keep = nms_boxes(boxes, confs, iou_thresh=iou_thresh)
        rh, rw = roi_bgr.shape[:2]
        dmg_dets, non_dets = [], []
        for idx in keep:
            bx0 = max(0, int(math.floor(boxes[idx, 0])))
            by0 = max(0, int(math.floor(boxes[idx, 1])))
            bx1 = min(rw, int(math.ceil(boxes[idx, 2])))
            by1 = min(rh, int(math.ceil(boxes[idx, 3])))
            if bx1 - bx0 < 14 or by1 - by0 < 12:
                continue
            item = {"bbox": (bx0, by0, bx1, by1), "cls": int(cls_ids[idx]), "det_conf": float(confs[idx])}
            if item["cls"] == 0:
                dmg_dets.append(item)
            else:
                non_dets.append(item)
        return dmg_dets, non_dets


@dataclass
class Observation:
    frame: int
    pts: float
    bbox: tuple[int, int, int, int]
    element: str
    det_conf: float
    text: str
    ocr_conf: float
    style: str = "normal"


def _height(o: Observation) -> int:
    return o.bbox[3] - o.bbox[1]


def _hit_groups(obs: list[Observation], tick: float = 1.0) -> Iterator[list[Observation]]:
    """A moving box can follow successive hits. Split only at corroborated changes."""
    start = 0
    stable = None
    last_stable = 0
    for i, current in enumerate(obs):
        text = current.text
        if len(text) < 3 or sum(o.text == text for o in obs[i:i + 5]) < 4:
            continue
        # A clipped leading digit can prevent a stable string even when several
        # frames agree on the old element, followed by a different-colour hit.
        if stable is None and i - start >= 4 and current.element != "unknown":
            prior = obs[i - 4:i]
            if (
                prior[0].element not in ("unknown", current.element)
                and all(o.element == prior[0].element for o in prior)
                and all(o.element == current.element for o in obs[i:i + 4])
            ):
                candidate, count = Counter(o.text for o in obs[start:i]).most_common(1)[0]
                if count >= 2 and len(candidate) >= 3:
                    stable = candidate
                    last_stable = i - 1
        if stable is not None:
            # A new pop grows sharply and stays large for more than one sample.
            tail = _height(obs[i - 1])
            pop = (
                _height(current) > 1.6 * tail
                and _height(obs[i + 1]) > 1.3 * tail
                and i - start >= 3
            )
            # Partial digits entering/leaving the crop and one-digit OCR changes
            # are alternatives for the same hit, not independent votes for a hit.
            changed = (
                text not in stable
                and stable not in text
                and edit_distance(text, stable) > 1
                and sum(o.text == text for o in obs[i:i + 8]) >= 5
            )
            if pop or changed:
                split = i
                if changed and not pop:
                    # Include the initial enlarged, often blurry frames of the new hit.
                    for j in range(i, last_stable + 2, -1):
                        if _height(obs[j]) > 1.5 * _height(obs[j - 1]) or (obs[j].frame - obs[j - 1].frame) * tick >= 6:
                            split = j
                            break
                yield obs[start:split]
                start = split
        stable = text
        last_stable = i
    yield obs[start:]


def _choose_digits(valid: list[Observation], votes: dict[str, float]) -> str:
    """Prefer observed complete readings over border truncation or glued neighbours."""
    best = max(votes, key=votes.get)
    if len(votes) == 1:
        return best
    counts = Counter(o.text for o in valid)
    # At the left boundary a leading digit can disappear for most of a track.
    if sum(o.text == best and o.bbox[0] <= 0.05 * _height(o) for o in valid) > counts[best] / 2:
        complete = [
            s for s in votes
            if s != best and s.endswith(best) and counts[s] >= 2 and votes[s] >= votes[best] * 0.45
        ]
        if complete:
            return max(complete, key=votes.get)
    # A repeatedly observed number with extra digits on *both* sides in
    # different frames is stronger evidence than any single glued variant.
    if len(best) >= 6 and counts[best] <= len(valid) / 3:
        for s in sorted(votes, key=votes.get, reverse=True):
            if s == best or len(s) < 3 or counts[s] < 3 or s not in best:
                continue
            left = sum(n for t, n in counts.items() if t != s and t.endswith(s))
            right = sum(n for t, n in counts.items() if t != s and t.startswith(s))
            support = sum(n for t, n in counts.items() if t.endswith(s) or t.startswith(s))
            if min(left, right) >= 2 and support >= 0.7 * len(valid):
                return s
    # CTC can drop a digit inside a shrinking or blurred number. Neighbouring
    # numbers only add digits at the ends, so matching ends point to a dropped one.
    # 8877 over 877 still counts as a digit added at the end.
    # Readings of six digits or more may be glued, where this does not hold.
    complete = [
        s for s in votes
        if len(best) < 6 and len(s) == len(best) + 1 and s[0] == best[0] and s[-1] == best[-1] and best not in (s[1:], s[:-1])
        and edit_distance(s, best) == 1
        and counts[s] >= 2 and votes[s] >= votes[best] * 0.45
    ]
    if complete:
        return max(complete, key=votes.get)
    return best


@dataclass
class Track:
    tid: int
    obs: list[Observation] = field(default_factory=list)
    covers: Track | None = None  # the shrunken number this one popped up over

    @property
    def last(self) -> Observation:
        return self.obs[-1]

    def finalize(self, temporal=None) -> dict | None:
        valid = [o for o in self.obs if len(o.text) >= 2 and o.text.isdigit()]
        if not valid:
            return None
        votes: dict[str, float] = defaultdict(float)
        for o in valid:
            votes[o.text] += o.det_conf * (o.ocr_conf**2)
        best_text = _choose_digits(valid, votes)
        matching = [o for o in valid if o.text == best_text]
        element = Counter(o.element for o in matching).most_common(1)[0][0]
        if temporal is not None:
            best_text, element, support = temporal.select(valid, best_text, element)
            matching = [o for o in valid if o.text == best_text]
        vote_share = votes[best_text] / max(1e-6, sum(votes.values()))

        candidates = [o for o in matching if o.element == element] if temporal is not None else matching
        peak = max(candidates, key=lambda o: o.det_conf * o.ocr_conf)
        style = Counter(o.style for o in matching).most_common(1)[0][0]
        return {
            "tid": self.tid,
            **({"temporal_support": round(support, 4)} if temporal is not None else {}),
            "first_frame": self.obs[0].frame,
            "last_frame": self.obs[-1].frame,
            "peak_frame": peak.frame,
            "first_pts": round(self.obs[0].pts, 4),
            "peak_pts": round(peak.pts, 4),
            "damage": int(best_text),
            "text": best_text,
            "element_est": element,
            "style_est": style,
            "track_len": len(self.obs),
            "match_votes": len(matching),
            "vote_share": round(vote_share, 3),
            "det_conf": round(peak.det_conf, 3),
            "ocr_conf": round(peak.ocr_conf, 3),
            "confidence": round(peak.det_conf * peak.ocr_conf * (0.6 + 0.4 * vote_share), 3),
            "first_bbox": list(self.obs[0].bbox),
            "last_bbox": list(self.obs[-1].bbox),
            "peak_bbox": list(peak.bbox),
        }


class DamageTracker:
    """Gaps are in 1/60 s, so a number may stay hidden equally long at any frame rate."""

    def __init__(self, max_gap: int = 10, fps: float = 60.0, split_pops: bool = True):
        self.max_gap = max_gap
        self.split_pops = split_pops
        self.tick = round(60.0 / fps, 2)
        self.next_id = 1
        self.active: list[Track] = []
        self.closed: list[Track] = []

    def update(self, frame: int, observations: list[Observation]) -> None:
        still_active = []
        for tr in self.active:
            if (frame - tr.last.frame) * self.tick > self.max_gap:
                self.closed.append(tr)
            else:
                still_active.append(tr)
        self.active = still_active

        pairs: list[tuple[float, int, int]] = []
        covered: dict[int, tuple[float, Track]] = {}
        for oi, ob in enumerate(observations):
            ox, oy = (ob.bbox[0] + ob.bbox[2]) * 0.5, (ob.bbox[1] + ob.bbox[3]) * 0.5
            oh = max(16.0, ob.bbox[3] - ob.bbox[1])
            for ti, tr in enumerate(self.active):
                lb = tr.last.bbox
                lx, ly = (lb[0] + lb[2]) * 0.5, (lb[1] + lb[3]) * 0.5
                lh = max(16.0, lb[3] - lb[1])
                iou = box_iou(ob.bbox, lb)
                dist = math.hypot(ox - lx, oy - ly) / max(oh, lh)
                same_text = ob.text == tr.last.text and len(ob.text) >= 2
                near_text = len(ob.text) >= 3 and len(tr.last.text) >= 3 and edit_distance(ob.text, tr.last.text) <= 1
                size_ratio = min(oh, lh) / max(oh, lh)

                if (
                    iou >= 0.22
                    or (same_text and dist <= 2.3 and size_ratio >= 0.45)
                    or (near_text and dist <= 1.3 and size_ratio >= 0.55)
                    or (dist <= 0.85 and size_ratio >= 0.65)
                ):
                    score = iou * 2.0 + max(0.0, 2.0 - dist) + (1.8 if same_text else 0.7 if near_text else 0.0)
                    # Numbers pop up large and only shrink. A much larger box is a new hit
                    # covering an old one, even when both show the same value.
                    if self.split_pops and oh > 1.6 * lh:
                        covered[oi] = max(covered.get(oi, (0.0, tr)), (score, tr), key=lambda c: c[0])
                    else:
                        pairs.append((score, ti, oi))

        pairs.sort(reverse=True)
        used_t: set[int] = set()
        used_o: set[int] = set()
        for _, ti, oi in pairs:
            if ti in used_t or oi in used_o:
                continue
            self.active[ti].obs.append(observations[oi])
            used_t.add(ti)
            used_o.add(oi)

        for oi, ob in enumerate(observations):
            if oi not in used_o:
                self.active.append(Track(self.next_id, [ob], covered[oi][1] if oi in covered else None))
                self.next_id += 1

    def _settled(self) -> Iterator[Track]:
        """One oversized sample in place of a number is a detector spike: return it to that number."""
        spikes: dict[int, list[Observation]] = defaultdict(list)
        tracks = []
        for tr in self.closed + self.active:
            old = tr.covers
            if (
                old is not None
                and len(tr.obs) == 1
                and old.last.frame > tr.last.frame
                and all(o.frame != tr.last.frame for o in old.obs)
                and any(edit_distance(o.text, tr.last.text) <= 1 for o in old.obs)
            ):
                spikes[id(old)] += tr.obs
            else:
                tracks.append(tr)
        for tr in tracks:
            extra = spikes.get(id(tr))
            yield Track(tr.tid, sorted(tr.obs + extra, key=lambda o: o.frame)) if extra else tr

    def finish(self, min_len: int = 2, temporal=None) -> list[dict]:
        out = []
        simultaneous = defaultdict(list)
        next_id = self.next_id
        for tr in self._settled():
            groups = ((part, j) for g in _hit_groups(tr.obs, self.tick)
                      for j, part in enumerate(temporal.split(g) if temporal is not None else [g]))
            for i, (group, boundary) in enumerate(groups):
                fin = Track(tr.tid if not i else next_id, group).finalize(temporal)
                if i:
                    next_id += 1
                if fin is None:
                    continue
                if fin["track_len"] >= min_len or (
                    fin["det_conf"] >= 0.68 and fin["ocr_conf"] >= 0.90 and len(fin["text"]) >= 3
                ):
                    if boundary:
                        fin["temporal_start"] = True
                    out.append(fin)
                    for o in group:
                        if o.text == fin["text"]:
                            simultaneous[o.frame, o.text].append((fin["tid"], o.bbox))
        # Compare positions at the same instant. The last box of a long track
        # can pass through the initial position of a different number.
        apart = Counter()
        for boxes in simultaneous.values():
            for j, (tid, box) in enumerate(boxes):
                for other, bbox in boxes[:j]:
                    if box_iou(box, bbox) < .1:
                        apart[min(tid, other), max(tid, other)] += 1
        parallel = defaultdict(list)
        for (a, b), count in apart.items():
            if count >= 2:
                parallel[a].append(b)
                parallel[b].append(a)
        for hit in out:
            if hit["tid"] in parallel:
                hit["parallel_tids"] = sorted(parallel[hit["tid"]])
        out.sort(key=lambda r: (r["first_frame"], r["tid"]))
        return out


def merge_fragmented_tracks(
    tracks: list[dict], max_frame_gap: int = 18, max_span: int = 38, fps: float = 60.0
) -> list[dict]:
    """Merge sequential track fragments caused by brief occlusion of the same floating number.

    Both limits are in 1/60 s.
    """
    tick = round(60.0 / fps, 2)
    merged: list[dict] = []
    aliases = {}
    for cur in sorted(tracks, key=lambda r: (r["first_frame"], r["tid"])):
        matched_prev = None
        cx0, cy0, cx1, cy1 = cur["first_bbox"]
        ccx, ccy, ch = (cx0 + cx1) * 0.5, (cy0 + cy1) * 0.5, max(16.0, cy1 - cy0)
        separated_at = None
        for prev in reversed(merged):
            if cur.get("temporal_start"):
                break
            if (cur["first_frame"] - prev["last_frame"]) * tick > max_frame_gap:
                continue
            if cur["first_frame"] <= prev["last_frame"]:
                continue
            if (cur["last_frame"] - prev["first_frame"]) * tick > max_span:
                continue
            if prev["text"] != cur["text"] and not (
                len(prev["text"]) >= 4 and len(cur["text"]) >= 4 and edit_distance(prev["text"], cur["text"]) <= 1
            ):
                continue
            px0, py0, px1, py1 = prev["last_bbox"]
            pcx, pcy, ph = (px0 + px1) * 0.5, (py0 + py1) * 0.5, max(16.0, py1 - py0)
            if math.hypot(ccx - pcx, ccy - pcy) / max(ch, ph) > 2.4:
                continue
            if ch > 1.6 * ph:
                # A new hit of the same value. Do not stitch it to anything
                # that had already ended when the hit before it appeared.
                separated_at = prev["first_frame"]
                continue
            if separated_at is not None and prev["last_frame"] < separated_at:
                continue
            matched_prev = prev
            break
        if matched_prev is None:
            merged.append(cur)
        else:
            aliases[cur["tid"]] = matched_prev["tid"]
            if "parallel_tids" in cur:
                matched_prev["parallel_tids"] = [*matched_prev.get("parallel_tids", ()), *cur["parallel_tids"]]
            matched_prev["last_frame"] = max(matched_prev["last_frame"], cur["last_frame"])
            matched_prev["last_bbox"] = cur["last_bbox"]
            matched_prev["track_len"] += cur["track_len"]
            same = matched_prev["text"] == cur["text"]
            if same:
                matched_prev["match_votes"] += cur["match_votes"]
            if cur["confidence"] > matched_prev["confidence"]:
                if not same:
                    matched_prev["match_votes"] = cur["match_votes"]
                for k in ("damage", "text", "peak_frame", "peak_pts", "peak_bbox", "det_conf", "ocr_conf",
                          "element_est", "style_est", "vote_share", "confidence"):
                    matched_prev[k] = cur[k]
    # Both sides of a simultaneous pair may have been stitched to earlier fragments.
    for hit in merged:
        if "parallel_tids" in hit:
            hit["parallel_tids"] = sorted({aliases.get(t, t) for t in hit["parallel_tids"]})
    return merged
