"""Shared OBS context, sequence features and optional ONNX damage reader."""
from collections import Counter
from math import log
from pathlib import Path
import re

import numpy as np
import onnxruntime as ort

from floating import ELEMENTS, STYLES, _height, box_iou, edit_distance

# Normalize common HUD OCR variants. Unknown names provide no character prior.
ROSTER = ("薇斯纳", "枫原万叶", "阿蕾奇诺", "希诺宁", "尼可", "玛薇卡", "茜特菈莉",
          "瓦雷莎", "砂糖", "纳西妲", "夜兰", "八重神子", "班尼特", "丝柯克", "芙宁娜",
          "达妮卡", "安娜丝塔夏", "伊涅芙", "桑多涅", "哥伦比娅", "珊瑚宫心海")
ALIASES = {"枫原方叶": "枫原万叶", "阿蓄奇诺": "阿蕾奇诺", "茜特莉": "茜特菈莉",
           "纳西姐": "纳西妲", "伊湿芙": "伊涅芙", "桑多湿": "桑多涅"}


def canonical(name):
    name = re.sub(r"[^\u4e00-\u9fff]", "", name or "")
    return ALIASES.get(name, name)


class Context:
    def __init__(self, hud=None, keys=()):
        hud = hud or {}
        self.party = {}
        for slot in range(4):
            names = Counter(canonical(row[slot]) for row in hud.get("party_reads", []) if len(row) > slot)
            names.pop("", None)
            if names:
                self.party[slot + 1] = names.most_common(1)[0][0]
        self.stretches = hud.get("stretches", [])
        self.casts = hud.get("casts", [])
        self.keys = keys

    def active(self, t):
        return next((s["slot"] for s in self.stretches if s["pts"] <= t < s["end"]), None)

    def features(self, t):
        slot = self.active(t)
        actor = self.party.get(slot)
        vec = [n in self.party.values() for n in ROSTER] + [actor == n for n in ROSTER]
        for kind in ("E", "Q"):
            past = [c for c in self.casts if c["action"] == kind and 0 <= t - c["pts"] <= 6]
            recent = max(past, key=lambda c: c["pts"], default=None)
            vec.extend([bool(recent), 1 - (t - recent["pts"]) / 6 if recent else 0,
                        bool(recent and recent["slot"] == slot)])
        # OBS key presses are evidence of an attempt. They never create a cast.
        vec.append(any(0 <= t - k <= 1.25 for k in self.keys))
        return vec


def features(obs, context):
    """No target values, simulated damage or clip identifiers enter the network."""
    counts = Counter(o.text for o in obs)
    pairs = Counter((o.text, o.element) for o in obs)
    n = len(obs)
    rows = []
    for i, o in enumerate(obs):
        prev = obs[max(0, i - 1)]
        nxt = obs[min(n - 1, i + 1)]
        x, y, r, b = o.bbox
        px, py, pr, pb = prev.bbox
        h, ph = max(_height(o), 1), max(_height(prev), 1)
        before = obs[max(0, i - 5):i]
        after = obs[i:i + 5]
        rows.append([
            o.det_conf, o.ocr_conf, min(1., (1 - o.ocr_conf) * 20),
            h / 120, (r - x) / h / max(1, len(o.text)), x <= 1 or y <= 1,
            i / n, min(n, 32) / 32, min(1., (o.pts - obs[0].pts)),
            min(1., (o.pts - prev.pts) * 10), log(h / ph), log(max(1, _height(nxt)) / h),
            min(abs(x + r - px - pr) / (2 * ph), 3), min(abs(y + b - py - pb) / (2 * ph), 3),
            box_iou(o.bbox, prev.bbox), o.element == prev.element, o.text == prev.text,
            edit_distance(o.text, prev.text) / 6, len(o.text) / 7, counts[o.text] / n,
            pairs[o.text, o.element] / n, sum(q.text == o.text for q in before) / 5,
            sum(q.text == o.text for q in after) / 5,
            sum(m for k, m in counts.items() if k != o.text and k in o.text) / n,
            sum(m for k, m in counts.items() if k != o.text and o.text in k) / n,
            *[o.element == e for e in ELEMENTS], *[o.style == s for s in STYLES],
            *context.features(o.pts),
        ])
    return np.array(rows, dtype=np.float32)


def choose(obs, scores, baseline):
    """Only select digit/element pairs seen together in multiple frames."""
    candidates = {}
    for o, p in zip(obs, scores, strict=True):
        if len(o.text) >= 2 and o.text.isdigit():
            candidates.setdefault((o.text, o.element), []).append(float(p))
    if len(candidates) < 2:
        return baseline
    ranks = {k: np.mean(sorted(v, reverse=True)[:3]) + .025 * min(5, len(v))
             for k, v in candidates.items()}
    top = max(ranks, key=ranks.get)
    if (len(candidates[top]) < 2 or ranks[top] < .68
            or ranks[top] < ranks.get(baseline, 0) + .05):
        return baseline
    return top


def track_scores(scores):
    """Optional third head: discount observations belonging to a neighbouring hit."""
    if scores.shape[1] == 2:
        return scores
    return scores[:, :2] * scores[:, 2:3]


def segments(obs, starts):
    """Require an actual new pop and sustained evidence on each side of a split."""
    start = 0
    for i in range(3, len(obs) - 1):
        if starts[i] < .8 or i - start < 3 or _height(obs[i]) < 1.15 * _height(obs[i - 1]):
            continue
        left, right = obs[start:i], obs[i:i + 5]
        text, count = Counter(o.text for o in right).most_common(1)[0]
        if count < 2 or len(text) < 3 or max(Counter(o.text for o in left).values()) < 2:
            continue
        yield left
        start = i
    yield obs[start:]


class TemporalReader:
    def __init__(self, path: Path, hud=None, keys=()):
        opts = ort.SessionOptions()
        opts.intra_op_num_threads = 1
        self.session = ort.InferenceSession(str(path), sess_options=opts, providers=["CPUExecutionProvider"])
        self.context = Context(hud, keys)
        self.splits = self.changes = 0

    def predict(self, group):
        x = features(group, self.context)
        return track_scores(self.session.run(None, {"sequence": x[None]})[0][0])

    def split(self, group):
        if len(group) < 5:
            yield group
            return
        for i, part in enumerate(segments(group, self.predict(group)[:, 1])):
            self.splits += int(i != 0)
            yield part

    def filter_overlaps(self, tracks):
        """Discard unstable small tails only inside a well-supported matching-element hit."""
        kept, conflicts = [], []
        for h in tracks:
            if (h["track_len"] < 5 or h["match_votes"] > 2 or h["vote_share"] >= .3
                    or h.get("temporal_support", 1.) >= .25 or h.get("temporal_start")):
                kept.append(h)
                continue
            box = h["first_bbox"]
            other = next((p for p in reversed(kept)
                          if p["first_frame"] < h["first_frame"] and p["last_frame"] >= h["last_frame"]
                          and p["element_est"] == h["element_est"] and p["match_votes"] >= 5
                          and p["vote_share"] >= .6 and p["text"] != h["text"]
                          and box[3] - box[1] < .6 * (p["first_bbox"][3] - p["first_bbox"][1])
                          and max(box_iou(box, p[k]) for k in ("first_bbox", "peak_bbox", "last_bbox")) >= .1),
                         None)
            if other is None:
                kept.append(h)
            else:
                conflicts.append(dict(hit=h, overlaps_tid=other["tid"]))
        return kept, conflicts

    def select(self, group, text, element):
        if len(group) < 3 or all(o.text == text and o.element == element for o in group):
            return text, element, 1.
        scores = self.predict(group)[:, 0]
        choice = choose(group, scores, (text, element))
        self.changes += int(choice != (text, element))
        support = max(float(p) for o, p in zip(group, scores) if (o.text, o.element) == choice)
        return choice[0], choice[1], support
