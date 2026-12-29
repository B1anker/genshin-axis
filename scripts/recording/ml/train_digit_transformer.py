"""Train the larger floating-digit reader. Preserves the BGR/CTC and attribute ABI."""
from __future__ import annotations

import argparse
import csv
import json
import random
import time
from pathlib import Path

import cv2
import numpy as np
import torch
from torch import nn

from train_v3_local import (
    CHAR2IDX, ELEM2IDX, STYLE2IDX, DigitCRNNv3, ctc_greedy_decode, pick_device, preprocess_crop,
)


class ColumnBlock(nn.Module):
    """Four attention heads over the 56 image columns. Explicit ops for CPU ONNX."""
    def __init__(self):
        super().__init__()
        self.norm = nn.LayerNorm(256)
        self.qkv = nn.Linear(256, 768)
        self.out = nn.Linear(256, 256)
        self.ff = nn.Sequential(nn.LayerNorm(256), nn.Linear(256, 768), nn.GELU(),
                                nn.Dropout(.1), nn.Linear(768, 256))
        self.scale = nn.Parameter(torch.full((2, 256), .035))

    def forward(self, x):
        q, k, v = self.qkv(self.norm(x)).reshape(-1, 56, 3, 4, 64).permute(2, 0, 3, 1, 4).unbind(0)
        w = torch.softmax((q @ k.transpose(-2, -1)) * .125, dim=-1)
        a = (w @ v).transpose(1, 2).reshape(-1, 56, 256)
        x = x + self.out(a) * self.scale[0]
        return x + self.ff(x) * self.scale[1]


class DigitTransformer(DigitCRNNv3):
    def __init__(self):
        super().__init__()
        self.pos = nn.Parameter(torch.randn(1, 56, 256) * .02)
        self.blocks = nn.Sequential(*(ColumnBlock() for _ in range(4)))
        self.color = nn.Sequential(nn.LayerNorm(256), nn.Linear(256, 128), nn.GELU(), nn.Linear(128, 11))
        nn.init.zeros_(self.color[-1].weight)
        nn.init.zeros_(self.color[-1].bias)

    def forward(self, x):
        feat = self.cnn(x)
        seq, _ = self.rnn(feat.mean(dim=2).transpose(1, 2))
        seq = self.blocks(seq + self.pos)
        attr = self.attr_head(torch.cat((feat[:, :, :2].mean((2, 3)), feat[:, :, 1:].mean((2, 3))), 1))
        color = self.color(seq.mean(dim=1))
        return self.fc(seq), self.elem_fc(attr) + color[:, :8], self.style_fc(attr) + color[:, 8:]


def read_split(root, split):
    rows = []
    with (root / f"labels_{split}.tsv").open(encoding="utf-8-sig") as src:
        for r in csv.DictReader(src, delimiter="\t"):
            path = (root / r["image"]).resolve()
            if not path.is_relative_to(root.resolve()):
                raise ValueError(path)
            img = cv2.imread(str(path))
            text = r["text"]
            if img is None or not text or any(c not in CHAR2IDX for c in text):
                raise ValueError(path)
            obs = path.stem.startswith("obs_")
            rows.append((img, text, ELEM2IDX.get(r["element"], -1), STYLE2IDX.get(r["style"], -1),
                         path.stem.split("_")[1] if obs else None))
    return rows


def batch(rows, device, aug=False):
    return torch.from_numpy(np.stack([preprocess_crop(r[0], aug and random.random() < .58)
                                      for r in rows])).to(device)


@torch.no_grad()
def evaluate(net, rows, device):
    net.eval()
    stats = {}
    for start in range(0, len(rows), 96):
        part = rows[start:start + 96]
        digits, elements, styles = net(batch(part, device))
        for r, text, element, style in zip(part, ctc_greedy_decode(digits),
                                           elements.argmax(1).tolist(), styles.argmax(1).tolist()):
            reject = r[1] == "X"
            name = ("obs" if r[4] else "other") + ("_reject" if reject else "")
            c = stats.setdefault(name, [0] * 5)
            c[0] += 1
            c[1] += text == r[1]
            c[2] += element == r[2]
            c[3] += text == r[1] and element == r[2]
            c[4] += style == r[3]
    return stats


def export(net, dest):
    import onnxruntime as ort
    net.cpu().eval()
    names = ["images", "logits", "elem_logits", "style_logits"]
    inp = torch.rand(2, 3, 48, 224)
    torch.onnx.export(net, inp, str(dest), input_names=names[:1], output_names=names[1:],
                      dynamic_axes={n: {0: "batch"} for n in names}, opset_version=17, dynamo=False)
    sess = ort.InferenceSession(str(dest), providers=["CPUExecutionProvider"])
    with torch.no_grad():
        for img in (inp[:1], inp):
            for actual, expected in zip(sess.run(None, {"images": img.numpy()}), net(img), strict=True):
                np.testing.assert_allclose(actual, expected.numpy(), rtol=2e-4, atol=2e-4)


def run(args):
    torch.set_num_threads(4)
    cv2.setNumThreads(1)
    random.seed(20261229)
    torch.manual_seed(20261229)
    np.random.seed(20261229)
    device = pick_device()
    out = args.out
    out.mkdir(parents=True, exist_ok=False)
    train = read_split(args.data, "train_mix")
    val = read_split(args.data, "val")
    if {r[4] for r in train if r[4]} & {r[4] for r in val if r[4]}:
        raise ValueError("Same OBS recording in both splits")
    base = DigitCRNNv3()
    base.load_state_dict(torch.load(args.base, map_location="cpu", weights_only=True))
    net = DigitTransformer()
    net.load_state_dict(base.state_dict(), strict=False)
    net.to(device)
    extra = [p for n, p in net.named_parameters() if n not in base.state_dict()]
    old = [p for n, p in net.named_parameters() if n in base.state_dict()]
    opt = torch.optim.AdamW([{"params": old, "lr": 5e-5}, {"params": extra, "lr": 4e-4}], weight_decay=.001)
    schedule = torch.optim.lr_scheduler.CosineAnnealingLR(opt, args.epochs, eta_min=5e-6)
    ctc = nn.CTCLoss(zero_infinity=True)
    ce = nn.CrossEntropyLoss(ignore_index=-1)
    obs = [r for r in train if r[4]]
    replay = [r for r in train if not r[4]]
    print(device, sum(p.numel() for p in net.parameters()), len(obs), len(replay), len(val), flush=True)
    print("BASE", evaluate(base.to(device), val, device), flush=True)
    best = -1
    logs = []
    for epoch in range(1, args.epochs + 1):
        start = time.time()
        net.train()
        data = obs * 2 + random.sample(replay, min(len(replay), len(obs) * 2))
        random.shuffle(data)
        losses = []
        for i in range(0, len(data), 80):
            rows = data[i:i + 80]
            logits, element, style = net(batch(rows, device, True))
            labels = torch.tensor([CHAR2IDX[c] for r in rows for c in r[1]])
            lens = torch.tensor([len(r[1]) for r in rows])
            logp = logits.log_softmax(-1).transpose(0, 1).cpu()
            loss = ctc(logp, labels, torch.full_like(lens, 56), lens).to(device)
            for pred, col in [(element, 2), (style, 3)]:
                if any(r[col] >= 0 for r in rows):
                    loss = loss + .3 * ce(pred, torch.tensor([r[col] for r in rows], device=device))
            opt.zero_grad(set_to_none=True)
            loss.backward()
            nn.utils.clip_grad_norm_(net.parameters(), 2.)
            opt.step()
            losses.append(float(loss.detach()))
        schedule.step()
        metrics = evaluate(net, val, device)
        score = sum(w * metrics[k][col] / metrics[k][0] for k, col, w in [
            ("obs", 3, .65), ("other", 3, .2), ("obs_reject", 1, .05), ("other_reject", 1, .05),
            ("obs", 4, .05)])
        logs.append(dict(epoch=epoch, metrics=metrics, score=score, loss=float(np.mean(losses))))
        print(epoch, round(time.time() - start, 2), round(logs[-1]["loss"], 5), metrics, score, flush=True)
        (out / "epochs.json").write_text(json.dumps(logs, indent=2))
        if score > best:
            torch.save(net.state_dict(), out / "best.pt")
            best = score
    net.load_state_dict(torch.load(out / "best.pt", weights_only=True, map_location="cpu"))
    export(net, out / "floating_dmg_ocr_v6.onnx")
    print("OK", best, flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--base", type=Path, required=True)
    parser.add_argument("--data", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--epochs", type=int, default=16)
    run(parser.parse_args())
