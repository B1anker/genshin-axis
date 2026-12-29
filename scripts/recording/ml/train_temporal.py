"""Learn OCR reliability and new-hit boundaries from labelled OBS observations."""
import argparse
from collections import Counter, defaultdict
from dataclasses import replace
import json
from pathlib import Path
import random
import sys

import numpy as np
import onnxruntime as ort
import torch
from torch import nn
from torch.nn.utils.rnn import pack_padded_sequence, pad_packed_sequence, pad_sequence

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from floating import DamageTracker, Observation, Track, _height, _hit_groups, box_iou
from temporal import Context, choose, features, segments, track_scores


class TemporalNet(nn.Module):
    def __init__(self, width, association=False):
        super().__init__()
        self.proj = nn.Sequential(nn.Linear(width, 48), nn.SiLU(), nn.Dropout(.12))
        self.gru = nn.GRU(48, 40, bidirectional=True, batch_first=True)
        self.head = nn.Linear(80, 3 if association else 2)

    def forward(self, x, lengths=None):
        seq = self.proj(x)
        if lengths is not None:
            seq = pack_padded_sequence(seq, lengths, batch_first=True, enforce_sorted=False)
        seq, _ = self.gru(seq)
        if lengths is not None:
            seq, _ = pad_packed_sequence(seq, batch_first=True)
        return self.head(seq)


def collect(doc, excluded, neighbors=None):
    # Link only by box overlap on the annotated frame, independently of OCR.
    tracker = DamageTracker(max_gap=12)
    labels = defaultdict(list)
    ctx = Context(doc["hud"], doc["keys"])
    by_frame = defaultdict(list)
    for a in doc["anchors"]:
        by_frame[a["frame"]].append(a)

    def exclude(a, why):
        excluded.append(dict(clip=doc["clip"], video=doc["video"], frame=a["frame"],
                             box=a["box"], text=a["text"], element=a["element"], reason=why))

    for i, t, readings in doc["frames"]:
        obs = [Observation(i, t, b, e, d, n, c, s) for b, n, e, s, c, d in readings]
        tracker.update(i, obs)
        if neighbors is not None:
            # A simultaneous, spatially separate box cannot belong to this
            # observation, even when its OCR text and element are identical.
            for o in obs:
                peers = [p for p in obs if box_iou(o.bbox, p.bbox) < .1]
                if peers:
                    neighbors[ctx, i, tuple(o.bbox)] = peers
        pending = defaultdict(list)
        for a in by_frame[i]:
            candidates = sorted(((box_iou(a["box"], o.bbox), j) for j, o in enumerate(obs)), reverse=True)
            if not candidates or candidates[0][0] < .5:
                exclude(a, "no_match")
            elif len(candidates) > 1 and candidates[0][0] - candidates[1][0] < .1:
                exclude(a, "overlap")
            else:
                pending[candidates[0][1]].append(a)
        for j, anchors in pending.items():
            if len(anchors) == 1:
                labels[id(obs[j])] = anchors
            else:
                for a in anchors:
                    exclude(a, "collision")
    for track in tracker.closed + tracker.active:
        for group in _hit_groups(track.obs):
            anchors = [a for o in group for a in labels.get(id(o), [])]
            if not anchors:
                continue
            targets = {(a["text"], a["element"]) for a in anchors}
            if len(targets) != 1 or len(group) < 2:
                for a in anchors:
                    exclude(a, "conflict" if len(targets) != 1 else "singleton")
                continue
            target = targets.pop()
            # A reviewed burst can supply two distinct anchors of the same
            # value inside one track. Locate the intervening pop by its scale.
            starts = []
            reviewed = set(doc.get("reviewed_burst", []))
            times = sorted({a["frame"] for a in anchors if a["image"] in reviewed})
            for lo, hi in zip(times, times[1:]):
                ratio, j = max((_height(b) / _height(a), k)
                               for k, (a, b) in enumerate(zip(group, group[1:]), 1)
                               if lo < b.frame <= hi)
                if ratio >= 1.15:
                    starts.append(j)
            yield group, ctx, target, starts


def reviewed_rows(path, data):
    """Separate hand-reviewed hit sequences, allowing changes within one skill."""
    for clip, groups in json.loads(path.read_text()).items():
        if len(clip) != 20 or any(c not in "0123456789abcdef" for c in clip):
            raise ValueError("Invalid recording ID")
        doc = json.loads((data / (clip + ".json")).read_text())
        if doc["split"] != "train" or doc["clip"] != clip:
            raise ValueError("Extra supervision must come from a training recording")
        ctx = Context(doc["hud"], doc["keys"])
        for hits in groups:
            obs, labels, starts = [], [], []
            for hit in hits:
                if obs:
                    starts.append(len(obs))
                for frame, pts, box, value, elem, style, conf, det in hit["observations"]:
                    if obs and frame <= obs[-1].frame:
                        raise ValueError("Review frames must increase")
                    obs.append(Observation(frame, pts, box, elem, det, value, conf, style))
                    labels.append((hit["text"], hit["element"]))
            # A readable number does not establish how many times it appeared.
            if any(hit.get("count_unknown") for hit in hits):
                starts = None
            yield obs, ctx, labels, starts


def augment(obs):
    # Concatenate shrinking real observations to mimic successive same-value hits.
    # Vary position, duration and scale. Never generate validation sequences.
    a = random.randint(3, len(obs) - 1)
    b = random.randint(0, len(obs) - 3)
    gap = random.choice((2, 4, 6))
    dt = obs[a - 1].pts + gap / 60 - obs[b].pts
    df = obs[a - 1].frame + gap - obs[b].frame
    scale = max(1., _height(obs[a - 1]) / _height(obs[b]) * random.uniform(1.15, 2.25))
    dx, dy = random.randint(-36, 36), random.randint(-75, 75)
    group = obs[:a]
    for o in obs[b:]:
        x, y, r, f = o.bbox
        box = (x + dx, y + dy, x + dx + round((r-x)*scale), y + dy + round((f-y)*scale))
        group.append(replace(o, pts=o.pts + dt, frame=o.frame + df, bbox=box))
    return group, [a]


def tensors(row, training=False, neighbors=None):
    obs, ctx, target, starts = row
    if isinstance(target, list):
        ctx = Context() if training and random.random() < .27 else ctx
        y = [[(o.text, o.element) == label, -1 if starts is None else i in starts]
             for i, (o, label) in enumerate(zip(obs, target, strict=True))]
        if neighbors is not None:
            for label in y:
                label.append(-1 if starts is None else 1)
        return torch.from_numpy(features(obs, ctx)), torch.tensor(y, dtype=torch.float32)
    foreign = None
    if training:
        if len(obs) >= 5 and not starts and random.random() < .38 and sum(o.text == target[0] for o in obs) >= 4:
            obs, starts = augment(obs)
        elif neighbors is not None and len(obs) >= 4 and not starts and random.random() < .6:
            choices = [(i, peers) for i, o in enumerate(obs[1:-1], 1)
                       if (o.text, o.element) == target and
                       (peers := neighbors.get((ctx, o.frame, tuple(o.bbox))))]
            if choices:
                foreign, peers = random.choice(choices)
                obs = list(obs)
                obs[foreign] = random.choice(peers)
        if random.random() < .27:
            ctx = Context()
        if random.random() < .32 and len(obs) >= 4:
            # A persistent prefix/suffix or dropped digit can steal the vote.
            t = target[0]
            bad = random.choice([t[1:], t[:-1], t[0]+t, t+t[-1]])
            i = random.randrange(len(obs) - 1)
            j = min(len(obs), i + random.randint(1, len(obs) - 2))
            obs = [replace(o, text=bad) if i <= k < j and o.text == t else o for k, o in enumerate(obs)]
    y = [[(o.text, o.element) == target, i in starts] for i, o in enumerate(obs)]
    if neighbors is not None:
        for i, label in enumerate(y):
            # Unknown ownership must not become a negative training example.
            if i == foreign:
                y[i] = [-1, -1, 0]
            else:
                label.append(1 if label[0] else -1)
    return torch.from_numpy(features(obs, ctx)), torch.tensor(y, dtype=torch.float32)


def load(data, neighbors=None):
    rows = {"train": [], "val": []}
    sources = defaultdict(set)
    excluded = []
    stats = Counter()
    versions = set()
    for path in sorted(data.glob("*.json")):
        doc = json.loads(path.read_text())
        split = doc["split"]
        versions.add(tuple(sorted(doc["versions"].items())))
        if doc["clip"] in sources[split]:
            raise ValueError("Duplicate recording")
        sources[split].add(doc["clip"])
        stats[split + "_frames"] += len(doc["frames"])
        stats[split + "_labels"] += len(doc["anchors"])
        rows[split].extend(collect(doc, excluded, neighbors if split == "train" else None))
    if len(versions) != 1 or sources["train"] & sources["val"] or not all(rows.values()):
        raise ValueError("Missing data, mixed models or overlapping recording splits")
    for split, part in rows.items():
        stats[split + "_videos"] = len(sources[split])
        stats[split + "_groups"] = len(part)
        stats[split + "_observations"] = sum(len(r[0]) for r in part)
        stats[split + "_reviewed_starts"] = sum(len(r[3]) for r in part)
    return rows, stats, excluded


@torch.no_grad()
def evaluate(net, rows):
    net.eval()
    c = Counter()
    for row in rows:
        obs, _, target, _ = row
        x, _ = tensors(row)
        result = track_scores(net(x[None]).sigmoid()[0].numpy())
        base = Track(0, obs).finalize()
        if base is None:
            continue
        before = base["text"], base["element_est"]
        after = choose(obs, result[:, 0], before)
        c["total"] += 1
        c["has_correct_reading"] += any((o.text, o.element) == target for o in obs)
        c["exact_before"] += before == target
        c["exact_after"] += after == target
        c["changed"] += before != after
        c["splits"] += len(list(segments(obs, result[:, 1]))) - 1
    return c


def export(net, out, rows):
    model = nn.Sequential(net, nn.Sigmoid()).eval()
    dest = out / "floating_temporal_v6.onnx"
    inp = tensors(rows[0])[0][None]
    torch.onnx.export(model, inp, str(dest), input_names=["sequence"], output_names=["scores"],
                      dynamic_axes={key: {1: "steps"} for key in ("sequence", "scores")},
                      opset_version=17, dynamo=False)
    sess = ort.InferenceSession(str(dest), providers=["CPUExecutionProvider"])
    for row in rows:
        x = tensors(row)[0][None]
        pred = sess.run(None, {"sequence": x.numpy()})[0]
        np.testing.assert_allclose(pred, model(x).detach().numpy(), atol=1e-5)


def temporal_loss(pred, truth):
    # Mask each output independently. A legible number with an unknown
    # hit count supplies gradients to the reading head only.
    valid = truth >= 0
    loss = nn.functional.binary_cross_entropy_with_logits(
        pred, truth.clamp_min(0), reduction="none", pos_weight=pred.new_tensor([.24, 12., .05][:pred.shape[-1]]))
    return loss[valid].mean()


def train_epoch(net, opt, train, neighbors=None):
    net.train()
    random.shuffle(train)
    total = []
    for i in range(0, len(train), 48):
        batch = train[i:i + 48]
        xs, ys = zip(*(tensors(row, True, neighbors) for row in batch))
        lengths = torch.tensor([len(x) for x in xs])
        pred = net(pad_sequence(xs, batch_first=True), lengths)
        truth = pad_sequence(ys, batch_first=True, padding_value=-1.)
        loss = temporal_loss(pred, truth)
        opt.zero_grad(set_to_none=True)
        loss.backward()
        nn.utils.clip_grad_norm_(net.parameters(), 2.)
        opt.step()
        total.append(loss.item())
    return round(float(np.mean(total)), 5)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--review", type=Path, help="Extra manually reviewed training sequences")
    parser.add_argument("--association", action="store_true", help="Train a third head on same-frame distractors")
    parser.add_argument("--epochs", type=int, default=22)
    args = parser.parse_args()
    torch.set_num_threads(3)
    random.seed(20261229)
    torch.manual_seed(20261229)
    neighbors = {} if args.association else None
    data, stats, excluded = load(args.data, neighbors)
    out = args.out
    out.mkdir(parents=True, exist_ok=False)
    (out / "excluded.json").write_text(json.dumps(excluded, ensure_ascii=False, indent=2))
    train = data["train"]
    net = TemporalNet(tensors(train[0])[0].shape[1], args.association)
    if neighbors is not None:
        stats["observations_with_neighbors"] = len(neighbors)
    stats["parameters"] = sum(p.numel() for p in net.parameters())
    print(stats, Counter(a["reason"] for a in excluded), flush=True)
    opt = torch.optim.AdamW(net.parameters(), lr=.003)
    losses = []
    for epoch in range(args.epochs):
        losses.append(train_epoch(net, opt, train, neighbors))
        print(epoch + 1, losses[-1], flush=True)
    if args.review:
        reviewed = list(reviewed_rows(args.review, args.data))
        stats["extra_sequences"] = len(reviewed)
        stats["extra_starts"] = sum(len(r[3] or []) for r in reviewed)
        stats["unscored_counts"] = sum(r[3] is None for r in reviewed)
        stats["extra_observations"] = sum(len(r[0]) for r in reviewed)
        # Fine-tune with real boundaries mixed with replay, retaining the
        # original validation and an independently loadable baseline.
        torch.save(net.state_dict(), out / "pre_review.pt")
        opt = torch.optim.AdamW(net.parameters(), lr=.0005)
        for _ in range(5):
            mixed = random.sample(train, min(320, len(train))) + reviewed * 6
            random.shuffle(mixed)
            losses.append(train_epoch(net, opt, mixed, neighbors))
        print("review", stats, flush=True)
    result = dict(dataset=stats, loss=losses, validation=evaluate(net, data["val"]))
    print(result["validation"], flush=True)
    torch.save(net.state_dict(), out / "last.pt")
    (out / "results.json").write_text(json.dumps(result, indent=2))
    export(net, out, data["val"])


if __name__ == "__main__":
    main()
